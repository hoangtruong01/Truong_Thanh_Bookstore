import { Injectable, Optional } from '@nestjs/common';
import {
  assertValidDateOrder,
  parseVnDayEnd,
  parseVnDayStart,
} from '../../common/utils/date-range.util';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import * as ExcelJS from 'exceljs';
import { OrdersService } from '../orders/orders.service';
import { ProductsService } from '../products/products.service';
import { InventoryService } from '../inventory/inventory.service';
import { CustomersService } from '../customers/customers.service';
import {
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  InventoryTransactionType,
} from '../../common/enums';
import {
  addToSalesWindows,
  createSalesWindows,
  onlineLineNetQuantity,
  pendingPoBaseQuantity,
  posLineNetBaseQuantity,
} from './reorder-velocity';
import {
  SLOW_STOCK_DEFAULT_LIMIT,
  SLOW_STOCK_DEFAULT_MIN_DAYS,
  SLOW_STOCK_DEFINITIONS,
  SLOW_STOCK_LIMITATIONS,
  SLOW_STOCK_LOOKBACK_DAYS,
  SLOW_STOCK_MAX_LIMIT,
  SLOW_STOCK_MIN_DAYS_RANGE,
  clampInt,
  rankSlowMovingStock,
} from './slow-moving-stock';
import {
  DEMAND_FORECAST_DEFINITION,
  DEMAND_FORECAST_LIMITATIONS,
  addToDailySeries,
  forecastDemand,
  forecastParametersFromEnv,
} from './forecast/demand-forecast';
import {
  POSOrder,
  POSOrderDocument,
  POSOrderStatus,
} from '../pos/schemas/pos-order.schema';
import {
  Inventory,
  InventoryDocument,
  InventoryTransaction,
  InventoryTransactionDocument,
} from '../inventory/schemas/inventory.schema';
import { Product, ProductDocument } from '../products/schemas/product.schema';
import {
  PurchaseOrder,
  PurchaseOrderDocument,
  PurchaseOrderStatus,
} from '../purchasing/schemas/purchase-order.schema';
import {
  Supplier,
  SupplierDocument,
} from '../suppliers/schemas/supplier.schema';
import {
  InventoryLedgerQueryDto,
  ReorderSuggestionQueryDto,
} from './dto/inventory-ledger.dto';
import { Order, OrderDocument } from '../orders/schemas/order.schema';
import { escapeRegex } from '../../common/security/security.sanitizer';
import {
  CashEntry,
  CashEntryDocument,
  CashEntryCategory,
  CashEntryDirection,
  CashEntryStatus,
} from '../finance/schemas/cash-entry.schema';
import {
  RevenueChannel,
  RevenueMetricsService,
} from './revenue/revenue-metrics.service';
import { ReportSettingsService } from './report-settings.service';
import {
  GROWTH_DEFINITION,
  growthRate,
  growthStatus,
  growthWindows,
} from './revenue/revenue-growth';
import { CategoryRevenueRow } from './revenue/category-revenue';
import {
  leadTimeSettings,
  SupplierLeadTimeService,
} from './lead-time/supplier-lead-time.service';
import { SupplierLeadTimeStats } from './lead-time/supplier-lead-time';

interface LowStockReportItem {
  _id: { toString(): string } | string;
  currentStock: number;
  lastUpdated?: Date;
  product?: {
    _id: { toString(): string } | string;
    name: string;
    unit?: string;
  };
}

interface RecentOrderReportItem {
  _id: { toString(): string } | string;
  orderCode: string;
  orderStatus: OrderStatus;
  paymentMethod?: PaymentMethod;
  total: number;
  customerName?: string;
  createdAt: string | Date;
}

interface RecentCustomerReportItem {
  _id: { toString(): string } | string;
  fullName: string;
  email: string;
  createdAt: string | Date;
}

export interface DashboardNotificationItem {
  id: string;
  type: string;
  title: string;
  message: string;
  createdAt: string | Date;
  meta?: Record<string, unknown>;
}

// DI-04: dùng chung với InventoryService.reconcileStockWithLedger (giữ export cũ)
export { affectsTotalStock } from '../inventory/inventory-ledger.util';
import { affectsTotalStock } from '../inventory/inventory-ledger.util';

@Injectable()
export class ReportsService {
  constructor(
    private ordersService: OrdersService,
    private productsService: ProductsService,
    private inventoryService: InventoryService,
    private customersService: CustomersService,
    @Optional()
    @InjectModel(POSOrder.name)
    private posOrderModel?: Model<POSOrderDocument>,
    @Optional()
    @InjectModel(Order.name)
    private orderModel?: Model<OrderDocument>,
    @Optional()
    @InjectModel(Inventory.name)
    private inventoryDataModel?: Model<InventoryDocument>,
    @Optional()
    @InjectModel(InventoryTransaction.name)
    private transactionModel?: Model<InventoryTransactionDocument>,
    @Optional()
    @InjectModel(Product.name)
    private productModel?: Model<ProductDocument>,
    @Optional()
    @InjectModel(PurchaseOrder.name)
    private poModel?: Model<PurchaseOrderDocument>,
    @Optional()
    @InjectModel(Supplier.name)
    private supplierModel?: Model<SupplierDocument>,
    @Optional()
    @InjectModel(CashEntry.name)
    private entryModel?: Model<CashEntryDocument>,
    @Optional()
    private revenueMetricsService?: RevenueMetricsService,
    @Optional()
    private supplierLeadTimeService?: SupplierLeadTimeService,
  ) {}

  /**
   * DI-01: nguồn doanh thu duy nhất. Khi không được inject (unit test cũ khởi tạo
   * bằng tay), dựng từ chính các model hiện có — không bao giờ quay lại logic cũ.
   */
  private get revenueMetrics(): RevenueMetricsService {
    if (!this.revenueMetricsService) {
      this.revenueMetricsService = new RevenueMetricsService(
        new ReportSettingsService(),
        this.orderModel,
        this.posOrderModel,
        this.productModel,
      );
    }
    return this.revenueMetricsService;
  }

  async getDashboard() {
    const vnOffset = 7 * 60 * 60 * 1000;
    const now = new Date();
    const vnTime = new Date(now.getTime() + vnOffset);
    vnTime.setUTCHours(0, 0, 0, 0);
    const startOfTodayVN = new Date(vnTime.getTime() - vnOffset);

    // DI-01: doanh thu hôm nay (Online + POS) theo định nghĩa dùng chung:
    // hoàn tiền trừ vào ngày hoàn, phí ship theo cấu hình báo cáo.
    const [
      todayMetrics,
      totalOnlineOrders,
      totalProducts,
      lowStockCount,
      newCustomers,
      totalPOSOrders,
    ] = await Promise.all([
      this.revenueMetrics.getDailyRows(startOfTodayVN, now, 'ALL'),
      this.ordersService.count(),
      this.productsService.count(),
      this.inventoryService.getLowStockCount(),
      this.customersService.getNewCustomersCount(30),
      this.posOrderModel
        ? this.posOrderModel.countDocuments({
            status: { $ne: POSOrderStatus.CANCELLED },
          })
        : Promise.resolve(0),
    ]);

    const todayRevenue = RevenueMetricsService.sumRows(todayMetrics.rows).total;
    const totalOrders = totalOnlineOrders + totalPOSOrders;

    const recentOrders = await this.ordersService.getRecent(5);
    const bestSelling = await this.productsService.getBestSelling(5);

    return {
      stats: {
        todayRevenue,
        totalOrders,
        totalProducts,
        lowStockCount,
        newCustomers,
      },
      recentOrders,
      bestSellingProducts: bestSelling,
    };
  }

