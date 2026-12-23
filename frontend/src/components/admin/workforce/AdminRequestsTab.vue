<template>
  <div class="space-y-4">
    <div :class="[CARD_CLASS, 'p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1fr_1.5fr_1fr_1fr_auto] gap-3 items-end']">
      <label class="block">
        <span :class="LABEL_CLASS">Trạng thái</span>
        <select v-model="filters.status" :class="INPUT_CLASS" data-test="status-filter" @change="load(1)">
          <option value="REQUESTED">Chờ duyệt</option>
          <option value="APPROVED">Đã duyệt</option>
          <option value="REJECTED">Từ chối</option>
          <option value="CANCELLED">Đã hủy</option>
          <option value="">Tất cả</option>
        </select>
      </label>
      <label class="block min-w-0">
        <span :class="LABEL_CLASS">Nhân viên</span>
        <EmployeeSelect v-model="filters.employeeId" all-label="Tất cả nhân viên" />
      </label>
      <label class="block">
        <span :class="LABEL_CLASS">Từ ngày</span>
        <input v-model="filters.from" type="date" :class="INPUT_CLASS" />
      </label>
      <label class="block">
        <span :class="LABEL_CLASS">Đến ngày</span>
        <input v-model="filters.to" type="date" :class="INPUT_CLASS" />
      </label>
      <button type="button" :class="BTN_SECONDARY" @click="load(1)">Lọc</button>
    </div>
    <p v-if="loadError" class="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-sm text-rose-700" role="alert">{{ loadError }}</p>

    <div class="hidden md:block">
      <DataTable :columns="columns" :items="rows" :loading="loading" :empty-text="kind === 'leave' ? 'Không có đơn nghỉ nào.' : 'Không có đơn tăng ca nào.'" empty-subtext="Thử đổi bộ lọc trạng thái hoặc khoảng ngày.">
        <template #cell(employee)="{ row }"><span class="font-semibold text-slate-900">{{ nameOf(row.employee) }}</span></template>
        <template #cell(what)="{ row }">
          <template v-if="kind === 'leave'">
            <p class="font-semibold">{{ leaveTypeLabel(asLeave(row).type) }}</p>
            <p class="text-slate-500">{{ formatLeaveSpan(asLeave(row).fromDate, asLeave(row).toDate, asLeave(row).halfDay) }}</p>
          </template>
          <template v-else>
            <p class="font-semibold">{{ formatDay(asOt(row).workDate) }} · {{ formatMinutes(asOt(row).minutes) }}</p>
            <p class="text-slate-500">{{ timingLabel(asOt(row).timing) }}</p>
          </template>
        </template>
        <template #cell(reason)="{ row }"><span class="block max-w-xs break-words">{{ row.reason }}</span></template>
        <template #cell(createdAt)="{ row }">
          {{ formatDateTime(row.createdAt) }}
          <p v-if="row.requestedBy !== userIdOf(row.employee)" class="text-[11px] text-slate-400">Gửi bởi {{ userName(row.requestedBy) }}</p>
        </template>
        <template #cell(status)="{ row }">
          <WfStatusPill :status="row.status" kind="request" />
          <p v-if="row.reviewReason" class="text-[11px] text-slate-400 max-w-[12rem] truncate" :title="row.reviewReason">{{ row.reviewReason }}</p>
        </template>
        <template #cell(actions)="{ row }"><RowActions :actions="actionsFor(row)" /></template>
      </DataTable>
    </div>

    <div class="md:hidden space-y-2">
      <div v-if="loading" class="space-y-2 animate-pulse"><div v-for="n in 3" :key="n" class="h-24 bg-slate-100 rounded-2xl"></div></div>
      <p v-else-if="!rows.length" class="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">Không có đơn nào.</p>
      <div v-for="row in loading ? [] : rows" :key="row._id" :class="[CARD_CLASS, 'p-4']">
        <div class="flex items-start justify-between gap-2">
          <p class="text-sm font-bold text-slate-900 min-w-0 truncate">{{ nameOf(row.employee) }}</p>
          <WfStatusPill :status="row.status" kind="request" />
        </div>
        <p v-if="kind === 'leave'" class="mt-1 text-sm">{{ leaveTypeLabel(asLeave(row).type) }} · {{ formatLeaveSpan(asLeave(row).fromDate, asLeave(row).toDate, asLeave(row).halfDay) }}</p>
        <p v-else class="mt-1 text-sm">{{ formatDay(asOt(row).workDate) }} · {{ formatMinutes(asOt(row).minutes) }} · {{ timingLabel(asOt(row).timing) }}</p>
        <p class="text-xs text-slate-500 break-words">Lý do: {{ row.reason }}</p>
        <div class="mt-2 flex justify-end"><RowActions :actions="actionsFor(row)" /></div>
      </div>
    </div>

    <WfPager :page="page" :disabled="loading" @go="load" />

    <ReasonModal
      v-model="reviewOpen"
      :title="`${decision === 'APPROVED' ? 'Duyệt' : 'Từ chối'} ${kind === 'leave' ? 'đơn nghỉ' : 'đơn tăng ca'}`"
      :subtitle="target ? subtitleOf(target) : ''"
      :confirm-text="decision === 'APPROVED' ? 'Duyệt' : 'Từ chối'"
      :variant="decision === 'APPROVED' ? 'primary' : 'danger'"
      :loading="busy"
      :error="reviewError"
      @confirm="doReview"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useToast } from 'vue-toastification'
