import {
  allocateInteger,
  buildCategoryRevenue,
  CategoryOnlineOrder,
  CategoryPosOrder,
  UNCATEGORIZED,
} from './category-revenue';
import {
  buildDailyRevenueRows,
  OnlineOrderLike,
  PosOrderLike,
} from './revenue-metrics';

/**
 * DI-01b: doanh thu theo danh mục dùng cùng định nghĩa DI-01 và tổng các danh mục
 * khớp doanh thu thuần tiền hàng của DI-01.
 */
const start = new Date('2026-12-01T00:00:00+07:00');
const end = new Date('2026-12-31T23:59:59.999+07:00');
const at = (d: string) => new Date(`${d}T10:00:00+07:00`);

const categories: Record<string, string> = {
  p1: 'Sách',
  p2: 'Văn phòng phẩm',
  p3: 'Đồ chơi',
};
const categoryOf = (id: string) => categories[id];

const sum = (rows: { revenue: number }[]) =>
  rows.reduce((s, r) => s + r.revenue, 0);
const byCat = (rows: { category: string; revenue: number }[]) =>
  Object.fromEntries(rows.map((r) => [r.category, r.revenue]));

describe('allocateInteger', () => {
  it('chia theo trọng số, tổng bằng đúng số tiền đã làm tròn', () => {
    expect(allocateInteger(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(allocateInteger(1000, [300, 700])).toEqual([300, 700]);
    const parts = allocateInteger(99_999.6, [3, 7, 11]);
    expect(parts.reduce((s, x) => s + x, 0)).toBe(100_000);
  });

  it('trọng số đều 0 hoặc âm thì chia đều; danh sách rỗng trả rỗng', () => {
    expect(allocateInteger(10, [0, 0])).toEqual([5, 5]);
    expect(allocateInteger(10, [-5, 0])).toEqual([5, 5]);
    expect(allocateInteger(10, [])).toEqual([]);
  });
});

describe('buildCategoryRevenue (DI-01b)', () => {
  it('online: phân bổ (tổng − phí ship) theo đơn giá × SL, không đưa phí ship vào danh mục', () => {
    // subtotal 300k, giảm 30k, ship 20k → total 290k; tiền hàng 270k
    const order: CategoryOnlineOrder = {
      total: 290_000,
      shippingFee: 20_000,
      orderStatus: 'DELIVERED',
      revenueRecognizedAt: at('2026-12-05'),
      items: [
        { product: 'p1', price: 100_000, quantity: 2, categoryName: 'Sách' },
        { product: 'p2', price: 100_000, quantity: 1 },
      ],
    };
    const rows = buildCategoryRevenue({
      start,
      end,
      onlineSales: [order],
      onlineRefunds: [],
      posSales: [],
      posRefunds: [],
      categoryOf,
    });
    expect(byCat(rows)).toEqual({ Sách: 180_000, 'Văn phòng phẩm': 90_000 });
    expect(sum(rows)).toBe(270_000);
  });

  it('online: hoàn tiền trừ vào ngày hoàn, tách phần phí ship, chia theo hàng đã trả', () => {
    const order: CategoryOnlineOrder = {
      total: 220_000,
      shippingFee: 20_000,
      orderStatus: 'DELIVERED',
      revenueRecognizedAt: at('2026-11-20'), // bán tháng trước
      items: [
        {
          product: 'p1',
          price: 100_000,
          quantity: 1,
          returnedQuantity: 1,
          categoryName: 'Sách',
        },
        { product: 'p2', price: 100_000, quantity: 1, returnedQuantity: 0 },
      ],
      // hoàn 110k: phần tiền hàng = 110k × 200/220 = 100k
      refundHistory: [{ amount: 110_000, refundedAt: at('2026-12-03') }],
    };
    const rows = buildCategoryRevenue({
      start,
      end,
      onlineSales: [],
      onlineRefunds: [order],
      posSales: [],
      posRefunds: [],
      categoryOf,
    });
    expect(rows).toEqual([
      { category: 'Sách', revenue: -100_000, sales: 0, refund: 100_000 },
    ]);
  });

  it('online: bỏ qua hoàn của đơn chưa từng ghi nhận doanh thu và hoàn ngoài kỳ', () => {
    const rows = buildCategoryRevenue({
      start,
      end,
      onlineSales: [],
      onlineRefunds: [
        {
          total: 100_000,
          items: [{ product: 'p1', price: 100_000, quantity: 1 }],
          refundHistory: [{ amount: 100_000, refundedAt: at('2026-12-03') }],
        },
        {
          total: 100_000,
          revenueRecognizedAt: at('2026-11-01'),
          items: [{ product: 'p1', price: 100_000, quantity: 1 }],
          refundHistory: [{ amount: 100_000, refundedAt: at('2027-01-03') }],
        },
      ],
      posSales: [],
      posRefunds: [],
      categoryOf,
    });
    expect(rows).toEqual([]);
  });

  it('POS: tiền thực thu chia theo thành tiền sau giảm giá; hoàn theo tiền hoàn từng dòng', () => {
    const pos: CategoryPosOrder = {
      finalAmount: 150_000,
      createdAt: at('2026-12-10'),
      items: [
        { product: 'p1', quantity: 1, effectiveLineTotal: 100_000 },
        { product: 'p3', quantity: 1, effectiveLineTotal: 50_000 },
      ],
      refundHistory: [
        {
          refundedAt: at('2026-12-12'),
          totalRefundAmount: 50_000,
          items: [{ product: 'p3', refundAmount: 50_000 }],
        },
      ],
    };
    const rows = buildCategoryRevenue({
      start,
      end,
      onlineSales: [],
      onlineRefunds: [],
      posSales: [pos],
      posRefunds: [pos],
      categoryOf,
    });
    expect(rows).toEqual([
      { category: 'Sách', revenue: 100_000, sales: 100_000, refund: 0 },
      { category: 'Đồ chơi', revenue: 0, sales: 50_000, refund: 50_000 },
    ]);
  });

  it('POS cũ không có lịch sử hoàn: trừ vào ngày bán theo SL trả × giá thực', () => {
    const rows = buildCategoryRevenue({
      start,
      end,
      onlineSales: [],
      onlineRefunds: [],
      posSales: [
        {
          finalAmount: 200_000,
          totalRefundedAmount: 40_000,
          createdAt: at('2026-12-10'),
          items: [
            {
              product: 'p1',
              quantity: 2,
              effectiveLineTotal: 160_000,
              netUnitPrice: 80_000,
            },
            {
              product: 'p2',
              quantity: 2,
              effectiveLineTotal: 40_000,
              netUnitPrice: 20_000,
              returnedQuantity: 2,
            },
          ],
        },
      ],
      posRefunds: [],
      categoryOf,
    });
    expect(byCat(rows)).toEqual({ Sách: 160_000, 'Văn phòng phẩm': 0 });
  });

  it('không xác định được danh mục → "Khác"; snapshot online được ưu tiên', () => {
    const rows = buildCategoryRevenue({
      start,
      end,
      onlineSales: [
        {
          total: 50_000,
          revenueRecognizedAt: at('2026-12-02'),
          items: [
            { product: 'p1', price: 20_000, quantity: 1, categoryName: 'Cũ' },
            { product: 'unknown', price: 30_000, quantity: 1 },
          ],
        },
      ],
      onlineRefunds: [],
      posSales: [],
      posRefunds: [],
      categoryOf,
    });
    expect(byCat(rows)).toEqual({ Cũ: 20_000, [UNCATEGORIZED]: 30_000 });
  });

  it('đối chiếu: tổng danh mục = doanh thu thuần DI-01 khi không tính phí ship, lệch đúng phí ship thuần khi có tính', () => {
    const online: (CategoryOnlineOrder & OnlineOrderLike)[] = [
      {
        total: 290_000,
        subtotal: 300_000,
        discount: 30_000,
        shippingFee: 20_000,
        orderStatus: 'DELIVERED',
        revenueRecognizedAt: at('2026-12-05'),
        items: [
          { product: 'p1', price: 100_000, quantity: 2, costPrice: 1 },
          { product: 'p2', price: 100_000, quantity: 1, costPrice: 1 },
        ],
      },
      {
        total: 133_333,
        subtotal: 123_333,
        shippingFee: 10_000,
        orderStatus: 'RETURNED',
        revenueRecognizedAt: at('2026-12-06'),
        items: [
          {
            product: 'p3',
            price: 123_333,
            quantity: 1,
            returnedQuantity: 1,
          },
        ],
        refundHistory: [{ amount: 77_777, refundedAt: at('2026-12-20') }],
      },
    ];
    const pos: (CategoryPosOrder & PosOrderLike)[] = [
      {
        subtotal: 99_999,
        finalAmount: 99_999,
        createdAt: at('2026-12-07'),
        items: [
          { product: 'p1', quantity: 1, effectiveLineTotal: 33_333 },
          { product: 'p2', quantity: 2, effectiveLineTotal: 66_666 },
        ],
        refundHistory: [
          {
            refundedAt: at('2026-12-08'),
            totalRefundAmount: 33_333,
            items: [{ product: 'p2', refundAmount: 33_333 }],
          },
        ],
      },
    ];
    const categoryRows = buildCategoryRevenue({
      start,
      end,
      onlineSales: online,
      onlineRefunds: online.filter((o) => o.refundHistory),
      posSales: pos,
      posRefunds: pos,
      categoryOf,
    });
    const daily = (includeShipping: boolean) =>
      buildDailyRevenueRows({
        start,
        end,
        includeShipping,
        onlineSales: online,
        onlineRefunds: online.filter((o) => o.refundHistory),
        posSales: pos,
        posRefunds: pos,
      });
    const totalOf = (rows: { total: number }[]) =>
      rows.reduce((s, r) => s + r.total, 0);
    const withoutShip = totalOf(daily(false));
    const withShip = daily(true);
    const netShipping = withShip.reduce(
      (s, r) => s + r.shippingFee - r.refundShipping,
      0,
    );

    // Làm tròn theo dòng ngày (DI-01) và theo đơn (danh mục) có thể lệch tối đa vài đồng.
    expect(Math.abs(sum(categoryRows) - withoutShip)).toBeLessThanOrEqual(2);
    expect(
      Math.abs(sum(categoryRows) + netShipping - totalOf(withShip)),
    ).toBeLessThanOrEqual(2);
  });
});
