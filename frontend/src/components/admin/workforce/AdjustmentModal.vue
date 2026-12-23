<template>
  <FormModal
    :model-value="modelValue"
    :title="mode === 'direct' ? 'Điều chỉnh trực tiếp' : 'Xin điều chỉnh lượt chấm công'"
    :subtitle="record ? `Lượt ngày ${formatDay(record.workDate)} · hiện tại ${formatTime(record.clockInAt)} – ${formatTime(record.clockOutAt)}` : ''"
    size="sm"
    :loading="busy"
    @update:model-value="(v: boolean) => emit('update:modelValue', v)"
  >
    <form class="space-y-3" novalidate @submit.prevent="submit">
      <p v-if="mode === 'direct'" class="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800">
        Chỉ chủ hệ thống (SUPER_ADMIN) dùng được. Giờ mới áp dụng ngay, giá trị gốc được giữ lại trong lịch sử.
      </p>
      <p v-else class="text-xs text-slate-500">Quản lý sẽ duyệt yêu cầu; giờ chấm công chỉ đổi sau khi được duyệt.</p>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label class="block">
          <span class="block text-xs font-bold text-slate-700 mb-1">Giờ vào (giờ VN) *</span>
          <input v-model="clockIn" type="datetime-local" required :class="INPUT_CLASS" data-test="adj-in" />
        </label>
        <label class="block">
          <span class="block text-xs font-bold text-slate-700 mb-1">Giờ ra (giờ VN) *</span>
          <input v-model="clockOut" type="datetime-local" required :class="INPUT_CLASS" data-test="adj-out" />
        </label>
      </div>
      <label class="block">
        <span class="block text-xs font-bold text-slate-700 mb-1">{{ mode === 'direct' ? 'Lý do chính đáng của nhân viên *' : 'Lý do *' }}</span>
        <textarea v-model="reason" rows="3" maxlength="500" required :class="INPUT_CLASS" placeholder="Ví dụ: quên bấm ra ca, máy hết pin…" data-test="adj-reason"></textarea>
      </label>
      <p v-if="formError" class="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700" role="alert" data-test="adj-error">
        {{ formError }}
      </p>
    </form>
    <template #footer>
      <button type="button" :disabled="busy" class="min-h-11 px-4 text-sm font-bold text-slate-600 hover:bg-slate-200 rounded-xl cursor-pointer disabled:opacity-50" @click="emit('update:modelValue', false)">
        Hủy bỏ
      </button>
      <button
        type="button"
        :disabled="busy"
        class="min-h-11 px-5 text-sm font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl cursor-pointer disabled:opacity-50 inline-flex items-center gap-2"
        data-test="adj-submit"
        @click="submit"
      >
        <span v-if="busy" class="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" aria-hidden="true"></span>
        {{ mode === 'direct' ? 'Lưu điều chỉnh' : 'Gửi yêu cầu' }}
      </button>
    </template>
  </FormModal>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import { useToast } from 'vue-toastification'
import FormModal from '@/components/FormModal.vue'
import { workforceService, wfErrorMessage } from '@/services/workforce.service'
import type { AttendanceRecord } from '@/types/workforce'
import { formatDay, formatTime, INPUT_CLASS, isoToVnLocal, reasonError, vnLocalToInstant } from './wfUi'

/**
 * Staff request (POST :id/adjustments) or SUPER_ADMIN direct correction
 * (POST :id/adjust). Both send the record revision for the backend CAS check.
 */
const props = withDefaults(
  defineProps<{ modelValue: boolean; record: AttendanceRecord | null; mode?: 'request' | 'direct' }>(),
  { mode: 'request' },
)
const emit = defineEmits<{ (e: 'update:modelValue', v: boolean): void; (e: 'done'): void }>()

const toast = useToast()
const clockIn = ref('')
const clockOut = ref('')
const reason = ref('')
const formError = ref('')
const busy = ref(false)

watch(
  () => [props.modelValue, props.record] as const,
  ([open, rec]) => {
    if (open && rec) {
      clockIn.value = isoToVnLocal(rec.clockInAt)
      clockOut.value = isoToVnLocal(rec.clockOutAt)
      reason.value = ''
      formError.value = ''
    }
  },
  { immediate: true },
)

async function submit() {
  if (busy.value || !props.record) return
  const inAt = vnLocalToInstant(clockIn.value)
  const outAt = vnLocalToInstant(clockOut.value)
  if (!inAt || !outAt) {
    formError.value = 'Vui lòng nhập đủ giờ vào và giờ ra'
    return
  }
  if (outAt <= inAt) {
    // Same offset on both strings, so lexical order = time order. Final check is server-side.
    formError.value = 'Giờ ra phải sau giờ vào'
    return
  }
  const rErr = reasonError(reason.value)
  if (rErr) {
    formError.value = rErr
    return
  }
  busy.value = true
  formError.value = ''
  const payload = {
    clockInAt: inAt,
    clockOutAt: outAt,
    reason: reason.value.trim(),
    expectedRevision: props.record.revision,
  }
  try {
    if (props.mode === 'direct') {
      await workforceService.directAdjust(props.record._id, payload)
      toast.success('Đã điều chỉnh lượt chấm công')
    } else {
      await workforceService.requestAdjustment(props.record._id, payload)
      toast.success('Đã gửi yêu cầu điều chỉnh, chờ quản lý duyệt')
    }
    emit('update:modelValue', false)
    emit('done')
  } catch (err) {
    formError.value = wfErrorMessage(err, 'Không gửi được, vui lòng thử lại')
  } finally {
    busy.value = false
  }
}
</script>
