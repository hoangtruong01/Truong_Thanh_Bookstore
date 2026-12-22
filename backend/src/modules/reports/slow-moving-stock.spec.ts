/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument */
import { Types } from 'mongoose';
import { ReportsService } from './reports.service';
import { clampInt, rankSlowMovingStock } from './slow-moving-stock';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-12-20T05:00:00.000Z');

const chain = (rows: any[]) => {
  const q: any = {
    populate: jest.fn(() => q),
    select: jest.fn(() => q),
    sort: jest.fn(() => q),
    lean: jest.fn(() => q),
    exec: jest.fn().mockResolvedValue(rows),
  };
  return { find: jest.fn(() => q) };
};

const ago = (days: number) => new Date(NOW.getTime() - days * DAY);

const pA = new Types.ObjectId('64b000000000000000000001');
const pB = new Types.ObjectId('64b000000000000000000002');
const pC = new Types.ObjectId('64b000000000000000000003');
const pD = new Types.ObjectId('64b000000000000000000004');

/** Bộ dữ liệu cố định dùng chung cho đề xuất nhập và hàng chậm bán. */
function buildService(
  overrides: { products?: any[]; inventories?: any[] } = {},
) {
  const products = overrides.products ?? [
    {
      _id: pA,
      sku: 'A',
      name: 'Bút bi',
      unit: 'Cây',
      category: { name: 'Bút' },
    },
    {
      _id: pB,
      sku: 'B',
      name: 'Vở 96 trang',
      unit: 'Quyển',
      category: null,
      stock: 7,
    },
    { _id: pC, sku: 'C', name: 'Thước kẻ', category: { name: 'Dụng cụ' } },
    { _id: pD, sku: 'D', name: 'Bìa hồ sơ', category: null },
  ];
  const inventories = overrides.inventories ?? [
    { product: pA, currentStock: 40, minStock: 10, costPrice: 3000 },
    { product: pC, currentStock: 200, minStock: 5, costPrice: 8000 },
    { product: pD, currentStock: 0, minStock: 4, costPrice: 1000 },
  ];
  const pos = [
    // A: bán 2 ngày trước (3 hộp x10, trả 1 hộp => 20 cây) và 40 ngày trước (5 cây)
    {
      createdAt: ago(2),
      items: [
        { product: pA, quantity: 3, conversionRatio: 10, returnedQuantity: 1 },
      ],
    },
    { createdAt: ago(40), items: [{ product: pA, quantity: 5 }] },
    // C: bán ròng lần cuối 60 ngày trước; dòng 5 ngày trước đã trả hết => không phải lượt bán
    { createdAt: ago(60), items: [{ product: pC, quantity: 2 }] },
    {
      createdAt: ago(5),
      items: [{ product: pC, quantity: 4, returnedQuantity: 4 }],
    },
    // Ngoài cửa sổ 90 ngày: không tính
    { createdAt: ago(120), items: [{ product: pC, quantity: 50 }] },
  ];
  const online = [
    // B: đơn đã ghi nhận 10 ngày trước, 6 quyển trả 1
    {
      revenueRecognizedAt: ago(10),
      createdAt: ago(12),
      items: [{ product: pB, quantity: 6, returnedQuantity: 1 }],
    },
    // A: đơn cũ không có revenueRecognizedAt
    { createdAt: ago(5), items: [{ product: pA, quantity: 4 }] },
  ];
  const po = [
    {
      items: [
        {
          product: pA,
          orderedQuantity: 2,
          conversionRatio: 10,
          baseQuantity: 20,
          receivedQuantity: 5,
        },
      ],
    },
  ];
  return new ReportsService(
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    chain(pos) as any,
    chain(online) as any,
    chain(inventories) as any,
    undefined,
    chain(products) as any,
    chain(po) as any,
  );
}

