import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { nowInSeconds, signRequest } from "../convex/lib/hmac";
import { idempotencyKeys } from "../convex/lib/idempotency";
import {
  AUDIT_ACTOR,
  AUTOMATION_KIND,
  AUTOMATION_STATUS,
  HMAC,
  INTEGRATION,
  LOAN_STATUS,
  INTEGRATION_EVENT_STATUS,
} from "../shared/constants";
import {
  allAuditLogs,
  allEvents,
  dayOffset,
  identity,
  insertLoan,
  insertTool,
  insertUser,
  setup,
  type T,
} from "./helpers";

const SECRET = "inbound-secret-for-tests-0123456789";
const OUTBOUND_SECRET = "outbound-secret-for-tests-9876543210";
const { overdueLoans: OVERDUE, reminders: REMINDERS, eventStatus: EVENT_STATUS } = INTEGRATION.paths;

interface SignedCall {
  method?: "GET" | "POST";
  path: string;
  body?: unknown;
  key?: string;
  secret?: string;
  nowSeconds?: number;
  /** Path actually requested, when it should differ from the signed one. */
  sendPath?: string;
  /** Body actually sent, when it should differ from the signed one. */
  sendBody?: string;
  dropHeader?: string;
}

async function call(t: T, c: SignedCall) {
  const method = c.method ?? (c.body === undefined ? "GET" : "POST");
  const rawBody = c.body === undefined ? "" : typeof c.body === "string" ? c.body : JSON.stringify(c.body);
  const headers: Record<string, string> = await signRequest({
    secret: c.secret ?? SECRET,
    method,
    pathWithQuery: c.path,
    rawBody,
    idempotencyKey: c.key ?? `test:${crypto.randomUUID()}`,
    nowSeconds: c.nowSeconds,
  });
  if (c.dropHeader) delete headers[c.dropHeader];
  const sent = c.sendBody ?? rawBody;
  const response = await t.fetch(c.sendPath ?? c.path, {
    method,
    headers: sent ? { ...headers, "Content-Type": "application/json" } : headers,
    ...(sent ? { body: sent } : {}),
  });
  return { status: response.status, json: (await response.json()) as Record<string, unknown>, headers };
}

async function scene() {
  const t = setup();
  const lender = await insertUser(t, { subject: "lender", name: "Bola" });
  const borrower = await insertUser(t, { subject: "borrower", name: "Ada" });
  const tool = await insertTool(t, lender);
  const loan = (dueOffset: number, returned = false) =>
    insertLoan(t, { toolId: tool, borrowerId: borrower, lenderId: lender, startDate: dayOffset(-10), dueDate: dayOffset(dueOffset), returned });
  return { t, lender, borrower, tool, loan };
}

function reminderBody(loanId: string, status: string = AUTOMATION_STATUS.sent, reminderDate = dayOffset(0)) {
  return { loanId, reminderDate, status };
}

async function getLoan(t: T, id: Id<"loans">) {
  return await t.run(async (ctx) => ctx.db.get(id));
}

async function automationLogs(t: T) {
  return await t.run(async (ctx) => ctx.db.query("automationLogs").collect());
}

