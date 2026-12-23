/**
 * Hiển thị nhật ký thao tác (AUDIT-LOG-01): nhãn tiếng Việt, giá trị trước/sau,
 * nhóm theo ngày giờ Việt Nam và gộp sổ kho cũ vào lịch sử tồn kho.
 * Thuần hàm — không gọi API, dễ kiểm thử.
 */
import { customerTypeLabel } from '@/components/admin/debt-reminders/debtReminderUi'
import type { LedgerRow } from '@/services/audit-log.service'
import type { AuditAction, AuditEntityType, AuditLogEntry } from '@/types/audit-log'

export const VN_TZ = 'Asia/Ho_Chi_Minh'

// ─── Loại đối tượng & hành động ───

export const ENTITY_TYPE_LABELS: Record<AuditEntityType, string> = {
  USER: 'Tài khoản',
  CUSTOMER: 'Khách hàng',
  INVENTORY: 'Tồn kho',
  WAREHOUSE: 'Kho hàng',
  STOCK_TRANSFER: 'Chuyển kho',
  STOCK_AUDIT: 'Kiểm kê',
}

/** Thứ tự hiển thị trong bộ lọc. */
export const ENTITY_TYPES: AuditEntityType[] = ['USER', 'CUSTOMER', 'INVENTORY', 'WAREHOUSE', 'STOCK_TRANSFER', 'STOCK_AUDIT']

export type Tone = 'perm' | 'in' | 'out' | 'adj' | 'lock' | 'upd'

/** Màu chip hành động (theo mockup đã duyệt). */
export const TONE_CLASS: Record<Tone, string> = {
  perm: 'bg-violet-50 text-violet-700',
  in: 'bg-emerald-50 text-emerald-700',
  out: 'bg-amber-50 text-amber-700',
  adj: 'bg-blue-50 text-blue-700',
  lock: 'bg-rose-50 text-rose-600',
  upd: 'bg-slate-100 text-slate-700',
}

/** Nhóm dùng cho bộ lọc nhanh trong ngăn lịch sử. */
export type ActionGroup = 'access' | 'status' | 'lifecycle' | 'in' | 'out' | 'adjust' | 'flow' | 'other'

interface ActionMeta {
  label: string
  tone: Tone
  group: ActionGroup
  entityType: AuditEntityType
}

