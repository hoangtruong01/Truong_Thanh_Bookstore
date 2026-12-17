import { VN_OFFSET_MS } from './revenue-metrics';

/**
 * DI-01b: Kỳ so sánh cho tỷ lệ tăng trưởng doanh thu / số đơn.
 *
 * Quy tắc (theo giờ Việt Nam):
 *  - Kỳ hiện tại = N ngày lịch gần nhất, tính từ 00:00 của ngày (N-1) ngày trước
 *    đến thời điểm hiện tại. N: day = 1, week = 7, month = 30, year = 365.
 *  - Kỳ trước = N ngày liền trước, cắt ở CÙNG thời lượng đã trôi qua của kỳ hiện tại
 *    (so cùng kỳ). Ví dụ 'day' lúc 10:00: hôm nay 00:00–10:00 so với hôm qua 00:00–10:00,
 *    không so nửa ngày với cả ngày.
 *  - Giá trị range không hợp lệ dùng mặc định 'month'.
 */
export type GrowthRange = 'day' | 'week' | 'month' | 'year';

const RANGE_DAYS: Record<GrowthRange, number> = {
  day: 1,
  week: 7,
  month: 30,
  year: 365,
};

const DAY_MS = 24 * 60 * 60 * 1000;

export interface GrowthWindow {
  start: Date;
  end: Date;
}

export interface GrowthWindows {
  range: GrowthRange;
  days: number;
  current: GrowthWindow;
  previous: GrowthWindow;
}

export function normalizeGrowthRange(range: unknown): GrowthRange {
  return typeof range === 'string' && range in RANGE_DAYS
    ? (range as GrowthRange)
    : 'month';
}

export function growthWindows(range: unknown, now: Date): GrowthWindows {
  const r = normalizeGrowthRange(range);
  const days = RANGE_DAYS[r];
  const vnNow = new Date(now.getTime() + VN_OFFSET_MS);
  vnNow.setUTCHours(0, 0, 0, 0);
  const startOfTodayVn = vnNow.getTime() - VN_OFFSET_MS;

  const currentStart = startOfTodayVn - (days - 1) * DAY_MS;
  const elapsed = now.getTime() - currentStart;
  const previousStart = currentStart - days * DAY_MS;

  return {
    range: r,
    days,
    current: { start: new Date(currentStart), end: new Date(now.getTime()) },
    previous: {
      start: new Date(previousStart),
      // Kết thúc ngay trước đầu kỳ hiện tại nếu thời lượng vượt quá (không xảy ra với N ≥ 1).
      end: new Date(Math.min(previousStart + elapsed, currentStart - 1)),
    },
  };
}

/**
 * Trạng thái của tỷ lệ tăng trưởng:
 *  - OK: kỳ trước > 0, tỷ lệ có nghĩa.
 *  - NO_BASELINE: kỳ trước = 0 (hoặc số không hợp lệ) — không có mốc so sánh.
 *  - NEGATIVE_BASELINE: kỳ trước âm (hoàn nhiều hơn bán) — % không còn ý nghĩa kinh tế.
 * Hai trạng thái sau trả rate = null thay vì quy ước 100% / chia |kỳ trước|,
 * để dashboard và AI không diễn giải sai.
 */
export type GrowthStatus = 'OK' | 'NO_BASELINE' | 'NEGATIVE_BASELINE';

export function growthStatus(current: number, previous: number): GrowthStatus {
  if (!Number.isFinite(current) || !Number.isFinite(previous)) {
    return 'NO_BASELINE';
  }
  if (previous === 0) return 'NO_BASELINE';
  if (previous < 0) return 'NEGATIVE_BASELINE';
  return 'OK';
}

/** % tăng trưởng làm tròn 0,1; null khi growthStatus khác 'OK'. */
export function growthRate(current: number, previous: number): number | null {
  if (growthStatus(current, previous) !== 'OK') return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

export const GROWTH_DEFINITION =
  'Tăng trưởng = (kỳ này − kỳ trước) / kỳ trước, làm tròn 0,1%. Kỳ trước = 0 → null (NO_BASELINE); kỳ trước âm → null (NEGATIVE_BASELINE). Doanh thu thuần theo định nghĩa DI-01 (Online + POS + Sỉ, trừ hoàn vào ngày hoàn, phí ship theo cấu hình). Số đơn = số đơn được ghi nhận doanh thu trong kỳ. Kỳ trước có cùng thời lượng đã trôi qua, theo giờ Việt Nam.';
