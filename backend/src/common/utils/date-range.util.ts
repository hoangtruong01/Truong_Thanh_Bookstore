import { BadRequestException } from '@nestjs/common';

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** DI-12-PER: múi giờ báo cáo dùng chung (Việt Nam không có giờ mùa hè, luôn UTC+7). */
export const VN_TIMEZONE = 'Asia/Ho_Chi_Minh';

/**
 * DI-12-PER: 00:00:00.000 giờ Việt Nam của ngày chứa `at`, lùi/tiến `offsetDays` ngày.
 * Không phụ thuộc múi giờ của server (thay cho `new Date(y, m, d)` theo giờ server).
 */
export function vnDayStartOf(at: Date, offsetDays = 0): Date {
  const vnMidnight =
    Math.floor((at.getTime() + VN_OFFSET_MS) / DAY_MS) * DAY_MS - VN_OFFSET_MS;
  return new Date(vnMidnight + offsetDays * DAY_MS);
}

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

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

function parseInstant(value: string | Date, label: string): Date {
  const d = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (!Number.isFinite(d.getTime())) {
    throw new BadRequestException(`${label} không hợp lệ`);
  }
  return d;
}

/**
 * DI-12: biên dưới của bộ lọc theo ngày, không phụ thuộc múi giờ của server.
 * - 'YYYY-MM-DD' → 00:00:00.000 giờ Việt Nam của ngày đó.
 * - Chuỗi/Date có giờ → giữ nguyên thời điểm.
 * Rỗng → undefined; không hợp lệ → 400.
 */
export function vnRangeStart(
  value?: string | Date | null,
  label = 'Ngày bắt đầu',
): Date | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value === 'string' && DATE_ONLY.test(value.trim())) {
    return parseVnDayStart(value.trim());
  }
  return parseInstant(value, label);
}

/**
 * DI-12: biên trên của bộ lọc theo ngày (gồm trọn ngày cuối), không phụ thuộc
 * múi giờ của server. Thay cho `new Date(x).setHours(23, 59, 59, 999)` (theo giờ
 * server: trên server UTC lấn 7 tiếng sang ngày hôm sau giờ VN).
 * - 'YYYY-MM-DD' → 23:59:59.999 giờ Việt Nam của ngày đó.
 * - Chuỗi/Date có giờ → 23:59:59.999 giờ Việt Nam của ngày chứa thời điểm đó.
 */
export function vnRangeEnd(
  value?: string | Date | null,
  label = 'Ngày kết thúc',
): Date | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value === 'string' && DATE_ONLY.test(value.trim())) {
    return parseVnDayEnd(value.trim());
  }
  const t = parseInstant(value, label).getTime() + VN_OFFSET_MS;
  const vnDayStart = t - (((t % DAY_MS) + DAY_MS) % DAY_MS);
  return new Date(vnDayStart - VN_OFFSET_MS + DAY_MS - 1);
}