describe('ReportsService — đề xuất nhập và hàng chậm bán', () => {
  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    jest.setSystemTime(NOW);
  });
  afterEach(() => jest.useRealTimers());

  it('getReorderSuggestions giữ nguyên kết quả cũ trên bộ dữ liệu cố định', async () => {
    const res = await buildService().getReorderSuggestions({});
    const pick = (r: any) => ({
      sku: r.sku,
      category: r.category,
      unit: r.unit,
      currentStock: r.currentStock,
      minStock: r.minStock,
      targetStock: r.targetStock,
      sales7d: r.sales7d,
      sales30d: r.sales30d,
      sales90d: r.sales90d,
      dailyRunRate: r.dailyRunRate,
      pendingPOQty: r.pendingPOQty,
      suggestedQty: r.suggestedQty,
      daysUntilStockout: r.daysUntilStockout,
      urgency: r.urgency,
      costPrice: r.costPrice,
      avgDailyDemand: r.forecast.avgDailyDemand,
      modelSuggestedQty: r.forecast.modelSuggestedQty,
    });
    expect(res.total).toBe(4);
    expect(res.data.map(pick)).toEqual(GOLDEN_REORDER);
  });

  it('getSlowMovingStock: chỉ hàng còn tồn và không bán ròng trong N ngày; sắp theo giá trị tồn', async () => {
    const res = await buildService().getSlowMovingStock({ minDaysNoSale: 30 });
    // A bán 2 ngày trước, B bán 10 ngày trước, D hết hàng => chỉ còn C (bán lần cuối 60 ngày trước)
    expect(res.data.map((r) => r.sku)).toEqual(['C']);
    expect(res.data[0]).toMatchObject({
      currentStock: 200,
      costPrice: 8000,
      stockValue: 1_600_000,
      sales90d: 2,
      daysSinceLastSale: 60,
      lastSaleAt: ago(60).toISOString(),
    });
    expect(res.total).toBe(1);
    expect(res.totalStockValue).toBe(1_600_000);
    expect(res.lookbackDays).toBe(90);
    expect(res.definitions.sale).toMatch(/DI-05/);
    expect(res.limitations.join(' ')).toMatch(/tồn HIỆN TẠI/);
  });

  it('getSlowMovingStock: limit chỉ cắt danh sách, total và totalStockValue tính trên toàn bộ', async () => {
    const all = await buildService().getSlowMovingStock({ minDaysNoSale: 7 });
    // C (1.600.000đ) rồi B (chưa có Inventory, stockValue 0); A bán 2 ngày trước
    expect(all.data.map((r) => r.sku)).toEqual(['C', 'B']);
    const cut = await buildService().getSlowMovingStock({
      minDaysNoSale: 7,
      limit: 1,
    });
    expect(cut.data.map((r) => r.sku)).toEqual(['C']);
    expect(cut.total).toBe(2);
    expect(cut.totalStockValue).toBe(1_600_000);
  });

  it('getSlowMovingStock: ngưỡng là biên đóng (bán đúng N ngày trước vẫn tính chậm bán)', async () => {
    const at60 = await buildService().getSlowMovingStock({ minDaysNoSale: 60 });
    expect(at60.data.map((r) => r.sku)).toEqual(['C']);
    const at61 = await buildService().getSlowMovingStock({ minDaysNoSale: 61 });
    expect(at61.data).toEqual([]);
  });

  it('getSlowMovingStock: hàng trả hết không tính là bán; sản phẩm chưa có Inventory dùng Product.stock', async () => {
    const res = await buildService({
      inventories: [
        { product: pA, currentStock: 40, minStock: 10, costPrice: 3000 },
      ],
    }).getSlowMovingStock({ minDaysNoSale: 7 });
    // B (Product.stock 7) bán 10 ngày trước => chậm bán ở ngưỡng 7; C, D không có Inventory, stock 0
    expect(res.data.map((r) => r.sku)).toEqual(['B']);
    expect(res.data[0]).toMatchObject({
      currentStock: 7,
      stockValue: 0,
      daysSinceLastSale: 10,
    });
  });

  it('getSlowMovingStock: kẹp tham số vào khoảng cho phép, mặc định 60 ngày / 20 dòng', async () => {
    const svc = buildService();
    expect(await svc.getSlowMovingStock({})).toMatchObject({
      minDaysNoSale: 60,
      limit: 20,
    });
    expect(
      await svc.getSlowMovingStock({ minDaysNoSale: 1, limit: 0 }),
    ).toMatchObject({ minDaysNoSale: 7, limit: 1 });
    expect(
      await svc.getSlowMovingStock({ minDaysNoSale: 500, limit: 10_000 }),
    ).toMatchObject({ minDaysNoSale: 90, limit: 100 });
    expect(
      await svc.getSlowMovingStock({ minDaysNoSale: 'abc', limit: '5' }),
    ).toMatchObject({ minDaysNoSale: 60, limit: 5 });
  });
});

