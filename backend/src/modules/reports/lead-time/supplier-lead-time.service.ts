import { Injectable, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  GoodsReceipt,
  GoodsReceiptDocument,
} from '../../purchasing/schemas/goods-receipt.schema';
import {
  PurchaseOrder,
  PurchaseOrderDocument,
  PurchaseOrderStatus,
} from '../../purchasing/schemas/purchase-order.schema';
import {
  Supplier,
  SupplierDocument,
} from '../../suppliers/schemas/supplier.schema';
import {
  computeSupplierLeadTimes,
  LEAD_TIME_DEFINITION,
  LEAD_TIME_LIMITATIONS,
  LeadTimePo,
  LeadTimeReceipt,
  SupplierLeadTimeStats,
} from './supplier-lead-time';

const DAY_MS = 24 * 60 * 60 * 1000;

function intEnv(name: string, fallback: number, min: number, max: number) {
  const v = Number(process.env[name]);
  return Number.isInteger(v) && v >= min && v <= max ? v : fallback;
}

/**
 * PROC-01: tham số nghiệp vụ CHƯA được chủ cửa hàng duyệt → cấu hình qua env, có
 * giá trị mặc định thận trọng và luôn được trả kèm kết quả.
 */
export function leadTimeSettings() {
  return {
    minSamples: intEnv('PROC_LEAD_TIME_MIN_SAMPLES', 3, 1, 50),
    defaultLeadTimeDays: intEnv('PROC_DEFAULT_LEAD_TIME_DAYS', 3, 1, 120),
    lookbackDays: intEnv('PROC_LEAD_TIME_LOOKBACK_DAYS', 365, 30, 1095),
  };
}

export interface SupplierLeadTimeRow extends SupplierLeadTimeStats {
  supplierName: string;
}

@Injectable()
export class SupplierLeadTimeService {
  constructor(
    @Optional()
    @InjectModel(PurchaseOrder.name)
    private readonly poModel?: Model<PurchaseOrderDocument>,
    @Optional()
    @InjectModel(GoodsReceipt.name)
    private readonly grModel?: Model<GoodsReceiptDocument>,
    @Optional()
    @InjectModel(Supplier.name)
    private readonly supplierModel?: Model<SupplierDocument>,
  ) {}

  async getLeadTimes(
    opts: { lookbackDays?: number; supplierId?: string; now?: Date } = {},
  ) {
    const settings = leadTimeSettings();
    const lookbackDays = opts.lookbackDays ?? settings.lookbackDays;
    const now = opts.now ?? new Date();
    const since = new Date(now.getTime() - lookbackDays * DAY_MS);

    const stats = await this.computeStats(since, opts.supplierId, settings);
    const names = await this.supplierNames([...stats.keys()]);
    const rows: SupplierLeadTimeRow[] = [...stats.values()]
      .map((s) => ({ ...s, supplierName: names.get(s.supplierId) || '—' }))
      .sort(
        (a, b) =>
          b.sampleCount - a.sampleCount ||
          a.supplierName.localeCompare(b.supplierName),
      );

    return {
      data: rows,
      settings: { ...settings, lookbackDays },
      period: { since: since.toISOString(), until: now.toISOString() },
      definition: LEAD_TIME_DEFINITION,
      limitations: LEAD_TIME_LIMITATIONS,
    };
  }

  /** supplierId → thống kê; dùng cho đề xuất nhập hàng. */
  async getLeadTimeMap(): Promise<Map<string, SupplierLeadTimeStats>> {
    const settings = leadTimeSettings();
    const since = new Date(Date.now() - settings.lookbackDays * DAY_MS);
    return this.computeStats(since, undefined, settings);
  }

  private async computeStats(
    since: Date,
    supplierId: string | undefined,
    settings: { minSamples: number; defaultLeadTimeDays: number },
  ): Promise<Map<string, SupplierLeadTimeStats>> {
    if (!this.poModel || !this.grModel) return new Map();
    const poFilter: Record<string, unknown> = {
      isDeleted: false,
      status: {
        $in: [
          PurchaseOrderStatus.SENT,
          PurchaseOrderStatus.PARTIALLY_RECEIVED,
          PurchaseOrderStatus.FULLY_RECEIVED,
          PurchaseOrderStatus.CANCELLED,
        ],
      },
      // Lọc thô theo thời điểm cập nhật; mốc bắt đầu chính xác kiểm ở hàm thuần.
      updatedAt: { $gte: since },
    };
    if (supplierId && Types.ObjectId.isValid(supplierId)) {
      poFilter.supplier = new Types.ObjectId(supplierId);
    }
    const pos = await this.poModel
      .find(poFilter)
      .select('supplier status approvedAt expectedDeliveryDate history')
      .lean<LeadTimePo[]>()
      .exec();
    if (pos.length === 0) return new Map();

    const receipts = await this.grModel
      .find({
        purchaseOrder: { $in: pos.map((p) => p._id) },
        isDeleted: false,
      })
      .select('purchaseOrder receivedAt isDeleted')
      .lean<LeadTimeReceipt[]>()
      .exec();

    return computeSupplierLeadTimes(pos, receipts, {
      since,
      minSamples: settings.minSamples,
      defaultLeadTimeDays: settings.defaultLeadTimeDays,
    });
  }

  private async supplierNames(ids: string[]): Promise<Map<string, string>> {
    const map = new Map<string, string>();
    if (!this.supplierModel || ids.length === 0) return map;
    const rows = await this.supplierModel
      .find({ _id: { $in: ids } })
      .select('name')
      .lean<Array<{ _id: unknown; name?: string }>>()
      .exec();
    for (const r of rows) map.set(String(r._id), r.name || '—');
    return map;
  }
}
