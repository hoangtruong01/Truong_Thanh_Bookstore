import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type ReportSettingDocument = ReportSetting & Document;

export const REPORT_SETTING_KEY = 'default';

@Schema({ _id: false })
export class ReportSettingChange {
  @Prop({ required: true })
  field: string;

  @Prop({ type: Object })
  from: unknown;

  @Prop({ type: Object })
  to: unknown;

  @Prop({ type: Types.ObjectId, ref: 'User' })
  changedBy?: Types.ObjectId;

  @Prop()
  changedByName?: string;

  @Prop({ default: Date.now })
  changedAt: Date;
}

export const ReportSettingChangeSchema =
  SchemaFactory.createForClass(ReportSettingChange);

/**
 * DI-01: Cấu hình định nghĩa chỉ tiêu báo cáo (một bản ghi duy nhất, key = 'default').
 * Thay đổi có lịch sử (history) để giải thích vì sao số liệu báo cáo đổi.
 */
@Schema({ timestamps: true })
export class ReportSetting {
  @Prop({ required: true, unique: true, default: REPORT_SETTING_KEY })
  key: string;

  /** Doanh thu có gồm phí vận chuyển thu của khách không. Mặc định true (giữ hành vi cũ). */
  @Prop({ default: true })
  revenueIncludesShipping: boolean;

  @Prop({ type: [ReportSettingChangeSchema], default: [] })
  history: ReportSettingChange[];
}

export const ReportSettingSchema = SchemaFactory.createForClass(ReportSetting);
