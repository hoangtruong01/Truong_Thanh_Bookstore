import type { Types } from 'mongoose';
import {
  buildGoodsRevenueByKey,
  CategoryOnlineOrder,
  CategoryPosOrder,
} from './category-revenue';
import { onlineRecognitionDate } from './revenue-metrics';

/**
 * DI-02b: Lợi nhuận gộp theo sản phẩm, cùng tập đơn, cùng ngày ghi nhận và cùng quy
 * tắc hoàn tiền/giá vốn với DI-01 (`buildDailyRevenueRows`).
 *
 *  - Doanh thu: tiền hàng phân bổ theo dòng như doanh thu danh mục (DI-01b), không
 *    gồm phí ship. Hoàn tiền trừ vào ngày hoàn.
 *  - Giá vốn: giá vốn CHỤP LÚC BÁN trên dòng đơn (`items.costPrice`, theo đơn vị cơ bản)
 *    × số lượng cơ bản, ghi vào ngày ghi nhận doanh thu. Hàng trả nhập lại kho giảm
 *    giá vốn vào ngày hoàn (POS: chỉ dòng GOOD; Online: hủy sau thanh toán → toàn bộ,
 *    trả hàng → theo returnedQuantity, phân bổ theo tiền hoàn / tổng đơn).
 *  - Ba nguồn giá vốn được tách riêng, KHÔNG trộn lẫn:
 *      actualCogs   — từ giá vốn chụp lúc bán (căn cứ tin cậy, khớp DI-01).
 *      fallbackCogs — dòng thiếu giá vốn chụp, ƯỚC TÍNH bằng giá vốn HIỆN TẠI.
 *      missing      — dòng thiếu cả hai, giá vốn = 0 (lợi nhuận bị thổi phồng).
 *    `grossProfit` = doanh thu − (actualCogs + fallbackCogs); `costStatus` và
 *    `reliable` cho biết số này có đủ căn cứ cho KPI/hoa hồng hay không.
 *
 * Đối chiếu: Σ actualCogs của mọi sản phẩm = `cogs` DI-01 (± làm tròn);
 * Σ doanh thu = doanh thu thuần DI-01 không tính phí ship.
 */

type Id = string | Types.ObjectId | undefined | null;

export const UNATTRIBUTED_PRODUCT = '';

export interface ProfitOnlineOrder extends CategoryOnlineOrder {
  items?: Array<
    NonNullable<CategoryOnlineOrder['items']>[number] & { costPrice?: number }
  >;
}

export interface ProfitPosOrder extends CategoryPosOrder {
  items?: Array<
    NonNullable<CategoryPosOrder['items']>[number] & {
      unit?: string;
      baseQuantity?: number;
      conversionRatio?: number;
      costPrice?: number;
    }
  >;
  refundHistory?: Array<
    NonNullable<CategoryPosOrder['refundHistory']>[number] & {
      items?: Array<{
        product?: Id;
        unit?: string;
        baseQuantity?: number;
        condition?: string;
        refundAmount?: number;
      }>;
    }
  >;
}

export interface BuildProductProfitInput {
  start: Date;
  end: Date;
  onlineSales: ProfitOnlineOrder[];
  onlineRefunds: ProfitOnlineOrder[];
  posSales: ProfitPosOrder[];
  posRefunds: ProfitPosOrder[];
  /** Giá vốn hiện tại (đơn vị cơ bản) — chỉ dùng để ƯỚC TÍNH dòng thiếu giá vốn chụp. */
  currentCostOf: (productId: string) => number | undefined;
}

export type CostStatus = 'ACTUAL' | 'PARTIAL_FALLBACK' | 'MISSING' | 'NO_SALES';

export interface ProductProfitRow {
  productId: string;
  sales: number;
  refund: number;
  revenue: number;
  /** Giá vốn từ snapshot lúc bán, đã trừ hàng trả nhập kho. */
  actualCogs: number;
  /** Ước tính theo giá vốn hiện tại cho dòng thiếu snapshot (đã trừ hàng trả). */
  fallbackCogs: number;
  cogs: number;
  grossProfit: number;
  /** % lãi gộp trên doanh thu; null khi doanh thu ≤ 0. */
  grossMargin: number | null;
  saleLines: number;
  fallbackCostLines: number;
  missingCostLines: number;
  costStatus: CostStatus;
  /** true khi mọi dòng bán trong kỳ đều có giá vốn chụp lúc bán. */
  reliable: boolean;
}

