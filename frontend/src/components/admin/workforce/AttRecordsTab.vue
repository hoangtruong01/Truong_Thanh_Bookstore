<template>
  <div class="space-y-4">
    <!-- Filters -->
    <div :class="[CARD_CLASS, 'p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr_1fr_auto] gap-3 items-end']">
      <label class="block min-w-0">
        <span :class="LABEL_CLASS">Nhân viên</span>
        <EmployeeSelect v-model="filters.employeeId" all-label="Tất cả nhân viên" />
      </label>
      <label class="block">
        <span :class="LABEL_CLASS">Trạng thái</span>
        <select v-model="filters.status" :class="INPUT_CLASS" data-test="status-filter">
          <option value="">Tất cả</option>
          <option v-for="(m, k) in ATTENDANCE_STATUS" :key="k" :value="k">{{ m.label }}</option>
        </select>
      </label>
      <label class="block">
        <span :class="LABEL_CLASS">Từ ngày</span>
        <input v-model="filters.from" type="date" :class="INPUT_CLASS" />
      </label>
      <label class="block">
        <span :class="LABEL_CLASS">Đến ngày</span>
        <input v-model="filters.to" type="date" :class="INPUT_CLASS" />
      </label>
      <div class="flex gap-2">
        <button type="button" :class="BTN_SECONDARY" @click="load(1)">Lọc</button>
        <button type="button" :class="BTN_PRIMARY" data-test="open-manual" @click="openManual">+ Nhập tay</button>
      </div>
    </div>
    <p v-if="page" class="text-xs text-slate-500 px-1">
      Khoảng {{ formatDay(page.from) }} – {{ formatDay(page.to) }}<span v-if="!filters.from && !filters.to"> (mặc định 31 ngày gần nhất)</span> · {{ page.total }} lượt
    </p>
    <p v-if="loadError" class="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-sm text-rose-700" role="alert">{{ loadError }}</p>

    <!-- Desktop -->
    <div class="hidden md:block">
      <DataTable :columns="columns" :items="rows" :loading="loading" empty-text="Không có lượt chấm công nào." empty-subtext="Thử đổi bộ lọc hoặc khoảng ngày.">
        <template #cell(employee)="{ row }">
          <span class="font-semibold text-slate-900">{{ nameOf(row.employee) }}</span>
        </template>
        <template #cell(workDate)="{ row }">{{ weekdayOf(row.workDate) }} {{ formatDay(row.workDate) }}</template>
        <template #cell(times)="{ row }">
          <span class="tabular-nums">{{ formatTime(row.clockInAt) }} – {{ row.clockOutAt ? formatTime(row.clockOutAt) : '…' }}</span>
          <p v-if="row.original" class="text-[11px] text-slate-400">Gốc {{ formatTime(row.original.clockInAt) }} – {{ formatTime(row.original.clockOutAt) }}</p>
        </template>
        <template #cell(workedMinutes)="{ row }"><span class="tabular-nums">{{ formatMinutes(row.workedMinutes) }}</span></template>
        <template #cell(source)="{ row }">{{ row.source === 'MANUAL' ? 'Nhập tay' : 'Tự chấm' }}</template>
        <template #cell(status)="{ row }"><WfStatusPill :status="row.status" kind="attendance" /></template>
        <template #cell(actions)="{ row }"><RowActions :actions="actionsFor(row)" /></template>
      </DataTable>
    </div>

    <!-- Mobile -->
    <div class="md:hidden space-y-2">
      <div v-if="loading" class="space-y-2 animate-pulse"><div v-for="n in 3" :key="n" class="h-24 bg-slate-100 rounded-2xl"></div></div>
      <p v-else-if="!rows.length" class="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">Không có lượt chấm công nào.</p>
      <div v-for="row in loading ? [] : rows" :key="row._id" :class="[CARD_CLASS, 'p-4']">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <p class="text-sm font-bold text-slate-900 truncate">{{ nameOf(row.employee) }}</p>
            <p class="text-xs text-slate-500">{{ weekdayOf(row.workDate) }} {{ formatDay(row.workDate) }} · {{ row.source === 'MANUAL' ? 'Nhập tay' : 'Tự chấm' }}</p>
          </div>
          <WfStatusPill :status="row.status" kind="attendance" />
        </div>
        <p class="mt-1 text-sm tabular-nums text-slate-800">
          {{ formatTime(row.clockInAt) }} – {{ row.clockOutAt ? formatTime(row.clockOutAt) : '…' }} · {{ formatMinutes(row.workedMinutes) }}
        </p>
        <div class="mt-2 flex justify-end"><RowActions :actions="actionsFor(row)" /></div>
      </div>
    </div>

    <WfPager :page="page" :disabled="loading" @go="load" />

    <!-- Review -->
    <ReasonModal
      v-model="reviewOpen"
      :title="reviewDecision === 'APPROVED' ? 'Duyệt lượt chấm công' : 'Từ chối lượt chấm công'"
      :subtitle="reviewRow ? `${nameOf(reviewRow.employee)} · ${formatDay(reviewRow.workDate)} · ${formatTime(reviewRow.clockInAt)} – ${formatTime(reviewRow.clockOutAt)}` : ''"
      :confirm-text="reviewDecision === 'APPROVED' ? 'Duyệt' : 'Từ chối'"
      :variant="reviewDecision === 'APPROVED' ? 'primary' : 'danger'"
      :loading="busy"
      :error="reviewError"
      @confirm="doReview"
    />

    <!-- Manual entry -->
    <FormModal v-model="manualOpen" title="Nhập tay lượt chấm công" subtitle="Dùng khi nhân viên quên chấm hoặc máy lỗi. Lượt nhập tay vẫn cần người khác duyệt." size="md" :loading="busy" hide-footer>
      <form class="space-y-3" novalidate data-test="manual-form" @submit.prevent="submitManual">
        <label class="block">
          <span :class="LABEL_CLASS">Nhân viên *</span>
          <EmployeeSelect v-model="manual.employeeId" />
        </label>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label class="block">
            <span :class="LABEL_CLASS">Giờ vào (giờ VN) *</span>
            <input v-model="manual.clockIn" type="datetime-local" :class="INPUT_CLASS" />
          </label>
          <label class="block">
            <span :class="LABEL_CLASS">Giờ ra (giờ VN) *</span>
            <input v-model="manual.clockOut" type="datetime-local" :class="INPUT_CLASS" />
          </label>
        </div>
        <label class="block">
          <span :class="LABEL_CLASS">Ghi chú</span>
          <input v-model="manual.note" type="text" maxlength="500" :class="INPUT_CLASS" />
        </label>
        <label class="block">
          <span :class="LABEL_CLASS">Lý do nhập tay *</span>
          <textarea v-model="manual.reason" rows="3" maxlength="500" :class="INPUT_CLASS"></textarea>
        </label>
        <p v-if="manualError" class="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700" role="alert">{{ manualError }}</p>
        <div class="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
          <button type="button" :class="BTN_SECONDARY" :disabled="busy" @click="manualOpen = false">Hủy bỏ</button>
          <button type="submit" :class="BTN_PRIMARY" :disabled="busy">Lưu lượt chấm công</button>
        </div>
      </form>
    </FormModal>

    <HistoryModal
      v-model="historyOpen"
      :title="historyRow ? `Lịch sử lượt ${formatDay(historyRow.workDate)}` : 'Lịch sử'"
      :subtitle="historyRow ? nameOf(historyRow.employee) : ''"
      :loader="(p: number) => workforceService.attendanceHistory(historyRow?._id ?? '', { page: p, limit: 20 })"
    />

    <AdjustmentModal v-model="adjustOpen" :record="adjustRow" mode="direct" @done="load(page?.page ?? 1)" />
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { useToast } from 'vue-toastification'
import DataTable from '@/components/DataTable.vue'
import FormModal from '@/components/FormModal.vue'
import RowActions from '@/components/RowActions.vue'
import type { RowAction } from '@/components/rowActions'
import EmployeeSelect from './EmployeeSelect.vue'
import WfStatusPill from './WfStatusPill.vue'
import WfPager from './WfPager.vue'
import ReasonModal from './ReasonModal.vue'
import HistoryModal from './HistoryModal.vue'
import AdjustmentModal from './AdjustmentModal.vue'
import { workforceService, wfErrorMessage } from '@/services/workforce.service'
import type { AttendanceRecord, AttendanceStatus, Paged, ReviewDecision } from '@/types/workforce'
import {
  ATTENDANCE_STATUS,
  BTN_PRIMARY,
  BTN_SECONDARY,
  CARD_CLASS,
  INPUT_CLASS,
  LABEL_CLASS,
  formatDay,
  formatMinutes,
  formatTime,
  reasonError,
  vnLocalToInstant,
  weekdayOf,
} from './wfUi'
import { useEmployeeDirectory } from './useEmployeeDirectory'

