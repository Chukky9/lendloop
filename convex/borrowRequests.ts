import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import {
  AUDIT_ACTOR,
  AUDIT_ENTITY,
  INTEGRATION_EVENT_TYPE,
  LIMITS,
  LOAN_STATUS,
  RECIPIENT_ROLE,
  REQUEST_STATUS,
  REQUEST_STATUSES,
  TOOL_STATUS,
} from "../shared/constants";
import { recordAudit } from "./lib/audit";
import { assertCanActOnRequest, requireUser } from "./lib/authz";
import { appError } from "./lib/errors";
import { loadLoans, loadTools, loadUsers } from "./lib/loaders";
import { log } from "./lib/logger";
import { queueEvent } from "./lib/automation";
import { cleanOptionalString } from "./lib/validation";
import { rangesOverlap, todayUtc, validateBorrowRange } from "./lib/dates";
// Note: a tool can have at most one active loan, so "no active loan" (§10) also
// rules out any approved loan overlapping the requested range.
import { requestStatusValidator } from "./lib/validators";
import { autoDeclineRequest } from "./tools";

/** Allowed request status transitions (docs/PLAN.md §10.1). */
export const ALLOWED_REQUEST_TRANSITIONS: Record<Doc<"borrowRequests">["status"], readonly Doc<"borrowRequests">["status"][]> = {
  [REQUEST_STATUS.pending]: [REQUEST_STATUS.approved, REQUEST_STATUS.declined, REQUEST_STATUS.cancelled],
  [REQUEST_STATUS.approved]: [],
  [REQUEST_STATUS.declined]: [],
  [REQUEST_STATUS.cancelled]: [],
};

export function assertRequestTransition(
  from: Doc<"borrowRequests">["status"],
  to: Doc<"borrowRequests">["status"],
): void {
  if (!ALLOWED_REQUEST_TRANSITIONS[from].includes(to)) {
    throw appError("INVALID_STATE", "This request can no longer be changed.");
  }
}

async function getRequestOrThrow(ctx: QueryCtx | MutationCtx, id: Id<"borrowRequests">) {
  const request = await ctx.db.get(id);
  if (request === null) throw appError("NOT_FOUND", "Request not found.");
  return request;
}

function requestSnapshot(r: Doc<"borrowRequests">): Record<string, unknown> {
  return {
    _id: r._id,
    toolId: r.toolId,
    borrowerId: r.borrowerId,
    lenderId: r.lenderId,
    startDate: r.startDate,
    endDate: r.endDate,
    status: r.status,
    loanId: r.loanId ?? null,
  };
}

const DATE_ERROR_MESSAGES = {
  invalid_format: "Dates must be valid dates in YYYY-MM-DD format.",
  start_in_past: "The start date cannot be in the past.",
  end_before_start: "The end date must be on or after the start date.",
  range_too_long: `A loan can be at most ${LIMITS.maxBorrowDays} days.`,
} as const;

export const create = mutation({
  args: {
    toolId: v.id("tools"),
    startDate: v.string(),
    endDate: v.string(),
    message: v.optional(v.string()),
  },
  returns: v.id("borrowRequests"),
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (tool === null || tool.status === TOOL_STATUS.removed) {
      throw appError("NOT_FOUND", "This tool is not available.");
    }
    if (tool.ownerId === me._id) {
      throw appError("VALIDATION", "You cannot request your own tool.");
    }
    const dateError = validateBorrowRange(args.startDate, args.endDate, todayUtc());
    if (dateError !== null) {
      throw appError("VALIDATION", DATE_ERROR_MESSAGES[dateError]);
    }
    const message = cleanOptionalString(args.message, "Message", LIMITS.requestMessage.max);

    const existingPending = await ctx.db
      .query("borrowRequests")
      .withIndex("by_borrower_tool_status", (q) =>
        q.eq("borrowerId", me._id).eq("toolId", tool._id).eq("status", REQUEST_STATUS.pending),
      )
      .first();
    if (existingPending !== null) {
      throw appError("CONFLICT", "You already have a pending request for this tool.");
    }

    const now = Date.now();
    const requestId = await ctx.db.insert("borrowRequests", {
      toolId: tool._id,
      borrowerId: me._id,
      lenderId: tool.ownerId,
      startDate: args.startDate,
      endDate: args.endDate,
      ...(message ? { message } : {}),
      status: REQUEST_STATUS.pending,
      createdAt: now,
      updatedAt: now,
    });
    const created = await ctx.db.get(requestId);
    await recordAudit(ctx, {
      actorType: AUDIT_ACTOR.user,
      actorUserId: me._id,
      actorRole: me.role,
      action: "request.created",
      entityType: AUDIT_ENTITY.borrowRequest,
      entityId: requestId,
      before: null,
      after: created ? requestSnapshot(created) : null,
      at: now,
    });
    // Trigger point: notify the lender.
    await queueEvent(ctx, {
      eventType: INTEGRATION_EVENT_TYPE["request.created"],
      requestId,
      recipientId: tool.ownerId,
      recipientRole: RECIPIENT_ROLE.lender,
    });
    log.info("request.created", { requestId, toolId: tool._id, borrowerId: me._id });
    return requestId;
  },
});

