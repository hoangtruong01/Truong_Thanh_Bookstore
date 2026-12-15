import {
  buildDailyRevenueRows,
  BuildRevenueInput,
  OnlineOrderLike,
  PosOrderLike,
  RevenueDayRow,
  toVnDateKey,
} from './revenue-metrics';

// Mốc giờ VN: 2026-12-10 09:00 (+07) = 02:00Z
const at = (day: string, hourVn = 9) =>
  new Date(`${day}T${String(hourVn).padStart(2, '0')}:00:00+07:00`);

const range = {
  start: new Date('2026-12-01T00:00:00+07:00'),
  end: new Date('2026-12-31T23:59:59.999+07:00'),
};

function build(partial: Partial<BuildRevenueInput>): RevenueDayRow[] {
  return buildDailyRevenueRows({
    ...range,
    includeShipping: true,
    onlineSales: [],
    onlineRefunds: [],
    posSales: [],
    posRefunds: [],
    ...partial,
  });
}

const byDay = (rows: RevenueDayRow[]) =>
  Object.fromEntries(rows.map((r) => [r._id, r]));

// Đơn online: hàng 200.000 − giảm 20.000 + ship 30.000 = 210.000; giá vốn 2 × 60.000
const onlineOrder = (over: Partial<OnlineOrderLike> = {}): OnlineOrderLike => ({
  subtotal: 200_000,
  discount: 20_000,
  loyaltyDiscount: 0,
  shippingFee: 30_000,
  total: 210_000,
  orderStatus: 'DELIVERED',
  createdAt: at('2026-12-09'),
  revenueRecognizedAt: at('2026-12-10'),
  items: [{ costPrice: 60_000, quantity: 2, returnedQuantity: 0 }],
  refundHistory: [] as Array<{ amount: number; refundedAt: Date }>,
  ...over,
});

