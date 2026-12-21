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
import {
  Product,
  ProductDocument,
} from '../../products/schemas/product.schema';
import { ReportSettingsService } from '../report-settings.service';
import {
  buildCategoryRevenue,
  CATEGORY_REVENUE_DEFINITION,
  CATEGORY_REVENUE_LIMITATIONS,
  CategoryOnlineOrder,
  CategoryPosOrder,
  CategoryRevenueRow,
} from './category-revenue';
import {
  buildProductProfit,
  PRODUCT_PROFIT_DEFINITION,
  PRODUCT_PROFIT_LIMITATIONS,
  ProductProfitRow,
  ProfitOnlineOrder,
  ProfitPosOrder,
} from './product-profit';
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
  /** DI-02: tổng số dòng hàng thiếu giá vốn trong kỳ (xem RevenueDayRow). */
  missingCostLines: number;
}

const ONLINE_SALE_FIELDS =
  'total subtotal shippingFee discount loyaltyDiscount orderStatus createdAt revenueRecognizedAt items.costPrice items.quantity';
const ONLINE_REFUND_FIELDS =
  'total shippingFee orderStatus revenueRecognizedAt items.costPrice items.quantity items.returnedQuantity refundHistory.amount refundHistory.refundedAt';
const POS_SALE_FIELDS =
  'subtotal totalDiscountAmount finalAmount totalRefundedAmount createdAt refundHistory.refundedAt items.product items.unit items.quantity items.baseQuantity items.conversionRatio items.costPrice items.returnedQuantity';
const POS_REFUND_FIELDS =
  'items.product items.unit items.costPrice refundHistory.refundedAt refundHistory.totalRefundAmount refundHistory.items.product refundHistory.items.unit refundHistory.items.baseQuantity refundHistory.items.condition';

// DI-01b: thêm trường dòng hàng để phân bổ doanh thu theo danh mục.
const CATEGORY_ONLINE_SALE_FIELDS = `${ONLINE_SALE_FIELDS} items.product items.price items.categoryName`;
const CATEGORY_ONLINE_REFUND_FIELDS = `${ONLINE_REFUND_FIELDS} items.product items.price items.categoryName`;
const CATEGORY_POS_SALE_FIELDS = `${POS_SALE_FIELDS} items.lineTotal items.effectiveLineTotal items.netUnitPrice`;
const CATEGORY_POS_REFUND_FIELDS = `${POS_REFUND_FIELDS} items.quantity items.lineTotal items.effectiveLineTotal refundHistory.items.refundAmount`;

interface SourceFields {
  onlineSale: string;
  onlineRefund: string;
  posSale: string;
  posRefund: string;
}

export interface CategoryRevenueResult {
  rows: CategoryRevenueRow[];
  includeShipping: boolean;
  definition: string;
  limitations: string[];
}

