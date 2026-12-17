import { HMAC } from "../../shared/constants";

/**
 * HMAC-SHA256 request signing and verification (docs/PLAN.md §14).
 *
 * Canonical string: v1\n{METHOD}\n{PATH_WITH_QUERY}\n{TIMESTAMP}\n{IDEMPOTENCY_KEY}\n{RAW_BODY}
 * Signature header: "v1=" + lowercase hex HMAC-SHA256 of the canonical string.
 *
 * Each direction uses its own secret: LENDLOOP_N8N_TO_CONVEX_SECRET verifies inbound
 * calls, LENDLOOP_CONVEX_TO_N8N_SECRET signs outbound webhooks (deferred D1). Callers
 * pass the secret in; this module never reads env vars, logs, or returns secrets.
 * Uses Web Crypto only, so it runs in the Convex runtime without "use node".
 */

export interface SignedHeaders {
  timestamp: string;
  idempotencyKey: string;
  signature: string;
}

export type VerifyFailureReason = "missing_headers" | "bad_timestamp" | "expired" | "bad_signature";

export type VerifyResult = { ok: true; idempotencyKey: string } | { ok: false; reason: VerifyFailureReason };

const CANONICAL_VERSION = "v1";
const TIMESTAMP_PATTERN = /^\d{1,12}$/;
const encoder = new TextEncoder();

export function buildCanonicalString(p: {
  method: string;
  pathWithQuery: string;
  timestamp: string;
  idempotencyKey: string;
  rawBody: string;
}): string {
  return [CANONICAL_VERSION, p.method.toUpperCase(), p.pathWithQuery, p.timestamp, p.idempotencyKey, p.rawBody].join("\n");
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  if (secret.length === 0) throw new Error("HMAC secret must not be empty.");
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(message)));
  let hex = "";
  for (const byte of signature) hex += byte.toString(16).padStart(2, "0");
  return hex;
}

/**
 * Constant-time string comparison. Web Crypto has no timingSafeEqual, so XOR every
 * character code and check the accumulator. Length is not secret (fixed-size hex).
 */
export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function nowInSeconds(nowMs: number = Date.now()): number {
  return Math.floor(nowMs / 1000);
}

/** Path plus query string of a request URL, as used in the canonical string. */
export function pathWithQueryOf(url: string): string {
  const parsed = new URL(url);
  return parsed.pathname + parsed.search;
}

async function computeSignature(
  secret: string,
  p: { method: string; pathWithQuery: string; timestamp: string; idempotencyKey: string; rawBody: string },
): Promise<string> {
  return HMAC.signaturePrefix + (await hmacSha256Hex(secret, buildCanonicalString(p)));
}

/** Header record for a signed request (header names from shared/constants.ts). */
export function toHeaderRecord(headers: SignedHeaders): Record<string, string> {
  return {
    [HMAC.timestampHeader]: headers.timestamp,
    [HMAC.idempotencyHeader]: headers.idempotencyKey,
    [HMAC.signatureHeader]: headers.signature,
  };
}

export async function signRequest(p: {
  secret: string;
  method: string;
  pathWithQuery: string;
  rawBody: string;
  idempotencyKey: string;
  nowSeconds?: number;
}): Promise<Record<string, string>> {
  const timestamp = String(p.nowSeconds ?? nowInSeconds());
  const signature = await computeSignature(p.secret, { ...p, timestamp });
  return toHeaderRecord({ timestamp, idempotencyKey: p.idempotencyKey, signature });
}

/**
 * Verify a signed request against its raw body. Checks run in order: headers present,
 * timestamp format, replay window (±HMAC.toleranceSeconds), then the signature.
 */
export async function verifyRequest(p: {
  secret: string;
  method: string;
  url: string;
  rawBody: string;
  headers: Headers;
  nowSeconds?: number;
}): Promise<VerifyResult> {
  const timestamp = p.headers.get(HMAC.timestampHeader);
  const idempotencyKey = p.headers.get(HMAC.idempotencyHeader);
  const signature = p.headers.get(HMAC.signatureHeader);
  if (!timestamp || !idempotencyKey || !signature) return { ok: false, reason: "missing_headers" };
  if (!TIMESTAMP_PATTERN.test(timestamp)) return { ok: false, reason: "bad_timestamp" };

  const now = p.nowSeconds ?? nowInSeconds();
  if (Math.abs(now - Number(timestamp)) > HMAC.toleranceSeconds) return { ok: false, reason: "expired" };
  if (!signature.startsWith(HMAC.signaturePrefix)) return { ok: false, reason: "bad_signature" };

  const expected = await computeSignature(p.secret, {
    method: p.method,
    pathWithQuery: pathWithQueryOf(p.url),
    timestamp,
    idempotencyKey,
    rawBody: p.rawBody,
  });
  return constantTimeEqual(expected, signature) ? { ok: true, idempotencyKey } : { ok: false, reason: "bad_signature" };
}
