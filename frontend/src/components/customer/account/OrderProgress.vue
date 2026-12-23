<template>
  <!-- Compact status stepper for an order card; nothing is rendered for cancelled/returned orders
       (their status pill already says it all). Reached steps are green, the next one is amber. -->
  <ol v-if="step !== null" aria-label="Tiến trình đơn hàng" class="flex items-start lg:max-w-xl" data-testid="order-progress">
    <li
      v-for="(label, idx) in ORDER_PROGRESS_STEPS"
      :key="label"
      class="relative flex-1 flex flex-col items-center text-center min-w-0"
      :aria-current="idx === step ? 'step' : undefined"
      :data-state="stateOf(idx)"
    >
      <!-- connector from the previous step's dot to this one -->
      <span
        v-if="idx > 0"
        aria-hidden="true"
        class="absolute top-[7px] right-1/2 w-full h-0.5"
        :class="idx <= step ? 'bg-emerald-500' : 'bg-slate-200'"
      ></span>
      <span
        aria-hidden="true"
        class="relative z-10 w-4 h-4 rounded-full border-2"
        :class="{
          'bg-emerald-500 border-emerald-500': stateOf(idx) === 'done',
          'bg-amber-50 border-amber-500': stateOf(idx) === 'next',
          'bg-white border-slate-300': stateOf(idx) === 'todo',
        }"
      ></span>
      <span
        class="mt-1.5 text-[11px] leading-tight px-0.5"
        :class="{
          'font-bold text-slate-800': stateOf(idx) === 'done',
          'font-bold text-amber-700': stateOf(idx) === 'next',
          'font-medium text-slate-400': stateOf(idx) === 'todo',
        }"
      >
        {{ label }}
        <span class="sr-only">{{ SR_TEXT[stateOf(idx)] }}</span>
      </span>
    </li>
  </ol>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { ORDER_PROGRESS_STEPS, getOrderProgressStep } from './orderProgress'

const props = defineProps<{ status: string | null | undefined }>()

type StepState = 'done' | 'next' | 'todo'
const SR_TEXT: Record<StepState, string> = { done: '(đã xong)', next: '(đang chờ)', todo: '(chưa tới)' }

const step = computed(() => getOrderProgressStep(props.status))

function stateOf(idx: number): StepState {
  const reached = step.value ?? -1
  if (idx <= reached) return 'done'
  if (idx === reached + 1) return 'next'
  return 'todo'
}
</script>
