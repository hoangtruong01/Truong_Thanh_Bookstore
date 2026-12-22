import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { ref, h, defineComponent } from 'vue'
import Customers from '../Customers.vue'
import { customerService } from '@/services/customer.service'

vi.mock('vue-toastification', () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }))
vi.mock('@/services/customer.service', () => ({
  customerService: {
    getAll: vi.fn().mockResolvedValue({ data: [{ _id: 'u1', fullName: 'Nguyễn Văn A', email: 'a@x.vn' }] }),
    updateCRMProfile: vi.fn(),
    evaluateTier: vi.fn(),
  },
}))
vi.mock('@/services/finance.service', () => ({ financeService: { updateCreditProfile: vi.fn() } }))

const access = vi.hoisted(() => ({ manage: true }))
vi.mock('@/composables/useDebtReminderAccess', () => ({
  useDebtReminderAccess: () => ({ canManageDebts: ref(access.manage), canEditTemplate: ref(false) }),
}))
vi.mock('@/components/admin/debt-reminders/WholesaleDebtsTab.vue', () => ({
  __esModule: true,
  default: defineComponent({ name: 'WholesaleDebtsTab', render: () => h('div', { 'data-test': 'debts-tab' }, 'debts') }),
}))

describe('Customers.vue — tab Công nợ', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    access.manage = true
  })

  it('switching tabs keeps the customer list (no refetch) and lazy-renders the debt tab', async () => {
    const wrapper = mount(Customers, { global: { stubs: { FilterBar: true, StatusBadge: true } } })
    await flushPromises()
    expect(wrapper.text()).toContain('Nguyễn Văn A')
    expect(wrapper.find('[data-test="debts-tab"]').exists()).toBe(false)

    await wrapper.find('[data-tab="debts"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-test="debts-tab"]').exists()).toBe(true)

    await wrapper.find('[data-tab="customers"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-test="debts-tab"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('Nguyễn Văn A')
    expect(customerService.getAll).toHaveBeenCalledTimes(1)
  })

  it('hides the tab bar without MANAGE_FINANCE', async () => {
    access.manage = false
    const wrapper = mount(Customers, { global: { stubs: { FilterBar: true, StatusBadge: true } } })
    await flushPromises()
    expect(wrapper.find('[data-tab="debts"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('Nguyễn Văn A')
  })
})