export const ACTION_META: Record<AuditAction, ActionMeta> = {
  USER_CREATE: { label: 'Tạo tài khoản', tone: 'upd', group: 'lifecycle', entityType: 'USER' },
  USER_ROLE_CHANGE: { label: 'Đổi vai trò', tone: 'perm', group: 'access', entityType: 'USER' },
  USER_PERMISSIONS_CHANGE: { label: 'Đổi quyền', tone: 'perm', group: 'access', entityType: 'USER' },
  USER_LOCK: { label: 'Khóa tài khoản', tone: 'lock', group: 'status', entityType: 'USER' },
  USER_UNLOCK: { label: 'Mở khóa tài khoản', tone: 'in', group: 'status', entityType: 'USER' },
  USER_DELETE: { label: 'Xóa tài khoản', tone: 'lock', group: 'lifecycle', entityType: 'USER' },
  CUSTOMER_CRM_UPDATE: { label: 'Cập nhật hồ sơ khách', tone: 'upd', group: 'other', entityType: 'CUSTOMER' },
  CUSTOMER_TIER_EVALUATE: { label: 'Xét lại hạng khách', tone: 'adj', group: 'other', entityType: 'CUSTOMER' },
  STOCK_IMPORT: { label: 'Nhập kho', tone: 'in', group: 'in', entityType: 'INVENTORY' },
  STOCK_EXPORT: { label: 'Xuất kho', tone: 'out', group: 'out', entityType: 'INVENTORY' },
  STOCK_RETURN: { label: 'Khách trả hàng', tone: 'in', group: 'in', entityType: 'INVENTORY' },
  STOCK_DAMAGE: { label: 'Hư hỏng / hao hụt', tone: 'out', group: 'out', entityType: 'INVENTORY' },
  STOCK_ADJUST: { label: 'Điều chỉnh tồn', tone: 'adj', group: 'adjust', entityType: 'INVENTORY' },
  STOCK_OTHER: { label: 'Biến động tồn', tone: 'upd', group: 'adjust', entityType: 'INVENTORY' },
  WAREHOUSE_CREATE: { label: 'Tạo kho', tone: 'upd', group: 'other', entityType: 'WAREHOUSE' },
  WAREHOUSE_UPDATE: { label: 'Sửa thông tin kho', tone: 'upd', group: 'other', entityType: 'WAREHOUSE' },
  TRANSFER_CREATE: { label: 'Tạo phiếu chuyển kho', tone: 'upd', group: 'flow', entityType: 'STOCK_TRANSFER' },
  TRANSFER_APPROVE: { label: 'Duyệt phiếu chuyển kho', tone: 'adj', group: 'flow', entityType: 'STOCK_TRANSFER' },
  TRANSFER_SHIP: { label: 'Xuất hàng đi chuyển kho', tone: 'out', group: 'flow', entityType: 'STOCK_TRANSFER' },
  TRANSFER_RECEIVE: { label: 'Nhận hàng chuyển kho', tone: 'in', group: 'flow', entityType: 'STOCK_TRANSFER' },
  TRANSFER_CANCEL: { label: 'Hủy phiếu chuyển kho', tone: 'lock', group: 'flow', entityType: 'STOCK_TRANSFER' },
  STOCK_AUDIT_CREATE: { label: 'Tạo phiếu kiểm kê', tone: 'upd', group: 'flow', entityType: 'STOCK_AUDIT' },
  STOCK_AUDIT_SUBMIT: { label: 'Gửi kết quả kiểm kê', tone: 'adj', group: 'flow', entityType: 'STOCK_AUDIT' },
  STOCK_AUDIT_APPROVE: { label: 'Duyệt kiểm kê', tone: 'in', group: 'flow', entityType: 'STOCK_AUDIT' },
  STOCK_AUDIT_REJECT: { label: 'Từ chối kiểm kê', tone: 'lock', group: 'flow', entityType: 'STOCK_AUDIT' },
}

export function actionLabel(action: string): string {
  return ACTION_META[action as AuditAction]?.label ?? action
}

/** Hành động thuộc các loại đối tượng cho trước (giữ thứ tự khai báo). */
export function actionsFor(types: AuditEntityType[]): AuditAction[] {
  return (Object.keys(ACTION_META) as AuditAction[]).filter((a) => types.includes(ACTION_META[a].entityType))
}

export interface Segment {
  key: 'all' | ActionGroup
  label: string
}

/** Bộ lọc nhanh trong ngăn lịch sử, theo loại màn. */
export const DRAWER_SEGMENTS: Record<'user' | 'inventory', Segment[]> = {
  user: [
    { key: 'all', label: 'Tất cả' },
    { key: 'access', label: 'Quyền & vai trò' },
    { key: 'status', label: 'Khóa / mở khóa' },
    { key: 'lifecycle', label: 'Tạo / xóa' },
  ],
  inventory: [
    { key: 'all', label: 'Tất cả' },
    { key: 'in', label: 'Nhập' },
    { key: 'out', label: 'Xuất' },
    { key: 'adjust', label: 'Điều chỉnh' },
    { key: 'flow', label: 'Chuyển & kiểm kê' },
  ],
}

// ─── Người xem: loại đối tượng được xem (cùng quy tắc backend) ───

const VIEW_PERMISSIONS: Record<AuditEntityType, string[]> = {
  USER: [],
  CUSTOMER: ['MANAGE_CUSTOMERS'],
  INVENTORY: ['MANAGE_INVENTORY'],
  WAREHOUSE: ['MANAGE_INVENTORY'],
  STOCK_TRANSFER: ['MANAGE_INVENTORY'],
  STOCK_AUDIT: ['MANAGE_INVENTORY'],
}

/** Chỉ để ẩn bớt lựa chọn trên giao diện; backend vẫn là nơi quyết định quyền xem. */
export function viewableEntityTypes(user: { role?: string; permissions?: string[] } | null | undefined): AuditEntityType[] {
  if (!user) return []
  if (user.role === 'ADMIN' || user.role === 'SUPER_ADMIN') return [...ENTITY_TYPES]
  if (user.role !== 'STAFF') return []
  const granted = user.permissions || []
  return ENTITY_TYPES.filter((t) => VIEW_PERMISSIONS[t].some((p) => granted.includes(p)))
}

