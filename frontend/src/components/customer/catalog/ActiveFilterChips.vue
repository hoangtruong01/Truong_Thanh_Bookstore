<template>
  <div
    :class="
      compact
        ? 'flex items-center gap-2 overflow-x-auto scrollbar-none -mx-4 px-4 pb-1'
        : 'bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap items-center gap-2 shadow-xs'
    "
  >
    <span v-if="!compact" class="text-xs font-black text-slate-500 uppercase tracking-wider mr-1">Bộ lọc:</span>

    <!-- Category Tag -->
    <span v-if="categoryName" :class="[chipClass, 'bg-red-50 text-[#dc2626] border-red-200/60']">
      Danh mục: {{ categoryName }}
      <button :class="[removeClass, 'hover:text-red-800']" :aria-label="`Bỏ lọc danh mục ${categoryName}`" @click="emit('clear-category')">✕</button>
    </span>

    <!-- Product Type Tag (only when the page passes it: mobile toolbar) -->
    <span v-if="productTypeLabel" :class="[chipClass, neutralClass]">
      Loại: {{ productTypeLabel }}
      <button :class="[removeClass, 'hover:text-red-600']" :aria-label="`Bỏ lọc loại ${productTypeLabel}`" @click="emit('clear-product-type')">✕</button>
    </span>

    <!-- Sub-option Tag (only when the page passes it: mobile toolbar) -->
    <span v-if="subOption" :class="[chipClass, neutralClass]">
      {{ subOption }}
      <button :class="[removeClass, 'hover:text-red-600']" :aria-label="`Bỏ lọc ${subOption}`" @click="emit('clear-sub-option')">✕</button>
    </span>

    <!-- Search Query Tag -->
    <span v-if="searchQuery" :class="[chipClass, neutralClass]">
      Từ khóa: "{{ searchQuery }}"
      <button :class="[removeClass, 'hover:text-red-600']" aria-label="Bỏ từ khóa tìm kiếm" @click="emit('clear-search')">✕</button>
    </span>

    <!-- Price Tag -->
    <span v-if="minPrice || maxPrice" :class="[chipClass, neutralClass]">
      Giá: {{ priceRangeText }}
      <button :class="[removeClass, 'hover:text-red-600']" aria-label="Bỏ lọc giá" @click="emit('clear-price')">✕</button>
    </span>

    <!-- Brand Tags -->
    <span v-for="br in brands" :key="br" :class="[chipClass, neutralClass]">
      Thương hiệu: {{ br }}
      <button :class="[removeClass, 'hover:text-red-600']" :aria-label="`Bỏ thương hiệu ${br}`" @click="emit('remove-brand', br)">✕</button>
    </span>

    <!-- Author Tags -->
    <span v-for="au in authors" :key="au" :class="[chipClass, neutralClass]">
      Tác giả: {{ au }}
      <button :class="[removeClass, 'hover:text-red-600']" :aria-label="`Bỏ tác giả ${au}`" @click="emit('remove-author', au)">✕</button>
    </span>

    <!-- Publisher Tags -->
    <span v-for="pub in publishers" :key="pub" :class="[chipClass, neutralClass]">
      NXB: {{ pub }}
      <button :class="[removeClass, 'hover:text-red-600']" :aria-label="`Bỏ nhà xuất bản ${pub}`" @click="emit('remove-publisher', pub)">✕</button>
    </span>

    <!-- Rating Tag -->
    <span v-if="rating" :class="[chipClass, neutralClass]">
      ⭐ ≥ {{ rating }} sao
      <button :class="[removeClass, 'hover:text-red-600']" aria-label="Bỏ lọc đánh giá" @click="emit('clear-rating')">✕</button>
    </span>

    <!-- Stock Tag -->
    <span v-if="onlyInStock" :class="[chipClass, 'bg-emerald-50 text-emerald-700 border-emerald-200']">
      Còn hàng
      <button :class="[removeClass, 'hover:text-emerald-900']" aria-label="Bỏ lọc còn hàng" @click="emit('clear-stock')">✕</button>
    </span>

    <!-- Deals Tag -->
    <span v-if="discounted" :class="[chipClass, 'bg-orange-50 text-orange-700 border-orange-200']">
      Đang giảm giá
      <button :class="[removeClass, 'hover:text-orange-900']" aria-label="Bỏ lọc đang giảm giá" @click="emit('clear-discount')">✕</button>
    </span>

    <!-- Clear All Button -->
    <button
      :class="
        compact
          ? 'flex-shrink-0 min-h-9 px-2 text-xs font-extrabold text-[#dc2626] hover:underline cursor-pointer whitespace-nowrap'
          : 'text-xs font-extrabold text-[#dc2626] hover:underline ml-auto cursor-pointer'
      "
      @click="emit('clear-all')"
    >
      Xóa tất cả bộ lọc
    </button>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'

/**
 * Toolbar of the active product-list filters; each chip asks the page to clear its filter.
 * `compact`: one horizontally scrolling row with larger remove targets (mobile toolbar).
 */
const props = withDefaults(
  defineProps<{
    categoryName: string
    searchQuery: string
    minPrice: number | null
    maxPrice: number | null
    brands: string[]
    authors: string[]
    publishers: string[]
    rating: number | null
    onlyInStock: boolean
    discounted: boolean
    productTypeLabel?: string
    subOption?: string
    compact?: boolean
  }>(),
  { productTypeLabel: '', subOption: '', compact: false },
)

const emit = defineEmits<{
  'clear-category': []
  'clear-product-type': []
  'clear-sub-option': []
  'clear-search': []
  'clear-price': []
  'remove-brand': [brand: string]
  'remove-author': [author: string]
  'remove-publisher': [publisher: string]
  'clear-rating': []
  'clear-stock': []
  'clear-discount': []
  'clear-all': []
}>()

const chipClass = computed(() =>
  props.compact
    ? 'inline-flex flex-shrink-0 items-center gap-0.5 whitespace-nowrap text-xs font-bold pl-3 rounded-full border min-h-9'
    : 'inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-lg border',
)
const neutralClass = 'bg-slate-100 text-slate-800 border-slate-200'
const removeClass = computed(() =>
  props.compact
    ? 'w-9 h-9 -my-px flex items-center justify-center rounded-full cursor-pointer'
    : 'ml-0.5 cursor-pointer',
)

const priceRangeText = computed(() => {
  const { minPrice, maxPrice } = props
  if (minPrice && maxPrice) {
    return `${minPrice.toLocaleString()}đ - ${maxPrice.toLocaleString()}đ`
  }
  if (minPrice) {
    return `Từ ${minPrice.toLocaleString()}đ`
  }
  if (maxPrice) {
    return `Dưới ${maxPrice.toLocaleString()}đ`
  }
  return ''
})
</script>
