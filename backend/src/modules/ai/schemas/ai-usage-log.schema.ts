import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type AiUsageLogDocument = AiUsageLog & Document;

export enum AiUsageStatus {
  SUCCESS = 'SUCCESS',
  ERROR = 'ERROR',
  /** Bị chặn trước khi gọi provider: AI tắt, chưa cấu hình, vượt hạn mức. */
  REJECTED = 'REJECTED',
}

/**
 * Nhật ký sử dụng AI (usage + audit).
 *
 * Chủ ý KHÔNG lưu nội dung câu hỏi/câu trả lời hay dữ liệu nghiệp vụ, chỉ lưu
 * metadata để đo chi phí, hạn mức, lỗi và truy vết ai đã dùng công cụ nào.
 * Bản ghi tự hết hạn sau ~13 tháng (TTL) vì không chứa dữ liệu nghiệp vụ.
 */
@Schema({ timestamps: { createdAt: true, updatedAt: false } })
export class AiUsageLog {
  @Prop({ required: true, index: true })
  feature: string; // vd. 'copilot.ask', 'landing-page.generate'

  @Prop({ type: Types.ObjectId, ref: 'User', index: true })
  user?: Types.ObjectId;

  @Prop()
  provider?: string;

  /** Tên model AI (không đặt là `model` để tránh trùng Document.model của Mongoose). */
  @Prop()
  aiModel?: string;

  @Prop({ required: true, enum: AiUsageStatus })
  status: AiUsageStatus;

  @Prop()
  errorCode?: string;

  @Prop({ default: 0 })
  inputTokens: number;

  @Prop({ default: 0 })
  outputTokens: number;

  @Prop({ default: 0 })
  latencyMs: number;

  /** Tên công cụ nghiệp vụ AI đã gọi trong lượt này (chỉ tên, không có dữ liệu). */
  @Prop({ type: [String], default: [] })
  toolCalls: string[];

  createdAt?: Date;
}

export const AiUsageLogSchema = SchemaFactory.createForClass(AiUsageLog);

AiUsageLogSchema.index({ user: 1, createdAt: -1 });
AiUsageLogSchema.index({ feature: 1, createdAt: -1 });
AiUsageLogSchema.index(
  { createdAt: 1 },
  { expireAfterSeconds: 400 * 24 * 60 * 60 },
);
