import { BadRequestException } from '@nestjs/common';

/**
 * WF-TIME-01b: pure shift/time helpers (no I/O). Vietnam time is UTC+7 with no DST,
 * so local wall-clock times are converted with a fixed offset, independent of the
 * server time zone.
 *
 * Deliberately NO pay, deduction or penalty policy: only minutes are derived.
 */

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const HM = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export interface ShiftTimes {
  startTime: string; // 'HH:mm' Vietnam local time
  endTime: string; // 'HH:mm' Vietnam local time
  overnight: boolean;
  breakMinutes: number;
}

export interface ShiftWindow {
  start: Date;
  end: Date;
}

export interface ShiftComparison {
  /** Whole minutes after shift start (0 when on time or within grace). */
  lateMinutes: number;
  /** Whole minutes before shift end; null while the record has no clock-out. */
  earlyLeaveMinutes: number | null;
  missingClockOut: boolean;
}

/** 'HH:mm' → minutes after local midnight. */
export function parseHm(value: string): number {
  const m = HM.exec(value);
  if (!m) throw new BadRequestException('Giờ phải theo định dạng HH:mm');
  return Number(m[1]) * 60 + Number(m[2]);
}

/**
 * Validates a shift definition. `overnight` must match the clock times
 * (end <= start means the shift crosses midnight) so a typo cannot silently
 * turn a day shift into a 23-hour one.
 */
export function validateShiftTimes(shift: ShiftTimes): void {
  const start = parseHm(shift.startTime);
  const end = parseHm(shift.endTime);
  if (start === end)
    throw new BadRequestException(
      'Giờ bắt đầu và kết thúc ca không được trùng',
    );
  const crosses = end < start;
  if (crosses !== shift.overnight)
    throw new BadRequestException(
      crosses
        ? 'Ca kết thúc sau nửa đêm phải đánh dấu ca qua đêm'
        : 'Ca qua đêm phải có giờ kết thúc trước giờ bắt đầu',
    );
  const duration = shiftDurationMinutes(shift);
  if (
    !Number.isInteger(shift.breakMinutes) ||
    shift.breakMinutes < 0 ||
    shift.breakMinutes >= duration
  )
    throw new BadRequestException('Thời gian nghỉ phải nhỏ hơn độ dài ca');
}

/** Scheduled length in minutes including break. */
export function shiftDurationMinutes(shift: ShiftTimes): number {
  const start = parseHm(shift.startTime);
  const end = parseHm(shift.endTime);
  return (end - start + (shift.overnight ? 24 * 60 : 0)) % (24 * 60) || 24 * 60;
}

/** Absolute instants of a shift that starts on Vietnam date `workDate`. */
export function shiftWindow(workDate: string, shift: ShiftTimes): ShiftWindow {
  if (!DAY.test(workDate)) throw new BadRequestException('Ngày không hợp lệ');
  // Midnight of workDate in Vietnam = previous day 17:00 UTC.
  const vnMidnight = Date.parse(`${workDate}T00:00:00+07:00`);
  if (!Number.isFinite(vnMidnight))
    throw new BadRequestException('Ngày không hợp lệ');
  const start = new Date(vnMidnight + parseHm(shift.startTime) * MINUTE_MS);
  const end = new Date(
    vnMidnight +
      parseHm(shift.endTime) * MINUTE_MS +
      (shift.overnight ? DAY_MS : 0),
  );
  return { start, end };
}

/**
 * Compares one attendance span (first clock-in, last clock-out) with a shift window.
 * Grace: a deviation of at most `graceMinutes` counts as 0; above it the FULL
 * deviation is reported (grace is a tolerance, not a deduction allowance).
 */
export function compareToShift(
  record: { clockInAt: Date; clockOutAt: Date | null },
  window: ShiftWindow,
  graceMinutes = 0,
): ShiftComparison {
  const grace = Math.max(0, Math.floor(graceMinutes));
  const apply = (minutes: number) => (minutes > grace ? minutes : 0);
  const late = Math.floor(
    (new Date(record.clockInAt).getTime() - window.start.getTime()) / MINUTE_MS,
  );
  if (!record.clockOutAt) {
    return {
      lateMinutes: apply(Math.max(0, late)),
      earlyLeaveMinutes: null,
      missingClockOut: true,
    };
  }
  const early = Math.floor(
    (window.end.getTime() - new Date(record.clockOutAt).getTime()) / MINUTE_MS,
  );
  return {
    lateMinutes: apply(Math.max(0, late)),
    earlyLeaveMinutes: apply(Math.max(0, early)),
    missingClockOut: false,
  };
}

/**
 * Grace minutes for late/early comparison. CHƯA PHÊ DUYỆT: owner policy not decided,
 * so the default is 0 (no tolerance). Configure via WF_TIME_GRACE_MINUTES (0–120).
 */
export function graceMinutesFromEnv(
  env: Record<string, string | undefined> = process.env,
): number {
  const raw = env.WF_TIME_GRACE_MINUTES;
  const n = Number(raw);
  return raw !== undefined &&
    raw.trim() !== '' &&
    Number.isInteger(n) &&
    n >= 0 &&
    n <= 120
    ? n
    : 0;
}

/** Accounting period 'YYYY-MM' of a Vietnam date 'YYYY-MM-DD'. */
export function periodOf(workDate: string): string {
  return workDate.slice(0, 7);
}

/** Vietnam date one day before `workDate`. */
export function previousVnDate(workDate: string): string {
  const t = Date.parse(`${workDate}T00:00:00Z`) - DAY_MS;
  return new Date(t).toISOString().slice(0, 10);
}

/** Vietnam date one day after `workDate`. */
export function nextVnDate(workDate: string): string {
  const t = Date.parse(`${workDate}T00:00:00Z`) + DAY_MS;
  return new Date(t).toISOString().slice(0, 10);
}

/** Inclusive list of Vietnam dates from `from` to `to`. */
export function vnDatesBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = nextVnDate(d)) out.push(d);
  return out;
}

export const DEFAULT_LEAVE_TYPES = ['ANNUAL', 'SICK', 'UNPAID', 'OTHER'];

/**
 * Allowed leave type codes. CHƯA PHÊ DUYỆT: the list is a placeholder until the
 * owner decides the leave policy. Configure via WF_LEAVE_TYPES (comma list of
 * A-Z/0-9/_ codes); invalid or empty → default list.
 */
export function leaveTypesFromEnv(
  env: Record<string, string | undefined> = process.env,
): string[] {
  const codes = (env.WF_LEAVE_TYPES ?? '')
    .split(',')
    .map((c) => c.trim().toUpperCase())
    .filter(Boolean);
  const valid =
    codes.length > 0 && codes.every((c) => /^[A-Z0-9_]{1,20}$/.test(c));
  return valid ? [...new Set(codes)] : [...DEFAULT_LEAVE_TYPES];
}
