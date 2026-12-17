import {
  buildDailyRevenueRows,
  countMissingCostLines,
} from './revenue-metrics';
import { RevenueMetricsService } from './revenue-metrics.service';

const at = (day: string) => new Date(`${day}T09:00:00+07:00`);
const range = {
  start: new Date('2026-12-01T00:00:00+07:00'),
  end: new Date('2026-12-31T23:59:59.999+07:00'),
};

describe('DI-02: đánh dấu dòng hàng thiếu giá vốn', () => {
  it('countMissingCostLines: chỉ đếm dòng có số lượng > 0 mà giá vốn thiếu/≤ 0', () => {
    expect(
      countMissingCostLines([
        { costPrice: 50_000, quantity: 2 },
        { costPrice: 0, quantity: 1 },
        { quantity: 3 },
        { costPrice: -1, quantity: 1 },
        { costPrice: 0, quantity: 0 },
      ]),
    ).toBe(3);
    expect(countMissingCostLines(undefined)).toBe(0);
  });

  it('đếm cả online và POS theo ngày bán; không đổi doanh thu, giá vốn, lãi gộp', () => {
    const rows = buildDailyRevenueRows({
      ...range,
      includeShipping: false,
      onlineSales: [
        {
          total: 300_000,
          subtotal: 300_000,
          shippingFee: 0,
          orderStatus: 'DELIVERED',
          createdAt: at('2026-12-10'),
          revenueRecognizedAt: at('2026-12-10'),
          items: [
            { costPrice: 100_000, quantity: 1 },
            { costPrice: 0, quantity: 2 }, // thiếu giá vốn
          ],
        },
      ],
      onlineRefunds: [],
      posSales: [
        {
          subtotal: 200_000,
          totalDiscountAmount: 0,
          finalAmount: 200_000,
          createdAt: at('2026-12-11'),
          items: [
            { quantity: 1, baseQuantity: 1 }, // thiếu giá vốn
            { costPrice: 80_000, quantity: 1, baseQuantity: 1 },
          ],
        },
      ],
      posRefunds: [],
    });

    const d10 = rows.find((r) => r._id === '2026-12-10')!;
    const d11 = rows.find((r) => r._id === '2026-12-11')!;
    expect(d10.missingCostLines).toBe(1);
    expect(d10.total).toBe(300_000);
    expect(d10.cogs).toBe(100_000);
    expect(d10.grossProfit).toBe(200_000);
    expect(d11.missingCostLines).toBe(1);
    expect(d11.cogs).toBe(80_000);

    expect(RevenueMetricsService.sumRows(rows).missingCostLines).toBe(2);
  });

  it('đủ giá vốn → missingCostLines = 0', () => {
    const rows = buildDailyRevenueRows({
      ...range,
      includeShipping: true,
      onlineSales: [],
      onlineRefunds: [],
      posSales: [
        {
          finalAmount: 100_000,
          createdAt: at('2026-12-12'),
          items: [{ costPrice: 60_000, quantity: 1, baseQuantity: 1 }],
        },
      ],
      posRefunds: [],
    });
    expect(rows[0].missingCostLines).toBe(0);
  });
});