const n = (v: unknown): number => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};

function inRange(date: unknown, start: Date, end: Date): boolean {
  if (!date) return false;
  const t = new Date(date as string).getTime();
  return t >= start.getTime() && t <= end.getTime();
}

interface CostAcc {
  actual: number;
  fallback: number;
  saleLines: number;
  fallbackLines: number;
  missingLines: number;
}

export function buildProductProfit(
  input: BuildProductProfitInput,
): ProductProfitRow[] {
  const { start, end, currentCostOf } = input;
  const pidOf = (p: Id) => (p ? String(p) : UNATTRIBUTED_PRODUCT);

  const revenue = buildGoodsRevenueByKey(
    input,
    (product) => pidOf(product),
    UNATTRIBUTED_PRODUCT,
  );

  const costs = new Map<string, CostAcc>();
  const cost = (pid: string): CostAcc => {
    let c = costs.get(pid);
    if (!c) {
      c = {
        actual: 0,
        fallback: 0,
        saleLines: 0,
        fallbackLines: 0,
        missingLines: 0,
      };
      costs.set(pid, c);
    }
    return c;
  };

  /** Giá vốn đơn vị cơ bản của dòng + nguồn. */
  const unitCost = (
    pid: string,
    snapshot: unknown,
  ): { value: number; source: 'actual' | 'fallback' | 'missing' } => {
    if (n(snapshot) > 0) return { value: n(snapshot), source: 'actual' };
    const current = n(currentCostOf(pid));
    if (current > 0) return { value: current, source: 'fallback' };
    return { value: 0, source: 'missing' };
  };

  /** Ghi giá vốn (dấu + khi bán, − khi hàng trả nhập kho). */
  const book = (
    pid: string,
    uc: { value: number; source: string },
    baseQty: number,
    sign: 1 | -1,
    countLine: boolean,
  ) => {
    const c = cost(pid);
    const amount = sign * uc.value * baseQty;
    if (uc.source === 'actual') c.actual += amount;
    else c.fallback += amount;
    if (countLine) {
      c.saleLines += 1;
      if (uc.source === 'fallback') c.fallbackLines += 1;
      if (uc.source === 'missing') c.missingLines += 1;
    }
  };

  // 1. Online bán — theo ngày ghi nhận
  for (const order of input.onlineSales) {
    const at = onlineRecognitionDate(order);
    if (!at || !inRange(at, start, end)) continue;
    for (const it of order.items || []) {
      if (n(it.quantity) <= 0) continue;
      const pid = pidOf(it.product);
      book(pid, unitCost(pid, it.costPrice), n(it.quantity), 1, true);
    }
  }

  // 2. Online hoàn — giá vốn hàng trả theo tỷ lệ tiền hoàn / tổng đơn (như DI-01)
  for (const order of input.onlineRefunds) {
    if (!order.revenueRecognizedAt) continue;
    const total = n(order.total);
    if (total <= 0) continue;
    const cancelled = order.orderStatus === 'CANCELLED';
    for (const refund of order.refundHistory || []) {
      if (!inRange(refund.refundedAt, start, end)) continue;
      const ratio = n(refund.amount) / total;
      for (const it of order.items || []) {
        const qty = cancelled ? n(it.quantity) : n(it.returnedQuantity);
        if (qty <= 0) continue;
        const pid = pidOf(it.product);
        book(pid, unitCost(pid, it.costPrice), qty * ratio, -1, false);
      }
    }
  }

  // 3. POS/Sỉ bán — ngày lập hóa đơn
  for (const order of input.posSales) {
    if (!inRange(order.createdAt, start, end)) continue;
    for (const it of order.items || []) {
      const baseQty =
        n(it.baseQuantity) || n(it.quantity) * (n(it.conversionRatio) || 1);
      if (baseQty <= 0) continue;
      const pid = pidOf(it.product);
      book(pid, unitCost(pid, it.costPrice), baseQty, 1, true);
    }
    // Hóa đơn cũ không có lịch sử hoàn: trừ vào ngày bán như DI-01.
    if (
      n(order.totalRefundedAmount) > 0 &&
      !(order.refundHistory || []).length
    ) {
      for (const it of order.items || []) {
        const qty = n(it.returnedQuantity) * (n(it.conversionRatio) || 1);
        if (qty <= 0) continue;
        const pid = pidOf(it.product);
        book(pid, unitCost(pid, it.costPrice), qty, -1, false);
      }
    }
  }

  // 4. POS/Sỉ hoàn — ngày hoàn, chỉ hàng GOOD nhập lại kho
  for (const order of input.posRefunds) {
    for (const refund of order.refundHistory || []) {
      if (!inRange(refund.refundedAt, start, end)) continue;
      for (const item of refund.items || []) {
        if (item.condition && item.condition !== 'GOOD') continue;
        const pid = pidOf(item.product);
        const lines = (order.items || []).filter(
          (l) => pidOf(l.product) === pid,
        );
        const line =
          lines.find(
            (l) =>
              item.unit &&
              l.unit &&
              l.unit.toLowerCase() === item.unit.toLowerCase(),
          ) ?? lines[0];
        book(
          pid,
          unitCost(pid, line?.costPrice),
          n(item.baseQuantity),
          -1,
          false,
        );
      }
    }
  }

  const ids = new Set<string>([...revenue.keys(), ...costs.keys()]);
  const rows: ProductProfitRow[] = [];
  for (const productId of ids) {
    const r = revenue.get(productId) || { sales: 0, refund: 0 };
    const c = costs.get(productId) || {
      actual: 0,
      fallback: 0,
      saleLines: 0,
      fallbackLines: 0,
      missingLines: 0,
    };
    const rev = r.sales - r.refund;
    const actualCogs = Math.round(c.actual);
    const fallbackCogs = Math.round(c.fallback);
    const cogs = actualCogs + fallbackCogs;
    const grossProfit = rev - cogs;
    const costStatus: CostStatus =
      c.saleLines === 0
        ? 'NO_SALES'
        : c.missingLines > 0
          ? 'MISSING'
          : c.fallbackLines > 0
            ? 'PARTIAL_FALLBACK'
            : 'ACTUAL';
    rows.push({
      productId,
      sales: r.sales,
      refund: r.refund,
      revenue: rev,
      actualCogs,
      fallbackCogs,
      cogs,
      grossProfit,
      grossMargin:
        rev > 0 ? Math.round((grossProfit / rev) * 10000) / 100 : null,
      saleLines: c.saleLines,
      fallbackCostLines: c.fallbackLines,
      missingCostLines: c.missingLines,
      costStatus,
      reliable: costStatus === 'ACTUAL',
    });
  }
  return rows.sort(
    (a, b) => b.revenue - a.revenue || a.productId.localeCompare(b.productId),
  );
}

