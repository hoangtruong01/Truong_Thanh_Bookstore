import { BadRequestException } from '@nestjs/common';

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Parses a strict YYYY-MM-DD string into the start of that calendar day in UTC+7.
 */
export function parseVnDayStart(value: string): Date {
  const utc = new Date(`${value}T00:00:00.000Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    !Number.isFinite(utc.getTime()) ||
    utc.toISOString().slice(0, 10) !== value
  ) {
    throw new BadRequestException(
      'Ngày báo cáo phải hợp lệ theo định dạng YYYY-MM-DD',
    );
  }
  return new Date(utc.getTime() - VN_OFFSET_MS);
}

/**
 * Parses a strict YYYY-MM-DD string into the end of that calendar day (23:59:59.999) in UTC+7.
 */
export function parseVnDayEnd(value: string): Date {
  return new Date(parseVnDayStart(value).getTime() + DAY_MS - 1);
}

/**
 * Validates that start <= end when both bounds are provided.
 */
export function assertValidDateOrder(start?: Date, end?: Date): void {
  if (start && end && start > end) {
    throw new BadRequestException(
      'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc',
    );
  }
}
