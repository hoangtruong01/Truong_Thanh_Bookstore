import {
  growthRate,
  growthStatus,
  growthWindows,
  normalizeGrowthRange,
} from './revenue-growth';

/** DI-01b: kỳ so sánh tăng trưởng theo giờ Việt Nam, so cùng kỳ. */
describe('growthWindows', () => {
  // 10:00 giờ VN ngày 17/12/2026 = 03:00 UTC
  const now = new Date('2026-12-17T03:00:00.000Z');

  it("'day': hôm nay 00:00–10:00 (VN) so với hôm qua 00:00–10:00, không so với cả ngày", () => {
    const w = growthWindows('day', now);
    expect(w.current.start.toISOString()).toBe('2026-12-16T17:00:00.000Z');
    expect(w.current.end.toISOString()).toBe('2026-12-17T03:00:00.000Z');
    expect(w.previous.start.toISOString()).toBe('2026-12-15T17:00:00.000Z');
    expect(w.previous.end.toISOString()).toBe('2026-12-16T03:00:00.000Z');
  });

  it("'month': 30 ngày lịch VN gồm hôm nay, kỳ trước 30 ngày liền trước cùng thời lượng", () => {
    const w = growthWindows('month', now);
    expect(w.days).toBe(30);
    // 00:00 VN ngày 18/11/2026
    expect(w.current.start.toISOString()).toBe('2026-11-17T17:00:00.000Z');
    expect(w.previous.start.toISOString()).toBe('2026-10-18T17:00:00.000Z');
    const curLen = w.current.end.getTime() - w.current.start.getTime();
    const prevLen = w.previous.end.getTime() - w.previous.start.getTime();
    expect(prevLen).toBe(curLen);
    expect(w.previous.end.getTime()).toBeLessThan(w.current.start.getTime());
  });

  it('khi máy chủ chạy UTC, 23:30 giờ VN vẫn thuộc đúng ngày VN', () => {
    // 23:30 VN ngày 17/12 = 16:30 UTC ngày 17/12
    const w = growthWindows('day', new Date('2026-12-17T16:30:00.000Z'));
    expect(w.current.start.toISOString()).toBe('2026-12-16T17:00:00.000Z');
  });

  it('range không hợp lệ dùng mặc định month', () => {
    expect(normalizeGrowthRange('quarter')).toBe('month');
    expect(normalizeGrowthRange(undefined)).toBe('month');
    expect(normalizeGrowthRange('week')).toBe('week');
    expect(growthWindows('abc', now).days).toBe(30);
  });
});

describe('growthRate / growthStatus', () => {
  it('(hiện tại − trước) / trước × 100, làm tròn 0,1%', () => {
    expect(growthRate(1_020_000, 800_000)).toBe(27.5);
    expect(growthRate(2, 3)).toBe(-33.3);
    expect(growthRate(110_000_000, 100_000_000)).toBe(10);
    expect(growthStatus(110, 100)).toBe('OK');
  });

  it('kỳ trước = 0 → null + NO_BASELINE, không trả 100% hay Infinity', () => {
    expect(growthRate(5_000_000, 0)).toBeNull();
    expect(growthRate(0, 0)).toBeNull();
    expect(growthStatus(5_000_000, 0)).toBe('NO_BASELINE');
  });

  it('kỳ trước âm (hoàn nhiều hơn bán) → null + NEGATIVE_BASELINE', () => {
    expect(growthRate(100_000, -50_000)).toBeNull();
    expect(growthStatus(100_000, -50_000)).toBe('NEGATIVE_BASELINE');
  });

  it('kỳ hiện tại âm vẫn tính được khi kỳ trước dương', () => {
    expect(growthRate(-50, 100)).toBe(-150);
    expect(growthStatus(-50, 100)).toBe('OK');
  });

  it('giá trị không hữu hạn → null', () => {
    expect(growthRate(Number.NaN, 100)).toBeNull();
    expect(growthRate(100, Number.POSITIVE_INFINITY)).toBeNull();
    expect(growthStatus(Number.NaN, 100)).toBe('NO_BASELINE');
  });
});
