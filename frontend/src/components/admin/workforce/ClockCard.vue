<template>
  <section
    class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-xs"
    aria-labelledby="clock-card-title"
    data-test="clock-card"
  >
    <div class="flex items-center justify-between gap-2">
      <h2 id="clock-card-title" class="text-xs font-bold uppercase tracking-wider text-slate-500">{{ title }}</h2>
      <button
        v-if="state === 'ready'"
        type="button"
        class="text-xs font-semibold text-slate-500 hover:text-blue-700 min-h-8 px-2 rounded-lg cursor-pointer"
        :disabled="busy"
        @click="manualRefresh"
      >
        Làm mới
      </button>
    </div>

    <!-- Loading -->
    <div v-if="state === 'loading'" class="mt-3 space-y-3 animate-pulse" aria-busy="true">
      <div class="h-10 w-28 bg-slate-100 rounded-xl"></div>
      <div class="h-4 w-40 bg-slate-100 rounded"></div>
      <div class="h-12 w-full bg-slate-100 rounded-2xl"></div>
    </div>

    <!-- No employee profile -->
    <div v-else-if="state === 'no-profile'" class="mt-3">
      <NoProfileNotice compact />
    </div>

    <!-- Error -->
    <div v-else-if="state === 'error'" class="mt-3 space-y-3" role="alert">
      <p class="text-sm text-rose-700">{{ loadError }}</p>
      <button
        type="button"
        class="min-h-11 w-full rounded-2xl border border-slate-300 text-sm font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
        @click="refresh"
      >
        Thử lại
      </button>
    </div>

    <!-- Ready -->
    <div v-else class="mt-2">
      <p class="text-4xl font-extrabold tabular-nums text-slate-900 dark:text-white" data-test="clock-time">
        {{ bigTime }}
      </p>
      <p class="text-xs text-slate-500 mt-0.5">{{ bigTimeLabel }}</p>

      <p class="mt-3 flex items-center gap-2 text-sm font-semibold" :class="openRecord ? 'text-blue-700' : 'text-slate-700'" data-test="clock-status">
        <span class="w-2 h-2 rounded-full" :class="openRecord ? 'bg-blue-500 animate-pulse' : 'bg-slate-300'" aria-hidden="true"></span>
        {{ statusText }}
      </p>

      <button
        type="button"
        :disabled="busy"
        :class="[
          'mt-4 w-full min-h-12 rounded-2xl text-base font-extrabold text-white transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-wait inline-flex items-center justify-center gap-2 focus:outline-none focus-visible:ring-4',
          openRecord ? 'bg-slate-800 hover:bg-slate-900 focus-visible:ring-slate-300' : 'bg-emerald-600 hover:bg-emerald-700 focus-visible:ring-emerald-200',
        ]"
        :data-test="openRecord ? 'clock-out' : 'clock-in'"
        @click="onClick"
      >
        <span v-if="busy" class="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" aria-hidden="true"></span>
        {{ busy ? 'Đang gửi…' : openRecord ? 'Ra ca' : 'Vào ca' }}
      </button>

      <p v-if="actionError" class="mt-3 rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700" role="alert" data-test="clock-error">
        {{ actionError }}
      </p>

      <p class="mt-3 text-xs text-slate-500">
        Hôm nay: <b class="text-slate-800 dark:text-slate-200 tabular-nums">{{ todayWorkedText }}</b>
        <span v-if="todayRecords.length"> · {{ todayRecords.length }} lượt</span>
      </p>
      <RouterLink
        v-if="showLink"
        to="/admin/workforce/my-attendance"
        class="mt-2 inline-flex items-center min-h-8 text-sm font-semibold text-blue-700 hover:underline"
        data-test="clock-link"
      >
        Xem chấm công của tôi →
      </RouterLink>
    </div>

    <ConfirmModal
      :is-open="confirmOut"
      title="Kết thúc ca?"
      :message="openRecord ? `Bạn vào ca lúc ${formatTime(openRecord.clockInAt)}. Giờ ra sẽ lấy theo giờ máy chủ khi bấm xác nhận.` : ''"
      confirm-text="Ra ca"
      variant="primary"
      :loading="busy"
      @confirm="doClock('out')"
      @cancel="confirmOut = false"
    />
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { useToast } from 'vue-toastification'
import ConfirmModal from '@/components/ConfirmModal.vue'
import NoProfileNotice from './NoProfileNotice.vue'
import { workforceService, isNoProfileError, wfErrorMessage } from '@/services/workforce.service'
import type { AttendanceRecord } from '@/types/workforce'
import { formatMinutes, formatTime, vnDateOf } from './wfUi'

