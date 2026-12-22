// Shared labels/formatters for the debt reminder screens.
import type { PreviewBlockReason, ReminderItemStatus } from '@/types/debt-reminder'

export const MAX_BATCH_SIZE = 50
export const MAX_CC = 5

export const CUSTOMER_TYPE_OPTIONS: { value: string; label: string }[] = [
  { value: 'SCHOOL', label: 'Trường học' },
  { value: 'CORPORATE', label: 'Công ty / Nhà máy' },
  { value: 'OFFICE', label: 'Văn phòng / Công sở' },
  { value: 'WHOLESALE', label: 'Sỉ' },
  { value: 'RESELLER', label: 'Đại lý' },
  { value: 'RETAIL', label: 'Khách lẻ' },
]

export function customerTypeLabel(type: string | null | undefined): string {
  if (!type) return 'Chưa phân loại'
  return CUSTOMER_TYPE_OPTIONS.find((o) => o.value === type)?.label ?? type
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function isValidEmail(value: string): boolean {
  return EMAIL_RE.test(value.trim())
}

/** Splits "a@x.vn, b@y.vn; c@z.vn" into a trimmed, de-duplicated list. */
export function parseEmailList(text: string): string[] {
  return Array.from(
    new Set(
      text
        .split(/[,;\s]+/)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  )
}

/** Returns an error message, or '' when the list is valid. */
export function validateEmailList(list: string[], max = MAX_CC): string {
  if (list.length > max) return `Tối đa ${max} địa chỉ email.`
  const bad = list.filter((e) => !isValidEmail(e))
  if (bad.length) return `Email không hợp lệ: ${bad.join(', ')}`
  return ''
}

export function blockReasonLabel(reason: PreviewBlockReason | string | null | undefined, cooldownDays?: number | null): string {
  switch (reason) {
    case 'NO_EMAIL':
      return 'Chưa có email nhận công nợ'
    case 'COOLDOWN':
      return typeof cooldownDays === 'number' && cooldownDays > 0 ? `Chờ đủ ${cooldownDays} ngày` : 'Vừa được nhắc gần đây'
    case 'PAID':
      return 'Đã thanh toán hết'
    default:
      return reason ? String(reason) : ''
  }
}

export const ITEM_STATUS_META: Record<ReminderItemStatus, { label: string; cls: string }> = {
  QUEUED: { label: 'Đang chờ gửi', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  SENT: { label: 'Đã gửi', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  FAILED: { label: 'Gửi lỗi', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
}

export function itemStatusMeta(status: string | null | undefined) {
  return ITEM_STATUS_META[status as ReminderItemStatus] ?? { label: status || '—', cls: 'bg-slate-50 text-slate-600 border-slate-200' }
}

/** dd/MM/yyyy in Vietnam time; '' for empty/invalid. */
export function formatDay(date: string | null | undefined): string {
  if (!date) return ''
  const d = new Date(date)
  if (Number.isNaN(d.getTime())) return ''
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(d)
}

/** HH:mm in Vietnam time. */
export function formatClock(date: string | null | undefined): string {
  if (!date) return ''
  const d = new Date(date)
  if (Number.isNaN(d.getTime())) return ''
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(d)
}

/** Plain number with vi-VN grouping (table cells; the column header carries the unit). */
export function formatAmount(value: number | null | undefined): string {
  return new Intl.NumberFormat('vi-VN').format(Number(value) || 0)
}

const DAY_MS = 24 * 60 * 60 * 1000

/** Badge for the earliest due date column: "Quá N ngày" / "Còn N ngày" / "Đến hạn hôm nay". */
export function dueBadge(maxOverdueDays: number, earliestDueDate: string | null | undefined, now = Date.now()) {
  if (maxOverdueDays > 0) {
    return {
      label: `Quá ${maxOverdueDays} ngày`,
      cls: maxOverdueDays >= 10 ? 'bg-rose-50 text-rose-700 border-rose-200' : 'bg-amber-50 text-amber-700 border-amber-200',
    }
  }
  const due = earliestDueDate ? new Date(earliestDueDate).getTime() : NaN
  if (Number.isNaN(due)) return { label: '—', cls: 'bg-slate-50 text-slate-500 border-slate-200' }
  const days = Math.ceil((due - now) / DAY_MS)
  if (days <= 0) return { label: 'Đến hạn hôm nay', cls: 'bg-amber-50 text-amber-700 border-amber-200' }
  return { label: `Còn ${days} ngày`, cls: 'bg-slate-100 text-slate-600 border-slate-200' }
}
