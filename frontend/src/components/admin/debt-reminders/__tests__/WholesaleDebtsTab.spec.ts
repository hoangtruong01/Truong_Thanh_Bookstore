import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { ref } from 'vue'
import WholesaleDebtsTab from '../WholesaleDebtsTab.vue'
import { debtReminderService } from '@/services/debt-reminder.service'
import type { Debtor } from '@/types/debt-reminder'

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }))
vi.mock('vue-toastification', () => ({ useToast: () => toast }))

const access = vi.hoisted(() => ({ manage: true, edit: true }))
vi.mock('@/composables/useDebtReminderAccess', () => ({
  useDebtReminderAccess: () => ({ canManageDebts: ref(access.manage), canEditTemplate: ref(access.edit) }),
}))

vi.mock('@/services/debt-reminder.service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/debt-reminder.service')>()
  return { ...actual, debtReminderService: { getTemplate: vi.fn(), getDebtors: vi.fn() } }
})
const svc = vi.mocked(debtReminderService)

function debtor(id: string, extra: Partial<Debtor> = {}): Debtor {
  return {
    customerId: id,
    customerName: `Khách ${id}`,
    customerType: 'SCHOOL',
    email: `${id}@x.vn`,
    cc: [],
    contactName: '',
    invoiceCount: 1,
    totalRemaining: 1000,
    totalOverdue: 0,
    earliestDueDate: '2026-12-30T00:00:00Z',
    maxOverdueDays: 0,
    lastReminder: null,
    cooldownUntil: null,
    canSend: true,
    blockReason: null,
    ...extra,
  }
}

const summary = { customerCount: 3, totalRemaining: 3000, totalOverdue: 0, dueIn7Days: 0 }
const template = { subject: 's', bodyHtml: 'b', payBeforeDays: 7, cooldownDays: 3, internalCc: [] }

function mountTab() {
  return mount(WholesaleDebtsTab, {
    global: { stubs: { RouterLink: { template: '<a><slot /></a>' }, ReminderSendModal: true, DebtorDrawer: true } },
  })
}

describe('WholesaleDebtsTab', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    access.manage = true
    access.edit = true
    svc.getTemplate.mockResolvedValue({ template: { ...template, version: 1, updatedAt: '' }, defaultTemplate: template, variables: [], emailConfigured: true })
    svc.getDebtors.mockResolvedValue({
      data: [
        debtor('c1'),
        debtor('c2', { canSend: false, blockReason: 'NO_EMAIL', email: null }),
        debtor('c3', { canSend: false, blockReason: 'COOLDOWN', cooldownUntil: '2026-12-24T00:00:00Z', lastReminder: { batchId: 'b', sentAt: '2026-12-21T00:00:00Z', status: 'SENT', createdByName: 'Lan', createdAt: '2026-12-21T00:00:00Z' } }),
      ],
      total: 3,
      page: 1,
      limit: 20,
      summary,
    })
  })

  it('loads the first page with the default scope and shows KPI totals', async () => {
    const wrapper = mountTab()
    await flushPromises()
    expect(svc.getDebtors).toHaveBeenCalledWith({ page: 1, limit: 20, search: undefined, customerType: undefined, scope: 'all' })
    expect(wrapper.text()).toContain('Khách còn nợ')
    expect(wrapper.text()).toMatch(/3\.000/)
  })

  it('disables checkboxes for rows that cannot be sent and shows the reason', async () => {
    const wrapper = mountTab()
    await flushPromises()
    expect((wrapper.find('[data-select="c1"]').element as HTMLInputElement).disabled).toBe(false)
    expect((wrapper.find('[data-select="c2"]').element as HTMLInputElement).disabled).toBe(true)
    expect((wrapper.find('[data-select="c3"]').element as HTMLInputElement).disabled).toBe(true)
    const reasons = wrapper.findAll('[data-test="reason"]').map((r) => r.text())
    expect(reasons).toContain('Chưa có email nhận công nợ')
    expect(reasons).toContain('Chờ đủ 3 ngày')
  })

  it('caps the selection at 50 customers and explains why', async () => {
    const wrapper = mountTab()
    await flushPromises()
    const vm = wrapper.vm as unknown as { toggleRow: (d: Debtor) => void; selected: Map<string, Debtor> }
    for (let i = 0; i < 51; i++) vm.toggleRow(debtor(`x${i}`))
    expect(vm.selected.size).toBe(50)
    expect(toast.warning).toHaveBeenCalledWith(expect.stringContaining('tối đa 50'))
    await flushPromises()
    expect(wrapper.find('[data-test="bulk-send"]').text()).toContain('Gửi nhắc nợ (50)')
  })

  it('bulk button opens the preview with the selected customers', async () => {
    const wrapper = mountTab()
    await flushPromises()
    await wrapper.find('[data-select="c1"]').trigger('change')
    await wrapper.find('[data-test="bulk-send"]').trigger('click')
    const modal = wrapper.findComponent({ name: 'ReminderSendModal' })
    expect(modal.exists()).toBe(true)
    expect(modal.props('initialCustomerIds')).toEqual(['c1'])
  })

  it('without a saved template: shows the notice and disables sending', async () => {
    svc.getTemplate.mockResolvedValue({ template: null, defaultTemplate: template, variables: [], emailConfigured: true })
    const wrapper = mountTab()
    await flushPromises()
    expect(wrapper.find('[data-test="no-template"]').text()).toContain('Mẫu thông báo nhắc nợ')
    await wrapper.find('[data-select="c1"]').trigger('change')
    expect((wrapper.find('[data-test="bulk-send"]').element as HTMLButtonElement).disabled).toBe(true)
  })

  it('without SMTP: shows the warning banner and disables sending', async () => {
    svc.getTemplate.mockResolvedValue({ template: { ...template, version: 1, updatedAt: '' }, defaultTemplate: template, variables: [], emailConfigured: false })
    const wrapper = mountTab()
    await flushPromises()
    expect(wrapper.find('[data-test="no-smtp"]').exists()).toBe(true)
    await wrapper.find('[data-select="c1"]').trigger('change')
    expect((wrapper.find('[data-test="bulk-send"]').element as HTMLButtonElement).disabled).toBe(true)
  })

  it('does not call the API without MANAGE_FINANCE', async () => {
    access.manage = false
    const wrapper = mountTab()
    await flushPromises()
    expect(svc.getDebtors).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('quyền quản lý tài chính')
  })
})
