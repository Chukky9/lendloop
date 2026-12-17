import { v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { internalQuery } from "../_generated/server";
import type { Doc } from "../_generated/dataModel";
import { LOAN_STATUS } from "../../shared/constants";
import { daysBetween, isValidDateString } from "../lib/dates";
import { appError } from "../lib/errors";
import { loadUsers } from "../lib/loaders";

const overdueLoanValidator = v.object({
  loanId: v.id("loans"),
  toolName: v.string(),
  borrowerName: v.string(),
  dueDate: v.string(),
  daysOverdue: v.number(),
});

/**
 * One page of overdue loans for GET /integrations/loans/overdue (docs/PLAN.md §13.1).
 * Reads loans.by_status_dueDate (active, dueDate < today), oldest due first, and drops
 * loans already reminded today. Minimal fields only; borrower names batch-loaded.
 * The HTTP action pages through this query because Convex allows one paginate per query.
 */
export const listOverdue = internalQuery({
  args: { today: v.string(), paginationOpts: paginationOptsValidator },
  returns: v.object({
    loans: v.array(overdueLoanValidator),
    continueCursor: v.string(),
    isDone: v.boolean(),
  }),
  handler: async (ctx, args) => {
    if (!isValidDateString(args.today)) throw appError("VALIDATION", "today must be a YYYY-MM-DD date.");
    const result = await ctx.db
      .query("loans")
      .withIndex("by_status_dueDate", (q) => q.eq("status", LOAN_STATUS.active).lt("dueDate", args.today))
      .order("asc")
      .paginate(args.paginationOpts);

    const due: Doc<"loans">[] = [];
    for (const loan of result.page) {
      if (loan.lastReminderDate !== args.today) due.push(loan);
    }
    const borrowers = await loadUsers(ctx, due.map((loan) => loan.borrowerId));
    return {
      loans: due.map((loan) => ({
        loanId: loan._id,
        toolName: loan.toolName,
        borrowerName: borrowers.get(loan.borrowerId)?.name ?? "",
        dueDate: loan.dueDate,
        daysOverdue: daysBetween(loan.dueDate, args.today),
      })),
      continueCursor: result.continueCursor,
      isDone: result.isDone,
    };
  },
});
