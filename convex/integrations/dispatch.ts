import { v } from "convex/values";
import { env, internalAction, internalMutation, internalQuery } from "../_generated/server";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import {
  AUDIT_ACTOR,
  AUDIT_ENTITY,
  AUTOMATION_KIND,
  AUTOMATION_SOURCE,
  AUTOMATION_STATUS,
  DISPATCH,
  DISPATCH_OUTCOMES,
  INTEGRATION_EVENT_STATUS,
  type DispatchOutcome,
} from "../../shared/constants";
import { recordAudit } from "../lib/audit";
import { classifyHttpStatus, decideAfterAttempt, pathWithQuery, webhookUrl } from "../lib/delivery";
import { signRequest } from "../lib/hmac";
import { idempotencyKeys } from "../lib/idempotency";
import { log } from "../lib/logger";
import { literalUnion } from "../lib/validators";

const dispatchOutcomeValidator = literalUnion(DISPATCH_OUTCOMES);

/** Minimal payload sent to n8n (docs/PLAN.md §9.5). No emails, descriptions or messages. */
export interface DispatchPayload {
  eventId: string;
  eventType: Doc<"integrationEvents">["eventType"];
  occurredAt: number;
  requestId: string;
  loanId?: string;
  toolName: string;
  startDate: string;
  endDate: string;
  recipient: { userId: string; displayName: string; role: Doc<"integrationEvents">["recipientRole"] };
}

/** Load an outbox event with the related fields needed for the payload. */
export const loadEvent = internalQuery({
  args: { eventId: v.id("integrationEvents") },
  handler: async (ctx, args) => {
    const event = await ctx.db.get(args.eventId);
    if (event === null) return null;
    const [request, recipient] = await Promise.all([ctx.db.get(event.requestId), ctx.db.get(event.recipientId)]);
    const tool = request === null ? null : await ctx.db.get(request.toolId);
    const payload: DispatchPayload = {
      eventId: event._id,
      eventType: event.eventType,
      occurredAt: event.createdAt,
      requestId: event.requestId,
      ...(event.loanId ? { loanId: event.loanId } : {}),
      toolName: tool?.name ?? "",
      startDate: request?.startDate ?? "",
      endDate: request?.endDate ?? "",
      recipient: {
        userId: event.recipientId,
        displayName: recipient?.name ?? "",
        role: event.recipientRole,
      },
    };
    return { event, payload };
  },
});

function eventSnapshot(event: Doc<"integrationEvents">): Record<string, unknown> {
  return {
    status: event.status,
    attempts: event.attempts,
    lastAttemptAt: event.lastAttemptAt ?? null,
    lastError: event.lastError ?? null,
  };
}

const AUTOMATION_STATUS_FOR_FINAL = {
  [INTEGRATION_EVENT_STATUS.delivered]: AUTOMATION_STATUS.sent,
  [INTEGRATION_EVENT_STATUS.failed]: AUTOMATION_STATUS.failed,
  [INTEGRATION_EVENT_STATUS.skipped]: AUTOMATION_STATUS.skipped,
} as const;

/**
 * Record the outcome of one delivery attempt (docs/PLAN.md §12, §13.5): update the
 * outbox row, and when delivery ends (delivered, failed or skipped) also write an
 * automation log and an audit row. Does nothing if the event already left pending,
 * e.g. because n8n reported its status first.
 */
export const recordAttempt = internalMutation({
  args: {
    eventId: v.id("integrationEvents"),
    outcome: dispatchOutcomeValidator,
    error: v.optional(v.string()),
    /** True when no request was made (delivery disabled), so attempts is not incremented. */
    counted: v.boolean(),
  },
  returns: v.object({ retryInMs: v.union(v.number(), v.null()) }),
  handler: async (ctx, args) => {
    const event = await ctx.db.get(args.eventId);
    if (event === null) {
      log.warn("integration.dispatch.missing", { eventId: args.eventId });
      return { retryInMs: null };
    }
    if (event.status !== INTEGRATION_EVENT_STATUS.pending) {
      log.info("integration.dispatch.already_final", { eventId: event._id, status: event.status });
      return { retryInMs: null };
    }

    const now = Date.now();
    const attempts = event.attempts + (args.counted ? 1 : 0);
    const decision = decideAfterAttempt(args.outcome, attempts);
    const error = args.error?.slice(0, 200);
    await ctx.db.patch(event._id, {
      status: decision.status,
      attempts,
      ...(args.counted ? { lastAttemptAt: now } : {}),
      lastError: decision.status === INTEGRATION_EVENT_STATUS.delivered ? undefined : error,
      updatedAt: now,
    });

    if (decision.retryInMs !== null) {
      log.warn("integration.dispatch.retry_scheduled", {
        eventId: event._id,
        attempts,
        retryInMs: decision.retryInMs,
        error: error ?? null,
      });
      return { retryInMs: decision.retryInMs };
    }

    if (decision.status !== INTEGRATION_EVENT_STATUS.pending) {
      const finalStatus = decision.status as keyof typeof AUTOMATION_STATUS_FOR_FINAL;
      await ctx.db.insert("automationLogs", {
        kind: AUTOMATION_KIND.request_notification,
        status: AUTOMATION_STATUS_FOR_FINAL[finalStatus],
        integrationEventId: event._id,
        requestId: event.requestId,
        ...(event.loanId ? { loanId: event.loanId } : {}),
        idempotencyKey: `dispatch:${event._id}:${decision.status}`,
        source: AUTOMATION_SOURCE.convex,
        ...(error && decision.status !== INTEGRATION_EVENT_STATUS.delivered ? { detail: error } : {}),
        createdAt: now,
      });
    }
    const after = await ctx.db.get(event._id);
    await recordAudit(ctx, {
      actorType: AUDIT_ACTOR.system,
      action: "integration.event_status_changed",
      entityType: AUDIT_ENTITY.integrationEvent,
      entityId: event._id,
      before: eventSnapshot(event),
      after: after ? eventSnapshot(after) : null,
      correlationId: event.idempotencyKey,
      at: now,
    });
    const level = decision.status === INTEGRATION_EVENT_STATUS.failed ? "error" : "info";
    log[level](`integration.dispatch.${decision.status}`, { eventId: event._id, attempts, error: error ?? null });
    return { retryInMs: null };
  },
});