export const PRODUCT_PROFIT_DEFINITION =
  'Lợi nhuận gộp theo sản phẩm theo định nghĩa DI-01: doanh thu tiền hàng (không gồm phí ship) phân bổ theo dòng, hoàn tiền trừ vào ngày hoàn; giá vốn = giá vốn chụp lúc bán × SL cơ bản, hàng trả nhập lại kho giảm giá vốn vào ngày hoàn. Dòng thiếu giá vốn chụp được ước tính bằng giá vốn hiện tại (fallbackCogs) và đánh dấu costStatus.';

export const PRODUCT_PROFIT_LIMITATIONS = [
  'Chỉ sản phẩm có costStatus = ACTUAL (reliable = true) mới đủ căn cứ cho KPI/hoa hồng. PARTIAL_FALLBACK dùng giá vốn hiện tại thay cho giá vốn lúc bán; MISSING có dòng giá vốn = 0 nên lãi gộp bị thổi phồng.',
  'Hoàn tiền online không có chi tiết theo dòng: doanh thu hoàn phân bổ theo giá trị hàng đã trả; giá vốn hàng trả theo tỷ lệ tiền hoàn / tổng đơn (như DI-01).',
  'Hàng trả trong kỳ của đơn bán ở kỳ trước làm giảm doanh thu và giá vốn của kỳ này (trừ vào ngày hoàn), nên lãi gộp một sản phẩm có thể âm trong kỳ.',
];
