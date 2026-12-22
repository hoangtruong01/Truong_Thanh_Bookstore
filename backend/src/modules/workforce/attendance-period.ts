import { ConflictException } from '@nestjs/common';
import { ClientSession, Model } from 'mongoose';
import { AttendancePeriodLock } from './schemas/shift.schema';
import { periodOf } from './shift-time';

/**
 * WF-TIME-01b: call inside the write transaction BEFORE changing attendance data
 * of `workDates`. Upserts the period document and increments `writeSeq`, which
 * makes a concurrent lock (that also writes this document) fail with a
 * WriteConflict instead of committing alongside the write. Throws 409 when the
 * period is locked.
 */
export async function assertPeriodsOpen(
  periods: Model<AttendancePeriodLock>,
  session: ClientSession,
  workDates: string[],
): Promise<void> {
  const unique = [...new Set(workDates.map(periodOf))].sort();
  for (const period of unique) {
    const doc = await periods
      .findOneAndUpdate(
        { period },
        {
          $inc: { writeSeq: 1 },
          $setOnInsert: { period, locked: false, revision: 1 },
        },
        { upsert: true, new: true, session },
      )
      .lean()
      .exec();
    if (doc?.locked)
      throw new ConflictException(
        `Kỳ chấm công ${period} đã khóa; không thể thêm hoặc sửa dữ liệu`,
      );
  }
}
