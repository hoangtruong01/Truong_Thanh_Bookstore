import type { Types } from 'mongoose';

/**
 * DI-01: Định nghĩa doanh thu dùng chung cho mọi báo cáo (dashboard, báo cáo doanh thu, AI).
 *
 * Quyết định nghiệp vụ (chủ cửa hàng, 15/12/2026):
 *  1. Phí vận chuyển có tính vào doanh thu hay không do ADMIN cấu hình
 *     (ReportSetting.revenueIncludesShipping, mặc định = true như hành vi cũ).
 *  2. Tiền hoàn trả được trừ vào NGÀY HOÀN TIỀN, không trừ lùi về ngày bán.
 *
 * Quy tắc:
 *  - Doanh thu bán hàng được ghi nhận vào ngày ghi nhận doanh thu:
 *      Online: revenueRecognizedAt (lúc thanh toán / giao thành công); đơn cũ chưa có
 *      trường này thì dùng createdAt nếu đơn đã thanh toán/giao và chưa hủy/trả.
 *      Đơn HỦY/TRẢ HÀNG vẫn được tính doanh thu vào ngày đã ghi nhận nếu có
 *      revenueRecognizedAt; phần hoàn tiền trừ vào ngày hoàn.
 *      POS/Sỉ: ngày tạo hóa đơn, đơn không bị HỦY.
 *  - Tiền hoàn: từng lần hoàn (refundHistory.refundedAt). Online chỉ tính hoàn của đơn
 *    đã từng được ghi nhận doanh thu, để không trừ tiền của đơn chưa từng được cộng.
 *    POS cũ không có refundHistory: trừ vào ngày tạo đơn (không có ngày hoàn).
 *  - Hoàn tiền online được phân bổ tỷ lệ giữa tiền hàng và phí ship theo cơ cấu đơn.
 *  - Giá vốn: giá vốn chụp tại thời điểm bán × toàn bộ số lượng, ghi vào ngày bán.
 *    Hàng trả về nhập lại kho được ghi giảm giá vốn vào ngày hoàn:
 *      POS: chỉ dòng hoàn có condition GOOD (hàng hỏng không giảm giá vốn = tổn thất).
 *      Online: đơn HỦY sau thanh toán → toàn bộ giá vốn; đơn TRẢ HÀNG → giá vốn theo
 *      returnedQuantity; phân bổ theo tỷ lệ số tiền hoàn / tổng đơn.
 *
 * Mọi tiền tệ làm tròn đến đồng ở bước cuối mỗi dòng ngày.
 */

export const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

export function toVnDateKey(date: Date | string): string {
  return new Date(new Date(date).getTime() + VN_OFFSET_MS)
    .toISOString()
    .slice(0, 10);
}

const CANCELLED = 'CANCELLED';
const RETURNED = 'RETURNED';

export interface OnlineOrderLike {
  total?: number;
  subtotal?: number;
  shippingFee?: number;
  discount?: number;
  loyaltyDiscount?: number;
  orderStatus?: string;
  createdAt?: Date | string;
  revenueRecognizedAt?: Date | string | null;
  items?: Array<{
    costPrice?: number;
    quantity?: number;
    returnedQuantity?: number;
  }>;
  refundHistory?: Array<{ amount?: number; refundedAt?: Date | string }>;
}

export interface PosOrderLike {
  subtotal?: number;
  totalDiscountAmount?: number;
  finalAmount?: number;
  totalRefundedAmount?: number;
  createdAt?: Date | string;
  items?: Array<{
    product?: string | Types.ObjectId;
    unit?: string;
    quantity?: number;
    baseQuantity?: number;
    conversionRatio?: number;
    costPrice?: number;
    returnedQuantity?: number;
  }>;
  refundHistory?: Array<{
    refundedAt?: Date | string;
    totalRefundAmount?: number;
    items?: Array<{
      product?: string | Types.ObjectId;
      unit?: string;
      baseQuantity?: number;
      condition?: string;
    }>;
  }>;
}

