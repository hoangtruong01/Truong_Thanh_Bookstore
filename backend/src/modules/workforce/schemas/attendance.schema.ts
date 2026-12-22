import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { Employee } from './workforce.schema';

export enum AttendanceSource {
  SELF = 'SELF',
  MANUAL = 'MANUAL',
}

export enum AttendanceStatus {
  OPEN = 'OPEN',
  SUBMITTED = 'SUBMITTED',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
  // WF-TIME-01b: times corrected through an approved adjustment request.
  ADJUSTED = 'ADJUSTED',
}

/** Clock times before the first approved adjustment (never overwritten). */
export interface AttendanceOriginalTimes {
  clockInAt: Date;
  clockOutAt: Date | null;
  workDate: string;
}

/**
 * WF-TIME-01a: raw clock-in/clock-out evidence only. No pay, overtime, break,
 * rounding or lateness policy is derived or stored here.
 */
@Schema({ timestamps: true })
export class AttendanceRecord {
  @Prop({ type: SchemaTypes.ObjectId, ref: Employee.name, required: true })
  employee: Types.ObjectId;

  // Vietnam calendar date (UTC+7) of clockInAt, 'YYYY-MM-DD'; server-computed.
  @Prop({ required: true, match: /^\d{4}-\d{2}-\d{2}$/ })
  workDate: string;

  @Prop({ type: Date, required: true })
  clockInAt: Date;

  @Prop({ type: Date, default: null })
  clockOutAt: Date | null;

  @Prop({ type: String, enum: AttendanceSource, required: true })
  source: AttendanceSource;

  @Prop({ type: String, enum: AttendanceStatus, required: true })
  status: AttendanceStatus;

  @Prop({ type: String, default: null, trim: true, maxlength: 500 })
  note: string | null;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  reviewedBy: Types.ObjectId | null;

  @Prop({ type: Date, default: null })
  reviewedAt: Date | null;

  // WF-TIME-01b: first values before any approved adjustment; null if never adjusted.
  @Prop({ type: SchemaTypes.Mixed, default: null })
  original: AttendanceOriginalTimes | null;

  @Prop({ required: true, default: 1 })
  revision: number;
}
export type AttendanceRecordDocument = HydratedDocument<AttendanceRecord>;
export const AttendanceRecordSchema =
  SchemaFactory.createForClass(AttendanceRecord);
AttendanceRecordSchema.index({ employee: 1, workDate: 1 });
AttendanceRecordSchema.index({ status: 1, workDate: 1 });
// At most one OPEN clock-in per employee, enforced by MongoDB under concurrency.
AttendanceRecordSchema.index(
  { employee: 1 },
  {
    unique: true,
    partialFilterExpression: { status: AttendanceStatus.OPEN },
    name: 'uniq_open_attendance_per_employee',
  },
);
