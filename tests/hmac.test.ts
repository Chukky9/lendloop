import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  buildCanonicalString,
  constantTimeEqual,
  hmacSha256Hex,
  pathWithQueryOf,
  signRequest,
  verifyRequest,
} from "../convex/lib/hmac";
import { HEADER_NAMES, SIGNATURE_PREFIX, curlCommand, signedHeaders } from "../scripts/sign-request.mjs";
import { HMAC } from "../shared/constants";

const SECRET = "inbound-test-secret-0123456789abcdef";
const OTHER_SECRET = "outbound-test-secret-fedcba9876543210";
const NOW = 1_800_000_000;
const BASE = "https://example.convex.site";
const PATH = "/integrations/reminders";
const BODY = JSON.stringify({ loanId: "jd7abc", reminderDate: "2026-12-17", status: "sent" });
const KEY = "reminder:jd7abc:2026-12-17";

function nodeHex(secret: string, message: string): string {
  return createHmac("sha256", secret).update(message, "utf8").digest("hex");
}

interface Case {
  method?: string;
  path?: string;
  body?: string;
  key?: string;
  signedAt?: number;
  verifyAt?: number;
  signSecret?: string;
  verifySecret?: string;
  mutate?: (headers: Headers) => void;
  sendPath?: string;
  sendMethod?: string;
  sendBody?: string;
}

/** Sign with one set of inputs, optionally tamper, then verify. */
async function roundTrip(c: Case = {}) {
  const method = c.method ?? "POST";
  const path = c.path ?? PATH;
  const body = c.body ?? BODY;
  const headers = new Headers(
    await signRequest({
      secret: c.signSecret ?? SECRET,
      method,
      pathWithQuery: path,
      rawBody: body,
      idempotencyKey: c.key ?? KEY,
      nowSeconds: c.signedAt ?? NOW,
    }),
  );
  c.mutate?.(headers);
  return await verifyRequest({
    secret: c.verifySecret ?? SECRET,
    method: c.sendMethod ?? method,
    url: BASE + (c.sendPath ?? path),
    rawBody: c.sendBody ?? body,
    headers,
    nowSeconds: c.verifyAt ?? NOW,
  });
}

describe("canonical string and digest", () => {
  it("builds the v1 canonical string with LF separators and an uppercase method", () => {
    expect(
      buildCanonicalString({ method: "post", pathWithQuery: "/a?b=1", timestamp: "10", idempotencyKey: "k", rawBody: "{}" }),
    ).toBe("v1\nPOST\n/a?b=1\n10\nk\n{}");
    expect(
      buildCanonicalString({ method: "GET", pathWithQuery: "/a", timestamp: "10", idempotencyKey: "k", rawBody: "" }),
    ).toBe("v1\nGET\n/a\n10\nk\n");
  });

  it("matches Node's createHmac for ASCII, empty and multi-byte input", async () => {
    for (const message of ["", "hello", BODY, "naïve ✓ café", "line1\nline2"]) {
      expect(await hmacSha256Hex(SECRET, message)).toBe(nodeHex(SECRET, message));
    }
  });

  it("refuses an empty secret", async () => {
    await expect(hmacSha256Hex("", "x")).rejects.toThrow("must not be empty");
  });

  it("keeps the path and query exactly", () => {
    expect(pathWithQueryOf(`${BASE}/integrations/loans/overdue?limit=50`)).toBe("/integrations/loans/overdue?limit=50");
    expect(pathWithQueryOf(`${BASE}/integrations/loans/overdue`)).toBe("/integrations/loans/overdue");
  });
});

describe("constantTimeEqual", () => {
  it("compares by value and rejects length mismatches", () => {
    expect(constantTimeEqual("abc", "abc")).toBe(true);
    expect(constantTimeEqual("", "")).toBe(true);
    expect(constantTimeEqual("abc", "abd")).toBe(false);
    expect(constantTimeEqual("abc", "abcd")).toBe(false);
    expect(constantTimeEqual("v1=00", "v1=0")).toBe(false);
  });
});

describe("signRequest", () => {
  it("returns the three headers with a v1= lowercase hex signature over the canonical string", async () => {
    const headers = await signRequest({
      secret: SECRET,
      method: "POST",
      pathWithQuery: PATH,
      rawBody: BODY,
      idempotencyKey: KEY,
      nowSeconds: NOW,
    });
    const expected = nodeHex(SECRET, `v1\nPOST\n${PATH}\n${NOW}\n${KEY}\n${BODY}`);
    expect(headers).toEqual({
      [HMAC.timestampHeader]: String(NOW),
      [HMAC.idempotencyHeader]: KEY,
      [HMAC.signatureHeader]: `${HMAC.signaturePrefix}${expected}`,
    });
    expect(headers[HMAC.signatureHeader]).toMatch(/^v1=[0-9a-f]{64}$/);
  });
});

