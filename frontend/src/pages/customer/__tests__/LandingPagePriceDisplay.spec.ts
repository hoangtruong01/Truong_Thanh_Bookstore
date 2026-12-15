import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import LandingPageDetail from '../LandingPageDetail.vue'
import { landingPageService } from '@/services/landingPage'

vi.mock('vue-toastification', () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }),
}))

vi.mock('vue-router', () => ({
  useRoute: () => ({ params: { slug: 'sach-hay' } }),
  useRouter: () => ({ push: vi.fn() }),
}))

vi.mock('@/composables/useSeoMeta', () => ({
  useSeoMeta: vi.fn(),
  INDEX_ROBOTS: 'index',
  NOINDEX_ROBOTS: 'noindex',
}))

vi.mock('@/services/landingPage', () => ({
  landingPageService: { getBySlug: vi.fn(), submitOrder: vi.fn() },
}))

function pageWith(packages: Array<Record<string, unknown>>) {
  return {
    title: 'Sách Hay',
    price: 90000,
    images: [],
    benefits: [],
    testimonials: [],
    packages,
  }
}

async function mountPage(packages: Array<Record<string, unknown>>) {
  vi.mocked(landingPageService.getBySlug).mockResolvedValue(pageWith(packages) as any)
  const wrapper = mount(LandingPageDetail, {
    global: { stubs: { 'router-link': true } },
  })
  await flushPromises()
  return wrapper
}

// MKT-AI-01: không hiển thị giá gạch ngang / % tiết kiệm khi không có giá gốc thật.
describe('LandingPageDetail package price display', () => {
  beforeEach(() => vi.clearAllMocks())

  it('hides the strikethrough price and savings when no original price is set', async () => {
    const wrapper = await mountPage([{ name: 'Mua 1 quyển', price: 90000 }])
    expect(wrapper.text()).not.toContain('Tiết kiệm')
    expect(wrapper.text()).not.toContain('Infinity')
    expect(wrapper.text()).not.toContain('NaN')
  })

  it('hides savings when the original price is not above the selling price', async () => {
    const wrapper = await mountPage([{ name: 'Mua 1 quyển', price: 90000, originalPrice: 90000 }])
    expect(wrapper.text()).not.toContain('Tiết kiệm')
  })

  it('shows the real savings when a confirmed original price is above the selling price', async () => {
    const wrapper = await mountPage([{ name: 'Mua 1 quyển', price: 90000, originalPrice: 120000 }])
    expect(wrapper.text()).toContain('Tiết kiệm 25%')
  })
})
