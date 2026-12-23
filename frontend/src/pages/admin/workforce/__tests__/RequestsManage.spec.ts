import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

vi.mock('@/utils/api', () => ({ default: {} }))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }))
vi.mock('vue-toastification', () => ({ useToast: () => toast }))
const auth = vi.hoisted(() => ({ user: { _id: 'u-admin', role: 'ADMIN' } }))
vi.mock('@/stores/auth', () => ({ useAuthStore: () => auth }))
vi.mock('@/services/user.service', () => ({ userService: { getAll: vi.fn().mockResolvedValue({ data: [] }) } }))
vi.mock('@/services/workforce.service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/workforce.service')>()
  return {
    ...actual,
    workforceService: {
      listEmployees: vi.fn(),
      listLeave: vi.fn(),
      listOvertime: vi.fn(),
      reviewLeave: vi.fn(),
      reviewOvertime: vi.fn(),
      leaveSummary: vi.fn(),
    },
  }
})

import RequestsManage from '../RequestsManage.vue'
import { workforceService } from '@/services/workforce.service'
import { __resetEmployeeDirectory } from '@/components/admin/workforce/useEmployeeDirectory'

const svc = vi.mocked(workforceService)
const stubs = { teleport: true, RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } }
const pageOf = (data: unknown[]) => ({ data, total: data.length, page: 1, limit: 20 }) as never
const leave = (over: Record<string, unknown> = {}) => ({
  _id: 'l1',
  employee: 'e1',
  requestedBy: 'u-staff',
  type: 'ANNUAL',
  fromDate: '2026-12-24',
  toDate: '2026-12-24',
  halfDay: 'AM',
  reason: 'Việc gia đình',
  status: 'REQUESTED',
  reviewedBy: null,
  reviewedAt: null,
  reviewReason: null,
  revision: 3,
  createdAt: '2026-12-22T02:00:00.000Z',
  ...over,
})

describe('RequestsManage — leave review', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    __resetEmployeeDirectory()
    svc.listEmployees.mockResolvedValue(pageOf([]))
    svc.listOvertime.mockResolvedValue(pageOf([]))
  })

  it('approve calls POST leave/:id/review with decision, reason and revision', async () => {
    svc.listLeave.mockResolvedValue(pageOf([leave()]))
    svc.reviewLeave.mockResolvedValue({} as never)
    const wrapper = mount(RequestsManage, { global: { stubs } })
    await flushPromises()
    await wrapper.findAll('[data-test=approve-request]')[0]!.trigger('click')
    await wrapper.get('[data-test=reason-input]').setValue('Đồng ý')
    await wrapper.get('[data-test=reason-confirm]').trigger('click')
    await flushPromises()
    expect(svc.reviewLeave).toHaveBeenCalledWith('l1', { decision: 'APPROVED', reason: 'Đồng ý', expectedRevision: 3 })
    expect(svc.reviewOvertime).not.toHaveBeenCalled()
  })

  it('disables review of the reviewer’s own request', async () => {
    svc.listLeave.mockResolvedValue(pageOf([leave({ requestedBy: 'u-admin' })]))
    const wrapper = mount(RequestsManage, { global: { stubs } })
    await flushPromises()
    const btn = wrapper.findAll('[data-test=approve-request]')[0]!
    expect(btn.attributes('disabled')).toBeDefined()
  })
})
