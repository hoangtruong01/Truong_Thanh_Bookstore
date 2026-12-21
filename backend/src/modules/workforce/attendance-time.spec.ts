import { BadRequestException } from '@nestjs/common';
import {
  intervalsOverlap,
  validateInterval,
  vnWorkDate,
  workedMinutes,
} from './attendance-time';

describe('attendance-time (WF-TIME-01a)', () => {
  it('vnWorkDate uses UTC+7 around Vietnam midnight', () => {
    expect(vnWorkDate(new Date('2026-12-20T16:59:59.999Z'))).toBe('2026-12-20');
    expect(vnWorkDate(new Date('2026-12-20T17:00:00.000Z'))).toBe('2026-12-21');
    expect(vnWorkDate(new Date('2026-12-31T17:30:00.000Z'))).toBe('2027-01-01');
  });

  it('workedMinutes floors raw minutes and is null while open', () => {
    const inAt = new Date('2026-12-20T01:00:00.000Z');
    expect(workedMinutes(inAt, new Date('2026-12-20T09:29:59.999Z'))).toBe(509);
    expect(workedMinutes(inAt, new Date('2026-12-20T01:00:59.000Z'))).toBe(0);
    expect(workedMinutes(inAt, null)).toBeNull();
  });

  it('validateInterval rejects out <= in and durations over 24h', () => {
    const inAt = new Date('2026-12-20T01:00:00.000Z');
    expect(() => validateInterval(inAt, inAt)).toThrow(BadRequestException);
    expect(() =>
      validateInterval(inAt, new Date('2026-12-20T00:59:00.000Z')),
    ).toThrow(BadRequestException);
    expect(() =>
      validateInterval(inAt, new Date('2026-12-21T01:00:00.001Z')),
    ).toThrow(BadRequestException);
    expect(() =>
      validateInterval(inAt, new Date('2026-12-21T01:00:00.000Z')),
    ).not.toThrow();
  });

  it('intervalsOverlap treats touching intervals as non-overlapping', () => {
    const d = (h: number) => new Date(Date.UTC(2026, 11, 20, h));
    expect(intervalsOverlap(d(1), d(5), d(4), d(8))).toBe(true);
    expect(intervalsOverlap(d(1), d(5), d(2), d(3))).toBe(true);
    expect(intervalsOverlap(d(1), d(5), d(5), d(8))).toBe(false);
    expect(intervalsOverlap(d(6), d(8), d(1), d(5))).toBe(false);
  });
});
