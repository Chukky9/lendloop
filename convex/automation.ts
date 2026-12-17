import { v } from "convex/values";
import { query } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { assertCanViewLoan } from "./lib/authz";
import { appError } from "./lib/errors";

const ACTIVITY_LIMIT = 20;

/** Automation activity for a loan: lender, borrower or admin. Newest first, max 20. */
export const listForLoan = query({
  args: { loanId: v.id("loans") },
  handler: async (ctx, args) => {
    const loan = await ctx.db.get(args.loanId);
    if (loan === null) throw appError("NOT_FOUND", "Loan not found.");
    await assertCanViewLoan(ctx, loan);

    const [byLoan, byRequest] = await Promise.all([
      ctx.db
        .query("automationLogs")
        .withIndex("by_loan", (q) => q.eq("loanId", loan._id))
        .order("desc")
        .take(ACTIVITY_LIMIT),
      ctx.db
        .query("automationLogs")
        .withIndex("by_request", (q) => q.eq("requestId", loan.requestId))
        .order("desc")
        .take(ACTIVITY_LIMIT),
    ]);
    // Merge, dropping request logs that belong to a different loan and duplicates.
    const merged = new Map<string, Doc<"automationLogs">>();
    for (const row of byLoan) merged.set(row._id, row);
    for (const row of byRequest) {
      if (row.loanId === undefined || row.loanId === loan._id) merged.set(row._id, row);
    }
    return [...merged.values()]
      .sort((a, b) => b.createdAt - a.createdAt || b._creationTime - a._creationTime)
      .slice(0, ACTIVITY_LIMIT)
      .map((row) => ({
        _id: row._id,
        kind: row.kind,
        status: row.status,
        source: row.source,
        detail: row.detail ?? null,
        reminderDate: row.reminderDate ?? null,
        createdAt: row.createdAt,
      }));
  },
});
