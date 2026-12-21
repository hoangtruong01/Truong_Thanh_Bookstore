import { BadRequestException, Injectable, OnModuleInit } from '@nestjs/common';
import { StaffPermission } from '../../../common/enums';
import { ReportSettingsService } from '../../reports/report-settings.service';
import { ReportsService } from '../../reports/reports.service';
import {
  CATEGORY_REVENUE_DEFINITION,
  CATEGORY_REVENUE_LIMITATIONS,
} from '../../reports/revenue/category-revenue';
import { BusinessTool, BusinessToolResult } from './business-tool.interface';
import { BusinessToolRegistry } from './business-tool.registry';

const VN_TZ = 'Asia/Ho_Chi_Minh';
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_RANGE_DAYS = 366;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const CHANNELS = ['ALL', 'POS', 'WEB', 'MOBILE', 'WHOLESALE'];

/**
 * Định nghĩa doanh thu theo DI-01 (nguồn chung RevenueMetricsService, xem
 * backend/src/modules/reports/revenue/revenue-metrics.ts). Phí ship tùy cấu hình admin.
 */
function revenueDefinitions(includeShipping: boolean): Record<string, string> {
  return {
    total: includeShipping
      ? 'Doanh thu thuần = bán ra (sau giảm giá, điểm thưởng) + phí vận chuyển thu của khách − tiền hoàn trong kỳ. Admin đang cấu hình: CÓ tính phí ship.'
      : 'Doanh thu thuần = bán ra (sau giảm giá, điểm thưởng) − tiền hoàn trong kỳ, KHÔNG gồm phí vận chuyển. Admin đang cấu hình: KHÔNG tính phí ship.',
    recognition:
      'Online: ghi nhận vào ngày đơn được thanh toán hoặc giao/hoàn tất (revenueRecognizedAt; đơn cũ thiếu trường này dùng ngày tạo). POS/Sỉ: ngày lập hóa đơn. Giờ Việt Nam.',
    refund:
      'Tiền hoàn trừ vào NGÀY HOÀN (refundedAt), không sửa lại ngày bán. Gồm hoàn online và các lượt trả hàng POS/Sỉ.',
    shippingFee: 'Phí vận chuyển thu của khách trong các đơn được ghi nhận.',
    cogs: 'Giá vốn = giá vốn chụp lúc bán (costPrice) − giá vốn hàng trả về nhập lại kho. Hàng trả bị hỏng không giảm giá vốn.',
    grossProfit: 'Lợi nhuận gộp = total − cogs.',
    discount: 'Tổng giảm giá (online gồm giảm giá điểm thưởng).',
    count:
      'Số đơn được ghi nhận doanh thu trong kỳ (kể cả đơn sau đó bị hoàn).',
  };
}

const REVENUE_LIMITATIONS = [
  'Đơn online đã thanh toán rồi hủy nhưng CHƯA hoàn tiền vẫn được tính doanh thu cho đến khi hoàn tiền.',
  'Hoàn tiền POS cũ (trước khi có lịch sử hoàn) không rõ ngày hoàn nên vẫn trừ vào ngày bán.',
  'Đây là doanh thu quản trị nội bộ, chưa phải doanh thu kế toán/thuế.',
];

function todayVn(): string {
  return new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** Chuẩn hóa khoảng ngày YYYY-MM-DD theo giờ VN, mặc định 30 ngày gần nhất. */
export function resolveDateRange(
  startDate?: unknown,
  endDate?: unknown,
  defaultDays = 30,
): { start: string; end: string } {
  const end = typeof endDate === 'string' && endDate ? endDate : todayVn();
  const start =
    typeof startDate === 'string' && startDate
      ? startDate
      : new Date(Date.parse(`${end}T00:00:00Z`) - (defaultDays - 1) * DAY_MS)
          .toISOString()
          .slice(0, 10);

  for (const [label, value] of [
    ['startDate', start],
    ['endDate', end],
  ] as const) {
    if (!DATE_PATTERN.test(value) || Number.isNaN(Date.parse(value))) {
      throw new BadRequestException(`${label} phải có dạng YYYY-MM-DD`);
    }
  }
  const span = (Date.parse(end) - Date.parse(start)) / DAY_MS;
  if (span < 0) {
    throw new BadRequestException('startDate phải trước hoặc bằng endDate');
  }
  if (span + 1 > MAX_RANGE_DAYS) {
    throw new BadRequestException(
      `Khoảng thời gian tối đa ${MAX_RANGE_DAYS} ngày`,
    );
  }
  return { start, end };
}

function clamp(value: unknown, min: number, max: number, fallback: number) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(n)));
}

