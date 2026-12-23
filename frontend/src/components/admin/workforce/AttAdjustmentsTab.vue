<template>
  <div class="space-y-4">
    <div :class="[CARD_CLASS, 'p-4 grid grid-cols-1 sm:grid-cols-[1fr_1.5fr_auto] gap-3 items-end']">
      <label class="block">
        <span :class="LABEL_CLASS">Trạng thái</span>
        <select v-model="filters.status" :class="INPUT_CLASS" @change="load(1)">
          <option value="REQUESTED">Chờ duyệt</option>
          <option value="APPROVED">Đã duyệt</option>
          <option value="REJECTED">Từ chối</option>
          <option value="">Tất cả</option>
        </select>
      </label>
      <label class="block min-w-0">
        <span :class="LABEL_CLASS">Nhân viên</span>
        <EmployeeSelect v-model="filters.employeeId" all-label="Tất cả nhân viên" />
      </label>
      <button type="button" :class="BTN_SECONDARY" @click="load(page?.page ?? 1)">Làm mới</button>
    </div>
    <p v-if="loadError" class="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-sm text-rose-700" role="alert">{{ loadError }}</p>

    <div class="hidden md:block">
      <DataTable :columns="columns" :items="rows" :loading="loading" empty-text="Không có yêu cầu điều chỉnh nào." empty-subtext="Nhân viên gửi yêu cầu từ trang Chấm công của tôi.">
        <template #cell(employee)="{ row }"><span class="font-semibold text-slate-900">{{ nameOf(row.employee) }}</span></template>
        <template #cell(proposed)="{ row }">
          <span class="tabular-nums">{{ formatDateTime(row.clockInAt) }} – {{ formatTime(row.clockOutAt) }}</span>
          <span v-if="row.direct" class="ml-1 text-[11px] font-semibold text-indigo-700">· trực tiếp</span>
        </template>
        <template #cell(reason)="{ row }"><span class="block max-w-xs break-words">{{ row.reason }}</span></template>
        <template #cell(requestedBy)="{ row }">
          {{ userName(row.requestedBy) }}
          <p class="text-[11px] text-slate-400">{{ formatDateTime(row.createdAt) }}</p>
        </template>
        <template #cell(status)="{ row }">
          <WfStatusPill :status="row.status" kind="request" />
          <p v-if="row.reviewReason && row.status !== 'REQUESTED'" class="text-[11px] text-slate-400 max-w-[12rem] truncate" :title="row.reviewReason">{{ row.reviewReason }}</p>
        </template>
        <template #cell(actions)="{ row }"><RowActions :actions="actionsFor(row)" /></template>
      </DataTable>
    </div>

    <div class="md:hidden space-y-2">
      <div v-if="loading" class="space-y-2 animate-pulse"><div v-for="n in 3" :key="n" class="h-24 bg-slate-100 rounded-2xl"></div></div>
      <p v-else-if="!rows.length" class="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">Không có yêu cầu điều chỉnh nào.</p>
      <div v-for="row in loading ? [] : rows" :key="row._id" :class="[CARD_CLASS, 'p-4']">
        <div class="flex items-start justify-between gap-2">
          <p class="text-sm font-bold text-slate-900 min-w-0 truncate">{{ nameOf(row.employee) }}</p>
          <WfStatusPill :status="row.status" kind="request" />
        </div>
        <p class="mt-1 text-sm tabular-nums">Đề nghị: {{ formatDateTime(row.clockInAt) }} – {{ formatTime(row.clockOutAt) }}</p>
        <p class="text-xs text-slate-500 break-words">Lý do: {{ row.reason }}</p>
        <p class="text-[11px] text-slate-400">{{ userName(row.requestedBy) }} · {{ formatDateTime(row.createdAt) }}</p>
        <div class="mt-2 flex justify-end"><RowActions :actions="actionsFor(row)" /></div>
      </div>
    </div>

    <WfPager :page="page" :disabled="loading" @go="load" />

    <ReasonModal
      v-model="reviewOpen"
      :title="decision === 'APPROVED' ? 'Duyệt điều chỉnh' : 'Từ chối điều chỉnh'"
      :subtitle="target ? `${nameOf(target.employee)} · ${formatDateTime(target.clockInAt)} – ${formatTime(target.clockOutAt)}` : ''"
      :confirm-text="decision === 'APPROVED' ? 'Duyệt và áp dụng' : 'Từ chối'"
      :variant="decision === 'APPROVED' ? 'primary' : 'danger'"
      :loading="busy"
      :error="reviewError"
      @confirm="doReview"
    >
      <p v-if="decision === 'APPROVED'" class="text-xs text-slate-500">Khi duyệt, giờ của lượt chấm công được thay bằng giờ đề nghị; giờ gốc vẫn được giữ.</p>
    </ReasonModal>
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref, watch } from 'vue'
import { useToast } from 'vue-toastification'
import DataTable from '@/components/DataTable.vue'
import RowActions from '@/components/RowActions.vue'
import type { RowAction } from '@/components/rowActions'
import EmployeeSelect from './EmployeeSelect.vue'
import WfStatusPill from './WfStatusPill.vue'
import WfPager from './WfPager.vue'
import ReasonModal from './ReasonModal.vue'
import { workforceService, wfErrorMessage } from '@/services/workforce.service'
import type { AdjustmentStatus, AttendanceAdjustment, Paged, ReviewDecision } from '@/types/workforce'
import { BTN_SECONDARY, CARD_CLASS, INPUT_CLASS, LABEL_CLASS, formatDateTime, formatTime } from './wfUi'
import { useEmployeeDirectory } from './useEmployeeDirectory'

