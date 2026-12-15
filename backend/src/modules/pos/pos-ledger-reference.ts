/**
 * DI-03: Sinh mã tham chiếu sổ kho (InventoryTransaction.reference) cho POS.
 *
 * Sổ kho có unique index (reference, product, type) để chống ghi trùng khi retry.
 * Trước đây POS dùng nguyên invoiceCode cho mọi dòng, nên:
 *  - bán cùng một sản phẩm ở hai đơn vị tính (vd. 1 hộp + 3 cái) trong một hóa đơn, hoặc
 *  - hoàn trả cùng một sản phẩm ở đợt thứ hai
 * đều vi phạm unique index và làm hủy toàn bộ giao dịch.
 *
 * Quy tắc mới (tương thích ngược, không cần migrate dữ liệu cũ):
 *  - Dòng đầu tiên của mỗi (sản phẩm, loại) giữ nguyên `base`.
 *  - Dòng lặp lại trong cùng chứng từ nhận hậu tố `-L2`, `-L3`, ...
 * Gọi lại với cùng thứ tự dòng luôn cho cùng kết quả (deterministic), nên retry
 * của cùng một chứng từ vẫn được unique index chặn đúng như trước.
 */
export class PosLedgerReferenceAllocator {
  private readonly counts = new Map<string, number>();

  constructor(private readonly base: string) {}

  next(productId: string, type: string): string {
    const key = `${productId}|${type}`;
    const seen = (this.counts.get(key) ?? 0) + 1;
    this.counts.set(key, seen);
    return seen === 1 ? this.base : `${this.base}-L${seen}`;
  }
}

/** Mã tham chiếu gốc cho một đợt hoàn trả POS: mỗi đợt có không gian riêng. */
export function posRefundLedgerBase(
  invoiceCode: string,
  refundId: string,
): string {
  return `${invoiceCode}-${refundId}`;
}
