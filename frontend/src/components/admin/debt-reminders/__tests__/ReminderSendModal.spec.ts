import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import ReminderSendModal from '../ReminderSendModal.vue'
import { debtReminderService } from '@/services/debt-reminder.service'
import type { PreviewItem } from '@/types/debt-reminder'

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }))
vi.mock('vue-toastification', () => ({ useToast: () => toast }))

vi.mock('@/services/debt-reminder.service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/debt-reminder.service')>()
  return {
    ...actual,
    debtReminderService: {
      preview: vi.fn(),
      send: vi.fn(),
      getBatch: vi.fn(),
      retryItem: vi.fn(),
    },
  }
})

const svc = vi.mocked(debtReminderService)

function item(id: string, extra: Partial<PreviewItem> = {}): PreviewItem {
  return {
    customerId: id,
    customerName: `Khách ${id}`,
    email: `${id}@x.vn`,
    cc: [],
    subject: `Công nợ ${id}`,
    html: `<p>Công nợ ${id}</p>`,
    invoiceCount: 1,
    totalRemaining: 1_000_000,
    totalOverdue: 0,
    fingerprint: `fp-${id}`,
    canSend: true,
    blockReason: null,
    ...extra,
  }
}

function previewOf(items: PreviewItem[]) {
  return { templateVersion: 3, generatedAt: '2026-12-22T02:12:00Z', items }
}

async function mountModal(ids = ['c1', 'c2', 'c3']) {
  const wrapper = mount(ReminderSendModal, {
    props: { initialCustomerIds: ids, emailConfigured: true, cooldownDays: 3 },
    attachTo: document.body,
  })
  await flushPromises()
  return wrapper
}

async function reviewAll(wrapper: Awaited<ReturnType<typeof mountModal>>) {
  for (const btn of wrapper.findAll('[data-customer]')) await btn.trigger('click')
}

