import { computed, ref } from 'vue'
import api from '@/utils/api'
import { useAuthStore } from '@/stores/auth'

/**
 * Dải "Cần xử lý" (mockup role-based-layouts, duyệt 23/12/2026).
 * Chỉ gọi các API người dùng có quyền (không sinh 403), không bật thông báo lỗi toàn cục;
 * mục nào lỗi thì hiện "—" thay vì số sai. Số liệu do backend trả (meta.total), client chỉ đếm.
 */
export type PendingKey =
  | 'pendingOrders'
  | 'returnRequests'
  | 'lowStock'
  | 'overdueCustomers'
  | 'attendanceToReview'
  | 'requestsToReview'

export interface PendingItem {
  key: PendingKey
  label: string
  /** null = chưa tải được */
  count: number | null
  to: string
  tone: 'amber' | 'red' | 'slate'
  hint: string
}

const QUIET = { skipGlobalToast: true }

function totalOf(res: any): number {
  const body = res?.data ?? res
  const total = body?.meta?.total ?? body?.total
  if (typeof total === 'number') return total
  const data = body?.data ?? body
  return Array.isArray(data) ? data.length : 0
}

async function count(url: string, params: Record<string, unknown>): Promise<number> {
  const res = await api.get(url, { params: { ...params, page: 1, limit: 1 }, ...QUIET } as any)
  return totalOf(res)
}

export function usePendingWork() {
  const auth = useAuthStore()
  const counts = ref<Partial<Record<PendingKey, number | null>>>({})
  const loading = ref(false)

  const isAdmin = computed(() => auth.user?.role === 'ADMIN' || auth.user?.role === 'SUPER_ADMIN')
  const can = (perm: string) => isAdmin.value || (auth.user?.permissions || []).includes(perm)

  /** Các mục người dùng được thấy, theo thứ tự hiển thị. */
  const allowed = computed<PendingKey[]>(() => {
    const keys: PendingKey[] = []
    if (can('MANAGE_ORDERS')) keys.push('pendingOrders', 'returnRequests')
    if (can('MANAGE_INVENTORY')) keys.push('lowStock')
    if (can('MANAGE_FINANCE') || can('VIEW_REPORTS')) keys.push('overdueCustomers')
    if (isAdmin.value) keys.push('attendanceToReview', 'requestsToReview')
    return keys
  })

  const loaders: Record<PendingKey, () => Promise<number>> = {
    pendingOrders: () => count('/orders', { status: 'PENDING' }),
    returnRequests: () => count('/orders', { status: 'RETURN_REQUESTED' }),
    lowStock: async () => {
      const res: any = await api.get('/inventory/low-stock', QUIET as any)
      const data = res?.data?.data ?? res?.data
      return Array.isArray(data) ? data.length : 0
    },
    overdueCustomers: async () => {
      const res: any = await api.get('/finance/reports/aging', QUIET as any)
      const items: Array<{ customerId?: string; bucket?: string }> = (res?.data?.data ?? res?.data)?.items ?? []
      return new Set(items.filter((i) => i.bucket && i.bucket !== 'CURRENT').map((i) => String(i.customerId))).size
    },
    attendanceToReview: async () => {
      const [records, adjustments] = await Promise.all([
        count('/workforce/attendance', { status: 'SUBMITTED' }),
        count('/workforce/attendance/adjustments', { status: 'REQUESTED' }),
      ])
      return records + adjustments
    },
    requestsToReview: async () => {
      const [leave, overtime] = await Promise.all([
        count('/workforce/requests/leave', { status: 'REQUESTED' }),
        count('/workforce/requests/overtime', { status: 'REQUESTED' }),
      ])
      return leave + overtime
    },
  }

  async function refresh(): Promise<void> {
    loading.value = true
    const keys = allowed.value
    const results = await Promise.allSettled(keys.map((k) => loaders[k]()))
    const next: Partial<Record<PendingKey, number | null>> = {}
    keys.forEach((k, i) => {
      const r = results[i]
      next[k] = r.status === 'fulfilled' ? r.value : null
    })
    counts.value = next
    loading.value = false
  }

  const META: Record<PendingKey, Omit<PendingItem, 'key' | 'count'>> = {
    pendingOrders: { label: 'Đơn chờ xác nhận', to: '/admin/orders', tone: 'amber', hint: 'Đơn mới cần xác nhận' },
    returnRequests: { label: 'Yêu cầu trả hàng', to: '/admin/orders', tone: 'amber', hint: 'Khách gửi yêu cầu trả' },
    lowStock: { label: 'Sắp hết hàng', to: '/admin/inventory', tone: 'red', hint: 'Tồn dưới mức tối thiểu' },
    overdueCustomers: { label: 'Khách nợ quá hạn', to: '/admin/customers', tone: 'red', hint: 'Số khách có hóa đơn quá hạn' },
    attendanceToReview: { label: 'Chấm công chờ duyệt', to: '/admin/workforce/attendance', tone: 'slate', hint: 'Lượt chấm công 30 ngày gần nhất và yêu cầu điều chỉnh' },
    requestsToReview: { label: 'Đơn nghỉ/tăng ca chờ duyệt', to: '/admin/workforce/requests', tone: 'slate', hint: 'Nghỉ phép và tăng ca' },
  }

  const items = computed<PendingItem[]>(() =>
    allowed.value.map((key) => ({ key, count: counts.value[key] ?? null, ...META[key] })),
  )

  return { items, counts, loading, refresh, allowed }
}

export default usePendingWork