const props = defineProps<{ currentUserId: string; isSuperAdmin: boolean }>()
const emit = defineEmits<{ (e: 'changed'): void }>()

const ADJUSTABLE: AttendanceStatus[] = ['SUBMITTED', 'APPROVED', 'ADJUSTED']
const columns = [
  { key: 'employee', label: 'Nhân viên' },
  { key: 'workDate', label: 'Ngày' },
  { key: 'times', label: 'Vào – Ra' },
  { key: 'workedMinutes', label: 'Thời gian', align: 'right' as const },
  { key: 'source', label: 'Nguồn' },
  { key: 'status', label: 'Trạng thái' },
  { key: 'actions', label: '', align: 'right' as const },
]

const toast = useToast()
const { nameOf, userIdOf, ensureLoaded } = useEmployeeDirectory()
const filters = reactive({ employeeId: '', status: '' as AttendanceStatus | '', from: '', to: '' })
const rows = ref<AttendanceRecord[]>([])
const page = ref<Paged<AttendanceRecord> | null>(null)
const loading = ref(false)
const loadError = ref('')
const busy = ref(false)

const reviewOpen = ref(false)
const reviewRow = ref<AttendanceRecord | null>(null)
const reviewDecision = ref<ReviewDecision>('APPROVED')
const reviewError = ref('')