  /**
   * NEW-013 & NEW-015: Tổng hợp doanh thu đa kênh (WEB, MOBILE, POS, WHOLESALE),
   * kèm khấu trừ hoàn trả và tính toán COGS (Giá vốn) & Lợi nhuận gộp theo từng ngày.
   */
  async getRevenue(startDate?: string, endDate?: string, channel?: string) {
    const dayMs = 24 * 60 * 60 * 1000;
    const vnOffset = 7 * 60 * 60 * 1000;
    const today = new Date(Date.now() + vnOffset).toISOString().slice(0, 10);
    const start = startDate
      ? parseVnDayStart(startDate)
      : new Date(parseVnDayStart(today).getTime() - 30 * dayMs);
    const end = parseVnDayEnd(endDate || today);
    assertValidDateOrder(start, end);

    const allowed: RevenueChannel[] = [
      'ALL',
      'POS',
      'WEB',
      'MOBILE',
      'WHOLESALE',
    ];
    const normalizedChannel = allowed.includes(channel as RevenueChannel)
      ? (channel as RevenueChannel)
      : 'ALL';

    // DI-01: mỗi dòng giữ các trường cũ (_id, subtotal, discount, refund, total, cogs,
    // grossProfit, count) và bổ sung grossSales, shippingFee, refundShipping,
    // grossCogs, returnedCogs. Định nghĩa: revenue/revenue-metrics.ts.
    const { rows } = await this.revenueMetrics.getDailyRows(
      start,
      end,
      normalizedChannel,
    );
    return rows;
  }

  async getBestSellingProducts(limit = 10) {
    return this.productsService.getBestSelling(limit);
  }

  async getLowStockProducts() {
    return this.inventoryService.getLowStock();
  }

  async getNotifications() {
    const [lowStock, recentOrders, recentCustomers] = await Promise.all([
      this.inventoryService.getLowStock(),
      this.ordersService.getRecent(15),
      this.customersService.getRecent(10),
    ]);

    const notifications: DashboardNotificationItem[] = [];
    const now = Date.now();

    // Map low stock & out of stock products
    (lowStock as unknown as LowStockReportItem[]).forEach((item) => {
      if (item.product) {
        const isOutOfStock = item.currentStock <= 0;
        notifications.push({
          id: `stock-${item._id.toString()}`,
          type: isOutOfStock ? 'out_of_stock' : 'stock',
          title: isOutOfStock
            ? 'Hết sạch hàng trong kho'
            : 'Cảnh báo sắp hết hàng',
          message: isOutOfStock
            ? `Sản phẩm "${item.product.name}" đã hết hàng (Tồn kho: 0 ${item.product.unit || 'cái'}). Vui lòng nhập hàng bổ sung.`
            : `Sản phẩm "${item.product.name}" sắp hết hàng (chỉ còn ${item.currentStock} ${item.product.unit || 'cái'}).`,
          createdAt: item.lastUpdated || new Date(),
          meta: { productId: item.product._id },
        });
      }
    });

    // Map recent orders with smart alerts
    (recentOrders as unknown as RecentOrderReportItem[]).forEach((order) => {
      const isPending = order.orderStatus === OrderStatus.PENDING;
      const isHighValueCod =
        order.paymentMethod === PaymentMethod.COD &&
        order.total >= 1000000 &&
        isPending;
      const isDelayedPending =
        isPending &&
        now - new Date(order.createdAt).getTime() > 12 * 3600 * 1000;

      if (isHighValueCod) {
        notifications.push({
          id: `cod-high-${order._id.toString()}`,
          type: 'high_value_order',
          title: 'Đơn hàng COD giá trị cao',
          message: `Đơn hàng #${order.orderCode} (${order.total.toLocaleString('vi-VN')}đ) thanh toán COD cần nhân viên gọi điện xác nhận trước khi giao hàng.`,
          createdAt: order.createdAt,
          meta: { orderId: order._id, orderCode: order.orderCode },
        });
      } else if (isDelayedPending) {
        notifications.push({
          id: `delay-${order._id.toString()}`,
          type: 'pending_delay',
          title: 'Đơn hàng chờ xử lý quá lâu',
          message: `Đơn hàng #${order.orderCode} đã tạo hơn 12 giờ nhưng vẫn đang ở trạng thái chờ duyệt.`,
          createdAt: order.createdAt,
          meta: { orderId: order._id, orderCode: order.orderCode },
        });
      } else {
        notifications.push({
          id: `order-${order._id.toString()}`,
          type: 'order',
          title: 'Đơn hàng mới',
          message: `Đơn hàng #${order.orderCode} trị giá ${order.total.toLocaleString('vi-VN')}đ được tạo bởi ${order.customerName || 'Khách vãng lai'}.`,
          createdAt: order.createdAt,
          meta: { orderId: order._id, orderCode: order.orderCode },
        });
      }
    });

    // Map recent customers
    (recentCustomers as unknown as RecentCustomerReportItem[]).forEach(
      (customer) => {
        notifications.push({
          id: `customer-${customer._id.toString()}`,
          type: 'customer',
          title: 'Khách hàng mới đăng ký',
          message: `Thành viên mới ${customer.fullName} (${customer.email}) vừa tạo tài khoản mua sắm.`,
          createdAt: customer.createdAt,
          meta: { customerId: customer._id },
        });
      },
    );

    // Sort by date (newest first)
    notifications.sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );

