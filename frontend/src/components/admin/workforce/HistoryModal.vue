<template>
  <FormModal :model-value="modelValue" :title="title" :subtitle="subtitle" size="lg" hide-footer @update:model-value="(v: boolean) => emit('update:modelValue', v)">
    <div v-if="state === 'loading'" class="space-y-2 animate-pulse" aria-busy="true">
      <div v-for="n in 3" :key="n" class="h-16 bg-slate-100 rounded-2xl"></div>
    </div>
    <div v-else-if="state === 'error'" class="space-y-2" role="alert">
      <p class="text-sm text-rose-700">{{ error }}</p>
      <button type="button" :class="BTN_SECONDARY" @click="load(page?.page ?? 1)">Thử lại</button>
    </div>
    <p v-else-if="!entries.length" class="text-sm text-slate-500 text-center py-6">Chưa có lịch sử thay đổi.</p>
    <ol v-else class="space-y-2" data-test="history-list">
      <li v-for="e in entries" :key="e._id" class="rounded-2xl border border-slate-200 p-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <p class="text-sm font-bold text-slate-900">
            {{ auditActionLabel(e.action) }}
            <span class="text-xs font-medium text-slate-400">· phiên bản {{ e.revision }}</span>
          </p>
          <p class="text-xs text-slate-500">{{ formatDateTime(e.createdAt) }} · {{ userName(e.actor) }}</p>
        </div>
        <p class="mt-1 text-xs text-slate-600 break-words">Lý do: {{ e.reason }}</p>
        <ul v-if="changes(e).length" class="mt-1.5 space-y-0.5 text-xs text-slate-500">
          <li v-for="c in changes(e)" :key="c.key" class="break-words">
            <span class="font-semibold text-slate-600">{{ c.key }}</span>: {{ c.before }} → {{ c.after }}
          </li>
        </ul>
      </li>
    </ol>
    <WfPager class="mt-3" :page="page" :disabled="state === 'loading'" @go="load" />
  </FormModal>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import FormModal from '@/components/FormModal.vue'
import WfPager from './WfPager.vue'
import { wfErrorMessage } from '@/services/workforce.service'
import type { AuditEntry, Paged } from '@/types/workforce'
import { auditActionLabel, BTN_SECONDARY, formatDateTime } from './wfUi'
import { useEmployeeDirectory } from './useEmployeeDirectory'

/** Append-only audit trail of one entity (GET .../:id/history). */
const props = withDefaults(
  defineProps<{
    modelValue: boolean
    title?: string
    subtitle?: string
    loader: (page: number) => Promise<Paged<AuditEntry>>
  }>(),
  { title: 'Lịch sử thay đổi', subtitle: '' },
)
const emit = defineEmits<{ (e: 'update:modelValue', v: boolean): void }>()

const { userName } = useEmployeeDirectory()
const state = ref<'loading' | 'ready' | 'error'>('loading')
const error = ref('')
const entries = ref<AuditEntry[]>([])
const page = ref<Paged<AuditEntry> | null>(null)

const IGNORED = new Set(['_id', '__v', 'createdAt', 'updatedAt', 'revision', 'writeSeq'])

function show(v: unknown): string {
  if (v === null || v === undefined || v === '') return '—'
  if (typeof v === 'string') return /^\d{4}-\d{2}-\d{2}T/.test(v) ? formatDateTime(v) : v
  if (Array.isArray(v)) return v.length ? v.map(show).join(', ') : '—'
  if (typeof v === 'object') return JSON.stringify(v)
  return String(v)
}

function changes(e: AuditEntry) {
  if (!e.before) return []
  const keys = new Set([...Object.keys(e.before), ...Object.keys(e.after ?? {})])
  const out: { key: string; before: string; after: string }[] = []
  for (const k of keys) {
    if (IGNORED.has(k)) continue
    const b = JSON.stringify(e.before[k] ?? null)
    const a = JSON.stringify(e.after?.[k] ?? null)
    if (a !== b) out.push({ key: k, before: show(e.before[k]), after: show(e.after?.[k]) })
  }
  return out
}

async function load(p = 1) {
  state.value = 'loading'
  error.value = ''
  try {
    const res = await props.loader(p)
    entries.value = res.data
    page.value = res
    state.value = 'ready'
  } catch (err) {
    error.value = wfErrorMessage(err, 'Không tải được lịch sử')
    state.value = 'error'
  }
}

watch(
  () => props.modelValue,
  (open) => {
    if (open) void load(1)
  },
  { immediate: true },
)
</script>
