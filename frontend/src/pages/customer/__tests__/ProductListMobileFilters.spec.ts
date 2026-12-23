import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { nextTick, reactive } from 'vue'
import { mount, flushPromises, enableAutoUnmount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import ProductList from '../ProductList.vue'
import { productService } from '@/services/product.service'
import { categoryService } from '@/services/category.service'
import { countActiveFilters, type CatalogFilterState } from '@/components/customer/catalog/activeFilterCount'

const route = reactive<{ query: Record<string, any> }>({ query: {} })
const push = vi.fn()
const replace = vi.fn()

vi.mock('vue-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-router')>()),
  useRoute: () => route,
  useRouter: () => ({ push, replace }),
}))

vi.mock('vue-toastification', () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }),
}))

vi.mock('@/composables/useSeoMeta', () => ({
  useSeoMeta: vi.fn(),
  INDEX_ROBOTS: 'index, follow',
  NOINDEX_ROBOTS: 'noindex, follow',
}))

vi.mock('@/services/product.service', () => ({
  productService: { getAll: vi.fn() },
}))

vi.mock('@/services/category.service', () => ({
  categoryService: { getAll: vi.fn() },
}))

const categories = [{ _id: 'r1', name: 'Sách giáo khoa', slug: 'sach-giao-khoa', parentId: null }]

enableAutoUnmount(afterEach)

const EMPTY: CatalogFilterState = {
  category: '',
  productType: '',
  subOption: '',
  minPrice: null,
  maxPrice: null,
  brands: [],
  authors: [],
  publishers: [],
  rating: null,
  onlyInStock: false,
  discounted: false,
}

describe('countActiveFilters', () => {
  it('is 0 with nothing selected', () => {
    expect(countActiveFilters(EMPTY)).toBe(0)
  })

  it('counts a price range once and every brand/author/publisher separately', () => {
    expect(countActiveFilters({ ...EMPTY, minPrice: 0, maxPrice: 50000 })).toBe(1)
    expect(countActiveFilters({ ...EMPTY, minPrice: 200000 })).toBe(1)
    expect(countActiveFilters({ ...EMPTY, brands: ['Deli', 'Casio'], authors: ['Tô Hoài'], publishers: ['NXB Trẻ'] })).toBe(4)
  })

  it('counts category, type, sub-option, rating, stock and deals', () => {
    expect(
      countActiveFilters({
        ...EMPTY,
        category: 'r1',
        productType: 'BOOK',
        subOption: 'Lớp 1',
        rating: 4,
        onlyInStock: true,
        discounted: true,
      }),
    ).toBe(6)
  })
})

function mountPage() {
  return mount(ProductList, {
    attachTo: document.body,
    global: { stubs: { ProductCard: true, SkeletonLoader: true, EmptyState: true, Breadcrumb: true } },
  })
}

function filterButton(wrapper: ReturnType<typeof mountPage>) {
  return wrapper.get('[data-testid="open-filter-sheet"]')
}

function sheet(): HTMLElement | null {
  return document.body.querySelector('[role="dialog"]')
}

describe('ProductList mobile filter toolbar and sheet', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setActivePinia(createPinia())
    route.query = {}
    vi.mocked(productService.getAll).mockResolvedValue({ data: [], meta: { total: 42, totalPages: 3 } } as any)
    vi.mocked(categoryService.getAll).mockResolvedValue({ data: categories } as any)
  })

  afterEach(() => {
    document.body.innerHTML = ''
    document.body.style.overflow = ''
  })

  it('shows "Bộ lọc" without a number when nothing is filtered, and the product count', async () => {
    const wrapper = mountPage()
    await flushPromises()
    expect(filterButton(wrapper).text()).toBe('Bộ lọc')
    expect(wrapper.get('[data-testid="mobile-product-count"]').text()).toBe('42 sản phẩm')
  })

  it('shows the number of active filters from the URL and from the sidebar state', async () => {
    route.query = { category: 'r1', discounted: 'true' }
    const wrapper = mountPage()
    await flushPromises()
    expect(filterButton(wrapper).text()).toBe('Bộ lọc · 2')

    // a brand ticked in the (desktop) sidebar is the same state
    await wrapper.find('input[type="checkbox"][value="Deli"]').setValue(true)
    await flushPromises()
    expect(filterButton(wrapper).text()).toBe('Bộ lọc · 3')
  })

  it('opens the sheet with the same filters; Esc closes it', async () => {
    const wrapper = mountPage()
    await flushPromises()
    expect(sheet()).toBeNull()

    await filterButton(wrapper).trigger('click')
    await nextTick()
    expect(sheet()).not.toBeNull()
    expect(filterButton(wrapper).attributes('aria-expanded')).toBe('true')
    // the same FilterSidebar is reused inside the sheet
    expect(sheet()!.textContent).toContain('Khoảng giá')
    expect(sheet()!.textContent).toContain('Xem 42 sản phẩm')

    sheet()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await nextTick()
    expect(sheet()).toBeNull()
    expect(filterButton(wrapper).attributes('aria-expanded')).toBe('false')
  })

  it('selecting a filter in the sheet updates the URL like the sidebar does', async () => {
    const wrapper = mountPage()
    await flushPromises()
    await filterButton(wrapper).trigger('click')
    await nextTick()

    const cat = Array.from(sheet()!.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Sách giáo khoa')!
    cat.click()
    await flushPromises()
    expect(push).toHaveBeenCalledWith({ path: '/products', query: { page: undefined, category: 'r1' } })
  })

  it('"Xem N sản phẩm" applies a typed price range, then closes the sheet', async () => {
    const wrapper = mountPage()
    await flushPromises()
    await filterButton(wrapper).trigger('click')
    await nextTick()

    const [minInput] = Array.from(sheet()!.querySelectorAll<HTMLInputElement>('input[type="number"]'))
    minInput.value = '20000'
    minInput.dispatchEvent(new Event('input'))
    await nextTick()
    vi.mocked(productService.getAll).mockClear()

    ;(sheet()!.querySelector('[data-testid="filter-sheet-submit"]') as HTMLElement).click()
    await flushPromises()
    expect(productService.getAll).toHaveBeenCalledTimes(1)
    expect(vi.mocked(productService.getAll).mock.calls[0][0]).toMatchObject({ minPrice: 20000, page: 1 })
    expect(sheet()).toBeNull()
  })

  it('"Xem N sản phẩm" does not refetch when nothing is pending', async () => {
    const wrapper = mountPage()
    await flushPromises()
    await filterButton(wrapper).trigger('click')
    await nextTick()
    vi.mocked(productService.getAll).mockClear()

    ;(sheet()!.querySelector('[data-testid="filter-sheet-submit"]') as HTMLElement).click()
    await flushPromises()
    expect(productService.getAll).not.toHaveBeenCalled()
    expect(sheet()).toBeNull()
  })
})
