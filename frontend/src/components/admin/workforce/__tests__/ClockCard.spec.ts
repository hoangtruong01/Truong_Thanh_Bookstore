import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

vi.mock('@/utils/api', () => ({ default: {} }))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }))
vi.mock('vue-toastification', () => ({ useToast: () => toast }))
vi.mock('@/services/workforce.service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/workforce.service')>()
  return {
    ...actual,
    workforceService: { myAttendance: vi.fn(), clockIn: vi.fn(), clockOut: vi.fn(), myLeave: vi.fn(), myOvertime: vi.fn() },
  }
})

import ClockCard from '../ClockCard.vue'
import MyRequestsCard from '../MyRequestsCard.vue'
import { workforceService } from '@/services/workforce.service'

const svc = vi.mocked(workforceService)
const stubs = { RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' }, teleport: true }

function page(data: unknown[], serverTime = '2026-12-23T00:56:00.000Z') {
  return { data, total: data.length, page: 1, limit: 20, from: '2026-11-23', to: '2026-12-23', serverTime } as never
}
const openRecord = {
  _id: 'r1',
  employee: 'e1',
  workDate: '2026-12-23',
  clockInAt: '2026-12-23T01:02:00.000Z',
  clockOutAt: null,
  status: 'OPEN',
  source: 'SELF',
  revision: 1,
  workedMinutes: null,
}

describe('ClockCard', () => {
  beforeEach(() => vi.clearAllMocks())

  it('shows the server time of the last response and refresh() reloads the state', async () => {
    svc.myAttendance.mockResolvedValueOnce(page([]))
    const wrapper = mount(ClockCard, { global: { stubs } })
    await flushPromises()
    expect(svc.myAttendance).toHaveBeenCalledTimes(1)
    // 00:56Z = 07:56 in Vietnam, taken from the response, not from the browser clock.
    expect(wrapper.get('[data-test=clock-time]').text()).toBe('07:56')
    expect(wrapper.get('[data-test=clock-status]').text()).toContain('Chưa vào ca')
    expect(wrapper.find('[data-test=clock-in]').exists()).toBe(true)
    expect(wrapper.get('[data-test=clock-link]').attributes('href')).toBe('/admin/workforce/my-attendance')

    // Another device clocked in meanwhile: refresh() must pick it up.
    svc.myAttendance.mockResolvedValueOnce(page([openRecord], '2026-12-23T01:10:00.000Z'))
    await (wrapper.vm as unknown as { refresh: () => Promise<void> }).refresh()
    await flushPromises()
    expect(svc.myAttendance).toHaveBeenCalledTimes(2)
    expect(wrapper.get('[data-test=clock-status]').text()).toContain('Đang trong ca từ 08:02')
    expect(wrapper.find('[data-test=clock-out]').exists()).toBe(true)
  })

  it('clocks in once even on a double click and shows the time the server recorded', async () => {
    svc.myAttendance.mockResolvedValueOnce(page([])).mockResolvedValue(page([openRecord]))
    let resolve!: (v: unknown) => void
    svc.clockIn.mockReturnValue(new Promise((r) => (resolve = r)) as never)
    const wrapper = mount(ClockCard, { global: { stubs } })
    await flushPromises()
    await wrapper.get('[data-test=clock-in]').trigger('click')
    await wrapper.get('[data-test=clock-in]').trigger('click')
    resolve(openRecord)
    await flushPromises()
    expect(svc.clockIn).toHaveBeenCalledTimes(1)
    expect(wrapper.get('[data-test=clock-time]').text()).toBe('08:02')
    expect(wrapper.emitted('changed')).toHaveLength(1)
    expect(toast.success).toHaveBeenCalledWith('Đã vào ca lúc 08:02')
  })

  it('shows the no-profile state', async () => {
    svc.myAttendance.mockRejectedValue({ statusCode: 404, message: 'Chưa có hồ sơ nhân viên' })
    const wrapper = mount(ClockCard, { global: { stubs } })
    await flushPromises()
    expect(wrapper.get('[data-test=no-profile]').text()).toContain('Bạn chưa có hồ sơ nhân viên, liên hệ quản lý')
    expect(wrapper.find('[data-test=clock-in]').exists()).toBe(false)
  })
})

describe('MyRequestsCard', () => {
  beforeEach(() => vi.clearAllMocks())

  it('lists pending requests first, links to create and exposes refresh()', async () => {
    const leave = {
      _id: 'l1',
      type: 'ANNUAL',
      fromDate: '2026-12-28',
      toDate: '2026-12-28',
      halfDay: null,
      status: 'REQUESTED',
      createdAt: '2026-12-20T01:00:00Z',
    }
    const ot = { _id: 'o1', workDate: '2026-12-20', minutes: 90, status: 'APPROVED', createdAt: '2026-12-21T01:00:00Z' }
    svc.myLeave.mockImplementation(() => Promise.resolve({ data: [leave], total: 1 } as never))
    svc.myOvertime.mockImplementation((p) => Promise.resolve((p?.status ? { data: [], total: 0 } : { data: [ot], total: 1 }) as never))
    const wrapper = mount(MyRequestsCard, { global: { stubs } })
    await flushPromises()
    const items = wrapper.findAll('[data-test=request-items] li')
    expect(items).toHaveLength(2)
    expect(items[0].text()).toContain('Nghỉ phép năm')
    expect(items[0].text()).toContain('Chờ duyệt')
    expect(items[1].text()).toContain('1 giờ 30 phút')
    expect(wrapper.text()).toContain('1 đơn đang chờ duyệt')
    expect(wrapper.get('[data-test=create-request-link]').attributes('href')).toBe('/admin/workforce/my-requests')
    await (wrapper.vm as unknown as { refresh: () => Promise<void> }).refresh()
    // 2 calls per load (pending + recent), mount + refresh.
    expect(svc.myLeave).toHaveBeenCalledTimes(4)
  })

  it('shows the no-profile state', async () => {
    svc.myLeave.mockRejectedValue({ statusCode: 404, message: 'Chưa có hồ sơ nhân viên' })
    svc.myOvertime.mockRejectedValue({ statusCode: 404, message: 'Chưa có hồ sơ nhân viên' })
    const wrapper = mount(MyRequestsCard, { global: { stubs } })
    await flushPromises()
    expect(wrapper.find('[data-test=no-profile]').exists()).toBe(true)
    expect(wrapper.find('[data-test=create-request-link]').exists()).toBe(false)
  })
})
