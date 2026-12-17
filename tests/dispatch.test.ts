import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { signRequest, verifyRequest } from "../convex/lib/hmac";
import { classifyHttpStatus, decideAfterAttempt, webhookUrl } from "../convex/lib/delivery";
import {
  DISPATCH,
  INTEGRATION,
  INTEGRATION_EVENT_STATUS,
  type IntegrationEventStatus,
} from "../shared/constants";
import {
  allAuditLogs,
  allEvents,
  allScheduled,
  dayOffset,
  identity,
  insertTool,
  insertUser,
  setup,
  type T,
} from "./helpers";

const OUTBOUND_SECRET = "outbound-secret-for-dispatch-tests";
const INBOUND_SECRET = "inbound-secret-for-dispatch-tests";
const BASE_URL = "https://example.app.n8n.cloud";

interface Captured {
  url: string;
  method: string;
  headers: Headers;
  body: string;
}

/** Replace global fetch with one that answers with the given statuses in order (or throws). */
function mockFetch(responses: Array<number | Error>) {
  const calls: Captured[] = [];
  const inits: Array<RequestInit | undefined> = [];
  const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const request = new Request(input as RequestInfo, init);
    calls.push({ url: request.url, method: request.method, headers: request.headers, body: await request.text() });
    inits.push(init);
    const next = responses.shift() ?? 200;
    if (next instanceof Error) throw next;
    return new Response("{}", { status: next });
  });
  return { calls, inits, spy };
}

async function scene() {
  const t = setup();
  const lender = await insertUser(t, { subject: "lender", name: "Bola" });
  await insertUser(t, { subject: "borrower", name: "Ada" });
  const tool = await insertTool(t, lender, { name: "Cordless drill" });
  await t
    .withIdentity(identity({ subject: "borrower" }))
    .mutation(api.borrowRequests.create, { toolId: tool, startDate: dayOffset(1), endDate: dayOffset(2) });
  const [event] = await allEvents(t);
  return { t, event, lender };
}

/** Run scheduled functions, including retries scheduled in the future. */
async function runScheduled(t: T) {
  await t.finishAllScheduledFunctions(vi.runAllTimers);
}

async function automationLogs(t: T) {
  return await t.run(async (ctx) => ctx.db.query("automationLogs").collect());
}

