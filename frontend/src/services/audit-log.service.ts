import api from '@/utils/api'
import type { AuditActorOption, AuditLogEntry, AuditLogPage, AuditLogQuery } from '@/types/audit-log'

// Màn lịch sử tự hiện lỗi (kèm nút Thử lại) nên bỏ toast chung; 401 vẫn được interceptor xử lý.
const quiet = { skipGlobalErrorHandler: true }

export interface Page<T> {
  data: T[]
  total: number
  page: number
  limit: number
  totalPages: number
}

type Envelope = { data?: unknown; meta?: Record<string, unknown> | null } & Record<string, unknown>

/**
 * Danh sách phân trang: TransformInterceptor của backend chuyển `total/page/limit` vào `meta`.
 * Nhận cả dạng `{ data, meta }` lẫn `{ data, total, page, limit }`.
 */
export function toPage<T>(res: unknown, fallbackLimit: number): Page<T> {
  const env = (res ?? {}) as Envelope
  if (Array.isArray(env.data)) {
    const meta = (env.meta ?? env) as Record<string, unknown>
    const limit = Number(meta.limit ?? fallbackLimit) || fallbackLimit
    const total = Number(meta.total ?? env.data.length) || 0
    return {
      data: env.data as T[],
      total,
      page: Number(meta.page ?? 1) || 1,
      limit,
      totalPages: Number(meta.totalPages ?? Math.ceil(total / limit)) || 0,
    }
  }
  const inner = (env.data ?? {}) as Envelope
  if (Array.isArray(inner.data)) return toPage<T>(inner, fallbackLimit)
  return { data: [], total: 0, page: 1, limit: fallbackLimit, totalPages: 0 }
}

function toArray<T>(res: unknown): T[] {
  if (Array.isArray(res)) return res as T[]
  const data = (res as Envelope | null)?.data
  return Array.isArray(data) ? (data as T[]) : []
}

function cleanParams(query: object): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {}
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== null && v !== '' && v !== false) out[k] = v as string | number | boolean
  }
  return out
}

/** Thông báo lỗi dễ hiểu cho màn lịch sử (403 = không có quyền xem loại này). */
export function auditErrorMessage(err: unknown, fallback = 'Không tải được lịch sử. Vui lòng thử lại.'): string {
  const e = (err ?? {}) as { statusCode?: number; status?: number; message?: unknown; response?: { status?: number } }
  const status = e.statusCode ?? e.status ?? e.response?.status
  if (status === 403) return 'Bạn không có quyền xem lịch sử này.'
  if (typeof e.message === 'string' && e.message.trim()) return e.message
  return fallback
}

/** Một dòng sổ kho (GET /inventory/transactions) — đã populate product và createdBy. */
export interface LedgerRow {
  _id: string
  type: string
  change: number
  stockBefore: number
  stockAfter: number
  note?: string
  reference?: string
  createdBy?: { _id?: string; fullName?: string } | string | null
  createdAt: string
}

export const auditLogService = {
  list(query: AuditLogQuery): Promise<AuditLogPage> {
    const limit = query.limit ?? 20
    return api
      .get('/audit-logs', { params: cleanParams({ ...query, limit }), ...quiet })
      .then((r) => toPage<AuditLogEntry>(r, limit))
  },
  actors(): Promise<AuditActorOption[]> {
    return api.get('/audit-logs/actors', quiet).then((r) => toArray<AuditActorOption>(r))
  },
  /** Sổ kho của một sản phẩm: có cả biến động trước ngày bật nhật ký và bán hàng POS/online. */
  ledger(productId: string, page: number, limit: number): Promise<Page<LedgerRow>> {
    // Cùng endpoint với inventoryService.getTransactions, nhưng bỏ toast chung (drawer tự báo lỗi).
    return api
      .get('/inventory/transactions', { params: { productId, page, limit }, ...quiet })
      .then((r) => toPage<LedgerRow>(r, limit))
  },
}
