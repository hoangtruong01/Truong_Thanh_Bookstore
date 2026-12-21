import { BadRequestException } from '@nestjs/common';

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
export const MAX_ATTENDANCE_MS = 24 * 60 * 60 * 1000;

/** Vietnam calendar date (UTC+7, no DST) of an instant, independent of server TZ. */
export function vnWorkDate(at: Date): string {
  return new Date(at.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10);
}

/** Raw whole minutes between clock-in and clock-out (floored); null while open. */
export function workedMinutes(
  inAt: Date,
  outAt: Date | null | undefined,
): number | null {
  if (!outAt) return null;
  return Math.floor(
    (new Date(outAt).getTime() - new Date(inAt).getTime()) / MINUTE_MS,
  );
}

/** Rejects out <= in and durations longer than 24 hours. */
export function validateInterval(inAt: Date, outAt: Date): void {
  const ms = outAt.getTime() - inAt.getTime();
  if (!Number.isFinite(ms) || ms <= 0)
    throw new BadRequestException('Giờ ra phải sau giờ vào');
  if (ms > MAX_ATTENDANCE_MS)
    throw new BadRequestException('Một lượt chấm công không được quá 24 giờ');
}

/** Half-open intervals [aStart, aEnd) and [bStart, bEnd) share any instant. */
export function intervalsOverlap(
  aStart: Date,
  aEnd: Date,
  bStart: Date,
  bEnd: Date,
): boolean {
  return aStart.getTime() < bEnd.getTime() && bStart.getTime() < aEnd.getTime();
}
