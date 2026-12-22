import { getStatusMeta, STATUS_TONE_CLASSES, UNKNOWN_STATUS_CLASSES } from '@/utils/helpers'

/** Nhãn ngắn của phương thức thanh toán cho ô bảng/thẻ (nhãn đầy đủ vẫn ở ngăn chi tiết). */
const SHORT_PAYMENT_METHOD: Record<string, string> = {
  COD: 'COD',
  BANK_TRANSFER: 'Chuyển khoản',
  VNPAY: 'VNPay',
  MOMO: 'MoMo',
  EWALLET: 'Ví điện tử',
  CASH: 'Tiền mặt',
  CREDIT: 'Công nợ',
}

/** Nhãn ngắn của trạng thái thanh toán ("TT" = thanh toán). */
const SHORT_PAYMENT_STATUS: Record<string, string> = {
  UNPAID: 'Chưa TT',
  PENDING: 'Chờ TT',
  PARTIALLY_PAID: 'TT một phần',
  PAID: 'Đã TT',
  FAILED: 'TT lỗi',
  REFUNDED: 'Đã hoàn',
  CANCELLED: 'Hủy TT',
}

export function shortPaymentMethod(method?: string | null): string {
  if (!method) return '—'
  return SHORT_PAYMENT_METHOD[method] || method
}

export interface PaymentPill {
  label: string
  /** Nhãn đầy đủ cho tooltip / trình đọc màn hình. */
  fullLabel: string
  className: string
}

export function paymentPill(status?: string | null): PaymentPill {
  const key = String(status || 'UNPAID').toUpperCase()
  const meta = getStatusMeta(key, 'payment')
  const tone = meta ? STATUS_TONE_CLASSES[meta.tone] : UNKNOWN_STATUS_CLASSES
  return {
    label: SHORT_PAYMENT_STATUS[key] || meta?.label || key,
    fullLabel: meta?.label || key,
    className: tone.badge,
  }
}
