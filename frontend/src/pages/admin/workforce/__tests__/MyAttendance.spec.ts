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
      myAttendance: vi.fn(),
      myTimesheet: vi.fn(),
      clockIn: vi.fn(),
      clockOut: vi.fn(),
      requestAdjustment: vi.fn(),
    },
  }
})

import MyAttendance from '../MyAttendance.vue'
import { workforceService } from '@/services/workforce.service'

const svc = vi.mocked(workforceService)
const stubs = { RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' }, teleport: true }

const NO_PROFILE = { statusCode: 404, message: 'Chưa có hồ sơ nhân viên' }
function page(data: unknown[]) {
  return { data, total: data.length, page: 1, limit: 10, from: '2026-11-23', to: '2026-12-23', serverTime: '2026-12-23T00:56:00.000Z' } as never
}
const timesheet = {
  employeeId: 'e1',
  from: '2026-12-01',
  to: '2026-12-31',
  graceMinutes: 0,
  days: [],
  totals: {
    workedMinutes: 0,
    lateMinutes: 0,
    earlyLeaveMinutes: 0,
    missingClockOutCount: 0,
    scheduledDays: 0,
    workedDays: 0,
    leaveDays: 0,
    leaveDaysByType: {},
    overtimeMinutes: 0,
    absentDays: 0,
  },
  definition: 'Phút làm = …',
  limitations: ['Chỉ báo số phút'],
}
const openRecord = {
  _id: 'r1',
  employee: 'e1',
  workDate: '2026-12-23',
  clockInAt: '2026-12-23T01:05:00.000Z',
  clockOutAt: null,
  status: 'OPEN',
  source: 'SELF',
  note: null,
  original: null,
  revision: 1,
  workedMinutes: null,
}
const closedRecord = { ...openRecord, _id: 'r0', workDate: '2026-12-22', clockInAt: '2026-12-22T01:00:00.000Z', clockOutAt: '2026-12-22T10:00:00.000Z', status: 'SUBMITTED', revision: 2, workedMinutes: 540 }

describe('MyAttendance page', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    svc.myTimesheet.mockResolvedValue(timesheet as never)
  })

  it('shows the no-profile message and nothing else when the user has no employee profile', async () => {
    svc.myAttendance.mockRejectedValue(NO_PROFILE)
    const wrapper = mount(MyAttendance, { global: { stubs } })
    await flushPromises()
    expect(wrapper.get('[data-test=no-profile]').text()).toContain('Bạn chưa có hồ sơ nhân viên, liên hệ quản lý')
    expect(wrapper.find('[data-test=clock-card]').exists()).toBe(false)
    expect(svc.myTimesheet).not.toHaveBeenCalled()
  })

  it('clock-in: calls the API once, shows the server time and reloads records and timesheet', async () => {
    svc.myAttendance.mockResolvedValue(page([closedRecord]))
    svc.clockIn.mockResolvedValue(openRecord as never)
    const wrapper = mount(MyAttendance, { global: { stubs } })
    await flushPromises()
    // Default month comes from the server range end (2026-12-23).
    expect(svc.myTimesheet).toHaveBeenCalledWith('2026-12-01', '2026-12-31')
    expect(wrapper.findAll('[data-test=my-records] li')).toHaveLength(1)

    svc.myAttendance.mockResolvedValue(page([openRecord, closedRecord]))
    await wrapper.get('[data-test=clock-in]').trigger('click')
    await flushPromises()
    expect(svc.clockIn).toHaveBeenCalledTimes(1)
    // 01:05Z = 08:05 Vietnam time from the response.
    expect(wrapper.get('[data-test=clock-time]').text()).toBe('08:05')
    expect(wrapper.get('[data-test=clock-status]').text()).toContain('Đang trong ca từ 08:05')
    expect(wrapper.find('[data-test=clock-out]').exists()).toBe(true)
    expect(svc.myTimesheet).toHaveBeenCalledTimes(2)
    expect(wrapper.findAll('[data-test=my-records] li')).toHaveLength(2)
  })

  it('shows the backend message when clock-in is refused', async () => {
    svc.myAttendance.mockResolvedValue(page([]))
    svc.clockIn.mockRejectedValue({ statusCode: 409, message: 'Kỳ chấm công 2026-12 đã khóa; không thể thêm hoặc sửa dữ liệu' })
    const wrapper = mount(MyAttendance, { global: { stubs } })
    await flushPromises()
    await wrapper.get('[data-test=clock-in]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-test=clock-error]').text()).toContain('đã khóa')
  })

  it('requests an adjustment with the record revision and a +07:00 instant', async () => {
    svc.myAttendance.mockResolvedValue(page([closedRecord]))
    svc.requestAdjustment.mockResolvedValue({} as never)
    const wrapper = mount(MyAttendance, { global: { stubs } })
    await flushPromises()
    await wrapper.get('[data-test=request-adjustment]').trigger('click')
    await wrapper.get('[data-test=adj-in]').setValue('2026-12-22T07:55')
    await wrapper.get('[data-test=adj-reason]').setValue('Quên bấm vào ca')
    await wrapper.get('[data-test=adj-submit]').trigger('click')
    await flushPromises()
    expect(svc.requestAdjustment).toHaveBeenCalledWith('r0', {
      clockInAt: '2026-12-22T07:55:00+07:00',
      clockOutAt: '2026-12-22T17:00:00+07:00',
      reason: 'Quên bấm vào ca',
      expectedRevision: 2,
    })
  })
})
