import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DISPATCH, HMAC, INTEGRATION } from "@/shared/constants";
import { idempotencyKeys } from "@/convex/lib/idempotency";
import { buildCanonicalString, signRequest, verifyRequest } from "@/convex/lib/hmac";

/**
 * Offline checks for the n8n workflow definitions in n8n/workflows (docs/PLAN.md §15).
 * They parse each file, check its structure and run the Code nodes' JavaScript with
 * small stand-ins for the n8n globals, so the n8n-side signing recipe can be compared
 * with the Convex HMAC helper without an n8n instance.
 */

const DISPATCH_PATH = DISPATCH.defaultRequestEventsPath.replace(/^\/webhook\//, "");
const DIR = join(process.cwd(), "n8n/workflows");
const PLACEHOLDER_CONVEX_URL = "https://your-deployment.convex.site";
const CREDENTIAL_NAMES = ["LendLoop Convex→n8n HMAC", "LendLoop n8n→Convex HMAC"];
const OUTBOUND_CREDENTIAL = "LendLoop n8n→Convex HMAC";
const INBOUND_CREDENTIAL = "LendLoop Convex→n8n HMAC";

interface N8nNode {
  name: string;
  type: string;
  typeVersion: number;
  parameters: Record<string, unknown>;
  credentials?: Record<string, { id?: string; name?: string }>;
  [key: string]: unknown;
}
interface Workflow {
  name: string;
  nodes: N8nNode[];
  connections: Record<string, { main: { node: string; type: string; index: number }[][] }>;
  settings: Record<string, unknown>;
}

const FILES = ["request-notification.json", "overdue-reminders.json", "error-handler.json"];
const raw = Object.fromEntries(FILES.map((f) => [f, readFileSync(join(DIR, f), "utf8")]));
const workflows = Object.fromEntries(FILES.map((f) => [f, JSON.parse(raw[f]) as Workflow]));

const node = (wf: Workflow, name: string): N8nNode => {
  const found = wf.nodes.find((n) => n.name === name);
  if (!found) throw new Error('Node "' + name + '" not found in ' + wf.name);
  return found;
};
const codeOf = (wf: Workflow, name: string) => String(node(wf, name).parameters.jsCode);

type Json = Record<string, unknown>;
const str = (v: unknown): string => String(v);
type Item = { json: Json; binary?: Record<string, { data: string }> };

/** Run a Code node body as n8n would, with stand-ins for its globals. */
async function runCode(
  jsCode: string,
  opts: {
    input?: Item[];
    nodes?: Record<string, Item[]>;
    executionId?: string;
    staticData?: Record<string, unknown>;
    now?: number;
  } = {},
): Promise<Item[]> {
  const input = opts.input ?? [{ json: {} }];
  const nodes = opts.nodes ?? {};
  const $ = (name: string) => {
    const items = nodes[name];
    if (!items) throw new Error('Referenced node "' + name + '" has no data');
    return { first: () => items[0], all: () => items, item: items[0] };
  };
  const helpers = {
    getBinaryDataBuffer: async (index: number, key: string) => {
      const bin = input[index]?.binary?.[key];
      if (!bin) throw new Error("no binary data");
      return Buffer.from(bin.data, "base64");
    },
  };
  const $input = { first: () => input[0], all: () => input, item: input[0] };
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  const fn = new AsyncFunction(
    "$input",
    "$",
    "$execution",
    "$getWorkflowStaticData",
    "console",
    "return (async () => {\n" + jsCode + "\n})();",
  );
  const realNow = Date.now;
  if (opts.now !== undefined) Date.now = () => opts.now as number;
  try {
    return await fn.call(
      { helpers },
      $input,
      $,
      { id: opts.executionId ?? "exec-1" },
      () => opts.staticData ?? {},
      { log: () => undefined },
    );
  } finally {
    Date.now = realNow;
  }
}

/** What the Crypto node does: HMAC-SHA256 hex of the canonical string with the credential's secret. */
async function cryptoNode(secret: string, canonical: string): Promise<string> {
  const { createHmac } = await import("node:crypto");
  return createHmac("sha256", secret).update(canonical, "utf8").digest("hex");
}

describe("n8n workflow files: structure", () => {
  it("has exactly the three workflow files", () => {
    expect(readdirSync(DIR).sort()).toEqual([...FILES].sort());
  });

  for (const file of FILES) {
    describe(file, () => {
      const wf = workflows[file];

      it("parses and has a LendLoop name, nodes, connections and settings", () => {
        expect(wf.name.startsWith("LendLoop – ")).toBe(true);
        expect(Array.isArray(wf.nodes)).toBe(true);
        expect(wf.nodes.length).toBeGreaterThan(2);
        expect(typeof wf.connections).toBe("object");
        expect(wf.settings.timezone).toBe("Africa/Lagos");
        expect(wf.settings.executionOrder).toBe("v1");
      });

      it("has unique node names and only connects existing nodes", () => {
        const names = wf.nodes.map((n) => n.name);
        expect(new Set(names).size).toBe(names.length);
        for (const [source, conn] of Object.entries(wf.connections)) {
          expect(names).toContain(source);
          for (const outputs of conn.main) {
            for (const target of outputs) {
              expect(names).toContain(target.node);
              expect(target.type).toBe("main");
            }
          }
        }
      });

      it("reaches every node from its trigger", () => {
        const triggers = wf.nodes.filter((n) => /\.(webhook|scheduleTrigger|errorTrigger)$/.test(n.type));
        expect(triggers).toHaveLength(1);
        const seen = new Set<string>();
        const stack = triggers.map((t) => t.name);
        while (stack.length) {
          const current = stack.pop() as string;
          if (seen.has(current)) continue;
          seen.add(current);
          for (const outputs of wf.connections[current]?.main ?? []) {
            for (const target of outputs) stack.push(target.node);
          }
        }
        expect([...seen].sort()).toEqual(wf.nodes.map((n) => n.name).sort());
      });

      it("has syntactically valid Code node JavaScript", () => {
        const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
        for (const n of wf.nodes.filter((x) => x.type === "n8n-nodes-base.code")) {
          expect(() => new AsyncFunction(String(n.parameters.jsCode))).not.toThrow();
        }
      });

      it("references nodes that exist from expressions and Code nodes", () => {
        const names = wf.nodes.map((n) => n.name);
        const text = JSON.stringify(wf);
        for (const match of text.matchAll(/\$\('([^']+)'\)/g)) expect(names).toContain(match[1]);
      });

      it("uses Crypto v2 nodes with SHA256 hex and credentials referenced by name only", () => {
        const cryptoNodes = wf.nodes.filter((n) => n.type === "n8n-nodes-base.crypto");
        expect(cryptoNodes.length).toBeGreaterThan(0);
        for (const n of cryptoNodes) {
          expect(n.parameters).toMatchObject({ action: "hmac", type: "SHA256", encoding: "hex", value: "={{ $json.canonical }}" });
          expect(n.typeVersion).toBe(2);
          expect(n.parameters).toMatchObject({ binaryData: false, dataPropertyName: "hmac" });
          for (const field of ["secret", "hmacSecret"]) expect(n.parameters).not.toHaveProperty(field);
          expect(Object.keys(n.credentials ?? {})).toEqual(["crypto"]);
          const cred = n.credentials?.crypto;
          expect(cred).toBeDefined();
          expect(Object.keys(cred ?? {})).toEqual(["name"]);
          expect(CREDENTIAL_NAMES).toContain(cred?.name);
        }
      });

      it("sends the signed headers Convex expects on every call to Convex", () => {
        for (const n of wf.nodes.filter((x) => x.type === "n8n-nodes-base.httpRequest")) {
          const headers = (n.parameters.headerParameters as { parameters: { name: string; value: string }[] }).parameters;
          expect(headers.map((h) => h.name).sort()).toEqual(
            [HMAC.signatureHeader, HMAC.timestampHeader, HMAC.idempotencyHeader].sort(),
          );
          expect(headers.find((h) => h.name === HMAC.signatureHeader)?.value).toBe("={{ '" + HMAC.signaturePrefix + "' + $json.hmac }}");
          expect(String(n.parameters.url).startsWith("={{ $('Config').first().json.convexSiteUrl }}")).toBe(true);
          expect(n.credentials).toBeUndefined();
          expect(n.retryOnFail).toBe(true);
        }
      });
    });
  }

  it("contains no credential ids, secrets, real instance URLs or pinned data", () => {
    for (const file of FILES) {
      const text = raw[file].replaceAll(PLACEHOLDER_CONVEX_URL, "PLACEHOLDER");
      for (const n of workflows[file].nodes) {
        expect(n).not.toHaveProperty("webhookId");
        for (const cred of Object.values(n.credentials ?? {})) expect(cred).not.toHaveProperty("id");
      }
      expect(text).not.toMatch(/n8n\.cloud|convex\.cloud|\.convex\.site/i);
      expect(text).not.toMatch(/sk_(live|test)_|pk_(live|test)_/);
      expect(text).not.toMatch(/LENDLOOP_[A-Z_]*SECRET\s*[:=]\s*\S/);
      expect(workflows[file]).not.toHaveProperty("id");
      expect(workflows[file]).not.toHaveProperty("pinData");
      const urls = text.match(/https?:\/\/[^"'\s]+/g) ?? [];
      for (const url of urls) expect(url).toBe(PLACEHOLDER_CONVEX_URL);
    }
  });
});

describe("request notification workflow", () => {
  const wf = workflows["request-notification.json"];

  it("receives Convex webhooks with the raw body and answers through Respond to Webhook", () => {
    const hook = node(wf, "Webhook");
    expect(hook.parameters).toMatchObject({
      httpMethod: "POST",
      path: DISPATCH_PATH,
      responseMode: "responseNode",
      options: { rawBody: true },
    });
    expect(node(wf, "HMAC (Convex to n8n)").credentials?.crypto.name).toBe(INBOUND_CREDENTIAL);
    expect(node(wf, "HMAC (n8n to Convex)").credentials?.crypto.name).toBe(OUTBOUND_CREDENTIAL);
    expect(node(wf, "Respond 401").parameters.options).toEqual({ responseCode: 401 });
  });

  it("verifies a Convex-signed webhook and rejects tampering, a wrong secret and an old timestamp", async () => {
    const secret = "outbound-test-secret-for-unit-tests";
    const payload = { eventId: "evt_1", eventType: "request.created", toolName: "Drill", startDate: "2026-12-20", endDate: "2026-12-21" };
    const body = JSON.stringify(payload);
    const now = 1_800_000_000;
    const signed = await signRequest({
      secret,
      method: "POST",
      pathWithQuery: "/webhook/" + DISPATCH_PATH,
      rawBody: body,
      idempotencyKey: idempotencyKeys.event("evt_1"),
      nowSeconds: now,
    });
    const headers = Object.fromEntries(Object.entries(signed).map(([k, v]) => [k.toLowerCase(), v]));

    const build = async (rawBody: string, hdrs: Record<string, string>, at: number) => {
      const [out] = await runCode(codeOf(wf, "Build canonical string"), {
        input: [{ json: { headers: hdrs }, binary: { data: { data: Buffer.from(rawBody, "utf8").toString("base64") } } }],
        now: at * 1000,
      });
      return out.json;
    };
    const check = (built: Json, hmac: string) => {
      const expr = String((node(wf, "Signature valid?").parameters.conditions as { conditions: { leftValue: string }[] }).conditions[0].leftValue);
      const js = expr.replace(/^=\{\{\s*/, "").replace(/\s*\}\}$/, "");
      const $json = { hmac };
      const $ = () => ({ first: () => ({ json: built }) });
      return Boolean(new Function("$json", "$", "return (" + js + ");")($json, $));
    };

    const built = await build(body, headers, now);
    expect(str(built.canonical)).toBe(
      buildCanonicalString({
        method: "POST",
        pathWithQuery: "/webhook/" + DISPATCH_PATH,
        timestamp: String(now),
        idempotencyKey: "event:evt_1",
        rawBody: body,
      }),
    );
    expect(str(built.rawBody)).toBe(body);
    const hmac = await cryptoNode(secret, str(built.canonical));
    expect(HMAC.signaturePrefix + hmac).toBe(headers[HMAC.signatureHeader]);
    expect(check(built, hmac)).toBe(true);

    // Tampered body.
    const tampered = await build(body.replace("Drill", "Saw"), headers, now);
    expect(check(tampered, await cryptoNode(secret, str(tampered.canonical)))).toBe(false);
    // Signed with the other direction's secret.
    expect(check(built, await cryptoNode("inbound-test-secret-for-unit-tests", str(built.canonical)))).toBe(false);
    // Older than the replay window, and exactly at its edge.
    const late = await build(body, headers, now + HMAC.toleranceSeconds + 1);
    expect(check(late, hmac)).toBe(false);
    const edge = await build(body, headers, now + HMAC.toleranceSeconds);
    expect(check(edge, hmac)).toBe(true);
    // Missing signature headers.
    const missing = await build(body, {}, now);
    expect(check(missing, hmac)).toBe(false);
  });

  it("reads the raw body from inline base64 or from the binary helper, byte for byte", async () => {
    const body = JSON.stringify({ eventId: "evt_9", toolName: "Perceuse – 18 V", note: "ünïcödé \\n \"quoted\"" });
    const b64 = Buffer.from(body, "utf8").toString("base64");
    const headers = { "x-lendloop-timestamp": "1800000000", "x-lendloop-idempotency-key": "event:evt_9" };
    const run = (item: Item) => runCode(codeOf(wf, "Build canonical string"), { input: [item], now: 1_800_000_000_000 });

    // Inline base64 in binary.data.data.
    const [inline] = await run({ json: { headers }, binary: { data: { data: b64 } } });
    expect(str(inline.json.rawBody)).toBe(body);

    // Stored binary data, read through the helper.
    const [stored] = await run({ json: { headers }, binary: { data: { data: b64, id: "filesystem-v2:abc" } as { data: string } } });
    expect(str(stored.json.rawBody)).toBe(body);

    for (const out of [inline, stored]) {
      expect(str(out.json.canonical)).toBe(
        buildCanonicalString({
          method: "POST",
          pathWithQuery: "/webhook/" + DISPATCH_PATH,
          timestamp: "1800000000",
          idempotencyKey: "event:evt_9",
          rawBody: body,
        }),
      );
    }

    // No binary data: the parsed body is not re-serialised, so the signature check fails closed.
    const [none] = await run({ json: { headers, body: JSON.parse(body) } });
    expect(str(none.json.rawBody)).toBe("");
  });

  it("detects duplicates from workflow static data and remembers the last 500 keys", async () => {
    const store: Record<string, unknown> = {};
    const check = async (key: string) =>
      (await runCode(codeOf(wf, "Check duplicate"), { input: [{ json: { idempotencyKey: key } }], staticData: store }))[0].json
        .duplicate;
    expect(await check("event:a")).toBe(false);
    const remember = (key: string) =>
      runCode(codeOf(wf, "Remember key"), {
        nodes: { "Build canonical string": [{ json: { idempotencyKey: key } }] },
        staticData: store,
      });
    await remember("event:a");
    expect(await check("event:a")).toBe(true);
    expect(await check("event:b")).toBe(false);
    for (let i = 0; i < 500; i++) await remember("event:fill-" + i);
    expect((store.seenKeys as string[]).length).toBe(500);
    expect(await check("event:a")).toBe(false);
  });

  it("builds a status callback that Convex accepts", async () => {
    const secret = "inbound-test-secret-for-unit-tests";
    const now = 1_800_000_000;
    const [out] = await runCode(codeOf(wf, "Build status callback"), {
      input: [{ json: { eventId: "evt_42", eventType: "request.approved" } }],
      now: now * 1000,
    });
    const j = out.json;
    expect(JSON.parse(str(j.rawBody))).toMatchObject({ eventId: "evt_42", kind: "request_notification", status: "sent" });
    expect(str(j.idempotencyKey)).toBe(idempotencyKeys.eventStatus("evt_42", "sent"));
    const hmac = await cryptoNode(secret, str(j.canonical));
    const result = await verifyRequest({
      secret,
      method: "POST",
      url: "https://example.convex.site" + INTEGRATION.paths.eventStatus,
      rawBody: str(j.rawBody),
      headers: new Headers({
        [HMAC.timestampHeader]: str(j.timestamp),
        [HMAC.idempotencyHeader]: str(j.idempotencyKey),
        [HMAC.signatureHeader]: HMAC.signaturePrefix + hmac,
      }),
      nowSeconds: now,
    });
    expect(result).toEqual({ ok: true, idempotencyKey: "status:evt_42:sent" });
    const http = node(wf, "Report status to Convex");
    expect(http.parameters.body).toBe("={{ $('Build status callback').first().json.rawBody }}");
    expect(http.parameters.url).toBe("={{ $('Config').first().json.convexSiteUrl }}" + INTEGRATION.paths.eventStatus);
  });

  it("uses only minimal payload fields for the mock notification", async () => {
    const rawBody = JSON.stringify({
      eventId: "evt_7",
      eventType: "request.approved",
      toolName: "Ladder",
      startDate: "2026-12-20",
      endDate: "2026-12-22",
      recipient: { userId: "u1", displayName: "Ada", role: "borrower" },
    });
    const [out] = await runCode(codeOf(wf, "Mock notify"), {
      nodes: { "Build canonical string": [{ json: { rawBody, idempotencyKey: "event:evt_7" } }] },
    });
    expect(str(out.json.message)).toBe("Hi Ada, your request to borrow Ladder (2026-12-20 to 2026-12-22) was approved.");
    expect(str(out.json.eventId)).toBe("evt_7");
  });
});

describe("overdue reminders workflow", () => {
  const wf = workflows["overdue-reminders.json"];

  it("runs daily at 08:00 and signs calls with the n8n to Convex credential", () => {
    expect(node(wf, "Daily 08:00").parameters).toEqual({
      rule: { interval: [{ field: "days", daysInterval: 1, triggerAtHour: 8, triggerAtMinute: 0 }] },
    });
    for (const name of ["HMAC GET", "HMAC reminder"]) {
      expect(node(wf, name).credentials?.crypto.name).toBe(OUTBOUND_CREDENTIAL);
    }
    expect(node(wf, "POST reminder").onError).toBe("continueErrorOutput");
    const post = node(wf, "POST reminder");
    expect(post.retryOnFail).toBe(true);
    expect(post.maxTries).toBe(3);
    expect(JSON.stringify(post.parameters.options)).not.toContain("neverError");
    // Success output and error output both feed Collect results.
    const outputs = wf.connections["POST reminder"].main;
    expect(outputs).toHaveLength(2);
    expect(outputs[0].map((c) => c.node)).toEqual(["Collect results"]);
    expect(outputs[1].map((c) => c.node)).toEqual(["Collect results"]);
    expect(node(wf, "Any failures?").type).toBe("n8n-nodes-base.if");
    expect(wf.connections["Any failures?"].main[0][0].node).toBe("Stop and Error");
  });

  it("signs the overdue GET so Convex accepts it", async () => {
    const secret = "inbound-test-secret-for-unit-tests";
    const now = 1_800_000_000;
    const [out] = await runCode(codeOf(wf, "Build GET canonical"), {
      input: [{ json: { today: "2026-12-17" } }],
      executionId: "555",
      now: now * 1000,
    });
    const j = out.json;
    expect(str(j.idempotencyKey)).toBe("overdue:2026-12-17:555");
    const result = await verifyRequest({
      secret,
      method: "GET",
      url: "https://example.convex.site" + INTEGRATION.paths.overdueLoans,
      rawBody: "",
      headers: new Headers({
        [HMAC.timestampHeader]: str(j.timestamp),
        [HMAC.idempotencyHeader]: str(j.idempotencyKey),
        [HMAC.signatureHeader]: HMAC.signaturePrefix + (await cryptoNode(secret, str(j.canonical))),
      }),
      nowSeconds: now,
    });
    expect(result.ok).toBe(true);
  });

  it("signs each reminder write-back with the key Convex expects", async () => {
    const secret = "inbound-test-secret-for-unit-tests";
    const now = 1_800_000_000;
    const out = await runCode(codeOf(wf, "Build reminder canonical"), {
      input: [{ json: { loanId: "loan_1" } }, { json: { loanId: "loan_2" } }],
      nodes: { Config: [{ json: { today: "2026-12-17" } }] },
      now: now * 1000,
    });
    expect(out).toHaveLength(2);
    for (const [i, item] of out.entries()) {
      const j = item.json;
      const loanId = "loan_" + (i + 1);
      expect(JSON.parse(str(j.rawBody))).toEqual({ loanId, reminderDate: "2026-12-17", status: "sent" });
      expect(str(j.idempotencyKey)).toBe(idempotencyKeys.reminder(loanId, "2026-12-17"));
      const result = await verifyRequest({
        secret,
        method: "POST",
        url: "https://example.convex.site" + INTEGRATION.paths.reminders,
        rawBody: str(j.rawBody),
        headers: new Headers({
          [HMAC.timestampHeader]: str(j.timestamp),
          [HMAC.idempotencyHeader]: str(j.idempotencyKey),
          [HMAC.signatureHeader]: HMAC.signaturePrefix + (await cryptoNode(secret, str(j.canonical))),
        }),
        nowSeconds: now,
      });
      expect(result.ok).toBe(true);
    }
  });

  it("fails the run when the overdue fetch fails, and counts failed write-backs", async () => {
    await expect(
      runCode(codeOf(wf, "Check overdue response"), { input: [{ json: { statusCode: 401, body: {} } }] }),
    ).rejects.toThrow("HTTP 401");
    const [ok] = await runCode(codeOf(wf, "Check overdue response"), {
      input: [{ json: { statusCode: 200, body: { loans: [{ loanId: "a" }] } } }],
    });
    expect(ok.json.count).toBe(1);
    const [empty] = await runCode(codeOf(wf, "Check overdue response"), { input: [{ json: { statusCode: 200, body: { loans: [] } } }] });
    expect(empty.json.count).toBe(0);

    // Successes arrive from output 0; failed write-backs (4xx/5xx after retries, timeouts,
    // network errors) arrive from the error output as items with an error field.
    const [collected] = await runCode(codeOf(wf, "Collect results"), {
      input: [
        { json: { statusCode: 200 } },
        { json: { statusCode: 201 } },
        { json: { error: { message: "Request failed with status code 409" } } },
        { json: { error: "ETIMEDOUT" } },
        { json: { statusCode: 503 } },
      ],
    });
    expect(collected.json).toEqual({ total: 5, failed: 3 });
    const [allOk] = await runCode(codeOf(wf, "Collect results"), { input: [{ json: { statusCode: 200 } }] });
    expect(allOk.json).toEqual({ total: 1, failed: 0 });
  });
});

describe("error handler workflow", () => {
  const wf = workflows["error-handler.json"];

  it("starts with an Error Trigger and signs with the n8n to Convex credential", () => {
    expect(wf.nodes[0].type).toBe("n8n-nodes-base.errorTrigger");
    expect(node(wf, "HMAC (n8n to Convex)").credentials?.crypto.name).toBe(OUTBOUND_CREDENTIAL);
  });

  it("reports a minimal failure summary with the run key Convex expects", async () => {
    const secret = "inbound-test-secret-for-unit-tests";
    const now = 1_800_000_000;
    const workflowName = "LendLoop – Overdue reminders";
    const [summary] = await runCode(codeOf(wf, "Summarize failure"), {
      input: [
        {
          json: {
            workflow: { name: workflowName },
            execution: { id: "exec/9 x", lastNodeExecuted: "POST reminder", error: { message: "x".repeat(500) } },
          },
        },
      ],
    });
    expect(str(summary.json.detail)).toHaveLength(200);
    const [out] = await runCode(codeOf(wf, "Build error report canonical"), {
      nodes: { "Summarize failure": [summary] },
      now: now * 1000,
    });
    const j = out.json;
    const body = JSON.parse(str(j.rawBody));
    expect(body).toMatchObject({ kind: "error_report", status: "failed", workflow: workflowName, executionId: "exec/9 x" });
    expect(body.detail.length).toBeLessThanOrEqual(200);
    expect(str(j.idempotencyKey)).toBe(idempotencyKeys.run(workflowName, "exec/9 x"));
    const result = await verifyRequest({
      secret,
      method: "POST",
      url: "https://example.convex.site" + INTEGRATION.paths.eventStatus,
      rawBody: str(j.rawBody),
      headers: new Headers({
        [HMAC.timestampHeader]: str(j.timestamp),
        [HMAC.idempotencyHeader]: str(j.idempotencyKey),
        [HMAC.signatureHeader]: HMAC.signaturePrefix + (await cryptoNode(secret, str(j.canonical))),
      }),
      nowSeconds: now,
    });
    expect(result.ok).toBe(true);
  });
});
