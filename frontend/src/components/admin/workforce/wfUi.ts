// Display helpers for the workforce screens. Formatting only: every figure
// (minutes, days, status) comes from the backend.
import type { StatusTone } from '@/utils/helpers'
import type { RequestStatus } from '@/types/workforce'

/** Form control style shared by the workforce screens (≥ 44px tap height). */
export const INPUT_CLASS =
  'w-full min-h-11 rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 bg-white outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-50 disabled:text-slate-400'
export const LABEL_CLASS = 'block text-xs font-bold text-slate-700 mb-1'
export const BTN_PRIMARY =
  'inline-flex items-center justify-center gap-2 min-h-11 px-4 whitespace-nowrap rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-200'
export const BTN_SECONDARY =
  'inline-flex items-center justify-center gap-2 min-h-11 px-4 whitespace-nowrap rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-bold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-4 focus-visible:ring-slate-200'
export const CARD_CLASS = 'bg-white border border-slate-200 rounded-3xl shadow-xs'

/** One row of the self-service request lists (leave or overtime). */
export interface MyRequestItem {
  id: string
  title: string
  detail: string
  reason: string
  status: RequestStatus
  review: string
  createdAt: string
}

export interface PillMeta {
  label: string
  tone: StatusTone
}

export const ATTENDANCE_STATUS: Record<string, PillMeta> = {
  OPEN: { label: 'Đang trong ca', tone: 'blue' },
  SUBMITTED: { label: 'Chờ duyệt', tone: 'amber' },
  APPROVED: { label: 'Đã duyệt', tone: 'emerald' },
  REJECTED: { label: 'Từ chối', tone: 'rose' },
  ADJUSTED: { label: 'Đã điều chỉnh', tone: 'indigo' },
}

export const REQUEST_STATUS: Record<string, PillMeta> = {
  REQUESTED: { label: 'Chờ duyệt', tone: 'amber' },
  APPROVED: { label: 'Đã duyệt', tone: 'emerald' },
  REJECTED: { label: 'Từ chối', tone: 'rose' },
  CANCELLED: { label: 'Đã hủy', tone: 'slate' },
}

export const EMPLOYMENT_STATUS: Record<string, PillMeta> = {
  ACTIVE: { label: 'Đang làm việc', tone: 'emerald' },
  ON_LEAVE: { label: 'Tạm nghỉ', tone: 'amber' },
  INACTIVE: { label: 'Ngừng hoạt động', tone: 'slate' },
  TERMINATED: { label: 'Đã nghỉ việc', tone: 'rose' },
}

export const EMPLOYMENT_STATUS_OPTIONS = Object.entries(EMPLOYMENT_STATUS).map(([value, m]) => ({
  value,
  label: m.label,
}))

/**
 * Labels for the default leave codes. The list of valid codes is NOT defined here:
 * it comes from the backend (WF_LEAVE_TYPES, keys of the leave summary). Unknown
 * codes are shown as-is.
 */
const LEAVE_TYPE_LABELS: Record<string, string> = {
  ANNUAL: 'Nghỉ phép năm',
  SICK: 'Nghỉ ốm',
  UNPAID: 'Nghỉ không lương',
  OTHER: 'Nghỉ khác',
}

export function leaveTypeLabel(code: string | null | undefined): string {
  if (!code) return '—'
  return LEAVE_TYPE_LABELS[code] ?? code
}

export function halfDayLabel(h: string | null | undefined): string {
  if (h === 'AM') return 'Buổi sáng'
  if (h === 'PM') return 'Buổi chiều'
  return 'Cả ngày'
}

export function timingLabel(t: string | null | undefined): string {
  if (t === 'PRE') return 'Đăng ký trước'
  if (t === 'POST') return 'Khai báo sau'
  return '—'
}

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  CREATE: 'Tạo hồ sơ',
  UPDATE: 'Cập nhật hồ sơ',
  CLOCK_IN: 'Vào ca',
  CLOCK_OUT: 'Ra ca',
  MANUAL_CREATE: 'Nhập tay',
  APPROVED: 'Duyệt',
  REJECTED: 'Từ chối',
  ADJUSTED: 'Điều chỉnh giờ',
}

export function auditActionLabel(action: string): string {
  return AUDIT_ACTION_LABELS[action] ?? action
}

// ─── Vietnam time (UTC+7, no DST) ───────────────────────────────────────────

const VN_OFFSET_MS = 7 * 60 * 60 * 1000

