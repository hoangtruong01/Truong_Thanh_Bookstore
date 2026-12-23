<template>
  <div class="space-y-5">
    <header :class="[CARD_CLASS, 'p-5 sm:p-6']">
      <h1 class="text-lg font-extrabold text-slate-900">Chấm công & Ca làm</h1>
      <p class="text-xs text-slate-500 font-medium">
        Bảng công, duyệt lượt chấm công và điều chỉnh, quản lý ca và khóa kỳ. Hệ thống chỉ báo số phút; không tính lương hay khấu trừ.
      </p>
    </header>

    <div class="flex gap-5 border-b border-slate-200 px-1 overflow-x-auto" role="tablist" aria-label="Chấm công">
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
        <span v-if="t.key === 'records' && pendingRecords" class="ml-1 inline-flex min-w-5 justify-center rounded-full bg-amber-100 px-1.5 text-[11px] font-bold text-amber-800">{{ pendingRecords }}</span>
        <span v-if="t.key === 'adjustments' && pendingAdjustments" class="ml-1 inline-flex min-w-5 justify-center rounded-full bg-amber-100 px-1.5 text-[11px] font-bold text-amber-800">{{ pendingAdjustments }}</span>
      </button>
    </div>

    <p v-if="directoryError" class="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-sm text-rose-700" role="alert">
      {{ directoryError }} — tên nhân viên có thể hiển thị dạng mã.
    </p>

    <AttTimesheetTab v-if="tab === 'timesheet'" />
    <AttRecordsTab v-else-if="tab === 'records'" :current-user-id="currentUserId" :is-super-admin="isSuperAdmin" @changed="loadCounts" />
    <AttAdjustmentsTab v-else-if="tab === 'adjustments'" :current-user-id="currentUserId" :is-super-admin="isSuperAdmin" @changed="loadCounts" />
    <AttShiftsTab v-else-if="tab === 'shifts'" />
    <AttPeriodsTab v-else :is-super-admin="isSuperAdmin" />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useAuthStore } from '@/stores/auth'
import AttTimesheetTab from '@/components/admin/workforce/AttTimesheetTab.vue'
import AttRecordsTab from '@/components/admin/workforce/AttRecordsTab.vue'
import AttAdjustmentsTab from '@/components/admin/workforce/AttAdjustmentsTab.vue'
import AttShiftsTab from '@/components/admin/workforce/AttShiftsTab.vue'
import AttPeriodsTab from '@/components/admin/workforce/AttPeriodsTab.vue'
import { useEmployeeDirectory } from '@/components/admin/workforce/useEmployeeDirectory'
import { workforceService } from '@/services/workforce.service'
import { CARD_CLASS } from '@/components/admin/workforce/wfUi'

type Tab = 'timesheet' | 'records' | 'adjustments' | 'shifts' | 'periods'
const TABS: { key: Tab; label: string }[] = [
  { key: 'timesheet', label: 'Bảng công' },
  { key: 'records', label: 'Lượt chấm công' },
  { key: 'adjustments', label: 'Điều chỉnh' },
  { key: 'shifts', label: 'Ca làm' },
  { key: 'periods', label: 'Khóa kỳ' },
]

const auth = useAuthStore()
const isSuperAdmin = computed(() => auth.user?.role === 'SUPER_ADMIN')
const currentUserId = computed(() => auth.user?._id ?? '')
const { reload, error: directoryError } = useEmployeeDirectory()

const tab = ref<Tab>('records')
const pendingRecords = ref(0)
const pendingAdjustments = ref(0)

async function loadCounts() {
  // Pending counts for the tab badges; the 31-day default range applies to records.
  const [r, a] = await Promise.allSettled([
    workforceService.listAttendance({ status: 'SUBMITTED', limit: 1 }),
    workforceService.listAdjustments({ status: 'REQUESTED', limit: 1 }),
  ])
  pendingRecords.value = r.status === 'fulfilled' ? r.value.total : 0
  pendingAdjustments.value = a.status === 'fulfilled' ? a.value.total : 0
}

onMounted(() => {
  // Fresh names every time the page opens (profiles may have changed elsewhere).
  void reload()
  void loadCounts()
})
</script>
