<template>
  <div class="space-y-4" data-test="timesheet">
    <!-- Totals (all computed by the backend) -->
    <dl class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
      <div v-for="t in totalCards" :key="t.label" class="rounded-2xl border border-slate-200 bg-white px-3 py-2.5">
        <dt class="text-[11px] font-semibold text-slate-500">{{ t.label }}</dt>
        <dd class="text-base font-extrabold tabular-nums" :class="t.warn ? 'text-amber-700' : 'text-slate-900'">{{ t.value }}</dd>
      </div>
    </dl>

    <div v-if="!timesheet.days.length" class="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">
      Không có ca, lượt chấm công hay đơn đã duyệt nào trong khoảng {{ formatDay(timesheet.from) }} – {{ formatDay(timesheet.to) }}.
    </div>

    <template v-else>
      <!-- Desktop / tablet: table -->
      <div class="hidden md:block bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <table class="w-full text-left text-xs">
          <thead>
            <tr class="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase tracking-wider">
              <th class="py-3 px-4">Ngày</th>
              <th class="py-3 px-4">Ca</th>
              <th class="py-3 px-4">Lượt vào – ra</th>
              <th class="py-3 px-4 text-right">Phút làm</th>
              <th class="py-3 px-4 text-right">Muộn / Sớm</th>
              <th class="py-3 px-4">Ghi chú</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100 text-slate-800">
            <tr v-for="d in timesheet.days" :key="d.date" :class="d.absent ? 'bg-rose-50/40' : ''">
              <td class="py-2.5 px-4 font-semibold whitespace-nowrap">{{ weekdayOf(d.date) }} {{ formatDay(d.date) }}</td>
              <td class="py-2.5 px-4 whitespace-nowrap">
                <span v-if="d.shift">{{ d.shift.name }} <span class="text-slate-400">{{ d.shift.startTime }}–{{ d.shift.endTime }}</span></span>
                <span v-else class="text-slate-400">Không có ca</span>
              </td>
              <td class="py-2.5 px-4">
                <div v-for="r in d.records" :key="r._id" class="flex items-center gap-2 whitespace-nowrap">
                  <span class="tabular-nums">{{ formatTime(r.clockInAt) }} – {{ r.clockOutAt ? formatTime(r.clockOutAt) : '…' }}</span>
                  <WfStatusPill :status="r.status" kind="attendance" />
                </div>
                <span v-if="!d.records.length" class="text-slate-400">—</span>
              </td>
              <td class="py-2.5 px-4 text-right tabular-nums">{{ d.records.length ? formatMinutes(d.workedMinutes) : '—' }}</td>
              <td class="py-2.5 px-4 text-right tabular-nums whitespace-nowrap">{{ lateEarly(d) }}</td>
              <td class="py-2.5 px-4">
                <div class="flex flex-wrap gap-1">
                  <span v-for="n in notes(d)" :key="n.text" :class="['px-2 py-0.5 rounded-full text-[11px] font-semibold', n.cls]">{{ n.text }}</span>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- Mobile: cards -->
      <ul class="md:hidden space-y-2">
        <li v-for="d in timesheet.days" :key="d.date" class="bg-white border border-slate-200 rounded-2xl p-3" :class="d.absent ? 'border-rose-200' : ''">
          <div class="flex items-start justify-between gap-2">
            <div>
              <p class="text-sm font-bold text-slate-900">{{ weekdayOf(d.date) }} {{ formatDay(d.date) }}</p>
              <p class="text-xs text-slate-500">
                <template v-if="d.shift">{{ d.shift.name }} · {{ d.shift.startTime }}–{{ d.shift.endTime }}</template>
                <template v-else>Không có ca</template>
              </p>
            </div>
            <p class="text-sm font-extrabold tabular-nums text-slate-900">{{ d.records.length ? formatMinutes(d.workedMinutes) : '' }}</p>
          </div>
          <div v-for="r in d.records" :key="r._id" class="mt-1.5 flex items-center justify-between gap-2 text-xs">
            <span class="tabular-nums text-slate-700">{{ formatTime(r.clockInAt) }} – {{ r.clockOutAt ? formatTime(r.clockOutAt) : '…' }}</span>
            <WfStatusPill :status="r.status" kind="attendance" />
          </div>
          <p v-if="lateEarly(d) !== '—'" class="mt-1.5 text-xs text-slate-600">Muộn / sớm: {{ lateEarly(d) }}</p>
          <div v-if="notes(d).length" class="mt-2 flex flex-wrap gap-1">
            <span v-for="n in notes(d)" :key="n.text" :class="['px-2 py-0.5 rounded-full text-[11px] font-semibold', n.cls]">{{ n.text }}</span>
          </div>
        </li>
      </ul>
    </template>

    <details class="rounded-2xl bg-slate-50 border border-slate-200 px-4 py-3 text-xs text-slate-600">
      <summary class="cursor-pointer font-semibold text-slate-700 min-h-6">Cách tính và giới hạn</summary>
      <p class="mt-2">{{ timesheet.definition }}</p>
      <ul class="mt-2 list-disc pl-5 space-y-1">
        <li v-for="l in timesheet.limitations" :key="l">{{ l }}</li>
      </ul>
    </details>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import WfStatusPill from './WfStatusPill.vue'
