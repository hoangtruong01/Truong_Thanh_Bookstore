import { computed } from 'vue'
import { getActivePinia } from 'pinia'
import { useAuthStore } from '@/stores/auth'
import type { User } from '@/types'

/** Same rule as the router guard / sidebar: ADMIN and SUPER_ADMIN bypass, STAFF needs the permission. */
export function userHasPermission(user: Pick<User, 'role' | 'permissions'> | null | undefined, permission: string): boolean {
  if (!user) return false
  if (user.role === 'ADMIN' || user.role === 'SUPER_ADMIN') return true
  if (user.role === 'STAFF') return (user.permissions || []).includes(permission)
  return false
}

/**
 * UI access for debt reminders (the backend enforces the same rules):
 * - template edit / template preview: ADMIN, SUPER_ADMIN
 * - everything else: MANAGE_FINANCE
 * Works without an active Pinia (components mounted in isolation) by denying access.
 */
export function useDebtReminderAccess() {
  const store = getActivePinia() ? useAuthStore() : null
  const canManageDebts = computed(() => userHasPermission(store?.user, 'MANAGE_FINANCE'))
  const canEditTemplate = computed(() => store?.user?.role === 'ADMIN' || store?.user?.role === 'SUPER_ADMIN')
  return { canManageDebts, canEditTemplate }
}
