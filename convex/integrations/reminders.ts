import { v } from "convex/values";
import { internalMutation } from "../_generated/server";
import type { Doc } from "../_generated/dataModel";
import {
  AUDIT_ACTOR,
  AUDIT_ENTITY,
  AUTOMATION_KIND,
  AUTOMATION_SOURCE,
  AUTOMATION_STATUS,
  LOAN_STATUS,
} from "../../shared/constants";
import { recordAudit } from "../lib/audit";
import { log } from "../lib/logger";
import { reminderResultStatusValidator } from "../lib/validators";

function reminderSnapshot(loan: Doc<"loans">): Record<string, unknown> {
  return {
    status: loan.status,
    reminderCount: loan.reminderCount,
    lastReminderAt: loan.lastReminderAt ?? null,
    lastReminderDate: loan.lastReminderDate ?? null,
  };
}

/**
 * Idempotent reminder write-back (docs/PLAN.md §13.2). One automation log per key:
 * - Same key again: duplicate, nothing changes (no new row, no counter increment).
 * - Exception: a key recorded as failed may later be upgraded to sent while the loan
 *   is still active, so a retried reminder that succeeds is still counted and the
 *   loan leaves the overdue list.
 * - Loan not active: recorded as skipped so n8n retries stop.
 * The caller (HTTP action) has already checked the key matches loanId and date.
 */
export const record = internalMutation({
  args: {
    loanId: v.string(),
    reminderDate: v.string(),
    idempotencyKey: v.string(),
    status: reminderResultStatusValidator,
  },
  returns: v.union(
    v.object({ outcome: v.literal("not_found") }),
    v.object({ outcome: v.literal("duplicate") }),
    v.object({ outcome: v.literal("recorded"), automationLogId: v.id("automationLogs"), skipped: v.boolean() }),
  ),
  handler: async (ctx, args) => {
    const loanId = ctx.db.normalizeId("loans", args.loanId);
    const loan = loanId === null ? null : await ctx.db.get(loanId);
    if (loan === null) return { outcome: "not_found" as const };

    const existing = await ctx.db
      .query("automationLogs")
      .withIndex("by_idempotencyKey", (q) => q.eq("idempotencyKey", args.idempotencyKey))
      .first();
    const isActive = loan.status === LOAN_STATUS.active;
    const upgradesFailure =
      existing !== null &&
      existing.status === AUTOMATION_STATUS.failed &&
      args.status === AUTOMATION_STATUS.sent &&
      isActive;
    if (existing !== null && !upgradesFailure) {
      log.info("integration.reminder.duplicate", { loanId: loan._id, idempotencyKey: args.idempotencyKey });
      return { outcome: "duplicate" as const };
    }

    const now = Date.now();
    const status = isActive ? args.status : AUTOMATION_STATUS.skipped;
    let automationLogId;
    if (existing !== null) {
      await ctx.db.patch(existing._id, { status });
      automationLogId = existing._id;
    } else {
      automationLogId = await ctx.db.insert("automationLogs", {
        kind: AUTOMATION_KIND.overdue_reminder,
        status,
        loanId: loan._id,
        requestId: loan.requestId,
        idempotencyKey: args.idempotencyKey,
        reminderDate: args.reminderDate,
        source: AUTOMATION_SOURCE.n8n,
        ...(isActive ? {} : { detail: "Loan is no longer active." }),
        createdAt: now,
      });
    }

    if (status === AUTOMATION_STATUS.sent) {
      await ctx.db.patch(loan._id, {
        reminderCount: loan.reminderCount + 1,
        lastReminderAt: now,
        lastReminderDate: args.reminderDate,
        updatedAt: now,
      });
    }
    const after = await ctx.db.get(loan._id);
    await recordAudit(ctx, {
      actorType: AUDIT_ACTOR.integration,
      action: "reminder.recorded",
      entityType: AUDIT_ENTITY.loan,
      entityId: loan._id,
      before: reminderSnapshot(loan),
      after: after ? { ...reminderSnapshot(after), automationLogId, reminderStatus: status } : null,
      correlationId: args.idempotencyKey,
      at: now,
    });
    log.info("integration.reminder.recorded", { loanId: loan._id, status, idempotencyKey: args.idempotencyKey });
    return { outcome: "recorded" as const, automationLogId, skipped: status === AUTOMATION_STATUS.skipped };
  },
});