beforeEach(() => {
  vi.stubEnv("LENDLOOP_N8N_TO_CONVEX_SECRET", SECRET);
  vi.stubEnv("LENDLOOP_CONVEX_TO_N8N_SECRET", OUTBOUND_SECRET);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("signature verification on every endpoint", () => {
  const endpoints: SignedCall[] = [
    { path: OVERDUE },
    { path: REMINDERS, body: reminderBody("jd7missing") },
    { path: EVENT_STATUS, body: { kind: AUTOMATION_KIND.error_report, status: AUTOMATION_STATUS.failed, workflow: "w", executionId: "1" } },
  ];

  it.each(endpoints)("rejects missing headers, wrong secret, stale and future timestamps on $path", async (endpoint) => {
    const { t } = await scene();
    for (const header of [HMAC.timestampHeader, HMAC.idempotencyHeader, HMAC.signatureHeader]) {
      expect((await call(t, { ...endpoint, dropHeader: header })).status).toBe(401);
    }
    expect((await call(t, { ...endpoint, secret: OUTBOUND_SECRET })).status).toBe(401);
    expect((await call(t, { ...endpoint, nowSeconds: nowInSeconds() - HMAC.toleranceSeconds - 5 })).status).toBe(401);
    expect((await call(t, { ...endpoint, nowSeconds: nowInSeconds() + HMAC.toleranceSeconds + 5 })).status).toBe(401);
    const response = await call(t, { ...endpoint, dropHeader: HMAC.signatureHeader });
    expect(response.json).toEqual({ error: "unauthorized" });
  });

  it("verifies against the raw body: a tampered body is rejected before any write", async () => {
    const { t, loan } = await scene();
    const loanId = await loan(-3);
    const body = reminderBody(loanId);
    const res = await call(t, {
      path: REMINDERS,
      body,
      key: idempotencyKeys.reminder(loanId, body.reminderDate),
      sendBody: JSON.stringify({ ...body, status: AUTOMATION_STATUS.failed }),
    });
    expect(res.status).toBe(401);
    expect(await automationLogs(t)).toHaveLength(0);
    expect((await getLoan(t, loanId))?.reminderCount).toBe(0);
  });

  it("covers the query string: changing ?limit after signing is rejected", async () => {
    const { t } = await scene();
    expect((await call(t, { path: `${OVERDUE}?limit=1`, sendPath: `${OVERDUE}?limit=200` })).status).toBe(401);
  });

  it("logs each failed check as a structured warning without the secret or signature", async () => {
    const { t } = await scene();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const stale = await call(t, { path: OVERDUE, nowSeconds: nowInSeconds() - 1000 });
    const wrong = await call(t, { path: OVERDUE, secret: OUTBOUND_SECRET });
    const missing = await call(t, { path: OVERDUE, dropHeader: HMAC.timestampHeader });

    const lines = warn.mock.calls.map((args) => String(args[0]));
    const entries = lines.map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(entries.map((e) => [e.level, e.event, e.endpoint, e.reason])).toEqual([
      ["warn", "integration.http.rejected", OVERDUE, "expired"],
      ["warn", "integration.http.rejected", OVERDUE, "bad_signature"],
      ["warn", "integration.http.rejected", OVERDUE, "missing_headers"],
    ]);
    for (const line of lines) {
      expect(line).not.toContain(SECRET);
      expect(line).not.toContain(OUTBOUND_SECRET);
      for (const res of [stale, wrong, missing]) {
        const signature = res.headers[HMAC.signatureHeader];
        if (signature) expect(line).not.toContain(signature.slice(HMAC.signaturePrefix.length));
      }
    }
  });

  it("returns 503 when the inbound secret is unset or reused for the other direction", async () => {
    const { t } = await scene();
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("LENDLOOP_N8N_TO_CONVEX_SECRET", "");
    expect((await call(t, { path: OVERDUE, secret: "anything" })).status).toBe(503);
    vi.stubEnv("LENDLOOP_N8N_TO_CONVEX_SECRET", OUTBOUND_SECRET);
    expect((await call(t, { path: OVERDUE, secret: OUTBOUND_SECRET })).status).toBe(503);
    const reasons = error.mock.calls.map((args) => (JSON.parse(String(args[0])) as { reason: string }).reason);
    expect(reasons).toEqual(["secret_unset", "secret_reused"]);
  });
});

describe("GET /integrations/loans/overdue", () => {
  it("returns only active overdue loans not reminded today, with minimal fields", async () => {
    const { t, loan } = await scene();
    const overdue = await loan(-3);
    await loan(2); // not due yet
    await loan(-5, true); // returned
    const remindedToday = await loan(-4);
    await t.run((ctx) => ctx.db.patch(remindedToday, { lastReminderDate: dayOffset(0) }));

    const res = await call(t, { path: OVERDUE });
    expect(res.status).toBe(200);
    expect(res.json).toEqual({
      date: dayOffset(0),
      loans: [{ loanId: overdue, toolName: "Cordless drill", borrowerName: "Ada", dueDate: dayOffset(-3), daysOverdue: 3 }],
    });
  });

  it("validates limit and applies it", async () => {
    const { t, loan } = await scene();
    await loan(-3);
    await loan(-2);
    const one = await call(t, { path: `${OVERDUE}?limit=1` });
    expect((one.json.loans as unknown[]).length).toBe(1);
    for (const bad of ["0", "201", "abc", "1.5"]) {
      const res = await call(t, { path: `${OVERDUE}?limit=${bad}` });
      expect(res.status).toBe(400);
      expect(res.json.error).toBe("invalid_request");
    }
  });

  it("keeps paging past loans already reminded today", async () => {
    const { t, loan } = await scene();
    const skipCount = INTEGRATION.overdue.scanPageSize + 20;
    for (let i = 0; i < skipCount; i++) {
      const id = await loan(-20);
      await t.run((ctx) => ctx.db.patch(id, { lastReminderDate: dayOffset(0) }));
    }
    const eligible = await loan(-1);
    const res = await call(t, { path: OVERDUE });
    expect((res.json.loans as { loanId: string }[]).map((l) => l.loanId)).toEqual([eligible]);
  });
});

describe("POST /integrations/reminders", () => {
  it("records a sent reminder once: automation log, loan counters, audit row", async () => {
    const { t, loan } = await scene();
    const loanId = await loan(-3);
    const body = reminderBody(loanId);
    const key = idempotencyKeys.reminder(loanId, body.reminderDate);

    const first = await call(t, { path: REMINDERS, body, key });
    expect(first.status).toBe(200);
    expect(first.json).toMatchObject({ duplicate: false });
    expect(typeof first.json.automationLogId).toBe("string");

    const after = await getLoan(t, loanId);
    expect(after).toMatchObject({ reminderCount: 1, lastReminderDate: body.reminderDate });
    expect(after?.lastReminderAt).toBeTypeOf("number");

    const logs = await automationLogs(t);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      kind: AUTOMATION_KIND.overdue_reminder,
      status: AUTOMATION_STATUS.sent,
      loanId,
      idempotencyKey: key,
      reminderDate: body.reminderDate,
      source: "n8n",
    });
    const audits = (await allAuditLogs(t)).filter((a) => a.action === "reminder.recorded");
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ actorType: AUDIT_ACTOR.integration, entityId: loanId, correlationId: key });
    expect(audits[0].before).toMatchObject({ reminderCount: 0 });
    expect(audits[0].after).toMatchObject({ reminderCount: 1 });

    // The reminded loan leaves today's overdue list.
    expect((await call(t, { path: OVERDUE })).json.loans).toEqual([]);
  });

  it("treats a duplicate idempotency key (freshly re-signed) as a no-op", async () => {
    const { t, loan } = await scene();
    const loanId = await loan(-3);
    const body = reminderBody(loanId);
    const key = idempotencyKeys.reminder(loanId, body.reminderDate);
    await call(t, { path: REMINDERS, body, key });
    const auditsBefore = (await allAuditLogs(t)).length;

    const second = await call(t, { path: REMINDERS, body, key });
    expect(second.status).toBe(200);
    expect(second.json).toEqual({ duplicate: true });
    expect((await getLoan(t, loanId))?.reminderCount).toBe(1);
    expect(await automationLogs(t)).toHaveLength(1);
    expect((await allAuditLogs(t)).length).toBe(auditsBefore);
  });

  it("upgrades a failed reminder to sent on retry, then dedupes", async () => {
    const { t, loan } = await scene();
    const loanId = await loan(-3);
    const key = idempotencyKeys.reminder(loanId, dayOffset(0));
    const failed = await call(t, { path: REMINDERS, body: reminderBody(loanId, AUTOMATION_STATUS.failed), key });
    expect(failed.json).toMatchObject({ duplicate: false });
    expect((await getLoan(t, loanId))?.reminderCount).toBe(0);
    expect((await call(t, { path: REMINDERS, body: reminderBody(loanId, AUTOMATION_STATUS.failed), key })).json).toEqual({ duplicate: true });

    const sent = await call(t, { path: REMINDERS, body: reminderBody(loanId), key });
    expect(sent.json).toMatchObject({ duplicate: false, automationLogId: failed.json.automationLogId });
    expect((await getLoan(t, loanId))?.reminderCount).toBe(1);
    const logs = await automationLogs(t);
    expect(logs).toHaveLength(1);
    expect(logs[0].status).toBe(AUTOMATION_STATUS.sent);

    expect((await call(t, { path: REMINDERS, body: reminderBody(loanId), key })).json).toEqual({ duplicate: true });
    expect((await getLoan(t, loanId))?.reminderCount).toBe(1);
  });

  it("does not upgrade a failed reminder once the loan is no longer active", async () => {
    const { t, loan } = await scene();
    const loanId = await loan(-3);
    const key = idempotencyKeys.reminder(loanId, dayOffset(0));
    await call(t, { path: REMINDERS, body: reminderBody(loanId, AUTOMATION_STATUS.failed), key });
    await t.run((ctx) => ctx.db.patch(loanId, { status: LOAN_STATUS.returned }));
    const res = await call(t, { path: REMINDERS, body: reminderBody(loanId), key });
    expect(res.json).toEqual({ duplicate: true });
    expect((await getLoan(t, loanId))?.reminderCount).toBe(0);
    expect((await automationLogs(t))[0].status).toBe(AUTOMATION_STATUS.failed);
  });

  it("records a reminder for a returned loan as skipped without touching counters", async () => {
    const { t, loan } = await scene();
    const loanId = await loan(-3, true);
    const res = await call(t, { path: REMINDERS, body: reminderBody(loanId), key: idempotencyKeys.reminder(loanId, dayOffset(0)) });
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ duplicate: false, skipped: true });
    expect((await getLoan(t, loanId))?.reminderCount).toBe(0);
    expect((await automationLogs(t))[0].status).toBe(AUTOMATION_STATUS.skipped);
  });

  it("returns 404 for unknown loans and 400 for invalid input", async () => {
    const { t, loan } = await scene();
    const gone = await loan(-3);
    await t.run((ctx) => ctx.db.delete(gone));
    const today = dayOffset(0);
    expect((await call(t, { path: REMINDERS, body: reminderBody(gone), key: idempotencyKeys.reminder(gone, today) })).status).toBe(404);
    expect((await call(t, { path: REMINDERS, body: reminderBody("not-an-id"), key: idempotencyKeys.reminder("not-an-id", today) })).status).toBe(404);

    const loanId = await loan(-3);
    const key = idempotencyKeys.reminder(loanId, today);
    const invalid: SignedCall[] = [
      { path: REMINDERS, body: "{not json", key },
      { path: REMINDERS, body: [1, 2], key },
      { path: REMINDERS, body: reminderBody(loanId, AUTOMATION_STATUS.skipped), key },
      { path: REMINDERS, body: reminderBody(loanId, AUTOMATION_STATUS.sent, "2026-02-30"), key },
      { path: REMINDERS, body: { reminderDate: today, status: AUTOMATION_STATUS.sent }, key },
      { path: REMINDERS, body: reminderBody(loanId), key: idempotencyKeys.reminder(loanId, dayOffset(-1)) },
      { path: REMINDERS, body: reminderBody(loanId), key: "anything-else" },
    ];
    for (const c of invalid) {
      const res = await call(t, c);
      expect(res.status).toBe(400);
      expect(res.json.error).toBe("invalid_request");
    }
    expect(await automationLogs(t)).toHaveLength(0);
  });

  it("shows up on the loan's automation activity", async () => {
    const { t, loan } = await scene();
    const loanId = await loan(-3);
    await call(t, { path: REMINDERS, body: reminderBody(loanId), key: idempotencyKeys.reminder(loanId, dayOffset(0)) });
    const activity = await t.withIdentity(identity({ subject: "borrower" })).query(api.automation.listForLoan, { loanId });
    expect(activity).toHaveLength(1);
    expect(activity[0]).toMatchObject({ kind: AUTOMATION_KIND.overdue_reminder, status: AUTOMATION_STATUS.sent });
  });
});

