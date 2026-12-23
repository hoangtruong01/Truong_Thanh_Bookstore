import api from '@/utils/api'
import type {
  AdjustmentPayload,
  AdjustmentReviewResult,
  AdjustmentStatus,
  AssignShiftPayload,
  AttendanceAdjustment,
  AttendanceQuery,
  AttendanceRecord,
  AuditEntry,
  CancelPayload,
  CreateEmployeePayload,
  CreateLeavePayload,
  CreateOvertimePayload,
  CreateShiftPayload,
  Employee,
  EmploymentStatus,
  LeaveRequest,
  LeaveSummary,
  ManualAttendancePayload,
  OvertimeRequest,
  PageParams,
  Paged,
  PeriodLock,
  RequestQuery,
  RequestStatus,
  ReviewPayload,
  Shift,
  ShiftAssignment,
  Timesheet,
  UpdateEmployeePayload,
  UpdateShiftPayload,
} from '@/types/workforce'

const BASE = '/workforce'

// Every screen handles its own errors (409 reasons, no-profile state, inline
// validation), so the global toast is skipped; 401 refresh still runs.
const quiet = { skipGlobalErrorHandler: true }

type Envelope = {
  data?: unknown
  meta?: Record<string, unknown> | null
  timestamp?: string
} & Record<string, unknown>

/** The api interceptor resolves to the `{ success, data, meta, timestamp }` envelope. */
function unwrap<T>(res: unknown): T {
  if (res && typeof res === 'object' && 'data' in res) return (res as Envelope).data as T
  return res as T
}

/** Server time of a response (envelope `timestamp`), if present. */
function serverTimeOf(res: unknown): string | undefined {
  const t = res && typeof res === 'object' ? (res as Envelope).timestamp : undefined
  return typeof t === 'string' ? t : undefined
}

/**
 * Paginated lists: TransformInterceptor moves `total/page/limit` (and extra keys
 * such as `from`/`to`) into `meta`. Also accepts the plain `{ data, total }` shape.
 */
function toPage<T>(res: unknown, fallbackLimit = 25): Paged<T> {
  const env = (res ?? {}) as Envelope
  const serverTime = serverTimeOf(res)
  if (Array.isArray(env.data)) {
    const meta = (env.meta ?? env) as Record<string, unknown>
    return {
      data: env.data as T[],
      total: Number(meta.total ?? env.data.length) || 0,
      page: Number(meta.page ?? 1) || 1,
      limit: Number(meta.limit ?? fallbackLimit) || fallbackLimit,
      ...(typeof meta.from === 'string' ? { from: meta.from } : {}),
      ...(typeof meta.to === 'string' ? { to: meta.to } : {}),
      ...(serverTime ? { serverTime } : {}),
    }
  }
  const inner = (env.data ?? {}) as Envelope
  if (Array.isArray(inner.data)) return { ...toPage<T>(inner, fallbackLimit), ...(serverTime ? { serverTime } : {}) }
  return { data: [], total: 0, page: 1, limit: fallbackLimit, ...(serverTime ? { serverTime } : {}) }
}

/** Drops undefined/empty query values so the backend DTO defaults apply. */
function clean(params: object = {}): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {}
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') out[k] = v as string | number | boolean
  }
  return out
}

const enc = encodeURIComponent

