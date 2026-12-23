<template>
  <div class="space-y-5 max-w-4xl">
    <header class="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
      <div>
        <h1 class="text-xl font-extrabold text-slate-900 dark:text-white">Nghỉ phép & Tăng ca của tôi</h1>
        <p class="text-sm text-slate-500">Gửi đơn, theo dõi trạng thái và hủy đơn khi còn chờ duyệt.</p>
      </div>
      <button v-if="gate === 'ready'" type="button" :class="[BTN_PRIMARY, 'w-full sm:w-auto']" data-test="open-create" @click="openCreate">
        {{ tab === 'leave' ? '+ Tạo đơn nghỉ' : '+ Đăng ký tăng ca' }}
      </button>
    </header>

    <div v-if="gate === 'loading'" class="space-y-3 animate-pulse" aria-busy="true">
      <div class="h-10 w-64 bg-slate-100 rounded-xl"></div>
      <div v-for="n in 3" :key="n" class="h-20 bg-slate-100 rounded-2xl"></div>
    </div>

    <NoProfileNotice v-else-if="gate === 'no-profile'" />

    <div v-else-if="gate === 'error'" :class="[CARD_CLASS, 'p-5 space-y-3']" role="alert">
      <p class="text-sm text-rose-700">{{ gateError }}</p>
      <button type="button" :class="BTN_SECONDARY" @click="init">Thử lại</button>
    </div>

    <template v-else>
      <!-- Tabs -->
      <div class="flex gap-6 border-b border-slate-200 px-1" role="tablist">
        <button
          v-for="t in TABS"
          :key="t.key"
          type="button"
          role="tab"
          :aria-selected="tab === t.key"
          class="min-h-11 py-2.5 px-1 border-b-2 -mb-px text-sm transition-colors cursor-pointer"
          :class="tab === t.key ? 'border-blue-600 text-blue-600 font-bold' : 'border-transparent text-slate-500 hover:text-slate-700 font-medium'"
          :data-tab="t.key"
          @click="tab = t.key"
        >
          {{ t.label }}
          <span v-if="t.key === 'leave' && leavePending" class="ml-1 text-xs text-amber-700">({{ leavePending }} chờ)</span>
          <span v-if="t.key === 'overtime' && overtimePending" class="ml-1 text-xs text-amber-700">({{ overtimePending }} chờ)</span>
        </button>
      </div>

      <!-- Status filter -->
      <div class="flex flex-wrap gap-2" role="group" aria-label="Lọc theo trạng thái">
        <button
          v-for="f in STATUS_FILTERS"
          :key="f.value || 'all'"
          type="button"
          class="min-h-11 px-4 rounded-full border text-sm font-semibold cursor-pointer transition-colors"
          :class="statusFilter === f.value ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'"
          :aria-pressed="statusFilter === f.value"
          @click="setFilter(f.value)"
        >
          {{ f.label }}
        </button>
      </div>

      <!-- Leave tab -->
      <section v-if="tab === 'leave'" class="space-y-4">
        <div :class="[CARD_CLASS, 'p-4 sm:p-5']" data-test="leave-summary">
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <h2 class="text-sm font-bold text-slate-900">Ngày nghỉ đã duyệt năm {{ summaryYear }}</h2>
            <p v-if="summary" class="text-sm font-extrabold text-slate-900">{{ formatDays(summary.totalApprovedDays) }}</p>
          </div>
          <p v-if="summaryError" class="mt-2 text-sm text-rose-700">{{ summaryError }}</p>
          <div v-else-if="!summary" class="mt-3 h-10 bg-slate-100 rounded-xl animate-pulse"></div>
          <template v-else>
            <dl class="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div v-for="(days, type) in summary.approvedDaysByType" :key="type" class="rounded-xl bg-slate-50 px-3 py-2">
                <dt class="text-xs text-slate-500">{{ leaveTypeLabel(String(type)) }}</dt>
                <dd class="text-sm font-bold text-slate-900">{{ formatDays(days) }}</dd>
              </div>
            </dl>
            <p class="mt-2 text-xs text-slate-500">{{ summary.limitations[0] }}</p>
          </template>
        </div>

        <MyRequestList
          :state="leaveState"
          :error="leaveError"
          :items="leaveItems"
          empty-text="Chưa có đơn nghỉ nào."
          @retry="loadLeave()"
          @cancel="(id: string) => askCancel('leave', id)"
        />
        <WfPager :page="leavePage" @go="loadLeave" />
      </section>

      <!-- Overtime tab -->
      <section v-else class="space-y-4">
        <MyRequestList
          :state="overtimeState"
          :error="overtimeError"
          :items="overtimeItems"
          empty-text="Chưa có đơn tăng ca nào."
          @retry="loadOvertime()"
          @cancel="(id: string) => askCancel('overtime', id)"
        />
        <WfPager :page="overtimePage" @go="loadOvertime" />
      </section>
    </template>

    <!-- Create leave -->
    <FormModal v-model="leaveFormOpen" title="Tạo đơn nghỉ" size="md" :loading="saving" hide-footer>
      <form class="space-y-3" novalidate data-test="leave-form" @submit.prevent="submitLeave">
        <label class="block">
          <span :class="LABEL_CLASS">Loại nghỉ *</span>
          <select v-model="leaveForm.type" :class="INPUT_CLASS" :disabled="!leaveTypes.length" required data-test="leave-type">
            <option value="" disabled>{{ leaveTypes.length ? 'Chọn loại nghỉ' : 'Chưa tải được danh sách loại nghỉ' }}</option>
            <option v-for="t in leaveTypes" :key="t" :value="t">{{ leaveTypeLabel(t) }}</option>
          </select>
        </label>
        <div class="grid grid-cols-2 gap-3">
          <label class="block">
            <span :class="LABEL_CLASS">Từ ngày *</span>
            <input v-model="leaveForm.fromDate" type="date" required :class="INPUT_CLASS" data-test="leave-from" />
          </label>
          <label class="block">
            <span :class="LABEL_CLASS">Đến ngày *</span>
            <input v-model="leaveForm.toDate" type="date" required :min="leaveForm.fromDate" :class="INPUT_CLASS" data-test="leave-to" />
          </label>
        </div>
        <label class="block">
          <span :class="LABEL_CLASS">Thời lượng</span>
          <select v-model="leaveForm.halfDay" :class="INPUT_CLASS" :disabled="leaveForm.fromDate !== leaveForm.toDate" data-test="leave-halfday">
            <option value="">Cả ngày</option>
            <option value="AM">Nửa ngày — buổi sáng</option>
            <option value="PM">Nửa ngày — buổi chiều</option>
          </select>
          <span class="mt-1 block text-xs text-slate-400">Nghỉ nửa ngày chỉ áp dụng khi từ ngày = đến ngày.</span>
        </label>
        <label class="block">
          <span :class="LABEL_CLASS">Lý do *</span>
          <textarea v-model="leaveForm.reason" rows="3" maxlength="500" required :class="INPUT_CLASS" data-test="leave-reason"></textarea>
        </label>
        <p v-if="formError" class="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700" role="alert" data-test="form-error">{{ formError }}</p>
        <div class="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
          <button type="button" :class="BTN_SECONDARY" :disabled="saving" @click="leaveFormOpen = false">Hủy bỏ</button>
          <button type="submit" :class="BTN_PRIMARY" :disabled="saving" data-test="leave-submit">
            <span v-if="saving" class="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" aria-hidden="true"></span>
            Gửi đơn
          </button>
        </div>
      </form>
    </FormModal>

    <!-- Create overtime -->
    <FormModal v-model="overtimeFormOpen" title="Đăng ký tăng ca" size="md" :loading="saving" hide-footer>
      <form class="space-y-3" novalidate data-test="overtime-form" @submit.prevent="submitOvertime">
        <div class="grid grid-cols-2 gap-3">
          <label class="block">
            <span :class="LABEL_CLASS">Ngày làm *</span>
            <input v-model="overtimeForm.workDate" type="date" required :class="INPUT_CLASS" data-test="ot-date" />
          </label>
          <label class="block">
            <span :class="LABEL_CLASS">Số phút *</span>
            <input v-model.number="overtimeForm.minutes" type="number" min="1" max="720" step="1" inputmode="numeric" required :class="INPUT_CLASS" data-test="ot-minutes" />
          </label>
        </div>
        <label class="block">
          <span :class="LABEL_CLASS">Hình thức</span>
          <select v-model="overtimeForm.timing" :class="INPUT_CLASS" data-test="ot-timing">
            <option value="">Tự xác định theo ngày</option>
            <option value="PRE">Đăng ký trước (hôm nay hoặc ngày sau)</option>
            <option value="POST">Khai báo sau (hôm nay hoặc ngày đã qua)</option>
          </select>
        </label>
        <label class="block">
          <span :class="LABEL_CLASS">Lý do *</span>
          <textarea v-model="overtimeForm.reason" rows="3" maxlength="500" required :class="INPUT_CLASS" data-test="ot-reason"></textarea>
        </label>
        <p class="text-xs text-slate-400">Mỗi ngày chỉ có một đơn tăng ca đang chờ hoặc đã duyệt; tối đa 720 phút.</p>
        <p v-if="formError" class="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700" role="alert" data-test="form-error">{{ formError }}</p>
        <div class="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
          <button type="button" :class="BTN_SECONDARY" :disabled="saving" @click="overtimeFormOpen = false">Hủy bỏ</button>
          <button type="submit" :class="BTN_PRIMARY" :disabled="saving" data-test="ot-submit">
            <span v-if="saving" class="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" aria-hidden="true"></span>
            Gửi đơn
          </button>
        </div>
      </form>
    </FormModal>

    <ReasonModal
      v-model="cancelOpen"
      title="Hủy đơn này?"
      subtitle="Chỉ hủy được đơn đang chờ duyệt."
      confirm-text="Hủy đơn"
      reason-label="Lý do hủy"
      variant="danger"
      :loading="saving"
      :error="cancelError"
      @confirm="doCancel"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useToast } from 'vue-toastification'