export const cancel = mutation({
  args: { requestId: v.id("borrowRequests") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    const request = await getRequestOrThrow(ctx, args.requestId);
    if (request.borrowerId !== me._id) {
      throw appError("FORBIDDEN", "You can only cancel your own requests.");
    }
    assertRequestTransition(request.status, REQUEST_STATUS.cancelled);

    const now = Date.now();
    await ctx.db.patch(request._id, { status: REQUEST_STATUS.cancelled, updatedAt: now });
    const after = await ctx.db.get(request._id);
    await recordAudit(ctx, {
      actorType: AUDIT_ACTOR.user,
      actorUserId: me._id,
      actorRole: me.role,
      action: "request.cancelled",
      entityType: AUDIT_ENTITY.borrowRequest,
      entityId: request._id,
      before: requestSnapshot(request),
      after: after ? requestSnapshot(after) : null,
      at: now,
    });
    await queueEvent(ctx, {
      eventType: INTEGRATION_EVENT_TYPE["request.cancelled"],
      requestId: request._id,
      recipientId: request.lenderId,
      recipientRole: RECIPIENT_ROLE.lender,
    });
    log.info("request.cancelled", { requestId: request._id, actorId: me._id });
    return null;
  },
});

export const approve = mutation({
  args: { requestId: v.id("borrowRequests") },
  returns: v.id("loans"),
  handler: async (ctx, args) => {
    const request = await getRequestOrThrow(ctx, args.requestId);
    const me = await assertCanActOnRequest(ctx, request);
    assertRequestTransition(request.status, REQUEST_STATUS.approved);

    const tool = await ctx.db.get(request.toolId);
    if (tool === null || tool.status === TOOL_STATUS.removed) {
      throw appError("INVALID_STATE", "This tool has been removed.");
    }

    // All loans for this tool, one indexed read. A tool has few loans, so this is bounded in practice.
    const toolLoans = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) => q.eq("toolId", tool._id))
      .collect();
    if (toolLoans.some((loan) => loan.status === LOAN_STATUS.active)) {
      throw appError("CONFLICT", "This tool is currently on loan.");
    }

    const now = Date.now();
    const loanId = await ctx.db.insert("loans", {
      requestId: request._id,
      toolId: tool._id,
      borrowerId: request.borrowerId,
      lenderId: request.lenderId,
      toolName: tool.name,
      startDate: request.startDate,
      dueDate: request.endDate,
      status: LOAN_STATUS.active,
      reminderCount: 0,
      createdAt: now,
      updatedAt: now,
    });
    await ctx.db.patch(request._id, {
      status: REQUEST_STATUS.approved,
      decidedAt: now,
      decidedBy: me._id,
      loanId,
      updatedAt: now,
    });
    const approved = await ctx.db.get(request._id);
    const loan = await ctx.db.get(loanId);
    await recordAudit(ctx, {
      actorType: AUDIT_ACTOR.user,
      actorUserId: me._id,
      actorRole: me.role,
      action: "request.approved",
      entityType: AUDIT_ENTITY.borrowRequest,
      entityId: request._id,
      before: requestSnapshot(request),
      after: approved ? requestSnapshot(approved) : null,
      at: now,
    });
    await recordAudit(ctx, {
      actorType: AUDIT_ACTOR.user,
      actorUserId: me._id,
      actorRole: me.role,
      action: "loan.created",
      entityType: AUDIT_ENTITY.loan,
      entityId: loanId,
      before: null,
      after: loan
        ? {
            _id: loan._id,
            requestId: loan.requestId,
            toolId: loan.toolId,
            borrowerId: loan.borrowerId,
            lenderId: loan.lenderId,
            startDate: loan.startDate,
            dueDate: loan.dueDate,
            status: loan.status,
          }
        : null,
      at: now,
    });
    await queueEvent(ctx, {
      eventType: INTEGRATION_EVENT_TYPE["request.approved"],
      requestId: request._id,
      loanId,
      recipientId: request.borrowerId,
      recipientRole: RECIPIENT_ROLE.borrower,
    });

    // Auto-decline other pending requests for this tool whose ranges overlap.
    const pendingOthers = await ctx.db
      .query("borrowRequests")
      .withIndex("by_tool_status", (q) => q.eq("toolId", tool._id).eq("status", REQUEST_STATUS.pending))
      .collect();
    let autoDeclined = 0;
    for (const other of pendingOthers) {
      if (other._id === request._id) continue;
      if (!rangesOverlap(other.startDate, other.endDate, request.startDate, request.endDate)) continue;
      await autoDeclineRequest(ctx, other, me, now, "overlap_approved");
      autoDeclined++;
    }
    log.info("request.approved", { requestId: request._id, loanId, actorId: me._id, autoDeclined });
    return loanId;
  },
});

