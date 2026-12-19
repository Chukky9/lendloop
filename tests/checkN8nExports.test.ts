import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkDirectory, checkExportText, EXPECTED_FILES } from "@/scripts/check-n8n-exports.mjs";

/**
 * Tests for scripts/check-n8n-exports.mjs. Failing fixtures are built in a temporary
 * directory from a clean export, so no bad export is kept in the repository.
 */

const SCRIPT = join(process.cwd(), "scripts/check-n8n-exports.mjs");
const EXPORTS = join(process.cwd(), "n8n/workflows");
const clean = () => JSON.parse(readFileSync(join(EXPORTS, "request-notification.json"), "utf8"));

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function fixtureDir(files: Record<string, unknown>): string {
  const dir = mkdtempSync(join(tmpdir(), "n8n-exports-"));
  dirs.push(dir);
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(dir, name), typeof content === "string" ? content : JSON.stringify(content, null, 2));
  }
  return dir;
}

function run(dir?: string) {
  const res = spawnSync(process.execPath, dir ? [SCRIPT, dir] : [SCRIPT], { encoding: "utf8" });
  return { code: res.status, out: res.stdout + res.stderr };
}

type Wf = ReturnType<typeof clean>;
const cryptoNode = (wf: Wf) => wf.nodes.find((n: { credentials?: unknown }) => n.credentials);