import FormModal from '@/components/FormModal.vue'
import NoProfileNotice from '@/components/admin/workforce/NoProfileNotice.vue'
import ReasonModal from '@/components/admin/workforce/ReasonModal.vue'
import MyRequestList from '@/components/admin/workforce/MyRequestList.vue'
import WfPager from '@/components/admin/workforce/WfPager.vue'
import { workforceService, isNoProfileError, wfErrorMessage } from '@/services/workforce.service'
import type {
  HalfDay,
  LeaveRequest,
  LeaveSummary,
  OvertimeRequest,
  OvertimeTiming,
  Paged,
  RequestStatus,
} from '@/types/workforce'
import {
  BTN_PRIMARY,
  BTN_SECONDARY,
  CARD_CLASS,
  INPUT_CLASS,
  LABEL_CLASS,
  formatDateTime,
  formatDay,
  formatDays,
  formatLeaveSpan,
  formatMinutes,
  leaveTypeLabel,
  reasonError,
  timingLabel,
  vnToday,
  type MyRequestItem,
} from '@/components/admin/workforce/wfUi'

type Tab = 'leave' | 'overtime'
type LoadState = 'loading' | 'ready' | 'error'

const TABS: { key: Tab; label: string }[] = [
  { key: 'leave', label: 'Nghỉ phép' },
  { key: 'overtime', label: 'Tăng ca' },
]
const STATUS_FILTERS: { value: RequestStatus | ''; label: string }[] = [
  { value: '', label: 'Tất cả' },
  { value: 'REQUESTED', label: 'Chờ duyệt' },
  { value: 'APPROVED', label: 'Đã duyệt' },
  { value: 'REJECTED', label: 'Từ chối' },
  { value: 'CANCELLED', label: 'Đã hủy' },
]
const PAGE_SIZE = 10

