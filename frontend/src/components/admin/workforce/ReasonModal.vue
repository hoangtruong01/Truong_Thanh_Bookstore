<template>
  <FormModal
    :model-value="modelValue"
    :title="title"
    :subtitle="subtitle"
    size="sm"
    :loading="loading"
    @update:model-value="(v: boolean) => emit('update:modelValue', v)"
  >
    <form class="space-y-3" @submit.prevent="submit">
      <slot></slot>
      <div>
        <label :for="inputId" class="block text-xs font-bold text-slate-700 mb-1">
          {{ reasonLabel }} <span class="text-rose-600" aria-hidden="true">*</span>
        </label>
        <textarea
          :id="inputId"
          v-model="reason"
          rows="3"
          maxlength="500"
          required
          :aria-invalid="!!shownError"
          :aria-describedby="`${inputId}-hint`"
          class="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none"
          :placeholder="placeholder"
          data-test="reason-input"
        ></textarea>
        <p :id="`${inputId}-hint`" class="mt-1 text-xs" :class="shownError ? 'text-rose-600' : 'text-slate-400'">
          {{ shownError || 'Bắt buộc, 3–500 ký tự. Lý do được lưu vào lịch sử thay đổi.' }}
        </p>
      </div>
      <p v-if="error" class="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700" role="alert" data-test="reason-error">
        {{ error }}
      </p>
    </form>
    <template #footer>
      <button
        type="button"
        :disabled="loading"
        class="min-h-11 px-4 text-sm font-bold text-slate-600 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer disabled:opacity-50"
        @click="emit('update:modelValue', false)"
      >
        Hủy bỏ
      </button>
      <button
        type="button"
        :disabled="loading"
        :class="[
          'min-h-11 px-5 text-sm font-bold text-white rounded-xl transition-colors cursor-pointer disabled:opacity-50 inline-flex items-center gap-2',
          variant === 'danger' ? 'bg-rose-600 hover:bg-rose-700' : 'bg-blue-600 hover:bg-blue-700',
        ]"
        data-test="reason-confirm"
        @click="submit"
      >
        <span v-if="loading" class="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" aria-hidden="true"></span>
        {{ confirmText }}
      </button>
    </template>
  </FormModal>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import FormModal from '@/components/FormModal.vue'
import { reasonError } from './wfUi'

/**
 * Confirmation dialog with the mandatory reason every workforce write needs.
 * Emits `confirm(reason)` only when the reason passes the backend rule (3–500).
 * The parent keeps the dialog open on error and passes the message via `error`.
 */
const props = withDefaults(
  defineProps<{
    modelValue: boolean
    title: string
    subtitle?: string
    confirmText?: string
    reasonLabel?: string
    placeholder?: string
    variant?: 'primary' | 'danger'
    loading?: boolean
    error?: string
    /** Optional extra validation run before emitting (e.g. other fields in the slot). */
    validate?: () => string
  }>(),
  {
    subtitle: '',
    confirmText: 'Xác nhận',
    reasonLabel: 'Lý do',
    placeholder: 'Nhập lý do…',
    variant: 'primary',
    loading: false,
    error: '',
    validate: undefined,
  },
)

const emit = defineEmits<{
  (e: 'update:modelValue', v: boolean): void
  (e: 'confirm', reason: string): void
}>()

const inputId = `wf-reason-${Math.random().toString(36).slice(2, 8)}`
const reason = ref('')
const touched = ref(false)
const extraError = ref('')

const shownError = computed(() => (touched.value ? reasonError(reason.value) || extraError.value : ''))

watch(
  () => props.modelValue,
  (open) => {
    if (open) {
      reason.value = ''
      touched.value = false
      extraError.value = ''
    }
  },
)

function submit() {
  if (props.loading) return
  touched.value = true
  extraError.value = props.validate ? props.validate() : ''
  if (reasonError(reason.value) || extraError.value) return
  emit('confirm', reason.value.trim())
}
</script>
