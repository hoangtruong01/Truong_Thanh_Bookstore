<template>
  <div class="space-y-5 max-w-5xl">
    <header>
      <h1 class="text-xl font-extrabold text-slate-900 dark:text-white">Chấm công của tôi</h1>
      <p class="text-sm text-slate-500">Giờ vào/ra lấy theo giờ máy chủ. Sai giờ thì bấm "Xin điều chỉnh" trên lượt đó.</p>
    </header>

    <!-- Gate: first load decides whether the user has an employee profile -->
    <div v-if="gate === 'loading'" class="grid md:grid-cols-[320px_1fr] gap-4" aria-busy="true">
      <div class="h-64 rounded-3xl bg-slate-100 animate-pulse"></div>
      <div class="h-64 rounded-3xl bg-slate-100 animate-pulse"></div>
    </div>

    <NoProfileNotice v-else-if="gate === 'no-profile'" />

    <template v-else>
      <div class="grid md:grid-cols-[320px_1fr] gap-4 items-start">
        <ClockCard :show-link="false" title="Hôm nay" @changed="onClockChanged" />

        <!-- My records -->
        <section :class="[CARD_CLASS, 'p-4 sm:p-5']" aria-labelledby="my-records-title">
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="my-records-title" class="text-sm font-bold text-slate-900">Lượt chấm công gần đây</h2>
            <p v-if="recordsPage" class="text-xs text-slate-500">{{ formatDay(recordsPage.from) }} – {{ formatDay(recordsPage.to) }}</p>
          </div>

          <div v-if="recordsState === 'loading'" class="mt-3 space-y-2 animate-pulse">
            <div v-for="n in 4" :key="n" class="h-16 bg-slate-100 rounded-2xl"></div>
          </div>
          <div v-else-if="recordsState === 'error'" class="mt-3 space-y-2" role="alert">
            <p class="text-sm text-rose-700">{{ recordsError }}</p>
            <button type="button" :class="BTN_SECONDARY" @click="loadRecords()">Thử lại</button>
          </div>
          <p v-else-if="!records.length" class="mt-3 rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
            Chưa có lượt chấm công nào trong 31 ngày gần đây.
          </p>
          <ul v-else class="mt-3 divide-y divide-slate-100" data-test="my-records">
            <li v-for="r in records" :key="r._id" class="py-3 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
              <div class="flex-1 min-w-0">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="text-sm font-bold text-slate-900">{{ weekdayOf(r.workDate) }} {{ formatDay(r.workDate) }}</span>
                  <WfStatusPill :status="r.status" kind="attendance" />
                  <span v-if="r.source === 'MANUAL'" class="text-[11px] font-semibold text-slate-500">Nhập tay</span>
                </div>
                <p class="text-sm text-slate-700 tabular-nums mt-0.5">
                  {{ formatTime(r.clockInAt) }} – {{ r.clockOutAt ? formatTime(r.clockOutAt) : 'đang trong ca' }}
                  <span v-if="r.workedMinutes !== null" class="text-slate-500"> · {{ formatMinutes(r.workedMinutes) }}</span>
                </p>
                <p v-if="r.original" class="text-xs text-slate-500">
                  Giờ gốc: {{ formatTime(r.original.clockInAt) }} – {{ formatTime(r.original.clockOutAt) }}
                </p>
                <p v-if="r.note" class="text-xs text-slate-500 truncate">Ghi chú: {{ r.note }}</p>
              </div>
              <button
                v-if="ADJUSTABLE.includes(r.status)"
                type="button"
                :class="[BTN_SECONDARY, 'w-full sm:w-auto']"
                data-test="request-adjustment"
                @click="openAdjust(r)"
              >
                Xin điều chỉnh
              </button>
            </li>
          </ul>

          <div v-if="recordsPage && recordsPage.total > recordsPage.limit" class="mt-3 flex items-center justify-between gap-2">
            <button type="button" :class="BTN_SECONDARY" :disabled="recordsPage.page <= 1 || recordsState === 'loading'" @click="loadRecords(recordsPage.page - 1)">Trước</button>
            <span class="text-xs text-slate-500">Trang {{ recordsPage.page }} / {{ Math.ceil(recordsPage.total / recordsPage.limit) }}</span>
            <button
              type="button"
              :class="BTN_SECONDARY"
              :disabled="recordsPage.page * recordsPage.limit >= recordsPage.total || recordsState === 'loading'"
              @click="loadRecords(recordsPage.page + 1)"
            >
              Sau
            </button>
          </div>
        </section>
      </div>

      <!-- Monthly timesheet -->
      <section :class="[CARD_CLASS, 'p-4 sm:p-5 space-y-4']" aria-labelledby="my-timesheet-title">
        <div class="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="my-timesheet-title" class="text-sm font-bold text-slate-900">Bảng công theo tháng</h2>
            <p class="text-xs text-slate-500">Số liệu do hệ thống tính; chỉ báo phút, không phải bảng lương.</p>
          </div>
          <label class="block">
            <span :class="LABEL_CLASS">Tháng</span>
            <input v-model="month" type="month" :class="[INPUT_CLASS, 'w-44']" data-test="timesheet-month" @change="loadTimesheet" />
          </label>
        </div>
        <div v-if="timesheetState === 'loading'" class="space-y-2 animate-pulse">
          <div class="h-16 bg-slate-100 rounded-2xl"></div>
          <div class="h-40 bg-slate-100 rounded-2xl"></div>
        </div>
        <div v-else-if="timesheetState === 'error'" class="space-y-2" role="alert">
          <p class="text-sm text-rose-700">{{ timesheetError }}</p>
          <button type="button" :class="BTN_SECONDARY" @click="loadTimesheet">Thử lại</button>
        </div>
        <TimesheetView v-else-if="timesheet" :timesheet="timesheet" />
      </section>
    </template>

    <AdjustmentModal v-model="adjustOpen" :record="adjustRecord" mode="request" @done="loadRecords(recordsPage?.page ?? 1)" />
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import ClockCard from '@/components/admin/workforce/ClockCard.vue'
import NoProfileNotice from '@/components/admin/workforce/NoProfileNotice.vue'
import WfStatusPill from '@/components/admin/workforce/WfStatusPill.vue'
import TimesheetView from '@/components/admin/workforce/TimesheetView.vue'
import AdjustmentModal from '@/components/admin/workforce/AdjustmentModal.vue'
import { workforceService, isNoProfileError, wfErrorMessage } from '@/services/workforce.service'
import type { AttendanceRecord, AttendanceStatus, Paged, Timesheet } from '@/types/workforce'
import {
  BTN_SECONDARY,
  CARD_CLASS,
  INPUT_CLASS,
  LABEL_CLASS,
  formatDay,
  formatMinutes,
  formatTime,
  monthRange,
  vnToday,
  weekdayOf,
} from '@/components/admin/workforce/wfUi'

