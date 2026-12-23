<template>
  <div class="space-y-5">
    <header :class="[CARD_CLASS, 'p-5 sm:p-6']">
      <h1 class="text-lg font-extrabold text-slate-900">Nghỉ phép & Tăng ca</h1>
      <p class="text-xs text-slate-500 font-medium">
        Duyệt đơn nghỉ và đơn tăng ca của nhân viên. Người gửi và chính nhân viên không tự duyệt được đơn của mình.
      </p>
    </header>

    <div class="flex gap-5 border-b border-slate-200 px-1 overflow-x-auto" role="tablist" aria-label="Đơn nhân sự">
      <button
        v-for="t in TABS"
        :key="t.key"
        type="button"
        role="tab"
        :aria-selected="tab === t.key"
        class="shrink-0 min-h-11 py-2.5 px-1 border-b-2 -mb-px text-sm transition-colors cursor-pointer whitespace-nowrap"
        :class="tab === t.key ? 'border-blue-600 text-blue-600 font-bold' : 'border-transparent text-slate-500 hover:text-slate-700 font-medium'"
        :data-tab="t.key"
        @click="tab = t.key"
      >
        {{ t.label }}
        <span v-if="t.key === 'leave' && pendingLeave" class="ml-1 inline-flex min-w-5 justify-center rounded-full bg-amber-100 px-1.5 text-[11px] font-bold text-amber-800">{{ pendingLeave }}</span>
        <span v-if="t.key === 'overtime' && pendingOvertime" class="ml-1 inline-flex min-w-5 justify-center rounded-full bg-amber-100 px-1.5 text-[11px] font-bold text-amber-800">{{ pendingOvertime }}</span>
      </button>
    </div>

    <AdminRequestsTab v-if="tab === 'leave'" key="leave" kind="leave" :current-user-id="currentUserId" @changed="loadCounts" />
    <AdminRequestsTab v-else-if="tab === 'overtime'" key="overtime" kind="overtime" :current-user-id="currentUserId" @changed="loadCounts" />

    <!-- Leave summary per employee -->
    <section v-else class="space-y-4" data-test="leave-summary-tab">
      <div :class="[CARD_CLASS, 'p-4 grid grid-cols-1 sm:grid-cols-[1.5fr_1fr_1fr_auto] gap-3 items-end']">
        <label class="block min-w-0">
          <span :class="LABEL_CLASS">Nhân viên</span>
          <EmployeeSelect v-model="summaryForm.employeeId" />
        </label>
        <label class="block">
          <span :class="LABEL_CLASS">Từ ngày</span>
          <input v-model="summaryForm.from" type="date" :class="INPUT_CLASS" />
        </label>
        <label class="block">
          <span :class="LABEL_CLASS">Đến ngày</span>
          <input v-model="summaryForm.to" type="date" :class="INPUT_CLASS" />
        </label>
        <button type="button" :class="BTN_PRIMARY" :disabled="!summaryForm.employeeId || summaryLoading" @click="loadSummary">Xem tổng hợp</button>
      </div>
      <p v-if="!summaryForm.employeeId" class="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">Chọn nhân viên để xem số ngày nghỉ đã duyệt.</p>
      <div v-else-if="summaryLoading" class="h-32 bg-slate-100 rounded-2xl animate-pulse"></div>
      <p v-else-if="summaryError" class="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-sm text-rose-700" role="alert">{{ summaryError }}</p>
      <div v-else-if="summary" :class="[CARD_CLASS, 'p-4 sm:p-5 space-y-3']">
        <div class="flex flex-wrap items-baseline justify-between gap-2">
          <p class="text-sm font-bold text-slate-900">{{ nameOf(summaryForm.employeeId) }} · {{ formatDay(summary.from) }} – {{ formatDay(summary.to) }}</p>
          <p class="text-sm font-extrabold text-slate-900">{{ formatDays(summary.totalApprovedDays) }} · {{ summary.requestCount }} đơn</p>
        </div>
        <dl class="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div v-for="(days, type) in summary.approvedDaysByType" :key="type" class="rounded-xl bg-slate-50 px-3 py-2">
            <dt class="text-xs text-slate-500">{{ leaveTypeLabel(String(type)) }}</dt>
            <dd class="text-sm font-bold text-slate-900">{{ formatDays(days) }}</dd>
          </div>
        </dl>
        <details class="text-xs text-slate-600">
          <summary class="cursor-pointer font-semibold text-slate-700">Cách tính và giới hạn</summary>
          <p class="mt-2">{{ summary.definition }}</p>
          <ul class="mt-1 list-disc pl-5 space-y-1">
            <li v-for="l in summary.limitations" :key="l">{{ l }}</li>
          </ul>
        </details>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useAuthStore } from '@/stores/auth'
import AdminRequestsTab from '@/components/admin/workforce/AdminRequestsTab.vue'
import EmployeeSelect from '@/components/admin/workforce/EmployeeSelect.vue'
import { useEmployeeDirectory } from '@/components/admin/workforce/useEmployeeDirectory'
import { workforceService, wfErrorMessage } from '@/services/workforce.service'
import type { LeaveSummary } from '@/types/workforce'
import { BTN_PRIMARY, CARD_CLASS, INPUT_CLASS, LABEL_CLASS, formatDay, formatDays, leaveTypeLabel, vnToday } from '@/components/admin/workforce/wfUi'

type Tab = 'leave' | 'overtime' | 'summary'
const TABS: { key: Tab; label: string }[] = [
  { key: 'leave', label: 'Đơn nghỉ' },
  { key: 'overtime', label: 'Đơn tăng ca' },
  { key: 'summary', label: 'Tổng hợp ngày nghỉ' },
]

const auth = useAuthStore()
const currentUserId = computed(() => auth.user?._id ?? '')
const { reload, nameOf } = useEmployeeDirectory()

const tab = ref<Tab>('leave')
const pendingLeave = ref(0)
const pendingOvertime = ref(0)

const year = vnToday().slice(0, 4)
const summaryForm = reactive({ employeeId: '', from: `${year}-01-01`, to: `${year}-12-31` })
const summary = ref<LeaveSummary | null>(null)
const summaryLoading = ref(false)
const summaryError = ref('')

async function loadCounts() {
  const [l, o] = await Promise.allSettled([
    workforceService.listLeave({ status: 'REQUESTED', limit: 1 }),
    workforceService.listOvertime({ status: 'REQUESTED', limit: 1 }),
  ])
  pendingLeave.value = l.status === 'fulfilled' ? l.value.total : 0
  pendingOvertime.value = o.status === 'fulfilled' ? o.value.total : 0
}

async function loadSummary() {
  if (!summaryForm.employeeId) return
  summaryLoading.value = true
  summaryError.value = ''
  try {
    summary.value = await workforceService.leaveSummary(summaryForm.employeeId, summaryForm.from, summaryForm.to)
  } catch (err) {
    summary.value = null
    summaryError.value = wfErrorMessage(err, 'Không tải được tổng hợp')
  } finally {
    summaryLoading.value = false
  }
}

watch(
  () => summaryForm.employeeId,
  (v) => {
    summary.value = null
    if (v) void loadSummary()
  },
)

onMounted(() => {
  void reload()
  void loadCounts()
})
</script>