describe("verifyRequest", () => {
  it("accepts a valid POST and GET with a query string", async () => {
    expect(await roundTrip()).toEqual({ ok: true, idempotencyKey: KEY });
    expect(
      await roundTrip({ method: "GET", path: "/integrations/loans/overdue?limit=5", body: "", key: "overdue:run-1" }),
    ).toEqual({ ok: true, idempotencyKey: "overdue:run-1" });
  });

  it("rejects any tampering with the signed parts", async () => {
    const bad = { ok: false, reason: "bad_signature" };
    expect(await roundTrip({ sendBody: BODY.replace("sent", "failed") })).toEqual(bad);
    expect(await roundTrip({ sendBody: `${BODY} ` })).toEqual(bad);
    expect(await roundTrip({ sendPath: "/integrations/events/status" })).toEqual(bad);
    expect(await roundTrip({ method: "GET", path: "/x?limit=5", body: "", sendPath: "/x?limit=500" })).toEqual(bad);
    expect(await roundTrip({ sendMethod: "PUT" })).toEqual(bad);
    expect(await roundTrip({ mutate: (h) => h.set(HMAC.idempotencyHeader, "reminder:other:2026-12-17") })).toEqual(bad);
    expect(await roundTrip({ mutate: (h) => h.set(HMAC.timestampHeader, String(NOW + 1)) })).toEqual(bad);
    expect(
      await roundTrip({
        mutate: (h) => {
          const sig = h.get(HMAC.signatureHeader) ?? "";
          h.set(HMAC.signatureHeader, sig.slice(0, -1) + (sig.endsWith("0") ? "1" : "0"));
        },
      }),
    ).toEqual(bad);
  });

  it("rejects a signature made with the wrong secret (e.g. the other direction's)", async () => {
    expect(await roundTrip({ signSecret: OTHER_SECRET })).toEqual({ ok: false, reason: "bad_signature" });
  });

  it("rejects a missing prefix or uppercase hex", async () => {
    const strip = (h: Headers) => h.set(HMAC.signatureHeader, (h.get(HMAC.signatureHeader) ?? "").slice(3));
    const upper = (h: Headers) => h.set(HMAC.signatureHeader, `v1=${(h.get(HMAC.signatureHeader) ?? "").slice(3).toUpperCase()}`);
    expect(await roundTrip({ mutate: strip })).toEqual({ ok: false, reason: "bad_signature" });
    expect(await roundTrip({ mutate: upper })).toEqual({ ok: false, reason: "bad_signature" });
  });

  it("enforces the ±300 s replay window", async () => {
    const tolerance = HMAC.toleranceSeconds;
    expect(await roundTrip({ signedAt: NOW - tolerance })).toMatchObject({ ok: true });
    expect(await roundTrip({ signedAt: NOW + tolerance })).toMatchObject({ ok: true });
    expect(await roundTrip({ signedAt: NOW - tolerance - 1 })).toEqual({ ok: false, reason: "expired" }); // stale
    expect(await roundTrip({ signedAt: NOW + tolerance + 1 })).toEqual({ ok: false, reason: "expired" }); // future
  });

  it("rejects missing or empty headers", async () => {
    for (const name of [HMAC.timestampHeader, HMAC.idempotencyHeader, HMAC.signatureHeader]) {
      expect(await roundTrip({ mutate: (h) => h.delete(name) })).toEqual({ ok: false, reason: "missing_headers" });
      expect(await roundTrip({ mutate: (h) => h.set(name, "") })).toEqual({ ok: false, reason: "missing_headers" });
    }
  });

  it("rejects malformed timestamps", async () => {
    for (const value of ["abc", "1.5", "-5", "1e9", "0x6b49d200"]) {
      expect(await roundTrip({ mutate: (h) => h.set(HMAC.timestampHeader, value) })).toEqual({
        ok: false,
        reason: "bad_timestamp",
      });
    }
  });

  it("treats header names case-insensitively", async () => {
    const signed = await signRequest({ secret: SECRET, method: "POST", pathWithQuery: PATH, rawBody: BODY, idempotencyKey: KEY, nowSeconds: NOW });
    const headers = new Headers({
      "X-LendLoop-Timestamp": signed[HMAC.timestampHeader],
      "X-LendLoop-Idempotency-Key": signed[HMAC.idempotencyHeader],
      "X-LendLoop-Signature": signed[HMAC.signatureHeader],
    });
    expect(await verifyRequest({ secret: SECRET, method: "POST", url: BASE + PATH, rawBody: BODY, headers, nowSeconds: NOW })).toMatchObject({ ok: true });
  });
});

describe("scripts/sign-request.mjs", () => {
  it("uses the same header names and prefix as shared/constants.ts", () => {
    expect(HEADER_NAMES).toEqual({
      timestamp: HMAC.timestampHeader,
      idempotencyKey: HMAC.idempotencyHeader,
      signature: HMAC.signatureHeader,
    });
    expect(SIGNATURE_PREFIX).toBe(HMAC.signaturePrefix);
  });

  it("produces exactly the headers the Convex helper produces", async () => {
    for (const [method, path, body] of [
      ["POST", PATH, BODY],
      ["GET", "/integrations/loans/overdue?limit=50", ""],
    ] as const) {
      const input = { secret: SECRET, method, pathWithQuery: path, rawBody: body, idempotencyKey: KEY, nowSeconds: NOW };
      expect(signedHeaders(input)).toEqual(await signRequest(input));
    }
  });

  it("prints a curl command with quoted headers and body", () => {
    const headers = signedHeaders({ secret: SECRET, method: "POST", pathWithQuery: PATH, rawBody: BODY, idempotencyKey: KEY, nowSeconds: NOW });
    const curl = curlCommand({ baseUrl: `${BASE}/`, method: "post", pathWithQuery: PATH, rawBody: BODY, headers });
    expect(curl).toContain("curl -sS -X POST");
    expect(curl).toContain(`-H '${HMAC.idempotencyHeader}: ${KEY}'`);
    expect(curl).toContain(`--data-raw '${BODY}'`);
    expect(curl.endsWith(`'${BASE}${PATH}'`)).toBe(true);
  });
});
