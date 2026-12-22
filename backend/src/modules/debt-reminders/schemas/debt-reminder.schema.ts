import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/** Single active template (key = DEBT_REMINDER); each save bumps `version`. */
@Schema({ timestamps: true, collection: 'debt_reminder_templates' })
export class DebtReminderTemplate {
  @Prop({ required: true, unique: true })
  key: string;

  @Prop({ required: true, trim: true, maxlength: 300 })
  subject: string;

  // Sanitised with TEMPLATE_ALLOWLIST before storing.
  @Prop({ required: true })
  bodyHtml: string;

  // Days after the send date used for {:PAY_BEFORE_DATE:}.
  @Prop({ required: true, min: 1, max: 90, default: 7 })
  payBeforeDays: number;

  // Minimum days between two reminders to the same customer.
  @Prop({ required: true, min: 0, max: 30, default: 3 })
  cooldownDays: number;

  @Prop({ type: [String], default: [] })
  internalCc: string[];

  @Prop({ required: true, default: 1 })
  version: number;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  updatedBy: Types.ObjectId | null;
}
export type DebtReminderTemplateDocument =
  HydratedDocument<DebtReminderTemplate>;
export const DebtReminderTemplateSchema =
  SchemaFactory.createForClass(DebtReminderTemplate);

/** Immutable snapshot of every saved template version. */
@Schema({ timestamps: true, collection: 'debt_reminder_template_versions' })
export class DebtReminderTemplateVersion {
  @Prop({ required: true })
  key: string;

  @Prop({ required: true })
  version: number;

  @Prop({ required: true })
  subject: string;

  @Prop({ required: true })
  bodyHtml: string;

  @Prop({ required: true })
  payBeforeDays: number;

  @Prop({ required: true })
  cooldownDays: number;

  @Prop({ type: [String], default: [] })
  internalCc: string[];

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  createdBy: Types.ObjectId;
}
export const DebtReminderTemplateVersionSchema = SchemaFactory.createForClass(
  DebtReminderTemplateVersion,
);
DebtReminderTemplateVersionSchema.index(
  { key: 1, version: 1 },
  { unique: true },
);

/** Where a wholesale customer receives debt notices (often an accounting office). */
@Schema({ timestamps: true, collection: 'debt_contacts' })
export class DebtContact {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
    unique: true,
  })
  customer: Types.ObjectId;

  // Name printed on the notice, e.g. "Trường THCS ...".
  @Prop({ type: String, trim: true, maxlength: 200, default: '' })
  billingName: string;

  @Prop({ required: true, lowercase: true, trim: true, maxlength: 254 })
  email: string;

  @Prop({ type: [String], default: [] })
  cc: string[];

  @Prop({ type: String, trim: true, maxlength: 120, default: '' })
  contactName: string;

  @Prop({ type: String, trim: true, maxlength: 300, default: '' })
  address: string;

  @Prop({ required: true, default: 1 })
  revision: number;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  updatedBy: Types.ObjectId | null;
}
export type DebtContactDocument = HydratedDocument<DebtContact>;
export const DebtContactSchema = SchemaFactory.createForClass(DebtContact);

export enum ReminderItemStatus {
  QUEUED = 'QUEUED',
  SENT = 'SENT',
  FAILED = 'FAILED',
}

@Schema({ _id: true })
export class DebtReminderItem {
  _id: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  customer: Types.ObjectId;

  @Prop({ required: true })
  customerName: string;

  @Prop({ required: true })
  email: string;

  @Prop({ type: [String], default: [] })
  cc: string[];

  @Prop({ type: [SchemaTypes.ObjectId], default: [] })
  receivables: Types.ObjectId[];

  @Prop({ required: true })
  totalRemaining: number;

  @Prop({ required: true })
  totalOverdue: number;

  // Exactly what was sent (history / audit).
  @Prop({ required: true })
  subject: string;

  @Prop({ required: true })
  html: string;

  @Prop({ type: String, enum: ReminderItemStatus, required: true })
  status: ReminderItemStatus;

  // Changes on manual retry; outbox events carrying an old token are ignored.
  @Prop({ required: true })
  sendToken: string;

  @Prop({ type: SchemaTypes.ObjectId, default: null })
  outboxEvent: Types.ObjectId | null;

  @Prop({ default: 0 })
  attempts: number;

  @Prop({ type: String, default: null })
  lastError: string | null;

  @Prop({ type: Date, default: null })
  sentAt: Date | null;
}
export const DebtReminderItemSchema =
  SchemaFactory.createForClass(DebtReminderItem);

@Schema({ timestamps: true, collection: 'debt_reminder_batches' })
export class DebtReminderBatch {
  @Prop({ required: true, unique: true })
  code: string;

  // Client-generated per confirmation; a repeated submit returns the same batch.
  @Prop({ required: true, unique: true })
  idempotencyKey: string;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  createdBy: Types.ObjectId;

  @Prop({ required: true })
  createdByName: string;

  @Prop({ required: true })
  templateVersion: number;

  @Prop({ type: [DebtReminderItemSchema], default: [] })
  items: DebtReminderItem[];

  createdAt?: Date;
}
export type DebtReminderBatchDocument = HydratedDocument<DebtReminderBatch>;
export const DebtReminderBatchSchema =
  SchemaFactory.createForClass(DebtReminderBatch);
DebtReminderBatchSchema.index({ 'items.customer': 1, createdAt: -1 });
DebtReminderBatchSchema.index({ createdAt: -1 });
