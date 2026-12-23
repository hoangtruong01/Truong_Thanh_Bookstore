<template>
  <span
    :class="[
      'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold whitespace-nowrap select-none',
      classes.badge,
    ]"
    :data-status="status"
  >
    <span class="w-1.5 h-1.5 rounded-full" :class="classes.dot" aria-hidden="true"></span>
    {{ meta?.label ?? status }}
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { STATUS_TONE_CLASSES, UNKNOWN_STATUS_CLASSES } from '@/utils/helpers'
import { ATTENDANCE_STATUS, EMPLOYMENT_STATUS, REQUEST_STATUS, type PillMeta } from './wfUi'

// Separate maps: REQUESTED/APPROVED mean different things than the order/refund
// statuses in StatusBadge, so the workforce labels live here.
const props = withDefaults(
  defineProps<{
    status: string
    kind?: 'attendance' | 'request' | 'employment'
  }>(),
  { kind: 'request' },
)

const MAPS: Record<string, Record<string, PillMeta>> = {
  attendance: ATTENDANCE_STATUS,
  request: REQUEST_STATUS,
  employment: EMPLOYMENT_STATUS,
}

const meta = computed(() => MAPS[props.kind]?.[props.status])
const classes = computed(() => (meta.value ? STATUS_TONE_CLASSES[meta.value.tone] : UNKNOWN_STATUS_CLASSES))
</script>
