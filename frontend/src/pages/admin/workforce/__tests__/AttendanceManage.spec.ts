import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

vi.mock('@/utils/api', () => ({ default: {} }))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }))
vi.mock('vue-toastification', () => ({ useToast: () => toast }))
const auth = vi.hoisted(() => ({ user: { _id: 'u-admin', role: 'ADMIN' } as { _id: string; role: string } }))
vi.mock('@/stores/auth', () => ({ useAuthStore: () => auth }))
vi.mock('@/services/user.service', () => ({ userService: { getAll: vi.fn().mockResolvedValue({ data: [] }) } }))
vi.mock('@/services/workforce.service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/workforce.service')>()
  return {
    ...actual,
    workforceService: {
      listEmployees: vi.fn(),
      listAttendance: vi.fn(),
      listAdjustments: vi.fn(),
      listLockedPeriods: vi.fn(),
      lockPeriod: vi.fn(),
      unlockPeriod: vi.fn(),
    },
  }
})

import AttendanceManage from '../AttendanceManage.vue'
import { workforceService } from '@/services/workforce.service'
import { __resetEmployeeDirectory } from '@/components/admin/workforce/useEmployeeDirectory'

const svc = vi.mocked(workforceService)
const stubs = { teleport: true, RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } }
const empty = { data: [], total: 0, page: 1, limit: 20, from: '2026-11-23', to: '2026-12-23' } as never
const locked = [{ _id: 'p1', period: '2026-11', locked: true, lockedBy: 'u-super', lockedAt: '2026-12-01T02:00:00.000Z', revision: 1 }]

async function openPeriods() {
  const wrapper = mount(AttendanceManage, { global: { stubs } })
  await flushPromises()
  await wrapper.get('[data-tab=periods]').trigger('click')
  await flushPromises()
  return wrapper
}

describe('AttendanceManage — period locks', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    __resetEmployeeDirectory()
    svc.listEmployees.mockResolvedValue(empty)
    svc.listAttendance.mockResolvedValue(empty)
    svc.listAdjustments.mockResolvedValue(empty)
    svc.listLockedPeriods.mockResolvedValue(locked as never)
  })

  it('hides unlock for ADMIN and explains who may unlock', async () => {
    auth.user = { _id: 'u-admin', role: 'ADMIN' }
    const wrapper = await openPeriods()
    expect(wrapper.get('[data-test=locked-periods]').text()).toContain('Kỳ 2026-11')
    expect(wrapper.find('[data-test=unlock-period]').exists()).toBe(false)
    expect(wrapper.find('[data-test=unlock-hint]').exists()).toBe(true)
  })

  it('shows unlock for SUPER_ADMIN and sends the reason', async () => {
    auth.user = { _id: 'u-super', role: 'SUPER_ADMIN' }
    svc.unlockPeriod.mockResolvedValue({} as never)
    const wrapper = await openPeriods()
    expect(wrapper.find('[data-test=unlock-hint]').exists()).toBe(false)
    await wrapper.get('[data-test=unlock-period]').trigger('click')
    await wrapper.get('[data-test=reason-input]').setValue('Sửa công tháng 11')
    await wrapper.get('[data-test=reason-confirm]').trigger('click')
    await flushPromises()
    expect(svc.unlockPeriod).toHaveBeenCalledWith('2026-11', 'Sửa công tháng 11')
  })

  it('shows the backend 409 reason when a lock is refused', async () => {
    auth.user = { _id: 'u-admin', role: 'ADMIN' }
    svc.lockPeriod.mockRejectedValue({ statusCode: 409, message: 'Còn 1 lượt chấm công chưa kết thúc hoặc chưa duyệt trong kỳ 2026-12' })
    const wrapper = await openPeriods()
    await wrapper.get('[data-test=lock-period-input]').setValue('2026-12')
    await wrapper.get('[data-test=lock-period]').trigger('click')
    await wrapper.get('[data-test=reason-input]').setValue('Chốt công tháng 12')
    await wrapper.get('[data-test=reason-confirm]').trigger('click')
    await flushPromises()
    expect(svc.lockPeriod).toHaveBeenCalledWith('2026-12', 'Chốt công tháng 12')
    expect(wrapper.get('[data-test=lock-block-reason]').text()).toContain('Còn 1 lượt chấm công')
  })
})
