import { Injectable, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { OrderSource, OrderStatus, PaymentStatus } from '../../../common/enums';
import { Order, OrderDocument } from '../../orders/schemas/order.schema';
import {
  POSCustomerType,
  POSOrder,
  POSOrderDocument,
  POSOrderStatus,
} from '../../pos/schemas/pos-order.schema';
import { ReportSettingsService } from '../report-settings.service';
import {
  buildDailyRevenueRows,
  OnlineOrderLike,
  PosOrderLike,
  RevenueDayRow,
} from './revenue-metrics';

export type RevenueChannel = 'ALL' | 'POS' | 'WEB' | 'MOBILE' | 'WHOLESALE';

export interface RevenueTotals {
  count: number;
  subtotal: number;
  discount: number;
  grossSales: number;
  shippingFee: number;
  refund: number;
  refundShipping: number;
  total: number;
  cogs: number;
  grossCogs: number;
  returnedCogs: number;
  grossProfit: number;
}

const ONLINE_SALE_FIELDS =
  'total subtotal shippingFee discount loyaltyDiscount orderStatus createdAt revenueRecognizedAt items.costPrice items.quantity';
const ONLINE_REFUND_FIELDS =
  'total shippingFee orderStatus revenueRecognizedAt items.costPrice items.quantity items.returnedQuantity refundHistory.amount refundHistory.refundedAt';
const POS_SALE_FIELDS =
  'subtotal totalDiscountAmount finalAmount totalRefundedAmount createdAt refundHistory.refundedAt items.product items.unit items.quantity items.baseQuantity items.conversionRatio items.costPrice items.returnedQuantity';
const POS_REFUND_FIELDS =
  'items.product items.unit items.costPrice refundHistory.refundedAt refundHistory.totalRefundAmount refundHistory.items.product refundHistory.items.unit refundHistory.items.baseQuantity refundHistory.items.condition';

/**
 * DI-01: Nguồn doanh thu duy nhất cho dashboard, báo cáo doanh thu và AI.
 * Định nghĩa chi tiết xem `revenue-metrics.ts`.
 */
@Injectable()
export class RevenueMetricsService {
  constructor(
    private readonly settings: ReportSettingsService,
    @Optional()
    @InjectModel(Order.name)
    private readonly orderModel?: Model<OrderDocument>,
    @Optional()
    @InjectModel(POSOrder.name)
    private readonly posOrderModel?: Model<POSOrderDocument>,
  ) {}

  private onlineSourceFilter(channel: RevenueChannel): Record<string, unknown> {
    if (channel === 'WEB') {
      // Đơn cũ chưa có orderSource được coi là WEB (giữ quy tắc BUG-012).
      return { orderSource: { $in: [OrderSource.WEB, null] } };
    }
    if (channel === 'MOBILE') return { orderSource: OrderSource.MOBILE };
    return {};
  }

  private posTypeFilter(channel: RevenueChannel): Record<string, unknown> {
    if (channel === 'WHOLESALE')
      return { customerType: POSCustomerType.WHOLESALE };
    if (channel === 'POS')
      return { customerType: { $ne: POSCustomerType.WHOLESALE } };
    return {};
  }

  async getDailyRows(
    start: Date,
    end: Date,
    channel: RevenueChannel = 'ALL',
  ): Promise<{ rows: RevenueDayRow[]; includeShipping: boolean }> {
    const { revenueIncludesShipping } = await this.settings.get();
    const range = { $gte: start, $lte: end };
    const wantOnline = channel !== 'POS' && channel !== 'WHOLESALE';
    const wantPos = channel !== 'WEB' && channel !== 'MOBILE';

    const [onlineSales, onlineRefunds, posSales, posRefunds] =
      await Promise.all([
        wantOnline && this.orderModel
          ? this.orderModel
              .find({
                ...this.onlineSourceFilter(channel),
                $or: [
                  // Đơn đang hợp lệ: đã thanh toán hoặc đã giao/hoàn tất.
                  {
                    orderStatus: {
                      $nin: [OrderStatus.CANCELLED, OrderStatus.RETURNED],
                    },
                    $and: [
                      {
                        $or: [
                          { paymentStatus: PaymentStatus.PAID },
                          {
                            orderStatus: {
                              $in: [
                                OrderStatus.DELIVERED,
                                OrderStatus.COMPLETED,
                              ],
                            },
                          },
                        ],
                      },
                      {
                        $or: [
                          { revenueRecognizedAt: range },
                          {
                            revenueRecognizedAt: { $exists: false },
                            createdAt: range,
                          },
                        ],
                      },
                    ],
                  },
                  // Đơn đã hủy/trả nhưng từng được ghi nhận doanh thu: vẫn tính vào
                  // ngày ghi nhận, tiền hoàn trừ vào ngày hoàn.
                  {
                    orderStatus: {
                      $in: [OrderStatus.CANCELLED, OrderStatus.RETURNED],
                    },
                    revenueRecognizedAt: range,
                  },
                ],
              })
              .select(ONLINE_SALE_FIELDS)
              .lean<OnlineOrderLike[]>()
              .exec()
          : Promise.resolve([] as OnlineOrderLike[]),
        wantOnline && this.orderModel
          ? this.orderModel
              .find({
                ...this.onlineSourceFilter(channel),
                'refundHistory.refundedAt': range,
              })
              .select(ONLINE_REFUND_FIELDS)
              .lean<OnlineOrderLike[]>()
              .exec()
          : Promise.resolve([] as OnlineOrderLike[]),
        wantPos && this.posOrderModel
          ? this.posOrderModel
              .find({
                ...this.posTypeFilter(channel),
                status: { $ne: POSOrderStatus.CANCELLED },
                createdAt: range,
              })
              .select(POS_SALE_FIELDS)
              .lean<PosOrderLike[]>()
              .exec()
          : Promise.resolve([] as PosOrderLike[]),
        wantPos && this.posOrderModel
          ? this.posOrderModel
              .find({
                ...this.posTypeFilter(channel),
                'refundHistory.refundedAt': range,
              })
              .select(POS_REFUND_FIELDS)
              .lean<PosOrderLike[]>()
              .exec()
          : Promise.resolve([] as PosOrderLike[]),
      ]);

    return {
      includeShipping: revenueIncludesShipping,
      rows: buildDailyRevenueRows({
        start,
        end,
        includeShipping: revenueIncludesShipping,
        onlineSales,
        onlineRefunds,
        posSales,
        posRefunds,
      }),
    };
  }

  static sumRows(rows: RevenueDayRow[]): RevenueTotals {
    const totals: RevenueTotals = {
      count: 0,
      subtotal: 0,
      discount: 0,
      grossSales: 0,
      shippingFee: 0,
      refund: 0,
      refundShipping: 0,
      total: 0,
      cogs: 0,
      grossCogs: 0,
      returnedCogs: 0,
      grossProfit: 0,
    };
    for (const r of rows) {
      for (const key of Object.keys(totals) as Array<keyof RevenueTotals>) {
        totals[key] += r[key] || 0;
      }
    }
    return totals;
  }
}