// ─── State ─────────────────────────────────────────────────────────────────
const toast = useToast()
const gate = ref<'loading' | 'ready' | 'no-profile' | 'error'>('loading')
const gateError = ref('')
const tab = ref<Tab>('leave')
const statusFilter = ref<RequestStatus | ''>('')
const serverTime = ref<string | undefined>()

const leave = ref<LeaveRequest[]>([])
const leavePage = ref<Paged<LeaveRequest> | null>(null)
const leaveState = ref<LoadState>('loading')
const leaveError = ref('')
const overtime = ref<OvertimeRequest[]>([])
const overtimePage = ref<Paged<OvertimeRequest> | null>(null)
const overtimeState = ref<LoadState>('loading')
const overtimeError = ref('')
const leavePending = ref(0)
const overtimePending = ref(0)

const summary = ref<LeaveSummary | null>(null)
const summaryError = ref('')
const summaryYear = computed(() => vnToday(serverTime.value).slice(0, 4))
/** Valid leave codes = keys of the summary (backend WF_LEAVE_TYPES). */
const leaveTypes = computed(() => Object.keys(summary.value?.approvedDaysByType ?? {}))

const saving = ref(false)
const formError = ref('')
const leaveFormOpen = ref(false)
const overtimeFormOpen = ref(false)
const leaveForm = reactive({ type: '', fromDate: '', toDate: '', halfDay: '' as HalfDay | '', reason: '' })
const overtimeForm = reactive({ workDate: '', minutes: 60 as number | '', timing: '' as OvertimeTiming | '', reason: '' })

