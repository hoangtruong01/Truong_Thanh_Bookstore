import { StaffPermission, UserRole } from '../../common/enums';

/**
 * AUDIT-LOG-01: loại đối tượng được ghi nhật ký thao tác (đợt 1: user + kho).
 */
export enum AuditEntityType {
  USER = 'USER',
  CUSTOMER = 'CUSTOMER',
  INVENTORY = 'INVENTORY',
  WAREHOUSE = 'WAREHOUSE',
  STOCK_TRANSFER = 'STOCK_TRANSFER',
  STOCK_AUDIT = 'STOCK_AUDIT',
}

export enum AuditAction {
  // Tài khoản
  USER_CREATE = 'USER_CREATE',
  USER_ROLE_CHANGE = 'USER_ROLE_CHANGE',
  USER_PERMISSIONS_CHANGE = 'USER_PERMISSIONS_CHANGE',
  USER_LOCK = 'USER_LOCK',
  USER_UNLOCK = 'USER_UNLOCK',
  USER_DELETE = 'USER_DELETE',
  // Khách hàng
  CUSTOMER_CRM_UPDATE = 'CUSTOMER_CRM_UPDATE',
  CUSTOMER_TIER_EVALUATE = 'CUSTOMER_TIER_EVALUATE',
  // Tồn kho
  STOCK_IMPORT = 'STOCK_IMPORT',
  STOCK_EXPORT = 'STOCK_EXPORT',
  STOCK_RETURN = 'STOCK_RETURN',
  STOCK_DAMAGE = 'STOCK_DAMAGE',
  STOCK_ADJUST = 'STOCK_ADJUST',
  STOCK_OTHER = 'STOCK_OTHER',
  // Kho
  WAREHOUSE_CREATE = 'WAREHOUSE_CREATE',
  WAREHOUSE_UPDATE = 'WAREHOUSE_UPDATE',
  // Chuyển kho
  TRANSFER_CREATE = 'TRANSFER_CREATE',
  TRANSFER_APPROVE = 'TRANSFER_APPROVE',
  TRANSFER_SHIP = 'TRANSFER_SHIP',
  TRANSFER_RECEIVE = 'TRANSFER_RECEIVE',
  TRANSFER_CANCEL = 'TRANSFER_CANCEL',
  // Kiểm kê
  STOCK_AUDIT_CREATE = 'STOCK_AUDIT_CREATE',
  STOCK_AUDIT_SUBMIT = 'STOCK_AUDIT_SUBMIT',
  STOCK_AUDIT_APPROVE = 'STOCK_AUDIT_APPROVE',
  STOCK_AUDIT_REJECT = 'STOCK_AUDIT_REJECT',
}

/**
 * Quyền STAFF cần có để XEM nhật ký của từng loại đối tượng — trùng với quyền
 * thao tác của module gốc. Mảng rỗng = chỉ ADMIN/SUPER_ADMIN.
 */
export const AUDIT_VIEW_PERMISSIONS: Record<
  AuditEntityType,
  StaffPermission[]
> = {
  [AuditEntityType.USER]: [],
  [AuditEntityType.CUSTOMER]: [StaffPermission.MANAGE_CUSTOMERS],
  [AuditEntityType.INVENTORY]: [StaffPermission.MANAGE_INVENTORY],
  [AuditEntityType.WAREHOUSE]: [StaffPermission.MANAGE_INVENTORY],
  [AuditEntityType.STOCK_TRANSFER]: [StaffPermission.MANAGE_INVENTORY],
  [AuditEntityType.STOCK_AUDIT]: [StaffPermission.MANAGE_INVENTORY],
};

export interface AuditViewer {
  role?: string;
  permissions?: string[];
}

export function isAdminViewer(viewer: AuditViewer): boolean {
  return viewer.role === UserRole.ADMIN || viewer.role === UserRole.SUPER_ADMIN;
}

/** Các loại đối tượng người xem được phép đọc nhật ký. */
export function viewableEntityTypes(viewer: AuditViewer): AuditEntityType[] {
  const all = Object.values(AuditEntityType);
  if (isAdminViewer(viewer)) return all;
  if (viewer.role !== UserRole.STAFF) return [];
  const granted = viewer.permissions || [];
  return all.filter((type) =>
    AUDIT_VIEW_PERMISSIONS[type].some((p) => granted.includes(p)),
  );
}

export interface AuditActor {
  id?: string;
  name?: string;
  role?: string;
}

export interface AuditChange {
  field: string;
  label?: string;
  before?: unknown;
  after?: unknown;
}

export interface AuditRecordInput {
  entityType: AuditEntityType;
  entityId: string;
  entityLabel?: string;
  action: AuditAction;
  changes?: AuditChange[];
  meta?: Record<string, unknown>;
  /** Id đối tượng liên quan (vd. sản phẩm trong phiếu chuyển kho) để tra lịch sử chéo. */
  refs?: string[];
  /** Ghi đè người thao tác; mặc định lấy từ request hiện tại. */
  actor?: AuditActor;
  /** Id người thao tác khi gọi ngoài request (vd. tham số userId sẵn có). */
  actorId?: string;
}
