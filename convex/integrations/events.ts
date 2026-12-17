import { v } from "convex/values";
import { internalMutation } from "../_generated/server";
import type { Doc } from "../_generated/dataModel";
import {
  AUDIT_ACTOR,
  AUDIT_ENTITY,
  AUTOMATION_SOURCE,
  AUTOMATION_STATUS,
  type EventResultStatus,
  INTEGRATION_EVENT_STATUS,
  type IntegrationEventStatus,
} from "../../shared/constants";
import { recordAudit } from "../lib/audit";
import { log } from "../lib/logger";
import { automationKindValidator, eventResultStatusValidator } from "../lib/validators";

/** Outbox status for each result n8n can report. */
const EVENT_STATUS_FOR_RESULT: Record<EventResultStatus, IntegrationEventStatus> = {
  [AUTOMATION_STATUS.sent]: INTEGRATION_EVENT_STATUS.delivered,
  [AUTOMATION_STATUS.failed]: INTEGRATION_EVENT_STATUS.failed,
  [AUTOMATION_STATUS.skipped]: INTEGRATION_EVENT_STATUS.skipped,
};

function eventSnapshot(event: Doc<"integrationEvents">): Record<string, unknown> {
  return {
    status: event.status,
    attempts: event.attempts,
    lastAttemptAt: event.lastAttemptAt ?? null,
    lastError: event.lastError ?? null,
  };
}

/**
 * Idempotent status/failure recording (docs/PLAN.md §13.3). Inserts one automation log
 * per idempotency key. With an eventId it also moves the outbox row to the reported
 * status (audit integration.event_status_changed); without one it records a workflow
 * failure report (audit automation.failure_recorded). A report that would move an
 * event out of a final state is ignored, and a report of the same final status is a
 * duplicate; both write nothing.
 */
export const recordStatus = internalMutation({
  args: {
    eventId: v.optional(v.string()),
    kind: automationKindValidator,
    status: eventResultStatusValidator,
    idempotencyKey: v.string(),
    detail: v.optional(v.string()),
  },
  returns: v.union(
    v.object({ outcome: v.literal("not_found") }),
    v.object({ outcome: v.literal("duplicate") }),
    v.object({ outcome: v.literal("ignored") }),
    v.object({ outcome: v.literal("recorded"), automationLogId: v.id("automationLogs") }),
  ),
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("automationLogs")
      .withIndex("by_idempotencyKey", (q) => q.eq("idempotencyKey", args.idempotencyKey))
      .first();
    if (existing !== null) {
      log.info("integration.event_status.duplicate", { idempotencyKey: args.idempotencyKey });
      return { outcome: "duplicate" as const };
    }

    let event: Doc<"integrationEvents"> | null = null;
    if (args.eventId !== undefined) {
      const eventId = ctx.db.normalizeId("integrationEvents", args.eventId);
      event = eventId === null ? null : await ctx.db.get(eventId);
      if (event === null) return { outcome: "not_found" as const };
    }

    // Once an event reached a final state, a later report with a different status is
    // ignored ({ ignored: true }). A report of the same status, for example n8n
    // confirming a delivery that dispatch already recorded, is a duplicate. Either way
    // nothing is written.
    if (event !== null && event.status !== INTEGRATION_EVENT_STATUS.pending) {
      const reported = EVENT_STATUS_FOR_RESULT[args.status];
      if (reported === event.status) {
        log.info("integration.event_status.duplicate", {
          eventId: event._id,
          status: event.status,
          idempotencyKey: args.idempotencyKey,
        });
        return { outcome: "duplicate" as const };
      }
      if (reported !== event.status) {
        log.warn("integration.event_status.ignored_final", {
          eventId: event._id,
          currentStatus: event.status,
          reportedStatus: reported,
          idempotencyKey: args.idempotencyKey,
        });
        return { outcome: "ignored" as const };
      }
    }

    const now = Date.now();
    const automationLogId = await ctx.db.insert("automationLogs", {
      kind: args.kind,
      status: args.status,
      ...(event
        ? {
            integrationEventId: event._id,
            requestId: event.requestId,
            ...(event.loanId ? { loanId: event.loanId } : {}),
          }
        : {}),
      idempotencyKey: args.idempotencyKey,
      source: AUTOMATION_SOURCE.n8n,
      ...(args.detail ? { detail: args.detail } : {}),
      createdAt: now,
    });

    if (event !== null) {
      await ctx.db.patch(event._id, {
        status: EVENT_STATUS_FOR_RESULT[args.status],
        attempts: event.attempts + 1,
        lastAttemptAt: now,
        lastError: args.status === AUTOMATION_STATUS.failed ? args.detail : undefined,
        updatedAt: now,
      });
      const after = await ctx.db.get(event._id);
      await recordAudit(ctx, {
        actorType: AUDIT_ACTOR.integration,
        action: "integration.event_status_changed",
        entityType: AUDIT_ENTITY.integrationEvent,
        entityId: event._id,
        before: eventSnapshot(event),
        after: after ? { ...eventSnapshot(after), automationLogId } : null,
        correlationId: args.idempotencyKey,
        at: now,
      });
    } else {
      await recordAudit(ctx, {
        actorType: AUDIT_ACTOR.integration,
        action: "automation.failure_recorded",
        entityType: AUDIT_ENTITY.automationLog,
        entityId: automationLogId,
        before: null,
        after: { kind: args.kind, status: args.status, detail: args.detail ?? null },
        correlationId: args.idempotencyKey,
        at: now,
      });
    }
    log.info("integration.event_status.recorded", {
      eventId: event?._id ?? null,
      kind: args.kind,
      status: args.status,
      idempotencyKey: args.idempotencyKey,
    });
    return { outcome: "recorded" as const, automationLogId };
  },
});