// ─── Giá trị ───

export const ROLE_LABELS: Record<string, string> = {
  SUPER_ADMIN: 'Super Admin',
  ADMIN: 'Quản trị viên',
  STAFF: 'Nhân viên',
  CUSTOMER: 'Khách hàng',
}

/** Nhãn ngắn cho chip quyền; nhãn đầy đủ giống màn Người dùng & Phân quyền. */
export const PERMISSION_LABELS: Record<string, { short: string; full: string }> = {
  MANAGE_ORDERS: { short: 'Đơn hàng', full: 'Quản lý đơn hàng' },
  MANAGE_CUSTOMERS: { short: 'Khách hàng', full: 'Quản lý khách hàng' },
  POS_ACCESS: { short: 'POS', full: 'Truy cập POS quầy' },
  POS_VIEW_ORDERS: { short: 'POS · xem đơn', full: 'POS - Xem đơn hàng' },
  POS_REFUND: { short: 'POS · hoàn tiền', full: 'POS - Hoàn tiền' },
  POS_VIEW_REPORTS: { short: 'POS · báo cáo', full: 'POS - Xem báo cáo' },
  POS_CANCEL: { short: 'POS · hủy đơn', full: 'POS - Hủy đơn quầy' },
  POS_OVERRIDE_DISCOUNT: { short: 'POS · giảm giá đặc biệt', full: 'POS - Giảm giá đặc biệt' },
  MANAGE_PRODUCTS: { short: 'Sản phẩm', full: 'Quản lý sản phẩm & Combo' },
  MANAGE_PRICING: { short: 'Giá bán', full: 'Quản lý chính sách giá' },
  MANAGE_INVENTORY: { short: 'Kho', full: 'Quản lý kho & Nhập/Xuất' },
  VIEW_REPORTS: { short: 'Báo cáo', full: 'Xem báo cáo doanh thu' },
  MANAGE_FINANCE: { short: 'Tài chính', full: 'Quản lý sổ quỹ & Dòng tiền' },
  VIEW_DOCUMENTS: { short: 'Xem chứng từ', full: 'Xem chứng từ kế toán' },
  MANAGE_DOCUMENTS: { short: 'Quản lý chứng từ', full: 'Quản lý chứng từ kế toán' },
  MANAGE_PROMOTIONS: { short: 'Khuyến mãi', full: 'Quản lý khuyến mãi & Voucher' },
  MANAGE_BANNERS: { short: 'Banner', full: 'Quản lý banner trang chủ' },
  MANAGE_LANDING_PAGES: { short: 'Trang đích', full: 'Quản lý trang đích' },
}

const TIER_LABELS: Record<string, string> = {
  BRONZE: 'Hạng Đồng',
  SILVER: 'Hạng Bạc',
  GOLD: 'Hạng Vàng',
  PLATINUM: 'Bạch Kim',
  VIP: 'Khách VIP',
}

const CARE_PRIORITY_LABELS: Record<string, string> = { HIGH: 'Cao', MEDIUM: 'Trung bình', LOW: 'Thấp' }

const WAREHOUSE_TYPE_LABELS: Record<string, string> = {
  MAIN: 'Kho Tổng',
  STORE: 'Kho Cửa Hàng',
  ONLINE: 'Kho Online',
  QUARANTINE: 'Kho Cách Ly',
  DAMAGED: 'Kho Hàng Lỗi',
}

const TRANSFER_STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Bản nháp',
  APPROVED: 'Đã duyệt',
  IN_TRANSIT: 'Đang vận chuyển',
  COMPLETED: 'Đã nhập kho',
  CANCELLED: 'Đã hủy',
}

const STOCK_AUDIT_STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Đang đếm',
  PENDING_APPROVAL: 'Chờ duyệt',
  APPROVED: 'Đã duyệt',
  REJECTED: 'Đã từ chối',
  CANCELLED: 'Đã hủy',
}

const numberFmt = new Intl.NumberFormat('vi-VN')

export function formatNumber(n: number): string {
  return numberFmt.format(n)
}

