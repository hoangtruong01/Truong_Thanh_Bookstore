<template>
  <select
    :value="modelValue"
    :class="INPUT_CLASS"
    :disabled="disabled || (loading && !options.length)"
    :aria-label="ariaLabel"
    data-test="employee-select"
    @change="emit('update:modelValue', ($event.target as HTMLSelectElement).value)"
  >
    <option v-if="allLabel" value="">{{ allLabel }}</option>
    <option v-else value="" disabled>{{ loading ? 'Đang tải nhân viên…' : options.length ? 'Chọn nhân viên' : 'Chưa có hồ sơ nhân viên' }}</option>
    <option v-for="o in options" :key="o.value" :value="o.value">
      {{ o.label }}{{ o.status !== 'ACTIVE' ? ` (${EMPLOYMENT_STATUS[o.status]?.label ?? o.status})` : '' }}
    </option>
  </select>
</template>

<script setup lang="ts">
import { onMounted } from 'vue'
import { EMPLOYMENT_STATUS, INPUT_CLASS } from './wfUi'
import { useEmployeeDirectory } from './useEmployeeDirectory'

withDefaults(
  defineProps<{ modelValue: string; allLabel?: string; disabled?: boolean; ariaLabel?: string }>(),
  { allLabel: '', disabled: false, ariaLabel: 'Nhân viên' },
)
const emit = defineEmits<{ (e: 'update:modelValue', v: string): void }>()
const { options, loading, ensureLoaded } = useEmployeeDirectory()
onMounted(() => void ensureLoaded())
</script>