const manualOpen = ref(false)
const manual = reactive({ employeeId: '', clockIn: '', clockOut: '', note: '', reason: '' })
const manualError = ref('')

const historyOpen = ref(false)
const historyRow = ref<AttendanceRecord | null>(null)
const adjustOpen = ref(false)
const adjustRow = ref<AttendanceRecord | null>(null)

/** Backend rule: no self-approval, except SUPER_ADMIN. */
function isSelf(row: AttendanceRecord) {
  return !props.isSuperAdmin && !!props.currentUserId && userIdOf(row.employee) === props.currentUserId
}

function actionsFor(row: AttendanceRecord): RowAction[] {
  const pending = row.status === 'SUBMITTED'
  const self = isSelf(row)
  return [
    {
      key: 'approve',
      label: 'Duyệt',
      icon: 'approve',
      variant: 'success',
      placement: 'primary',
      hidden: !pending,
      disabled: self,
      title: self ? 'Không được tự duyệt chấm công của mình' : undefined,
      dataTest: 'approve-attendance',
      onSelect: () => openReview(row, 'APPROVED'),
    },
    {
      key: 'reject',
      label: 'Từ chối',
      icon: 'reject',
      variant: 'danger',
      placement: 'inline',
      hidden: !pending,
      disabled: self,
      title: self ? 'Không được tự duyệt chấm công của mình' : 'Từ chối',
      dataTest: 'reject-attendance',
      onSelect: () => openReview(row, 'REJECTED'),
    },
    { key: 'history', label: 'Lịch sử', icon: 'book', placement: 'inline', onSelect: () => openHistory(row) },
    {
      key: 'adjust',
      label: 'Điều chỉnh trực tiếp',
      icon: 'edit',
      placement: 'menu',
      hidden: !props.isSuperAdmin || !ADJUSTABLE.includes(row.status),
      dataTest: 'direct-adjust',
      onSelect: () => openAdjust(row),
    },
  ]
}

async function load(p = 1) {
  loading.value = true
  loadError.value = ''
  try {
    const res = await workforceService.listAttendance({
      page: p,
      limit: 20,
      employeeId: filters.employeeId || undefined,
      status: filters.status || undefined,
      from: filters.from || undefined,
      to: filters.to || undefined,
    })
    rows.value = res.data
    page.value = res
  } catch (err) {
    loadError.value = wfErrorMessage(err, 'Không tải được lượt chấm công')
  } finally {
    loading.value = false
  }
}

function openReview(row: AttendanceRecord, decision: ReviewDecision) {
  reviewRow.value = row
  reviewDecision.value = decision
  reviewError.value = ''
  reviewOpen.value = true
}

async function doReview(reason: string) {
  const row = reviewRow.value
  if (!row || busy.value) return
  busy.value = true
  reviewError.value = ''
  try {
    await workforceService.reviewAttendance(row._id, { decision: reviewDecision.value, reason, expectedRevision: row.revision })
    toast.success(reviewDecision.value === 'APPROVED' ? 'Đã duyệt lượt chấm công' : 'Đã từ chối lượt chấm công')
    reviewOpen.value = false
    emit('changed')
    await load(page.value?.page ?? 1)
  } catch (err) {
    reviewError.value = wfErrorMessage(err, 'Không xử lý được, vui lòng thử lại')
  } finally {
    busy.value = false
  }
}

function openManual() {
  Object.assign(manual, { employeeId: filters.employeeId, clockIn: '', clockOut: '', note: '', reason: '' })
  manualError.value = ''
  manualOpen.value = true
}

async function submitManual() {
  if (busy.value) return
  manualError.value = ''
  const inAt = vnLocalToInstant(manual.clockIn)
  const outAt = vnLocalToInstant(manual.clockOut)
  if (!manual.employeeId) return void (manualError.value = 'Vui lòng chọn nhân viên')
  if (!inAt || !outAt) return void (manualError.value = 'Vui lòng nhập đủ giờ vào và giờ ra')
  if (outAt <= inAt) return void (manualError.value = 'Giờ ra phải sau giờ vào')
  const rErr = reasonError(manual.reason)
  if (rErr) return void (manualError.value = rErr)
  busy.value = true
  try {
    await workforceService.createManualAttendance({
      employeeId: manual.employeeId,
      clockInAt: inAt,
      clockOutAt: outAt,
      ...(manual.note.trim() ? { note: manual.note.trim() } : {}),
      reason: manual.reason.trim(),
    })
    toast.success('Đã nhập lượt chấm công, chờ duyệt')
    manualOpen.value = false
    emit('changed')
    await load(1)
  } catch (err) {
    manualError.value = wfErrorMessage(err, 'Không lưu được, vui lòng thử lại')
  } finally {
    busy.value = false
  }
}

function openHistory(row: AttendanceRecord) {
  historyRow.value = row
  historyOpen.value = true
}

function openAdjust(row: AttendanceRecord) {
  adjustRow.value = row
  adjustOpen.value = true
}

onMounted(() => {
  void ensureLoaded()
  void load(1)
})

defineExpose({ load })
</script>
