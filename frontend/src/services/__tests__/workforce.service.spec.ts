import { describe, it, expect, vi, beforeEach } from 'vitest'

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn() }))
vi.mock('@/utils/api', () => ({ default: api }))

import { workforceService, isNoProfileError, wfErrorMessage, wfErrorStatus } from '../workforce.service'

const quiet = { skipGlobalErrorHandler: true }
const envelope = (data: unknown, meta: unknown = null, timestamp = '2026-12-23T01:00:00.000Z') => ({
  success: true,
  data,
  meta,
  timestamp,
})

describe('workforceService', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    api.get.mockResolvedValue(envelope([], { page: 1, limit: 25, total: 0 }))
    api.post.mockResolvedValue(envelope({}))
    api.put.mockResolvedValue(envelope({}))
    api.patch.mockResolvedValue(envelope({}))
  })

  it('clock-in/out post to the self-service routes and unwrap the record', async () => {
    const rec = { _id: 'r1', clockInAt: '2026-12-23T01:00:00.000Z' }
    api.post.mockResolvedValue(envelope(rec))
    await expect(workforceService.clockIn()).resolves.toEqual(rec)
    await workforceService.clockOut('Hết ca')
    expect(api.post).toHaveBeenNthCalledWith(1, '/workforce/attendance/me/clock-in', {}, quiet)
    expect(api.post).toHaveBeenNthCalledWith(2, '/workforce/attendance/me/clock-out', { note: 'Hết ca' }, quiet)
  })

  it('myAttendance maps meta (from/to) and the envelope timestamp as server time', async () => {
    api.get.mockResolvedValue(
      envelope([{ _id: 'r1' }], { page: 2, limit: 10, total: 11, totalPages: 2, from: '2026-11-23', to: '2026-12-23' }),
    )
    const page = await workforceService.myAttendance({ page: 2, limit: 10 })
    expect(api.get).toHaveBeenCalledWith('/workforce/attendance/me', { ...quiet, params: { page: 2, limit: 10 } })
    expect(page).toEqual({
      data: [{ _id: 'r1' }],
      total: 11,
      page: 2,
      limit: 10,
      from: '2026-11-23',
      to: '2026-12-23',
      serverTime: '2026-12-23T01:00:00.000Z',
    })
  })

  it('drops empty filters from list queries', async () => {
    await workforceService.listAttendance({ page: 1, limit: 20, employeeId: '', status: undefined, from: '2026-12-01' })
    expect(api.get).toHaveBeenCalledWith('/workforce/attendance', { ...quiet, params: { page: 1, limit: 20, from: '2026-12-01' } })
  })

  it('timesheets send employeeId/from/to', async () => {
    api.get.mockResolvedValue(envelope({ days: [], totals: {} }))
    await workforceService.myTimesheet('2026-12-01', '2026-12-31')
    await workforceService.timesheet('e1', '2026-12-01', '2026-12-31')
    expect(api.get).toHaveBeenCalledWith('/workforce/attendance/me/timesheet', { ...quiet, params: { from: '2026-12-01', to: '2026-12-31' } })
    expect(api.get).toHaveBeenCalledWith('/workforce/attendance/timesheet', {
      ...quiet,
      params: { employeeId: 'e1', from: '2026-12-01', to: '2026-12-31' },
    })
  })

  it('adjustments: staff request, SUPER_ADMIN direct adjust and admin review', async () => {
    const adj = { clockInAt: '2026-12-23T08:00:00+07:00', clockOutAt: '2026-12-23T17:00:00+07:00', reason: 'Quên bấm', expectedRevision: 2 }
    await workforceService.requestAdjustment('r1', adj)
    await workforceService.directAdjust('r1', adj)
    await workforceService.reviewAdjustment('a1', { decision: 'APPROVED', reason: 'Đúng', expectedRevision: 1 })
    expect(api.post).toHaveBeenCalledWith('/workforce/attendance/r1/adjustments', adj, quiet)
    expect(api.post).toHaveBeenCalledWith('/workforce/attendance/r1/adjust', adj, quiet)
    expect(api.post).toHaveBeenCalledWith(
      '/workforce/attendance/adjustments/a1/review',
      { decision: 'APPROVED', reason: 'Đúng', expectedRevision: 1 },
      quiet,
    )
  })

  it('attendance review, manual entry and history', async () => {
    const manual = { employeeId: 'e1', clockInAt: '2026-12-22T08:00:00+07:00', clockOutAt: '2026-12-22T12:00:00+07:00', reason: 'Máy hỏng' }
    await workforceService.createManualAttendance(manual)
    await workforceService.reviewAttendance('r1', { decision: 'REJECTED', reason: 'Sai giờ', expectedRevision: 3 })
    await workforceService.attendanceHistory('r1', { page: 1, limit: 20 })
    expect(api.post).toHaveBeenCalledWith('/workforce/attendance', manual, quiet)
    expect(api.post).toHaveBeenCalledWith('/workforce/attendance/r1/review', { decision: 'REJECTED', reason: 'Sai giờ', expectedRevision: 3 }, quiet)
    expect(api.get).toHaveBeenCalledWith('/workforce/attendance/r1/history', { ...quiet, params: { page: 1, limit: 20 } })
  })

  it('period lock/unlock carry the reason; locked list unwraps a plain array', async () => {
    api.get.mockResolvedValue(envelope([{ period: '2026-11', locked: true }]))
    await expect(workforceService.listLockedPeriods()).resolves.toEqual([{ period: '2026-11', locked: true }])
    await workforceService.lockPeriod('2026-11', 'Chốt công')
    await workforceService.unlockPeriod('2026-11', 'Mở lại')
    expect(api.get).toHaveBeenCalledWith('/workforce/attendance/periods', quiet)
    expect(api.post).toHaveBeenCalledWith('/workforce/attendance/periods/2026-11/lock', { reason: 'Chốt công' }, quiet)
    expect(api.post).toHaveBeenCalledWith('/workforce/attendance/periods/2026-11/unlock', { reason: 'Mở lại' }, quiet)
  })

  it('shifts and assignments use POST/PATCH/PUT as the controller declares', async () => {
    const shift = { code: 'SANG', name: 'Ca sáng', startTime: '08:00', endTime: '12:00', overnight: false, breakMinutes: 0 }
    await workforceService.createShift(shift)
    await workforceService.updateShift('s1', { active: false, expectedRevision: 2, reason: 'Ngừng dùng' })
    await workforceService.assignShift({ employeeId: 'e1', workDate: '2026-12-24', shiftId: 's1', reason: 'Lịch tuần' })
    await workforceService.listShifts({ active: true })
    await workforceService.listAssignments({ from: '2026-12-23', to: '2026-12-29' })
    expect(api.post).toHaveBeenCalledWith('/workforce/shifts', shift, quiet)
    expect(api.patch).toHaveBeenCalledWith('/workforce/shifts/s1', { active: false, expectedRevision: 2, reason: 'Ngừng dùng' }, quiet)
    expect(api.put).toHaveBeenCalledWith('/workforce/shifts/assignments', expect.objectContaining({ shiftId: 's1' }), quiet)
    expect(api.get).toHaveBeenCalledWith('/workforce/shifts', { ...quiet, params: { active: true } })
    expect(api.get).toHaveBeenCalledWith('/workforce/shifts/assignments', { ...quiet, params: { from: '2026-12-23', to: '2026-12-29' } })
  })

  it('leave & overtime: create, mine, summary, review and cancel', async () => {
    const leave = { type: 'ANNUAL', fromDate: '2026-12-24', toDate: '2026-12-24', halfDay: 'AM' as const, reason: 'Việc nhà' }
    await workforceService.createLeave(leave)
    await workforceService.myLeave({ status: 'REQUESTED', limit: 5 })
    await workforceService.myLeaveSummary('2026-01-01', '2026-12-31')
    await workforceService.leaveSummary('e1', '2026-01-01', '2026-12-31')
    await workforceService.reviewLeave('l1', { decision: 'APPROVED', reason: 'Đồng ý', expectedRevision: 1 })
    await workforceService.cancelLeave('l1', { reason: 'Đổi lịch', expectedRevision: 1 })
    await workforceService.createOvertime({ workDate: '2026-12-23', minutes: 90, reason: 'Kiểm kê' })
    await workforceService.reviewOvertime('o1', { decision: 'REJECTED', reason: 'Không cần', expectedRevision: 1 })
    await workforceService.cancelOvertime('o1', { reason: 'Nhầm', expectedRevision: 1 })
    expect(api.post).toHaveBeenCalledWith('/workforce/requests/leave', leave, quiet)
    expect(api.get).toHaveBeenCalledWith('/workforce/requests/leave/me', { ...quiet, params: { status: 'REQUESTED', limit: 5 } })
    expect(api.get).toHaveBeenCalledWith('/workforce/requests/leave/me/summary', { ...quiet, params: { from: '2026-01-01', to: '2026-12-31' } })
    expect(api.get).toHaveBeenCalledWith('/workforce/requests/leave/summary', {
      ...quiet,
      params: { employeeId: 'e1', from: '2026-01-01', to: '2026-12-31' },
    })
    expect(api.post).toHaveBeenCalledWith('/workforce/requests/leave/l1/review', { decision: 'APPROVED', reason: 'Đồng ý', expectedRevision: 1 }, quiet)
    expect(api.post).toHaveBeenCalledWith('/workforce/requests/leave/l1/cancel', { reason: 'Đổi lịch', expectedRevision: 1 }, quiet)
    expect(api.post).toHaveBeenCalledWith('/workforce/requests/overtime', { workDate: '2026-12-23', minutes: 90, reason: 'Kiểm kê' }, quiet)
    expect(api.post).toHaveBeenCalledWith('/workforce/requests/overtime/o1/review', expect.objectContaining({ decision: 'REJECTED' }), quiet)
    expect(api.post).toHaveBeenCalledWith('/workforce/requests/overtime/o1/cancel', { reason: 'Nhầm', expectedRevision: 1 }, quiet)
  })

  it('employees: list, create, update (with revision) and history', async () => {
    const profile = {
      employeeCode: 'NV001',
      department: 'Bán hàng',
      position: 'Thu ngân',
      storeCodes: ['Q1'],
      status: 'ACTIVE' as const,
      joinedOn: '2026-12-01',
      reason: 'Tạo hồ sơ',
    }
    await workforceService.listEmployees({ page: 1, limit: 100 })
    await workforceService.createEmployee({ ...profile, userId: 'u1' })
    await workforceService.updateEmployee('e1', { ...profile, expectedRevision: 3 })
    await workforceService.employeeHistory('e1', { page: 1, limit: 20 })
    await workforceService.getMyProfile()
    expect(api.get).toHaveBeenCalledWith('/workforce/employees', { ...quiet, params: { page: 1, limit: 100 } })
    expect(api.post).toHaveBeenCalledWith('/workforce/employees', { ...profile, userId: 'u1' }, quiet)
    expect(api.put).toHaveBeenCalledWith('/workforce/employees/e1', { ...profile, expectedRevision: 3 }, quiet)
    expect(api.get).toHaveBeenCalledWith('/workforce/employees/e1/history', { ...quiet, params: { page: 1, limit: 20 } })
    expect(api.get).toHaveBeenCalledWith('/workforce/employees/me', quiet)
  })
})

describe('error helpers', () => {
  it('detects the no-profile 404 from the HttpExceptionFilter body', () => {
    expect(isNoProfileError({ statusCode: 404, message: 'Chưa có hồ sơ nhân viên' })).toBe(true)
    expect(isNoProfileError({ statusCode: 404, message: 'Không tìm thấy nhân viên' })).toBe(false)
    expect(isNoProfileError({ statusCode: 409, message: 'Chưa có hồ sơ nhân viên' })).toBe(false)
  })

  it('prefers DTO validation details over the generic message', () => {
    expect(wfErrorMessage({ statusCode: 400, message: 'Dữ liệu yêu cầu không hợp lệ', details: ['reason too short'] }, 'x')).toBe('reason too short')
    expect(wfErrorMessage({ statusCode: 409, message: 'Còn 2 lượt chấm công chưa kết thúc', details: {} }, 'x')).toBe(
      'Còn 2 lượt chấm công chưa kết thúc',
    )
    expect(wfErrorMessage({ isNetworkError: true }, 'Lỗi mạng')).toBe('Lỗi mạng')
    expect(wfErrorStatus({ response: { status: 403 } })).toBe(403)
  })
})
