import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import Orders from '../Orders.vue'
import { orderService } from '@/services/order.service'

const mockToast = {
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
  info: vi.fn(),
}

vi.mock('vue-toastification', () => ({
  useToast: () => mockToast,
}))

vi.mock('@/services/order.service', () => ({
  orderService: {
    getAll: vi.fn().mockResolvedValue({
      data: {
        data: [
          {
            _id: 'ord-1',
            orderCode: 'TTB-1001',
            orderStatus: 'PENDING',
            total: 120000,
            createdAt: '2026-12-01T00:00:00.000Z',
            items: [],
          },
        ],
        total: 1,
        totalPages: 1,
      },
    }),
    updateStatus: vi.fn(),
    approveReturn: vi.fn(),
    confirmReturnReceived: vi.fn(),
    rejectReturn: vi.fn(),
    getInvoice: vi.fn(),
  },
}))

describe('Orders.vue (FE-001 / E2E-B1 error rollback & single toast)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('reverts newStatus to selectedOrder.orderStatus and avoids global double toast when updateStatus fails', async () => {
    ;(orderService.updateStatus as any).mockRejectedValueOnce(
      new Error('Không thể chuyển trạng thái'),
    )

    const wrapper = mount(Orders, {
      global: {
        stubs: {
          FilterBar: true,
          DataTable: true,
          StatusBadge: true,
        },
      },
    })
    await flushPromises()

    ;(wrapper.vm as any).selectedOrder = {
      _id: 'ord-1',
      orderCode: 'TTB-1001',
      orderStatus: 'PENDING',
      total: 120000,
      items: [],
    }
    ;(wrapper.vm as any).newStatus = 'DELIVERED'

    await (wrapper.vm as any).updateStatus()
    await flushPromises()

    expect(orderService.updateStatus).toHaveBeenCalledWith(
      'ord-1',
      'DELIVERED',
      undefined,
      { skipGlobalToast: true },
    )
    expect((wrapper.vm as any).newStatus).toBe('PENDING')
    expect((wrapper.vm as any).selectedOrder.orderStatus).toBe('PENDING')
    expect(mockToast.error).toHaveBeenCalledTimes(1)
  })
})
