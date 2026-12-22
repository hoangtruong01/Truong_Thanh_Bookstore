import { HalfDay } from './schemas/leave.schema';
import { vnDatesBetween } from './shift-time';

/** WF-TIME-01c pure helpers for leave ranges (Vietnam calendar dates). */
export interface LeaveSpan {
  fromDate: string;
  toDate: string;
  halfDay: HalfDay | null;
}

/** Max calendar days in one leave request. */
export const MAX_LEAVE_DAYS = 31;

/**
 * Two spans overlap when their inclusive date ranges intersect, except two
 * half-day requests for different halves of the same single date (AM + PM).
 */
export function leaveOverlaps(a: LeaveSpan, b: LeaveSpan): boolean {
  if (a.fromDate > b.toDate || b.fromDate > a.toDate) return false;
  const sameSingleDay =
    a.fromDate === a.toDate &&
    b.fromDate === b.toDate &&
    a.fromDate === b.fromDate;
  if (sameSingleDay && a.halfDay && b.halfDay && a.halfDay !== b.halfDay)
    return false;
  return true;
}

/**
 * Leave days of `span` that fall inside [from, to] (calendar days, not
 * working days; a half-day counts 0.5).
 */
export function leaveDaysWithin(
  span: LeaveSpan,
  from: string,
  to: string,
): number {
  const start = span.fromDate > from ? span.fromDate : from;
  const end = span.toDate < to ? span.toDate : to;
  if (start > end) return 0;
  const days = vnDatesBetween(start, end).length;
  return span.halfDay ? days * 0.5 : days;
}

/** Inclusive calendar-day count of a span (half-day → 0.5). */
export function leaveSpanDays(span: LeaveSpan): number {
  return leaveDaysWithin(span, span.fromDate, span.toDate);
}

/** First and last calendar date of a 'YYYY-MM' period (string bounds). */
export function periodBounds(period: string): { first: string; last: string } {
  return { first: `${period}-01`, last: `${period}-31` };
}
