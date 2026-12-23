<template>
  <div class="space-y-4">
    <div :class="[CARD_CLASS, 'p-4 flex flex-col sm:flex-row sm:items-end gap-3']">
      <label class="block flex-1 min-w-0">
        <span :class="LABEL_CLASS">Nhân viên</span>
        <EmployeeSelect v-model="employeeId" />
      </label>
      <label class="block">
        <span :class="LABEL_CLASS">Tháng</span>
        <input v-model="month" type="month" :class="[INPUT_CLASS, 'sm:w-44']" />
      </label>
      <button type="button" :class="BTN_PRIMARY" :disabled="!employeeId || !month || state === 'loading'" data-test="load-timesheet" @click="load">Xem bảng công</button>
    </div>

    <p v-if="!employeeId" class="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">
      Chọn nhân viên và tháng để xem bảng công.
    </p>
    <div v-else-if="state === 'loading'" class="space-y-2 animate-pulse" aria-busy="true">
      <div class="h-16 bg-slate-100 rounded-2xl"></div>
      <div class="h-48 bg-slate-100 rounded-2xl"></div>
    </div>
    <div v-else-if="state === 'error'" :class="[CARD_CLASS, 'p-4 space-y-2']" role="alert">
      <p class="text-sm text-rose-700">{{ error }}</p>
      <button type="button" :class="BTN_SECONDARY" @click="load">Thử lại</button>
    </div>
    <template v-else-if="timesheet">
      <p class="text-sm font-semibold text-slate-700">{{ nameOf(employeeId) }} · {{ formatDay(timesheet.from) }} – {{ formatDay(timesheet.to) }}</p>
      <TimesheetView :timesheet="timesheet" />
    </template>
  </div>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import EmployeeSelect from './EmployeeSelect.vue'
import TimesheetView from './TimesheetView.vue'
import { workforceService, wfErrorMessage } from '@/services/workforce.service'
import type { Timesheet } from '@/types/workforce'
import { BTN_PRIMARY, BTN_SECONDARY, CARD_CLASS, INPUT_CLASS, LABEL_CLASS, formatDay, monthRange, vnToday } from './wfUi'
import { useEmployeeDirectory } from './useEmployeeDirectory'

const { nameOf } = useEmployeeDirectory()
const employeeId = ref('')
const month = ref(vnToday().slice(0, 7))
const timesheet = ref<Timesheet | null>(null)
const state = ref<'idle' | 'loading' | 'ready' | 'error'>('idle')
const error = ref('')

async function load() {
  if (!employeeId.value || !month.value) return
  const { from, to } = monthRange(month.value)
  state.value = 'loading'
  error.value = ''
  try {
    timesheet.value = await workforceService.timesheet(employeeId.value, from, to)
    state.value = 'ready'
  } catch (err) {
    error.value = wfErrorMessage(err, 'Không tải được bảng công')
    state.value = 'error'
  }
}

watch(employeeId, (v) => {
  timesheet.value = null
  if (v) void load()
})
</script>
