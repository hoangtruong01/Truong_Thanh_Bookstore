// Types for the workforce (HR) API — backend/src/modules/workforce.
// Enums mirror the backend schemas; dates are Vietnam calendar dates 'YYYY-MM-DD',
// instants are ISO strings from the server.

export type EmploymentStatus = 'ACTIVE' | 'ON_LEAVE' | 'INACTIVE' | 'TERMINATED'
export type AttendanceStatus = 'OPEN' | 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'ADJUSTED'
export type AttendanceSource = 'SELF' | 'MANUAL'
export type AdjustmentStatus = 'REQUESTED' | 'APPROVED' | 'REJECTED'
export type RequestStatus = 'REQUESTED' | 'APPROVED' | 'REJECTED' | 'CANCELLED'
export type HalfDay = 'AM' | 'PM'
export type OvertimeTiming = 'PRE' | 'POST'
/** Review decisions accepted by the backend (attendance, adjustments, requests). */
export type ReviewDecision = 'APPROVED' | 'REJECTED'

export interface Paged<T> {
  data: T[]
  total: number
  page: number
  limit: number
  /** Effective date range when the backend applied a default (attendance lists). */
  from?: string
  to?: string
  /** `timestamp` of the response envelope = server time of the response. */
  serverTime?: string
}

export interface PageParams {
  page?: number
  limit?: number
}

export interface EmployeeUserRef {
  _id: string
  fullName?: string
  email?: string
  status?: boolean
}

export interface Employee {
  _id: string
  /** Populated on admin list/get; a plain id on `employees/me`. */
  user: EmployeeUserRef | string
  employeeCode: string
  department: string
  position: string
  storeCodes: string[]
  status: EmploymentStatus
  joinedOn: string
  endedOn: string | null
  revision: number
  createdAt?: string
  updatedAt?: string
}

export interface EmployeeProfilePayload {
  employeeCode: string
  department: string
  position: string
  storeCodes: string[]
  status: EmploymentStatus
  joinedOn: string
  endedOn?: string | null
  reason: string
}

export interface CreateEmployeePayload extends EmployeeProfilePayload {
  userId: string
}

export interface UpdateEmployeePayload extends EmployeeProfilePayload {
  expectedRevision: number
}

export interface AuditEntry {
  _id: string
  entityType: string
  entityId: string
  revision: number
  actor: string
  action: string
  reason: string
  before: Record<string, unknown> | null
  after: Record<string, unknown>
  createdAt: string
}

/** Employee as populated on the admin attendance list. */
export interface AttendanceEmployeeRef {
  _id: string
  employeeCode?: string
  department?: string
  position?: string
  user?: string
}

export interface AttendanceRecord {
  _id: string
  employee: string | AttendanceEmployeeRef
  workDate: string
  clockInAt: string
  clockOutAt: string | null
  source: AttendanceSource
  status: AttendanceStatus
  note: string | null
  reviewedBy: string | null
  reviewedAt: string | null
  original: { clockInAt: string; clockOutAt: string | null; workDate: string } | null
  revision: number
  /** Raw minutes (server-computed); null while open. */
  workedMinutes: number | null
  createdAt?: string
  updatedAt?: string
}

export interface AttendanceQuery extends PageParams {
  from?: string
  to?: string
  employeeId?: string
  status?: AttendanceStatus
}

export interface ManualAttendancePayload {
  employeeId: string
  clockInAt: string
  clockOutAt: string
  note?: string
  reason: string
}

export interface ReviewPayload {
  decision: ReviewDecision
  reason: string
  expectedRevision: number
}

export interface AdjustmentPayload {
  clockInAt: string
  clockOutAt: string
  reason: string
  expectedRevision: number
}

export interface AttendanceAdjustment {
  _id: string
  record: string
  employee: string
  requestedBy: string
  recordRevision: number
  clockInAt: string
  clockOutAt: string
  reason: string
  status: AdjustmentStatus
  reviewedBy: string | null
  reviewedAt: string | null
  reviewReason: string | null
  direct: boolean
  revision: number
  createdAt?: string
}