function percent(numerator: number, denominator: number): number | null {
  if (!denominator) return null;
  return Math.round((numerator / denominator) * 10000) / 100;
}

interface RevenueRow {
  _id: string;
  subtotal: number;
  discount: number;
  refund: number;
  shippingFee?: number;
  total: number;
  cogs: number;
  grossProfit: number;
  count: number;
  /** DI-02: dòng hàng thiếu giá vốn lúc bán (giá vốn đang tính = 0). */
  missingCostLines?: number;
}

const dateRangeProps = {
  startDate: {
    type: 'string' as const,
    description: 'Ngày bắt đầu YYYY-MM-DD theo giờ Việt Nam',
  },
  endDate: {
    type: 'string' as const,
    description: 'Ngày kết thúc YYYY-MM-DD theo giờ Việt Nam (gồm cả ngày này)',
  },
};

/**
 * Công cụ báo cáo chỉ đọc cho AI Business Copilot.
 * Tái sử dụng ReportsService (không tạo định nghĩa chỉ tiêu mới); mọi phép tính
 * tổng/tỷ lệ bổ sung đều làm ở backend, không để LLM tự tính.
 */
@Injectable()
export class ReportBusinessTools implements OnModuleInit {
  constructor(
    private readonly registry: BusinessToolRegistry,
    private readonly reportsService: ReportsService,
    private readonly reportSettings: ReportSettingsService,
  ) {}

  onModuleInit(): void {
    for (const tool of this.buildTools()) this.registry.register(tool);
  }

  buildTools(): BusinessTool[] {
    return [
      this.revenueSummaryTool(),
      this.categoryRevenueTool(),
      this.productProfitTool(),
      this.reorderSuggestionsTool(),
      this.lowStockTool(),
      this.orderStatusTool(),
    ];
  }

  private revenueSummaryTool(): BusinessTool {
    return {
      readOnly: true,
      requiredPermissions: [StaffPermission.VIEW_REPORTS],
      declaration: {
        name: 'get_revenue_summary',
        description:
          'Tổng doanh thu, giá vốn, lợi nhuận gộp, giảm giá, số đơn trong một khoảng ngày, kèm số liệu theo ngày. Dùng cho câu hỏi doanh thu/lợi nhuận hôm nay, tuần, tháng, hoặc so sánh hai kỳ (gọi hai lần với hai khoảng ngày).',
        parameters: {
          type: 'object',
          properties: {
            ...dateRangeProps,
            channel: {
              type: 'string',
              enum: CHANNELS,
              description:
                'Kênh bán: ALL (mặc định), POS, WEB, MOBILE, WHOLESALE',
            },
          },
        },
      },
      execute: async (args): Promise<BusinessToolResult> => {
        const { start, end } = resolveDateRange(args.startDate, args.endDate);
        const channel = (args.channel as string) || 'ALL';
        const [rows, settings] = await Promise.all([
          this.reportsService.getRevenue(start, end, channel) as Promise<
            RevenueRow[]
          >,
          this.reportSettings.get(),
        ]);
        const includeShipping = settings.revenueIncludesShipping;

        const totals = rows.reduce(
          (acc, r) => ({
            subtotal: acc.subtotal + (r.subtotal || 0),
            discount: acc.discount + (r.discount || 0),
            refund: acc.refund + (r.refund || 0),
            shippingFee: acc.shippingFee + (r.shippingFee || 0),
            total: acc.total + (r.total || 0),
            cogs: acc.cogs + (r.cogs || 0),
            grossProfit: acc.grossProfit + (r.grossProfit || 0),
            count: acc.count + (r.count || 0),
            missingCostLines: acc.missingCostLines + (r.missingCostLines || 0),
          }),
          {
            subtotal: 0,
            discount: 0,
            refund: 0,
            shippingFee: 0,
            total: 0,
            cogs: 0,
            grossProfit: 0,
            count: 0,
            missingCostLines: 0,
          },
        );
        const rounded = Object.fromEntries(
          Object.entries(totals).map(([k, v]) => [k, Math.round(v)]),
        );

        return {
          tool: 'get_revenue_summary',
          params: { startDate: start, endDate: end, channel },
          source:
            'ReportsService.getRevenue → RevenueMetricsService (GET /reports/revenue)',
          period: { start, end, timezone: VN_TZ },
          definitions: {
            ...revenueDefinitions(includeShipping),
            grossMarginPercent: 'grossProfit / total × 100, làm tròn 2 chữ số.',
            averageOrderValue: 'total / count, làm tròn đến đồng.',
          },
          limitations: [
            ...REVENUE_LIMITATIONS,
            ...(rows.length === 0
              ? ['Không có đơn nào được ghi nhận trong kỳ này.']
              : []),
            ...(totals.missingCostLines > 0
              ? [
                  `${totals.missingCostLines} dòng hàng trong kỳ không có giá vốn lúc bán (đang tính giá vốn = 0): giá vốn bị thiếu và lợi nhuận gộp, biên lãi gộp đang cao hơn thực tế.`,
                ]
              : []),
          ],
          data: {
            revenueIncludesShipping: includeShipping,
            totals: {
              ...rounded,
              grossMarginPercent: percent(totals.grossProfit, totals.total),
              averageOrderValue: totals.count
                ? Math.round(totals.total / totals.count)
                : null,
            },
            daysWithSales: rows.length,
            daily: rows.slice(-62).map((r) => ({
              date: r._id,
              total: Math.round(r.total || 0),
              refund: Math.round(r.refund || 0),
              cogs: Math.round(r.cogs || 0),
              grossProfit: Math.round(r.grossProfit || 0),
              count: r.count || 0,
            })),
          },
        };
      },
    };
  }