const props = defineProps<{ currentUserId: string; isSuperAdmin: boolean }>()
const emit = defineEmits<{ (e: 'changed'): void }>()

const columns = [
  { key: 'employee', label: 'Nhân viên' },
  { key: 'proposed', label: 'Giờ đề nghị' },
  { key: 'reason', label: 'Lý do' },
  { key: 'requestedBy', label: 'Người gửi' },
  { key: 'status', label: 'Trạng thái' },
  { key: 'actions', label: '', align: 'right' as const },
]

const toast = useToast()
const { nameOf, userIdOf, userName, ensureLoaded } = useEmployeeDirectory()
const filters = reactive({ status: 'REQUESTED' as AdjustmentStatus | '', employeeId: '' })
const rows = ref<AttendanceAdjustment[]>([])
const page = ref<Paged<AttendanceAdjustment> | null>(null)
const loading = ref(false)
const loadError = ref('')
const busy = ref(false)
const reviewOpen = ref(false)
const target = ref<AttendanceAdjustment | null>(null)
const decision = ref<ReviewDecision>('APPROVED')
const reviewError = ref('')

/** Backend rule: neither the requester nor the employee may review, except SUPER_ADMIN. */
function isSelf(row: AttendanceAdjustment) {
  if (props.isSuperAdmin || !props.currentUserId) return false
  return row.requestedBy === props.currentUserId || userIdOf(row.employee) === props.currentUserId
}

function actionsFor(row: AttendanceAdjustment): RowAction[] {
  const pending = row.status === 'REQUESTED'
  const self = isSelf(row)
  const title = self ? 'Không được tự duyệt yêu cầu điều chỉnh chấm công' : undefined
  return [
    { key: 'approve', label: 'Duyệt', icon: 'approve', variant: 'success', placement: 'primary', hidden: !pending, disabled: self, title, dataTest: 'approve-adjustment', onSelect: () => open(row, 'APPROVED') },
    { key: 'reject', label: 'Từ chối', icon: 'reject', variant: 'danger', placement: 'inline', hidden: !pending, disabled: self, title: title ?? 'Từ chối', dataTest: 'reject-adjustment', onSelect: () => open(row, 'REJECTED') },
  ]
}

async function load(p = 1) {
  loading.value = true
  loadError.value = ''
  try {
    const res = await workforceService.listAdjustments({ page: p, limit: 20, status: filters.status || undefined, employeeId: filters.employeeId || undefined })
    rows.value = res.data
    page.value = res
  } catch (err) {
    loadError.value = wfErrorMessage(err, 'Không tải được yêu cầu điều chỉnh')
  } finally {
    loading.value = false
  }
}

function open(row: AttendanceAdjustment, d: ReviewDecision) {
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
  try {
    await workforceService.reviewAdjustment(row._id, { decision: decision.value, reason, expectedRevision: row.revision })
    toast.success(decision.value === 'APPROVED' ? 'Đã duyệt và áp dụng điều chỉnh' : 'Đã từ chối yêu cầu điều chỉnh')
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
