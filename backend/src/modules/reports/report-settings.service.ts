import { Injectable, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  REPORT_SETTING_KEY,
  ReportSetting,
  ReportSettingDocument,
} from './schemas/report-setting.schema';
import { UpdateReportSettingsDto } from './dto/report-settings.dto';

export interface ReportSettingsView {
  revenueIncludesShipping: boolean;
  updatedAt?: Date;
  history: Array<{
    field: string;
    from: unknown;
    to: unknown;
    changedByName?: string;
    changedAt: Date;
  }>;
}

const DEFAULTS = { revenueIncludesShipping: true };
const MAX_HISTORY = 50;

/** DI-01: đọc/ghi cấu hình định nghĩa chỉ tiêu báo cáo. */
@Injectable()
export class ReportSettingsService {
  constructor(
    @Optional()
    @InjectModel(ReportSetting.name)
    private readonly settingModel?: Model<ReportSettingDocument>,
  ) {}

  async get(): Promise<ReportSettingsView> {
    const doc = this.settingModel
      ? await this.settingModel
          .findOne({ key: REPORT_SETTING_KEY })
          .lean<ReportSetting & { updatedAt?: Date }>()
          .exec()
      : null;
    return {
      revenueIncludesShipping:
        doc?.revenueIncludesShipping ?? DEFAULTS.revenueIncludesShipping,
      updatedAt: doc?.updatedAt,
      history: (doc?.history || [])
        .slice(-10)
        .reverse()
        .map((h) => ({
          field: h.field,
          from: h.from,
          to: h.to,
          changedByName: h.changedByName,
          changedAt: h.changedAt,
        })),
    };
  }

  async update(
    dto: UpdateReportSettingsDto,
    actor: { id?: string; fullName?: string; email?: string },
  ): Promise<ReportSettingsView> {
    if (!this.settingModel) return this.get();
    const current = await this.get();
    const changes: Array<Record<string, unknown>> = [];
    const set: Record<string, unknown> = {};

    if (
      dto.revenueIncludesShipping !== undefined &&
      dto.revenueIncludesShipping !== current.revenueIncludesShipping
    ) {
      set.revenueIncludesShipping = dto.revenueIncludesShipping;
      changes.push({
        field: 'revenueIncludesShipping',
        from: current.revenueIncludesShipping,
        to: dto.revenueIncludesShipping,
        changedBy:
          actor.id && Types.ObjectId.isValid(actor.id)
            ? new Types.ObjectId(actor.id)
            : undefined,
        changedByName: actor.fullName || actor.email,
        changedAt: new Date(),
      });
    }

    if (changes.length === 0) return current;

    await this.settingModel
      .updateOne(
        { key: REPORT_SETTING_KEY },
        {
          $set: set,
          $push: { history: { $each: changes, $slice: -MAX_HISTORY } },
          $setOnInsert: { key: REPORT_SETTING_KEY },
        },
        { upsert: true },
      )
      .exec();
    return this.get();
  }
}