describe('DI-01 buildDailyRevenueRows', () => {
  it('buckets by Vietnam calendar day, not UTC', () => {
    expect(toVnDateKey(new Date('2026-12-14T18:30:00Z'))).toBe('2026-12-15');
  });

  describe('phí vận chuyển theo cấu hình admin', () => {
    it('includes shipping in revenue when revenueIncludesShipping = true (previous behaviour)', () => {
      const [row] = build({ onlineSales: [onlineOrder()] });
      expect(row).toMatchObject({
        _id: '2026-12-10',
        count: 1,
        grossSales: 180_000,
        shippingFee: 30_000,
        total: 210_000,
        cogs: 120_000,
        grossProfit: 90_000,
      });
    });

    it('excludes shipping from revenue and profit when revenueIncludesShipping = false', () => {
      const [row] = build({
        includeShipping: false,
        onlineSales: [onlineOrder()],
      });
      expect(row.total).toBe(180_000);
      expect(row.shippingFee).toBe(30_000); // vẫn báo riêng để tham khảo
      expect(row.grossProfit).toBe(60_000);
    });
  });

  describe('tiền hoàn trừ vào ngày hoàn', () => {
    it('keeps the sale day intact and subtracts a partial refund on the refund day', () => {
      const order = onlineOrder({
        orderStatus: 'RETURNED',
        items: [{ costPrice: 60_000, quantity: 2, returnedQuantity: 1 }],
        refundHistory: [{ amount: 105_000, refundedAt: at('2026-12-20') }],
      });
      const rows = byDay(
        build({ onlineSales: [order], onlineRefunds: [order] }),
      );

      expect(rows['2026-12-10'].total).toBe(210_000);
      expect(rows['2026-12-10'].refund).toBe(0);

      const refundDay = rows['2026-12-20'];
      expect(refundDay.count).toBe(0);
      expect(refundDay.refund).toBe(105_000);
      expect(refundDay.total).toBe(-105_000);
      // Giá vốn hàng trả (1 × 60.000) phân bổ theo tỷ lệ hoàn 105k/210k = 50%
      expect(refundDay.returnedCogs).toBe(30_000);
      expect(refundDay.cogs).toBe(-30_000);
    });

    it('a paid order cancelled later still counts on its recognition day; full refund and full COGS reversal land on the refund day', () => {
      const order = onlineOrder({
        orderStatus: 'CANCELLED',
        refundHistory: [{ amount: 210_000, refundedAt: at('2026-12-12') }],
      });
      const rows = byDay(
        build({ onlineSales: [order], onlineRefunds: [order] }),
      );
      expect(rows['2026-12-10'].total).toBe(210_000);
      expect(rows['2026-12-12'].total).toBe(-210_000);
      expect(rows['2026-12-12'].returnedCogs).toBe(120_000);

      const net = Object.values(rows).reduce((s, r) => s + r.total, 0);
      const profit = Object.values(rows).reduce((s, r) => s + r.grossProfit, 0);
      expect(net).toBe(0);
      expect(profit).toBe(0);
    });

    it('prorates the shipping part of a refund when shipping is excluded', () => {
      const order = onlineOrder({
        orderStatus: 'CANCELLED',
        refundHistory: [{ amount: 210_000, refundedAt: at('2026-12-12') }],
      });
      const rows = byDay(
        build({
          includeShipping: false,
          onlineSales: [order],
          onlineRefunds: [order],
        }),
      );
      expect(rows['2026-12-10'].total).toBe(180_000);
      expect(rows['2026-12-12'].refund).toBe(180_000);
      expect(rows['2026-12-12'].refundShipping).toBe(30_000);
      expect(rows['2026-12-12'].total).toBe(-180_000);
    });

    it('ignores refunds of orders that were never recognised as revenue (legacy, no revenueRecognizedAt)', () => {
      const legacy = onlineOrder({
        orderStatus: 'CANCELLED',
        revenueRecognizedAt: undefined,
        refundHistory: [{ amount: 210_000, refundedAt: at('2026-12-12') }],
      });
      expect(build({ onlineSales: [legacy], onlineRefunds: [legacy] })).toEqual(
        [],
      );
    });

    it('counts a refund made this month for a sale recognised last month only in this month', () => {
      const order = onlineOrder({
        orderStatus: 'RETURNED',
        revenueRecognizedAt: at('2026-11-28'),
        refundHistory: [{ amount: 50_000, refundedAt: at('2026-12-03') }],
      });
      const rows = build({ onlineSales: [order], onlineRefunds: [order] });
      expect(rows.map((r) => r._id)).toEqual(['2026-12-03']);
      expect(rows[0].total).toBe(-50_000);
    });

    it('legacy online orders without revenueRecognizedAt use createdAt while still valid', () => {
      const legacy = onlineOrder({
        revenueRecognizedAt: undefined,
        createdAt: at('2026-12-05'),
        orderStatus: 'COMPLETED',
      });
      expect(build({ onlineSales: [legacy] })[0]._id).toBe('2026-12-05');
    });
  });

  describe('POS / bán sỉ', () => {
    // 1 hộp (20 cây) + 5 cây; giá vốn 4.000đ/cây (đơn vị cơ bản)
    const posOrder = (over: Partial<PosOrderLike> = {}): PosOrderLike => ({
      subtotal: 185_000,
      totalDiscountAmount: 5_000,
      finalAmount: 180_000,
      totalRefundedAmount: 0,
      createdAt: at('2026-12-15'),
      items: [
        {
          product: 'p1',
          unit: 'hộp',
          quantity: 1,
          baseQuantity: 20,
          conversionRatio: 20,
          costPrice: 4_000,
        },
        {
          product: 'p1',
          unit: 'cây',
          quantity: 5,
          baseQuantity: 5,
          conversionRatio: 1,
          costPrice: 4_000,
        },
      ],
      refundHistory: [],
      ...over,
    });

    it('uses base-unit cost × base quantity for COGS', () => {
      const [row] = build({ posSales: [posOrder()] });
      expect(row).toMatchObject({
        total: 180_000,
        cogs: 100_000,
        grossProfit: 80_000,
        count: 1,
      });
    });

    it('subtracts each refund round on its own date; only GOOD returns reverse COGS', () => {
      const order = posOrder({
        totalRefundedAmount: 30_000,
        refundHistory: [
          {
            refundedAt: at('2026-12-16'),
            totalRefundAmount: 10_000,
            items: [
              {
                product: 'p1',
                unit: 'cây',
                baseQuantity: 2,
                condition: 'GOOD',
              },
            ],
          },
          {
            refundedAt: at('2026-12-18'),
            totalRefundAmount: 20_000,
            items: [
              {
                product: 'p1',
                unit: 'cây',
                baseQuantity: 3,
                condition: 'DAMAGED',
              },
            ],
          },
        ],
      });
      const rows = byDay(build({ posSales: [order], posRefunds: [order] }));
      expect(rows['2026-12-15'].total).toBe(180_000);
      expect(rows['2026-12-16']).toMatchObject({
        refund: 10_000,
        total: -10_000,
        returnedCogs: 8_000,
      });
      // Hàng hỏng không nhập lại kho → không giảm giá vốn (ghi nhận tổn thất)
      expect(rows['2026-12-18']).toMatchObject({
        refund: 20_000,
        returnedCogs: 0,
      });
    });

    it('legacy POS refunds without refund history stay on the sale date (no refund date known)', () => {
      const legacy = posOrder({
        totalRefundedAmount: 9_000,
        items: [
          {
            product: 'p1',
            unit: 'cây',
            quantity: 5,
            baseQuantity: 5,
            conversionRatio: 1,
            costPrice: 4_000,
            returnedQuantity: 2,
          },
        ],
      });
      const [row] = build({ posSales: [legacy] });
      expect(row).toMatchObject({
        refund: 9_000,
        total: 171_000,
        returnedCogs: 8_000,
      });
    });
  });

  it('combines online and POS on the same day and rounds money to whole đồng', () => {
    const rows = build({
      onlineSales: [
        onlineOrder({
          revenueRecognizedAt: at('2026-12-15'),
          total: 100_000.4,
          shippingFee: 0,
        }),
      ],
      posSales: [
        { finalAmount: 50_000.4, createdAt: at('2026-12-15'), items: [] },
      ],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].count).toBe(2);
    expect(Number.isInteger(rows[0].total)).toBe(true);
    expect(rows[0].total).toBe(150_001);
  });
});