export function formatSigned(n: number): string {
  if (n > 0) return `+${formatNumber(n)}`
  if (n < 0) return `−${formatNumber(Math.abs(n))}`
  return '0'
}

export function formatMoney(n: number): string {
  return `${formatNumber(n)} đ`
}

/** Giá trị trước/sau dạng chữ; `null` = trống (chưa có / đã bỏ). */
export function formatAuditValue(field: string, value: unknown, entityType?: AuditEntityType): string | null {
  if (value === null || value === undefined || value === '') return null
  const v = String(value)
  switch (field) {
    case 'role':
      return ROLE_LABELS[v] ?? v
    case 'status':
      if (typeof value === 'boolean') return value ? 'Hoạt động' : 'Đã khóa'
      if (entityType === 'STOCK_TRANSFER') return TRANSFER_STATUS_LABELS[v] ?? v
      if (entityType === 'STOCK_AUDIT') return STOCK_AUDIT_STATUS_LABELS[v] ?? v
      return v
    case 'tier':
      return TIER_LABELS[v] ?? v
    case 'customerType':
      return customerTypeLabel(v)
    case 'carePriority':
      return CARE_PRIORITY_LABELS[v] ?? v
    case 'type':
      return entityType === 'WAREHOUSE' ? (WAREHOUSE_TYPE_LABELS[v] ?? v) : v
    case 'manager':
      return `Mã …${v.slice(-6)}`
  }
  if (typeof value === 'boolean') return value ? 'Có' : 'Không'
  if (typeof value === 'number') return formatNumber(value)
  if (Array.isArray(value)) {
    const parts = value.map((x) => formatAuditValue(field, x, entityType)).filter((x): x is string => x !== null)
    return parts.length ? parts.join(', ') : null
  }
  if (typeof value === 'object') return 'Đã thay đổi'
  return v
}

// ─── Dòng thay đổi ───

export interface PermChip {
  key: string
  label: string
  title: string
}

export type ChangeRow =
  /** before = null: giá trị mới đặt; after = null: đã bỏ. */
  | { kind: 'diff'; label: string; before: string | null; after: string | null }
  | { kind: 'set'; label: string; added: PermChip[]; removed: PermChip[]; kept: PermChip[] }
  | { kind: 'stock'; label: string; before: number; after: number; delta: number }
  | { kind: 'text'; label: string; value: string }

export interface NoteRow {
  label: string
  text: string
}

function permChip(key: string): PermChip {
  const p = PERMISSION_LABELS[key]
  return { key, label: p?.short ?? key, title: p?.full ?? key }
}

function toStringList(value: unknown): string[] {
  return Array.isArray(value) ? value.map(String) : []
}

export function permissionDiff(before: unknown, after: unknown): { added: PermChip[]; removed: PermChip[]; kept: PermChip[] } {
  const b = new Set(toStringList(before))
  const a = new Set(toStringList(after))
  return {
    added: [...a].filter((k) => !b.has(k)).map(permChip),
    removed: [...b].filter((k) => !a.has(k)).map(permChip),
    kept: [...a].filter((k) => b.has(k)).map(permChip),
  }
}

/** Mã chứng từ do người nhập; bỏ khóa chống trùng tự sinh (UUID…) cho đỡ rối. */
export function isReadableReference(ref: unknown): ref is string {
  if (typeof ref !== 'string') return false
  const r = ref.trim()
  if (!r || r.length > 40) return false
  return !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(r)
}

const FIELD_LABELS: Record<string, string> = {
  role: 'Vai trò',
  permissions: 'Quyền',
  status: 'Trạng thái',
  currentStock: 'Tồn',
  tier: 'Hạng',
  customerType: 'Loại khách',
  carePriority: 'Mức ưu tiên chăm sóc',
  creditBlocked: 'Khóa tín dụng',
}

type MetaFormat = 'number' | 'signed' | 'money' | 'signedMoney' | 'bool' | 'text'

