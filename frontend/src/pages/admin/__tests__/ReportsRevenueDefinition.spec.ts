import { describe, it, expect, vi, beforeEach } from 'vitest'
import { defineComponent } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import Reports from '../Reports.vue'

vi.mock('vue-toastification', () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }),
}))

const api = vi.hoisted(() => ({
  getRevenue: vi.fn(),
  getSummary: vi.fn(),
  getCategoryRevenue: vi.fn(),
  getInventoryLedgerProfit: vi.fn(),
  exportInventoryLedgerProfit: vi.fn(),
  getReorderSuggestions: vi.fn(),
  getSettings: vi.fn(),
  updateSettings: vi.fn(),
}))
vi.mock('@/services/report.service', () => ({ reportService: api }))

// Card được test riêng; ở đây chỉ cần nó báo cấu hình cho trang.
const CardStub = defineComponent({
  name: 'RevenueDefinitionCard',
  emits: ['loaded', 'changed'],
  template: '<div data-test="card-stub" />',
})

const rows = [
  {
    _id: '2026-12-14',
    count: 2,
    subtotal: 300000,
    discount: 20000,
    grossSales: 280000,
    shippingFee: 30000,
    refund: 0,
    refundShipping: 0,
    total: 310000,
    cogs: 150000,
    grossProfit: 160000,
  },
  {
    _id: '2026-12-15',
    count: 0,
    subtotal: 0,
    discount: 0,
    grossSales: 0,
    shippingFee: 0,
    refund: 50000,
    refundShipping: 0,
    total: -50000,
    cogs: -20000,
    grossProfit: -30000,
  },
]

async function mountReports(revenueRows = rows) {
  api.getRevenue.mockResolvedValue({ data: revenueRows })
  api.getSummary.mockResolvedValue({ data: { kpis: {} } })
  api.getCategoryRevenue.mockResolvedValue({ data: [] })
  const wrapper = mount(Reports, {
    global: { stubs: { RevenueDefinitionCard: CardStub } },
  })
  await flushPromises()
  return wrapper
}

describe('DI-01: Reports revenue table', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setActivePinia(createPinia())
  })

  it('shows the shipping column, VN date format and a totals row', async () => {
    const wrapper = await mountReports()
    expect(wrapper.get('[data-test="col-shipping"]').text()).toContain('Phí ship')
    const body = wrapper.get('tbody').text()
    expect(body).toContain('14/12/2026')
    const totals = wrapper.get('[data-test="revenue-totals"]').text()
    expect(totals).toContain('Tổng cộng')
    expect(totals).toMatch(/260\.000/) // 310.000 − 50.000
    expect(totals).toMatch(/130\.000/) // lãi gộp 160.000 − 30.000
  })

  it('a refund-only day shows a negative net revenue (refund on refund date)', async () => {
    const wrapper = await mountReports()
    const refundRow = wrapper.findAll('tbody tr')[1]
    expect(refundRow.text()).toContain('15/12/2026')
    expect(refundRow.text()).toMatch(/-50\.000/)
  })

  it('marks shipping as not counted when the admin excludes it', async () => {
    const wrapper = await mountReports()
    wrapper.findComponent(CardStub).vm.$emit('loaded', false)
    await flushPromises()
    expect(wrapper.get('[data-test="col-shipping"]').text()).toContain('không tính vào DT')
    expect(wrapper.get('[data-test="revenue-breakdown"]').text()).toContain('(không tính)')
  })

  it('reloads the figures after the definition is changed', async () => {
    const wrapper = await mountReports()
    const before = api.getRevenue.mock.calls.length
    wrapper.findComponent(CardStub).vm.$emit('changed', false)
    await flushPromises()
    expect(api.getRevenue.mock.calls.length).toBe(before + 1)
  })

  it('shows an empty state instead of a blank table', async () => {
    const wrapper = await mountReports([])
    expect(wrapper.find('[data-test="revenue-empty"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="revenue-totals"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="revenue-breakdown"]').exists()).toBe(false)
  })
})
