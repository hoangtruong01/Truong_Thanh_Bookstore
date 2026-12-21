import { buildProductProfit } from './product-profit';
import { buildDailyRevenueRows } from './revenue-metrics';
import { RevenueMetricsService } from './revenue-metrics.service';

const start = new Date('2026-11-01T00:00:00+07:00');
const end = new Date('2026-11-30T23:59:59.999+07:00');
const inK = (d: number) =>
  new Date(`2026-11-${String(d).padStart(2, '0')}T10:00:00+07:00`);

const A = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const B = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const C = 'cccccccccccccccccccccccc';

// Đơn online: 2×A@100k + 1×B@50k, giảm 10k, ship 30k → total 270k; trả 1 A, hoàn 90k ngày 20.
const onlineReturned = {
  total: 270000,
  subtotal: 250000,
  discount: 10000,
  shippingFee: 30000,
  orderStatus: 'DELIVERED',
  revenueRecognizedAt: inK(5),
  createdAt: inK(4),
  items: [
    {
      product: A,
      price: 100000,
      quantity: 2,
      returnedQuantity: 1,
      costPrice: 60000,
    },
    { product: B, price: 50000, quantity: 1, costPrice: 30000 },
  ],
  refundHistory: [{ amount: 90000, refundedAt: inK(20) }],
};
// Đơn online hủy sau thanh toán, hoàn toàn bộ trong kỳ.
const onlineCancelled = {
  total: 100000,
  subtotal: 100000,
  shippingFee: 0,
  orderStatus: 'CANCELLED',
  revenueRecognizedAt: inK(7),
  createdAt: inK(7),
  items: [{ product: A, price: 100000, quantity: 1, costPrice: 60000 }],
  refundHistory: [{ amount: 100000, refundedAt: inK(8) }],
};
// POS: 2 hộp C (×10) giá vốn 1000/cái; hoàn 1 hộp GOOD + 0 hỏng.
const posWithRefund = {
  finalAmount: 40000,
  subtotal: 40000,
  createdAt: inK(10),
  items: [
    {
      product: C,
      unit: 'hộp',
      quantity: 2,
      baseQuantity: 20,
      conversionRatio: 10,
      effectiveLineTotal: 40000,
      costPrice: 1000,
      returnedQuantity: 1,
    },
  ],
  refundHistory: [
    {
      refundedAt: inK(12),
      totalRefundAmount: 20000,
      items: [
        {
          product: C,
          unit: 'hộp',
          baseQuantity: 10,
          condition: 'GOOD',
          refundAmount: 20000,
        },
      ],
    },
  ],
};
// POS: hàng trả hỏng không giảm giá vốn.
const posDamaged = {
  finalAmount: 5000,
  createdAt: inK(11),
  items: [
    {
      product: B,
      quantity: 1,
      baseQuantity: 1,
      effectiveLineTotal: 5000,
      costPrice: 3000,
    },
  ],
  refundHistory: [
    {
      refundedAt: inK(11),
      totalRefundAmount: 5000,
      items: [
        {
          product: B,
          baseQuantity: 1,
          condition: 'DAMAGED',
          refundAmount: 5000,
        },
      ],
    },
  ],
};
// POS cũ: hoàn không có lịch sử, trừ vào ngày bán.
const posLegacy = {
  finalAmount: 30000,
  totalRefundedAmount: 10000,
  createdAt: inK(15),
  items: [
    {
      product: A,
      quantity: 3,
      effectiveLineTotal: 30000,
      netUnitPrice: 10000,
      costPrice: 6000,
      returnedQuantity: 1,
    },
  ],
};

const sources = {
  start,
  end,
  onlineSales: [onlineReturned, onlineCancelled],
  onlineRefunds: [onlineReturned, onlineCancelled],
  posSales: [posWithRefund, posDamaged, posLegacy],
  posRefunds: [posWithRefund, posDamaged],
};