describe("POST /integrations/events/status", () => {
  async function withEvent() {
    // Configure outbound delivery and stub fetch so the dispatch action leaves the
    // event pending (a retryable 503) instead of marking it skipped.
    vi.stubEnv("N8N_WEBHOOK_BASE_URL", "https://example.app.n8n.cloud");
    vi.stubEnv("LENDLOOP_CONVEX_TO_N8N_SECRET", OUTBOUND_SECRET);
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 503 }));
    const s = await scene();
    await s.t
      .withIdentity(identity({ subject: "borrower" }))
      .mutation(api.borrowRequests.create, { toolId: s.tool, startDate: dayOffset(1), endDate: dayOffset(2) });
    const [event] = await allEvents(s.t);
    return { ...s, event };
  }

  it("marks an outbound event delivered once, with automation log and audit row", async () => {
    const { t, event } = await withEvent();
    const body = { eventId: event._id, kind: AUTOMATION_KIND.request_notification, status: AUTOMATION_STATUS.sent, detail: "mock notification logged" };
    const key = idempotencyKeys.eventStatus(event._id, AUTOMATION_STATUS.sent);

    const res = await call(t, { path: EVENT_STATUS, body, key });
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ duplicate: false });

    const [updated] = await allEvents(t);
    // attempts also counts the dispatch attempt that ran before the callback.
    expect(updated).toMatchObject({ status: INTEGRATION_EVENT_STATUS.delivered });
    expect(updated.attempts).toBeGreaterThanOrEqual(1);
    const attemptsAfterReport = updated.attempts;
    const logs = await automationLogs(t);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ integrationEventId: event._id, requestId: event.requestId, status: AUTOMATION_STATUS.sent });
    const audits = (await allAuditLogs(t)).filter((a) => a.action === "integration.event_status_changed");
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ actorType: AUDIT_ACTOR.integration, entityId: event._id, correlationId: key });

    const dup = await call(t, { path: EVENT_STATUS, body, key });
    expect(dup.json).toEqual({ duplicate: true });
    expect((await allEvents(t))[0].attempts).toBe(attemptsAfterReport);
    expect(await automationLogs(t)).toHaveLength(1);
  });

  it("records a failed delivery with its detail as lastError", async () => {
    const { t, event } = await withEvent();
    const body = { eventId: event._id, kind: AUTOMATION_KIND.request_notification, status: AUTOMATION_STATUS.failed, detail: "HTTP 500" };
    await call(t, { path: EVENT_STATUS, body, key: idempotencyKeys.eventStatus(event._id, AUTOMATION_STATUS.failed) });
    expect((await allEvents(t))[0]).toMatchObject({ status: INTEGRATION_EVENT_STATUS.failed, lastError: "HTTP 500" });
  });

  it("ignores a report that would move a final event to a different status", async () => {
    const { t, event } = await withEvent();
    const kind = AUTOMATION_KIND.request_notification;
    const delivered = { eventId: event._id, kind, status: AUTOMATION_STATUS.sent };
    await call(t, { path: EVENT_STATUS, body: delivered, key: idempotencyKeys.eventStatus(event._id, AUTOMATION_STATUS.sent) });
    const [before] = await allEvents(t);
    const logsBefore = (await automationLogs(t)).length;
    const auditsBefore = (await allAuditLogs(t)).length;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const res = await call(t, {
      path: EVENT_STATUS,
      body: { eventId: event._id, kind, status: AUTOMATION_STATUS.failed, detail: "late failure" },
      key: idempotencyKeys.eventStatus(event._id, AUTOMATION_STATUS.failed),
    });
    expect(res.status).toBe(200);
    expect(res.json).toEqual({ ignored: true });
    expect((await allEvents(t))[0]).toEqual(before);
    expect((await automationLogs(t)).length).toBe(logsBefore);
    expect((await allAuditLogs(t)).length).toBe(auditsBefore);
    const entry = JSON.parse(String(warn.mock.calls[0][0])) as Record<string, unknown>;
    expect(entry).toMatchObject({
      level: "warn",
      event: "integration.event_status.ignored_final",
      currentStatus: INTEGRATION_EVENT_STATUS.delivered,
      reportedStatus: INTEGRATION_EVENT_STATUS.failed,
    });

  });

  it("records a workflow error report once", async () => {
    const { t } = await scene();
    const body = {
      kind: AUTOMATION_KIND.error_report,
      status: AUTOMATION_STATUS.failed,
      workflow: "LendLoop – Overdue reminders",
      executionId: "231",
      detail: "HTTP 500 from Convex",
    };
    const key = idempotencyKeys.run(body.workflow, body.executionId);
    expect(key).toBe("run:LendLoop%20%E2%80%93%20Overdue%20reminders:231");
    const res = await call(t, { path: EVENT_STATUS, body, key });
    expect(res.status).toBe(200);
    const logs = await automationLogs(t);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ kind: AUTOMATION_KIND.error_report, status: AUTOMATION_STATUS.failed });
    expect(logs[0].detail).toContain("231");
    const audits = (await allAuditLogs(t)).filter((a) => a.action === "automation.failure_recorded");
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ entityId: logs[0]._id, correlationId: key });
    expect((await call(t, { path: EVENT_STATUS, body, key })).json).toEqual({ duplicate: true });
  });

  it("returns 404 for an unknown event and 400 for invalid input", async () => {
    const { t, event } = await withEvent();
    await t.run((ctx) => ctx.db.delete(event._id));
    const sent = AUTOMATION_STATUS.sent;
    expect(
      (await call(t, {
        path: EVENT_STATUS,
        body: { eventId: event._id, kind: AUTOMATION_KIND.request_notification, status: sent },
        key: idempotencyKeys.eventStatus(event._id, sent),
      })).status,
    ).toBe(404);

    const invalid: SignedCall[] = [
      { path: EVENT_STATUS, body: { eventId: "e1", kind: "nope", status: sent }, key: idempotencyKeys.eventStatus("e1", sent) },
      { path: EVENT_STATUS, body: { eventId: "e1", kind: AUTOMATION_KIND.request_notification, status: AUTOMATION_STATUS.queued }, key: "x" },
      { path: EVENT_STATUS, body: { eventId: "e1", kind: AUTOMATION_KIND.request_notification, status: sent }, key: "wrong-key" },
      { path: EVENT_STATUS, body: { kind: AUTOMATION_KIND.request_notification, status: sent }, key: "x" },
      { path: EVENT_STATUS, body: { kind: AUTOMATION_KIND.error_report, status: AUTOMATION_STATUS.failed, workflow: "w" }, key: "x" },
      { path: EVENT_STATUS, body: { eventId: "e1", kind: AUTOMATION_KIND.request_notification, status: sent, detail: 5 }, key: idempotencyKeys.eventStatus("e1", sent) },
    ];
    for (const c of invalid) expect((await call(t, c)).status).toBe(400);
    expect(await automationLogs(t)).toHaveLength(0);
  });
});