/** Thông tin kèm theo được hiển thị (khóa khác bị bỏ qua). */
const META_ROWS: Array<{ key: string; label: string; format: MetaFormat }> = [
  { key: 'importCostPrice', label: 'Giá nhập', format: 'money' },
  { key: 'itemCount', label: 'Số dòng hàng', format: 'number' },
  { key: 'totalItems', label: 'Số mặt hàng', format: 'number' },
  { key: 'totalQty', label: 'Tổng số lượng', format: 'number' },
  { key: 'totalShippedQty', label: 'Đã xuất', format: 'number' },
  { key: 'totalReceivedQty', label: 'Đã nhận', format: 'number' },
  { key: 'totalVariance', label: 'Chênh lệch', format: 'signed' },
  { key: 'totalDiscrepancyQty', label: 'Lệch số lượng', format: 'signed' },
  { key: 'totalDiscrepancyValue', label: 'Lệch giá trị', format: 'signedMoney' },
  { key: 'requiresApproval', label: 'Cần duyệt', format: 'bool' },
  { key: 'spent365d', label: 'Chi tiêu 365 ngày', format: 'money' },
]

function formatMeta(value: unknown, format: MetaFormat): string | null {
  if (value === null || value === undefined || value === '') return null
  if (format === 'bool') return value ? 'Có' : 'Không'
  if (format === 'text') return String(value)
  const n = Number(value)
  if (!Number.isFinite(n)) return null
  if (format === 'number') return formatNumber(n)
  if (format === 'signed') return formatSigned(n)
  if (format === 'money') return formatMoney(n)
  return `${formatSigned(n)} đ`
}

export interface TimelineItem {
  id: string
  /** 'ledger' = dòng sổ kho (không có trong nhật ký: trước ngày bật, hoặc bán hàng POS/online). */
  source: 'audit' | 'ledger'
  at: string
  actorId: string | null
  actorName: string
  actorRole?: string
  label: string
  tone: Tone
  group: ActionGroup
  entityType: AuditEntityType
  entityId: string
  entityLabel?: string
  rows: ChangeRow[]
  notes: NoteRow[]
  ip?: string
  correlationId?: string
  route?: string
}

function stockRow(before: unknown, after: unknown, delta: unknown): ChangeRow | null {
  const b = Number(before)
  const a = Number(after)
  if (!Number.isFinite(b) || !Number.isFinite(a)) return null
  const d = Number(delta)
  return { kind: 'stock', label: 'Tồn', before: b, after: a, delta: Number.isFinite(d) ? d : a - b }
}

export function toTimelineItem(entry: AuditLogEntry): TimelineItem {
  const meta = entry.meta || {}
  const rows: ChangeRow[] = []
  const notes: NoteRow[] = []

  for (const c of entry.changes || []) {
    const label = c.label || FIELD_LABELS[c.field] || c.field
    if (c.field === 'permissions') {
      const diff = permissionDiff(c.before, c.after)
      if (diff.added.length || diff.removed.length) rows.push({ kind: 'set', label, ...diff })
      continue
    }
    if (c.field === 'currentStock') {
      const row = stockRow(c.before, c.after, meta.change)
      if (row) {
        rows.push(row)
        continue
      }
    }
    const before = formatAuditValue(c.field, c.before, entry.entityType)
    const after = formatAuditValue(c.field, c.after, entry.entityType)
    if (before === null && after === null) continue
    rows.push({ kind: 'diff', label, before, after })
  }

  if (meta.from || meta.to) {
    rows.push({ kind: 'text', label: 'Tuyến', value: `${String(meta.from ?? '—')} → ${String(meta.to ?? '—')}` })
  }
  if (isReadableReference(meta.reference)) rows.push({ kind: 'text', label: 'Chứng từ', value: meta.reference })
  for (const m of META_ROWS) {
    const value = formatMeta(meta[m.key], m.format)
    if (value !== null) rows.push({ kind: 'text', label: m.label, value })
  }
  if (meta.notesChanged) rows.push({ kind: 'text', label: 'Ghi chú', value: 'Đã sửa (nội dung không lưu trong lịch sử)' })

  if (typeof meta.reason === 'string' && meta.reason.trim()) notes.push({ label: 'Lý do', text: meta.reason })
  if (typeof meta.note === 'string' && meta.note.trim()) notes.push({ label: 'Ghi chú', text: meta.note })

  const am = ACTION_META[entry.action]
  return {
    id: entry._id,
    source: 'audit',
    at: entry.createdAt,
    actorId: entry.actorId ?? null,
    actorName: entry.actorName || (entry.actorId ? 'Không rõ tên' : 'Hệ thống'),
    actorRole: entry.actorRole,
    label: am?.label ?? entry.action,
    tone: am?.tone ?? 'upd',
    group: am?.group ?? 'other',
    entityType: entry.entityType,
    entityId: entry.entityId,
    entityLabel: entry.entityLabel,
    rows,
    notes,
    ip: entry.ip,
    correlationId: entry.correlationId,
    route: entry.route,
  }
}

