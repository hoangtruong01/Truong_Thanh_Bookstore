<template>
  <div v-if="state === 'loading'" class="space-y-2 animate-pulse" aria-busy="true">
    <div v-for="n in 3" :key="n" class="h-20 bg-slate-100 rounded-2xl"></div>
  </div>
  <div v-else-if="state === 'error'" :class="[CARD_CLASS, 'p-4 space-y-2']" role="alert">
    <p class="text-sm text-rose-700">{{ error }}</p>
    <button type="button" :class="BTN_SECONDARY" @click="emit('retry')">Thử lại</button>
  </div>
  <p v-else-if="!items.length" class="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">
    {{ emptyText }}
  </p>
  <ul v-else class="space-y-2" data-test="request-list">
    <li v-for="it in items" :key="it.id" :class="[CARD_CLASS, 'p-4 flex flex-col sm:flex-row sm:items-center gap-3']" :data-id="it.id">
      <div class="flex-1 min-w-0">
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-sm font-bold text-slate-900">{{ it.title }}</span>
          <WfStatusPill :status="it.status" kind="request" />
        </div>
        <p class="text-sm text-slate-700 mt-0.5">{{ it.detail }}</p>
        <p class="text-xs text-slate-500 mt-0.5 break-words">Lý do: {{ it.reason }}</p>
        <p v-if="it.review" class="text-xs text-slate-500 mt-0.5 break-words">{{ it.review }}</p>
        <p class="text-[11px] text-slate-400 mt-0.5">Gửi lúc {{ it.createdAt }}</p>
      </div>
      <button
        v-if="it.status === 'REQUESTED'"
        type="button"
        :class="[BTN_SECONDARY, 'w-full sm:w-auto text-rose-700! border-rose-200! hover:bg-rose-50!']"
        data-test="cancel-request"
        @click="emit('cancel', it.id)"
      >
        Hủy đơn
      </button>
    </li>
  </ul>
</template>

<script setup lang="ts">
import WfStatusPill from './WfStatusPill.vue'
import { BTN_SECONDARY, CARD_CLASS, type MyRequestItem } from './wfUi'

defineProps<{
  state: 'loading' | 'ready' | 'error'
  error?: string
  items: MyRequestItem[]
  emptyText: string
}>()
const emit = defineEmits<{ (e: 'retry'): void; (e: 'cancel', id: string): void }>()
</script>
