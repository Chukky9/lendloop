import { internal } from "../_generated/api";
import { INTEGRATION } from "../../shared/constants";
import { todayUtc } from "../lib/dates";
import { httpErrors, jsonResponse, signedEndpoint } from "../lib/signedHttp";

type OverdueLoan = { loanId: string; toolName: string; borrowerName: string; dueDate: string; daysOverdue: number };

const LIMIT_PATTERN = /^\d{1,3}$/;

/** Parse ?limit=, returning null when it is present but invalid. */
function parseLimit(raw: string | null): number | null {
  if (raw === null) return INTEGRATION.overdue.defaultLimit;
  if (!LIMIT_PATTERN.test(raw)) return null;
  const limit = Number(raw);
  return limit >= 1 && limit <= INTEGRATION.overdue.maxLimit ? limit : null;
}

/** GET /integrations/loans/overdue (docs/PLAN.md §13.1). Read-only. */
export const getOverdueLoans = signedEndpoint(INTEGRATION.paths.overdueLoans, async (ctx, request) => {
  const limit = parseLimit(request.url.searchParams.get("limit"));
  if (limit === null) {
    return httpErrors.invalidRequest(`limit must be an integer from 1 to ${INTEGRATION.overdue.maxLimit}.`);
  }
  const today = todayUtc();
  const loans: OverdueLoan[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < INTEGRATION.overdue.maxScanPages && loans.length < limit; page++) {
    const result: { loans: OverdueLoan[]; continueCursor: string; isDone: boolean } = await ctx.runQuery(
      internal.integrations.overdue.listOverdue,
      { today, paginationOpts: { numItems: INTEGRATION.overdue.scanPageSize, cursor } },
    );
    loans.push(...result.loans);
    if (result.isDone) break;
    cursor = result.continueCursor;
  }
  return jsonResponse(200, { date: today, loans: loans.slice(0, limit) });
});