describe('rankSlowMovingStock', () => {
  const now = new Date('2026-12-20T00:00:00.000Z');
  const row = (sku: string, stock: number, cost: number, daysAgo?: number) => ({
    productId: sku,
    sku,
    currentStock: stock,
    costPrice: cost,
    sales90d: daysAgo === undefined ? 0 : 1,
    lastSaleAt:
      daysAgo === undefined
        ? undefined
        : new Date(now.getTime() - daysAgo * DAY),
  });

  it('sắp giá trị tồn giảm dần, rồi lâu chưa bán (null = lâu nhất), rồi SKU', () => {
    const out = rankSlowMovingStock(
      [
        row('Z', 10, 100, 40), // 1000
        row('Y', 10, 100), // 1000, chưa bán 90 ngày
        row('X', 1, 5000, 50), // 5000
        row('W', 10, 100, 40), // 1000, trùng Z
        row('V', 0, 100), // hết hàng: loại
        row('U', 5, 100, 10), // mới bán: loại
      ],
      30,
      now,
    );
    expect(out.map((r) => r.sku)).toEqual(['X', 'Y', 'W', 'Z']);
    expect(out[1].daysSinceLastSale).toBeNull();
    expect(out[1].lastSaleAt).toBeNull();
  });
});

describe('clampInt', () => {
  it('trả mặc định khi thiếu/không phải số, kẹp và cắt phần thập phân', () => {
    expect(clampInt(undefined, 1, 10, 5)).toBe(5);
    expect(clampInt('', 1, 10, 5)).toBe(5);
    expect(clampInt(null, 1, 10, 5)).toBe(5);
    expect(clampInt(Number.NaN, 1, 10, 5)).toBe(5);
    expect(clampInt(7.9, 1, 10, 5)).toBe(7);
    expect(clampInt(-3, 1, 10, 5)).toBe(1);
    expect(clampInt(99, 1, 10, 5)).toBe(10);
  });
});

// Ghi lại từ getReorderSuggestions TRƯỚC khi tách helper (commit a58626c).
const base = { category: 'Văn Phòng Phẩm', unit: 'Cái', pendingPOQty: 0 };
const GOLDEN_REORDER: unknown[] = [
  {
    ...base,
    sku: 'D',
    costPrice: 1000,
    currentStock: 0,
    minStock: 4,
    targetStock: 10,
    sales7d: 0,
    sales30d: 0,
    sales90d: 0,
    dailyRunRate: 0,
    suggestedQty: 10,
    daysUntilStockout: 0,
    urgency: 'CRITICAL',
    avgDailyDemand: 0,
    modelSuggestedQty: 0,
  },
  {
    ...base,
    sku: 'B',
    unit: 'Quyển',
    costPrice: 0,
    currentStock: 7,
    minStock: 10,
    targetStock: 25,
    sales7d: 0,
    sales30d: 5,
    sales90d: 5,
    dailyRunRate: 0.17,
    suggestedQty: 18,
    daysUntilStockout: 41,
    urgency: 'HIGH',
    avgDailyDemand: 0.06,
    modelSuggestedQty: 0,
  },
  {
    ...base,
    sku: 'A',
    category: 'Bút',
    unit: 'Cây',
    costPrice: 3000,
    currentStock: 40,
    minStock: 10,
    targetStock: 25,
    sales7d: 24,
    sales30d: 24,
    sales90d: 29,
    dailyRunRate: 0.8,
    pendingPOQty: 15,
    suggestedQty: 0,
    daysUntilStockout: 50,
    urgency: 'LOW',
    avgDailyDemand: 2.02,
    modelSuggestedQty: 0,
  },
  {
    ...base,
    sku: 'C',
    category: 'Dụng cụ',
    costPrice: 8000,
    currentStock: 200,
    minStock: 5,
    targetStock: 13,
    sales7d: 0,
    sales30d: 0,
    sales90d: 2,
    dailyRunRate: 0,
    suggestedQty: 0,
    daysUntilStockout: 999,
    urgency: 'LOW',
    avgDailyDemand: 0,
    modelSuggestedQty: 0,
  },
];