// ─── Sổ kho (dữ liệu trước ngày bật nhật ký, bán hàng POS/online) ───

const LEDGER_META: Record<string, { label: string; tone: Tone; group: ActionGroup }> = {
  IMPORT: { label: 'Nhập kho', tone: 'in', group: 'in' },
  SALE: { label: 'Bán hàng / xuất kho', tone: 'out', group: 'out' },
  RETURN: { label: 'Khách trả hàng', tone: 'in', group: 'in' },
  DAMAGE: { label: 'Hư hỏng / hao hụt', tone: 'out', group: 'out' },
  ADJUSTMENT: { label: 'Điều chỉnh tồn', tone: 'adj', group: 'adjust' },
  OPENING_BALANCE: { label: 'Tồn đầu kỳ', tone: 'adj', group: 'adjust' },
  TRANSFER_IN: { label: 'Nhận hàng chuyển kho', tone: 'in', group: 'flow' },
  TRANSFER_OUT: { label: 'Xuất hàng đi chuyển kho', tone: 'out', group: 'flow' },
}

export function ledgerToTimelineItem(row: LedgerRow, productId: string): TimelineItem {
  const by = row.createdBy && typeof row.createdBy === 'object' ? row.createdBy : null
  const lm = LEDGER_META[row.type] ?? { label: 'Biến động tồn', tone: 'upd' as Tone, group: 'adjust' as ActionGroup }
  const rows: ChangeRow[] = []
  const stock = stockRow(row.stockBefore, row.stockAfter, row.change)
  if (stock) rows.push(stock)
  if (isReadableReference(row.reference)) rows.push({ kind: 'text', label: 'Chứng từ', value: row.reference })
  const notes: NoteRow[] = row.note && row.note.trim() ? [{ label: 'Ghi chú', text: row.note }] : []
  return {
    id: `ledger:${row._id}`,
    source: 'ledger',
    at: row.createdAt,
    actorId: by?._id ?? (typeof row.createdBy === 'string' ? row.createdBy : null),
    actorName: by?.fullName || 'Hệ thống',
    label: lm.label,
    tone: lm.tone,
    group: lm.group,
    entityType: 'INVENTORY',
    entityId: productId,
    rows,
    notes,
  }
}

const DUPLICATE_WINDOW_MS = 10_000

function stockOf(item: TimelineItem): { before: number; after: number } | null {
  const row = item.rows.find((r) => r.kind === 'stock')
  return row && row.kind === 'stock' ? { before: row.before, after: row.after } : null
}

/**
 * Gộp nhật ký với sổ kho, mới nhất trước. Biến động ghi qua nhật ký nằm cùng transaction với
 * dòng sổ kho, nên dòng sổ kho trùng (cùng tồn trước/sau, lệch ≤ 10 giây) được bỏ, giữ bản
 * nhật ký vì có thêm IP và màn thao tác.
 */
export function mergeTimeline(auditItems: TimelineItem[], ledgerItems: TimelineItem[]): TimelineItem[] {
  const audited = auditItems
    .filter((i) => i.entityType === 'INVENTORY')
    .map((i) => ({ at: Date.parse(i.at), stock: stockOf(i) }))
    .filter((x): x is { at: number; stock: { before: number; after: number } } => x.stock !== null)
  const isDuplicate = (l: TimelineItem) => {
    const s = stockOf(l)
    if (!s) return false
    const t = Date.parse(l.at)
    return audited.some(
      (a) => a.stock.before === s.before && a.stock.after === s.after && Math.abs(a.at - t) <= DUPLICATE_WINDOW_MS,
    )
  }
  const merged = [...auditItems, ...ledgerItems.filter((l) => !isDuplicate(l))]
  return merged.sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || (a.source === b.source ? 0 : a.source === 'audit' ? -1 : 1))
}

