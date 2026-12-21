/**
 * DI-05 / DI-06: hàm thuần cho đề xuất nhập hàng.
 * Mọi số lượng trả về theo ĐƠN VỊ CƠ BẢN của sản phẩm (cùng đơn vị với tồn kho).
 */

export interface ReorderPoItemLike {
  conversionRatio?: number;
  orderedQuantity?: number;
  /** Số lượng đặt theo đơn vị cơ bản (orderedQuantity × conversionRatio). */
  baseQuantity?: number;
  /** Đã nhận, lưu theo đơn vị cơ bản (xem goods-receipts.service). */
  receivedQuantity?: number;
}

/**
 * DI-06: hàng còn đang về của một dòng PO, theo đơn vị cơ bản.
 * `receivedQuantity` đã ở đơn vị cơ bản nên KHÔNG nhân conversionRatio lần nữa.
 * PO cũ không có `baseQuantity` thì suy ra từ orderedQuantity × conversionRatio.
 */
export function pendingPoBaseQuantity(item: ReorderPoItemLike): number {
  const ratio =
    item.conversionRatio && item.conversionRatio > 0 ? item.conversionRatio : 1;
  const ordered =
    item.baseQuantity && item.baseQuantity > 0
      ? item.baseQuantity
      : (item.orderedQuantity || 0) * ratio;
  return Math.max(0, ordered - (item.receivedQuantity || 0));
}

export interface PosLineLike {
  quantity?: number;
  baseQuantity?: number;
  conversionRatio?: number;
  /** POS: lưu theo đơn vị bán của dòng (xem pos.service returnedQuantity). */
  returnedQuantity?: number;
}

/** DI-05: số lượng bán ròng (đã trừ hàng trả) của một dòng POS, theo đơn vị cơ bản. */
export function posLineNetBaseQuantity(line: PosLineLike): number {
  const qty = line.quantity || 0;
  if (qty <= 0) return 0;
  const ratio =
    line.conversionRatio && line.conversionRatio > 0
      ? line.conversionRatio
      : line.baseQuantity && line.baseQuantity > 0
        ? line.baseQuantity / qty
        : 1;
  const net = Math.max(0, qty - (line.returnedQuantity || 0));
  return net * ratio;
}

export interface OnlineLineLike {
  quantity?: number;
  returnedQuantity?: number;
}

/** DI-05: số lượng bán ròng của một dòng đơn online (đơn vị cơ bản). */
export function onlineLineNetQuantity(line: OnlineLineLike): number {
  return Math.max(0, (line.quantity || 0) - (line.returnedQuantity || 0));
}

export interface SalesWindows {
  sales7d: Map<string, number>;
  sales30d: Map<string, number>;
  sales90d: Map<string, number>;
}

export function createSalesWindows(): SalesWindows {
  return { sales7d: new Map(), sales30d: new Map(), sales90d: new Map() };
}

/** Cộng `qty` vào các cửa sổ 7/30/90 ngày theo thời điểm ghi nhận. */
export function addToSalesWindows(
  windows: SalesWindows,
  productId: string,
  qty: number,
  at: Date,
  cutoffs: { d7: Date; d30: Date; d90: Date },
): void {
  if (!productId || qty <= 0) return;
  const t = at.getTime();
  if (t < cutoffs.d90.getTime()) return;
  const add = (m: Map<string, number>) =>
    m.set(productId, (m.get(productId) || 0) + qty);
  add(windows.sales90d);
  if (t >= cutoffs.d30.getTime()) add(windows.sales30d);
  if (t >= cutoffs.d7.getTime()) add(windows.sales7d);
}
