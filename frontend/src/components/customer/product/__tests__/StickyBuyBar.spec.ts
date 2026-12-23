import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import ProductPurchasePanel from '../ProductPurchasePanel.vue'
import { useCartStore } from '@/stores/cart'

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }))
vi.mock('vue-toastification', () => ({ useToast: () => toast }))

const push = vi.hoisted(() => vi.fn())
vi.mock('vue-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-router')>()),
  useRouter: () => ({ push }),
}))

vi.mock('@/services/product.service', () => ({
  productService: { subscribeStockAlert: vi.fn() },
}))

const baseProduct = {
  _id: 'p1',
  name: 'Bút bi Thiên Long',
  slug: 'but-bi-thien-long',
  sku: 'BB-01',
  price: 35000,
  discountPrice: 28000,
  stock: 10,
  unit: 'cây',
  images: [],
  rating: 0,
  sold: 4,
} as any

function mountPanel(product: any = baseProduct, categoryDetail: any = null) {
  return mount(ProductPurchasePanel, {
    props: { product, categoryDetail, averageRating: 0, reviewCount: 0 },
  })
}

type Panel = ReturnType<typeof mountPanel>
const bar = (w: Panel) => w.get('[data-testid="sticky-buy-bar"]')
const stickyAdd = (w: Panel) => w.get('[data-testid="sticky-add-to-cart"]')
const stickyBuy = (w: Panel) => w.get('[data-testid="sticky-buy-now"]')

describe('Sticky buy bar on the product page (phones)', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('is phone-only and shows the selling price with the struck list price', () => {
    const wrapper = mountPanel()
    expect(bar(wrapper).classes()).toContain('md:hidden')
    expect(bar(wrapper).text()).toContain('28.000')
    expect(bar(wrapper).find('.line-through').text()).toContain('35.000')
  })

  it('"Thêm vào giỏ" calls the page add-to-cart handler with the quantity chosen on the page', async () => {
    const wrapper = mountPanel()
    const cart = useCartStore()
    const addSpy = vi.spyOn(cart, 'addToCart').mockImplementation(() => {})

    const plus = wrapper.findAll('button').find((b) => b.text() === '+')!
    await plus.trigger('click')
    await stickyAdd(wrapper).trigger('click')

    expect(addSpy).toHaveBeenCalledTimes(1)
    expect(addSpy).toHaveBeenCalledWith(expect.objectContaining({ _id: 'p1' }), 2)
    expect(toast.success).toHaveBeenCalledWith('Đã thêm 2 "Bút bi Thiên Long" vào giỏ hàng')

    // same double-submit lock as the main button
    expect(stickyAdd(wrapper).attributes('disabled')).toBeDefined()
    await stickyAdd(wrapper).trigger('click')
    expect(addSpy).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(500)
    await wrapper.vm.$nextTick()
    expect(stickyAdd(wrapper).attributes('disabled')).toBeUndefined()
  })

  it('"Mua ngay" adds to cart and goes to checkout like the main button', async () => {
    const wrapper = mountPanel()
    const cart = useCartStore()
    const addSpy = vi.spyOn(cart, 'addToCart').mockImplementation(() => {})

    await stickyBuy(wrapper).trigger('click')
    expect(addSpy).toHaveBeenCalledWith(expect.objectContaining({ _id: 'p1' }), 1)
    expect(push).toHaveBeenCalledWith('/checkout')
  })

  it('is disabled when the product is out of stock', async () => {
    const wrapper = mountPanel({ ...baseProduct, stock: 0 })
    const cart = useCartStore()
    const addSpy = vi.spyOn(cart, 'addToCart').mockImplementation(() => {})

    expect(stickyAdd(wrapper).attributes('disabled')).toBeDefined()
    expect(stickyBuy(wrapper).attributes('disabled')).toBeDefined()
    expect(bar(wrapper).text()).toContain('Hết hàng')
    await stickyAdd(wrapper).trigger('click')
    expect(addSpy).not.toHaveBeenCalled()
  })

  it('uses the same combo label as the main button', () => {
    const wrapper = mountPanel(baseProduct, { _id: 'c1', name: 'Combo', comboPrice: 99000 })
    expect(stickyBuy(wrapper).text()).toBe('Mua trọn bộ Combo')
  })
})
