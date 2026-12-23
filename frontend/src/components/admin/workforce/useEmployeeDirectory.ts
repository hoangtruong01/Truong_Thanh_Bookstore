import { computed, ref } from 'vue'
import { workforceService, wfErrorMessage } from '@/services/workforce.service'
import { userService } from '@/services/user.service'
import type { Employee, EmployeeUserRef } from '@/types/workforce'
import { idOf } from './wfUi'

/**
 * Admin-side lookup of employee profiles (GET /workforce/employees, populated user).
 * Attendance, adjustment and request lists only carry employee ids, so the admin
 * screens resolve names and the linked user id (self-approval hint) here.
 * Shared across the tabs of a page; `reload()` after creating/editing a profile.
 */
const employees = ref<Employee[]>([])
/** Names of staff/admin accounts (reviewers and audit actors may have no profile). */
const userNames = ref(new Map<string, string>())
const loading = ref(false)
const loaded = ref(false)
const error = ref('')
let inflight: Promise<void> | null = null

const PAGE_LIMIT = 100
const MAX_PAGES = 20

async function fetchAll() {
  loading.value = true
  error.value = ''
  try {
    const all: Employee[] = []
    for (let page = 1; page <= MAX_PAGES; page++) {
      const res = await workforceService.listEmployees({ page, limit: PAGE_LIMIT })
      all.push(...res.data)
      if (all.length >= res.total || !res.data.length) break
    }
    employees.value = all
    loaded.value = true
    void loadUserNames()
  } catch (err) {
    error.value = wfErrorMessage(err, 'Không tải được danh sách nhân viên')
  } finally {
    loading.value = false
  }
}

async function loadUserNames() {
  const results = await Promise.allSettled(
    ['SUPER_ADMIN', 'ADMIN', 'STAFF'].map((role) => userService.getAll({ role, limit: 100 }) as Promise<unknown>),
  )
  const map = new Map<string, string>()
  for (const r of results) {
    if (r.status !== 'fulfilled') continue
    const data = r.value && typeof r.value === 'object' && 'data' in r.value ? (r.value as { data: unknown }).data : null
    if (!Array.isArray(data)) continue
    for (const u of data as { _id?: string; fullName?: string }[]) if (u._id && u.fullName) map.set(u._id, u.fullName)
  }
  userNames.value = map
}

function reload(): Promise<void> {
  if (!inflight) inflight = fetchAll().finally(() => (inflight = null))
  return inflight
}

function ensureLoaded(): Promise<void> {
  return loaded.value ? Promise.resolve() : reload()
}

const byId = computed(() => new Map(employees.value.map((e) => [e._id, e])))

function userOf(e: Employee | undefined): EmployeeUserRef | null {
  if (!e || !e.user || typeof e.user === 'string') return null
  return e.user
}

/** 'NV001 · Nguyễn Văn A' or a short id when the employee is unknown. */
function nameOf(ref: unknown): string {
  const id = idOf(ref)
  const e = byId.value.get(id)
  if (!e) {
    const code = ref && typeof ref === 'object' && 'employeeCode' in ref ? String((ref as { employeeCode?: string }).employeeCode ?? '') : ''
    return code || (id ? `NV …${id.slice(-6)}` : '—')
  }
  const u = userOf(e)
  return u?.fullName ? `${e.employeeCode} · ${u.fullName}` : e.employeeCode
}

/** Linked user id of an employee (for the self-approval hint). */
function userIdOf(ref: unknown): string {
  const id = idOf(ref)
  const e = byId.value.get(id)
  if (e) return idOf(e.user)
  // The admin attendance list populates `employee.user` as a plain id.
  if (ref && typeof ref === 'object' && 'user' in ref) return idOf((ref as { user?: unknown }).user)
  return ''
}

/** Employee whose linked user is `userId`. */
function byUserId(userId: string): Employee | undefined {
  return employees.value.find((e) => idOf(e.user) === userId)
}

/** Display name of a user id (reviewers, audit actors) when it has an employee profile. */
function userName(userId: string | null | undefined): string {
  if (!userId) return '—'
  const known = userNames.value.get(userId)
  if (known) return known
  const e = byUserId(userId)
  const u = userOf(e)
  if (u?.fullName) return u.fullName
  return `Tài khoản …${userId.slice(-6)}`
}

const options = computed(() =>
  [...employees.value]
    .sort((a, b) => a.employeeCode.localeCompare(b.employeeCode))
    .map((e) => ({ value: e._id, label: nameOf(e._id), status: e.status })),
)

export function useEmployeeDirectory() {
  return { employees, loading, loaded, error, reload, ensureLoaded, nameOf, userIdOf, byUserId, userName, options }
}

/** Test helper: reset the shared cache. */
export function __resetEmployeeDirectory() {
  employees.value = []
  userNames.value = new Map()
  loaded.value = false
  error.value = ''
  inflight = null
}
