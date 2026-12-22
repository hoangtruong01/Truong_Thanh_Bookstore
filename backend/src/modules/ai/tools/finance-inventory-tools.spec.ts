import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { StaffPermission } from '../../../common/enums';
import {
  AgingReportItem,
  CustomerCreditService,
} from '../../finance/services/customer-credit.service';
import { ReportsService } from '../../reports/reports.service';
import { BusinessToolRegistry } from './business-tool.registry';
import {
  FinanceInventoryBusinessTools,
  aggregateDebtors,
} from './finance-inventory-tools';

const item = (
  customerId: string,
  remainingAmount: number,
  daysOverdue: number,
  bucket: AgingReportItem['bucket'],
): AgingReportItem => ({
  receivableId: `${customerId}-${remainingAmount}-${daysOverdue}`,
  invoiceCode: 'HD',
  customerId,
  customerName: `Khách ${customerId}`,
  customerPhone: '0900000000',
  totalAmount: remainingAmount,
  paidAmount: 0,
  remainingAmount,
  dueDate: new Date('2026-12-01T00:00:00Z'),
  daysOverdue,
  bucket,
});

const AGING = {
  items: [
    item('a', 1_000_000, 0, 'CURRENT'),
    item('a', 500_000, 45, 'OVERDUE_31_60'),
    item('b', 2_000_000, 5, 'OVERDUE_1_30'),
    item('c', 300_000, 0, 'CURRENT'),
  ],
  summary: {
    totalRemaining: 3_800_000,
    current: 1_300_000,
    overdue1to30: 2_000_000,
    overdue31to60: 500_000,
    overdue61to90: 0,
    overdueOver90: 0,
    totalOverdue: 2_500_000,
  },
};

const SLOW = {
  asOf: '2026-12-20T18:00:00.000Z',
  minDaysNoSale: 60,
  limit: 15,
  lookbackDays: 90,
  definitions: { slowMoving: 'x', sale: 'DI-05' },
  limitations: ['Tồn là tồn HIỆN TẠI'],
  total: 2,
  totalStockValue: 1_700_000,
  data: [
    {
      productId: 'p1',
      sku: 'C',
      name: 'Thước',
      currentStock: 200,
      costPrice: 8000,
      stockValue: 1_600_000,
      sales90d: 2,
      lastSaleAt: null,
      daysSinceLastSale: null,
    },
  ],
};

describe('aggregateDebtors', () => {
  it('gom theo khách, tách tiền quá hạn, sắp theo tiền quá hạn giảm dần', () => {
    const out = aggregateDebtors(AGING.items);
    expect(out.map((d) => d.customerName)).toEqual([
      'Khách b',
      'Khách a',
      'Khách c',
    ]);
    expect(out[1]).toEqual({
      customerName: 'Khách a',
      invoiceCount: 2,
      overdueInvoiceCount: 1,
      totalRemaining: 1_500_000,
      overdueAmount: 500_000,
      maxDaysOverdue: 45,
      worstBucket: 'OVERDUE_31_60',
    });
    expect(out[2]).toMatchObject({ overdueAmount: 0, worstBucket: 'CURRENT' });
  });

  it('cùng tiền quá hạn thì khách quá hạn lâu hơn đứng trước', () => {
    const out = aggregateDebtors([
      item('x', 100, 10, 'OVERDUE_1_30'),
      item('y', 100, 95, 'OVERDUE_OVER_90'),
    ]);
    expect(out.map((d) => d.customerName)).toEqual(['Khách y', 'Khách x']);
  });
});

