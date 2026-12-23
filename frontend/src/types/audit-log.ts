/**
 * Nhật ký thao tác (AUDIT-LOG-01) — hợp đồng với GET /audit-logs và GET /audit-logs/actors.
 * Backend chỉ ghi thêm, không sửa/xoá; quyền xem do backend quyết định.
 */

export type AuditEntityType = 'USER' | 'CUSTOMER' | 'INVENTORY' | 'WAREHOUSE' | 'STOCK_TRANSFER' | 'STOCK_AUDIT'

export type AuditAction =
  | 'USER_CREATE'
  | 'USER_ROLE_CHANGE'
  | 'USER_PERMISSIONS_CHANGE'
  | 'USER_LOCK'
  | 'USER_UNLOCK'
  | 'USER_DELETE'
  | 'CUSTOMER_CRM_UPDATE'
  | 'CUSTOMER_TIER_EVALUATE'
  | 'STOCK_IMPORT'
  | 'STOCK_EXPORT'
  | 'STOCK_RETURN'
  | 'STOCK_DAMAGE'
  | 'STOCK_ADJUST'
  | 'STOCK_OTHER'
  | 'WAREHOUSE_CREATE'
  | 'WAREHOUSE_UPDATE'
  | 'TRANSFER_CREATE'
  | 'TRANSFER_APPROVE'
  | 'TRANSFER_SHIP'
  | 'TRANSFER_RECEIVE'
  | 'TRANSFER_CANCEL'
  | 'STOCK_AUDIT_CREATE'
  | 'STOCK_AUDIT_SUBMIT'
  | 'STOCK_AUDIT_APPROVE'
  | 'STOCK_AUDIT_REJECT'

export interface AuditChange {
  field: string
  label?: string
  before?: unknown
  after?: unknown
}

export interface AuditLogEntry {
  _id: string
  actorId: string | null
  actorName?: string
  actorRole?: string
  entityType: AuditEntityType
  entityId: string
  entityLabel?: string
  action: AuditAction
  changes: AuditChange[]
  meta?: Record<string, unknown> | null
  refs?: string[]
  ip?: string
  correlationId?: string
  route?: string
  createdAt: string
}

export interface AuditLogQuery {
  entityType?: AuditEntityType
  entityId?: string
  includeRelated?: boolean
  actorId?: string
  action?: AuditAction
  /** YYYY-MM-DD theo giờ Việt Nam. */
  from?: string
  /** YYYY-MM-DD theo giờ Việt Nam. */
  to?: string
  page?: number
  limit?: number
}

export interface AuditLogPage {
  data: AuditLogEntry[]
  total: number
  page: number
  limit: number
  totalPages: number
}

export interface AuditActorOption {
  id: string
  name: string
  role?: string
}
