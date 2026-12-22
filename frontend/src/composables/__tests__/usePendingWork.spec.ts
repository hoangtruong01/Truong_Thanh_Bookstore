import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useAuthStore } from '@/stores/auth'
import { usePendingWork } from '@/composables/usePendingWork'
import api from '@/utils/api'

vi.mock('@/utils/api', () => ({ default: { get: vi.fn() } }))

const get = vi.mocked(api.get)

function asUser(role: string, permissions: string[] = []) {
  setActivePinia(createPinia())
  useAuthStore().user = { id: 'u', role, permissions } as any
}

describe('usePendingWork', () => {
  beforeEach(() => get.mockReset())

  it('staff with MANAGE_ORDERS only: counts orders, never calls inventory/finance/workforce', async () => {
    asUser('STAFF', ['MANAGE_ORDERS'])
    get.mockImplementation((url: string, cfg: any) =>
      Promise.resolve({ data: { data: [], meta: { total: cfg?.params?.status === 'PENDING' ? 3 : 0 } } }) as any,
    )
    const w = usePendingWork()
    await w.refresh()
    expect(w.items.value.map((i) => i.key)).toEqual(['pendingOrders', 'returnRequests'])
    expect(w.counts.value.pendingOrders).toBe(3)
    const urls = get.mock.calls.map((c) => c[0])
    expect(urls.every((u) => u === '/orders')).toBe(true)
    // no global error toast for these background counts
    expect(get.mock.calls.every((c: any[]) => c[1].skipGlobalToast === true)).toBe(true)
  })

  it('admin sees all items; overdue counts distinct customers with overdue buckets', async () => {
    asUser('ADMIN')
    get.mockImplementation((url: string) => {
      if (url === '/finance/reports/aging') {
        return Promise.resolve({
          data: {
            data: {
              items: [
                { customerId: 'a', bucket: 'OVERDUE_1_30' },
                { customerId: 'a', bucket: 'OVERDUE_31_60' },
                { customerId: 'b', bucket: 'CURRENT' },
                { customerId: 'c', bucket: 'OVERDUE_OVER_90' },
              ],
            },
          },
        }) as any
      }
      if (url === '/inventory/low-stock') return Promise.resolve({ data: { data: [{}, {}] } }) as any
      return Promise.resolve({ data: { data: [], meta: { total: 1 } } }) as any
    })
    const w = usePendingWork()
    await w.refresh()
    expect(w.items.value).toHaveLength(6)
    expect(w.counts.value.overdueCustomers).toBe(2)
    expect(w.counts.value.lowStock).toBe(2)
    expect(w.counts.value.attendanceToReview).toBe(2) // records + adjustments
    expect(w.counts.value.requestsToReview).toBe(2) // leave + overtime
  })

  it('a failing source shows null (rendered as "—"), others still load', async () => {
    asUser('ADMIN')
    get.mockImplementation((url: string) =>
      url === '/inventory/low-stock'
        ? (Promise.reject(new Error('boom')) as any)
        : (Promise.resolve({ data: { data: { items: [] }, meta: { total: 0 } } }) as any),
    )
    const w = usePendingWork()
    await w.refresh()
    expect(w.counts.value.lowStock).toBeNull()
    expect(w.counts.value.pendingOrders).toBe(0)
  })
})