const cancelOpen = ref(false)
const cancelError = ref('')
const cancelTarget = ref<{ kind: Tab; id: string } | null>(null)

function reviewText(r: { status: RequestStatus; reviewReason: string | null; reviewedAt: string | null }) {
  if (r.status === 'APPROVED' || r.status === 'REJECTED')
    return `${r.status === 'APPROVED' ? 'Duyệt' : 'Từ chối'} lúc ${formatDateTime(r.reviewedAt)}${r.reviewReason ? ` — ${r.reviewReason}` : ''}`
  return ''
}

const leaveItems = computed<MyRequestItem[]>(() =>
  leave.value.map((l) => ({
    id: l._id,
    title: leaveTypeLabel(l.type),
    detail: formatLeaveSpan(l.fromDate, l.toDate, l.halfDay),
    reason: l.reason,
    status: l.status,
    review: reviewText(l),
    createdAt: formatDateTime(l.createdAt),
  })),
)
const overtimeItems = computed<MyRequestItem[]>(() =>
  overtime.value.map((o) => ({
    id: o._id,
    title: `Tăng ca ${formatDay(o.workDate)}`,
    detail: `${formatMinutes(o.minutes)} · ${timingLabel(o.timing)}`,
    reason: o.reason,
    status: o.status,
    review: reviewText(o),
    createdAt: formatDateTime(o.createdAt),
  })),
)

// ─── Loading ───────────────────────────────────────────────────────────────
function handleLoadError(err: unknown, set: (msg: string) => void, fallback: string) {
  if (isNoProfileError(err)) {
    gate.value = 'no-profile'
    return
  }
  set(wfErrorMessage(err, fallback))
}

async function loadLeave(page = 1) {
  leaveState.value = 'loading'
  try {
    const res = await workforceService.myLeave({ page, limit: PAGE_SIZE, status: statusFilter.value || undefined })
    leave.value = res.data
    leavePage.value = res
    serverTime.value = res.serverTime ?? serverTime.value
    leaveState.value = 'ready'
  } catch (err) {
    handleLoadError(err, (m) => (leaveError.value = m), 'Không tải được đơn nghỉ')
    leaveState.value = 'error'
  }
}

async function loadOvertime(page = 1) {
  overtimeState.value = 'loading'
  try {
    const res = await workforceService.myOvertime({ page, limit: PAGE_SIZE, status: statusFilter.value || undefined })
    overtime.value = res.data
    overtimePage.value = res
    overtimeState.value = 'ready'
  } catch (err) {
    handleLoadError(err, (m) => (overtimeError.value = m), 'Không tải được đơn tăng ca')
    overtimeState.value = 'error'
  }
}

async function loadPendingCounts() {
  try {
    const [l, o] = await Promise.all([
      workforceService.myLeave({ status: 'REQUESTED', limit: 1 }),
      workforceService.myOvertime({ status: 'REQUESTED', limit: 1 }),
    ])
    leavePending.value = l.total
    overtimePending.value = o.total
  } catch {
    // Counts are a hint only; the lists show their own errors.
  }
}

async function loadSummary() {
  summaryError.value = ''
  const y = summaryYear.value
  try {
    summary.value = await workforceService.myLeaveSummary(`${y}-01-01`, `${y}-12-31`)
  } catch (err) {
    handleLoadError(err, (m) => (summaryError.value = m), 'Không tải được tổng hợp ngày nghỉ')
  }
}

async function init() {
  gate.value = 'loading'
  try {
    const res = await workforceService.myLeave({ limit: PAGE_SIZE })
    leave.value = res.data
    leavePage.value = res
    serverTime.value = res.serverTime
    leaveState.value = 'ready'
    gate.value = 'ready'
  } catch (err) {
    if (isNoProfileError(err)) {
      gate.value = 'no-profile'
      return
    }
    gateError.value = wfErrorMessage(err, 'Không tải được đơn của bạn')
    gate.value = 'error'
    return
  }
  await Promise.all([loadOvertime(), loadSummary(), loadPendingCounts()])
}