  private categoryRevenueTool(): BusinessTool {
    return {
      readOnly: true,
      requiredPermissions: [StaffPermission.VIEW_REPORTS],
      declaration: {
        name: 'get_category_revenue',
        description:
          'Cơ cấu doanh thu theo danh mục sản phẩm trong một khoảng ngày.',
        parameters: {
          type: 'object',
          properties: {
            ...dateRangeProps,
            channel: { type: 'string', enum: CHANNELS },
          },
        },
      },
      execute: async (args): Promise<BusinessToolResult> => {
        const { start, end } = resolveDateRange(args.startDate, args.endDate);
        const channel = (args.channel as string) || 'ALL';
        const rows = (await this.reportsService.getCategoryRevenue(
          start,
          end,
          channel,
        )) as unknown[];
        return {
          tool: 'get_category_revenue',
          params: { startDate: start, endDate: end, channel },
          source:
            'ReportsService.getCategoryRevenue (GET /reports/category-revenue)',
          period: { start, end, timezone: VN_TZ },
          definitions: {
            revenue: CATEGORY_REVENUE_DEFINITION,
            sales: 'Tiền hàng được ghi nhận trong kỳ (trước hoàn).',
            refund: 'Tiền hàng hoàn trong kỳ, trừ vào ngày hoàn.',
          },
          limitations: [...CATEGORY_REVENUE_LIMITATIONS],
          data: Array.isArray(rows) ? rows.slice(0, 50) : rows,
        };
      },
    };
  }

