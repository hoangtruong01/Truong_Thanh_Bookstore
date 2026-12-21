import type { Types } from 'mongoose';
import { onlineRecognitionDate } from './revenue-metrics';

/**
 * DI-01b: Doanh thu theo danh mục dùng cùng tập đơn, cùng ngày ghi nhận và cùng
 * quy tắc hoàn tiền như DI-01 (`buildDailyRevenueRows`).
 *
 * Cách phân bổ (công bố cho người xem báo cáo và AI):
 *  - Chỉ tính TIỀN HÀNG. Phí vận chuyển không thuộc danh mục nào nên không phân bổ,
 *    kể cả khi cấu hình báo cáo tính phí ship vào doanh thu.
 *  - Online: tiền hàng của đơn = tổng đơn − phí ship (đã gồm mọi giảm giá cấp đơn),
 *    chia cho từng dòng theo tỷ lệ đơn giá × số lượng. Ghi vào ngày ghi nhận doanh thu.
 *  - POS/Sỉ: tiền thực thu của hóa đơn chia theo thành tiền sau giảm giá của từng dòng.
 *    Ghi vào ngày tạo hóa đơn.
 *  - Hoàn tiền trừ vào NGÀY HOÀN:
 *      POS: theo số tiền hoàn từng dòng trong lần hoàn.
 *      Online: phần tiền hàng của lần hoàn (sau khi tách phần phí ship theo tỷ lệ đơn)
 *      chia theo giá trị hàng đã trả (đơn giá × SL trả); nếu không có dòng nào ghi
 *      nhận trả hàng thì chia theo toàn bộ dòng của đơn.
 *      Hóa đơn POS cũ không có lịch sử hoàn: trừ vào ngày bán theo SL trả × giá thực.
 *  - Danh mục: online ưu tiên tên danh mục chụp lúc đặt hàng; POS và đơn thiếu
 *    snapshot dùng danh mục hiện tại của sản phẩm; không xác định được → "Khác".
 *  - Làm tròn đến đồng trong từng đơn bằng phương pháp phần dư lớn nhất, nên tổng các
 *    danh mục khớp từng đơn đến từng đồng.
 *
 * Đối chiếu: tổng các danh mục = doanh thu thuần DI-01 khi KHÔNG tính phí ship;
 * khi có tính phí ship, chênh lệch bằng phí ship thuần trong kỳ (± vài đồng làm tròn).
 */

export const UNCATEGORIZED = 'Khác';

type Id = string | Types.ObjectId | undefined | null;
type DateLike = Date | string | undefined;

export interface CategoryOnlineOrder {
  total?: number;
  shippingFee?: number;
  orderStatus?: string;
  createdAt?: Date | string;
  revenueRecognizedAt?: DateLike | null;
  items?: Array<{
    product?: Id;
    price?: number;
    quantity?: number;
    returnedQuantity?: number;
    categoryName?: string;
  }>;
  refundHistory?: Array<{ amount?: number; refundedAt?: DateLike }>;
}

export interface CategoryPosOrder {
  finalAmount?: number;
  totalRefundedAmount?: number;
  createdAt?: Date | string;
  items?: Array<{
    product?: Id;
    quantity?: number;
    lineTotal?: number;
    effectiveLineTotal?: number;
    netUnitPrice?: number;
    returnedQuantity?: number;
  }>;
  refundHistory?: Array<{
    refundedAt?: DateLike;
    totalRefundAmount?: number;
    items?: Array<{ product?: Id; refundAmount?: number }>;
  }>;
}

export interface BuildCategoryRevenueInput {
  start: Date;
  end: Date;
  onlineSales: CategoryOnlineOrder[];
  onlineRefunds: CategoryOnlineOrder[];
  posSales: CategoryPosOrder[];
  posRefunds: CategoryPosOrder[];
  /** Tên danh mục hiện tại của sản phẩm (undefined nếu không rõ). */
  categoryOf: (productId: string) => string | undefined;
}

export interface CategoryRevenueRow {
  category: string;
  /** Doanh thu thuần tiền hàng = sales − refund. */
  revenue: number;
  /** Tiền hàng được ghi nhận trong kỳ. */
  sales: number;
  /** Tiền hàng hoàn trong kỳ (theo ngày hoàn). */
  refund: number;
}

