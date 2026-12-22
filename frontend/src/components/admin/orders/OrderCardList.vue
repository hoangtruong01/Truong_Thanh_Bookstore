<template>
  <div class="space-y-3" data-test="order-card-list">
    <!-- Đang tải -->
    <div v-if="loading" class="space-y-3 animate-pulse" aria-busy="true">
      <div v-for="n in 4" :key="n" class="h-24 bg-white border border-slate-200 rounded-2xl"></div>
    </div>

    <!-- Trống -->
    <div v-else-if="orders.length === 0" class="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-1">
      <p class="text-sm font-bold text-slate-700">{{ emptyText }}</p>
      <p class="text-xs text-slate-400 font-medium">{{ emptySubtext }}</p>
    </div>

    <ul v-else class="space-y-3">
      <li v-for="order in orders" :key="order._id">
        <button
          type="button"
          :data-order-id="order._id"
          data-test="order-card"
          :aria-label="`Xem chi tiết đơn ${order.orderCode}`"
          :class="[
            'w-full text-left bg-white border rounded-2xl px-4 py-3 space-y-1.5 shadow-xs cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600',
            selectedId === order._id ? 'border-blue-300 bg-blue-50/40' : 'border-slate-200 hover:bg-slate-50',
          ]"
          @click="emit('select', order, $event)"
        >
          <div class="flex items-center justify-between gap-2">
            <span class="font-mono text-xs font-bold text-slate-900 truncate">{{ order.orderCode }}</span>
            <StatusBadge :status="order.orderStatus" type="order" class="shrink-0 whitespace-nowrap" />
          </div>
          <p class="text-xs text-slate-500 truncate">
            {{ order.customerName || 'Vãng lai' }} · {{ formatDate(order.createdAt) }}
          </p>
          <div class="flex items-center justify-between gap-2 text-xs">
            <span class="flex items-center gap-1.5 min-w-0 whitespace-nowrap">
              <span class="font-bold text-slate-700">{{ shortPaymentMethod(order.paymentMethod) }}</span>
              <span
                :class="['px-1.5 py-px rounded-full text-[10px] font-bold', paymentPill(order.paymentStatus).className]"
                :title="paymentPill(order.paymentStatus).fullLabel"
              >
                {{ paymentPill(order.paymentStatus).label }}
              </span>
            </span>
            <span class="font-bold text-slate-900 whitespace-nowrap">{{ formatCurrency(order.total) }}</span>
          </div>
        </button>
      </li>
    </ul>

    <!-- Phân trang (giống DataTable) -->
    <nav
      v-if="!loading && totalItems > 0"
      class="flex items-center justify-between gap-2 text-xs"
      aria-label="Phân trang đơn hàng"
    >
      <button
        type="button"
        :disabled="currentPage <= 1"
        class="min-h-11 px-4 rounded-xl border border-slate-200 bg-white text-slate-600 font-bold disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
        @click="emit('page-change', currentPage - 1)"
      >
        Trước
      </button>
      <span class="font-bold text-slate-700">Trang {{ currentPage }} / {{ totalPages }}</span>
      <button
        type="button"
        :disabled="currentPage >= totalPages"
        class="min-h-11 px-4 rounded-xl border border-slate-200 bg-white text-slate-600 font-bold disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
        @click="emit('page-change', currentPage + 1)"
      >
        Sau
      </button>
    </nav>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { Order } from '@/types'
import StatusBadge from '@/components/StatusBadge.vue'
import { formatCurrency, formatDate } from '@/utils/helpers'
import { paymentPill, shortPaymentMethod } from './orderDisplay'

/** Danh sách đơn dạng thẻ cho màn hình hẹp (< lg). Bấm thẻ mở cùng ngăn chi tiết như bảng. */
const props = withDefaults(
  defineProps<{
    orders: Order[]
    loading?: boolean
    selectedId?: string
    currentPage?: number
    pageSize?: number
    totalItems?: number
    emptyText?: string
    emptySubtext?: string
  }>(),
  {
    loading: false,
    selectedId: '',
    currentPage: 1,
    pageSize: 10,
    totalItems: 0,
    emptyText: 'Chưa có đơn hàng nào.',
    emptySubtext: '',
  },
)

const emit = defineEmits<{
  (e: 'select', order: Order, event: MouseEvent): void
  (e: 'page-change', page: number): void
}>()

const totalPages = computed(() => Math.max(1, Math.ceil(props.totalItems / (props.pageSize || 1))))
</script>
