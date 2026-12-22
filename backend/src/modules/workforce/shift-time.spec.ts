import { BadRequestException } from '@nestjs/common';
import {
  compareToShift,
  graceMinutesFromEnv,
  nextVnDate,
  periodOf,
  previousVnDate,
  shiftDurationMinutes,
  shiftWindow,
  validateShiftTimes,
} from './shift-time';

const day = {
  startTime: '08:00',
  endTime: '17:00',
  overnight: false,
  breakMinutes: 60,
};
const night = {
  startTime: '22:00',
  endTime: '06:00',
  overnight: true,
  breakMinutes: 30,
};

describe('WF-TIME-01b shift-time', () => {
  it('validates overnight flag against clock times', () => {
    expect(() => validateShiftTimes(day)).not.toThrow();
    expect(() => validateShiftTimes(night)).not.toThrow();
    expect(() => validateShiftTimes({ ...night, overnight: false })).toThrow(
      BadRequestException,
    );
    expect(() => validateShiftTimes({ ...day, overnight: true })).toThrow(
      BadRequestException,
    );
    expect(() =>
      validateShiftTimes({ ...day, startTime: '08:00', endTime: '08:00' }),
    ).toThrow(BadRequestException);
    expect(() => validateShiftTimes({ ...day, breakMinutes: 540 })).toThrow(
      BadRequestException,
    );
    expect(() => validateShiftTimes({ ...day, startTime: '24:00' })).toThrow(
      BadRequestException,
    );
  });

  it('computes durations including overnight', () => {
    expect(shiftDurationMinutes(day)).toBe(540);
    expect(shiftDurationMinutes(night)).toBe(480);
  });

  it('builds windows in Vietnam time, overnight ends the next day', () => {
    const d = shiftWindow('2026-12-21', day);
    expect(d.start.toISOString()).toBe('2026-12-21T01:00:00.000Z');
    expect(d.end.toISOString()).toBe('2026-12-21T10:00:00.000Z');
    const n = shiftWindow('2026-12-31', night);
    // 22:00 VN 31/12 = 15:00Z; 06:00 VN 01/01 = 23:00Z (crosses year too).
    expect(n.start.toISOString()).toBe('2026-12-31T15:00:00.000Z');
    expect(n.end.toISOString()).toBe('2026-12-31T23:00:00.000Z');
  });

  it('reports late/early minutes and missing clock-out', () => {
    const w = shiftWindow('2026-12-21', day);
    expect(
      compareToShift(
        {
          clockInAt: new Date('2026-12-21T01:07:30Z'),
          clockOutAt: new Date('2026-12-21T09:50:00Z'),
        },
        w,
      ),
    ).toEqual({
      lateMinutes: 7,
      earlyLeaveMinutes: 10,
      missingClockOut: false,
    });
    expect(
      compareToShift(
        { clockInAt: new Date('2026-12-21T00:55:00Z'), clockOutAt: null },
        w,
      ),
    ).toEqual({
      lateMinutes: 0,
      earlyLeaveMinutes: null,
      missingClockOut: true,
    });
  });

  it('grace: deviation <= grace is 0, above grace reports the full deviation', () => {
    const w = shiftWindow('2026-12-21', day);
    const r = {
      clockInAt: new Date('2026-12-21T01:07:00Z'),
      clockOutAt: new Date('2026-12-21T10:00:00Z'),
    };
    expect(compareToShift(r, w, 10).lateMinutes).toBe(0);
    expect(compareToShift(r, w, 7).lateMinutes).toBe(0);
    expect(compareToShift(r, w, 5).lateMinutes).toBe(7);
  });

  it('overnight: clock-in after midnight is late against the previous day start', () => {
    const w = shiftWindow('2026-12-20', night);
    // 00:10 VN on 21/12 = 17:10Z on 20/12 → 130 minutes after 22:00.
    const cmp = compareToShift(
      {
        clockInAt: new Date('2026-12-20T17:10:00Z'),
        clockOutAt: new Date('2026-12-20T23:00:00Z'),
      },
      w,
    );
    expect(cmp).toEqual({
      lateMinutes: 130,
      earlyLeaveMinutes: 0,
      missingClockOut: false,
    });
  });

  it('grace config defaults to 0 and ignores invalid values', () => {
    expect(graceMinutesFromEnv({})).toBe(0);
    expect(graceMinutesFromEnv({ WF_TIME_GRACE_MINUTES: '' })).toBe(0);
    expect(graceMinutesFromEnv({ WF_TIME_GRACE_MINUTES: 'abc' })).toBe(0);
    expect(graceMinutesFromEnv({ WF_TIME_GRACE_MINUTES: '-5' })).toBe(0);
    expect(graceMinutesFromEnv({ WF_TIME_GRACE_MINUTES: '500' })).toBe(0);
    expect(graceMinutesFromEnv({ WF_TIME_GRACE_MINUTES: '5' })).toBe(5);
  });

  it('date helpers', () => {
    expect(periodOf('2026-12-21')).toBe('2026-12');
    expect(previousVnDate('2027-01-01')).toBe('2026-12-31');
    expect(nextVnDate('2026-12-31')).toBe('2027-01-01');
  });
});
