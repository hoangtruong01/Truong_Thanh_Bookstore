import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { AuditAction, AuditEntityType } from '../audit-log.types';

export type AuditLogDocument = HydratedDocument<AuditLog>;

@Schema({ _id: false })
export class AuditLogChange {
  @Prop({ required: true })
  field: string;

  @Prop()
  label?: string;

  @Prop({ type: SchemaTypes.Mixed })
  before?: unknown;

  @Prop({ type: SchemaTypes.Mixed })
  after?: unknown;
}

const AuditLogChangeSchema = SchemaFactory.createForClass(AuditLogChange);

/**
 * AUDIT-LOG-01: nhật ký thao tác — chỉ thêm vào. Mọi lệnh sửa/xoá qua Mongoose
 * đều bị chặn ở hook bên dưới (không thay cho phân quyền ở tầng database).
 */
@Schema({
  collection: 'audit_logs',
  timestamps: { createdAt: true, updatedAt: false },
  versionKey: false,
})
export class AuditLog {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  actorId: Types.ObjectId | null;

  /** Tên/vai trò lúc thao tác (ảnh chụp, không đổi khi user đổi tên). */
  @Prop()
  actorName?: string;

  @Prop()
  actorRole?: string;

  @Prop({ type: String, enum: AuditEntityType, required: true })
  entityType: AuditEntityType;

  @Prop({ required: true })
  entityId: string;

  @Prop()
  entityLabel?: string;

  @Prop({ type: String, enum: AuditAction, required: true })
  action: AuditAction;

  @Prop({ type: [AuditLogChangeSchema], default: [] })
  changes: AuditLogChange[];

  @Prop({ type: SchemaTypes.Mixed })
  meta?: Record<string, unknown>;

  @Prop({ type: [String], default: [] })
  refs: string[];

  @Prop()
  ip?: string;

  @Prop()
  correlationId?: string;

  /** Route gốc, vd. "PATCH /users/:id/permissions". */
  @Prop()
  route?: string;

  createdAt?: Date;
}

export const AuditLogSchema = SchemaFactory.createForClass(AuditLog);

AuditLogSchema.index({ entityType: 1, entityId: 1, createdAt: -1 });
AuditLogSchema.index({ refs: 1, createdAt: -1 });
AuditLogSchema.index({ actorId: 1, createdAt: -1 });
AuditLogSchema.index({ action: 1, createdAt: -1 });
AuditLogSchema.index({ entityType: 1, createdAt: -1 });

export const AUDIT_LOG_IMMUTABLE_MESSAGE =
  'Nhật ký thao tác chỉ được thêm mới, không được sửa hoặc xoá';

const blockedQueryOps = [
  'updateOne',
  'updateMany',
  'findOneAndUpdate',
  'replaceOne',
  'findOneAndReplace',
  'deleteOne',
  'deleteMany',
  'findOneAndDelete',
] as const;

for (const op of blockedQueryOps) {
  AuditLogSchema.pre(op, function () {
    throw new Error(AUDIT_LOG_IMMUTABLE_MESSAGE);
  });
}

AuditLogSchema.pre('deleteOne', { document: true, query: false }, function () {
  throw new Error(AUDIT_LOG_IMMUTABLE_MESSAGE);
});

AuditLogSchema.pre('save', function () {
  if (!this.isNew) throw new Error(AUDIT_LOG_IMMUTABLE_MESSAGE);
});
