import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import Cashbook from '../Cashbook.vue'
import { financeService } from '@/services/finance.service'

const toastMock = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
}))

vi.mock('vue-toastification', () => ({
  useToast: () => toastMock,
}))

vi.mock('@/services/finance.service', () => ({
  financeService: {
    getAccounts: vi.fn(),
    getEntries: vi.fn(),
    getPayables: vi.fn(),
    getReceivables: vi.fn(),
    getAgingReport: vi.fn(),
    getPendingCodOrders: vi.fn(),
    getCodBatches: vi.fn(),
    reconcileCodStatement: vi.fn(),
    createEntry: vi.fn(),
    reverseEntry: vi.fn(),
    paySupplier: vi.fn(),
    collectCustomerPayment: vi.fn(),
    exportEntries: vi.fn(),
  },
}))

/** DI-11: hoàn đảo phiếu trả NCC / thu nợ khách sỉ trên màn Sổ quỹ */
describe('Cashbook.vue — hoàn đảo phiếu gắn công nợ (DI-11)', () => {
  const supplierPaymentEntry = {
    _id: 'entry_pay_01',
    entryCode: 'PC261217-0001',
    account: { _id: 'acc_cash', code: 'CASH', name: 'Quỹ tiền mặt', type: 'CASH_DRAWER' },
    direction: 'OUT',
    category: 'SUPPLIER_PAYMENT',
    amount: 4000000,
    referenceType: 'SUPPLIER_PAYABLE',
    referenceId: 'GRN-001',
    partnerName: 'NCC Sách Việt',
    status: 'POSTED',
    postedAt: '2026-12-17T03:00:00Z',
    createdAt: '2026-12-17T03:00:00Z',
  }
  const expenseEntry = {
    ...supplierPaymentEntry,
    _id: 'entry_exp_01',
    entryCode: 'PC261217-0002',
    category: 'OTHER_EXPENSE',
    referenceType: undefined,
    referenceId: undefined,
  }

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(financeService.getAccounts).mockResolvedValue([] as any)
    vi.mocked(financeService.getEntries).mockResolvedValue({
      data: [supplierPaymentEntry, expenseEntry],
      total: 2,
    } as any)
    vi.mocked(financeService.getPayables).mockResolvedValue({ data: [], total: 0 } as any)
    vi.mocked(financeService.getReceivables).mockResolvedValue({ data: [], total: 0 } as any)
    vi.mocked(financeService.getAgingReport).mockResolvedValue({ totalOutstanding: 0 } as any)
    vi.mocked(financeService.getPendingCodOrders).mockResolvedValue([] as any)
    vi.mocked(financeService.getCodBatches).mockResolvedValue([] as any)
  })

  async function openReverse(wrapper: ReturnType<typeof mount>, index: number) {
    // Chỉ có 1 thao tác nên RowActions hiển thị thành nút chính có chữ
    const buttons = wrapper
      .findAll('[data-row-actions] > button')
      .filter((b) => b.text().includes('Hoàn đảo'))
    expect(buttons.length).toBe(2)
    await buttons[index].trigger('click')
    await flushPromises()
  }

  it('báo trước người dùng rằng công nợ sẽ được cộng lại khi đảo phiếu trả NCC', async () => {
    const wrapper = mount(Cashbook)
    await flushPromises()
    await openReverse(wrapper, 0)

    expect(wrapper.text()).toContain('Hoàn Đảo Phiếu Thu Chi')
    expect(wrapper.text()).toContain('số tiền sẽ được cộng lại vào khoản công nợ tương ứng')
  })

  it('không hiện ghi chú công nợ với phiếu chi phí thông thường', async () => {
    const wrapper = mount(Cashbook)
    await flushPromises()
    await openReverse(wrapper, 1)

    expect(wrapper.text()).toContain('Hoàn Đảo Phiếu Thu Chi')
    expect(wrapper.text()).not.toContain('cộng lại vào khoản công nợ')
  })

  it('gửi idempotency key, báo số tiền đã khôi phục và tải lại công nợ NCC', async () => {
    vi.mocked(financeService.reverseEntry).mockResolvedValue({
      original: { ...supplierPaymentEntry, status: 'REVERSED' },
      reversal: { ...supplierPaymentEntry, _id: 'rev_01', entryCode: 'PT261217-0001', direction: 'IN' },
      debtAdjustment: {
        kind: 'SUPPLIER_PAYABLE',
        debtId: 'payable_01',
        invoiceCode: 'GRN-001',
        restoredAmount: 4000000,
        paidAmount: 0,
        remainingAmount: 10000000,
        status: 'UNPAID',
      },
    } as any)

    const wrapper = mount(Cashbook)
    await flushPromises()
    await openReverse(wrapper, 0)
    vi.mocked(financeService.getPayables).mockClear()
    vi.mocked(financeService.getReceivables).mockClear()

    await wrapper.find('textarea').setValue('Chi nhầm số tiền')
    await wrapper.find('form').trigger('submit.prevent')
    await flushPromises()

    expect(financeService.reverseEntry).toHaveBeenCalledTimes(1)
    const [id, reason, key] = vi.mocked(financeService.reverseEntry).mock.calls[0]
    expect(id).toBe('entry_pay_01')
    expect(reason).toBe('Chi nhầm số tiền')
    expect(key).toMatch(/^reverse_entry_pay_01_\d+$/)

    const message = toastMock.success.mock.calls[0][0] as string
    expect(message).toContain('GRN-001')
    expect(message).toContain('4.000.000')
    expect(financeService.getPayables).toHaveBeenCalled()
    expect(financeService.getReceivables).not.toHaveBeenCalled()
  })

  it('đảo phiếu không gắn công nợ: thông báo thường, không tải lại công nợ', async () => {
    vi.mocked(financeService.reverseEntry).mockResolvedValue({
      original: { ...expenseEntry, status: 'REVERSED' },
      reversal: { ...expenseEntry, _id: 'rev_02', direction: 'IN' },
      debtAdjustment: null,
    } as any)

    const wrapper = mount(Cashbook)
    await flushPromises()
    await openReverse(wrapper, 1)
    vi.mocked(financeService.getPayables).mockClear()

    await wrapper.find('textarea').setValue('Nhập trùng')
    await wrapper.find('form').trigger('submit.prevent')
    await flushPromises()

    expect(toastMock.success).toHaveBeenCalledWith('Hoàn đảo phiếu thành công')
    expect(financeService.getPayables).not.toHaveBeenCalled()
  })
})
