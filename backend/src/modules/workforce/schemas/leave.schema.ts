import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { Employee } from './workforce.schema';
import { AttendanceRecord } from './attendance.schema';

/**
 * WF-TIME-01c: leave and overtime REQUESTS only. No leave balance, entitlement,
 * pay, overtime rate or multiplier is stored or derived here.
 */
export enum RequestStatus {
  REQUESTED = 'REQUESTED',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
  CANCELLED = 'CANCELLED',
}

export enum HalfDay {
  AM = 'AM',
  PM = 'PM',
}

@Schema({ timestamps: true })
export class LeaveRequest {
  @Prop({ type: SchemaTypes.ObjectId, ref: Employee.name, required: true })
  employee: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  requestedBy: Types.ObjectId;

  // Code from the configured list (WF_LEAVE_TYPES, chưa phê duyệt).
  @Prop({ required: true, uppercase: true, trim: true, maxlength: 20 })
  type: string;

  // Inclusive Vietnam dates 'YYYY-MM-DD'.
  @Prop({ required: true, match: /^\d{4}-\d{2}-\d{2}$/ })
  fromDate: string;

  @Prop({ required: true, match: /^\d{4}-\d{2}-\d{2}$/ })
  toDate: string;

  // Half day (single-date requests only); null = full day(s).
  @Prop({ type: String, enum: HalfDay, default: null })
  halfDay: HalfDay | null;

  @Prop({ required: true, trim: true, maxlength: 500 })
  reason: string;

  @Prop({ type: String, enum: RequestStatus, required: true })
  status: RequestStatus;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  reviewedBy: Types.ObjectId | null;

  @Prop({ type: Date, default: null })
  reviewedAt: Date | null;

  @Prop({ type: String, default: null, trim: true, maxlength: 500 })
  reviewReason: string | null;

  @Prop({ required: true, default: 1 })
  revision: number;
}
export type LeaveRequestDocument = HydratedDocument<LeaveRequest>;
export const LeaveRequestSchema = SchemaFactory.createForClass(LeaveRequest);
LeaveRequestSchema.index({ employee: 1, status: 1, fromDate: 1, toDate: 1 });
LeaveRequestSchema.index({ status: 1, createdAt: -1 });

export enum OvertimeTiming {
  // Requested before the work is done (workDate today or later).
  PRE = 'PRE',
  // Declared after the fact (workDate in the past).
  POST = 'POST',
}

@Schema({ timestamps: true })
export class OvertimeRequest {
  @Prop({ type: SchemaTypes.ObjectId, ref: Employee.name, required: true })
  employee: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  requestedBy: Types.ObjectId;

  @Prop({ required: true, match: /^\d{4}-\d{2}-\d{2}$/ })
  workDate: string;

  // Whole minutes; no rate or multiplier.
  @Prop({ required: true, min: 1, max: 720 })
  minutes: number;

  // Server-derived from workDate vs today (Vietnam).
  @Prop({ type: String, enum: OvertimeTiming, required: true })
  timing: OvertimeTiming;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: AttendanceRecord.name,
    default: null,
  })
  attendanceRecord: Types.ObjectId | null;

  @Prop({ required: true, trim: true, maxlength: 500 })
  reason: string;

  @Prop({ type: String, enum: RequestStatus, required: true })
  status: RequestStatus;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  reviewedBy: Types.ObjectId | null;

  @Prop({ type: Date, default: null })
  reviewedAt: Date | null;

  @Prop({ type: String, default: null, trim: true, maxlength: 500 })
  reviewReason: string | null;

  @Prop({ required: true, default: 1 })
  revision: number;
}
export type OvertimeRequestDocument = HydratedDocument<OvertimeRequest>;
export const OvertimeRequestSchema =
  SchemaFactory.createForClass(OvertimeRequest);
OvertimeRequestSchema.index({ employee: 1, workDate: 1, status: 1 });
OvertimeRequestSchema.index({ status: 1, createdAt: -1 });