describe('buildProductProfit (DI-02b)', () => {
  it('đối chiếu DI-01: Σ doanh thu = doanh thu thuần không ship; Σ actualCogs = cogs DI-01', () => {
    const rows = buildProductProfit({
      ...sources,
      currentCostOf: () => 999999,
    });
    const di01 = RevenueMetricsService.sumRows(
      buildDailyRevenueRows({ ...sources, includeShipping: false }),
    );
    const sumRev = rows.reduce((s, r) => s + r.revenue, 0);
    const sumActual = rows.reduce((s, r) => s + r.actualCogs, 0);
    expect(Math.abs(sumRev - di01.total)).toBeLessThanOrEqual(2);
    expect(Math.abs(sumActual - di01.cogs)).toBeLessThanOrEqual(2);
    expect(rows.every((r) => r.fallbackCogs === 0)).toBe(true);
    expect(rows.every((r) => r.costStatus === 'ACTUAL')).toBe(true);
  });

  it('giá vốn theo sản phẩm: POS quy đơn vị cơ bản, hàng GOOD giảm giá vốn, hàng hỏng không giảm', () => {
    const rows = buildProductProfit({ ...sources, currentCostOf: () => 0 });
    const c = rows.find((r) => r.productId === C)!;
    // bán 20 cái × 1000 − trả 10 cái GOOD × 1000
    expect(c.actualCogs).toBe(10000);
    expect(c.revenue).toBe(20000);
    const b = rows.find((r) => r.productId === B)!;
    // online 30000 + POS 3000 (hỏng không trừ)
    expect(b.actualCogs).toBe(33000);
  });

  it('hàng trả khác kỳ: hoàn trong kỳ của đơn bán kỳ trước trừ doanh thu và giá vốn kỳ này', () => {
    const rows = buildProductProfit({
      start: inK(16),
      end,
      onlineSales: [onlineReturned],
      onlineRefunds: [onlineReturned],
      posSales: [],
      posRefunds: [],
      currentCostOf: () => 0,
    });
    const a = rows.find((r) => r.productId === A)!;
    expect(a.sales).toBe(0);
    expect(a.refund).toBeGreaterThan(0);
    expect(a.revenue).toBeLessThan(0);
    // giá vốn hàng trả: 60000 × 1 × 90000/270000 = 20000
    expect(a.actualCogs).toBe(-20000);
    expect(a.costStatus).toBe('NO_SALES');
  });

  it('dòng thiếu giá vốn chụp: fallback theo giá vốn hiện tại tách riêng; thiếu cả hai → MISSING', () => {
    const rows = buildProductProfit({
      start,
      end,
      onlineSales: [],
      onlineRefunds: [],
      posSales: [
        {
          finalAmount: 20000,
          createdAt: inK(3),
          items: [
            {
              product: A,
              quantity: 2,
              baseQuantity: 2,
              effectiveLineTotal: 10000,
            },
            {
              product: B,
              quantity: 1,
              baseQuantity: 1,
              effectiveLineTotal: 10000,
            },
          ],
        },
      ],
      posRefunds: [],
      currentCostOf: (id) => (id === A ? 2500 : undefined),
    });
    const a = rows.find((r) => r.productId === A)!;
    expect(a.actualCogs).toBe(0);
    expect(a.fallbackCogs).toBe(5000);
    expect(a.costStatus).toBe('PARTIAL_FALLBACK');
    expect(a.reliable).toBe(false);
    const b = rows.find((r) => r.productId === B)!;
    expect(b.cogs).toBe(0);
    expect(b.costStatus).toBe('MISSING');
    expect(b.missingCostLines).toBe(1);
  });

  it('đơn ghi nhận ngoài kỳ bị bỏ qua', () => {
    const rows = buildProductProfit({
      start,
      end,
      onlineSales: [
        { ...onlineReturned, revenueRecognizedAt: new Date('2026-10-01') },
      ],
      onlineRefunds: [],
      posSales: [],
      posRefunds: [],
      currentCostOf: () => 0,
    });
    expect(rows).toHaveLength(0);
  });
});