    return notifications;
  }

  async getAdvancedDashboard() {
    const [
      statusDistribution,
      aov,
      voucherEffectiveness,
      customerGrowth,
      topProducts,
    ] = await Promise.all([
      this.ordersService.getStatusDistribution(),
      this.ordersService.getAov(),
      this.ordersService.getVoucherEffectiveness(),
      this.customersService.getCustomerGrowth(30),
      this.productsService.getBestSelling(10),
    ]);

    return {
      statusDistribution,
      aov,
      voucherEffectiveness,
      customerGrowth,
      topProducts,
    };
  }

  async getSummary(range: 'day' | 'week' | 'month' | 'year' = 'month') {
    const [dashboard, advanced, orderStatusStats, categoryRevenue, growth] =
      await Promise.all([
        this.getDashboard(),
        this.getAdvancedDashboard(),
        this.getOrderStatusStats(),
        this.getCategoryRevenue(),
        this.getGrowth(range),
      ]);

    const todayRev = dashboard.stats.todayRevenue || 0;
    const aov = advanced.aov || 0;
    const totalOrders = dashboard.stats.totalOrders || 0;

    return {
      kpis: {
        todayRevenue: todayRev,
        totalOrders: totalOrders,
        totalProducts: dashboard.stats.totalProducts,
        lowStockCount: dashboard.stats.lowStockCount,
        newCustomers: dashboard.stats.newCustomers,
        aov: aov,
        revenueGrowthRate: growth.revenueGrowthRate,
        ordersGrowthRate: growth.ordersGrowthRate,
        // DI-01b: null khi kỳ trước = 0 hoặc âm; lý do nằm ở *GrowthStatus
        revenueGrowthStatus: growth.revenueGrowthStatus,
        ordersGrowthStatus: growth.ordersGrowthStatus,
      },
      orderStatusStats,
      categoryRevenue,
      recentOrders: dashboard.recentOrders,
      topSellingProducts: dashboard.bestSellingProducts,
      statusDistribution: advanced.statusDistribution,
      customerGrowth: advanced.customerGrowth,
      growth,
    };
  }

  /**
   * DI-01b: tăng trưởng doanh thu / số đơn từ `RevenueMetricsService` (Online + POS + Sỉ),
   * so cùng kỳ theo giờ Việt Nam. Thay cho `OrdersService.getGrowthStats` (chỉ online).
   */
  async getGrowth(range: unknown = 'month', now: Date = new Date()) {
    const w = growthWindows(range, now);
    const [current, previous] = await Promise.all([
      this.revenueMetrics.getDailyRows(w.current.start, w.current.end, 'ALL'),
      this.revenueMetrics.getDailyRows(w.previous.start, w.previous.end, 'ALL'),
    ]);
    const cur = RevenueMetricsService.sumRows(current.rows);
    const prev = RevenueMetricsService.sumRows(previous.rows);
    return {
      range: w.range,
      current: {
        start: w.current.start,
        end: w.current.end,
        revenue: cur.total,
        orders: cur.count,
      },
      previous: {
        start: w.previous.start,
        end: w.previous.end,
        revenue: prev.total,
        orders: prev.count,
      },
      revenueGrowthRate: growthRate(cur.total, prev.total),
      revenueGrowthStatus: growthStatus(cur.total, prev.total),
      ordersGrowthRate: growthRate(cur.count, prev.count),
      ordersGrowthStatus: growthStatus(cur.count, prev.count),
      includeShipping: current.includeShipping,
      definition: GROWTH_DEFINITION,
    };
  }

  async getOrderStatusStats() {
    const distribution = await this.ordersService.getStatusDistribution();
    return distribution;
  }

  /**
   * DI-01b (thay NEW-016): doanh thu thuần tiền hàng theo danh mục, Online + POS + Sỉ,
   * cùng tập đơn, ngày ghi nhận và quy tắc hoàn tiền với DI-01. Cách phân bổ công bố
   * trong `revenue/category-revenue.ts` (CATEGORY_REVENUE_DEFINITION/LIMITATIONS).
   * Không truyền ngày = toàn bộ lịch sử đến hiện tại (giữ hành vi cũ của dashboard).
   */
  async getCategoryRevenue(
    startDate?: string,
    endDate?: string,
    channel?: string,
  ): Promise<CategoryRevenueRow[]> {
    const start = startDate ? parseVnDayStart(startDate) : undefined;
    const end = endDate ? parseVnDayEnd(endDate) : undefined;
    assertValidDateOrder(start, end);

    const validChannels: RevenueChannel[] = [
      'ALL',
      'POS',
      'WEB',
      'MOBILE',
      'WHOLESALE',
    ];
    const ch = validChannels.includes(channel as RevenueChannel)
      ? (channel as RevenueChannel)
      : 'ALL';

    const { rows } = await this.revenueMetrics.getCategoryRevenue(
      start ?? new Date(0),
      end ?? new Date(),
      ch,
    );
    return rows;
  }

  /**
   * ERP-05 / REP-02 & REP-04: Báo cáo Nhập Xuất Tồn và Lãi Gộp
   * - Tồn đầu kỳ
   * - Nhập trong kỳ
   * - Xuất trong kỳ
   * - Điều chỉnh trong kỳ
   * - Tồn cuối kỳ
   * - Giá vốn hàng xuất (COGS)
   * - Doanh thu thuần
   * - Lợi nhuận gộp & Biên lợi nhuận gộp (Gross Margin %)
   * - Đa chiều: SKU, Tên, Danh mục, Kênh, Thời gian
   */
  async getInventoryLedgerAndProfit(query: InventoryLedgerQueryDto) {
    const vnOffset = 7 * 60 * 60 * 1000;
    const now = new Date();

    let startDate: Date;
    let endDate: Date;

    if (query.startDate) {
      startDate = parseVnDayStart(query.startDate);
    } else {
      // Mặc định đầu tháng hiện tại
      const firstDay = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
      );
      startDate = new Date(firstDay.getTime() - vnOffset);
    }

    if (query.endDate) {
      endDate = parseVnDayEnd(query.endDate);
    } else {
      endDate = now;
    }
    assertValidDateOrder(startDate, endDate);

    if (
      !this.productModel ||
      !this.inventoryDataModel ||
      !this.transactionModel
    ) {
      return {
        data: [],
        total: 0,
        page: 1,
        limit: 20,
        totalPages: 0,
        summary: {
          totalOpeningStock: 0,
          totalImports: 0,
          totalExports: 0,
          totalAdjustments: 0,
          totalClosingStock: 0,
          totalRevenue: 0,
          totalCogs: 0,
          totalGrossProfit: 0,
          overallGrossMargin: 0,
        },
      };
    }

    // 1. Tìm sản phẩm thỏa mãn bộ lọc
    const productFilter: any = { isDeleted: false };
    if (query.productId && Types.ObjectId.isValid(query.productId)) {
      productFilter._id = new Types.ObjectId(query.productId);
    }
    if (query.categoryId && Types.ObjectId.isValid(query.categoryId)) {
      productFilter.category = new Types.ObjectId(query.categoryId);
    }
    if (query.search && query.search.trim()) {
      const regex = new RegExp(escapeRegex(query.search.trim()), 'i');
      productFilter.$or = [{ name: regex }, { sku: regex }];
    }

    const products = await this.productModel
      .find(productFilter)
      .populate('category', 'name')
      .lean()
      .exec();

    const productIds = products.map((p) => p._id);

    // 2. Lấy dữ liệu kho hiện tại
    const inventories = await this.inventoryDataModel
      .find({ product: { $in: productIds } })
      .lean()
      .exec();

    const invMap = new Map<string, any>();
    for (const inv of inventories) {
      invMap.set(inv.product.toString(), inv);
    }

    // 3. Lấy biến động kho trong kỳ & sau kỳ
    const [periodTx, afterPeriodTx] = await Promise.all([
      this.transactionModel
        .find({
          product: { $in: productIds },
          createdAt: { $gte: startDate, $lte: endDate },
        })
        .lean()
        .exec(),
      this.transactionModel
        .find({
          product: { $in: productIds },
          createdAt: { $gt: endDate },
        })
        .lean()
        .exec(),
    ]);

    const txInPeriodByProduct = new Map<
      string,
      {
        imports: number;
        exports: number;
        returns: number;
        damages: number;
        adjustments: number;
        netChange: number;
      }
    >();
    for (const tx of periodTx) {
      const pid = tx.product.toString();
      if (!txInPeriodByProduct.has(pid)) {
        txInPeriodByProduct.set(pid, {
          imports: 0,
          exports: 0,
          returns: 0,
          damages: 0,
          adjustments: 0,
          netChange: 0,
        });
      }
      const entry = txInPeriodByProduct.get(pid)!;
      if (affectsTotalStock(tx)) entry.netChange += tx.change || 0;
      if (tx.type === InventoryTransactionType.IMPORT) {
        entry.imports += tx.change || 0;
      } else if (tx.type === InventoryTransactionType.SALE) {
        entry.exports += Math.abs(tx.change || 0);
      } else if (tx.type === InventoryTransactionType.RETURN) {
        entry.returns += tx.change || 0;
      } else if (tx.type === InventoryTransactionType.DAMAGE) {
        entry.damages += Math.abs(tx.change || 0);
      } else if (tx.type === InventoryTransactionType.ADJUSTMENT) {
        entry.adjustments += tx.change || 0;
      }
    }

    const netChangeAfterByProduct = new Map<string, number>();
    for (const tx of afterPeriodTx) {
      if (!affectsTotalStock(tx)) continue;
      const pid = tx.product.toString();
      netChangeAfterByProduct.set(
        pid,
        (netChangeAfterByProduct.get(pid) || 0) + (tx.change || 0),
      );
    }

    // 4. DI-02b: doanh thu và giá vốn theo sản phẩm theo định nghĩa DI-01
    //    (giá vốn chụp lúc bán trên dòng đơn, không lấy từ phiếu xuất kho).
    const channel = (
      ['POS', 'WEB', 'MOBILE', 'WHOLESALE'].includes(String(query.channel))
        ? query.channel
        : 'ALL'
    ) as RevenueChannel;
    const profit = await this.revenueMetrics.getProductProfit(
      startDate,
      endDate,
      channel,
      (id) => invMap.get(id)?.costPrice,
    );
    const profitByProduct = new Map(profit.rows.map((r) => [r.productId, r]));

    // 5. Tính toán chi tiết từng dòng sản phẩm
    let totalOpeningStock = 0;
    let totalImports = 0;
    let totalExports = 0;
    let totalAdjustments = 0;
    let totalClosingStock = 0;
    let totalRevenue = 0;
    let totalCogs = 0;
    let totalActualCogs = 0;
    let totalFallbackCogs = 0;
    let totalGrossProfit = 0;
    let fallbackCostLines = 0;
    let missingCostLines = 0;
    let unreliableProducts = 0;

    const rows = products.map((prod) => {
      const pid = prod._id.toString();
      const inv = invMap.get(pid);
      const currentStock = inv?.currentStock ?? prod.stock ?? 0;
      const costPrice = inv?.costPrice ?? 0;

      const txPeriod = txInPeriodByProduct.get(pid) || {
        imports: 0,
        exports: 0,
        returns: 0,
        damages: 0,
        adjustments: 0,
        netChange: 0,
      };
      const netAfter = netChangeAfterByProduct.get(pid) || 0;

      // Tồn cuối = tồn hiện tại − biến động sau kỳ; tồn đầu = tồn cuối − biến động
      // trong kỳ (mọi loại phiếu làm đổi tồn tổng, gồm hàng trả và tồn đầu kỳ).
      const closingStock = currentStock - netAfter;
      const openingStock = closingStock - txPeriod.netChange;

      const p = profitByProduct.get(pid);
      const revenue = p?.revenue ?? 0;
      const cogs = p?.cogs ?? 0;
      const grossProfit = revenue - cogs;
      const grossMargin =
        revenue > 0 ? Math.round((grossProfit / revenue) * 10000) / 100 : 0;
      const costStatus = p?.costStatus ?? 'NO_SALES';

      totalOpeningStock += openingStock;
      totalImports += txPeriod.imports;
      totalExports += txPeriod.exports;
      totalAdjustments += txPeriod.adjustments;
      totalClosingStock += closingStock;
      totalRevenue += revenue;
      totalCogs += cogs;
      totalActualCogs += p?.actualCogs ?? 0;
      totalFallbackCogs += p?.fallbackCogs ?? 0;
      totalGrossProfit += grossProfit;
      fallbackCostLines += p?.fallbackCostLines ?? 0;
      missingCostLines += p?.missingCostLines ?? 0;
      if (p && !p.reliable && costStatus !== 'NO_SALES')
        unreliableProducts += 1;

      return {
        productId: pid,
        sku: prod.sku,
        name: prod.name,
        category: (prod.category as any)?.name || 'Văn Phòng Phẩm',
        unit: prod.unit || 'Cái',
        costPrice,
        openingStock,
        importQty: txPeriod.imports,
        exportQty: txPeriod.exports,
        returnQty: txPeriod.returns,
        damageQty: txPeriod.damages,
        adjustQty: txPeriod.adjustments,
        closingStock,
        revenue,
        sales: p?.sales ?? 0,
        refund: p?.refund ?? 0,
        cogs,
        actualCogs: p?.actualCogs ?? 0,
        fallbackCogs: p?.fallbackCogs ?? 0,
        grossProfit,
        grossMargin,
        costStatus,
        reliable: p ? p.reliable : true,
      };
    });

    const overallGrossMargin =
      totalRevenue > 0
        ? Math.round((totalGrossProfit / totalRevenue) * 10000) / 100
        : 0;

    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.max(1, Math.min(100, Number(query.limit) || 20));
    const skip = (page - 1) * limit;

    const paginatedRows = rows.slice(skip, skip + limit);

    return {
      data: paginatedRows,
      total: rows.length,
      page,
      limit,
      totalPages: Math.ceil(rows.length / limit),
      summary: {
        totalOpeningStock,
        totalImports,
        totalExports,
        totalAdjustments,
        totalClosingStock,
        totalRevenue,
        totalCogs,
        totalActualCogs,
        totalFallbackCogs,
        totalGrossProfit,
        overallGrossMargin,
        // DI-02/02b: mức độ tin cậy của giá vốn (đếm theo dòng hàng bán trong kỳ).
        fallbackCostLines,
        missingCostLines,
        unreliableProducts,
        /** @deprecated giữ tên cũ cho client cũ; nay đếm theo dòng hàng bán. */
        costFallbackTxCount: fallbackCostLines + missingCostLines,
        /** @deprecated giữ tên cũ cho client cũ; nay đếm theo dòng hàng bán. */
        missingCostTxCount: missingCostLines,
      },
      definition: profit.definition,
      limitations: [
        ...(fallbackCostLines > 0
          ? [
              `${fallbackCostLines} dòng hàng bán không có giá vốn chụp lúc bán; giá vốn các dòng này (${totalFallbackCogs.toLocaleString('vi-VN')} đ) là ƯỚC TÍNH theo giá vốn hiện tại.`,
            ]
          : []),
        ...(missingCostLines > 0
          ? [
              `${missingCostLines} dòng hàng bán không có cả giá vốn chụp lẫn giá vốn hiện tại; giá vốn tính bằng 0 nên lãi gộp bị thổi phồng.`,
            ]
          : []),
        ...profit.limitations,
        'Tồn đầu/cuối kỳ tính theo tồn tổng; phiếu chuyển kho (TRANSFER_IN/OUT) và hao hụt vận chuyển chỉ đổi tồn theo kho nên không làm đổi tồn tổng (DI-04).',
      ],
    };
  }

  /**
   * DOC-04: Xuất Excel Báo cáo Nhập Xuất Tồn và Lãi Gộp (ERP-05)
   */
  async exportInventoryLedgerProfitToExcel(
    query: InventoryLedgerQueryDto,
  ): Promise<Buffer> {
    const report = await this.getInventoryLedgerAndProfit({
      ...query,
      page: 1,
      limit: 10000,
    });

    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('NhapXuatTon_LaiGop');

    worksheet.columns = [
      { header: 'Mã SKU', key: 'sku', width: 15 },
      { header: 'Tên sản phẩm', key: 'name', width: 35 },
      { header: 'Danh mục', key: 'category', width: 22 },
      { header: 'Đơn vị', key: 'unit', width: 10 },
      { header: 'Giá vốn (VND)', key: 'costPrice', width: 16 },
      { header: 'Tồn đầu kỳ', key: 'openingStock', width: 14 },
      { header: 'Nhập trong kỳ', key: 'importQty', width: 14 },
      { header: 'Xuất trong kỳ', key: 'exportQty', width: 14 },
      { header: 'Điều chỉnh', key: 'adjustQty', width: 14 },
      { header: 'Tồn cuối kỳ', key: 'closingStock', width: 14 },
      { header: 'Doanh thu thuần', key: 'revenue', width: 18 },
      { header: 'Giá vốn xuất (COGS)', key: 'cogs', width: 18 },
      { header: 'Lãi gộp (VND)', key: 'grossProfit', width: 18 },
      { header: 'Biên lãi (%)', key: 'grossMargin', width: 14 },
    ];

    worksheet.getRow(1).font = { bold: true };

    for (const item of report.data) {
      worksheet.addRow({
        sku: item.sku,
        name: item.name,
        category: item.category,
        unit: item.unit,
        costPrice: item.costPrice,
        openingStock: item.openingStock,
        importQty: item.importQty,
        exportQty: item.exportQty,
        adjustQty: item.adjustQty,
        closingStock: item.closingStock,
        revenue: item.revenue,
        cogs: item.cogs,
        grossProfit: item.grossProfit,
        grossMargin: `${item.grossMargin}%`,
      });
    }

    // Dòng tổng cộng (Summary Row)
    const sumRow = worksheet.addRow({
      sku: 'TỔNG CỘNG',
      name: '',
      category: '',
      unit: '',
      costPrice: '',
      openingStock: report.summary.totalOpeningStock,
      importQty: report.summary.totalImports,
      exportQty: report.summary.totalExports,
      adjustQty: report.summary.totalAdjustments,
      closingStock: report.summary.totalClosingStock,
      revenue: report.summary.totalRevenue,
      cogs: report.summary.totalCogs,
      grossProfit: report.summary.totalGrossProfit,
      grossMargin: `${report.summary.overallGrossMargin}%`,
    });
    sumRow.font = { bold: true };

    return Buffer.from(await workbook.xlsx.writeBuffer());
  }

  /**
   * DI-05: lượng bán ròng 7/30/90 ngày (đơn vị cơ bản) từ POS + đơn online đã ghi
   * nhận doanh thu. Dùng chung cho đề xuất nhập (getReorderSuggestions) và hàng
   * chậm bán (getSlowMovingStock) để hai báo cáo cùng một định nghĩa "đã bán".
   */
  private async collectRecentSales(now: Date): Promise<{
    windows: ReturnType<typeof createSalesWindows>;
    dailySeries: Map<string, number[]>;
    lastSaleAt: Map<string, Date>;
  }> {
    const d7 = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const d30 = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const d90 = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
    const windows = createSalesWindows();
    const cutoffs = { d7, d30, d90 };
    const pidOf = (p: any): string => (p?._id ?? p)?.toString() ?? '';
    // AI-TOOL-02: lần bán ròng gần nhất trong 90 ngày (cho báo cáo hàng chậm bán)
    const lastSaleAt = new Map<string, Date>();
    const markSale = (pid: string, qty: number, at: Date) => {
      if (!pid || qty <= 0 || at.getTime() < d90.getTime()) return;
      const prev = lastSaleAt.get(pid);
      if (!prev || at.getTime() > prev.getTime()) lastSaleAt.set(pid, at);
    };
    // INV-FC-01: chuỗi bán theo ngày (90 ngày) cho dự báo tham khảo
    const dailySeries = new Map<string, number[]>();
    const addDaily = (pid: string, qty: number, at: Date) => {
      if (!pid) return;
      let series = dailySeries.get(pid);
      if (!series) {
        series = new Array<number>(90).fill(0);
        dailySeries.set(pid, series);
      }
      addToDailySeries(series, qty, at, now);
    };

    if (this.posOrderModel) {
      const recentOrders = await this.posOrderModel
        .find({
          status: { $ne: POSOrderStatus.CANCELLED },
          createdAt: { $gte: d90 },
        })
        .lean()
        .exec();

      for (const order of recentOrders) {
        const at = new Date(order.createdAt);
        for (const it of order.items || []) {
          addToSalesWindows(
            windows,
            pidOf(it.product),
            posLineNetBaseQuantity(it),
            at,
            cutoffs,
          );
          addDaily(pidOf(it.product), posLineNetBaseQuantity(it), at);
          markSale(pidOf(it.product), posLineNetBaseQuantity(it), at);
        }
      }
    }

    if (this.orderModel) {
      // Cùng điều kiện "đã ghi nhận" với DI-01: không hủy/hoàn, và đã thanh toán
      // hoặc đã giao. Ngày ghi nhận = revenueRecognizedAt, đơn cũ dùng createdAt.
      const onlineOrders = await this.orderModel
        .find({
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
                { revenueRecognizedAt: { $gte: d90 } },
                {
                  revenueRecognizedAt: { $exists: false },
                  createdAt: { $gte: d90 },
                },
              ],
            },
          ],
        })
        .select(
          'items.product items.quantity items.returnedQuantity revenueRecognizedAt createdAt',
        )
        .lean()
        .exec();

      for (const order of onlineOrders as any[]) {
        const at = new Date(order.revenueRecognizedAt || order.createdAt);
        for (const it of order.items || []) {
          addToSalesWindows(
            windows,
            pidOf(it.product),
            onlineLineNetQuantity(it),
            at,
            cutoffs,
          );
          addDaily(pidOf(it.product), onlineLineNetQuantity(it), at);
          markSale(pidOf(it.product), onlineLineNetQuantity(it), at);
        }
      }
    }
    return { windows, dailySeries, lastSaleAt };
  }

  /**
   * ERP-06 / REP-02: Đề xuất nhập hàng thông minh (Smart Reordering Suggestions)
   * - Tồn tối thiểu & tồn mục tiêu
   * - Tốc độ bán 7/30/90 ngày
   * - Lượng hàng đang đặt chờ nhận (Pending PO Qty)
   * - Thời gian giao hàng dự kiến nhà cung cấp
   * - Gợi ý số lượng nên nhập & mức độ khẩn cấp (CRITICAL, HIGH, MEDIUM, LOW)
   */
  async getReorderSuggestions(query: ReorderSuggestionQueryDto) {
    const forecastParams = forecastParametersFromEnv();
    const forecastPolicy = {
      applied: false as const,
      parameters: forecastParams,
      definition: DEMAND_FORECAST_DEFINITION,
      limitations: DEMAND_FORECAST_LIMITATIONS,
    };
    if (!this.productModel || !this.inventoryDataModel) {
      return {
        data: [],
        total: 0,
        page: 1,
        limit: 20,
        totalPages: 0,
        forecastPolicy,
      };
    }

    const now = new Date();

    const filter: any = { isDeleted: false };
    if (query.categoryId && Types.ObjectId.isValid(query.categoryId)) {
      filter.category = new Types.ObjectId(query.categoryId);
    }
    if (query.search && query.search.trim()) {
      const regex = new RegExp(escapeRegex(query.search.trim()), 'i');
      filter.$or = [{ name: regex }, { sku: regex }];
    }

    const products = await this.productModel
      .find(filter)
      .populate('category', 'name')
      .lean()
      .exec();

    const productIds = products.map((p) => p._id);

    // 1. Kho hiện tại
    const inventories = await this.inventoryDataModel
      .find({ product: { $in: productIds } })
      .lean()
      .exec();
    const invMap = new Map<string, any>();
    for (const inv of inventories) {
      invMap.set(inv.product.toString(), inv);
    }

    // 2. Lượng hàng đang đặt chờ giao từ PO (Pending PO Quantity)
    const pendingPOMap = new Map<string, number>();
    if (this.poModel) {
      const activePOs = await this.poModel
        .find({
          status: {
            $in: [
              PurchaseOrderStatus.APPROVED,
              PurchaseOrderStatus.SENT,
              PurchaseOrderStatus.PARTIALLY_RECEIVED,
            ],
          },
          isDeleted: false,
        })
        .lean()
        .exec();

      for (const po of activePOs) {
        for (const it of po.items || []) {
          const pid =
            (it.product as any)?._id?.toString() || it.product?.toString();
          if (pid) {
            // DI-06: receivedQuantity đã là đơn vị cơ bản.
            const remainingUnits = pendingPoBaseQuantity(it);
            pendingPOMap.set(
              pid,
              (pendingPOMap.get(pid) || 0) + remainingUnits,
            );
          }
        }
      }
    }

    // 3. Tốc độ bán (7/30/90 ngày) từ POS + đơn online đã ghi nhận doanh thu (DI-05).
    // Mọi số lượng quy về đơn vị cơ bản, cùng đơn vị với tồn kho.
    const { windows, dailySeries } = await this.collectRecentSales(now);
    const {
      sales7d: sales7dMap,
      sales30d: sales30dMap,
      sales90d: sales90dMap,
    } = windows;

    // 4. Nhà cung cấp đề xuất & lead time
    const supplierInfoMap = new Map<
      string,
      { id: string; name: string; lastPrice: number }
    >();
    // PROC-01: lead time đo từ PO ↔ phiếu nhập; NCC thiếu lịch sử dùng mặc định
    // (leadTimeSource = DEFAULT). Chỉ hiển thị, CHƯA dùng để tính suggestedQty.
    let leadTimeMap = new Map<string, SupplierLeadTimeStats>();
    if (this.supplierLeadTimeService) {
      leadTimeMap = await this.supplierLeadTimeService.getLeadTimeMap();
    }
    const defaultLeadTime = leadTimeSettings().defaultLeadTimeDays;
    if (this.supplierModel) {
      const suppliers = await this.supplierModel
        .find({ isDeleted: false })
        .lean()
        .exec();

      for (const sup of suppliers) {
        for (const history of sup.suppliedProducts || []) {
          const pid = history.product?.toString();
          if (pid && !supplierInfoMap.has(pid)) {
            supplierInfoMap.set(pid, {
              id: String(sup._id),
              name: sup.name,
              lastPrice: history.lastPurchasePrice || 0,
            });
          }
        }
      }
    }

    // 5. Tính toán đề xuất nhập
    const suggestions = products
      .map((prod) => {
        const pid = prod._id.toString();
        const inv = invMap.get(pid);
        const currentStock = inv?.currentStock ?? prod.stock ?? 0;
        const costPrice = inv?.costPrice ?? 0;

        const minStock = inv?.minStock || 10;
        const targetStock = Math.round(minStock * 2.5);

        const sales7d = sales7dMap.get(pid) || 0;
        const sales30d = sales30dMap.get(pid) || 0;
        const sales90d = sales90dMap.get(pid) || 0;

        const dailyRunRate = Math.round((sales30d / 30) * 100) / 100;
        const pendingPOQty = pendingPOMap.get(pid) || 0;

        // Công thức đề xuất: SuggestedQty = max(0, TargetStock - CurrentStock - PendingPOQty)
        const suggestedQty = Math.max(
          0,
          Math.ceil(targetStock - (currentStock + pendingPOQty)),
        );

        // Số ngày tồn kho còn lại: CurrentStock / DailyRunRate
        const daysUntilStockout =
          dailyRunRate > 0
            ? Math.round(currentStock / dailyRunRate)
            : currentStock === 0
              ? 0
              : 999;

        let urgency: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
        if (currentStock === 0 || daysUntilStockout <= 3) {
          urgency = 'CRITICAL';
        } else if (daysUntilStockout <= 7 || currentStock <= minStock) {
          urgency = 'HIGH';
        } else if (daysUntilStockout <= 14) {
          urgency = 'MEDIUM';
        } else {
          urgency = 'LOW';
        }

        const supInfo = supplierInfoMap.get(pid);
        const lt = supInfo ? leadTimeMap.get(supInfo.id) : undefined;
        const leadTimeDays = lt?.leadTimeDays ?? defaultLeadTime;
        const leadTimeP90Days = lt?.source === 'HISTORY' ? lt.p90Days : null;
        // INV-FC-01: chỉ tham khảo, KHÔNG thay suggestedQty (applied = false)
        const forecast = forecastDemand(
          {
            series: dailySeries.get(pid) ?? new Array<number>(90).fill(0),
            currentStock,
            pendingPoQty: pendingPOQty,
            leadTimeDays,
            leadTimeP90Days,
          },
          forecastParams,
        );

        return {
          productId: pid,
          sku: prod.sku,
          name: prod.name,
          category: (prod.category as any)?.name || 'Văn Phòng Phẩm',
          unit: prod.unit || 'Cái',
          currentStock,
          minStock,
          targetStock,
          sales7d,
          sales30d,
          sales90d,
          dailyRunRate,
          pendingPOQty,
          suggestedQty,
          daysUntilStockout,
          urgency,
          costPrice: supInfo?.lastPrice || costPrice,
          supplierName: supInfo?.name || 'Chưa gắn NCC',
          leadTimeDays,
          leadTimeSource: lt?.source ?? 'DEFAULT',
          leadTimeSamples: lt?.sampleCount ?? 0,
          leadTimeP90Days,
          supplierOnTimeRate: lt?.onTimeRate ?? null,
          forecast,
        };
      })
      .filter((item) => {
        if (query.onlyLowStock) {
          return (
            item.urgency === 'CRITICAL' ||
            item.urgency === 'HIGH' ||
            item.suggestedQty > 0
          );
        }
        return true;
      })
      .sort((a, b) => {
        const order = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
        return (
          order[a.urgency] - order[b.urgency] ||
          a.daysUntilStockout - b.daysUntilStockout
        );
      });

    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.max(1, Math.min(100, Number(query.limit) || 20));
    const skip = (page - 1) * limit;

    return {
      data: suggestions.slice(skip, skip + limit),
      total: suggestions.length,
      page,
      limit,
      totalPages: Math.ceil(suggestions.length / limit),
      forecastPolicy,
    };
  }

  /**
   * AI-TOOL-02: hàng còn tồn nhưng không có lượt bán ròng trong `minDaysNoSale`
   * ngày gần nhất. Dùng cùng định nghĩa "đã bán" với đề xuất nhập (DI-05).
   */
  async getSlowMovingStock(query: {
    minDaysNoSale?: unknown;
    limit?: unknown;
  }) {
    const minDaysNoSale = clampInt(
      query.minDaysNoSale,
      SLOW_STOCK_MIN_DAYS_RANGE.min,
      SLOW_STOCK_MIN_DAYS_RANGE.max,
      SLOW_STOCK_DEFAULT_MIN_DAYS,
    );
    const limit = clampInt(
      query.limit,
      1,
      SLOW_STOCK_MAX_LIMIT,
      SLOW_STOCK_DEFAULT_LIMIT,
    );
    const now = new Date();
    const meta = {
      asOf: now.toISOString(),
      minDaysNoSale,
      limit,
      lookbackDays: SLOW_STOCK_LOOKBACK_DAYS,
      definitions: SLOW_STOCK_DEFINITIONS,
      limitations: SLOW_STOCK_LIMITATIONS,
    };
    if (!this.productModel || !this.inventoryDataModel) {
      return { ...meta, data: [], total: 0, totalStockValue: 0 };
    }

    const products = await this.productModel
      .find({ isDeleted: false })
      .populate('category', 'name')
      .lean()
      .exec();
    const inventories = await this.inventoryDataModel
      .find({ product: { $in: products.map((p) => p._id) } })
      .lean()
      .exec();
    const invMap = new Map<
      string,
      { currentStock?: number; costPrice?: number }
    >();
    for (const inv of inventories) invMap.set(inv.product.toString(), inv);

    const { windows, lastSaleAt } = await this.collectRecentSales(now);

    const rows = rankSlowMovingStock(
      products.map((prod) => {
        const pid = prod._id.toString();
        const inv = invMap.get(pid);
        return {
          productId: pid,
          sku: prod.sku,
          name: prod.name,
          category: (prod.category as unknown as { name?: string } | null)
            ?.name,
          unit: prod.unit,
          currentStock: Number(inv?.currentStock ?? prod.stock ?? 0),
          costPrice: Number(inv?.costPrice ?? 0),
          sales90d: windows.sales90d.get(pid) || 0,
          lastSaleAt: lastSaleAt.get(pid),
        };
      }),
      minDaysNoSale,
      now,
    );

    return {
      ...meta,
      data: rows.slice(0, limit),
      total: rows.length,
      totalStockValue: rows.reduce((s, r) => s + r.stockValue, 0),
    };
  }

  /**
   * T08: Báo cáo đối soát tài chính giữa Doanh thu theo đơn (Accrual / Order basis)
   * và Dòng tiền thực tế theo ngày (Cash basis)
   *
   * Giải quyết yêu cầu đối soát chu kỳ:
   * Ví dụ fixture: Khách mua 100.000 đ ngày 10, hoàn tiền 20.000 đ ngày 12
   * - Ngày 10: Doanh thu ghi nhận = 100k, tiền ghi sổ thu bán hàng = +100k
   * - Ngày 12: Doanh thu mới = 0k, Giảm trừ hoàn tiền = -20k, Tiền thực chi hoàn = -20k
   * - Toàn kỳ: Doanh thu thuần 80k = Dòng tiền thực tế thuần 80k (Đối chiếu cân bằng 100%).
   */
  async getFinancialReconciliation(
    startDate?: string,
    endDate?: string,
  ): Promise<{
    fromDate: string;
    toDate: string;
    dailyBreakdown: Array<{
      date: string;
      orderBasis: {
        orderCount: number;
        grossRevenue: number;
        refundDeductions: number;
        netRevenue: number;
      };
      cashBasis: {
        salesCashInflow: number;
        refundCashOutflow: number;
        netCashFlow: number;
      };
      timingDifference: number;
      explanation: string;
    }>;
    cumulativeSummary: {
      totalGrossRevenue: number;
      totalRefundDeductions: number;
      totalNetRevenue: number;
      totalCashInflow: number;
      totalCashOutflow: number;
      totalNetCashFlow: number;
      cumulativeDifference: number;
      isBalanced: boolean;
    };
    reconciliationAuditNotes: string;
    cashBasisSource: 'POSTED_CASH_ENTRIES';
    revenueIncludesShipping: boolean;
    limitations: string[];
  }> {
    const vnOffset = 7 * 60 * 60 * 1000;
    const nowVN = new Date(Date.now() + vnOffset);
    const defaultEnd = nowVN.toISOString().slice(0, 10);
    const thirtyDaysAgo = new Date(
      Date.now() + vnOffset - 30 * 24 * 60 * 60 * 1000,
    );
    const defaultStart = thirtyDaysAgo.toISOString().slice(0, 10);

    const fromDate = startDate ?? defaultStart;
    const toDate = endDate ?? defaultEnd;

    const start = parseVnDayStart(fromDate);
    const end = parseVnDayEnd(toDate);
    assertValidDateOrder(start, end);

    // DI-07: use the same recognition/refund dates as DI-01.
    const revenue = await this.revenueMetrics.getDailyRows(start, end);
    const salesCategories = [
      CashEntryCategory.POS_REVENUE,
      CashEntryCategory.ONLINE_REVENUE,
      CashEntryCategory.WHOLESALE_COLLECTION,
    ];
    const cashEntries = this.entryModel
      ? await this.entryModel
          .find({
            isDeleted: false,
            // Preserve the original posting and its reversal on their own dates.
            status: { $in: [CashEntryStatus.POSTED, CashEntryStatus.REVERSED] },
            category: { $in: [...salesCategories, CashEntryCategory.REFUND] },
            postedAt: { $gte: start, $lte: end },
          })
          .lean()
          .exec()
      : [];

    const daysMap = new Map<
      string,
      {
        orderCount: number;
        grossRevenue: number;
        orderRefunds: number;
        salesCashInflow: number;
        refundCashOutflow: number;
      }
    >();

    const getOrInitDay = (d: string) => {
      let rec = daysMap.get(d);
      if (!rec) {
        rec = {
          orderCount: 0,
          grossRevenue: 0,
          orderRefunds: 0,
          salesCashInflow: 0,
          refundCashOutflow: 0,
        };
        daysMap.set(d, rec);
      }
      return rec;
    };

    for (const row of revenue.rows) {
      const day = getOrInitDay(row._id);
      day.orderCount = row.count;
      day.grossRevenue =
        row.grossSales + (revenue.includeShipping ? row.shippingFee : 0);
      day.orderRefunds = row.refund;
    }

    // Only posted cashbook entries evidence cash. Credit refunds may reduce debt.
    for (const entry of cashEntries) {
      const postedTime = new Date(entry.postedAt).getTime();
      if (
        entry.isDeleted ||
        ![CashEntryStatus.POSTED, CashEntryStatus.REVERSED].includes(
          entry.status,
        ) ||
        !Number.isFinite(postedTime) ||
        postedTime < start.getTime() ||
        postedTime > end.getTime()
      )
        continue;
      const isSale = salesCategories.includes(entry.category);
      const isRefund = entry.category === CashEntryCategory.REFUND;
      if (!isSale && !isRefund) continue;
      if (
        ![CashEntryDirection.IN, CashEntryDirection.OUT].includes(
          entry.direction,
        )
      )
        continue;
      const day = getOrInitDay(
        new Date(postedTime + vnOffset).toISOString().slice(0, 10),
      );
      const signedAmount =
        entry.direction === CashEntryDirection.IN
          ? entry.amount
          : -entry.amount;
      if (isSale) day.salesCashInflow += signedAmount;
      else day.refundCashOutflow -= signedAmount;
    }

    const sortedDates = Array.from(daysMap.keys()).sort();

    let totalGrossRevenue = 0;
    let totalRefundDeductions = 0;
    let totalNetRevenue = 0;
    let totalCashInflow = 0;
    let totalCashOutflow = 0;
    let totalNetCashFlow = 0;

    const dailyBreakdown = sortedDates.map((date) => {
      const r = daysMap.get(date)!;
      const netRevenue = r.grossRevenue - r.orderRefunds;
      const netCashFlow = r.salesCashInflow - r.refundCashOutflow;
      const timingDifference = netRevenue - netCashFlow;

      totalGrossRevenue += r.grossRevenue;
      totalRefundDeductions += r.orderRefunds;
      totalNetRevenue += netRevenue;
      totalCashInflow += r.salesCashInflow;
      totalCashOutflow += r.refundCashOutflow;
      totalNetCashFlow += netCashFlow;

      let explanation =
        'Khớp hoàn toàn giữa doanh thu theo đơn và dòng tiền trong ngày.';
      if (timingDifference > 0) {
        explanation = `Chênh lệch +${timingDifference.toLocaleString('vi-VN')} đ: Doanh thu theo đơn cao hơn tiền thực thu (do ghi nhận nợ hoặc chi hoàn tiền ở ngày khác).`;
      } else if (timingDifference < 0) {
        explanation = `Chênh lệch ${timingDifference.toLocaleString('vi-VN')} đ: Tiền thu trong ngày cao hơn doanh thu thuần hoặc đơn phát sinh hoàn tiền ở ngày sau.`;
      }

      return {
        date,
        orderBasis: {
          orderCount: r.orderCount,
          grossRevenue: r.grossRevenue,
          refundDeductions: r.orderRefunds,
          netRevenue,
        },
        cashBasis: {
          salesCashInflow: r.salesCashInflow,
          refundCashOutflow: r.refundCashOutflow,
          netCashFlow,
        },
        timingDifference,
        explanation,
      };
    });

    const cumulativeDifference = totalNetRevenue - totalNetCashFlow;
    const isBalanced = cumulativeDifference === 0;

    return {
      fromDate,
      toDate,
      dailyBreakdown,
      cumulativeSummary: {
        totalGrossRevenue,
        totalRefundDeductions,
        totalNetRevenue,
        totalCashInflow,
        totalCashOutflow,
        totalNetCashFlow,
        cumulativeDifference,
        isBalanced,
      },
      cashBasisSource: 'POSTED_CASH_ENTRIES',
      revenueIncludesShipping: revenue.includeShipping,
      limitations: [
        'Chỉ tính phiếu bán hàng, thu công nợ khách và hoàn tiền đã ghi sổ; không suy diễn dòng tiền từ giá trị đơn.',
        'Chứng từ thiếu hoặc sai phân loại không được tính; số dư bằng 0 không chứng minh dữ liệu đầy đủ.',
        'Phiếu gốc đã đảo và phiếu đảo tính theo ngày ghi sổ riêng; khoản đảo có thể làm dòng thu/chi âm.',
        ...(revenue.includeShipping
          ? []
          : [
              'Doanh thu không gồm phí ship nhưng dòng tiền ghi sổ gồm toàn bộ tiền đã thu/hoàn.',
            ]),
      ],
      reconciliationAuditNotes: isBalanced
        ? 'Tổng doanh thu thuần khớp dòng tiền bán hàng đã ghi sổ trong kỳ. Không xác nhận tính đầy đủ của chứng từ.'
        : `Chênh lệch đối chiếu kỳ: ${cumulativeDifference.toLocaleString('vi-VN')} đ (cần kiểm tra công nợ, thời điểm ghi sổ, phí ship và chứng từ còn thiếu).`,
    };
  }
}
