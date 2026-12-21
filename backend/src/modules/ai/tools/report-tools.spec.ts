import { BadRequestException } from '@nestjs/common';
import { StaffPermission } from '../../../common/enums';
import { ReportSettingsService } from '../../reports/report-settings.service';
import { ReportsService } from '../../reports/reports.service';
import { BusinessToolRegistry } from './business-tool.registry';
import { ReportBusinessTools, resolveDateRange } from './report-tools';

describe('resolveDateRange', () => {
  it('accepts valid ranges and rejects bad input', () => {
    expect(resolveDateRange('2026-12-01', '2026-12-15')).toEqual({
      start: '2026-12-01',
      end: '2026-12-15',
    });
    expect(() => resolveDateRange('15/12/2026', '2026-12-15')).toThrow(
      BadRequestException,
    );
    expect(() => resolveDateRange('2026-12-15', '2026-12-01')).toThrow(/trước/);
    expect(() => resolveDateRange('2024-01-01', '2026-12-01')).toThrow(
      /tối đa/,
    );
  });

  it('defaults to the last 30 days ending on the given end date', () => {
    expect(resolveDateRange(undefined, '2026-12-30')).toEqual({
      start: '2026-12-01',
      end: '2026-12-30',
    });
  });
});

describe('ReportBusinessTools', () => {
  let reports: Record<string, jest.Mock>;
  let registry: BusinessToolRegistry;
  let settings: { get: jest.Mock };
  const admin = { id: 'a', role: 'ADMIN' };

  beforeEach(() => {
    reports = {
      getRevenue: jest.fn(),
      getCategoryRevenue: jest.fn().mockResolvedValue([]),
      getInventoryLedgerAndProfit: jest.fn(),
      getReorderSuggestions: jest.fn(),
      getLowStockProducts: jest.fn().mockResolvedValue([]),
      getOrderStatusStats: jest.fn().mockResolvedValue([]),
    };
    settings = {
      get: jest
        .fn()
        .mockResolvedValue({ revenueIncludesShipping: true, history: [] }),
    };
    registry = new BusinessToolRegistry();
    new ReportBusinessTools(
      registry,
      reports as unknown as ReportsService,
      settings as unknown as ReportSettingsService,
    ).onModuleInit();
  });

  it('registers only read-only tools, none exposing the known-broken financial reconciliation', () => {
    const names = registry.listFor(admin).map((t) => t.declaration.name);
    expect(names).toEqual([
      'get_revenue_summary',
      'get_category_revenue',
      'get_product_profitability',
      'get_reorder_suggestions',
      'get_low_stock_products',
      'get_order_status_breakdown',
    ]);
    expect(names).not.toContain('get_financial_reconciliation');
    for (const t of registry.listFor(admin)) {
      expect(t.readOnly).toBe(true);
      expect(t.requiredPermissions).toContain(StaffPermission.VIEW_REPORTS);
    }
  });

  it('get_revenue_summary totals rows in the backend and discloses metric definitions and limitations', async () => {
    reports.getRevenue.mockResolvedValue([
      {
        _id: '2026-12-01',
        subtotal: 110,
        discount: 10,
        refund: 0,
        total: 1000.4,
        cogs: 600,
        grossProfit: 400.4,
        count: 2,
      },
      {
        _id: '2026-12-02',
        subtotal: 50,
        discount: 0,
        refund: 5,
        total: 500.4,
        cogs: 200,
        grossProfit: 300.4,
        count: 1,
      },
    ]);

    const result = await registry.execute(
      'get_revenue_summary',
      { startDate: '2026-12-01', endDate: '2026-12-02', channel: 'POS' },
      admin,
    );

    expect(reports.getRevenue).toHaveBeenCalledWith(
      '2026-12-01',
      '2026-12-02',
      'POS',
    );
    const data = result.data as { totals: Record<string, number | null> };
    expect(data.totals.total).toBe(1501);
    expect(data.totals.cogs).toBe(800);
    expect(data.totals.grossProfit).toBe(701);
    expect(data.totals.count).toBe(3);
    expect(data.totals.averageOrderValue).toBe(500);
    expect(data.totals.grossMarginPercent).toBe(46.7); // 700.8 / 1500.8
    expect(result.period).toEqual({
      start: '2026-12-01',
      end: '2026-12-02',
      timezone: 'Asia/Ho_Chi_Minh',
    });
    // DI-01: định nghĩa phản ánh cấu hình admin và quy tắc hoàn tiền theo ngày hoàn
    expect(result.definitions.total).toMatch(/CÓ tính phí ship/);
    expect(result.definitions.refund).toMatch(/NGÀY HOÀN/);
    expect(result.definitions.cogs).toMatch(/nhập lại kho/);
    expect(
      (result.data as { revenueIncludesShipping: boolean })
        .revenueIncludesShipping,
    ).toBe(true);
    expect(result.limitations.join(' ')).not.toMatch(/refund online luôn = 0/);
    expect(result.limitations.join(' ')).toMatch(/CHƯA hoàn tiền/);
  });

  it('get_revenue_summary tells the model when the admin excludes shipping from revenue', async () => {
    settings.get.mockResolvedValue({
      revenueIncludesShipping: false,
      history: [],
    });
    reports.getRevenue.mockResolvedValue([
      {
        _id: '2026-12-01',
        subtotal: 200,
        discount: 0,
        refund: 0,
        shippingFee: 30,
        total: 200,
        cogs: 100,
        grossProfit: 100,
        count: 1,
      },
    ]);
    const result = await registry.execute('get_revenue_summary', {}, admin);
    const data = result.data as {
      revenueIncludesShipping: boolean;
      totals: Record<string, number | null>;
    };
    expect(data.revenueIncludesShipping).toBe(false);
    expect(data.totals.shippingFee).toBe(30);
    expect(data.totals.total).toBe(200);
    expect(result.definitions.total).toMatch(/KHÔNG gồm phí vận chuyển/);
  });

  it('get_revenue_summary says explicitly when there is no data instead of inventing figures', async () => {
    reports.getRevenue.mockResolvedValue([]);
    const result = await registry.execute('get_revenue_summary', {}, admin);
    const data = result.data as { totals: Record<string, number | null> };
    expect(data.totals.total).toBe(0);
    expect(data.totals.averageOrderValue).toBeNull();
    expect(result.limitations).toContain(
      'Không có đơn nào được ghi nhận trong kỳ này.',
    );
  });

  it('get_product_profitability ranks loss-makers first in the backend', async () => {
    reports.getInventoryLedgerAndProfit.mockResolvedValue({
      total: 3,
      summary: {},
      data: [
        { sku: 'A', name: 'A', revenue: 100, cogs: 50, grossProfit: 50 },
        { sku: 'B', name: 'B', revenue: 100, cogs: 150, grossProfit: -50 },
        { sku: 'C', name: 'C', revenue: 0, cogs: 0, grossProfit: 0 },
      ],
    });
    const result = await registry.execute(
      'get_product_profitability',
      { sortBy: 'lossFirst', startDate: '2026-12-01', endDate: '2026-12-15' },
      admin,
    );
    const data = result.data as {
      items: Array<{ sku: string }>;
      productsWithSales: number;
    };
    expect(data.items.map((i) => i.sku)).toEqual(['B', 'A']);
    expect(data.productsWithSales).toBe(2);
  });

  it('get_reorder_suggestions estimates cost in the backend and discloses the lead-time source and remaining limits', async () => {
    reports.getReorderSuggestions.mockResolvedValue({
      total: 1,
      data: [
        { sku: 'X', suggestedQty: 10, costPrice: 12_000, urgency: 'HIGH' },
      ],
    });
    const result = await registry.execute('get_reorder_suggestions', {}, admin);
    const data = result.data as { estimatedCostOfShownItems: number };
    expect(data.estimatedCostOfShownItems).toBe(120_000);
    expect(result.limitations.join(' ')).toMatch(/DEFAULT.*giả định/);
  });
});