/**
 * DI-01: Nguồn doanh thu duy nhất cho dashboard, báo cáo doanh thu và AI.
 * Định nghĩa chi tiết xem `revenue-metrics.ts`; theo danh mục xem `category-revenue.ts`.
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
    @Optional()
    @InjectModel(Product.name)
    private readonly productModel?: Model<ProductDocument>,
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

  /**
   * Bốn tập đơn của DI-01 trong kỳ: bán online, hoàn online, bán POS/Sỉ, hoàn POS/Sỉ.
   * Báo cáo theo ngày và theo danh mục dùng cùng điều kiện lọc, chỉ khác trường lấy về.
   */
  private loadSources<O, P>(
    start: Date,
    end: Date,
    channel: RevenueChannel,
    fields: SourceFields,
  ): Promise<[O[], O[], P[], P[]]> {
    const range = { $gte: start, $lte: end };
    const wantOnline = channel !== 'POS' && channel !== 'WHOLESALE';
    const wantPos = channel !== 'WEB' && channel !== 'MOBILE';

    return Promise.all([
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
                            $in: [OrderStatus.DELIVERED, OrderStatus.COMPLETED],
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
            .select(fields.onlineSale)
            .lean<O[]>()
            .exec()
        : Promise.resolve([] as O[]),
      wantOnline && this.orderModel
        ? this.orderModel
            .find({
              ...this.onlineSourceFilter(channel),
              'refundHistory.refundedAt': range,
            })
            .select(fields.onlineRefund)
            .lean<O[]>()
            .exec()
        : Promise.resolve([] as O[]),
      wantPos && this.posOrderModel
        ? this.posOrderModel
            .find({
              ...this.posTypeFilter(channel),
              status: { $ne: POSOrderStatus.CANCELLED },
              createdAt: range,
            })
            .select(fields.posSale)
            .lean<P[]>()
            .exec()
        : Promise.resolve([] as P[]),
      wantPos && this.posOrderModel
        ? this.posOrderModel
            .find({
              ...this.posTypeFilter(channel),
              'refundHistory.refundedAt': range,
            })
            .select(fields.posRefund)
            .lean<P[]>()
            .exec()
        : Promise.resolve([] as P[]),
    ]);
  }

  async getDailyRows(
    start: Date,
    end: Date,
    channel: RevenueChannel = 'ALL',
  ): Promise<{ rows: RevenueDayRow[]; includeShipping: boolean }> {
    const { revenueIncludesShipping } = await this.settings.get();
    const [onlineSales, onlineRefunds, posSales, posRefunds] =
      await this.loadSources<OnlineOrderLike, PosOrderLike>(
        start,
        end,
        channel,
        {
          onlineSale: ONLINE_SALE_FIELDS,
          onlineRefund: ONLINE_REFUND_FIELDS,
          posSale: POS_SALE_FIELDS,
          posRefund: POS_REFUND_FIELDS,
        },
      );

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

  /**
   * DI-01b: doanh thu thuần tiền hàng theo danh mục, cùng tập đơn với getDailyRows.
   * Cách phân bổ xem `category-revenue.ts`.
   */
  async getCategoryRevenue(
    start: Date,
    end: Date,
    channel: RevenueChannel = 'ALL',
  ): Promise<CategoryRevenueResult> {
    const { revenueIncludesShipping } = await this.settings.get();
    const [onlineSales, onlineRefunds, posSales, posRefunds] =
      await this.loadSources<CategoryOnlineOrder, CategoryPosOrder>(
        start,
        end,
        channel,
        {
          onlineSale: CATEGORY_ONLINE_SALE_FIELDS,
          onlineRefund: CATEGORY_ONLINE_REFUND_FIELDS,
          posSale: CATEGORY_POS_SALE_FIELDS,
          posRefund: CATEGORY_POS_REFUND_FIELDS,
        },
      );

    const categoryNames = await this.loadProductCategories([
      ...[...onlineSales, ...onlineRefunds].flatMap((o) =>
        (o.items || [])
          .filter((it) => !it.categoryName)
          .map((it) => it.product),
      ),
      ...[...posSales, ...posRefunds].flatMap((o) => [
        ...(o.items || []).map((it) => it.product),
        ...(o.refundHistory || []).flatMap((r) =>
          (r.items || []).map((it) => it.product),
        ),
      ]),
    ]);

    return {
      includeShipping: revenueIncludesShipping,
      definition: CATEGORY_REVENUE_DEFINITION,
      limitations: CATEGORY_REVENUE_LIMITATIONS,
      rows: buildCategoryRevenue({
        start,
        end,
        onlineSales,
        onlineRefunds,
        posSales,
        posRefunds,
        categoryOf: (id) => categoryNames.get(id),
      }),
    };
  }

  /**
   * DI-02b: lợi nhuận gộp theo sản phẩm, cùng tập đơn với getDailyRows.
   * `currentCostOf` chỉ dùng để ước tính dòng thiếu giá vốn chụp (tách riêng fallbackCogs).
   */
  async getProductProfit(
    start: Date,
    end: Date,
    channel: RevenueChannel,
    currentCostOf: (productId: string) => number | undefined,
  ): Promise<{
    rows: ProductProfitRow[];
    definition: string;
    limitations: string[];
  }> {
    const [onlineSales, onlineRefunds, posSales, posRefunds] =
      await this.loadSources<ProfitOnlineOrder, ProfitPosOrder>(
        start,
        end,
        channel,
        {
          onlineSale: CATEGORY_ONLINE_SALE_FIELDS,
          onlineRefund: CATEGORY_ONLINE_REFUND_FIELDS,
          posSale: CATEGORY_POS_SALE_FIELDS,
          posRefund: CATEGORY_POS_REFUND_FIELDS,
        },
      );
    return {
      definition: PRODUCT_PROFIT_DEFINITION,
      limitations: PRODUCT_PROFIT_LIMITATIONS,
      rows: buildProductProfit({
        start,
        end,
        onlineSales,
        onlineRefunds,
        posSales,
        posRefunds,
        currentCostOf,
      }),
    };
  }

  /** productId → tên danh mục hiện tại (một truy vấn cho cả kỳ). */
  private async loadProductCategories(
    ids: unknown[],
  ): Promise<Map<string, string>> {
    const map = new Map<string, string>();
    const unique = [
      ...new Set(
        ids
          .filter((id) => id !== undefined && id !== null && id !== '')
          .map((id) => String(id)),
      ),
    ];
    if (!this.productModel || unique.length === 0) return map;
    const products = await this.productModel
      .find({ _id: { $in: unique } })
      .select('category')
      .populate('category', 'name')
      .lean<Array<{ _id: unknown; category?: { name?: string } | null }>>()
      .exec();
    for (const p of products) {
      const name = p.category?.name;
      if (name) map.set(String(p._id), name);
    }
    return map;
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
      missingCostLines: 0,
    };
    for (const r of rows) {
      for (const key of Object.keys(totals) as Array<keyof RevenueTotals>) {
        totals[key] += r[key] || 0;
      }
    }
    return totals;
  }
}
