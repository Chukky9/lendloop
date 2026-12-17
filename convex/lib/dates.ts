import { LIMITS } from "../../shared/constants";

/** Calendar dates are "YYYY-MM-DD" strings in UTC, which compare correctly as strings. */

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Today's UTC calendar date. */
export function todayUtc(now: number = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

/** True when the string is a real calendar date in YYYY-MM-DD form. */
export function isValidDateString(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const ms = Date.parse(`${value}T00:00:00.000Z`);
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === value;
}

function toUtcMs(date: string): number {
  return Date.parse(`${date}T00:00:00.000Z`);
}

/** Number of days in an inclusive date range (same day = 1). */
export function inclusiveDays(startDate: string, endDate: string): number {
  return Math.round((toUtcMs(endDate) - toUtcMs(startDate)) / DAY_MS) + 1;
}

/** Whole days from one date to a later date (negative if earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round((toUtcMs(to) - toUtcMs(from)) / DAY_MS);
}

/** Inclusive ranges overlap when each starts on or before the other ends. */
export function rangesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return aStart <= bEnd && bStart <= aEnd;
}

export type DateRangeError =
  | "invalid_format"
  | "start_in_past"
  | "end_before_start"
  | "range_too_long";

/** Validate a borrow date range against the rules in docs/PLAN.md §10. Returns null when valid. */
export function validateBorrowRange(startDate: string, endDate: string, today: string): DateRangeError | null {
  if (!isValidDateString(startDate) || !isValidDateString(endDate)) return "invalid_format";
  if (startDate < today) return "start_in_past";
  if (endDate < startDate) return "end_before_start";
  if (inclusiveDays(startDate, endDate) > LIMITS.maxBorrowDays) return "range_too_long";
  return null;
}

/** A loan is overdue when it is active and its due date is before today (UTC). */
export function isOverdue(status: string, dueDate: string, today: string, activeStatus: string): boolean {
  return status === activeStatus && dueDate < today;
}
