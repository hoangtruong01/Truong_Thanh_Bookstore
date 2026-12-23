import type { RouteLocationRaw } from 'vue-router'

export type RowActionIcon =
  | 'view'
  | 'edit'
  | 'delete'
  | 'approve'
  | 'reject'
  | 'cancel'
  | 'send'
  | 'receive'
  | 'export'
  | 'print'
  | 'return'
  | 'reply'
  | 'hide'
  | 'show'
  | 'lock'
  | 'unlock'
  | 'role'
  | 'money'
  | 'credit'
  | 'refresh'
  | 'link'
  | 'count'
  | 'order'
  | 'reverse'
  | 'book'
  | 'history'
  | 'more'
  | 'dot'

/**
 * Một thao tác trên dòng của bảng admin.
 * Bố cục do `RowActions.vue` quyết định để mọi trang giống nhau:
 * nút chính có chữ → tối đa 2 nút biểu tượng → menu ⋯ (thao tác nguy hiểm luôn ở cuối menu).
 */
export interface RowAction {
  key: string
  /** Nhãn tiếng Việt; dùng làm chữ nút, aria-label và tooltip. */
  label: string
  icon?: RowActionIcon
  variant?: 'default' | 'primary' | 'success' | 'danger'
  /** Ép vị trí; bỏ trống để tự xếp. */
  placement?: 'primary' | 'inline' | 'menu'
  /** Điều hướng bằng router thay vì gọi hàm. */
  to?: RouteLocationRaw
  onSelect?: () => unknown | Promise<unknown>
  /** Hỏi lại bằng ConfirmModal trước khi chạy `onSelect`. */
  confirm?: { title: string; message: string; confirmText?: string }
  disabled?: boolean
  hidden?: boolean
  title?: string
  dataTest?: string
}
