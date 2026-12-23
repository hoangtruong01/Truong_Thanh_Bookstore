<template>
  <div v-if="page && page.total > page.limit" class="flex items-center justify-between gap-2" data-test="pager">
    <button type="button" :class="BTN_SECONDARY" :disabled="disabled || page.page <= 1" @click="emit('go', page.page - 1)">Trước</button>
    <span class="text-xs text-slate-500">Trang {{ page.page }} / {{ pages }} · {{ page.total }} mục</span>
    <button type="button" :class="BTN_SECONDARY" :disabled="disabled || page.page >= pages" @click="emit('go', page.page + 1)">Sau</button>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { BTN_SECONDARY } from './wfUi'

const props = withDefaults(
  defineProps<{ page: { page: number; limit: number; total: number } | null; disabled?: boolean }>(),
  { disabled: false },
)
const emit = defineEmits<{ (e: 'go', page: number): void }>()
const pages = computed(() => (props.page ? Math.max(1, Math.ceil(props.page.total / props.page.limit)) : 1))
</script>