export const workforceService = {
  // ─── Employees ────────────────────────────────────────────────────────────
  getMyProfile(): Promise<Employee> {
    return api.get(`${BASE}/employees/me`, quiet).then((r) => unwrap<Employee>(r))
  },
  listEmployees(params: PageParams & { status?: EmploymentStatus } = {}): Promise<Paged<Employee>> {
    return api.get(`${BASE}/employees`, { ...quiet, params: clean(params) }).then((r) => toPage<Employee>(r))
  },
  getEmployee(id: string): Promise<Employee> {
    return api.get(`${BASE}/employees/${enc(id)}`, quiet).then((r) => unwrap<Employee>(r))
  },
  createEmployee(payload: CreateEmployeePayload): Promise<Employee> {
    return api.post(`${BASE}/employees`, payload, quiet).then((r) => unwrap<Employee>(r))
  },
  updateEmployee(id: string, payload: UpdateEmployeePayload): Promise<Employee> {
    return api.put(`${BASE}/employees/${enc(id)}`, payload, quiet).then((r) => unwrap<Employee>(r))
  },
  employeeHistory(id: string, params: PageParams = {}): Promise<Paged<AuditEntry>> {
    return api
      .get(`${BASE}/employees/${enc(id)}/history`, { ...quiet, params: clean(params) })
      .then((r) => toPage<AuditEntry>(r))
  },

  // ─── Attendance: self-service ────────────────────────────────────────────
  clockIn(note?: string): Promise<AttendanceRecord> {
    return api
      .post(`${BASE}/attendance/me/clock-in`, note ? { note } : {}, quiet)
      .then((r) => unwrap<AttendanceRecord>(r))
  },
  clockOut(note?: string): Promise<AttendanceRecord> {
    return api
      .post(`${BASE}/attendance/me/clock-out`, note ? { note } : {}, quiet)
      .then((r) => unwrap<AttendanceRecord>(r))
  },
  /** Without from/to the backend returns the last 31 days up to its own "today". */
  myAttendance(params: PageParams & { from?: string; to?: string } = {}): Promise<Paged<AttendanceRecord>> {
    return api
      .get(`${BASE}/attendance/me`, { ...quiet, params: clean(params) })
      .then((r) => toPage<AttendanceRecord>(r))
  },
  myTimesheet(from: string, to: string): Promise<Timesheet> {
    return api.get(`${BASE}/attendance/me/timesheet`, { ...quiet, params: { from, to } }).then((r) => unwrap<Timesheet>(r))
  },
  requestAdjustment(recordId: string, payload: AdjustmentPayload): Promise<AttendanceAdjustment> {
    return api
      .post(`${BASE}/attendance/${enc(recordId)}/adjustments`, payload, quiet)
      .then((r) => unwrap<AttendanceAdjustment>(r))
  },

  // ─── Attendance: admin ───────────────────────────────────────────────────
  listAttendance(params: AttendanceQuery = {}): Promise<Paged<AttendanceRecord>> {
    return api
      .get(`${BASE}/attendance`, { ...quiet, params: clean(params) })
      .then((r) => toPage<AttendanceRecord>(r))
  },
  createManualAttendance(payload: ManualAttendancePayload): Promise<AttendanceRecord> {
    return api.post(`${BASE}/attendance`, payload, quiet).then((r) => unwrap<AttendanceRecord>(r))
  },
  reviewAttendance(id: string, payload: ReviewPayload): Promise<AttendanceRecord> {
    return api
      .post(`${BASE}/attendance/${enc(id)}/review`, payload, quiet)
      .then((r) => unwrap<AttendanceRecord>(r))
  },
  attendanceHistory(id: string, params: PageParams = {}): Promise<Paged<AuditEntry>> {
    return api
      .get(`${BASE}/attendance/${enc(id)}/history`, { ...quiet, params: clean(params) })
      .then((r) => toPage<AuditEntry>(r))
  },
  /** SUPER_ADMIN only. */
  directAdjust(id: string, payload: AdjustmentPayload): Promise<AdjustmentReviewResult> {
    return api
      .post(`${BASE}/attendance/${enc(id)}/adjust`, payload, quiet)
      .then((r) => unwrap<AdjustmentReviewResult>(r))
  },
  timesheet(employeeId: string, from: string, to: string): Promise<Timesheet> {
    return api
      .get(`${BASE}/attendance/timesheet`, { ...quiet, params: { employeeId, from, to } })
      .then((r) => unwrap<Timesheet>(r))
  },
  listAdjustments(
    params: PageParams & { status?: AdjustmentStatus; employeeId?: string } = {},
  ): Promise<Paged<AttendanceAdjustment>> {
    return api
      .get(`${BASE}/attendance/adjustments`, { ...quiet, params: clean(params) })
      .then((r) => toPage<AttendanceAdjustment>(r))
  },
  reviewAdjustment(adjustmentId: string, payload: ReviewPayload): Promise<AdjustmentReviewResult> {
    return api
      .post(`${BASE}/attendance/adjustments/${enc(adjustmentId)}/review`, payload, quiet)
      .then((r) => unwrap<AdjustmentReviewResult>(r))
  },
  /** Locked periods only (the backend lists `locked: true`). */
  listLockedPeriods(): Promise<PeriodLock[]> {
    return api.get(`${BASE}/attendance/periods`, quiet).then((r) => {
      const data = unwrap<unknown>(r)
      return Array.isArray(data) ? (data as PeriodLock[]) : []
    })
  },
  lockPeriod(period: string, reason: string): Promise<PeriodLock> {
    return api
      .post(`${BASE}/attendance/periods/${enc(period)}/lock`, { reason }, quiet)
      .then((r) => unwrap<PeriodLock>(r))
  },
  /** SUPER_ADMIN only. */
  unlockPeriod(period: string, reason: string): Promise<PeriodLock> {
    return api
      .post(`${BASE}/attendance/periods/${enc(period)}/unlock`, { reason }, quiet)
      .then((r) => unwrap<PeriodLock>(r))
  },

  // ─── Shifts ──────────────────────────────────────────────────────────────
  listShifts(params: PageParams & { active?: boolean } = {}): Promise<Paged<Shift>> {
    return api.get(`${BASE}/shifts`, { ...quiet, params: clean(params) }).then((r) => toPage<Shift>(r))
  },
  createShift(payload: CreateShiftPayload): Promise<Shift> {
    return api.post(`${BASE}/shifts`, payload, quiet).then((r) => unwrap<Shift>(r))
  },
  updateShift(id: string, payload: UpdateShiftPayload): Promise<Shift> {
    return api.patch(`${BASE}/shifts/${enc(id)}`, payload, quiet).then((r) => unwrap<Shift>(r))
  },
  listAssignments(
    params: PageParams & { from?: string; to?: string; employeeId?: string } = {},
  ): Promise<Paged<ShiftAssignment>> {
    return api
      .get(`${BASE}/shifts/assignments`, { ...quiet, params: clean(params) })
      .then((r) => toPage<ShiftAssignment>(r))
  },
  assignShift(payload: AssignShiftPayload): Promise<ShiftAssignment> {
    return api.put(`${BASE}/shifts/assignments`, payload, quiet).then((r) => unwrap<ShiftAssignment>(r))
  },

  // ─── Leave & overtime requests ───────────────────────────────────────────
  createLeave(payload: CreateLeavePayload): Promise<LeaveRequest> {
    return api.post(`${BASE}/requests/leave`, payload, quiet).then((r) => unwrap<LeaveRequest>(r))
  },
  myLeave(params: PageParams & { status?: RequestStatus } = {}): Promise<Paged<LeaveRequest>> {
    return api
      .get(`${BASE}/requests/leave/me`, { ...quiet, params: clean(params) })
      .then((r) => toPage<LeaveRequest>(r))
  },
  myLeaveSummary(from: string, to: string): Promise<LeaveSummary> {
    return api
      .get(`${BASE}/requests/leave/me/summary`, { ...quiet, params: { from, to } })
      .then((r) => unwrap<LeaveSummary>(r))
  },
  leaveSummary(employeeId: string, from: string, to: string): Promise<LeaveSummary> {
    return api
      .get(`${BASE}/requests/leave/summary`, { ...quiet, params: { employeeId, from, to } })
      .then((r) => unwrap<LeaveSummary>(r))
  },
  listLeave(params: RequestQuery = {}): Promise<Paged<LeaveRequest>> {
    return api
      .get(`${BASE}/requests/leave`, { ...quiet, params: clean(params) })
      .then((r) => toPage<LeaveRequest>(r))
  },
  reviewLeave(id: string, payload: ReviewPayload): Promise<LeaveRequest> {
    return api
      .post(`${BASE}/requests/leave/${enc(id)}/review`, payload, quiet)
      .then((r) => unwrap<LeaveRequest>(r))
  },
  cancelLeave(id: string, payload: CancelPayload): Promise<LeaveRequest> {
    return api
      .post(`${BASE}/requests/leave/${enc(id)}/cancel`, payload, quiet)
      .then((r) => unwrap<LeaveRequest>(r))
  },
  createOvertime(payload: CreateOvertimePayload): Promise<OvertimeRequest> {
    return api.post(`${BASE}/requests/overtime`, payload, quiet).then((r) => unwrap<OvertimeRequest>(r))
  },
  myOvertime(params: PageParams & { status?: RequestStatus } = {}): Promise<Paged<OvertimeRequest>> {
    return api
      .get(`${BASE}/requests/overtime/me`, { ...quiet, params: clean(params) })
      .then((r) => toPage<OvertimeRequest>(r))
  },
  listOvertime(params: RequestQuery = {}): Promise<Paged<OvertimeRequest>> {
    return api
      .get(`${BASE}/requests/overtime`, { ...quiet, params: clean(params) })
      .then((r) => toPage<OvertimeRequest>(r))
  },
  reviewOvertime(id: string, payload: ReviewPayload): Promise<OvertimeRequest> {
    return api
      .post(`${BASE}/requests/overtime/${enc(id)}/review`, payload, quiet)
      .then((r) => unwrap<OvertimeRequest>(r))
  },
  cancelOvertime(id: string, payload: CancelPayload): Promise<OvertimeRequest> {
    return api
      .post(`${BASE}/requests/overtime/${enc(id)}/cancel`, payload, quiet)
      .then((r) => unwrap<OvertimeRequest>(r))
  },
}