import type { Timesheet, TimesheetDay } from '@/types/workforce'
import { formatDay, formatDays, formatMinutes, formatTime, halfDayLabel, leaveTypeLabel, weekdayOf } from './wfUi'

/** Read-only rendering of GET .../timesheet. No figure is recomputed here. */
const props = defineProps<{ timesheet: Timesheet }>()

const totalCards = computed(() => {
  const t = props.timesheet.totals
  return [
    { label: 'Giờ làm (chưa trừ nghỉ)', value: formatMinutes(t.workedMinutes), warn: false },
    { label: 'Ngày có ca / đi làm', value: `${t.scheduledDays} / ${t.workedDays}`, warn: false },
    { label: 'Đi muộn', value: formatMinutes(t.lateMinutes), warn: t.lateMinutes > 0 },
    { label: 'Về sớm', value: formatMinutes(t.earlyLeaveMinutes), warn: t.earlyLeaveMinutes > 0 },
    { label: 'Thiếu giờ ra', value: `${t.missingClockOutCount} lượt`, warn: t.missingClockOutCount > 0 },
    { label: 'Ngày vắng', value: `${t.absentDays} ngày`, warn: t.absentDays > 0 },
    { label: 'Nghỉ đã duyệt', value: formatDays(t.leaveDays), warn: false },
    { label: 'Tăng ca đã duyệt', value: formatMinutes(t.overtimeMinutes), warn: false },
  ]
})

function lateEarly(d: TimesheetDay): string {
  if (d.lateMinutes === null && d.earlyLeaveMinutes === null) return '—'
  const late = d.lateMinutes ? `muộn ${formatMinutes(d.lateMinutes)}` : ''
  const early = d.earlyLeaveMinutes ? `sớm ${formatMinutes(d.earlyLeaveMinutes)}` : ''
  return [late, early].filter(Boolean).join(' · ') || 'Đúng giờ'
}

function notes(d: TimesheetDay) {
  const list: { text: string; cls: string }[] = []
  if (d.absent) list.push({ text: 'Vắng', cls: 'bg-rose-100 text-rose-700' })
  if (d.missingClockOut) list.push({ text: 'Thiếu giờ ra', cls: 'bg-amber-100 text-amber-800' })
  if (d.inProgress) list.push({ text: 'Đang trong ca', cls: 'bg-blue-100 text-blue-700' })
  for (const l of d.leave) list.push({ text: `${leaveTypeLabel(l.type)} (${halfDayLabel(l.halfDay).toLowerCase()})`, cls: 'bg-violet-100 text-violet-700' })
  if (d.overtimeMinutes) list.push({ text: `Tăng ca ${formatMinutes(d.overtimeMinutes)}`, cls: 'bg-emerald-100 text-emerald-700' })
  return list
}
</script>
