import { format, formatDistanceToNow, parseISO } from "date-fns";

/** "2026-12-17" -> "17 Dec 2026". Calendar dates are UTC days stored as strings. */
export function formatDate(date: string): string {
  return format(parseISO(date), "d MMM yyyy");
}

export function formatDateRange(start: string, end: string): string {
  return start === end ? formatDate(start) : `${formatDate(start)} – ${formatDate(end)}`;
}

/** Milliseconds timestamp -> "3 days ago". */
export function formatRelative(ms: number): string {
  return formatDistanceToNow(ms, { addSuffix: true });
}

/** Today's UTC calendar date, matching the server's date rules. */
export function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}