export interface AdjustmentReviewResult {
  adjustment: AttendanceAdjustment
  record: AttendanceRecord | null
}

export interface Shift {
  _id: string
  code: string
  name: string
  startTime: string
  endTime: string
  overnight: boolean
  breakMinutes: number
  active: boolean
  revision: number
}

export interface CreateShiftPayload {
  code: string
  name: string
  startTime: string
  endTime: string
  overnight: boolean
  breakMinutes: number
}

export interface UpdateShiftPayload {
  name?: string
  startTime?: string
  endTime?: string
  overnight?: boolean
  breakMinutes?: number
  active?: boolean
  expectedRevision: number
  reason: string
}

export interface ShiftAssignment {
  _id: string
  employee: string
  workDate: string
  /** Populated shift (null if the shift document is missing). */
  shift: Shift | null
  revision: number
}

export interface AssignShiftPayload {
  employeeId: string
  workDate: string
  shiftId: string
  expectedRevision?: number
  reason: string
}

export interface TimesheetRecord {
  _id: string
  status: AttendanceStatus
  clockInAt: string
  clockOutAt: string | null
  workedMinutes: number | null
  missingClockOut: boolean
  adjusted: boolean
}

export interface TimesheetDay {
  date: string
  shift: {
    _id: string
    code: string
    name: string
    startTime: string
    endTime: string
    overnight: boolean
    breakMinutes: number
    scheduledMinutes: number
  } | null
  records: TimesheetRecord[]
  workedMinutes: number
  lateMinutes: number | null
  earlyLeaveMinutes: number | null
  missingClockOut: boolean
  inProgress: boolean
  leave: { _id: string; type: string; halfDay: HalfDay | null }[]
  overtimeMinutes: number
  absent: boolean
}

export interface TimesheetTotals {
  workedMinutes: number
  lateMinutes: number
  earlyLeaveMinutes: number
  missingClockOutCount: number
  scheduledDays: number
  workedDays: number
  leaveDays: number
  leaveDaysByType: Record<string, number>
  overtimeMinutes: number
  absentDays: number
}

export interface Timesheet {
  employeeId: string
  from: string
  to: string
  graceMinutes: number
  days: TimesheetDay[]
  totals: TimesheetTotals
  definition: string
  limitations: string[]
}

export interface PeriodLock {
  _id: string
  period: string
  locked: boolean
  lockedBy: string | null
  lockedAt: string | null
  revision: number
}

export interface LeaveRequest {
  _id: string
  employee: string
  requestedBy: string
  type: string
  fromDate: string
  toDate: string
  halfDay: HalfDay | null
  reason: string
  status: RequestStatus
  reviewedBy: string | null
  reviewedAt: string | null
  reviewReason: string | null
  revision: number
  createdAt?: string
}

export interface OvertimeRequest {
  _id: string
  employee: string
  requestedBy: string
  workDate: string
  minutes: number
  timing: OvertimeTiming
  attendanceRecord: string | null
  reason: string
  status: RequestStatus
  reviewedBy: string | null
  reviewedAt: string | null
  reviewReason: string | null
  revision: number
  createdAt?: string
}

export interface CreateLeavePayload {
  employeeId?: string
  type: string
  fromDate: string
  toDate: string
  halfDay?: HalfDay
  reason: string
}

export interface CreateOvertimePayload {
  employeeId?: string
  workDate: string
  minutes: number
  timing?: OvertimeTiming
  attendanceRecordId?: string
  reason: string
}

export interface CancelPayload {
  reason: string
  expectedRevision: number
}

export interface RequestQuery extends PageParams {
  status?: RequestStatus
  employeeId?: string
  from?: string
  to?: string
}

export interface LeaveSummary {
  employeeId: string
  from: string
  to: string
  /** Keys = every configured leave type (WF_LEAVE_TYPES), approved days per type. */
  approvedDaysByType: Record<string, number>
  totalApprovedDays: number
  requestCount: number
  definition: string
  limitations: string[]
}