/**
 * Compact clock-in/out card. Self-contained (loads GET /workforce/attendance/me);
 * every time shown comes from a server response, never from the browser clock.
 */
withDefaults(defineProps<{ title?: string; showLink?: boolean }>(), {
  title: 'Chấm công',
  showLink: true,
})

const emit = defineEmits<{ (e: 'changed', record: AttendanceRecord): void }>()

const toast = useToast()
const state = ref<'loading' | 'ready' | 'no-profile' | 'error'>('loading')
const loadError = ref('')
const actionError = ref('')
const busy = ref(false)
const confirmOut = ref(false)
const records = ref<AttendanceRecord[]>([])
const serverToday = ref('')
const serverTime = ref('')
const lastAction = ref<{ kind: 'in' | 'out'; at: string } | null>(null)

const openRecord = computed(() => records.value.find((r) => r.status === 'OPEN') ?? null)
const todayRecords = computed(() => records.value.filter((r) => r.workDate === serverToday.value))
const todayWorkedText = computed(() => {
  const closed = todayRecords.value.filter((r) => typeof r.workedMinutes === 'number')
  if (!todayRecords.value.length) return 'chưa có lượt nào'
  return formatMinutes(closed.reduce((s, r) => s + (r.workedMinutes ?? 0), 0))
})

const bigTime = computed(() => formatTime(lastAction.value?.at ?? serverTime.value))
const bigTimeLabel = computed(() => {
  if (lastAction.value) return lastAction.value.kind === 'in' ? 'Giờ vào ca (máy chủ ghi nhận)' : 'Giờ ra ca (máy chủ ghi nhận)'
  return 'Giờ máy chủ lúc cập nhật'
})
const statusText = computed(() => {
  if (openRecord.value) return `Đang trong ca từ ${formatTime(openRecord.value.clockInAt)}`
  const lastToday = todayRecords.value.find((r) => r.clockOutAt)
  if (lastToday) return `Đã ra ca lúc ${formatTime(lastToday.clockOutAt)}`
  return 'Chưa vào ca hôm nay'
})

async function refresh() {
  if (state.value !== 'ready') state.value = 'loading'
  loadError.value = ''
  try {
    // No from/to: the backend uses its own "today" as the end of the range.
    const page = await workforceService.myAttendance({ limit: 20 })
    records.value = page.data
    serverTime.value = page.serverTime ?? ''
    serverToday.value = page.to ?? vnDateOf(page.serverTime)
    state.value = 'ready'
  } catch (err) {
    if (isNoProfileError(err)) {
      state.value = 'no-profile'
      return
    }
    loadError.value = wfErrorMessage(err, 'Không tải được dữ liệu chấm công')
    state.value = 'error'
  }
}

function manualRefresh() {
  lastAction.value = null
  void refresh()
}

function onClick() {
  if (busy.value) return
  actionError.value = ''
  if (openRecord.value) confirmOut.value = true
  else void doClock('in')
}

async function doClock(kind: 'in' | 'out') {
  if (busy.value) return
  busy.value = true
  actionError.value = ''
  try {
    const record = kind === 'in' ? await workforceService.clockIn() : await workforceService.clockOut()
    const at = kind === 'in' ? record.clockInAt : record.clockOutAt
    lastAction.value = at ? { kind, at } : null
    toast.success(kind === 'in' ? `Đã vào ca lúc ${formatTime(at)}` : `Đã ra ca lúc ${formatTime(at)}`)
    confirmOut.value = false
    emit('changed', record)
    await refresh()
  } catch (err) {
    confirmOut.value = false
    if (isNoProfileError(err)) {
      state.value = 'no-profile'
      return
    }
    actionError.value = wfErrorMessage(err, kind === 'in' ? 'Không vào ca được, thử lại' : 'Không ra ca được, thử lại')
    // Another device may have clocked in/out meanwhile: reload the real state.
    await refresh()
  } finally {
    busy.value = false
  }
}

onMounted(refresh)

defineExpose({ refresh })
</script>