describe('ReminderSendModal', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    svc.preview.mockResolvedValue(previewOf([item('c1'), item('c2'), item('c3', { canSend: false, blockReason: 'NO_EMAIL', email: null })]))
  })
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('renders email HTML only in a sandboxed iframe (no scripts)', async () => {
    const wrapper = await mountModal()
    const iframe = wrapper.find('iframe')
    expect(iframe.attributes('sandbox')).toBe('')
    expect(iframe.attributes('srcdoc')).toContain('Công nợ c1')
    wrapper.unmount()
  })

  it('gates the acknowledgement until every sendable email was displayed', async () => {
    const wrapper = await mountModal()
    const ack = wrapper.find('[data-test="ack"]')
    expect((ack.element as HTMLInputElement).disabled).toBe(true) // only c1 seen so far
    await wrapper.find('[data-customer="c2"]').trigger('click')
    expect((ack.element as HTMLInputElement).disabled).toBe(false)
    expect(wrapper.text()).toContain('của 2 thông báo') // blocked c3 excluded
    expect((wrapper.find('[data-test="confirm"]').element as HTMLButtonElement).disabled).toBe(true)
    await ack.setValue(true)
    expect((wrapper.find('[data-test="confirm"]').element as HTMLButtonElement).disabled).toBe(false)
    wrapper.unmount()
  })

  it('sends only sendable customers with fingerprints and reuses the idempotency key on retry', async () => {
    svc.send.mockRejectedValueOnce({ message: 'Không thể kết nối', isNetworkError: true })
    svc.send.mockResolvedValueOnce({ batchId: 'b1', code: 'NN-001', items: [{ itemId: 'i1', customerId: 'c1', customerName: 'Khách c1', status: 'SENT', totalRemaining: 1 }], skipped: [] })
    const wrapper = await mountModal()
    await reviewAll(wrapper)
    await wrapper.find('[data-test="ack"]').setValue(true)
    await wrapper.find('[data-test="confirm"]').trigger('click')
    expect(document.body.textContent).toContain('Gửi 2 thông báo nhắc nợ?')
    expect(document.body.textContent).toContain('Email gửi đi không thu hồi được')
    expect(document.body.textContent).toContain('2.000.000')

    const vm = wrapper.vm as unknown as { send: () => Promise<void>; openConfirm: () => void }
    await vm.send()
    await flushPromises()
    expect(wrapper.find('[data-test="send-error"]').exists()).toBe(true)
    // Open the dialog again and resend: the key must be the same.
    vm.openConfirm()
    await vm.send()
    await flushPromises()

    expect(svc.send).toHaveBeenCalledTimes(2)
    const first = svc.send.mock.calls[0][0]
    const second = svc.send.mock.calls[1][0]
    expect(first).toEqual({
      customerIds: ['c1', 'c2'],
      fingerprints: { c1: 'fp-c1', c2: 'fp-c2' },
      idempotencyKey: expect.stringMatching(/^[A-Za-z0-9_-]{16,64}$/),
      confirmed: true,
    })
    expect(second.idempotencyKey).toBe(first.idempotencyKey)
    expect(wrapper.text()).toContain('Kết quả gửi nhắc nợ')
    expect(wrapper.text()).toContain('không xác nhận được khách đã đọc')
    wrapper.unmount()
  })

  it('ignores a double submit while sending', async () => {
    let resolveSend: (v: unknown) => void = () => {}
    svc.send.mockImplementation(() => new Promise((r) => (resolveSend = r)) as never)
    const wrapper = await mountModal()
    await reviewAll(wrapper)
    await wrapper.find('[data-test="ack"]').setValue(true)
    const vm = wrapper.vm as unknown as { send: () => Promise<void>; openConfirm: () => void }
    vm.openConfirm()
    const p1 = vm.send()
    const p2 = vm.send()
    resolveSend({ batchId: 'b1', code: 'X', items: [], skipped: [] })
    await Promise.all([p1, p2])
    expect(svc.send).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('on 409 with changed customers: re-previews the same selection and explains who changed', async () => {
    svc.send.mockRejectedValueOnce({ message: 'Số liệu đã thay đổi', changed: ['c2'] })
    const wrapper = await mountModal()
    await reviewAll(wrapper)
    await wrapper.find('[data-test="ack"]').setValue(true)
    const vm = wrapper.vm as unknown as { send: () => Promise<void>; openConfirm: () => void }
    vm.openConfirm()
    await vm.send()
    await flushPromises()
    expect(svc.preview).toHaveBeenCalledTimes(2)
    expect(svc.preview.mock.calls[1][0]).toEqual(['c1', 'c2', 'c3'])
    expect(wrapper.find('[data-test="changed-notice"]').text()).toContain('Khách c2')
    // Review state is reset: must look at the emails again.
    expect((wrapper.find('[data-test="ack"]').element as HTMLInputElement).checked).toBe(false)
    wrapper.unmount()
  })

  it('shows skipped reasons when the server refuses (400 nobody sendable)', async () => {
    svc.send.mockRejectedValueOnce({ message: 'Không có khách nào gửi được', statusCode: 400, skipped: [{ customerId: 'c1', reason: 'PAID' }] })
    const wrapper = await mountModal()
    await reviewAll(wrapper)
    await wrapper.find('[data-test="ack"]').setValue(true)
    const vm = wrapper.vm as unknown as { send: () => Promise<void>; openConfirm: () => void }
    vm.openConfirm()
    await vm.send()
    await flushPromises()
    expect(wrapper.find('[data-test="send-error"]').text()).toContain('Khách c1: Đã thanh toán hết')
    wrapper.unmount()
  })

  it('removing a customer drops it from the batch and emits remove', async () => {
    const wrapper = await mountModal()
    await wrapper.find('[data-remove="c2"]').trigger('click')
    expect(wrapper.emitted('remove')?.[0]).toEqual(['c2'])
    expect(wrapper.find('[data-customer="c2"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('retries a FAILED item, marks it QUEUED and polls the batch', async () => {
    vi.useFakeTimers()
    svc.send.mockResolvedValueOnce({ batchId: 'b1', code: 'NN-001', items: [{ itemId: 'i1', customerId: 'c1', customerName: 'Khách c1', status: 'FAILED', totalRemaining: 1 }], skipped: [] })
    svc.retryItem.mockResolvedValueOnce({ itemId: 'i1', status: 'QUEUED' })
    svc.getBatch.mockResolvedValue({ _id: 'b1', code: 'NN-001', createdByName: 'A', createdAt: '', templateVersion: 3, items: [{ _id: 'i1', customerId: 'c1', customerName: 'Khách c1', email: 'c1@x.vn', cc: [], status: 'SENT', attempts: 2, lastError: null, sentAt: '', totalRemaining: 1, subject: '', html: '' }] })
    const wrapper = await mountModal(['c1'])
    await wrapper.find('[data-test="ack"]').setValue(true)
    const vm = wrapper.vm as unknown as { send: () => Promise<void>; openConfirm: () => void }
    vm.openConfirm()
    await vm.send()
    await flushPromises()
    await wrapper.find('[data-retry="i1"]').trigger('click')
    await flushPromises()
    expect(svc.retryItem).toHaveBeenCalledWith('b1', 'i1')
    expect(svc.getBatch).toHaveBeenCalledWith('b1')
    expect(wrapper.text()).toContain('Đã gửi')
    wrapper.unmount()
    vi.useRealTimers()
  })
})
