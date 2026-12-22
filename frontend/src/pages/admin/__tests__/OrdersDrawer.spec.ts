import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'
import Orders from '../Orders.vue'
import { orderService } from '@/services/order.service'

const mockToast = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
  info: vi.fn(),
}))

vi.mock('vue-toastification', () => ({
  useToast: () => mockToast,
}))

const ORDERS = [
  {
    _id: 'ord-1',
    orderCode: 'ORD-TEST-PENDING',
    orderStatus: 'PENDING',
    paymentMethod: 'COD',
    paymentStatus: 'UNPAID',
    customerName: 'Nguyen Van Khach',
    phone: '0912345678',
    shippingAddress: '123 Nguyễn Huệ',
    total: 185000,
    createdAt: '2026-12-22T16:54:00.000Z',
    items: [{ name: 'Bộ SGK Lớp 1', price: 165000, quantity: 1 }],
  },
  {
    _id: 'ord-2',
    orderCode: 'ORD-TEST-RETURN',
    orderStatus: 'RETURN_REQUESTED',
    paymentMethod: 'VNPAY',
    paymentStatus: 'PAID',
    customerName: 'Tran Thi B',
    phone: '0900000000',
    shippingAddress: '1 Lê Lợi',
    total: 80000,
    createdAt: '2026-12-22T16:54:00.000Z',
    items: [],
  },
]

vi.mock('@/services/order.service', () => ({
  orderService: {
    getAll: vi.fn(),
    updateStatus: vi.fn(),
    approveReturn: vi.fn(),
    confirmReturnReceived: vi.fn(),
    rejectReturn: vi.fn(),
    getInvoice: vi.fn(),
  },
}))

const dialog = () => document.querySelector('[role="dialog"][aria-labelledby="order-drawer-title"]')

async function mountOrders() {
  const wrapper = mount(Orders, {
    attachTo: document.body,
    global: {
      stubs: { FilterBar: true, RouterLink: true },
    },
  })
  await flushPromises()
  return wrapper
}

describe('Orders.vue — ngăn chi tiết trượt và danh sách thẻ', () => {
  let wrapper: VueWrapper | null = null

  beforeEach(() => {
    vi.clearAllMocks()
    ;(orderService.getAll as any).mockResolvedValue({
      data: { data: ORDERS.map((o) => ({ ...o })), total: ORDERS.length, totalPages: 1 },
    })
  })

  afterEach(() => {
    wrapper?.unmount()
    wrapper = null
    document.body.innerHTML = ''
  })

  it('does not open the drawer or auto-select an order on load', async () => {
    wrapper = await mountOrders()
    expect(wrapper.findAll('tbody tr')).toHaveLength(2)
    expect(dialog()).toBeNull()
  })

  it('opens the drawer when a table row is clicked, labelled by the order code', async () => {
    wrapper = await mountOrders()
    await wrapper.findAll('tbody tr')[0].trigger('click')
    await flushPromises()

    const d = dialog()
    expect(d).not.toBeNull()
    expect(d?.getAttribute('aria-modal')).toBe('true')
    expect(document.getElementById('order-drawer-title')?.textContent).toContain('ORD-TEST-PENDING')
    // Nội dung chi tiết hiện có vẫn nằm trong ngăn
    expect(d?.textContent).toContain('Bộ SGK Lớp 1')
    expect(d?.textContent).toContain('Cập nhật trạng thái')
    expect(d?.textContent).toContain('Tải hóa đơn PDF')
    // Focus được đưa vào ngăn
    expect(d?.contains(document.activeElement)).toBe(true)
  })

  it('closes the drawer on Escape', async () => {
    wrapper = await mountOrders()
    await wrapper.findAll('tbody tr')[0].trigger('click')
    await flushPromises()
    expect(dialog()).not.toBeNull()

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()
    expect(dialog()).toBeNull()
  })

  it('opens from the "Chi tiết" button and closes with the X button and the scrim', async () => {
    wrapper = await mountOrders()
    const detailBtn = wrapper.findAll('tbody tr')[1].find('[data-row-actions] button')
    expect(detailBtn.text()).toContain('Chi tiết')
    await detailBtn.trigger('click')
    await flushPromises()
    expect(document.getElementById('order-drawer-title')?.textContent).toContain('ORD-TEST-RETURN')

    ;(document.querySelector('[data-test="order-drawer-close"]') as HTMLElement).click()
    await flushPromises()
    expect(dialog()).toBeNull()

    await detailBtn.trigger('click')
    await flushPromises()
    ;(document.querySelector('[data-test="order-drawer-scrim"]') as HTMLElement).click()
    await flushPromises()
    expect(dialog()).toBeNull()
  })

  it('keeps the drawer open on Escape while the reject-return modal is open', async () => {
    wrapper = await mountOrders()
    await wrapper.findAll('tbody tr')[1].trigger('click')
    await flushPromises()
    const rejectBtn = Array.from(dialog()!.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Từ chối')
    rejectBtn!.click()
    await flushPromises()
    expect(document.getElementById('reject-return-title')).not.toBeNull()

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()
    expect(dialog()).not.toBeNull()
  })

  it('renders the mobile card list with compact payment info, and a card opens the same drawer', async () => {
    wrapper = await mountOrders()
    const cards = wrapper.findAll('[data-test="order-card"]')
    expect(cards).toHaveLength(2)
    expect(wrapper.find('[data-test="order-card-list"]').classes()).toContain('lg:hidden')
    expect(cards[0].text()).toContain('ORD-TEST-PENDING')
    expect(cards[0].text()).toContain('Nguyen Van Khach')
    expect(cards[0].text()).toContain('COD')
    expect(cards[0].text()).toContain('Chưa TT')
    expect(cards[1].text()).toContain('VNPay')
    expect(cards[1].text()).toContain('Đã TT')

    await cards[1].trigger('click')
    await flushPromises()
    expect(document.getElementById('order-drawer-title')?.textContent).toContain('ORD-TEST-RETURN')
  })

  it('shows payment as method + short pill on one line in the table', async () => {
    wrapper = await mountOrders()
    const firstRow = wrapper.findAll('tbody tr')[0]
    expect(firstRow.text()).toContain('COD')
    expect(firstRow.text()).toContain('Chưa TT')
    expect(firstRow.findAll('td').every((td) => td.classes().includes('whitespace-nowrap'))).toBe(true)
  })
})