// ─── Ngày giờ (giờ Việt Nam) ───

const dayKeyFmt = new Intl.DateTimeFormat('en-CA', { timeZone: VN_TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
const dateFmt = new Intl.DateTimeFormat('vi-VN', { timeZone: VN_TZ, day: '2-digit', month: '2-digit', year: 'numeric' })
const timeFmt = new Intl.DateTimeFormat('vi-VN', { timeZone: VN_TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const weekdayFmt = new Intl.DateTimeFormat('vi-VN', { timeZone: VN_TZ, weekday: 'long' })

/** YYYY-MM-DD theo giờ Việt Nam. */
export function vnDayKey(at: string | Date): string {
  return dayKeyFmt.format(typeof at === 'string' ? new Date(at) : at)
}

export function formatVnDate(at: string | Date): string {
  return dateFmt.format(typeof at === 'string' ? new Date(at) : at)
}

export function formatVnTime(at: string | Date): string {
  return timeFmt.format(typeof at === 'string' ? new Date(at) : at)
}

function shiftDayKey(key: string, days: number): string {
  const d = new Date(`${key}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

function capitalize(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s
}

export interface DayGroup<T> {
  key: string
  title: string
  date: string
  items: T[]
}

/** Nhóm theo ngày (giờ Việt Nam), giữ thứ tự đầu vào. */
export function groupByDay<T extends { at: string }>(items: T[], now: Date = new Date()): DayGroup<T>[] {
  const today = vnDayKey(now)
  const yesterday = shiftDayKey(today, -1)
  const groups: DayGroup<T>[] = []
  for (const item of items) {
    const key = vnDayKey(item.at)
    let group = groups[groups.length - 1]
    if (!group || group.key !== key) {
      const title = key === today ? 'Hôm nay' : key === yesterday ? 'Hôm qua' : capitalize(weekdayFmt.format(new Date(item.at)))
      group = { key, title, date: formatVnDate(item.at), items: [] }
      groups.push(group)
    }
    group.items.push(item)
  }
  return groups
}

// ─── Người thao tác ───

const AVATAR_TONES = ['bg-teal-700', 'bg-violet-600', 'bg-orange-600', 'bg-blue-600', 'bg-rose-600', 'bg-emerald-700', 'bg-amber-600', 'bg-indigo-600']

/** Chữ cái đầu của tên gọi (từ cuối): "Lê Thu Hà" → "H". */
export function initials(name: string | undefined | null): string {
  const words = (name || '').trim().split(/\s+/).filter(Boolean)
  if (!words.length) return '?'
  return words[words.length - 1].charAt(0).toLocaleUpperCase('vi-VN')
}

export function avatarTone(actorId: string | null | undefined): string {
  if (!actorId) return 'bg-slate-400'
  let h = 0
  for (let i = 0; i < actorId.length; i++) h = (h * 31 + actorId.charCodeAt(i)) >>> 0
  return AVATAR_TONES[h % AVATAR_TONES.length]
}

// ─── Màn thao tác ───

const ROUTE_PAGES: Array<[RegExp, string]> = [
  [/^\/users\b/, 'Người dùng & Phân quyền'],
  [/^\/customers\b/, 'Khách hàng'],
  [/^\/inventory\b/, 'Quản lý kho'],
  [/^\/warehouses\b/, 'Kho & chuyển kho'],
  [/^\/stock-audits\b/, 'Kiểm kê kho'],
  [/^\/goods-receipts\b/, 'Phiếu nhập hàng'],
  [/^\/purchasing\/returns\b/, 'Trả hàng nhà cung cấp'],
  [/^\/data-exchange\b/, 'Nhập dữ liệu từ Excel'],
]

/** "PATCH /api/users/:id/permissions" → "Người dùng & Phân quyền". */
export function routeLabel(route: string | undefined | null): string | null {
  if (!route) return null
  const path = route.replace(/^[A-Z]+\s+/, '').replace(/^\/api(?:\/v\d+)?(?=\/)/, '')
  for (const [re, label] of ROUTE_PAGES) if (re.test(path)) return label
  return route
}