function enableDelivery() {
  vi.stubEnv("N8N_WEBHOOK_BASE_URL", BASE_URL);
  vi.stubEnv("LENDLOOP_CONVEX_TO_N8N_SECRET", OUTBOUND_SECRET);
  vi.stubEnv("LENDLOOP_N8N_TO_CONVEX_SECRET", INBOUND_SECRET);
  vi.stubEnv("N8N_REQUEST_EVENTS_PATH", "");
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("delivery policy", () => {
  it("classifies HTTP statuses per §13.5", () => {
    expect(classifyHttpStatus(200)).toBe("delivered");
    expect(classifyHttpStatus(204)).toBe("delivered");
    expect(classifyHttpStatus(400)).toBe("failed");
    expect(classifyHttpStatus(401)).toBe("failed");
    expect(classifyHttpStatus(404)).toBe("failed");
    expect(classifyHttpStatus(408)).toBe("retry");
    expect(classifyHttpStatus(429)).toBe("retry");
    expect(classifyHttpStatus(500)).toBe("retry");
    expect(classifyHttpStatus(503)).toBe("retry");
  });

  it("uses the backoff schedule and fails after the last attempt", () => {
    expect(DISPATCH.retryDelaysMs).toEqual([0, 30_000, 120_000, 600_000, 1_800_000]);
    expect([1, 2, 3, 4].map((n) => decideAfterAttempt("retry", n))).toEqual([
      { status: INTEGRATION_EVENT_STATUS.pending, retryInMs: 30_000 },
      { status: INTEGRATION_EVENT_STATUS.pending, retryInMs: 120_000 },
      { status: INTEGRATION_EVENT_STATUS.pending, retryInMs: 600_000 },
      { status: INTEGRATION_EVENT_STATUS.pending, retryInMs: 1_800_000 },
    ]);
    expect(decideAfterAttempt("retry", 5)).toEqual({ status: INTEGRATION_EVENT_STATUS.failed, retryInMs: null });
  });

  it("joins base URL and path", () => {
    expect(webhookUrl("https://x.n8n.cloud/", "/webhook/a")).toBe("https://x.n8n.cloud/webhook/a");
    expect(webhookUrl("https://x.n8n.cloud", "webhook/a")).toBe("https://x.n8n.cloud/webhook/a");
  });
});

describe("outbound dispatch", () => {
  it("marks the event skipped when delivery is not configured", async () => {
    vi.stubEnv("N8N_WEBHOOK_BASE_URL", "");
    const fetchMock = mockFetch([]);
    const { t, event } = await scene();
    await runScheduled(t);

    const [after] = await allEvents(t);
    expect(after).toMatchObject({ status: INTEGRATION_EVENT_STATUS.skipped, attempts: 0 });
    expect(fetchMock.calls).toHaveLength(0);
    const logs = await automationLogs(t);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ integrationEventId: event._id, status: "skipped", source: "convex" });
    const audits = (await allAuditLogs(t)).filter((a) => a.action === "integration.event_status_changed");
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ actorType: "system", entityId: event._id });
  });

  it("skips when the outbound secret is missing or reused from the other direction", async () => {
    vi.stubEnv("N8N_WEBHOOK_BASE_URL", BASE_URL);
    vi.stubEnv("LENDLOOP_CONVEX_TO_N8N_SECRET", "");
    const fetchMock = mockFetch([]);
    const a = await scene();
    await runScheduled(a.t);
    expect((await allEvents(a.t))[0].status).toBe(INTEGRATION_EVENT_STATUS.skipped);

    vi.stubEnv("LENDLOOP_CONVEX_TO_N8N_SECRET", INBOUND_SECRET);
    vi.stubEnv("LENDLOOP_N8N_TO_CONVEX_SECRET", INBOUND_SECRET);
    const b = await scene();
    await runScheduled(b.t);
    expect((await allEvents(b.t))[0].status).toBe(INTEGRATION_EVENT_STATUS.skipped);
    expect(fetchMock.calls).toHaveLength(0);
  });

  it("delivers on 2xx with a verifiable signature and a minimal payload", async () => {
    enableDelivery();
    const fetchMock = mockFetch([200]);
    const { t, event, lender } = await scene();
    await runScheduled(t);

    expect(fetchMock.calls).toHaveLength(1);
    const call = fetchMock.calls[0];
    expect(call.url).toBe(`${BASE_URL}${DISPATCH.defaultRequestEventsPath}`);
    expect(call.method).toBe("POST");
    expect(call.headers.get("content-type")).toBe("application/json");
    const verified = await verifyRequest({
      secret: OUTBOUND_SECRET,
      method: "POST",
      url: call.url,
      rawBody: call.body,
      headers: call.headers,
    });
    expect(verified).toEqual({ ok: true, idempotencyKey: `event:${event._id}` });
    const wrongSecret = await verifyRequest({
      secret: INBOUND_SECRET,
      method: "POST",
      url: call.url,
      rawBody: call.body,
      headers: call.headers,
    });
    expect(wrongSecret).toMatchObject({ ok: false });

    const payload = JSON.parse(call.body) as Record<string, unknown>;
    expect(payload).toEqual({
      eventId: event._id,
      eventType: "request.created",
      occurredAt: event.createdAt,
      requestId: event.requestId,
      toolName: "Cordless drill",
      startDate: dayOffset(1),
      endDate: dayOffset(2),
      recipient: { userId: lender, displayName: "Bola", role: "lender" },
    });

    const [after] = await allEvents(t);
    expect(after).toMatchObject({ status: INTEGRATION_EVENT_STATUS.delivered, attempts: 1 });
    expect(after.lastAttemptAt).toBeTypeOf("number");
    expect((await automationLogs(t))[0]).toMatchObject({ status: "sent", integrationEventId: event._id });
    expect((await allAuditLogs(t)).filter((a) => a.action === "integration.event_status_changed")).toHaveLength(1);
  });

  it("uses N8N_REQUEST_EVENTS_PATH when set", async () => {
    enableDelivery();
    vi.stubEnv("N8N_REQUEST_EVENTS_PATH", "/webhook/custom-path");
    const fetchMock = mockFetch([200]);
    const { t } = await scene();
    await runScheduled(t);
    expect(fetchMock.calls[0].url).toBe(`${BASE_URL}/webhook/custom-path`);
  });

  it("fails immediately on 4xx other than 408/429", async () => {
    enableDelivery();
    const fetchMock = mockFetch([401]);
    const { t } = await scene();
    await runScheduled(t);
    expect(fetchMock.calls).toHaveLength(1);
    const [after] = await allEvents(t);
    expect(after).toMatchObject({ status: INTEGRATION_EVENT_STATUS.failed, attempts: 1, lastError: "HTTP 401" });
    expect((await automationLogs(t))[0]).toMatchObject({ status: "failed", detail: "HTTP 401" });
  });

  it("retries 5xx and network errors with backoff, then delivers", async () => {
    enableDelivery();
    const fetchMock = mockFetch([503, new TypeError("fetch failed"), 429, 200]);
    const { t } = await scene();
    await runScheduled(t);
    expect(fetchMock.calls).toHaveLength(4);
    expect((await allEvents(t))[0]).toMatchObject({ status: INTEGRATION_EVENT_STATUS.delivered, attempts: 4 });
  });

  it("schedules retries at the planned delays", async () => {
    enableDelivery();
    mockFetch([500, 500]);
    const { t } = await scene();
    // Run only the first scheduled dispatch.
    await vi.advanceTimersByTimeAsync(1);
    await t.finishInProgressScheduledFunctions();
    const scheduled = (await allScheduled(t)).filter((s) => s.state.kind === "pending");
    const retry = scheduled.find((s) => s.name.includes("dispatchEvent"));
    expect(retry).toBeDefined();
    expect(Math.round((retry!.scheduledTime - Date.now()) / 1000)).toBe(30);
    expect((await allEvents(t))[0]).toMatchObject({ status: INTEGRATION_EVENT_STATUS.pending, attempts: 1 });
  });

  it("gives up after 5 attempts", async () => {
    enableDelivery();
    const fetchMock = mockFetch([500, 500, 500, 500, 500, 500]);
    const { t } = await scene();
    await runScheduled(t);
    expect(fetchMock.calls).toHaveLength(5);
    const [after] = await allEvents(t);
    expect(after).toMatchObject({ status: INTEGRATION_EVENT_STATUS.failed, attempts: 5, lastError: "HTTP 500" });
    expect((await automationLogs(t)).filter((l) => l.status === "failed")).toHaveLength(1);
  });

  it("does not overwrite a status n8n already reported", async () => {
    enableDelivery();
    const { t, event } = await scene();
    await t.run((ctx) => ctx.db.patch(event._id, { status: INTEGRATION_EVENT_STATUS.delivered as IntegrationEventStatus }));
    const fetchMock = mockFetch([200]);
    await runScheduled(t);
    expect(fetchMock.calls).toHaveLength(0);
    expect((await allEvents(t))[0].attempts).toBe(0);
  });

  it("never follows redirects", async () => {
    enableDelivery();
    // With redirect: "error", fetch rejects when the server answers with a redirect.
    const fetchMock = mockFetch([new TypeError("unexpected redirect"), 200]);
    const { t } = await scene();
    await runScheduled(t);
    expect(fetchMock.inits.length).toBeGreaterThan(0);
    for (const init of fetchMock.inits) expect(init?.redirect).toBe("error");
    // The redirect was not treated as a success; the retry then delivered.
    expect(fetchMock.calls).toHaveLength(2);
    expect((await allEvents(t))[0]).toMatchObject({ status: INTEGRATION_EVENT_STATUS.delivered, attempts: 2 });
  });

  it("leaves exactly one automation log when n8n confirms a delivery dispatch already recorded", async () => {
    enableDelivery();
    mockFetch([200]);
    const { t, event } = await scene();
    await runScheduled(t);
    const [delivered] = await allEvents(t);
    expect(delivered).toMatchObject({ status: INTEGRATION_EVENT_STATUS.delivered, attempts: 1 });

    vi.stubEnv("LENDLOOP_N8N_TO_CONVEX_SECRET", INBOUND_SECRET);
    const body = JSON.stringify({ eventId: event._id, kind: "request_notification", status: "sent" });
    const key = `status:${event._id}:sent`;
    const headers = await signRequest({
      secret: INBOUND_SECRET,
      method: "POST",
      pathWithQuery: INTEGRATION.paths.eventStatus,
      rawBody: body,
      idempotencyKey: key,
    });
    const res = await t.fetch(INTEGRATION.paths.eventStatus, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body,
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ duplicate: true });

    expect(await automationLogs(t)).toHaveLength(1);
    const [after] = await allEvents(t);
    expect(after).toMatchObject({ status: INTEGRATION_EVENT_STATUS.delivered, attempts: 1 });
    expect((await allAuditLogs(t)).filter((a) => a.action === "integration.event_status_changed")).toHaveLength(1);
  });

  it("tolerates a missing event", async () => {
    const t = setup();
    const lender = await insertUser(t, { subject: "lender" });
    await insertUser(t, { subject: "borrower" });
    const tool = await insertTool(t, lender);
    await t
      .withIdentity(identity({ subject: "borrower" }))
      .mutation(api.borrowRequests.create, { toolId: tool, startDate: dayOffset(1), endDate: dayOffset(2) });
    const [event] = await allEvents(t);
    await t.run((ctx) => ctx.db.delete(event._id));
    await expect(t.action(internal.integrations.dispatch.dispatchEvent, { eventId: event._id })).resolves.toBeNull();
  });
});