  private productProfitTool(): BusinessTool {
    return {
      readOnly: true,
      requiredPermissions: [StaffPermission.VIEW_REPORTS],
      declaration: {
        name: 'get_product_profitability',
        description:
          'Doanh thu, giá vốn, lợi nhuận gộp và biên lãi gộp theo từng sản phẩm trong kỳ, kèm nhập-xuất-tồn. Dùng cho câu hỏi sản phẩm bán lỗ, biên lợi nhuận tốt nhất, sản phẩm bán chạy trong kỳ.',
        parameters: {
          type: 'object',
          properties: {
            ...dateRangeProps,
            sortBy: {
              type: 'string',
              enum: ['revenue', 'grossProfit', 'grossMargin', 'lossFirst'],
              description:
                'revenue/grossProfit/grossMargin: giảm dần; lossFirst: lợi nhuận gộp tăng dần (lỗ nhiều nhất trước)',
            },
            limit: {
              type: 'integer',
              description: 'Số dòng trả về, tối đa 20',
            },
          },
        },
      },
      execute: async (args): Promise<BusinessToolResult> => {
        const { start, end } = resolveDateRange(args.startDate, args.endDate);
        const sortBy = (args.sortBy as string) || 'revenue';
        const limit = clamp(args.limit, 1, 20, 10);

        // Lấy toàn bộ dòng (service tự giới hạn 100/trang) để xếp hạng ở backend.
        const report = (await this.reportsService.getInventoryLedgerAndProfit({
          startDate: start,
          endDate: end,
          page: 1,
          limit: 100,
        })) as {
          data: Array<Record<string, number | string | boolean>>;
          total: number;
          summary: Record<string, number>;
          definition?: string;
          limitations?: string[];
        };

        const sold = (report.data || []).filter(
          (r) =>
            Number(r.revenue) !== 0 ||
            Number(r.cogs) !== 0 ||
            Number(r.sales) > 0,
        );
        const key = sortBy === 'lossFirst' ? 'grossProfit' : sortBy;
        const ranked = [...sold].sort((a, b) =>
          sortBy === 'lossFirst'
            ? Number(a[key]) - Number(b[key])
            : Number(b[key]) - Number(a[key]),
        );

        return {
          tool: 'get_product_profitability',
          params: { startDate: start, endDate: end, sortBy, limit },
          source:
            'ReportsService.getInventoryLedgerAndProfit (GET /reports/inventory-ledger-profit)',
          period: { start, end, timezone: VN_TZ },
          definitions: {
            revenue:
              'Doanh thu thuần tiền hàng theo DI-01 (Online + POS + Sỉ, không gồm phí ship): tiền thực thu phân bổ theo dòng, hoàn tiền trừ vào ngày hoàn.',
            cogs: 'actualCogs (giá vốn chụp lúc bán × SL cơ bản, trừ hàng trả nhập kho) + fallbackCogs (ƯỚC TÍNH theo giá vốn hiện tại cho dòng thiếu giá vốn chụp).',
            costStatus:
              'ACTUAL = mọi dòng có giá vốn chụp; PARTIAL_FALLBACK = có dòng ước tính theo giá vốn hiện tại; MISSING = có dòng giá vốn = 0.',
            grossProfit: 'revenue − cogs',
            grossMargin: 'grossProfit / revenue × 100 (%)',
          },
          limitations: [
            'Sản phẩm có costStatus khác ACTUAL chưa đủ căn cứ để kết luận lãi/lỗ hay dùng cho KPI/hoa hồng.',
            'Chỉ xếp hạng trong tối đa 100 sản phẩm đầu tiên của báo cáo.',
            ...((report as { limitations?: string[] }).limitations || []),
            ...(report.total > 100
              ? [
                  `Báo cáo có ${report.total} sản phẩm; kết quả xếp hạng chưa bao phủ toàn bộ.`,
                ]
              : []),
          ],
          data: {
            summary: report.summary,
            productsWithSales: sold.length,
            items: ranked.slice(0, limit).map((r) => ({
              sku: r.sku,
              name: r.name,
              category: r.category,
              revenue: Math.round(Number(r.revenue) || 0),
              cogs: Math.round(Number(r.cogs) || 0),
              grossProfit: Math.round(Number(r.grossProfit) || 0),
              grossMargin: r.grossMargin,
              costStatus: r.costStatus,
              exportQty: r.exportQty,
              closingStock: r.closingStock,
            })),
          },
        };
      },
    };
  }

  private reorderSuggestionsTool(): BusinessTool {
    return {
      readOnly: true,
      requiredPermissions: [
        StaffPermission.VIEW_REPORTS,
        StaffPermission.MANAGE_INVENTORY,
      ],
      declaration: {
        name: 'get_reorder_suggestions',
        description:
          'Danh sách sản phẩm cần nhập hàng, mức khẩn cấp, số ngày còn bán được, số lượng đề xuất (tính bằng công thức thống kê ở backend). Dùng cho câu hỏi cần nhập gì, sắp hết hàng gì, cần bao nhiêu tiền nhập hàng.',
        parameters: {
          type: 'object',
          properties: {
            onlyUrgent: {
              type: 'boolean',
              description:
                'Chỉ lấy sản phẩm CRITICAL/HIGH hoặc có đề xuất nhập',
            },
            limit: { type: 'integer', description: 'Tối đa 30' },
          },
        },
      },
      execute: async (args): Promise<BusinessToolResult> => {
        const limit = clamp(args.limit, 1, 30, 15);
        const onlyUrgent = args.onlyUrgent !== false;
        const result = (await this.reportsService.getReorderSuggestions({
          page: 1,
          limit,
          onlyLowStock: onlyUrgent,
        })) as {
          data: Array<Record<string, unknown>>;
          total: number;
        };
        const items = result.data || [];
        const estimatedCost = items.reduce(
          (sum, i) =>
            sum + (Number(i.suggestedQty) || 0) * (Number(i.costPrice) || 0),
          0,
        );
        return {
          tool: 'get_reorder_suggestions',
          params: { onlyUrgent, limit },
          source:
            'ReportsService.getReorderSuggestions (GET /reports/reorder-suggestions)',
          definitions: {
            suggestedQty:
              'max(0, targetStock − (tồn hiện tại + hàng đang về theo PO)), targetStock = minStock × 2.5',
            dailyRunRate:
              'Lượng bán ròng 30 ngày gần nhất / 30, theo đơn vị cơ bản. Gồm POS/Sỉ (theo ngày lập hóa đơn) và đơn Web/Mobile đã ghi nhận theo định nghĩa DI-01 (không hủy/hoàn; đã thanh toán hoặc đã giao; theo ngày ghi nhận). Hàng trả được trừ vào ngày bán gốc.',
            pendingPOQty:
              'Σ (số lượng đặt − đã nhận) theo đơn vị cơ bản của PO đã duyệt/đã gửi/nhận một phần',
            daysUntilStockout:
              'Tồn hiện tại / dailyRunRate (999 = chưa có bán)',
            estimatedCostOfShownItems:
              'Σ suggestedQty × giá nhập gần nhất (hoặc giá vốn) của các dòng đang hiển thị',
          },
          limitations: [
            'Đơn Web/Mobile chưa thanh toán và chưa giao (vd. COD đang giao) chưa được tính vào tốc độ bán.',
            'Đơn Sỉ lớn bất thường được cộng như bán lẻ, có thể làm tốc độ bán tăng đột biến.',
            'leadTimeDays đo từ PO ↔ phiếu nhập (trung vị tới nhận hoàn tất) khi NCC đủ mẫu; leadTimeSource = DEFAULT nghĩa là giả định mặc định, không phải số đo. Lead time chưa được dùng để tính suggestedQty.',
            'Chưa trừ hàng đang giữ cho đơn chưa xử lý và chưa tính mùa vụ.',
            `Chỉ hiển thị ${items.length}/${result.total} dòng; chi phí ước tính chỉ cho các dòng này.`,
          ],
          data: {
            totalMatching: result.total,
            estimatedCostOfShownItems: Math.round(estimatedCost),
            items: items.map((i) => ({
              sku: i.sku,
              name: i.name,
              urgency: i.urgency,
              currentStock: i.currentStock,
              pendingPOQty: i.pendingPOQty,
              dailyRunRate: i.dailyRunRate,
              daysUntilStockout: i.daysUntilStockout,
              suggestedQty: i.suggestedQty,
              costPrice: i.costPrice,
              supplierName: i.supplierName,
            })),
          },
        };
      },
    };
  }