describe("check-n8n-exports", () => {
  it("passes on the committed exports", () => {
    expect(checkDirectory(EXPORTS)).toMatchObject({ ok: true });
    const res = run();
    expect(res.code).toBe(0);
    expect(res.out).toContain("n8n exports are clean.");
  });

  const cases: { name: string; mutate: (wf: Wf) => void; expect: RegExp }[] = [
    { name: "workflow id", mutate: (wf) => (wf.id = "aBcD1234"), expect: /forbidden key "id"/ },
    { name: "version id", mutate: (wf) => (wf.versionId = "0f9c"), expect: /forbidden key "versionId"/ },
    { name: "webhook id", mutate: (wf) => (wf.nodes[0].webhookId = "6f1e"), expect: /forbidden key "webhookId"/ },
    { name: "node id", mutate: (wf) => (wf.nodes[0].id = "node-1"), expect: /forbidden key "id"/ },
    { name: "static data", mutate: (wf) => (wf.staticData = { global: { seenKeys: [] } }), expect: /staticData/ },
    { name: "pin data", mutate: (wf) => (wf.pinData = { Webhook: [] }), expect: /pinData/ },
    { name: "meta", mutate: (wf) => (wf.meta = { instanceId: "abc" }), expect: /meta/ },
    { name: "shared owners", mutate: (wf) => (wf.shared = [{ role: "owner" }]), expect: /shared/ },
    { name: "tags", mutate: (wf) => (wf.tags = ["lendloop"]), expect: /tags/ },
    {
      name: "error workflow reference",
      mutate: (wf) => (wf.settings.errorWorkflow = "12"),
      expect: /errorWorkflow/,
    },
    {
      name: "credential id",
      mutate: (wf) => (cryptoNode(wf).credentials.crypto.id = "9"),
      expect: /referenced by name only/,
    },
    {
      name: "unknown credential name",
      mutate: (wf) => (cryptoNode(wf).credentials.crypto.name = "My personal credential"),
      expect: /unexpected credential name/,
    },
    {
      name: "real Convex URL",
      mutate: (wf) => (cryptoNode(wf).notes = "https://happy-otter-123.convex.site"),
      expect: /URL other than the placeholder/,
    },
    {
      name: "n8n instance URL",
      mutate: (wf) => (cryptoNode(wf).notes = "https://example.app.n8n.cloud/webhook/x"),
      expect: /URL other than the placeholder/,
    },
    {
      name: "Clerk secret",
      mutate: (wf) => (cryptoNode(wf).notes = "sk_" + "test_" + "abc123XYZ"),
      expect: /Clerk secret key/,
    },
    {
      name: "long hex secret",
      mutate: (wf) => (cryptoNode(wf).notes = "a".repeat(64)),
      expect: /long hex string/,
    },
    {
      name: "assigned secret",
      mutate: (wf) => (cryptoNode(wf).notes = "LENDLOOP_N8N_TO_CONVEX_SECRET=hunter2secret"),
      expect: /secret-like name/,
    },
    {
      name: "email address",
      mutate: (wf) => (cryptoNode(wf).notes = "owner@example.com"),
      expect: /email address/,
    },
    {
      name: "JWT",
      mutate: (wf) => (cryptoNode(wf).notes = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcde"),
      expect: /JWT/,
    },
  ];

  for (const c of cases) {
    it("fails on " + c.name, () => {
      const wf = clean();
      c.mutate(wf);
      const problems = checkExportText(JSON.stringify(wf));
      expect(problems.join("\n")).toMatch(c.expect);

      const dir = fixtureDir({ "request-notification.json": wf });
      expect(checkDirectory(dir).ok).toBe(false);
      const res = run(dir);
      expect(res.code).toBe(1);
      expect(res.out).toContain("FAIL  request-notification.json");
    });
  }

  const extraCases: { name: string; note: string; expect: RegExp }[] = [
    {
      name: "long bare base64 string",
      note: "dGhpc0lzQVNlY3JldEtleUZvclVuaXRUZXN0czEyMw==",
      expect: /long base64-like string/,
    },
    {
      name: "long base64url string",
      note: "QWxhZGRpbjpvcGVuIHNlc2FtZS1LZXlfMTIzNDU2Nzg5MA",
      expect: /long base64-like string/,
    },
    { name: "Bearer authorization header", note: "Authorization: Bearer abc123XYZ789token", expect: /Bearer authorization header/ },
    { name: "Basic authorization header", note: "authorization: Basic dXNlcjpwYXNzd29yZA==", expect: /Basic .* authorization header/ },
  ];
  for (const c of extraCases) {
    it("fails on " + c.name, () => {
      const wf = clean();
      cryptoNode(wf).notes = c.note;
      expect(checkExportText(JSON.stringify(wf)).join("\n")).toMatch(c.expect);
      const dir = fixtureDir({ "request-notification.json": wf });
      const res = run(dir);
      expect(res.code).toBe(1);
      expect(res.out).toContain("FAIL  request-notification.json");
    });
  }

  it("does not flag base64 decode calls, header names or long identifiers in Code nodes", () => {
    const wf = clean();
    cryptoNode(wf).notes =
      "Buffer.from(binary.data.data, 'base64').toString('utf8'); headers['x-lendloop-idempotency-key']; " +
      "const basicCheck = 1; bearer; Basic; aVeryLongCamelCaseIdentifierWithoutDigitsABCDEF; " +
      "/integrations/loans/overdue; LENDLOOP_N8N_TO_CONVEX_SECRET";
    expect(checkExportText(JSON.stringify(wf))).toEqual([]);
  });

  it("fails when an expected workflow file is missing from the default directory check", () => {
    const all = Object.fromEntries(
      EXPECTED_FILES.map((f) => [f, readFileSync(join(EXPORTS, f), "utf8")]),
    );
    expect(checkDirectory(fixtureDir(all), { requireExpected: true }).ok).toBe(true);

    const partial = { ...all };
    delete partial["error-handler.json"];
    const dir = fixtureDir(partial);
    const result = checkDirectory(dir, { requireExpected: true });
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).toContain("missing expected file error-handler.json");
    // A custom directory (fixtures) is not required to hold all three files.
    expect(checkDirectory(dir).ok).toBe(true);
    expect(run(dir).code).toBe(0);
  });

  const cryptoCases: { name: string; mutate: (n: Wf) => void; expect: RegExp }[] = [
    { name: "Crypto node typeVersion 1", mutate: (n) => (n.typeVersion = 1), expect: /must be typeVersion 2/ },
    {
      name: "Crypto node typeVersion 1 with an inline secret",
      mutate: (n) => {
        n.typeVersion = 1;
        n.parameters.secret = "inline-value";
      },
      expect: /inline secret field "secret"/,
    },
    {
      name: "Crypto v2 node with an inline secret field",
      mutate: (n) => (n.parameters.hmacSecret = "inline-value"),
      expect: /inline secret field "hmacSecret"/,
    },
    { name: "Crypto node without credentials", mutate: (n) => delete n.credentials, expect: /must reference a Crypto credential/ },
    {
      name: "Crypto node with the wrong credential type key",
      mutate: (n) => {
        n.credentials = { cryptoV2: { name: "LendLoop n8n→Convex HMAC" } };
      },
      expect: /must reference a Crypto credential/,
    },
    {
      name: "Crypto node credential without a name",
      mutate: (n) => (n.credentials.crypto = {}),
      expect: /must have a name|unexpected credential name/,
    },
  ];
  for (const c of cryptoCases) {
    it("fails on " + c.name, () => {
      const wf = clean();
      for (const n of wf.nodes.filter((x: { type: string }) => x.type === "n8n-nodes-base.crypto")) c.mutate(n);
      expect(checkExportText(JSON.stringify(wf)).join("\n")).toMatch(c.expect);
      const res = run(fixtureDir({ "request-notification.json": wf }));
      expect(res.code).toBe(1);
    });
  }

  it("passes Crypto v2 nodes that reference credentials by name only", () => {
    const wf = clean();
    const nodes = wf.nodes.filter((x: { type: string }) => x.type === "n8n-nodes-base.crypto");
    expect(nodes.length).toBeGreaterThan(0);
    for (const n of nodes) {
      expect(n.typeVersion).toBe(2);
      expect(Object.keys(n.credentials)).toEqual(["crypto"]);
      expect(Object.keys(n.credentials.crypto)).toEqual(["name"]);
    }
    expect(checkExportText(JSON.stringify(wf))).toEqual([]);
  });

  it("fails on invalid JSON", () => {
    expect(checkExportText("{ not json").join("\n")).toMatch(/invalid JSON/);
    const res = run(fixtureDir({ "broken.json": "{ not json" }));
    expect(res.code).toBe(1);
  });

  it("fails on an empty or missing directory", () => {
    expect(checkDirectory(fixtureDir({})).ok).toBe(false);
    expect(run(join(tmpdir(), "does-not-exist-n8n")).code).toBe(1);
  });

  it("allows the placeholder Convex URL and parameter label ids", () => {
    const text = readFileSync(join(EXPORTS, "request-notification.json"), "utf8");
    expect(text).toContain("https://your-deployment.convex.site");
    expect(text).toMatch(/"id": "Signature valid\?-cond"/);
    expect(checkExportText(text)).toEqual([]);
  });
});
