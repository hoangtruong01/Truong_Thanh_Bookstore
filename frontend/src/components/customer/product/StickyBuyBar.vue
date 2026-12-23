<template>
  <!-- Phones only (below md): price + buy actions pinned to the bottom of the screen.
       Purely presentational: the purchase panel wires `add` / `buy` to its own handlers. -->
  <div
    class="md:hidden fixed inset-x-0 bottom-0 z-40 bg-white border-t border-slate-200 shadow-[0_-6px_20px_rgba(15,23,42,0.08)] px-4 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))]"
    data-testid="sticky-buy-bar"
  >
    <div class="flex items-center gap-2.5">
      <div class="min-w-0 flex-shrink-0 max-w-[34%]">
        <div class="text-[11px] font-semibold text-slate-500 leading-none">{{ outOfStock ? 'Hết hàng' : 'Giá' }}</div>
        <div class="text-base font-black text-[#dc2626] leading-tight truncate tabular-nums">{{ formatCurrency(price) }}</div>
        <div v-if="originalPrice" class="text-[11px] text-slate-400 line-through leading-none truncate tabular-nums">
          {{ formatCurrency(originalPrice) }}
        </div>
      </div>
      <button
        type="button"
        :disabled="outOfStock || adding"
        class="flex-1 min-w-0 min-h-11 px-2 rounded-xl leading-tight border-2 border-[#dc2626] text-[#dc2626] bg-white text-sm font-bold transition-colors cursor-pointer disabled:bg-slate-100 disabled:text-slate-400 disabled:border-slate-300 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#dc2626]"
        data-testid="sticky-add-to-cart"
        @click="emit('add')"
      >
        {{ adding ? 'Đang thêm...' : 'Thêm vào giỏ' }}
      </button>
      <button
        type="button"
        :disabled="outOfStock || buying"
        class="flex-1 min-w-0 min-h-11 px-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-bold transition-colors cursor-pointer disabled:bg-slate-300 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#dc2626] leading-tight"
        data-testid="sticky-buy-now"
        @click="emit('buy')"
      >
        {{ buying ? 'Đang xử lý...' : buyLabel }}
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { formatCurrency } from '@/utils/helpers'

defineProps<{
  /** Selling price shown to the customer (already resolved by the panel). */
  price: number
  /** List price, only when there is a real discount. */
  originalPrice?: number | null
  outOfStock: boolean
  adding: boolean
  buying: boolean
  buyLabel: string
}>()

const emit = defineEmits<{ add: []; buy: [] }>()
</script>