const n = (v: unknown): number => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};

function inRange(date: DateLike, start: Date, end: Date): boolean {
  if (!date) return false;
  const t = new Date(date).getTime();
  return t >= start.getTime() && t <= end.getTime();
}

/**
 * Chia `amount` (làm tròn đến đồng) theo trọng số, tổng kết quả luôn bằng
 * Math.round(amount). Trọng số âm coi như 0; mọi trọng số = 0 thì chia đều.
 */
export function allocateInteger(amount: number, weights: number[]): number[] {
  if (weights.length === 0) return [];
  const target = Math.round(n(amount));
  const w = weights.map((x) => Math.max(0, n(x)));
  const sum = w.reduce((s, x) => s + x, 0);
  const shares = sum > 0 ? w.map((x) => x / sum) : w.map(() => 1 / w.length);
  const raw = shares.map((s) => s * target);
  const out = raw.map((x) => Math.floor(x));
  let remainder = target - out.reduce((s, x) => s + x, 0);
  const order = raw
    .map((x, i) => ({ i, frac: x - Math.floor(x) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; remainder > 0 && order.length > 0; k++) {
    out[order[k % order.length].i] += 1;
    remainder -= 1;
  }
  return out;
}

export type GoodsRevenueSources = Omit<BuildCategoryRevenueInput, 'categoryOf'>;

/**
 * Lõi phân bổ tiền hàng theo dòng (dùng chung cho danh mục — DI-01b — và sản phẩm —
 * DI-02b). `keyOf(productId, categorySnapshot)` quyết định dòng thuộc nhóm nào;
 * phần không gắn được dòng nào ghi vào `fallbackKey`.
 */
export function buildGoodsRevenueByKey(
  input: GoodsRevenueSources,
  keyOf: (product: Id, snapshot?: string) => string,
  fallbackKey: string,
): Map<string, { sales: number; refund: number }> {
  const { start, end } = input;
  const UNCATEGORIZED = fallbackKey;
  const acc = new Map<string, { sales: number; refund: number }>();
  const bucket = (name: string) => {
    let b = acc.get(name);
    if (!b) {
      b = { sales: 0, refund: 0 };
      acc.set(name, b);
    }
    return b;
  };
  const resolve = keyOf;

  const spread = (
    amount: number,
    lines: Array<{ category: string; weight: number }>,
    field: 'sales' | 'refund',
  ) => {
    if (lines.length === 0 || n(amount) === 0) {
      if (n(amount) !== 0) bucket(UNCATEGORIZED)[field] += Math.round(amount);
      return;
    }
    const parts = allocateInteger(
      amount,
      lines.map((l) => l.weight),
    );
    lines.forEach((l, i) => {
      bucket(l.category)[field] += parts[i];
    });
  };

  // 1. Online: tiền hàng ghi nhận vào ngày ghi nhận doanh thu
  for (const order of input.onlineSales) {
    const recognizedAt = onlineRecognitionDate(order);
    if (!recognizedAt || !inRange(recognizedAt, start, end)) continue;
    const goods = Math.max(0, n(order.total) - n(order.shippingFee));
    spread(
      goods,
      (order.items || []).map((it) => ({
        category: resolve(it.product, it.categoryName),
        weight: n(it.price) * n(it.quantity),
      })),
      'sales',
    );
  }

  // 2. Online: hoàn tiền vào ngày hoàn (chỉ đơn đã từng được ghi nhận doanh thu)
  for (const order of input.onlineRefunds) {
    if (!order.revenueRecognizedAt) continue;
    const total = n(order.total);
    const goodsShare = total > 0 ? 1 - n(order.shippingFee) / total : 1;
    const items = order.items || [];
    const hasReturned = items.some((it) => n(it.returnedQuantity) > 0);
    const lines = items.map((it) => ({
      category: resolve(it.product, it.categoryName),
      weight:
        n(it.price) * (hasReturned ? n(it.returnedQuantity) : n(it.quantity)),
    }));
    for (const refund of order.refundHistory || []) {
      if (!inRange(refund.refundedAt, start, end)) continue;
      spread(n(refund.amount) * goodsShare, lines, 'refund');
    }
  }

  // 3. POS/Sỉ: tiền thực thu vào ngày tạo hóa đơn
  for (const order of input.posSales) {
    if (!inRange(order.createdAt, start, end)) continue;
    const items = order.items || [];
    spread(
      n(order.finalAmount),
      items.map((it) => ({
        category: resolve(it.product),
        weight:
          n(it.effectiveLineTotal) ||
          n(it.lineTotal) ||
          n(it.netUnitPrice) * n(it.quantity),
      })),
      'sales',
    );

    // Hóa đơn cũ không có lịch sử hoàn: trừ vào ngày bán như DI-01.
    const legacyRefund = n(order.totalRefundedAmount);
    if (legacyRefund > 0 && !(order.refundHistory || []).length) {
      const returnedLines = items.filter((it) => n(it.returnedQuantity) > 0);
      const base = returnedLines.length ? returnedLines : items;
      spread(
        legacyRefund,
        base.map((it) => ({
          category: resolve(it.product),
          weight:
            (n(it.netUnitPrice) ||
              (n(it.quantity) > 0
                ? n(it.effectiveLineTotal) / n(it.quantity)
                : 0)) *
            (returnedLines.length
              ? n(it.returnedQuantity)
              : n(it.quantity) || 1),
        })),
        'refund',
      );
    }
  }

  // 4. POS/Sỉ: hoàn tiền vào ngày hoàn, theo số tiền hoàn của từng dòng
  for (const order of input.posRefunds) {
    for (const refund of order.refundHistory || []) {
      if (!inRange(refund.refundedAt, start, end)) continue;
      const refundItems = refund.items || [];
      const lines = refundItems.length
        ? refundItems.map((it) => ({
            category: resolve(it.product),
            weight: n(it.refundAmount),
          }))
        : (order.items || []).map((it) => ({
            category: resolve(it.product),
            weight: n(it.effectiveLineTotal) || n(it.lineTotal),
          }));
      spread(n(refund.totalRefundAmount), lines, 'refund');
    }
  }

  return acc;
}

export function buildCategoryRevenue(
  input: BuildCategoryRevenueInput,
): CategoryRevenueRow[] {
  const { categoryOf } = input;
  const acc = buildGoodsRevenueByKey(
    input,
    (product, snapshot) =>
      (snapshot && snapshot.trim()) ||
      (product ? categoryOf(String(product)) : undefined) ||
      UNCATEGORIZED,
    UNCATEGORIZED,
  );
  return [...acc.entries()]
    .map(([category, v]) => ({
      category,
      revenue: v.sales - v.refund,
      sales: v.sales,
      refund: v.refund,
    }))
    .filter((r) => r.sales !== 0 || r.refund !== 0)
    .sort(
      (a, b) => b.revenue - a.revenue || a.category.localeCompare(b.category),
    );
}

export const CATEGORY_REVENUE_DEFINITION =
  'Doanh thu thuần tiền hàng theo danh mục, cùng tập đơn và ngày ghi nhận với DI-01 (Online + POS + Sỉ). Online: (tổng đơn − phí ship) chia theo đơn giá × SL; POS/Sỉ: tiền thực thu chia theo thành tiền sau giảm giá của dòng. Hoàn tiền trừ vào ngày hoàn (POS theo tiền hoàn từng dòng; Online theo giá trị hàng trả, đã tách phần phí ship).';

export const CATEGORY_REVENUE_LIMITATIONS = [
  'Không gồm phí vận chuyển: khi báo cáo đang tính phí ship vào doanh thu, tổng các danh mục thấp hơn get_revenue_summary đúng bằng phí ship thuần trong kỳ.',
  'Danh mục của đơn POS và đơn online thiếu snapshot lấy theo danh mục HIỆN TẠI của sản phẩm; sản phẩm đã đổi danh mục sẽ ghi theo danh mục mới.',
  'Hoàn tiền online không có chi tiết theo dòng: phân bổ theo giá trị hàng đã trả, hoặc theo toàn bộ đơn nếu chưa ghi nhận trả hàng.',
];