import DataTable from '@/components/DataTable.vue'
import RowActions from '@/components/RowActions.vue'
import type { RowAction } from '@/components/rowActions'
import EmployeeSelect from './EmployeeSelect.vue'
import WfStatusPill from './WfStatusPill.vue'
import WfPager from './WfPager.vue'
import ReasonModal from './ReasonModal.vue'
import { workforceService, wfErrorMessage } from '@/services/workforce.service'
import type { LeaveRequest, OvertimeRequest, Paged, RequestStatus, ReviewDecision } from '@/types/workforce'
import {
  BTN_SECONDARY,
  CARD_CLASS,
  INPUT_CLASS,
  LABEL_CLASS,
  formatDateTime,
  formatDay,
  formatLeaveSpan,
  formatMinutes,
  leaveTypeLabel,
  timingLabel,
} from './wfUi'
import { useEmployeeDirectory } from './useEmployeeDirectory'

type Row = LeaveRequest | OvertimeRequest

const props = defineProps<{ kind: 'leave' | 'overtime'; currentUserId: string }>()
const emit = defineEmits<{ (e: 'changed'): void }>()

const columns = computed(() => [
  { key: 'employee', label: 'Nhân viên' },
  { key: 'what', label: props.kind === 'leave' ? 'Loại & thời gian' : 'Ngày & số phút' },
  { key: 'reason', label: 'Lý do' },
  { key: 'createdAt', label: 'Gửi lúc' },
  { key: 'status', label: 'Trạng thái' },
  { key: 'actions', label: '', align: 'right' as const },
])

const toast = useToast()
const { nameOf, userIdOf, userName, ensureLoaded } = useEmployeeDirectory()
const filters = reactive({ status: 'REQUESTED' as RequestStatus | '', employeeId: '', from: '', to: '' })
const rows = ref<Row[]>([])
const page = ref<Paged<Row> | null>(null)
const loading = ref(false)
const loadError = ref('')
const busy = ref(false)
const reviewOpen = ref(false)
const target = ref<Row | null>(null)
const decision = ref<ReviewDecision>('APPROVED')
const reviewError = ref('')

const asLeave = (r: Row) => r as LeaveRequest
const asOt = (r: Row) => r as OvertimeRequest

/** Backend rule for leave/overtime: neither requester nor the employee may review — no exemption. */
function isSelf(row: Row) {
  if (!props.currentUserId) return false
  return row.requestedBy === props.currentUserId || userIdOf(row.employee) === props.currentUserId
}

function actionsFor(row: Row): RowAction[] {
  const pending = row.status === 'REQUESTED'
  const self = isSelf(row)
  const title = self ? 'Không được tự duyệt đơn của mình' : undefined
  return [
    { key: 'approve', label: 'Duyệt', icon: 'approve', variant: 'success', placement: 'primary', hidden: !pending, disabled: self, title, dataTest: 'approve-request', onSelect: () => open(row, 'APPROVED') },
    { key: 'reject', label: 'Từ chối', icon: 'reject', variant: 'danger', placement: 'inline', hidden: !pending, disabled: self, title: title ?? 'Từ chối', dataTest: 'reject-request', onSelect: () => open(row, 'REJECTED') },
  ]
}

function subtitleOf(row: Row) {
  const who = nameOf(row.employee)
  if (props.kind === 'leave') {
    const l = row as LeaveRequest
    return `${who} · ${leaveTypeLabel(l.type)} · ${formatLeaveSpan(l.fromDate, l.toDate, l.halfDay)}`
  }
  const o = row as OvertimeRequest
  return `${who} · ${formatDay(o.workDate)} · ${formatMinutes(o.minutes)}`
}

async function load(p = 1) {
  loading.value = true
  loadError.value = ''
  const params = {
    page: p,
    limit: 20,
    status: filters.status || undefined,
    employeeId: filters.employeeId || undefined,
    from: filters.from || undefined,
    to: filters.to || undefined,
  }
  try {
    const res: Paged<Row> = props.kind === 'leave' ? await workforceService.listLeave(params) : await workforceService.listOvertime(params)
    rows.value = res.data
    page.value = res
  } catch (err) {
    loadError.value = wfErrorMessage(err, 'Không tải được danh sách đơn')
  } finally {
    loading.value = false
  }
}

function open(row: Row, d: ReviewDecision) {
  target.value = row
  decision.value = d
  reviewError.value = ''
  reviewOpen.value = true
}

async function doReview(reason: string) {
  const row = target.value
  if (!row || busy.value) return
  busy.value = true
  reviewError.value = ''
  const payload = { decision: decision.value, reason, expectedRevision: row.revision }
  try {
    if (props.kind === 'leave') await workforceService.reviewLeave(row._id, payload)
    else await workforceService.reviewOvertime(row._id, payload)
    toast.success(decision.value === 'APPROVED' ? 'Đã duyệt đơn' : 'Đã từ chối đơn')
    reviewOpen.value = false
    emit('changed')
    await load(page.value?.page ?? 1)
  } catch (err) {
    reviewError.value = wfErrorMessage(err, 'Không xử lý được, vui lòng thử lại')
  } finally {
    busy.value = false
  }
}

watch(
  () => filters.employeeId,
  () => void load(1),
)

onMounted(() => {
  void ensureLoaded()
  void load(1)
})

defineExpose({ load })
</script>
