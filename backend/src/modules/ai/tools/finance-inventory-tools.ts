import { Injectable, OnModuleInit } from '@nestjs/common';
import { StaffPermission } from '../../../common/enums';
import {
  AgingReportItem,
  CustomerCreditService,
} from '../../finance/services/customer-credit.service';
import { ReportsService } from '../../reports/reports.service';
import { clampInt } from '../../reports/slow-moving-stock';
import { BusinessTool, BusinessToolResult } from './business-tool.interface';
import { BusinessToolRegistry } from './business-tool.registry';

const VN_TZ = 'Asia/Ho_Chi_Minh';
const BUCKET_ORDER: AgingReportItem['bucket'][] = [
  'CURRENT',
  'OVERDUE_1_30',
  'OVERDUE_31_60',
  'OVERDUE_61_90',
  'OVERDUE_OVER_90',
];

function todayVn(now = Date.now()): string {
  return new Date(now + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

interface DebtorRow {
  customerName: string;
  invoiceCount: number;
  overdueInvoiceCount: number;
  totalRemaining: number;
  overdueAmount: number;
  maxDaysOverdue: number;
  worstBucket: AgingReportItem['bucket'];
}

/**
 * Gom công nợ theo khách. Hàm thuần để kiểm thử; tiền giữ nguyên đơn vị đồng
 * (đã là số nguyên trên CustomerReceivable).
 */
export function aggregateDebtors(items: AgingReportItem[]): DebtorRow[] {
  const map = new Map<string, DebtorRow>();
  for (const it of items) {
    const key = it.customerId;
    let row = map.get(key);
    if (!row) {
      row = {
        customerName: it.customerName,
        invoiceCount: 0,
        overdueInvoiceCount: 0,
        totalRemaining: 0,
        overdueAmount: 0,
        maxDaysOverdue: 0,
        worstBucket: 'CURRENT',
      };
      map.set(key, row);
    }
    row.invoiceCount += 1;
    row.totalRemaining += it.remainingAmount;
    if (it.bucket !== 'CURRENT') {
      row.overdueInvoiceCount += 1;
      row.overdueAmount += it.remainingAmount;
    }
    row.maxDaysOverdue = Math.max(row.maxDaysOverdue, it.daysOverdue);
    if (
      BUCKET_ORDER.indexOf(it.bucket) > BUCKET_ORDER.indexOf(row.worstBucket)
    ) {
      row.worstBucket = it.bucket;
    }
  }
  return [...map.values()].sort(
    (a, b) =>
      b.overdueAmount - a.overdueAmount ||
      b.maxDaysOverdue - a.maxDaysOverdue ||
      b.totalRemaining - a.totalRemaining ||
      a.customerName.localeCompare(b.customerName),
  );
}

/**
 * AI-TOOL-02: công cụ chỉ đọc về công nợ phải thu quá hạn và hàng tồn chậm bán.
 * Số liệu do CustomerCreditService.getAgingReport và ReportsService.getSlowMovingStock
 * tính; tool chỉ gom/cắt ở backend. Không mở chỉ tiêu đối soát tài chính (DI-07).
 */
@Injectable()
export class FinanceInventoryBusinessTools implements OnModuleInit {
  constructor(
    private readonly registry: BusinessToolRegistry,
    private readonly customerCredit: CustomerCreditService,
    private readonly reportsService: ReportsService,
  ) {}

  onModuleInit(): void {
    for (const tool of this.buildTools()) this.registry.register(tool);
  }

  buildTools(): BusinessTool[] {
    return [this.overdueReceivablesTool(), this.slowMovingStockTool()];
  }

  private overdueReceivablesTool(): BusinessTool {
    return {
      readOnly: true,
      // Cùng quyền với GET /finance/reports/aging
      requiredPermissions: [
        StaffPermission.MANAGE_FINANCE,
        StaffPermission.VIEW_REPORTS,
      ],
      declaration: {
        name: 'get_overdue_receivables',
        description:
          'Công nợ phải thu của khách hàng (khách sỉ, công ty, trường học…): tổng còn nợ, phân theo tuổi nợ (chưa đến hạn, quá hạn 1–30, 31–60, 61–90, trên 90 ngày) và danh sách khách nợ quá hạn nhiều nhất. Dùng cho câu hỏi ai đang nợ, nợ quá hạn bao nhiêu, cần nhắc nợ ai.',
        parameters: {
          type: 'object',
          properties: {
            minDaysOverdue: {
              type: 'integer',
              description:
                'Chỉ liệt kê khách có hóa đơn quá hạn ít nhất số ngày này (0–365, mặc định 1). Không ảnh hưởng phần tổng theo tuổi nợ.',
            },
            limit: {
              type: 'integer',
              description:
                'Số khách tối đa trong danh sách (1–30, mặc định 10)',
            },
          },
        },
      },
      execute: async (args): Promise<BusinessToolResult> => {
        const minDaysOverdue = clampInt(args.minDaysOverdue, 0, 365, 1);
        const limit = clampInt(args.limit, 1, 30, 10);
        const report = await this.customerCredit.getAgingReport({});
        const items = report.items || [];
        const debtors = aggregateDebtors(items).filter(
          (d) => d.maxDaysOverdue >= minDaysOverdue,
        );
        const asOf = todayVn();
        return {
          tool: 'get_overdue_receivables',
          params: { minDaysOverdue, limit },
          source:
            'CustomerCreditService.getAgingReport (GET /finance/reports/aging)',
          period: { start: asOf, end: asOf, timezone: VN_TZ },
          definitions: {
            receivable:
              'Khoản phải thu của khách (CustomerReceivable) chưa xóa, chưa thanh toán đủ và còn nợ > 0. Phiếu đã hủy có số còn nợ = 0 nên không được tính.',
            daysOverdue:
              'Số ngày tròn (24 giờ) từ hạn thanh toán đến thời điểm chạy; 0 = chưa đến hạn.',
            buckets:
              'current: chưa đến hạn; overdue1to30 / 31to60 / 61to90 / Over90: tổng còn nợ theo số ngày quá hạn.',
            totalOverdue: 'Tổng còn nợ của các hóa đơn đã quá hạn (≥ 1 ngày).',
            debtors:
              'Gom theo khách: số hóa đơn còn nợ, số hóa đơn quá hạn, tổng còn nợ, tiền quá hạn, số ngày quá hạn lớn nhất. Sắp theo tiền quá hạn giảm dần, rồi số ngày quá hạn lớn nhất.',
            money: 'Đơn vị: đồng (VND).',
          },
          limitations: [
            'Số ngày quá hạn tính theo hiệu thời gian (24 giờ/ngày), không theo ngày lịch giờ Việt Nam; hóa đơn đến hạn trong ngày có thể lệch 1 ngày.',
            'Một số khoản phải thu bị đảo trước khi sửa lỗi DI-11 có thể còn sai cho tới khi đối soát dữ liệu DI-11-DATA xong.',
            'Không gồm số điện thoại hay email khách; muốn gửi nhắc nợ dùng chức năng Nhắc nợ ở trang Khách sỉ.',
            'Đây là số liệu quản trị nội bộ, không phải sổ công nợ kế toán; không phải đối soát tài chính.',
            ...(debtors.length > limit
              ? [`Chỉ liệt kê ${limit}/${debtors.length} khách.`]
              : []),
          ],
          data: {
            summary: report.summary,
            receivableCount: items.length,
            matchingCustomers: debtors.length,
            debtors: debtors.slice(0, limit),
          },
        };
      },
    };
  }

  private slowMovingStockTool(): BusinessTool {
    return {
      readOnly: true,
      requiredPermissions: [
        StaffPermission.VIEW_REPORTS,
        StaffPermission.MANAGE_INVENTORY,
      ],
      declaration: {
        name: 'get_slow_moving_stock',
        description:
          'Hàng còn tồn nhưng không bán được trong N ngày gần nhất (hàng chậm bán, tồn đọng), kèm giá trị tồn theo giá vốn. Dùng cho câu hỏi hàng nào tồn lâu, hàng nào đang chôn vốn, nên xả hàng gì.',
        parameters: {
          type: 'object',
          properties: {
            minDaysNoSale: {
              type: 'integer',
              description: 'Số ngày không có lượt bán (7–90, mặc định 60)',
            },
            limit: {
              type: 'integer',
              description: 'Số sản phẩm tối đa (1–30, mặc định 15)',
            },
          },
        },
      },
      execute: async (args): Promise<BusinessToolResult> => {
        const limit = clampInt(args.limit, 1, 30, 15);
        const result = await this.reportsService.getSlowMovingStock({
          minDaysNoSale: args.minDaysNoSale,
          limit,
        });
        const asOf = todayVn(Date.parse(result.asOf));
        return {
          tool: 'get_slow_moving_stock',
          params: { minDaysNoSale: result.minDaysNoSale, limit: result.limit },
          source: 'ReportsService.getSlowMovingStock',
          period: { start: asOf, end: asOf, timezone: VN_TZ },
          definitions: result.definitions,
          limitations: [
            ...result.limitations,
            ...(result.total > result.data.length
              ? [
                  `Chỉ liệt kê ${result.data.length}/${result.total} sản phẩm; totalStockValue tính trên toàn bộ ${result.total} sản phẩm.`,
                ]
              : []),
          ],
          data: {
            totalMatching: result.total,
            totalStockValue: result.totalStockValue,
            lookbackDays: result.lookbackDays,
            items: result.data.map((r) => ({
              sku: r.sku,
              name: r.name,
              category: r.category,
              unit: r.unit,
              currentStock: r.currentStock,
              costPrice: r.costPrice,
              stockValue: r.stockValue,
              sales90d: r.sales90d,
              daysSinceLastSale: r.daysSinceLastSale,
            })),
          },
        };
      },
    };
  }
}
