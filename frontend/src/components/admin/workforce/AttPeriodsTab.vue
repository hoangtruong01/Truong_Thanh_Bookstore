<template>
  <div class="space-y-4">
    <div :class="[CARD_CLASS, 'p-4 sm:p-5 space-y-3']">
      <div>
        <h3 class="text-sm font-bold text-slate-900">Khóa kỳ chấm công</h3>
        <p class="text-xs text-slate-500">
          Khi khóa, mọi thao tác chấm công, điều chỉnh, gán ca và đơn trong tháng đều bị chặn. Chỉ khóa được khi không còn lượt chưa duyệt, điều chỉnh hay đơn chờ duyệt trong kỳ.
        </p>
      </div>
      <div class="flex flex-col sm:flex-row sm:items-end gap-3">
        <label class="block">
          <span :class="LABEL_CLASS">Kỳ (tháng)</span>
          <input v-model="period" type="month" :class="[INPUT_CLASS, 'sm:w-48']" data-test="lock-period-input" />
        </label>
        <button type="button" :class="BTN_PRIMARY" :disabled="!period || busy" data-test="lock-period" @click="openLock">Khóa kỳ {{ period }}</button>
      </div>
      <div v-if="blockReason" class="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-sm text-amber-800" role="alert" data-test="lock-block-reason">
        <p class="font-bold">Chưa khóa được kỳ {{ blockPeriod }}</p>
        <p>{{ blockReason }}</p>
        <p class="mt-1 text-xs">Xử lý ở tab “Lượt chấm công”, “Điều chỉnh” hoặc trang Nghỉ phép & Tăng ca, rồi thử lại.</p>
      </div>
    </div>

    <section :class="[CARD_CLASS, 'p-4 sm:p-5']" aria-labelledby="locked-title">
      <div class="flex items-baseline justify-between gap-2">
        <h3 id="locked-title" class="text-sm font-bold text-slate-900">Các kỳ đã khóa</h3>
        <p v-if="!isSuperAdmin" class="text-xs text-slate-500" data-test="unlock-hint">Chỉ chủ hệ thống (SUPER_ADMIN) được mở khóa.</p>
      </div>
      <div v-if="loading" class="mt-3 space-y-2 animate-pulse"><div v-for="n in 2" :key="n" class="h-12 bg-slate-100 rounded-xl"></div></div>
      <p v-else-if="loadError" class="mt-3 text-sm text-rose-700" role="alert">{{ loadError }}</p>
      <p v-else-if="!periods.length" class="mt-3 text-sm text-slate-500">Chưa có kỳ nào bị khóa.</p>
      <ul v-else class="mt-2 divide-y divide-slate-100" data-test="locked-periods">
        <li v-for="p in periods" :key="p._id" class="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <p class="text-sm font-bold text-slate-900">Kỳ {{ p.period }}</p>
            <p class="text-xs text-slate-500">Khóa lúc {{ formatDateTime(p.lockedAt) }} · {{ userName(p.lockedBy) }}</p>
          </div>
          <button
            v-if="isSuperAdmin"
            type="button"
            :class="[BTN_SECONDARY, 'text-rose-700! border-rose-200! hover:bg-rose-50!']"
            data-test="unlock-period"
            @click="openUnlock(p.period)"
          >
            Mở khóa
          </button>
        </li>
      </ul>
    </section>

    <ReasonModal
      v-model="modalOpen"
      :title="mode === 'lock' ? `Khóa kỳ ${target}` : `Mở khóa kỳ ${target}`"
      :subtitle="mode === 'lock' ? 'Sau khi khóa, dữ liệu chấm công trong tháng không sửa được nữa.' : 'Mở khóa cho phép sửa lại dữ liệu chấm công của tháng này.'"
      :confirm-text="mode === 'lock' ? 'Khóa kỳ' : 'Mở khóa'"
      :variant="mode === 'lock' ? 'primary' : 'danger'"
      :loading="busy"
      :error="modalError"
      @confirm="submit"
    />
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useToast } from 'vue-toastification'
import ReasonModal from './ReasonModal.vue'
import { workforceService, wfErrorMessage, wfErrorStatus } from '@/services/workforce.service'
import type { PeriodLock } from '@/types/workforce'
import { BTN_PRIMARY, BTN_SECONDARY, CARD_CLASS, INPUT_CLASS, LABEL_CLASS, formatDateTime, vnToday } from './wfUi'
import { useEmployeeDirectory } from './useEmployeeDirectory'

const props = defineProps<{ isSuperAdmin: boolean }>()

const toast = useToast()
const { userName, ensureLoaded } = useEmployeeDirectory()
const period = ref(vnToday().slice(0, 7))
const periods = ref<PeriodLock[]>([])
const loading = ref(false)
const loadError = ref('')
const busy = ref(false)
const modalOpen = ref(false)
const modalError = ref('')
const mode = ref<'lock' | 'unlock'>('lock')
const target = ref('')
const blockReason = ref('')
const blockPeriod = ref('')

async function load() {
  loading.value = true
  loadError.value = ''
  try {
    periods.value = await workforceService.listLockedPeriods()
  } catch (err) {
    loadError.value = wfErrorMessage(err, 'Không tải được danh sách kỳ đã khóa')
  } finally {
    loading.value = false
  }
}

function openLock() {
  mode.value = 'lock'
  target.value = period.value
  modalError.value = ''
  modalOpen.value = true
}

function openUnlock(p: string) {
  if (!props.isSuperAdmin) return
  mode.value = 'unlock'
  target.value = p
  modalError.value = ''
  modalOpen.value = true
}

async function submit(reason: string) {
  if (busy.value) return
  busy.value = true
  modalError.value = ''
  try {
    if (mode.value === 'lock') {
      await workforceService.lockPeriod(target.value, reason)
      blockReason.value = ''
      toast.success(`Đã khóa kỳ ${target.value}`)
    } else {
      await workforceService.unlockPeriod(target.value, reason)
      toast.success(`Đã mở khóa kỳ ${target.value}`)
    }
    modalOpen.value = false
    await load()
  } catch (err) {
    const msg = wfErrorMessage(err, 'Không thực hiện được, vui lòng thử lại')
    // 409 when the month still has unfinished items: keep the backend reason visible.
    if (mode.value === 'lock' && wfErrorStatus(err) === 409) {
      blockReason.value = msg
      blockPeriod.value = target.value
      modalOpen.value = false
    } else {
      modalError.value = msg
    }
  } finally {
    busy.value = false
  }
}

onMounted(() => {
  void ensureLoaded()
  void load()
})
</script>