/** 'YYYY-MM-DDTHH:mm' in Vietnam time for an ISO instant ('' if invalid). */
export function isoToVnLocal(iso: string | null | undefined): string {
  if (!iso) return ''
  const ms = new Date(iso).getTime()
  if (!Number.isFinite(ms)) return ''
  return new Date(ms + VN_OFFSET_MS).toISOString().slice(0, 16)
}

/** Vietnam calendar date 'YYYY-MM-DD' of an ISO instant. */
export function vnDateOf(iso: string | null | undefined): string {
  return isoToVnLocal(iso).slice(0, 10)
}

/** `<input type="datetime-local">` value (Vietnam wall clock) → instant with explicit +07:00. */
export function vnLocalToInstant(local: string): string {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) return ''
  return `${local}:00+07:00`
}

export function formatTime(iso: string | null | undefined): string {
  const v = isoToVnLocal(iso)
  return v ? v.slice(11, 16) : '—'
}

export function formatDay(day: string | null | undefined): string {
  if (!day || !/^\d{4}-\d{2}-\d{2}/.test(day)) return '—'
  const [y, m, d] = day.slice(0, 10).split('-')
  return `${d}/${m}/${y}`
}

export function formatDayShort(day: string | null | undefined): string {
  if (!day || !/^\d{4}-\d{2}-\d{2}/.test(day)) return '—'
  const [, m, d] = day.slice(0, 10).split('-')
  return `${d}/${m}`
}

const WEEKDAYS = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']
export function weekdayOf(day: string): string {
  const t = Date.parse(`${day}T00:00:00Z`)
  return Number.isFinite(t) ? WEEKDAYS[new Date(t).getUTCDay()] : ''
}

export function formatDateTime(iso: string | null | undefined): string {
  const v = isoToVnLocal(iso)
  if (!v) return '—'
  return `${formatDay(v.slice(0, 10))} ${v.slice(11, 16)}`
}

/** Leave span for display: '28/12/2026', '28/12 – 30/12/2026', plus half-day. */
export function formatLeaveSpan(fromDate: string, toDate: string, halfDay?: string | null): string {
  const span = fromDate === toDate ? formatDay(fromDate) : `${formatDayShort(fromDate)} – ${formatDay(toDate)}`
  return `${span} · ${halfDayLabel(halfDay)}`
}

export function formatMinutes(min: number | null | undefined): string {
  if (min === null || min === undefined || !Number.isFinite(min)) return '—'
  const sign = min < 0 ? '-' : ''
  const abs = Math.abs(Math.trunc(min))
  const h = Math.floor(abs / 60)
  const m = abs % 60
  if (!h) return `${sign}${m} phút`
  return m ? `${sign}${h} giờ ${m} phút` : `${sign}${h} giờ`
}

export function formatDays(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—'
  return `${String(n).replace('.', ',')} ngày`
}

/** First and last calendar date of 'YYYY-MM'. */
export function monthRange(period: string): { from: string; to: string } {
  const [y, m] = period.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return { from: `${period}-01`, to: `${period}-${String(last).padStart(2, '0')}` }
}

/** 'YYYY-MM-DD' shifted by n calendar days (pure date math, no time zone). */
export function addDays(day: string, n: number): string {
  const t = Date.parse(`${day}T00:00:00Z`)
  if (!Number.isFinite(t)) return day
  return new Date(t + n * 86_400_000).toISOString().slice(0, 10)
}

/**
 * Today in Vietnam, preferring the server time of a response. The browser clock is
 * only a fallback for form defaults; the backend validates every date.
 */
export function vnToday(serverTime?: string | null): string {
  return vnDateOf(serverTime || new Date().toISOString())
}

export function shortId(id: string | null | undefined): string {
  return id ? `…${String(id).slice(-6)}` : '—'
}

/** Reason rule shared by every write endpoint: 3–500 characters, not blank. */
export function reasonError(reason: string): string {
  const r = reason.trim()
  if (!r) return 'Vui lòng nhập lý do'
  if (r.length < 3) return 'Lý do tối thiểu 3 ký tự'
  if (r.length > 500) return 'Lý do tối đa 500 ký tự'
  return ''
}

/** Id of a reference that may be a plain id or a populated document. */
export function idOf(ref: unknown): string {
  if (!ref) return ''
  if (typeof ref === 'string') return ref
  if (typeof ref === 'object' && '_id' in ref) return String((ref as { _id: unknown })._id)
  return ''
}
