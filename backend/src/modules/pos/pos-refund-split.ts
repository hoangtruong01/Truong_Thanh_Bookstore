import { PaymentMethod } from '../../common/enums';
import { CashAccountType } from '../finance/schemas/cash-account.schema';

export interface PosRefundSplitInput {
  totalRefundAmount: number;
  debtReliefAmount?: number;
  cashRefundAmount?: number;
  refundAccountType?: string;
}

export interface PosRefundSplit {
  /** Tiền chi ra từ két thu ngân (ảnh hưởng tiền mặt cuối ca) */
  cash: number;
  /** Tiền hoàn qua quỹ khác (ngân hàng, quỹ nhỏ...) */
  transfer: number;
  /** Phần hàng trả được trừ vào công nợ khách, không chi tiền */
  debtRelief: number;
}

/**
 * DI-08: Tách một lần hoàn POS thành tiền két / quỹ khác / trừ công nợ cho báo cáo ca.
 *
 * - Bản ghi hoàn từ 17/12/2026 có `cashRefundAmount` (+ `debtReliefAmount`,
 *   `refundAccountType`): dùng đúng số đã ghi. Chỉ sổ quỹ loại CASH_DRAWER mới
 *   trừ vào tiền két.
 * - Bản ghi cũ: giữ cách tính trước đây (theo phương thức thanh toán của đơn gốc)
 *   để báo cáo các ca đã chốt không đổi.
 */
export function splitPosRefundForSession(
  orderPaymentMethod: PaymentMethod | string | undefined,
  record: PosRefundSplitInput,
): PosRefundSplit {
  const byOrderMethod = (amount: number): PosRefundSplit =>
    orderPaymentMethod === PaymentMethod.CASH
      ? { cash: amount, transfer: 0, debtRelief: 0 }
      : { cash: 0, transfer: amount, debtRelief: 0 };

  if (
    record.cashRefundAmount === undefined ||
    record.cashRefundAmount === null
  ) {
    return byOrderMethod(Number(record.totalRefundAmount) || 0);
  }

  const paid = Math.max(0, Number(record.cashRefundAmount) || 0);
  const debtRelief = Math.max(0, Number(record.debtReliefAmount) || 0);

  let split: PosRefundSplit;
  if (record.refundAccountType === CashAccountType.CASH_DRAWER) {
    split = { cash: paid, transfer: 0, debtRelief: 0 };
  } else if (record.refundAccountType) {
    split = { cash: 0, transfer: paid, debtRelief: 0 };
  } else {
    // Không lập được phiếu chi (không có sổ quỹ): giữ cách phân loại cũ cho phần tiền
    split = byOrderMethod(paid);
  }
  split.debtRelief = debtRelief;
  return split;
}