export const decline = mutation({
  args: { requestId: v.id("borrowRequests"), reason: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const request = await getRequestOrThrow(ctx, args.requestId);
    const me = await assertCanActOnRequest(ctx, request);
    assertRequestTransition(request.status, REQUEST_STATUS.declined);
    const reason = cleanOptionalString(args.reason, "Reason", LIMITS.requestMessage.max);

    const now = Date.now();
    await ctx.db.patch(request._id, {
      status: REQUEST_STATUS.declined,
      decidedAt: now,
      decidedBy: me._id,
      updatedAt: now,
    });
    const after = await ctx.db.get(request._id);
    await recordAudit(ctx, {
      actorType: AUDIT_ACTOR.user,
      actorUserId: me._id,
      actorRole: me.role,
      action: "request.declined",
      entityType: AUDIT_ENTITY.borrowRequest,
      entityId: request._id,
      before: requestSnapshot(request),
      after: { ...(after ? requestSnapshot(after) : {}), ...(reason ? { reason } : {}) },
      at: now,
    });
    await queueEvent(ctx, {
      eventType: INTEGRATION_EVENT_TYPE["request.declined"],
      requestId: request._id,
      recipientId: request.borrowerId,
      recipientRole: RECIPIENT_ROLE.borrower,
    });
    log.info("request.declined", { requestId: request._id, actorId: me._id });
    return null;
  },
});

/** Borrower: my requests, newest first, with tool, lender and loan info. */
export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const requests = await ctx.db
      .query("borrowRequests")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", me._id))
      .order("desc")
      .take(LIMITS.listPageSize);
    const loanIds: Id<"loans">[] = [];
    for (const r of requests) if (r.loanId) loanIds.push(r.loanId);
    const [tools, lenders, loans] = await Promise.all([
      loadTools(ctx, requests.map((r) => r.toolId)),
      loadUsers(ctx, requests.map((r) => r.lenderId)),
      loadLoans(ctx, loanIds),
    ]);
    return requests.map((r) => {
      const loan = r.loanId ? loans.get(r.loanId) : undefined;
      return {
        _id: r._id,
        toolId: r.toolId,
        toolName: tools.get(r.toolId)?.name ?? "",
        lenderName: lenders.get(r.lenderId)?.name ?? "",
        startDate: r.startDate,
        endDate: r.endDate,
        message: r.message ?? null,
        status: r.status,
        createdAt: r.createdAt,
        loan: loan ? { _id: loan._id, status: loan.status, dueDate: loan.dueDate } : null,
      };
    });
  },
});

/** Lender: requests on my tools, optionally by status. Borrower display name and trusted flag only. */
export const listIncoming = query({
  args: { status: v.optional(requestStatusValidator) },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    const status = args.status;
    const requests =
      status === undefined
        ? (
            await Promise.all(
              REQUEST_STATUSES.map((s) =>
                ctx.db
                  .query("borrowRequests")
                  .withIndex("by_lender_status", (q) => q.eq("lenderId", me._id).eq("status", s))
                  .order("desc")
                  .take(LIMITS.listPageSize),
              ),
            )
          )
            .flat()
            .sort((a, b) => b._creationTime - a._creationTime)
            .slice(0, LIMITS.listPageSize)
        : await ctx.db
            .query("borrowRequests")
            .withIndex("by_lender_status", (q) => q.eq("lenderId", me._id).eq("status", status))
            .order("desc")
            .take(LIMITS.listPageSize);
    const [tools, borrowers] = await Promise.all([
      loadTools(ctx, requests.map((r) => r.toolId)),
      loadUsers(ctx, requests.map((r) => r.borrowerId)),
    ]);
    return requests.map((r) => ({
      _id: r._id,
      toolId: r.toolId,
      toolName: tools.get(r.toolId)?.name ?? "",
      borrowerName: borrowers.get(r.borrowerId)?.name ?? "",
      borrowerIsTrusted: borrowers.get(r.borrowerId)?.isTrustedLender ?? false,
      startDate: r.startDate,
      endDate: r.endDate,
      message: r.message ?? null,
      status: r.status,
      loanId: r.loanId ?? null,
      createdAt: r.createdAt,
    }));
  },
});