// Statuses the backend accepts an adjustment request on (closed, not rejected).
const ADJUSTABLE: AttendanceStatus[] = ['SUBMITTED', 'APPROVED', 'ADJUSTED']
const PAGE_SIZE = 10

const gate = ref<'loading' | 'ready' | 'no-profile'>('loading')

const records = ref<AttendanceRecord[]>([])
const recordsPage = ref<Paged<AttendanceRecord> | null>(null)
const recordsState = ref<'loading' | 'ready' | 'error'>('loading')
const recordsError = ref('')

const month = ref('')
const timesheet = ref<Timesheet | null>(null)
const timesheetState = ref<'loading' | 'ready' | 'error'>('loading')
const timesheetError = ref('')

const adjustOpen = ref(false)
const adjustRecord = ref<AttendanceRecord | null>(null)

async function loadRecords(page = 1) {
  recordsState.value = 'loading'
  recordsError.value = ''
  try {
    const res = await workforceService.myAttendance({ page, limit: PAGE_SIZE })
    records.value = res.data
    recordsPage.value = res
    recordsState.value = 'ready'
    if (gate.value === 'loading') gate.value = 'ready'
    // Default month = the server's current month.
    if (!month.value) month.value = (res.to ?? vnToday(res.serverTime)).slice(0, 7)
  } catch (err) {
    if (isNoProfileError(err)) {
      gate.value = 'no-profile'
      return
    }
    if (gate.value === 'loading') gate.value = 'ready'
    recordsError.value = wfErrorMessage(err, 'Không tải được lượt chấm công')
    recordsState.value = 'error'
  }
}

async function loadTimesheet() {
  if (!month.value) month.value = vnToday().slice(0, 7)
  const { from, to } = monthRange(month.value)
  timesheetState.value = 'loading'
  timesheetError.value = ''
  try {
    timesheet.value = await workforceService.myTimesheet(from, to)
    timesheetState.value = 'ready'
  } catch (err) {
    if (isNoProfileError(err)) {
      gate.value = 'no-profile'
      return
    }
    timesheetError.value = wfErrorMessage(err, 'Không tải được bảng công')
    timesheetState.value = 'error'
  }
}

function openAdjust(r: AttendanceRecord) {
  adjustRecord.value = r
  adjustOpen.value = true
}

function onClockChanged() {
  void loadRecords(1)
  void loadTimesheet()
}

onMounted(async () => {
  await loadRecords(1)
  if (gate.value === 'ready') await loadTimesheet()
})

</script>
