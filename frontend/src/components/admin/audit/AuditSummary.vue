<template>
  <div class="flex flex-wrap items-center gap-x-1.5 gap-y-1 min-w-0">
    <template v-if="first">
      <span v-if="first.kind === 'diff' || first.kind === 'text'" class="text-[11px] font-semibold text-slate-400">{{ first.label }}</span>
      <AuditChangeValue :row="first" compact />
    </template>
    <span v-else-if="firstNote" class="text-slate-600 truncate max-w-[260px]" :title="firstNote.text">{{ firstNote.label }}: {{ firstNote.text }}</span>
    <span v-else class="text-slate-400">—</span>
    <span v-if="more > 0" class="text-[11px] font-bold text-slate-400" :title="`Còn ${more} thông tin khác, mở chi tiết để xem`">+{{ more }}</span>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import AuditChangeValue from './AuditChangeValue.vue'
import type { TimelineItem } from './auditLogUi'

const props = defineProps<{ item: TimelineItem }>()

const first = computed(() => props.item.rows[0] ?? null)
const firstNote = computed(() => props.item.notes[0] ?? null)
const more = computed(() => {
  const shown = first.value ? 1 : firstNote.value ? 1 : 0
  return props.item.rows.length + props.item.notes.length - shown
})
</script>