export interface RevenueDayRow {
  /** Ngày theo giờ Việt Nam, YYYY-MM-DD (giữ tên `_id` để tương thích API cũ). */
  _id: string;
  /** Số đơn được ghi nhận doanh thu trong ngày. */
  count: number;
  /** Tổng tiền hàng trước giảm giá. */
  subtotal: number;
  /** Giảm giá (gồm giảm giá điểm thưởng online). */
  discount: number;
  /** Doanh thu bán hàng sau giảm giá, CHƯA gồm phí ship, trước hoàn. */
  grossSales: number;
  /** Phí ship thu của khách trong ngày (online). */
  shippingFee: number;
  /** Tiền hoàn đã trừ khỏi doanh thu trong ngày (theo cấu hình phí ship). */
  refund: number;
  /** Phần phí ship nằm trong tiền hoàn (online, phân bổ tỷ lệ). */
  refundShipping: number;
  /** Doanh thu thuần = doanh thu đã ghi nhận − tiền hoàn (± phí ship theo cấu hình). */
  total: number;
  /** Giá vốn thuần = giá vốn hàng bán − giá vốn hàng trả nhập lại kho. */
  cogs: number;
  grossCogs: number;
  returnedCogs: number;
  grossProfit: number;
  /**
   * DI-02: số dòng hàng bán trong ngày không có giá vốn chụp lúc bán (costPrice ≤ 0
   * hoặc thiếu). Giá vốn các dòng này đang được tính bằng 0 nên `grossProfit`
   * bị thổi phồng; > 0 nghĩa là lợi nhuận gộp chưa đủ căn cứ cho KPI/hoa hồng.
   */
  missingCostLines: number;
}

interface Acc {
  count: number;
  subtotal: number;
  discount: number;
  grossSales: number;
  shippingFee: number;
  refundAll: number;
  refundShipping: number;
  grossCogs: number;
  returnedCogs: number;
  missingCostLines: number;
}

const n = (v: unknown): number => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};

function inRange(
  date: Date | string | undefined | null,
  start: Date,
  end: Date,
) {
  if (!date) return false;
  const t = new Date(date).getTime();
  return t >= start.getTime() && t <= end.getTime();
}

/** Ngày ghi nhận doanh thu của đơn online, hoặc null nếu đơn chưa từng được ghi nhận. */
export function onlineRecognitionDate(
  order: OnlineOrderLike,
): Date | string | null {
  if (order.revenueRecognizedAt) return order.revenueRecognizedAt;
  // Đơn cũ (trước khi có revenueRecognizedAt) chỉ tính khi chưa hủy/trả,
  // khớp điều kiện truy vấn đã lọc thanh toán/giao thành công.
  if (order.orderStatus === CANCELLED || order.orderStatus === RETURNED) {
    return null;
  }
  return order.createdAt ?? null;
}

/** DI-02: dòng có số lượng bán > 0 nhưng không có giá vốn dương. */
export function countMissingCostLines(
  items?: Array<{ costPrice?: number; quantity?: number }>,
): number {
  return (items || []).filter(
    (it) => n(it.quantity) > 0 && !(n(it.costPrice) > 0),
  ).length;
}

function onlineGrossCogs(order: OnlineOrderLike): number {
  return (order.items || []).reduce(
    (s, it) => s + n(it.costPrice) * n(it.quantity),
    0,
  );
}

function onlineReturnableCogs(order: OnlineOrderLike): number {
  if (order.orderStatus === CANCELLED) return onlineGrossCogs(order);
  return (order.items || []).reduce(
    (s, it) => s + n(it.costPrice) * n(it.returnedQuantity),
    0,
  );
}

function posLineUnitCostMatcher(order: PosOrderLike) {
  return (
    product: string | Types.ObjectId | undefined,
    unit?: string,
  ): number => {
    const pid = String(product ?? '');
    const lines = (order.items || []).filter(
      (it) => String(it.product ?? '') === pid,
    );
    const line =
      lines.find(
        (it) => unit && it.unit && it.unit.toLowerCase() === unit.toLowerCase(),
      ) ?? lines[0];
    return n(line?.costPrice); // giá vốn theo đơn vị cơ bản
  };
}

export interface BuildRevenueInput {
  start: Date;
  end: Date;
  includeShipping: boolean;
  onlineSales: OnlineOrderLike[];
  onlineRefunds: OnlineOrderLike[];
  posSales: PosOrderLike[];
  posRefunds: PosOrderLike[];
}