function setFilter(v: RequestStatus | '') {
  statusFilter.value = v
  void loadLeave(1)
  void loadOvertime(1)
}

// ─── Create ────────────────────────────────────────────────────────────────
function openCreate() {
  formError.value = ''
  const today = vnToday(serverTime.value)
  if (tab.value === 'leave') {
    Object.assign(leaveForm, { type: leaveTypes.value[0] ?? '', fromDate: today, toDate: today, halfDay: '', reason: '' })
    if (!leaveTypes.value.length) void loadSummary()
    leaveFormOpen.value = true
  } else {
    Object.assign(overtimeForm, { workDate: today, minutes: 60, timing: '', reason: '' })
    overtimeFormOpen.value = true
  }
}

async function submitLeave() {
  if (saving.value) return
  formError.value = ''
  if (!leaveForm.type) return void (formError.value = 'Vui lòng chọn loại nghỉ')
  if (!leaveForm.fromDate || !leaveForm.toDate) return void (formError.value = 'Vui lòng chọn ngày nghỉ')
  if (leaveForm.fromDate > leaveForm.toDate) return void (formError.value = 'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc')
  const rErr = reasonError(leaveForm.reason)
  if (rErr) return void (formError.value = rErr)
  saving.value = true
  try {
    await workforceService.createLeave({
      type: leaveForm.type,
      fromDate: leaveForm.fromDate,
      toDate: leaveForm.toDate,
      ...(leaveForm.halfDay && leaveForm.fromDate === leaveForm.toDate ? { halfDay: leaveForm.halfDay } : {}),
      reason: leaveForm.reason.trim(),
    })
    toast.success('Đã gửi đơn nghỉ, chờ quản lý duyệt')
    leaveFormOpen.value = false
    await Promise.all([loadLeave(1), loadPendingCounts()])
  } catch (err) {
    formError.value = wfErrorMessage(err, 'Không gửi được đơn, vui lòng thử lại')
  } finally {
    saving.value = false
  }
}

async function submitOvertime() {
  if (saving.value) return
  formError.value = ''
  const minutes = Number(overtimeForm.minutes)
  if (!overtimeForm.workDate) return void (formError.value = 'Vui lòng chọn ngày làm')
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 720) return void (formError.value = 'Số phút phải là số nguyên từ 1 đến 720')
  const rErr = reasonError(overtimeForm.reason)
  if (rErr) return void (formError.value = rErr)
  saving.value = true
  try {
    await workforceService.createOvertime({
      workDate: overtimeForm.workDate,
      minutes,
      ...(overtimeForm.timing ? { timing: overtimeForm.timing } : {}),
      reason: overtimeForm.reason.trim(),
    })
    toast.success('Đã gửi đơn tăng ca, chờ quản lý duyệt')
    overtimeFormOpen.value = false
    await Promise.all([loadOvertime(1), loadPendingCounts()])
  } catch (err) {
    formError.value = wfErrorMessage(err, 'Không gửi được đơn, vui lòng thử lại')
  } finally {
    saving.value = false
  }
}

// ─── Cancel ────────────────────────────────────────────────────────────────
function askCancel(kind: Tab, id: string) {
  cancelTarget.value = { kind, id }
  cancelError.value = ''
  cancelOpen.value = true
}

async function doCancel(reason: string) {
  const target = cancelTarget.value
  if (!target || saving.value) return
  const doc = target.kind === 'leave' ? leave.value.find((l) => l._id === target.id) : overtime.value.find((o) => o._id === target.id)
  if (!doc) return
  saving.value = true
  cancelError.value = ''
  try {
    const payload = { reason, expectedRevision: doc.revision }
    if (target.kind === 'leave') await workforceService.cancelLeave(target.id, payload)
    else await workforceService.cancelOvertime(target.id, payload)
    toast.success('Đã hủy đơn')
    cancelOpen.value = false
    await Promise.all([target.kind === 'leave' ? loadLeave(leavePage.value?.page ?? 1) : loadOvertime(overtimePage.value?.page ?? 1), loadPendingCounts()])
  } catch (err) {
    cancelError.value = wfErrorMessage(err, 'Không hủy được đơn, vui lòng thử lại')
  } finally {
    saving.value = false
  }
}

onMounted(init)
</script>
