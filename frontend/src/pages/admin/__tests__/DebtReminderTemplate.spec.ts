import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { ref, nextTick } from 'vue'
import DebtReminderTemplate from '../DebtReminderTemplate.vue'
import { debtReminderService } from '@/services/debt-reminder.service'
import { base64ToUtf8 } from '@/utils/base64'

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }))
vi.mock('vue-toastification', () => ({ useToast: () => toast }))
vi.mock('vue-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-router')>()),
  onBeforeRouteLeave: vi.fn(),
}))

const access = vi.hoisted(() => ({ edit: true }))
vi.mock('@/composables/useDebtReminderAccess', () => ({
  useDebtReminderAccess: () => ({ canManageDebts: ref(true), canEditTemplate: ref(access.edit) }),
}))

vi.mock('@/services/debt-reminder.service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/debt-reminder.service')>()
  return {
    ...actual,
    debtReminderService: { getTemplate: vi.fn(), saveTemplate: vi.fn(), previewTemplate: vi.fn(), getDebtors: vi.fn() },
  }
})
const svc = vi.mocked(debtReminderService)

const variables = [
  { name: 'CUSTOMER_NAME', label: 'Tên khách', group: 'Khách hàng' },
  { name: 'CUSTOMER_REF', label: 'Mã tham chiếu chuyển khoản', group: 'Thanh toán & gửi' },
  { name: 'DEBT_TABLE', label: 'Bảng chi tiết', group: 'Công nợ' },
]
const saved = {
  subject: 'Công nợ {:CUSTOMER_NAME:}',
  bodyHtml: '<p>Kính gửi {:CUSTOMER_NAME:}</p>',
  payBeforeDays: 7,
  cooldownDays: 3,
  internalCc: ['ketoan@x.vn'],
  version: 3,
  updatedAt: '2026-12-20T03:00:00Z',
}

type PageVm = {
  form: { subject: string; bodyHtml: string; payBeforeDays: number; cooldownDays: number; internalCcText: string }
  save: () => Promise<void>
  insertVariable: (n: string) => void
  lastFocus: 'subject' | 'body'
}

async function mountPage() {
  const wrapper = mount(DebtReminderTemplate, { attachTo: document.body })
  await flushPromises()
  return wrapper
}

