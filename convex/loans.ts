import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import {
  AUDIT_ACTOR,
  AUDIT_ENTITY,
  INTEGRATION_EVENT_TYPE,
  LIMITS,
  LOAN_STATUS,
  RECIPIENT_ROLE,
} from "../shared/constants";
import { recordAudit } from "./lib/audit";
import { assertCanActOnLoan, assertCanViewLoan, requireUser } from "./lib/authz";
import { appError } from "./lib/errors";
import { loadUsers } from "./lib/loaders";
import { log } from "./lib/logger";
import { queueEvent } from "./lib/automation";
import { isOverdue, todayUtc } from "./lib/dates";

/** Allowed loan status transitions (docs/PLAN.md §10.2). */
export const ALLOWED_LOAN_TRANSITIONS: Record<Doc<"loans">["status"], readonly Doc<"loans">["status"][]> = {
  [LOAN_STATUS.active]: [LOAN_STATUS.returned],
  [LOAN_STATUS.returned]: [],
};

function loanView(loan: Doc<"loans">, today: string) {
  return {
    _id: loan._id,
    requestId: loan.requestId,
    toolId: loan.toolId,
    toolName: loan.toolName,
    borrowerId: loan.borrowerId,
    lenderId: loan.lenderId,
    startDate: loan.startDate,
    dueDate: loan.dueDate,
    status: loan.status,
    returnedAt: loan.returnedAt ?? null,
    isOverdue: isOverdue(loan.status, loan.dueDate, today, LOAN_STATUS.active),
  };
}

/** Signed-in: loans where the caller is lender or borrower, newest first. */
export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const [asLender, asBorrower] = await Promise.all([
      ctx.db
        .query("loans")
        .withIndex("by_lender", (q) => q.eq("lenderId", me._id))
        .order("desc")
        .take(LIMITS.listPageSize),
      ctx.db
        .query("loans")
        .withIndex("by_borrower", (q) => q.eq("borrowerId", me._id))
        .order("desc")
        .take(LIMITS.listPageSize),
    ]);
    const byId = new Map<string, Doc<"loans">>();
    for (const loan of [...asLender, ...asBorrower]) byId.set(loan._id, loan);
    const loans = [...byId.values()]
      .sort((a, b) => b._creationTime - a._creationTime)
      .slice(0, LIMITS.listPageSize);
    const users = await loadUsers(ctx, loans.flatMap((l) => [l.borrowerId, l.lenderId]));
    const today = todayUtc();
    return loans.map((loan) => ({
      ...loanView(loan, today),
      borrowerName: users.get(loan.borrowerId)?.name ?? "",
      lenderName: users.get(loan.lenderId)?.name ?? "",
      myRole: loan.lenderId === me._id ? RECIPIENT_ROLE.lender : RECIPIENT_ROLE.borrower,
    }));
  },
});

/** Loan detail: lender, borrower or admin. */
export const get = query({
  args: { loanId: v.id("loans") },
  handler: async (ctx, args) => {
    const loan = await ctx.db.get(args.loanId);
    if (loan === null) throw appError("NOT_FOUND", "Loan not found.");
    await assertCanViewLoan(ctx, loan);
    const users = await loadUsers(ctx, [loan.borrowerId, loan.lenderId]);
    return {
      ...loanView(loan, todayUtc()),
      borrowerName: users.get(loan.borrowerId)?.name ?? "",
      lenderName: users.get(loan.lenderId)?.name ?? "",
    };
  },
});

/** Lender or borrower: mark an active loan as returned. */
export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const loan = await ctx.db.get(args.loanId);
    if (loan === null) throw appError("NOT_FOUND", "Loan not found.");
    const me = await assertCanActOnLoan(ctx, loan);
    if (!ALLOWED_LOAN_TRANSITIONS[loan.status].includes(LOAN_STATUS.returned)) {
      throw appError("INVALID_STATE", "This loan has already been returned.");
    }
    const now = Date.now();
    await ctx.db.patch(loan._id, {
      status: LOAN_STATUS.returned,
      returnedAt: now,
      returnedBy: me._id,
      updatedAt: now,
    });
    await recordAudit(ctx, {
      actorType: AUDIT_ACTOR.user,
      actorUserId: me._id,
      actorRole: me.role,
      action: "loan.returned",
      entityType: AUDIT_ENTITY.loan,
      entityId: loan._id,
      before: { status: loan.status },
      after: { status: LOAN_STATUS.returned, returnedBy: me._id },
      at: now,
    });
    // Notify the other party.
    const callerIsLender = loan.lenderId === me._id;
    await queueEvent(ctx, {
      eventType: INTEGRATION_EVENT_TYPE["loan.returned"],
      requestId: loan.requestId,
      loanId: loan._id,
      recipientId: callerIsLender ? loan.borrowerId : loan.lenderId,
      recipientRole: callerIsLender ? RECIPIENT_ROLE.borrower : RECIPIENT_ROLE.lender,
    });
    log.info("loan.returned", { loanId: loan._id, actorId: me._id });
    return null;
  },
});
