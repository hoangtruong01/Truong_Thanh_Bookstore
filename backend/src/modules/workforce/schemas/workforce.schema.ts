import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export enum EmploymentStatus {
  ACTIVE = 'ACTIVE',
  ON_LEAVE = 'ON_LEAVE',
  INACTIVE = 'INACTIVE',
  TERMINATED = 'TERMINATED',
}

@Schema({ timestamps: true })
export class Employee {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
    unique: true,
  })
  user: Types.ObjectId;

  @Prop({ required: true, unique: true, uppercase: true, trim: true })
  employeeCode: string;

  @Prop({ required: true, trim: true })
  department: string;

  @Prop({ required: true, trim: true })
  position: string;

  // Store codes are organizational labels, not Warehouse IDs or access grants.
  @Prop({ type: [String], default: [] })
  storeCodes: string[];

  @Prop({ type: String, enum: EmploymentStatus, required: true })
  status: EmploymentStatus;

  @Prop({ required: true })
  joinedOn: string;

  @Prop({ type: String, default: null })
  endedOn: string | null;

  @Prop({ required: true, default: 1 })
  revision: number;
}
export type EmployeeDocument = HydratedDocument<Employee>;
export const EmployeeSchema = SchemaFactory.createForClass(Employee);
EmployeeSchema.index({ department: 1, status: 1 });

export enum AttributionSource {
  POS = 'POS',
  ONLINE = 'ONLINE',
}
export enum AttributionStatus {
  DRAFT = 'DRAFT',
  APPROVED = 'APPROVED',
}

@Schema({ _id: false })
export class SalesAllocation {
  @Prop({ type: SchemaTypes.ObjectId, ref: Employee.name, required: true })
  employee: Types.ObjectId;

  @Prop({ required: true, min: 1, max: 10000 })
  shareBps: number;
}
const SalesAllocationSchema = SchemaFactory.createForClass(SalesAllocation);

@Schema({ timestamps: true })
export class SalesAttribution {
  @Prop({ type: String, enum: AttributionSource, required: true })
  sourceType: AttributionSource;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  sourceId: Types.ObjectId;

  @Prop({ type: [SalesAllocationSchema], default: [] })
  allocations: SalesAllocation[];

  @Prop({ type: SchemaTypes.ObjectId, ref: Employee.name, default: null })
  accountManager: Types.ObjectId | null;

  @Prop({
    type: String,
    enum: AttributionStatus,
    default: AttributionStatus.DRAFT,
  })
  status: AttributionStatus;

  @Prop({ type: String, default: null })
  policyReference: string | null;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  approvedBy: Types.ObjectId | null;

  @Prop({ type: Date, default: null })
  approvedAt: Date | null;

  // Reserved for a consuming closed KPI/payroll period; never client-writable.
  @Prop({ type: Date, default: null })
  lockedAt: Date | null;

  @Prop({ required: true, default: 1 })
  revision: number;
}
export type SalesAttributionDocument = HydratedDocument<SalesAttribution>;
export const SalesAttributionSchema =
  SchemaFactory.createForClass(SalesAttribution);
SalesAttributionSchema.index({ sourceType: 1, sourceId: 1 }, { unique: true });
SalesAttributionSchema.index({ 'allocations.employee': 1, status: 1 });

export const WORKFORCE_AUDIT_ENTITIES = [
  'EMPLOYEE',
  'ATTRIBUTION',
  'ATTENDANCE',
  // WF-TIME-01b
  'SHIFT',
  'SHIFT_ASSIGNMENT',
  'ATTENDANCE_ADJUSTMENT',
  'ATTENDANCE_PERIOD',
  // WF-TIME-01c
  'LEAVE_REQUEST',
  'OVERTIME_REQUEST',
] as const;
export type WorkforceAuditEntity = (typeof WORKFORCE_AUDIT_ENTITIES)[number];

// Append-only audit collection; no update/delete endpoint or truncated history.
@Schema({ timestamps: { createdAt: true, updatedAt: false } })
export class WorkforceAudit {
  @Prop({ required: true, enum: [...WORKFORCE_AUDIT_ENTITIES] })
  entityType: string;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  entityId: Types.ObjectId;

  @Prop({ required: true })
  revision: number;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  actor: Types.ObjectId;

  @Prop({ required: true })
  action: string;

  @Prop({ required: true, trim: true })
  reason: string;

  @Prop({ type: SchemaTypes.Mixed, default: null })
  before: Record<string, unknown> | null;

  @Prop({ type: SchemaTypes.Mixed, required: true })
  after: Record<string, unknown>;
}
export const WorkforceAuditSchema =
  SchemaFactory.createForClass(WorkforceAudit);
WorkforceAuditSchema.index(
  { entityType: 1, entityId: 1, revision: 1 },
  { unique: true },
);