export function buildDailyRevenueRows(
  input: BuildRevenueInput,
): RevenueDayRow[] {
  const { start, end, includeShipping } = input;
  const days = new Map<string, Acc>();
  const day = (key: string): Acc => {
    let acc = days.get(key);
    if (!acc) {
      acc = {
        count: 0,
        subtotal: 0,
        discount: 0,
        grossSales: 0,
        shippingFee: 0,
        refundAll: 0,
        refundShipping: 0,
        grossCogs: 0,
        returnedCogs: 0,
        missingCostLines: 0,
      };
      days.set(key, acc);
    }
    return acc;
  };

  // 1. Online: doanh thu theo ngày ghi nhận
  for (const order of input.onlineSales) {
    const recognizedAt = onlineRecognitionDate(order);
    if (!recognizedAt || !inRange(recognizedAt, start, end)) continue;
    const acc = day(toVnDateKey(recognizedAt));
    const shipping = n(order.shippingFee);
    acc.count += 1;
    acc.subtotal += n(order.subtotal);
    acc.discount += n(order.discount) + n(order.loyaltyDiscount);
    acc.grossSales += Math.max(0, n(order.total) - shipping);
    acc.shippingFee += shipping;
    acc.grossCogs += onlineGrossCogs(order);
    acc.missingCostLines += countMissingCostLines(order.items);
  }

  // 2. Online: tiền hoàn theo ngày hoàn
  for (const order of input.onlineRefunds) {
    if (!order.revenueRecognizedAt) continue; // chưa từng được cộng doanh thu
    const total = n(order.total);
    const shippingShare = total > 0 ? n(order.shippingFee) / total : 0;
    const returnableCogs = onlineReturnableCogs(order);
    for (const refund of order.refundHistory || []) {
      if (!inRange(refund.refundedAt, start, end)) continue;
      const amount = n(refund.amount);
      const acc = day(toVnDateKey(refund.refundedAt as Date | string));
      acc.refundAll += amount;
      acc.refundShipping += amount * shippingShare;
      acc.returnedCogs += total > 0 ? returnableCogs * (amount / total) : 0;
    }
  }

  // 3. POS/Sỉ: doanh thu theo ngày tạo hóa đơn
  for (const order of input.posSales) {
    if (!inRange(order.createdAt, start, end)) continue;
    const key = toVnDateKey(order.createdAt as Date | string);
    const acc = day(key);
    acc.count += 1;
    acc.subtotal += n(order.subtotal);
    acc.discount += n(order.totalDiscountAmount);
    acc.grossSales += n(order.finalAmount);
    acc.grossCogs += (order.items || []).reduce(
      (s, it) =>
        s +
        n(it.costPrice) *
          (n(it.baseQuantity) || n(it.quantity) * (n(it.conversionRatio) || 1)),
      0,
    );
    acc.missingCostLines += countMissingCostLines(order.items);

    // Hóa đơn cũ có tiền hoàn nhưng không có lịch sử hoàn: không biết ngày hoàn,
    // trừ vào ngày bán như trước.
    const legacyRefund = n(order.totalRefundedAmount);
    if (legacyRefund > 0 && !(order.refundHistory || []).length) {
      acc.refundAll += legacyRefund;
      acc.returnedCogs += (order.items || []).reduce(
        (s, it) =>
          s +
          n(it.costPrice) *
            n(it.returnedQuantity) *
            (n(it.conversionRatio) || 1),
        0,
      );
    }
  }

  // 4. POS/Sỉ: tiền hoàn theo ngày hoàn
  for (const order of input.posRefunds) {
    const unitCost = posLineUnitCostMatcher(order);
    for (const refund of order.refundHistory || []) {
      if (!inRange(refund.refundedAt, start, end)) continue;
      const acc = day(toVnDateKey(refund.refundedAt as Date | string));
      acc.refundAll += n(refund.totalRefundAmount);
      for (const item of refund.items || []) {
        if (item.condition && item.condition !== 'GOOD') continue;
        acc.returnedCogs +=
          n(item.baseQuantity) * unitCost(item.product, item.unit);
      }
    }
  }

  return [...days.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, a]) => {
      const refundGoods = a.refundAll - a.refundShipping;
      const refund = includeShipping ? a.refundAll : refundGoods;
      const recognized = includeShipping
        ? a.grossSales + a.shippingFee
        : a.grossSales;
      const total = Math.round(recognized - refund);
      const grossCogs = Math.round(a.grossCogs);
      const returnedCogs = Math.round(a.returnedCogs);
      const cogs = grossCogs - returnedCogs;
      return {
        _id: key,
        count: a.count,
        subtotal: Math.round(a.subtotal),
        discount: Math.round(a.discount),
        grossSales: Math.round(a.grossSales),
        shippingFee: Math.round(a.shippingFee),
        refund: Math.round(refund),
        refundShipping: Math.round(a.refundShipping),
        total,
        cogs,
        grossCogs,
        returnedCogs,
        grossProfit: total - cogs,
        missingCostLines: a.missingCostLines,
      };
    });
}
