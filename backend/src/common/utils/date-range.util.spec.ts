import { BadRequestException } from '@nestjs/common';
import {
  assertValidDateOrder,
  parseVnDayEnd,
  parseVnDayStart,
  vnDayStartOf,
  vnRangeEnd,
  vnRangeStart,
} from './date-range.util';

describe('date-range.util (DI-12: múi giờ Việt Nam)', () => {
  it('YYYY-MM-DD → trọn ngày theo giờ VN, không phụ thuộc múi giờ server', () => {
    expect(vnRangeStart('2026-12-21')!.toISOString()).toBe(
      '2026-12-20T17:00:00.000Z',
    );
    expect(vnRangeEnd('2026-12-21')!.toISOString()).toBe(
      '2026-12-21T16:59:59.999Z',
    );
    expect(vnRangeStart(' 2026-12-21 ')).toEqual(parseVnDayStart('2026-12-21'));
    expect(vnRangeEnd('2026-12-21')).toEqual(parseVnDayEnd('2026-12-21'));
  });

  it('có giờ: biên dưới giữ nguyên thời điểm, biên trên = cuối ngày VN chứa thời điểm đó', () => {
    expect(vnRangeStart('2026-12-21T03:15:00Z')!.toISOString()).toBe(
      '2026-12-21T03:15:00.000Z',
    );
    // 18:00Z ngày 21 = 01:00 VN ngày 22 → cuối ngày 22 giờ VN
    expect(vnRangeEnd('2026-12-21T18:00:00Z')!.toISOString()).toBe(
      '2026-12-22T16:59:59.999Z',
    );
    expect(vnRangeEnd(new Date('2026-12-21T10:00:00Z'))!.toISOString()).toBe(
      '2026-12-21T16:59:59.999Z',
    );
  });

  it('rỗng → undefined; không hợp lệ → 400', () => {
    expect(vnRangeStart(undefined)).toBeUndefined();
    expect(vnRangeEnd('')).toBeUndefined();
    expect(vnRangeEnd(null)).toBeUndefined();
    expect(() => vnRangeStart('abc')).toThrow(BadRequestException);
    expect(() => vnRangeEnd('2026-02-30')).toThrow(BadRequestException);
  });

  it('kết quả giống nhau dù server chạy múi giờ khác (mô phỏng bằng TZ)', () => {
    const original = process.env.TZ;
    try {
      process.env.TZ = 'America/Los_Angeles';
      const a = vnRangeEnd('2026-12-21')!.getTime();
      process.env.TZ = 'UTC';
      const b = vnRangeEnd('2026-12-21')!.getTime();
      expect(a).toBe(b);
    } finally {
      process.env.TZ = original;
    }
  });

  it('assertValidDateOrder', () => {
    expect(() =>
      assertValidDateOrder(
        vnRangeStart('2026-12-22'),
        vnRangeEnd('2026-12-21'),
      ),
    ).toThrow(BadRequestException);
    expect(() =>
      assertValidDateOrder(
        vnRangeStart('2026-12-21'),
        vnRangeEnd('2026-12-21'),
      ),
    ).not.toThrow();
  });

  it('DI-12-PER vnDayStartOf: nửa đêm giờ VN của ngày chứa thời điểm, có lùi ngày', () => {
    // 21/12 06:30 VN = 20/12 23:30 UTC → ngày VN 21/12
    const at = new Date('2026-12-20T23:30:00.000Z');
    expect(vnDayStartOf(at).toISOString()).toBe('2026-12-20T17:00:00.000Z');
    expect(vnDayStartOf(at, -1).toISOString()).toBe('2026-12-19T17:00:00.000Z');
    // đúng nửa đêm VN thuộc ngày mới
    expect(
      vnDayStartOf(new Date('2026-12-20T17:00:00.000Z')).toISOString(),
    ).toBe('2026-12-20T17:00:00.000Z');
    // 1ms trước nửa đêm VN vẫn thuộc ngày cũ
    expect(
      vnDayStartOf(new Date('2026-12-20T16:59:59.999Z')).toISOString(),
    ).toBe('2026-12-19T17:00:00.000Z');
  });
});
