import type { InjectionKey } from 'vue'

/** Provided by CustomerLayout: opens the account-info (profile) modal. */
export const OPEN_PROFILE_KEY: InjectionKey<() => void> = Symbol('openProfile')

export interface AccountTab {
  key: 'orders' | 'addresses' | 'wishlist' | 'info'
  label: string
  /** Route path; the "Thông tin" tab has none: it opens the profile modal. */
  to?: string
  /** Route names that mark this tab active. */
  routeNames: string[]
}

export const ACCOUNT_TABS: AccountTab[] = [
  { key: 'orders', label: 'Đơn hàng', to: '/my-orders', routeNames: ['MyOrders', 'OrderDetail'] },
  { key: 'addresses', label: 'Địa chỉ', to: '/addresses', routeNames: ['Addresses'] },
  { key: 'wishlist', label: 'Yêu thích', to: '/wishlist', routeNames: ['Wishlist'] },
  { key: 'info', label: 'Thông tin', routeNames: [] },
]
