<template>
  <section aria-labelledby="pending-work-title" class="space-y-2">
    <div class="flex items-center justify-between">
      <h2 id="pending-work-title" class="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
        Cần xử lý
      </h2>
      <button
        type="button"
        class="text-[11px] font-bold text-blue-600 hover:text-blue-700 disabled:opacity-50 cursor-pointer"
        :disabled="loading"
        @click="refresh"
      >
        {{ loading ? 'Đang tải…' : 'Làm mới' }}
      </button>
    </div>
    <div v-if="items.length === 0" class="text-xs text-slate-500">Không có mục nào theo quyền của bạn.</div>
    <div v-else class="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
      <router-link
        v-for="item in items"
        :key="item.key"
        :to="item.to"
        :title="item.count === null ? 'Không tải được số liệu' : item.hint"
        :data-testid="`pending-${item.key}`"
        class="group flex flex-col justify-between min-h-[84px] rounded-xl border border-slate-200 bg-white px-3.5 py-3 hover:border-blue-300 hover:shadow-xs transition-colors dark:bg-slate-900 dark:border-slate-800"
      >
        <span class="text-xs font-semibold text-slate-500 dark:text-slate-400 leading-snug">{{ item.label }}</span>
        <span
          class="text-2xl font-extrabold tabular-nums"
          :class="countClass(item)"
        >
          <template v-if="loading && item.count === null">…</template>
          <template v-else>{{ item.count === null ? '—' : item.count }}</template>
        </span>
      </router-link>
    </div>
  </section>
</template>

<script setup lang="ts">
import { onMounted } from 'vue'
import { usePendingWork, type PendingItem } from '@/composables/usePendingWork'

const { items, loading, refresh } = usePendingWork()

function countClass(item: PendingItem): string {
  if (!item.count) return 'text-slate-400 dark:text-slate-500'
  if (item.tone === 'red') return 'text-red-600'
  if (item.tone === 'amber') return 'text-amber-600'
  return 'text-slate-900 dark:text-white'
}

onMounted(refresh)
defineExpose({ refresh })
</script>
