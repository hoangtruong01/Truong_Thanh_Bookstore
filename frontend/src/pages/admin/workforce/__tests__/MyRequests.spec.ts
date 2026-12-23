import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

vi.mock('@/utils/api', () => ({ default: {} }))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }))
vi.mock('vue-toastification', () => ({ useToast: () => toast }))
vi.mock('@/services/workforce.service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/workforce.service')>()
  return {
    ...actual,
    workforceService: {
      myLeave: vi.fn(),
      myOvertime: vi.fn(),
      myLeaveSummary: vi.fn(),
      createLeave: vi.fn(),
      cancelLeave: vi.fn(),
      createOvertime: vi.fn(),
      cancelOvertime: vi.fn(),
    },
  }
})

import MyRequests from '../MyRequests.vue'
import { workforceService } from '@/services/workforce.service'

const svc = vi.mocked(workforceService)
const stubs = { teleport: true }
const SERVER_TIME = '2026-12-23T01:00:00.000Z'
const summary = {
  employeeId: 'e1',
  from: '2026-01-01',
  to: '2026-12-31',
  approvedDaysByType: { ANNUAL: 1, SICK: 0, STUDY: 0 },
  totalApprovedDays: 1,
  requestCount: 1,
  definition: 'Số ngày nghỉ ĐÃ DUYỆT…',
  limitations: ['Không phải số ngày phép còn lại.'],
}
const pending = {
  _id: 'l1',
  employee: 'e1',
  requestedBy: 'u1',
  type: 'ANNUAL',
  fromDate: '2026-12-28',
  toDate: '2026-12-28',
  halfDay: null,
  reason: 'Việc nhà',
  status: 'REQUESTED',
  reviewedBy: null,
  reviewedAt: null,
  reviewReason: null,
  revision: 2,
  createdAt: '2026-12-20T01:00:00.000Z',
}
const pageOf = (data: unknown[]) => ({ data, total: data.length, page: 1, limit: 10, serverTime: SERVER_TIME }) as never

describe('MyRequests page', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    svc.myLeave.mockResolvedValue(pageOf([pending]))
    svc.myOvertime.mockResolvedValue(pageOf([]))
    svc.myLeaveSummary.mockResolvedValue(summary as never)
  })

  it('shows the no-profile message', async () => {
    svc.myLeave.mockRejectedValue({ statusCode: 404, message: 'Chưa có hồ sơ nhân viên' })
    const wrapper = mount(MyRequests, { global: { stubs } })
    await flushPromises()
    expect(wrapper.get('[data-test=no-profile]').text()).toContain('Bạn chưa có hồ sơ nhân viên, liên hệ quản lý')
    expect(wrapper.find('[data-test=open-create]').exists()).toBe(false)
  })

  it('offers exactly the leave types the backend reports and creates a half-day leave', async () => {
    svc.createLeave.mockResolvedValue({} as never)
    const wrapper = mount(MyRequests, { global: { stubs } })
    await flushPromises()
    expect(svc.myLeaveSummary).toHaveBeenCalledWith('2026-01-01', '2026-12-31')
    await wrapper.get('[data-test=open-create]').trigger('click')
    const options = wrapper.findAll('[data-test=leave-type] option').filter((o) => o.attributes('disabled') === undefined)
    expect(options.map((o) => o.attributes('value'))).toEqual(['ANNUAL', 'SICK', 'STUDY'])
    await wrapper.get('[data-test=leave-type]').setValue('SICK')
    await wrapper.get('[data-test=leave-from]').setValue('2026-12-24')
    await wrapper.get('[data-test=leave-to]').setValue('2026-12-24')
    await wrapper.get('[data-test=leave-halfday]').setValue('PM')
    await wrapper.get('[data-test=leave-reason]').setValue('Khám bệnh')
    await wrapper.get('[data-test=leave-form]').trigger('submit')
    await flushPromises()
    expect(svc.createLeave).toHaveBeenCalledWith({ type: 'SICK', fromDate: '2026-12-24', toDate: '2026-12-24', halfDay: 'PM', reason: 'Khám bệnh' })
    expect(toast.success).toHaveBeenCalled()
  })

  it('keeps the form open and shows the backend reason when creation is refused', async () => {
    svc.createLeave.mockRejectedValue({ statusCode: 409, message: 'Trùng với đơn nghỉ 2026-12-28–2026-12-28 đang chờ duyệt hoặc đã duyệt' })
    const wrapper = mount(MyRequests, { global: { stubs } })
    await flushPromises()
    await wrapper.get('[data-test=open-create]').trigger('click')
    await wrapper.get('[data-test=leave-from]').setValue('2026-12-28')
    await wrapper.get('[data-test=leave-to]').setValue('2026-12-28')
    await wrapper.get('[data-test=leave-reason]').setValue('Nghỉ thêm')
    await wrapper.get('[data-test=leave-form]').trigger('submit')
    await flushPromises()
    expect(wrapper.get('[data-test=form-error]').text()).toContain('Trùng với đơn nghỉ')
  })

  it('does not send a half day for a multi-day leave and validates the reason client-side', async () => {
    svc.createLeave.mockResolvedValue({} as never)
    const wrapper = mount(MyRequests, { global: { stubs } })
    await flushPromises()
    await wrapper.get('[data-test=open-create]').trigger('click')
    await wrapper.get('[data-test=leave-from]').setValue('2026-12-24')
    await wrapper.get('[data-test=leave-to]').setValue('2026-12-26')
    await wrapper.get('[data-test=leave-reason]').setValue('ab')
    await wrapper.get('[data-test=leave-form]').trigger('submit')
    expect(svc.createLeave).not.toHaveBeenCalled()
    expect(wrapper.get('[data-test=form-error]').text()).toContain('tối thiểu 3')
    await wrapper.get('[data-test=leave-reason]').setValue('Về quê')
    await wrapper.get('[data-test=leave-form]').trigger('submit')
    await flushPromises()
    expect(svc.createLeave).toHaveBeenCalledWith({ type: 'ANNUAL', fromDate: '2026-12-24', toDate: '2026-12-26', reason: 'Về quê' })
  })

  it('cancels a pending leave with a reason and the request revision', async () => {
    svc.cancelLeave.mockResolvedValue({} as never)
    const wrapper = mount(MyRequests, { global: { stubs } })
    await flushPromises()
    await wrapper.get('[data-test=cancel-request]').trigger('click')
    await wrapper.get('[data-test=reason-input]').setValue('Đổi kế hoạch')
    await wrapper.get('[data-test=reason-confirm]').trigger('click')
    await flushPromises()
    expect(svc.cancelLeave).toHaveBeenCalledWith('l1', { reason: 'Đổi kế hoạch', expectedRevision: 2 })
  })

  it('creates an overtime request (timing left to the backend)', async () => {
    svc.createOvertime.mockResolvedValue({} as never)
    const wrapper = mount(MyRequests, { global: { stubs } })
    await flushPromises()
    await wrapper.get('[data-tab=overtime]').trigger('click')
    await wrapper.get('[data-test=open-create]').trigger('click')
    await wrapper.get('[data-test=ot-minutes]').setValue('90')
    await wrapper.get('[data-test=ot-reason]').setValue('Kiểm kê cuối năm')
    await wrapper.get('[data-test=overtime-form]').trigger('submit')
    await flushPromises()
    // Default date = server "today" in Vietnam (2026-12-23 08:00).
    expect(svc.createOvertime).toHaveBeenCalledWith({ workDate: '2026-12-23', minutes: 90, reason: 'Kiểm kê cuối năm' })
  })
})
