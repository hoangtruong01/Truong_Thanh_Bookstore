import { Test } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { ReportsService } from './reports.service';
import { RevenueMetricsService } from './revenue/revenue-metrics.service';
import { OrdersService } from '../orders/orders.service';
import { ProductsService } from '../products/products.service';
import { InventoryService } from '../inventory/inventory.service';
import { CustomersService } from '../customers/customers.service';
import {
  CashEntry,
  CashEntryCategory as Category,
  CashEntryDirection as Direction,
  CashEntryStatus as Status,
} from '../finance/schemas/cash-entry.schema';

describe('DI-07 cashbook reconciliation', () => {
  let service: ReportsService;
  let entries: Partial<CashEntry>[];
  const find = jest.fn();
  const getDailyRows = jest.fn();
  const entry = (
    category: Category,
    direction: Direction,
    amount: number,
    overrides: Partial<CashEntry> = {},
  ): Partial<CashEntry> => ({
    category,
    direction,
    amount,
    status: Status.POSTED,
    isDeleted: false,
    postedAt: new Date('2026-12-10T10:00:00+07:00'),
    ...overrides,
  });

  beforeEach(async () => {
    entries = [];
    find.mockReset().mockImplementation(() => ({
      lean: () => ({ exec: async () => entries }),
    }));
    getDailyRows.mockReset().mockResolvedValue({
      includeShipping: true,
      rows: [
        {
          _id: '2026-12-10',
          count: 1,
          grossSales: 100000,
          shippingFee: 0,
          refund: 0,
        },
      ],
    });
    const module = await Test.createTestingModule({
      providers: [
        ReportsService,
        ...[
          OrdersService,
          ProductsService,
          InventoryService,
          CustomersService,
        ].map((provide) => ({ provide, useValue: {} })),
        { provide: RevenueMetricsService, useValue: { getDailyRows } },
        { provide: getModelToken(CashEntry.name), useValue: { find } },
      ],
    }).compile();
    service = module.get(ReportsService);
  });

  const run = () =>
    service.getFinancialReconciliation('2026-12-10', '2026-12-12');

  it('excludes salary, supplier, capital and draft/cancelled/deleted entries', async () => {
    entries = [
      entry(Category.POS_REVENUE, Direction.IN, 100000),
      entry(Category.SALARY_EXPENSE, Direction.OUT, 9000000),
      entry(Category.SUPPLIER_PAYMENT, Direction.OUT, 8000000),
      entry(Category.CAPITAL_INJECTION, Direction.IN, 7000000),
      entry(Category.PURCHASE_RETURN_REFUND, Direction.IN, 6000000),
      ...[Status.DRAFT, Status.CANCELLED].map((status) =>
        entry(Category.POS_REVENUE, Direction.IN, 500000, { status }),
      ),
      entry(Category.REFUND, Direction.OUT, 40000, { isDeleted: true }),
    ];
    const result = await run();
    expect(result.cumulativeSummary).toMatchObject({
      totalCashInflow: 100000,
      totalCashOutflow: 0,
      isBalanced: true,
    });
    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({
        status: { $in: [Status.POSTED, Status.REVERSED] },
        category: {
          $in: [
            Category.POS_REVENUE,
            Category.ONLINE_REVENUE,
            Category.WHOLESALE_COLLECTION,
            Category.REFUND,
          ],
        },
        postedAt: {
          $gte: new Date('2026-12-09T17:00:00Z'),
          $lte: new Date('2026-12-12T16:59:59.999Z'),
        },
      }),
    );
  });

  it('does not invent cash for unpaid credit sales or missing cashbook entries', async () => {
    const result = await run();
    expect(result.cumulativeSummary).toMatchObject({
      totalCashInflow: 0,
      cumulativeDifference: 100000,
      isBalanced: false,
    });
    expect(result.cashBasisSource).toBe('POSTED_CASH_ENTRIES');
    expect(result.limitations.length).toBeGreaterThan(0);
  });

  it('sums installment collections once on their posting dates', async () => {
    entries = [
      entry(Category.WHOLESALE_COLLECTION, Direction.IN, 30000),
      entry(Category.WHOLESALE_COLLECTION, Direction.IN, 70000, {
        postedAt: new Date('2026-12-12T00:00:00+07:00'),
      }),
    ];
    const result = await run();
    expect(result.cumulativeSummary.totalCashInflow).toBe(100000);
    expect(
      result.dailyBreakdown.map((d) => d.cashBasis.salesCashInflow),
    ).toEqual([30000, 70000]);
  });

  it('keeps original and reversal on separate days, including refund reversal', async () => {
    const later = new Date('2026-12-12T10:00:00+07:00');
    entries = [
      entry(Category.POS_REVENUE, Direction.IN, 100000, {
        status: Status.REVERSED,
      }),
      entry(Category.POS_REVENUE, Direction.OUT, 100000, {
        postedAt: later,
        referenceType: 'REVERSAL',
      }),
      entry(Category.REFUND, Direction.OUT, 20000, { status: Status.REVERSED }),
      entry(Category.REFUND, Direction.IN, 20000, {
        postedAt: later,
        referenceType: 'REVERSAL',
      }),
    ];
    const result = await run();
    expect(result.cumulativeSummary).toMatchObject({
      totalCashInflow: 0,
      totalCashOutflow: 0,
    });
    expect(result.dailyBreakdown[1].cashBasis).toEqual({
      salesCashInflow: -100000,
      refundCashOutflow: -20000,
      netCashFlow: -80000,
    });
  });

  it('ignores out-of-period postings even when their creation date is in period', async () => {
    entries = [
      entry(Category.ONLINE_REVENUE, Direction.IN, 100000, {
        postedAt: new Date('2026-12-13T00:00:00+07:00'),
      }),
    ];
    expect((await run()).cumulativeSummary.totalCashInflow).toBe(0);
  });

  it('uses DI-01 shipping configuration and discloses the cash basis difference', async () => {
    getDailyRows.mockResolvedValue({
      includeShipping: false,
      rows: [
        {
          _id: '2026-12-10',
          count: 1,
          grossSales: 100000,
          shippingFee: 20000,
          refund: 10000,
        },
      ],
    });
    entries = [entry(Category.ONLINE_REVENUE, Direction.IN, 120000)];
    const result = await run();
    expect(result.cumulativeSummary.totalNetRevenue).toBe(90000);
    expect(result.revenueIncludesShipping).toBe(false);
    expect(result.limitations.join(' ')).toContain('phí ship');
  });
});
