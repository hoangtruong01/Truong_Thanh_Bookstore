import type { Order } from '@/types'

export const ORDER_PROGRESS_STEPS = ['Đã đặt', 'Đã xác nhận', 'Đang giao', 'Đã giao'] as const

/**
 * Index of the last step the order has reached (0 = Đã đặt … 3 = Đã giao), or null when the
 * order left the normal flow (cancelled, return requested/approved/returned, unknown status):
 * those show only the status pill.
 */
export function getOrderProgressStep(status: Order['orderStatus'] | string | null | undefined): number | null {
  switch (status) {
    case 'PENDING':
      return 0
    case 'CONFIRMED':
    case 'PROCESSING':
      return 1
    case 'SHIPPING':
      return 2
    case 'DELIVERED':
    case 'COMPLETED':
      return 3
    default:
      return null
  }
}
