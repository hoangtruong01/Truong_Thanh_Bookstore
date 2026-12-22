/**
 * AI-TOOL-02: hàng tồn chậm bán.
 * Hàm thuần + định nghĩa/giới hạn dùng chung cho ReportsService.getSlowMovingStock
 * và công cụ AI get_slow_moving_stock.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** Cửa sổ dữ liệu bán được quét (cùng cửa sổ 90 ngày với đề xuất nhập). */
export const SLOW_STOCK_LOOKBACK_DAYS = 90;
/** Ngưỡng mặc định khi người dùng không truyền; chỉ là mặc định, không phải chính sách. */
export const SLOW_STOCK_DEFAULT_MIN_DAYS = 60;
export const SLOW_STOCK_MIN_DAYS_RANGE = { min: 7, max: 90 } as const;
export const SLOW_STOCK_DEFAULT_LIMIT = 20;
export const SLOW_STOCK_MAX_LIMIT = 100;

export const SLOW_STOCK_DEFINITIONS: Record<string, string> = {
  slowMoving:
    'Sản phẩm đang còn tồn (currentStock > 0) và KHÔNG có lượt bán ròng nào trong minDaysNoSale ngày gần nhất.',
  sale: 'Lượt bán ròng theo DI-05: hóa đơn POS/Sỉ không hủy (theo ngày lập) và đơn Web/Mobile đã ghi nhận doanh thu theo DI-01 (không hủy/hoàn; đã thanh toán hoặc đã giao; theo ngày ghi nhận). Dòng đã trả hết không tính là bán.',
  daysSinceLastSale:
    'Số ngày tròn (24 giờ) từ lượt bán ròng gần nhất đến thời điểm chạy báo cáo. null = không có lượt bán nào trong 90 ngày gần nhất.',
  currentStock:
    'Tồn hiện tại tổng các kho (Inventory.currentStock; sản phẩm chưa có bản ghi Inventory dùng Product.stock), theo đơn vị cơ bản.',
  stockValue: 'currentStock × giá vốn trên bản ghi Inventory (costPrice).',
  sort: 'Sắp theo stockValue giảm dần, rồi số ngày chưa bán giảm dần (null xếp như lâu nhất), rồi SKU tăng dần.',
};

export const SLOW_STOCK_LIMITATIONS: string[] = [
  'Chỉ quét lịch sử bán 90 ngày; sản phẩm không bán quá 90 ngày đều hiện daysSinceLastSale = null, không phân biệt 91 ngày hay 2 năm.',
  'Tồn là tồn HIỆN TẠI, không phải tồn theo kỳ; chưa tính tuổi lô nhập (hàng mới nhập vẫn có thể vào danh sách).',
  'Đơn Web/Mobile chưa thanh toán và chưa giao (vd. COD đang giao) chưa được tính là đã bán.',
  'Sản phẩm thiếu giá vốn trên Inventory có stockValue = 0 và bị xếp cuối.',
  'Đây là số liệu quản trị nội bộ, không phải giá trị tồn kho kế toán.',
];

export function clampInt(
  value: unknown,
  min: number,
  max: number,
  fallback: number,
): number {
  const n = Number(value);
  if (
    value === undefined ||
    value === null ||
    value === '' ||
    !Number.isFinite(n)
  ) {
    return fallback;
  }
  return Math.max(min, Math.min(max, Math.trunc(n)));
}

export interface SlowStockCandidate {
  productId: string;
  sku?: string;
  name?: string;
  category?: string;
  unit?: string;
  currentStock: number;
  costPrice: number;
  sales90d: number;
  lastSaleAt?: Date;
}

export interface SlowStockRow {
  productId: string;
  sku?: string;
  name?: string;
  category?: string;
  unit?: string;
  currentStock: number;
  costPrice: number;
  stockValue: number;
  sales90d: number;
  lastSaleAt: string | null;
  daysSinceLastSale: number | null;
}

/** Lọc và sắp hàng chậm bán. Không truy vấn DB, để kiểm thử độc lập. */
export function rankSlowMovingStock(
  candidates: SlowStockCandidate[],
  minDaysNoSale: number,
  now: Date,
): SlowStockRow[] {
  const rows: SlowStockRow[] = [];
  for (const c of candidates) {
    if (!(c.currentStock > 0)) continue;
    const days = c.lastSaleAt
      ? Math.floor((now.getTime() - c.lastSaleAt.getTime()) / DAY_MS)
      : null;
    if (days !== null && days < minDaysNoSale) continue;
    rows.push({
      productId: c.productId,
      sku: c.sku,
      name: c.name,
      category: c.category,
      unit: c.unit,
      currentStock: c.currentStock,
      costPrice: c.costPrice,
      stockValue: Math.round(c.currentStock * (c.costPrice || 0)),
      sales90d: c.sales90d,
      lastSaleAt: c.lastSaleAt ? c.lastSaleAt.toISOString() : null,
      daysSinceLastSale: days,
    });
  }
  const age = (r: SlowStockRow) =>
    r.daysSinceLastSale === null
      ? Number.POSITIVE_INFINITY
      : r.daysSinceLastSale;
  return rows.sort(
    (a, b) =>
      b.stockValue - a.stockValue ||
      age(b) - age(a) ||
      (a.sku || '').localeCompare(b.sku || ''),
  );
}
