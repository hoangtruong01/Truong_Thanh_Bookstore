<template>
  <!-- Quyền: chip thêm / bỏ -->
  <span v-if="row.kind === 'set'" class="inline-flex flex-wrap items-center gap-1.5">
    <span
      v-for="p in row.added"
      :key="`a-${p.key}`"
      class="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold bg-emerald-50 text-emerald-700 whitespace-nowrap"
      :title="`Thêm quyền: ${p.title}`"
    ><span aria-hidden="true">+&nbsp;</span><span class="sr-only">Thêm </span>{{ p.label }}</span>
    <span
      v-for="p in row.removed"
      :key="`r-${p.key}`"
      class="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold bg-rose-50 text-rose-600 whitespace-nowrap"
      :title="`Bỏ quyền: ${p.title}`"
    ><span aria-hidden="true">−&nbsp;</span><span class="sr-only">Bỏ </span>{{ p.label }}</span>
    <span v-if="!compact && row.kept.length" class="text-[11px] font-semibold text-slate-400">
      · giữ nguyên: {{ row.kept.map((p) => p.label).join(', ') }}
    </span>
  </span>

  <!-- Tồn kho: số trước → sau và chênh lệch -->
  <span v-else-if="row.kind === 'stock'" class="inline-flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 font-bold tabular-nums">
    <template v-if="compact">
      <span :class="deltaClass(row.delta)">{{ formatSigned(row.delta) }}</span>
      <span class="text-[11px] font-semibold text-slate-400">tồn {{ formatNumber(row.before) }} → {{ formatNumber(row.after) }}</span>
    </template>
    <template v-else>
      <del class="was">{{ formatNumber(row.before) }}</del>
      <span class="text-slate-400 font-normal" aria-hidden="true">→</span>
      <ins class="no-underline text-slate-900">{{ formatNumber(row.after) }}</ins>
      <span :class="deltaClass(row.delta)">({{ formatSigned(row.delta) }})</span>
    </template>
  </span>

  <!-- Giá trị trước → sau -->
  <span v-else-if="row.kind === 'diff'" class="inline-flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 font-bold">
    <template v-if="row.before !== null">
      <del class="was">{{ row.before }}</del>
      <span class="text-slate-400 font-normal" aria-hidden="true">→</span>
    </template>
    <ins v-if="row.after !== null" class="no-underline text-slate-900">{{ row.after }}</ins>
    <span v-else class="text-slate-400 font-semibold">Để trống</span>
  </span>

  <span v-else class="font-semibold text-slate-700 break-words">{{ row.value }}</span>
</template>

<script setup lang="ts">
import { formatNumber, formatSigned, type ChangeRow } from './auditLogUi'

defineProps<{
  row: ChangeRow
  /** Dạng gọn cho ô bảng: không liệt kê quyền giữ nguyên, tồn kho hiện chênh lệch trước. */
  compact?: boolean
}>()

function deltaClass(delta: number): string {
  if (delta > 0) return 'text-emerald-700'
  if (delta < 0) return 'text-rose-600'
  return 'text-slate-500'
}
</script>

<style scoped>
.was {
  color: #94a3b8;
  font-weight: 600;
  text-decoration: line-through;
  text-decoration-color: #fda4af;
}
</style>