interface DeliveryConfig {
  baseUrl: string;
  path: string;
  secret: string;
}

/** Outbound settings, or the reason delivery is disabled. */
function deliveryConfig(): { ok: true; config: DeliveryConfig } | { ok: false; reason: string } {
  const baseUrl = env.N8N_WEBHOOK_BASE_URL?.trim();
  if (!baseUrl) return { ok: false, reason: "N8N_WEBHOOK_BASE_URL is not set" };
  const secret = env.LENDLOOP_CONVEX_TO_N8N_SECRET;
  if (!secret) return { ok: false, reason: "LENDLOOP_CONVEX_TO_N8N_SECRET is not set" };
  if (secret === env.LENDLOOP_N8N_TO_CONVEX_SECRET) {
    return { ok: false, reason: "LENDLOOP_CONVEX_TO_N8N_SECRET must differ from LENDLOOP_N8N_TO_CONVEX_SECRET" };
  }
  try {
    if (new URL(baseUrl).protocol !== "https:") return { ok: false, reason: "N8N_WEBHOOK_BASE_URL must use https" };
  } catch {
    return { ok: false, reason: "N8N_WEBHOOK_BASE_URL is not a valid URL" };
  }
  return {
    ok: true,
    config: { baseUrl, path: env.N8N_REQUEST_EVENTS_PATH?.trim() || DISPATCH.defaultRequestEventsPath, secret },
  };
}

/** POST the signed payload. Returns the outcome and a short error description. */
async function postSigned(
  config: DeliveryConfig,
  payload: DispatchPayload,
  idempotencyKey: string,
): Promise<{ outcome: DispatchOutcome; error?: string }> {
  const url = webhookUrl(config.baseUrl, config.path);
  const rawBody = JSON.stringify(payload);
  const headers = await signRequest({
    secret: config.secret,
    method: "POST",
    pathWithQuery: pathWithQuery(url),
    rawBody,
    idempotencyKey,
  });
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: rawBody,
      // Never follow redirects, so the signed request and its headers can't be forwarded to another host.
      redirect: "error",
      signal: AbortSignal.timeout(DISPATCH.timeoutMs),
    });
    // The response body is not needed and may echo request data, so discard it.
    await response.body?.cancel();
    const outcome = classifyHttpStatus(response.status);
    return outcome === "delivered" ? { outcome } : { outcome, error: `HTTP ${response.status}` };
  } catch (error) {
    const name = error instanceof Error ? error.name : "NonError";
    return { outcome: "retry", error: name === "TimeoutError" ? "Request timed out" : "Network error" };
  }
}

/**
 * Deliver an outbound notification event to the n8n webhook (docs/PLAN.md §13.5).
 * Signs the payload with LENDLOOP_CONVEX_TO_N8N_SECRET and POSTs it to
 * `${N8N_WEBHOOK_BASE_URL}${N8N_REQUEST_EVENTS_PATH}`. Retryable failures are
 * rescheduled with backoff; every attempt outcome is recorded by recordAttempt.
 */
export const dispatchEvent = internalAction({
  args: { eventId: v.id("integrationEvents") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const loaded = await ctx.runQuery(internal.integrations.dispatch.loadEvent, { eventId: args.eventId });
    if (loaded === null) {
      log.warn("integration.dispatch.missing", { eventId: args.eventId });
      return null;
    }
    const { event, payload } = loaded;
    if (event.status !== INTEGRATION_EVENT_STATUS.pending) {
      log.info("integration.dispatch.already_final", { eventId: event._id, status: event.status });
      return null;
    }

    const config = deliveryConfig();
    if (!config.ok) {
      log.info("integration.dispatch.disabled", { eventId: event._id, reason: config.reason });
      await ctx.runMutation(internal.integrations.dispatch.recordAttempt, {
        eventId: event._id,
        outcome: "skipped",
        error: config.reason,
        counted: false,
      });
      return null;
    }

    const result = await postSigned(config.config, payload, event.idempotencyKey || idempotencyKeys.event(event._id));
    const { retryInMs } = await ctx.runMutation(internal.integrations.dispatch.recordAttempt, {
      eventId: event._id,
      outcome: result.outcome,
      ...(result.error ? { error: result.error } : {}),
      counted: true,
    });
    if (retryInMs !== null) {
      await ctx.scheduler.runAfter(retryInMs, internal.integrations.dispatch.dispatchEvent, { eventId: event._id });
    }
    return null;
  },
});
