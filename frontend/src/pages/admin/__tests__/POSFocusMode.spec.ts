import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { ref } from 'vue'
import POS from '../POS.vue'

const focusMock = vi.hoisted(() => ({
  toggleFocusMode: vi.fn(),
  setFocusMode: vi.fn(),
}))

vi.mock('@/composables/useFocusMode', () => ({
  useFocusMode: () => ({ focusMode: ref(false), ...focusMock }),
  default: () => ({ focusMode: ref(false), ...focusMock }),
}))

vi.mock('vue-toastification', () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }),
}))

vi.mock('@/services/pos.service', () => ({
  default: {
    searchProducts: vi.fn().mockResolvedValue({ data: [] }),
    createOrder: vi.fn(),
    getOrders: vi.fn().mockResolvedValue({ data: { data: [] } }),
    refundOrder: vi.fn(),
    getSessionReport: vi.fn().mockResolvedValue({ data: null }),
  },
}))

vi.mock('@/services/product.service', () => ({
  productService: {
    getAll: vi.fn().mockResolvedValue({ data: { data: [] } }),
  },
}))

describe('POS.vue — chế độ toàn màn hình', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('the "Toàn màn hình" button calls useFocusMode().toggleFocusMode()', async () => {
    const wrapper = mount(POS, { global: { stubs: { RouterLink: true } } })
    await flushPromises()

    const toggle = wrapper.find('[data-test="pos-focus-toggle"]')
    expect(toggle.exists()).toBe(true)
    expect(toggle.text()).toContain('Toàn màn hình')
    expect(toggle.attributes('aria-pressed')).toBe('false')

    await toggle.trigger('click')
    expect(focusMock.toggleFocusMode).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('keeps the checkout actions in a fixed footer outside the scrolling cart list', async () => {
    const wrapper = mount(POS, { global: { stubs: { RouterLink: true } } })
    await flushPromises()

    const footer = wrapper.find('[data-test="pos-checkout-footer"]')
    const scroll = wrapper.find('[data-test="pos-cart-scroll"]')
    expect(footer.exists()).toBe(true)
    expect(scroll.classes()).toContain('lg:overflow-y-auto')
    expect(footer.classes()).toContain('shrink-0')
    expect(footer.find('[data-test="pos-submit-print"]').text()).toContain('Hoàn tất & In hóa đơn')
    expect(scroll.find('[data-test="pos-submit-print"]').exists()).toBe(false)
    wrapper.unmount()
  })
})