  private lowStockTool(): BusinessTool {
    return {
      readOnly: true,
      requiredPermissions: [
        StaffPermission.VIEW_REPORTS,
        StaffPermission.MANAGE_INVENTORY,
      ],
      declaration: {
        name: 'get_low_stock_products',
        description:
          'Sản phẩm đang sắp hết hoặc đã hết hàng theo trạng thái tồn kho.',
        parameters: { type: 'object', properties: {} },
      },
      execute: async (): Promise<BusinessToolResult> => {
        const items =
          (await this.reportsService.getLowStockProducts()) as Array<{
            currentStock?: number;
            minStock?: number;
            status?: string;
            product?: { name?: string; sku?: string; unit?: string };
          }>;
        return {
          tool: 'get_low_stock_products',
          params: {},
          source:
            'ReportsService.getLowStockProducts (GET /reports/low-stock-products)',
          definitions: {
            status: 'LOW_STOCK hoặc OUT_OF_STOCK theo bản ghi Inventory',
          },
          limitations: [
            'Tồn lấy từ Inventory.currentStock (tổng), chưa tách theo kho.',
            ...(items.length > 50
              ? [`Chỉ hiển thị 50/${items.length} dòng.`]
              : []),
          ],
          data: {
            count: items.length,
            items: items.slice(0, 50).map((i) => ({
              sku: i.product?.sku,
              name: i.product?.name,
              unit: i.product?.unit,
              currentStock: i.currentStock,
              minStock: i.minStock,
              status: i.status,
            })),
          },
        };
      },
    };
  }

  private orderStatusTool(): BusinessTool {
    return {
      readOnly: true,
      requiredPermissions: [
        StaffPermission.VIEW_REPORTS,
        StaffPermission.MANAGE_ORDERS,
      ],
      declaration: {
        name: 'get_order_status_breakdown',
        description:
          'Phân bổ số lượng đơn online theo trạng thái (toàn thời gian). Dùng để biết đơn đang chờ xử lý, đang giao, bị hủy.',
        parameters: { type: 'object', properties: {} },
      },
      execute: async (): Promise<BusinessToolResult> => {
        const data = await this.reportsService.getOrderStatusStats();
        return {
          tool: 'get_order_status_breakdown',
          params: {},
          source:
            'ReportsService.getOrderStatusStats (GET /reports/order-status-stats)',
          definitions: { count: 'Số đơn online theo trạng thái hiện tại' },
          limitations: [
            'Chỉ gồm đơn online, không gồm POS.',
            'Không lọc theo thời gian (toàn bộ lịch sử).',
          ],
          data,
        };
      },
    };
  }
}
