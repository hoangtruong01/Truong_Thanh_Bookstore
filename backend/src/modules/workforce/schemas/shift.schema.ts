import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { Employee } from './workforce.schema';
import { AttendanceRecord } from './attendance.schema';

/**
 * WF-TIME-01b: shift definitions and per-day assignment. Times are Vietnam local
 * wall-clock 'HH:mm'. No pay rate, allowance or penalty is stored here.
 */
@Schema({ timestamps: true })
export class ShiftDefinition {
  @Prop({
    required: true,
    unique: true,
    uppercase: true,
    trim: true,
    maxlength: 20,
  })
  code: string;

  @Prop({ required: true, trim: true, maxlength: 100 })
  name: string;

  @Prop({ required: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ })
  startTime: string;

  @Prop({ required: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ })
  endTime: string;

  @Prop({ required: true, default: false })
  overnight: boolean;

  @Prop({ required: true, default: 0, min: 0 })
  breakMinutes: number;

  @Prop({ required: true, default: true })
  active: boolean;

  @Prop({ required: true, default: 1 })
  revision: number;
}
export type ShiftDefinitionDocument = HydratedDocument<ShiftDefinition>;
export const ShiftDefinitionSchema =
  SchemaFactory.createForClass(ShiftDefinition);

@Schema({ timestamps: true })
export class ShiftAssignment {
  @Prop({ type: SchemaTypes.ObjectId, ref: Employee.name, required: true })
  employee: Types.ObjectId;

  // Vietnam date the shift STARTS on ('YYYY-MM-DD'); overnight shifts end next day.
  @Prop({ required: true, match: /^\d{4}-\d{2}-\d{2}$/ })
  workDate: string;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: ShiftDefinition.name,
    required: true,
  })
  shift: Types.ObjectId;

  @Prop({ required: true, default: 1 })
  revision: number;
}
export type ShiftAssignmentDocument = HydratedDocument<ShiftAssignment>;
export const ShiftAssignmentSchema =
  SchemaFactory.createForClass(ShiftAssignment);
// One shift per employee per day.
ShiftAssignmentSchema.index({ employee: 1, workDate: 1 }, { unique: true });

export enum AdjustmentStatus {
  REQUESTED = 'REQUESTED',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
}

/** A proposed correction of an attendance record; approved by someone else. */
@Schema({ timestamps: true })
export class AttendanceAdjustment {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: AttendanceRecord.name,
    required: true,
  })
  record: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: Employee.name, required: true })
  employee: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  requestedBy: Types.ObjectId;

  // Record revision the request was based on; approval fails if the record changed.
  @Prop({ required: true })
  recordRevision: number;

  @Prop({ type: Date, required: true })
  clockInAt: Date;

  @Prop({ type: Date, required: true })
  clockOutAt: Date;

  @Prop({ required: true, trim: true, maxlength: 500 })
  reason: string;

  @Prop({ type: String, enum: AdjustmentStatus, required: true })
  status: AdjustmentStatus;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  reviewedBy: Types.ObjectId | null;

  @Prop({ type: Date, default: null })
  reviewedAt: Date | null;

  @Prop({ type: String, default: null, trim: true, maxlength: 500 })
  reviewReason: string | null;

  // Direct correction by SUPER_ADMIN (no separate request/approval step).
  @Prop({ default: false })
  direct: boolean;

  @Prop({ required: true, default: 1 })
  revision: number;
}
export type AttendanceAdjustmentDocument =
  HydratedDocument<AttendanceAdjustment>;
export const AttendanceAdjustmentSchema =
  SchemaFactory.createForClass(AttendanceAdjustment);
AttendanceAdjustmentSchema.index({ status: 1, createdAt: -1 });
// At most one pending request per attendance record.
AttendanceAdjustmentSchema.index(
  { record: 1 },
  {
    unique: true,
    partialFilterExpression: { status: AdjustmentStatus.REQUESTED },
    name: 'uniq_pending_adjustment_per_record',
  },
);

/**
 * Month lock ('YYYY-MM', Vietnam dates). The document also serialises writes:
 * every attendance write in the period increments `writeSeq` inside its
 * transaction, so a concurrent lock/unlock gets a WriteConflict instead of
 * racing past the check.
 */
@Schema({ timestamps: true })
export class AttendancePeriodLock {
  @Prop({ required: true, unique: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ })
  period: string;

  @Prop({ required: true, default: false })
  locked: boolean;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  lockedBy: Types.ObjectId | null;

  @Prop({ type: Date, default: null })
  lockedAt: Date | null;

  @Prop({ required: true, default: 0 })
  writeSeq: number;

  @Prop({ required: true, default: 1 })
  revision: number;
}
export type AttendancePeriodLockDocument =
  HydratedDocument<AttendancePeriodLock>;
export const AttendancePeriodLockSchema =
  SchemaFactory.createForClass(AttendancePeriodLock);