// ─── Error helpers ─────────────────────────────────────────────────────────
// Rejections are the HttpExceptionFilter body `{ statusCode, message, errorCode, details }`
// or, for network errors, `{ message, isNetworkError }`.

type ApiErrorLike = {
  statusCode?: number
  status?: number
  response?: { status?: number }
  message?: unknown
  details?: unknown
}

/** Message of every self-service endpoint when the user has no employee profile (404). */
export const NO_PROFILE_MESSAGE = 'Chưa có hồ sơ nhân viên'

export function wfErrorStatus(err: unknown): number | undefined {
  const e = (err ?? {}) as ApiErrorLike
  const s = e.statusCode ?? e.response?.status ?? e.status
  return typeof s === 'number' ? s : undefined
}

/** Backend message; for DTO validation errors the per-field messages in `details`. */
export function wfErrorMessage(err: unknown, fallback: string): string {
  const e = (err ?? {}) as ApiErrorLike
  if (Array.isArray(e.details)) {
    const list = e.details.filter((m): m is string => typeof m === 'string')
    if (list.length) return list.join('; ')
  }
  if (typeof e.message === 'string' && e.message.trim()) return e.message
  return fallback
}

export function isNoProfileError(err: unknown): boolean {
  const e = (err ?? {}) as ApiErrorLike
  return wfErrorStatus(err) === 404 && e.message === NO_PROFILE_MESSAGE
}

export default workforceService
