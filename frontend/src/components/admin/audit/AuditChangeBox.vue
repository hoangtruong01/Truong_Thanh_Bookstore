<template>
  <div class="border border-slate-200 rounded-[14px] overflow-hidden bg-white text-xs">
    <div
      v-for="(row, i) in item.rows"
      :key="i"
      class="grid grid-cols-[76px_minmax(0,1fr)] sm:grid-cols-[104px_minmax(0,1fr)] gap-2.5 px-3 py-2 items-center"
      :class="i > 0 ? 'border-t border-slate-100' : ''"
    >
      <span class="text-[11px] font-bold text-slate-500">{{ row.label }}</span>
      <AuditChangeValue :row="row" />
    </div>
    <p
      v-for="(n, i) in item.notes"
      :key="`n-${i}`"
      class="px-3 py-2 bg-slate-50/70 text-xs text-slate-700 break-words"
      :class="item.rows.length || i > 0 ? 'border-t border-slate-100' : ''"
    >
      <b class="text-[11px] font-bold text-slate-500 mr-1.5">{{ n.label }}</b>{{ n.text }}
    </p>
    <p
      v-if="showMeta && metaParts.length"
      class="flex flex-wrap gap-x-4 gap-y-1 px-3 py-2 text-[11px] font-semibold text-slate-400"
      :class="item.rows.length || item.notes.length ? 'border-t border-slate-100' : ''"
    >
      <span v-for="m in metaParts" :key="m.label" :title="m.title">{{ m.label }}: {{ m.value }}</span>
    </p>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import AuditChangeValue from './AuditChangeValue.vue'
import { routeLabel, type TimelineItem } from './auditLogUi'

const props = defineProps<{
  item: TimelineItem
  /** Hiện máy, mã yêu cầu và màn thao tác (trang Nhật ký thao tác). */
  showMeta?: boolean
}>()

const metaParts = computed(() => {
  const parts: Array<{ label: string; value: string; title?: string }> = []
  if (props.item.ip) parts.push({ label: 'Máy', value: props.item.ip })
  if (props.item.correlationId) parts.push({ label: 'Mã yêu cầu', value: props.item.correlationId })
  const page = routeLabel(props.item.route)
  if (page) parts.push({ label: 'Thao tác qua', value: page, title: props.item.route })
  if (props.item.source === 'ledger') parts.push({ label: 'Nguồn', value: 'Sổ kho' })
  return parts
})
</script>
