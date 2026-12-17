#!/usr/bin/env node
/**
 * Print a signed curl command for a LendLoop integration endpoint, for manual testing
 * (docs/PLAN.md §14 and §19 step 10).
 *
 *   node scripts/sign-request.mjs GET /integrations/loans/overdue
 *   node scripts/sign-request.mjs GET "/integrations/loans/overdue?limit=50"
 *   node scripts/sign-request.mjs POST /integrations/reminders \
 *     '{"loanId":"<loanId>","reminderDate":"2026-12-17","status":"sent"}' "reminder:<loanId>:2026-12-17"
 *
 * Reads two variables from your local shell (never from files):
 *   LENDLOOP_N8N_TO_CONVEX_SECRET  the inbound secret set on the Convex deployment
 *   LENDLOOP_CONVEX_SITE_URL       https://<deployment>.convex.site
 * The optional last argument is the idempotency key; it defaults to manual:<uuid>.
 *
 * Self-contained so it runs on plain Node. It mirrors convex/lib/hmac.ts and the header
 * names in shared/constants.ts; tests/hmac.test.ts fails if they drift apart.
 */
import { createHmac, randomUUID } from "node:crypto";
import { argv, env, exit, stderr, stdout } from "node:process";
import { pathToFileURL } from "node:url";

export const HEADER_NAMES = {
  timestamp: "x-lendloop-timestamp",
  idempotencyKey: "x-lendloop-idempotency-key",
  signature: "x-lendloop-signature",
};
export const SIGNATURE_PREFIX = "v1=";

/** v1\n{METHOD}\n{PATH_WITH_QUERY}\n{TIMESTAMP}\n{IDEMPOTENCY_KEY}\n{RAW_BODY} */
export function canonicalString({ method, pathWithQuery, timestamp, idempotencyKey, rawBody }) {
  return ["v1", method.toUpperCase(), pathWithQuery, timestamp, idempotencyKey, rawBody].join("\n");
}

export function signedHeaders({ secret, method, pathWithQuery, rawBody, idempotencyKey, nowSeconds }) {
  const timestamp = String(nowSeconds ?? Math.floor(Date.now() / 1000));
  const message = canonicalString({ method, pathWithQuery, timestamp, idempotencyKey, rawBody });
  const signature = SIGNATURE_PREFIX + createHmac("sha256", secret).update(message, "utf8").digest("hex");
  return {
    [HEADER_NAMES.timestamp]: timestamp,
    [HEADER_NAMES.idempotencyKey]: idempotencyKey,
    [HEADER_NAMES.signature]: signature,
  };
}

function shellQuote(value) {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

export function curlCommand({ baseUrl, method, pathWithQuery, rawBody, headers }) {
  const parts = ["curl", "-sS", "-X", method.toUpperCase()];
  for (const [name, value] of Object.entries(headers)) parts.push("-H", shellQuote(`${name}: ${value}`));
  if (rawBody) parts.push("-H", shellQuote("Content-Type: application/json"), "--data-raw", shellQuote(rawBody));
  parts.push(shellQuote(baseUrl.replace(/\/+$/, "") + pathWithQuery));
  return parts.join(" ");
}

function main() {
  const [method, pathWithQuery, rawBody = "", key] = argv.slice(2);
  if (!method || !pathWithQuery || !pathWithQuery.startsWith("/")) {
    stderr.write("Usage: node scripts/sign-request.mjs <GET|POST> <path?query> [rawJsonBody] [idempotencyKey]\n");
    exit(1);
  }
  const secret = env.LENDLOOP_N8N_TO_CONVEX_SECRET;
  const baseUrl = env.LENDLOOP_CONVEX_SITE_URL;
  if (!secret || !baseUrl) {
    stderr.write("Set LENDLOOP_N8N_TO_CONVEX_SECRET and LENDLOOP_CONVEX_SITE_URL in your shell first.\n");
    exit(1);
  }
  const idempotencyKey = key ?? `manual:${randomUUID()}`;
  const headers = signedHeaders({ secret, method, pathWithQuery, rawBody, idempotencyKey });
  stdout.write(`${curlCommand({ baseUrl, method, pathWithQuery, rawBody, headers })}\n`);
}

if (argv[1] && import.meta.url === pathToFileURL(argv[1]).href) main();