describe('FinanceInventoryBusinessTools', () => {
  let registry: BusinessToolRegistry;
  let credit: { getAgingReport: jest.Mock };
  let reports: { getSlowMovingStock: jest.Mock };
  const admin = { id: 'a', role: 'ADMIN' };
  const superAdmin = { id: 's', role: 'SUPER_ADMIN' };
  const staff = (...permissions: string[]) => ({
    id: 'st',
    role: 'STAFF',
    permissions,
  });
  const customer = {
    id: 'c',
    role: 'CUSTOMER',
    permissions: [
      StaffPermission.MANAGE_FINANCE,
      StaffPermission.VIEW_REPORTS,
      StaffPermission.MANAGE_INVENTORY,
    ],
  };
  const names = (actor: object) =>
    registry.listFor(actor).map((t) => t.declaration.name);

  beforeEach(() => {
    credit = { getAgingReport: jest.fn().mockResolvedValue(AGING) };
    reports = { getSlowMovingStock: jest.fn().mockResolvedValue(SLOW) };
    registry = new BusinessToolRegistry();
    new FinanceInventoryBusinessTools(
      registry,
      credit as unknown as CustomerCreditService,
      reports as unknown as ReportsService,
    ).onModuleInit();
  });

  it('chỉ đăng ký 2 công cụ chỉ đọc, không có chỉ tiêu đối soát tài chính', () => {
    expect(names(admin)).toEqual([
      'get_overdue_receivables',
      'get_slow_moving_stock',
    ]);
    for (const t of registry.listFor(admin)) expect(t.readOnly).toBe(true);
    expect(names(admin).join(' ')).not.toMatch(/reconcil/);
  });

  describe('lọc quyền', () => {
    it('ADMIN và SUPER_ADMIN thấy cả hai', () => {
      expect(names(admin)).toHaveLength(2);
      expect(names(superAdmin)).toHaveLength(2);
    });

    it('STAFF có MANAGE_FINANCE chỉ thấy công nợ', () => {
      expect(names(staff(StaffPermission.MANAGE_FINANCE))).toEqual([
        'get_overdue_receivables',
      ]);
    });

    it('STAFF có MANAGE_INVENTORY chỉ thấy hàng chậm bán', () => {
      expect(names(staff(StaffPermission.MANAGE_INVENTORY))).toEqual([
        'get_slow_moving_stock',
      ]);
    });

    it('STAFF có VIEW_REPORTS thấy cả hai (cùng quyền endpoint báo cáo gốc)', () => {
      expect(names(staff(StaffPermission.VIEW_REPORTS))).toEqual([
        'get_overdue_receivables',
        'get_slow_moving_stock',
      ]);
    });

    it('STAFF không có quyền liên quan bị chặn cả khi gọi trực tiếp', async () => {
      const s = staff(StaffPermission.MANAGE_ORDERS);
      expect(names(s)).toEqual([]);
      await expect(
        registry.execute('get_overdue_receivables', {}, s),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        registry.execute('get_slow_moving_stock', {}, s),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(credit.getAgingReport).not.toHaveBeenCalled();
      expect(reports.getSlowMovingStock).not.toHaveBeenCalled();
    });

    it('CUSTOMER bị chặn dù payload có permissions', async () => {
      expect(names(customer)).toEqual([]);
      await expect(
        registry.execute('get_overdue_receivables', {}, customer),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        registry.execute('get_slow_moving_stock', {}, customer),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });
  });

  describe('get_overdue_receivables', () => {
    it('trả tổng theo tuổi nợ từ service, danh sách khách quá hạn, nguồn/định nghĩa/giới hạn', async () => {
      const res = await registry.execute(
        'get_overdue_receivables',
        {},
        staff(StaffPermission.MANAGE_FINANCE),
      );
      expect(credit.getAgingReport).toHaveBeenCalledWith({});
      expect(res.params).toEqual({ minDaysOverdue: 1, limit: 10 });
      expect(res.source).toMatch(/getAgingReport/);
      expect(res.period?.timezone).toBe('Asia/Ho_Chi_Minh');
      expect(res.definitions.daysOverdue).toBeDefined();
      expect(res.definitions.totalOverdue).toBeDefined();
      expect(res.limitations.join(' ')).toMatch(/DI-11-DATA/);
      expect(res.limitations.join(' ')).toMatch(/24 giờ/);
      const data = res.data as {
        summary: typeof AGING.summary;
        receivableCount: number;
        matchingCustomers: number;
        debtors: Array<Record<string, unknown>>;
      };
      expect(data.summary).toEqual(AGING.summary);
      expect(data.receivableCount).toBe(4);
      // Mặc định chỉ khách có hóa đơn quá hạn ≥ 1 ngày: c (chưa đến hạn) bị loại
      expect(data.debtors.map((d) => d.customerName)).toEqual([
        'Khách b',
        'Khách a',
      ]);
      expect(data.matchingCustomers).toBe(2);
    });

    it('không đưa số điện thoại/email khách cho AI', async () => {
      const res = await registry.execute('get_overdue_receivables', {}, admin);
      const json = JSON.stringify(res.data);
      expect(json).not.toContain('0900000000');
      expect(json).not.toMatch(/phone|email/i);
    });

    it('kẹp tham số và báo giới hạn khi cắt danh sách', async () => {
      const res = await registry.execute(
        'get_overdue_receivables',
        { minDaysOverdue: 30, limit: 999 },
        admin,
      );
      expect(res.params).toEqual({ minDaysOverdue: 30, limit: 30 });
      expect(
        (res.data as { debtors: Array<{ customerName: string }> }).debtors.map(
          (d) => d.customerName,
        ),
      ).toEqual(['Khách a']);

      const cut = await registry.execute(
        'get_overdue_receivables',
        { minDaysOverdue: 0, limit: 0 },
        admin,
      );
      expect(cut.params).toEqual({ minDaysOverdue: 0, limit: 1 });
      expect(cut.limitations.join(' ')).toMatch(/Chỉ liệt kê 1\/3 khách/);

      await expect(
        registry.execute(
          'get_overdue_receivables',
          { minDaysOverdue: 'abc' },
          admin,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);

      const odd = await registry.execute(
        'get_overdue_receivables',
        { minDaysOverdue: '400', limit: -5, customerId: 'x' },
        admin,
      );
      expect(odd.params).toEqual({ minDaysOverdue: 365, limit: 1 });
      // Trường lạ bị loại: không lọc theo khách
      expect(credit.getAgingReport).toHaveBeenLastCalledWith({});
    });
  });

  describe('get_slow_moving_stock', () => {
    it('chuyển tham số cho service, trả định nghĩa/giới hạn của báo cáo gốc', async () => {
      const res = await registry.execute(
        'get_slow_moving_stock',
        { minDaysNoSale: 45, limit: 50 },
        staff(StaffPermission.MANAGE_INVENTORY),
      );
      expect(reports.getSlowMovingStock).toHaveBeenCalledWith({
        minDaysNoSale: 45,
        limit: 30,
      });
      expect(res.params).toEqual({ minDaysNoSale: 60, limit: 15 });
      expect(res.source).toBe('ReportsService.getSlowMovingStock');
      expect(res.period).toEqual({
        start: '2026-12-21',
        end: '2026-12-21',
        timezone: 'Asia/Ho_Chi_Minh',
      });
      expect(res.definitions).toEqual(SLOW.definitions);
      expect(res.limitations).toContain('Tồn là tồn HIỆN TẠI');
      expect(res.limitations.join(' ')).toMatch(/Chỉ liệt kê 1\/2 sản phẩm/);
      expect(res.data).toEqual({
        totalMatching: 2,
        totalStockValue: 1_700_000,
        lookbackDays: 90,
        items: [
          {
            sku: 'C',
            name: 'Thước',
            category: undefined,
            unit: undefined,
            currentStock: 200,
            costPrice: 8000,
            stockValue: 1_600_000,
            sales90d: 2,
            daysSinceLastSale: null,
          },
        ],
      });
    });

    it('limit mặc định 15 khi thiếu', async () => {
      await registry.execute('get_slow_moving_stock', {}, admin);
      expect(reports.getSlowMovingStock).toHaveBeenCalledWith({
        minDaysNoSale: undefined,
        limit: 15,
      });
    });
  });
});
