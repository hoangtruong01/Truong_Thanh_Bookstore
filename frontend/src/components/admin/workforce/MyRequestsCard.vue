<template>
  <section
    class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-xs"
    aria-labelledby="my-requests-card-title"
    data-test="my-requests-card"
  >
    <div class="flex items-center justify-between gap-2">
      <h2 id="my-requests-card-title" class="text-sm font-bold text-slate-900 dark:text-white">{{ title }}</h2>
      <RouterLink
        v-if="state !== 'no-profile'"
        to="/admin/workforce/my-requests"
        class="inline-flex items-center min-h-11 px-3 rounded-xl border border-slate-200 text-sm font-bold text-blue-700 hover:bg-blue-50"
        data-test="create-request-link"
      >
        + Tạo đơn
      </RouterLink>
    </div>

    <div v-if="state === 'loading'" class="mt-3 space-y-2 animate-pulse" aria-busy="true">
      <div v-for="n in 3" :key="n" class="h-9 bg-slate-100 rounded-xl"></div>
    </div>

    <div v-else-if="state === 'no-profile'" class="mt-3">
      <NoProfileNotice compact />
    </div>

    <div v-else-if="state === 'error'" class="mt-3 space-y-2" role="alert">
      <p class="text-sm text-rose-700">{{ loadError }}</p>
      <button type="button" class="min-h-11 px-4 rounded-xl border border-slate-300 text-sm font-bold text-slate-700 hover:bg-slate-50 cursor-pointer" @click="refresh">
        Thử lại
      </button>
    </div>

    <template v-else>
      <p v-if="pendingCount" class="mt-1 text-xs text-amber-700 font-semibold">{{ pendingCount }} đơn đang chờ duyệt</p>
      <ul v-if="items.length" class="mt-3 divide-y divide-slate-100 dark:divide-slate-800" data-test="request-items">
        <li v-for="it in items" :key="it.key" class="py-2.5 flex items-center justify-between gap-3 min-h-11">
          <div class="min-w-0">
            <p class="text-sm font-semibold text-slate-800 dark:text-slate-200 truncate">{{ it.title }}</p>
            <p class="text-xs text-slate-500 truncate">{{ it.detail }}</p>
          </div>
          <WfStatusPill :status="it.status" kind="request" />
        </li>
      </ul>
      <p v-else class="mt-3 text-sm text-slate-500" data-test="request-empty">Bạn chưa có đơn nghỉ hay tăng ca nào.</p>
      <RouterLink
        v-if="items.length"
        to="/admin/workforce/my-requests"
        class="mt-1 inline-flex items-center min-h-8 text-sm font-semibold text-blue-700 hover:underline"
      >
        Xem tất cả →
      </RouterLink>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import NoProfileNotice from './NoProfileNotice.vue'
import WfStatusPill from './WfStatusPill.vue'
import { workforceService, isNoProfileError, wfErrorMessage } from '@/services/workforce.service'
import type { LeaveRequest, OvertimeRequest, RequestStatus } from '@/types/workforce'
import { formatDayShort, formatLeaveSpan, formatMinutes, leaveTypeLabel } from './wfUi'

/** My recent leave & overtime requests (self-contained; exposes `refresh()`). */
const props = withDefaults(defineProps<{ title?: string; limit?: number }>(), {
  title: 'Đơn nghỉ & tăng ca của tôi',
  limit: 5,
})

interface Item {
  key: string
  title: string
  detail: string
  status: RequestStatus
  createdAt: string
}

const state = ref<'loading' | 'ready' | 'no-profile' | 'error'>('loading')
const loadError = ref('')
const leave = ref<LeaveRequest[]>([])
const overtime = ref<OvertimeRequest[]>([])
const pendingCount = ref(0)

const all = computed<Item[]>(() => [
  ...leave.value.map((l) => ({
    key: `l-${l._id}`,
    title: leaveTypeLabel(l.type),
    detail: formatLeaveSpan(l.fromDate, l.toDate, l.halfDay),
    status: l.status,
    createdAt: l.createdAt ?? '',
  })),
  ...overtime.value.map((o) => ({
    key: `o-${o._id}`,
    title: 'Tăng ca',
    detail: `${formatDayShort(o.workDate)} · ${formatMinutes(o.minutes)}`,
    status: o.status,
    createdAt: o.createdAt ?? '',
  })),
])

// Pending first, then newest.
const items = computed(() =>
  [...all.value]
    .sort((a, b) => Number(b.status === 'REQUESTED') - Number(a.status === 'REQUESTED') || b.createdAt.localeCompare(a.createdAt))
    .slice(0, props.limit),
)

function uniqueById<T extends { _id: string }>(list: T[]): T[] {
  const seen = new Set<string>()
  return list.filter((x) => (seen.has(x._id) ? false : (seen.add(x._id), true)))
}

async function refresh() {
  if (state.value !== 'ready') state.value = 'loading'
  loadError.value = ''
  try {
    // Pending requests (with their real totals) plus the most recent ones.
    const [pl, po, l, o] = await Promise.all([
      workforceService.myLeave({ status: 'REQUESTED', limit: props.limit }),
      workforceService.myOvertime({ status: 'REQUESTED', limit: props.limit }),
      workforceService.myLeave({ limit: props.limit }),
      workforceService.myOvertime({ limit: props.limit }),
    ])
    leave.value = uniqueById([...pl.data, ...l.data])
    overtime.value = uniqueById([...po.data, ...o.data])
    pendingCount.value = pl.total + po.total
    state.value = 'ready'
  } catch (err) {
    if (isNoProfileError(err)) {
      state.value = 'no-profile'
      return
    }
    loadError.value = wfErrorMessage(err, 'Không tải được đơn của bạn')
    state.value = 'error'
  }
}

onMounted(refresh)

defineExpose({ refresh })
</script>
