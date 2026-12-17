import { env, httpAction, type ActionCtx } from "../_generated/server";
import { log } from "./logger";
import { verifyRequest } from "./hmac";

/**
 * Shared plumbing for the signed integration endpoints (docs/PLAN.md §13.4).
 * Every endpoint goes through signedEndpoint, so verification, logging and error
 * responses are implemented once.
 */

export interface VerifiedRequest {
  url: URL;
  rawBody: string;
  idempotencyKey: string;
}

export type SignedHandler = (ctx: ActionCtx, request: VerifiedRequest) => Promise<Response>;

export function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

export const httpErrors = {
  invalidRequest: (detail: string) => jsonResponse(400, { error: "invalid_request", detail }),
  unauthorized: () => jsonResponse(401, { error: "unauthorized" }),
  notFound: (detail: string) => jsonResponse(404, { error: "not_found", detail }),
  internal: () => jsonResponse(500, { error: "internal_error" }),
  unavailable: () => jsonResponse(503, { error: "integration_disabled" }),
} as const;

export type SecretResult = { ok: true; secret: string } | { ok: false; reason: "secret_unset" | "secret_reused" };

/**
 * Inbound secret (n8n -> Convex). Directions must use different secrets, so the
 * endpoints refuse to run when it equals the outbound secret.
 */
export function inboundSecret(): SecretResult {
  const secret = env.LENDLOOP_N8N_TO_CONVEX_SECRET;
  if (!secret) return { ok: false, reason: "secret_unset" };
  if (secret === env.LENDLOOP_CONVEX_TO_N8N_SECRET) return { ok: false, reason: "secret_reused" };
  return { ok: true, secret };
}

/**
 * Wrap a handler with HMAC verification over the raw request body. The handler only
 * runs after the signature checks pass. Failures are logged as structured warnings
 * with a reason code; the secret, signature and body are never logged.
 */
export function signedEndpoint(endpoint: string, handler: SignedHandler) {
  return httpAction(async (ctx, request) => {
    const secret = inboundSecret();
    if (!secret.ok) {
      log.error("integration.http.misconfigured", { endpoint, reason: secret.reason });
      return httpErrors.unavailable();
    }
    const rawBody = await request.text();
    const result = await verifyRequest({
      secret: secret.secret,
      method: request.method,
      url: request.url,
      rawBody,
      headers: request.headers,
    });
    if (!result.ok) {
      log.warn("integration.http.rejected", { endpoint, method: request.method, reason: result.reason });
      return httpErrors.unauthorized();
    }
    log.info("integration.http.verified", { endpoint, method: request.method, idempotencyKey: result.idempotencyKey });
    try {
      return await handler(ctx, { url: new URL(request.url), rawBody, idempotencyKey: result.idempotencyKey });
    } catch (error) {
      log.error("integration.http.failed", {
        endpoint,
        idempotencyKey: result.idempotencyKey,
        // Error messages can echo request data, so log only the error name.
        errorName: error instanceof Error ? error.name : "NonError",
        message: "Unhandled error while handling a signed integration request.",
      });
      return httpErrors.internal();
    }
  });
}

/** Parse a raw body as a JSON object, or null when it is not one. */
export function parseJsonObject(rawBody: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(rawBody);
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** A non-empty string no longer than max, or null. */
export function boundedString(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= max ? trimmed : null;
}

/** Narrow an unknown value to one of the allowed string literals. */
export function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | null {
  return typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : null;
}