describe('DebtReminderTemplate page', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    access.edit = true
    svc.getTemplate.mockResolvedValue({ template: { ...saved }, defaultTemplate: { ...saved, subject: 'Mặc định' }, variables, emailConfigured: true })
    svc.getDebtors.mockResolvedValue({ data: [], total: 0, page: 1, limit: 50, summary: { customerCount: 0, totalRemaining: 0, totalOverdue: 0, dueIn7Days: 0 } })
  })
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('renders the variable list from the API, grouped', async () => {
    const wrapper = await mountPage()
    const names = wrapper.findAll('[data-variable]').map((b) => b.attributes('data-variable'))
    expect(names).toEqual(['CUSTOMER_NAME', 'CUSTOMER_REF', 'DEBT_TABLE'])
    expect(wrapper.text()).toContain('Thanh toán & gửi')
    wrapper.unmount()
  })

  it('save sends base64 UTF-8 HTML with expectedVersion and loads the sanitised result back', async () => {
    svc.saveTemplate.mockResolvedValue({ ...saved, bodyHtml: '<p>Đã làm sạch</p>', version: 4 })
    const wrapper = await mountPage()
    const vm = wrapper.vm as unknown as PageVm
    vm.form.bodyHtml = '<table><tr><td style="text-align:center">Kính gửi {:CUSTOMER_NAME:}</td></tr></table><script>x</script>'
    await vm.save()
    await flushPromises()
    const payload = svc.saveTemplate.mock.calls[0][0]
    expect(payload.expectedVersion).toBe(3)
    expect(payload.internalCc).toEqual(['ketoan@x.vn'])
    expect(base64ToUtf8(payload.bodyHtmlBase64)).toContain('Kính gửi {:CUSTOMER_NAME:}')
    expect(payload).not.toHaveProperty('bodyHtml')
    expect(vm.form.bodyHtml).toBe('<p>Đã làm sạch</p>')
    expect(toast.success).toHaveBeenCalledWith(expect.stringContaining('lược bỏ'))
    wrapper.unmount()
  })

  it('409 stale version tells the user to reload', async () => {
    svc.saveTemplate.mockRejectedValue({ statusCode: 409, message: 'Phiên bản cũ' })
    const wrapper = await mountPage()
    const vm = wrapper.vm as unknown as PageVm
    vm.form.subject = 'Tiêu đề mới'
    await vm.save()
    await flushPromises()
    expect(wrapper.text()).toContain('Tải lại mẫu mới nhất')
    wrapper.unmount()
  })

  it('400 lists unknown variables from the server', async () => {
    svc.saveTemplate.mockRejectedValue({ statusCode: 400, message: 'Biến không hợp lệ', details: { unknownVariables: ['OLD_CODE'] } })
    const wrapper = await mountPage()
    await (wrapper.vm as unknown as PageVm).save()
    await flushPromises()
    expect(wrapper.text()).toContain('{:OLD_CODE:}')
    wrapper.unmount()
  })

  it('blocks saving locally when the template uses a variable not in the list', async () => {
    const wrapper = await mountPage()
    const vm = wrapper.vm as unknown as PageVm
    vm.form.subject = 'Mã {:CUSTOMER_CODE:}'
    await vm.save()
    await flushPromises()
    expect(svc.saveTemplate).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('{:CUSTOMER_CODE:}')
    wrapper.unmount()
  })

  it('clicking a variable inserts {:NAME:} at the cursor of the subject', async () => {
    const wrapper = await mountPage()
    const vm = wrapper.vm as unknown as PageVm
    const input = wrapper.find('#tpl-subject')
    const el = input.element as HTMLInputElement
    await input.trigger('focus')
    el.setSelectionRange(0, 0)
    await wrapper.find('[data-variable="CUSTOMER_REF"]').trigger('click')
    expect(vm.form.subject).toBe('{:CUSTOMER_REF:}Công nợ {:CUSTOMER_NAME:}')
    wrapper.unmount()
  })

  it('clicking a variable in "Mã nguồn" mode inserts it into the raw HTML at the cursor', async () => {
    const wrapper = await mountPage()
    const vm = wrapper.vm as unknown as PageVm
    vm.lastFocus = 'body'
    const srcBtn = wrapper.findAll('button').find((b) => b.text().includes('Mã nguồn'))!
    await srcBtn.trigger('click')
    const ta = wrapper.find('textarea').element as HTMLTextAreaElement
    expect(ta.value).toBe('<p>Kính gửi {:CUSTOMER_NAME:}</p>')
    ta.setSelectionRange(3, 3)
    await wrapper.find('[data-variable="DEBT_TABLE"]').trigger('click')
    await nextTick()
    expect(vm.form.bodyHtml).toBe('<p>{:DEBT_TABLE:}Kính gửi {:CUSTOMER_NAME:}</p>')
    wrapper.unmount()
  })

  it('clicking a variable in the visual editor inserts it into the HTML', async () => {
    const wrapper = await mountPage()
    const vm = wrapper.vm as unknown as PageVm
    vm.lastFocus = 'body'
    await wrapper.find('[data-variable="CUSTOMER_REF"]').trigger('click')
    await flushPromises()
    expect(vm.form.bodyHtml).toContain('{:CUSTOMER_REF:}')
    expect(vm.form.bodyHtml).toContain('Kính gửi {:CUSTOMER_NAME:}')
    wrapper.unmount()
  })

  it('preview renders server HTML in a sandboxed iframe', async () => {
    svc.previewTemplate.mockResolvedValue({ subject: 'Công nợ Trường A', html: '<p>Xin chào</p>' })
    const wrapper = await mountPage()
    await wrapper.findAll('button').find((b) => b.text() === 'Xem thử')!.trigger('click')
    await flushPromises()
    const call = svc.previewTemplate.mock.calls[0][0]
    expect(base64ToUtf8(call.bodyHtmlBase64)).toBe(saved.bodyHtml)
    const iframe = wrapper.find('iframe')
    expect(iframe.attributes('sandbox')).toBe('')
    expect(iframe.attributes('srcdoc')).toBe('<p>Xin chào</p>')
    wrapper.unmount()
  })

  it('non-admin sees the template read-only without save/preview', async () => {
    access.edit = false
    const wrapper = await mountPage()
    expect(wrapper.text()).toContain('chỉ đọc')
    expect(wrapper.findAll('button').some((b) => b.text() === 'Lưu')).toBe(false)
    wrapper.unmount()
  })
})
