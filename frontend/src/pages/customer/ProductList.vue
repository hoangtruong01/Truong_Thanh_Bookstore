<template>
  <div class="max-w-[1500px] mx-auto px-4 sm:px-6 lg:px-8 py-4 lg:py-8 space-y-4 lg:space-y-6">
    <!-- Breadcrumb -->
    <Breadcrumb :items="breadcrumbItems" />

    <div class="flex flex-col lg:flex-row gap-8">
      <!-- Filters Sidebar (desktop; below lg the same filters open in a bottom sheet) -->
      <FilterSidebar
        v-model:min-price="minPrice"
        v-model:max-price="maxPrice"
        v-model:brands="selectedBrands"
        v-model:authors="selectedAuthors"
        v-model:publishers="selectedPublishers"
        v-model:rating="selectedRating"
        v-model:only-in-stock="onlyInStock"
        v-model:discounted="isDiscounted"
        class="hidden lg:block"
        :categories="categories"
        :selected-category="selectedCategory"
        :selected-product-type="selectedProductType"
        :selected-sub-option="selectedSubOption"
        @select-category="selectCategory"
        @select-product-type="selectProductType"
        @toggle-sub-option="toggleSubOption"
        @apply="applyFilters"
      />

      <!-- Products Area -->
      <div class="flex-grow space-y-4 lg:space-y-6">
        <!-- SEO-TASK-008: H1 + mô tả danh mục (dữ liệu thật từ Category.description) -->
        <header class="space-y-1">
          <div class="flex items-baseline justify-between gap-3">
            <h1 class="text-xl md:text-2xl font-black text-slate-900 leading-tight">{{ pageHeading }}</h1>
            <span v-if="!loading" class="lg:hidden flex-shrink-0 text-xs font-bold text-slate-500" data-testid="mobile-product-count">
              {{ totalProducts }} sản phẩm
            </span>
          </div>
          <p v-if="currentCategory?.description" class="text-sm text-slate-600 leading-relaxed max-w-3xl max-lg:line-clamp-2">
            {{ currentCategory.description }}
          </p>
        </header>

        <!-- Mobile/tablet toolbar: filter sheet button + sort, then removable chips -->
        <div class="lg:hidden space-y-2.5" data-testid="mobile-filter-toolbar">
          <div class="flex items-center gap-2">
            <button
              type="button"
              class="h-11 flex-shrink-0 inline-flex items-center gap-2 px-4 rounded-xl border text-sm font-bold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#dc2626]"
              :class="activeFilterCount > 0 ? 'bg-red-50 border-red-200 text-[#dc2626]' : 'bg-white border-slate-200 text-slate-800'"
              aria-haspopup="dialog"
              :aria-expanded="filterSheetOpen"
              data-testid="open-filter-sheet"
              @click="filterSheetOpen = true"
            >
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor" class="w-4 h-4" aria-hidden="true">
                <path stroke-linecap="round" stroke-linejoin="round" d="M10.5 6h9.75M10.5 6a1.5 1.5 0 1 1-3 0m3 0a1.5 1.5 0 1 0-3 0M3.75 6H7.5m3 12h9.75m-9.75 0a1.5 1.5 0 0 1-3 0m3 0a1.5 1.5 0 0 0-3 0m-3.75 0H7.5m9-6h3.75m-3.75 0a1.5 1.5 0 0 1-3 0m3 0a1.5 1.5 0 0 0-3 0m-9.75 0h9.75" />
              </svg>
              <span>Bộ lọc<template v-if="activeFilterCount > 0"> · {{ activeFilterCount }}</template></span>
            </button>
            <select
              v-model="sortBy"
              aria-label="Sắp xếp sản phẩm"
              class="h-11 min-w-0 flex-1 bg-white border border-slate-200 rounded-xl px-3 text-sm font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#dc2626] cursor-pointer"
              @change="applyFilters"
            >
              <option v-for="opt in SORT_OPTIONS" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
            </select>
          </div>
          <ActiveFilterChips
            v-if="hasActiveFilters || !!selectedProductType"
            compact
            :category-name="selectedCategoryName"
            :product-type-label="selectedProductTypeLabel"
            :sub-option="selectedSubOption"
            :search-query="searchQuery"
            :min-price="minPrice"
            :max-price="maxPrice"
            :brands="selectedBrands"
            :authors="selectedAuthors"
            :publishers="selectedPublishers"
            :rating="selectedRating"
            :only-in-stock="onlyInStock"
            :discounted="isDiscounted"
            @clear-category="selectCategory('')"
            @clear-product-type="selectProductType('')"
            @clear-sub-option="toggleSubOption('')"
            @clear-search="clearSearch"
            @clear-price="clearPriceFilter"
            @remove-brand="removeBrand"
            @remove-author="removeAuthor"
            @remove-publisher="removePublisher"
            @clear-rating="clearRatingFilter"
            @clear-stock="clearStockFilter"
            @clear-discount="clearDiscountFilter"
            @clear-all="clearAllFilters"
          />
        </div>

        <!-- Active Filter Tags Toolbar (desktop) -->
        <div v-if="hasActiveFilters" class="hidden lg:block">
          <ActiveFilterChips
            :category-name="selectedCategoryName"
            :search-query="searchQuery"
            :min-price="minPrice"
            :max-price="maxPrice"
            :brands="selectedBrands"
            :authors="selectedAuthors"
            :publishers="selectedPublishers"
            :rating="selectedRating"
            :only-in-stock="onlyInStock"
            :discounted="isDiscounted"
            @clear-category="selectCategory('')"
            @clear-search="clearSearch"
            @clear-price="clearPriceFilter"
            @remove-brand="removeBrand"
            @remove-author="removeAuthor"
            @remove-publisher="removePublisher"
            @clear-rating="clearRatingFilter"
            @clear-stock="clearStockFilter"
            @clear-discount="clearDiscountFilter"
            @clear-all="clearAllFilters"
          />
        </div>

        <!-- Sort and Stats Bar -->
        <div class="bg-white border border-slate-200 rounded-2xl p-4 hidden lg:flex flex-col sm:flex-row justify-between items-center gap-4 shadow-xs">
          <div class="text-xs text-slate-500 font-medium">
            Tìm thấy <span class="text-slate-900 font-extrabold text-sm">{{ totalProducts }}</span> sản phẩm
            <span v-if="searchQuery" class="text-slate-700 font-bold"> cho từ khóa "{{ searchQuery }}"</span>
          </div>

          <div class="flex items-center gap-2">
            <span class="text-xs text-slate-500 font-bold whitespace-nowrap">Sắp xếp theo:</span>
            <select
              v-model="sortBy"
              aria-label="Sắp xếp sản phẩm"
              class="bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#dc2626] cursor-pointer"
              @change="applyFilters"
            >
              <option v-for="opt in SORT_OPTIONS" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
            </select>
          </div>
        </div>

        <!-- Products Grid / Skeleton / Empty State -->
        <SkeletonLoader v-if="loading" type="card" :count="10" />

        <EmptyState
          v-else-if="products.length === 0"
          icon="🔍"
          title="Không tìm thấy sản phẩm nào"
          description="Vui lòng điều chỉnh lại tiêu chí bộ lọc, mức giá hoặc thử tìm kiếm với các từ khóa phổ biến bên dưới."
        >
          <template #action>
            <div class="flex flex-wrap justify-center gap-1.5 pt-2">
              <button
                v-for="kw in ['Bút bi', 'Sách giáo khoa', 'Tập vở', 'Deli', 'Thiên Long']"
                :key="kw"
                type="button"
                class="bg-slate-100 hover:bg-red-50 hover:text-[#dc2626] text-slate-700 text-xs font-bold px-3 py-1.5 rounded-full transition-colors cursor-pointer"
                @click="quickSearch(kw)"
              >
                {{ kw }}
              </button>
            </div>
          </template>
        </EmptyState>

        <div v-else class="space-y-8">
          <div class="responsive-flex-grid-gap-4">
            <ProductCard
              v-for="prod in products"
              :key="prod._id"
              :product="prod"
              @add-to-cart="addToCart"
            />
          </div>

          <!-- Pagination -->
          <!-- SEO-TASK-009b: phân trang bằng link ?page= (crawl được), trang 1 không có ?page -->
          <nav v-if="totalPages > 1" aria-label="Phân trang" class="flex justify-center items-center gap-2 pt-4" data-testid="pagination">
            <router-link
              v-if="currentPage > 1"
              :to="pageLink(currentPage - 1)"
              rel="prev"
              aria-label="Trang trước"
              class="w-9 h-9 border border-slate-200 rounded-xl flex items-center justify-center hover:bg-slate-50 transition-colors"
            >
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2.5" stroke="currentColor" class="w-4 h-4" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" /></svg>
            </router-link>
            <span v-else aria-hidden="true" class="w-9 h-9 border border-slate-200 rounded-xl flex items-center justify-center opacity-40">
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2.5" stroke="currentColor" class="w-4 h-4"><path stroke-linecap="round" stroke-linejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" /></svg>
            </span>

            <div class="flex items-center gap-1">
              <router-link
                v-for="p in visiblePages"
                :key="p"
                :to="pageLink(p)"
                :aria-label="`Trang ${p}`"
                :aria-current="p === currentPage ? 'page' : undefined"
                class="w-9 h-9 text-xs font-bold rounded-xl transition-all flex items-center justify-center"
                :class="[p === currentPage ? 'bg-[#dc2626] text-white shadow-xs' : 'hover:bg-slate-100 text-slate-700 border border-slate-200']"
              >
                {{ p }}
              </router-link>
            </div>

            <router-link
              v-if="currentPage < totalPages"
              :to="pageLink(currentPage + 1)"
              rel="next"
              aria-label="Trang sau"
              class="w-9 h-9 border border-slate-200 rounded-xl flex items-center justify-center hover:bg-slate-50 transition-colors"
            >
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2.5" stroke="currentColor" class="w-4 h-4" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" /></svg>
            </router-link>
            <span v-else aria-hidden="true" class="w-9 h-9 border border-slate-200 rounded-xl flex items-center justify-center opacity-40">
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2.5" stroke="currentColor" class="w-4 h-4"><path stroke-linecap="round" stroke-linejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" /></svg>
            </span>
          </nav>
        </div>
      </div>
    </div>

    <!-- Mobile/tablet filter sheet: same FilterSidebar, same state and URL behaviour -->
    <BottomSheet :open="filterSheetOpen" title="Bộ lọc" @close="filterSheetOpen = false">
      <template #header-actions>
        <button
          v-if="activeFilterCount > 0 || !!searchQuery"
          type="button"
          class="min-h-11 px-2 text-sm font-bold text-[#dc2626] hover:underline cursor-pointer"
          @click="clearAllFilters"
        >
          Xóa tất cả
        </button>
      </template>
      <FilterSidebar
        v-model:min-price="minPrice"
        v-model:max-price="maxPrice"
        v-model:brands="selectedBrands"
        v-model:authors="selectedAuthors"
        v-model:publishers="selectedPublishers"
        v-model:rating="selectedRating"
        v-model:only-in-stock="onlyInStock"
        v-model:discounted="isDiscounted"
        :categories="categories"
        :selected-category="selectedCategory"
        :selected-product-type="selectedProductType"
        :selected-sub-option="selectedSubOption"
        variant="sheet"
        @select-category="selectCategory"
        @select-product-type="selectProductType"
        @toggle-sub-option="toggleSubOption"
        @apply="applyFilters"
      />
      <template #footer>
        <button
          type="button"
          class="w-full min-h-12 bg-[#dc2626] hover:bg-[#b91c1c] text-white font-extrabold text-sm rounded-xl transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#dc2626]"
          data-testid="filter-sheet-submit"
          @click="showFilteredResults"
        >
          {{ loading ? 'Đang cập nhật…' : `Xem ${totalProducts} sản phẩm` }}
        </button>
      </template>
    </BottomSheet>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, watch, computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useToast } from 'vue-toastification'
import { useCartStore } from '@/stores/cart'
import { productService } from '@/services/product.service'
import { categoryService } from '@/services/category.service'
import ProductCard from '@/components/ProductCard.vue'
import SkeletonLoader from '@/components/SkeletonLoader.vue'
import EmptyState from '@/components/EmptyState.vue'
import FilterSidebar from '@/components/customer/catalog/FilterSidebar.vue'
import ActiveFilterChips from '@/components/customer/catalog/ActiveFilterChips.vue'
import BottomSheet from '@/components/customer/common/BottomSheet.vue'
import { countActiveFilters } from '@/components/customer/catalog/activeFilterCount'
import type { Product, Category } from '@/types'
import { useSeoMeta, INDEX_ROBOTS, NOINDEX_ROBOTS } from '@/composables/useSeoMeta'
import { toMetaDescription } from '@/utils/seo'
import { categoryPathToBreadcrumbs, findCategoryById, getCategoryPath } from '@/utils/category'
import Breadcrumb from '@/components/Breadcrumb.vue'

const route = useRoute()
const router = useRouter()
const cartStore = useCartStore()
const toast = useToast()

const categories = ref<Category[]>([])
const selectedCategory = ref((route.query.category as string) || '')
const selectedProductType = ref((route.query.productType as string) || '')

const breadcrumbItems = computed(() => [
  { label: 'Trang chủ', to: '/' },
  { label: 'Sản phẩm', to: '/products' },
  ...categoryPathToBreadcrumbs(getCategoryPath(categories.value, selectedCategory.value)),
])

// SEO-TASK-008: metadata riêng theo danh mục; tìm kiếm / lọc khuyến mãi => noindex, follow
const currentCategory = computed(() => {
  const key = String(route.query.category || '')
  if (!key) return null
  return categories.value.find((c) => String(c._id) === key || c.slug === key) || null
})

const SORT_OPTIONS = [
  { value: 'newest', label: '✨ Mới nhất' },
  { value: 'price_asc', label: '💵 Giá: Thấp đến Cao' },
  { value: 'price_desc', label: '💎 Giá: Cao đến Thấp' },
  { value: 'best_selling', label: '🔥 Bán chạy nhất' },
  { value: 'rating', label: '⭐ Đánh giá cao nhất' },
  { value: 'name_asc', label: '🔤 Tên: A đến Z' },
  { value: 'name_desc', label: '🔡 Tên: Z đến A' },
  { value: 'discount_desc', label: '🏷️ Giảm giá nhiều nhất' },
] as const

const PRODUCT_TYPE_LABELS: Record<string, string> = {
  BOOK: 'Sách',
  STATIONERY: 'Văn phòng phẩm',
  OTHER: 'Sản phẩm khác',
}

const pageHeading = computed(() => {
  const q = String(route.query.q || '').trim()
  if (q) return `Kết quả tìm kiếm "${q}"`
  if (currentCategory.value) return currentCategory.value.name
  if (route.query.discounted === 'true') return 'Sản phẩm đang khuyến mãi'
  const typeLabel = PRODUCT_TYPE_LABELS[String(route.query.productType || '')]
  return typeLabel || 'Tất cả sản phẩm'
})

useSeoMeta(() => {
  const query = route.query
  const cat = currentCategory.value
  const isSearch = !!String(query.q || '').trim()
  const indexable = !isSearch && query.discounted !== 'true'
  const description = cat
    ? toMetaDescription(cat.description) ||
      `Mua ${cat.name} chính hãng tại Trường Thành Stationery. Giá rõ ràng, giao hàng toàn quốc, đổi trả linh hoạt.`
    : 'Sách, văn phòng phẩm và dụng cụ học tập chính hãng tại Trường Thành Stationery. Giá rõ ràng, giao hàng toàn quốc.'
  return {
    title: pageHeading.value,
    description,
    canonicalQuery: ['category', 'productType', 'page'],
    robots: indexable ? INDEX_ROBOTS : NOINDEX_ROBOTS,
  }
})

const selectedCategoryName = computed(() => findCategoryById(categories.value, selectedCategory.value)?.name ?? '')

const products = ref<Product[]>([])
const loading = ref(true)

const totalProducts = ref(0)
const totalPages = ref(1)
/** Đọc ?page= hợp lệ (số nguyên ≥ 1), sai định dạng => trang 1. */
function parsePage(raw: unknown): number {
  const n = Number(Array.isArray(raw) ? raw[0] : raw)
  return Number.isInteger(n) && n >= 1 ? n : 1
}

const currentPage = ref(parsePage(route.query.page))
const limit = 16

/** Link tới trang `page`, giữ các query khác; trang 1 bỏ ?page để trùng URL gốc. */
function pageLink(page: number) {
  return { path: '/products', query: { ...route.query, page: page > 1 ? String(page) : undefined } }
}

/** Về trang 1 khi đổi bộ lọc cục bộ: nếu URL đang có ?page thì xóa (watcher sẽ tải lại). */
function resetPageAndFetch() {
  currentPage.value = 1
  if (route.query.page) {
    router.replace({ query: { ...route.query, page: undefined } })
  } else {
    fetchProducts()
  }
}

// Filter values
const searchQuery = ref((route.query.q as string) || '')
const selectedSubOption = ref('')
const minPrice = ref<number | null>(null)
const maxPrice = ref<number | null>(null)
const sortBy = ref('newest')
const isDiscounted = ref(route.query.discounted === 'true')
const selectedBrands = ref<string[]>([])
const selectedAuthors = ref<string[]>([])
const selectedPublishers = ref<string[]>([])
const selectedRating = ref<number | null>(null)
const onlyInStock = ref(false)

const hasActiveFilters = computed(() => {
  return (
    !!selectedCategory.value ||
    !!searchQuery.value ||
    minPrice.value !== null ||
    maxPrice.value !== null ||
    selectedBrands.value.length > 0 ||
    selectedAuthors.value.length > 0 ||
    selectedPublishers.value.length > 0 ||
    selectedRating.value !== null ||
    onlyInStock.value ||
    isDiscounted.value ||
    !!selectedSubOption.value
  )
})

const selectedProductTypeLabel = computed(() => PRODUCT_TYPE_LABELS[selectedProductType.value] ?? selectedProductType.value)

/** Number on the mobile "Bộ lọc · n" button (search keyword excluded, it has its own chip). */
const activeFilterCount = computed(() =>
  countActiveFilters({
    category: selectedCategory.value,
    productType: selectedProductType.value,
    subOption: selectedSubOption.value,
    minPrice: minPrice.value,
    maxPrice: maxPrice.value,
    brands: selectedBrands.value,
    authors: selectedAuthors.value,
    publishers: selectedPublishers.value,
    rating: selectedRating.value,
    onlyInStock: onlyInStock.value,
    discounted: isDiscounted.value,
  }),
)

const filterSheetOpen = ref(false)
/** Price range used by the last request: the sheet's "Xem N sản phẩm" applies a typed but unapplied range. */
let fetchedPrice: { min: number | null; max: number | null } = { min: null, max: null }

function showFilteredResults() {
  if (minPrice.value !== fetchedPrice.min || maxPrice.value !== fetchedPrice.max) applyFilters()
  filterSheetOpen.value = false
}

const visiblePages = computed(() => {
  const pages: number[] = []
  const max = totalPages.value
  const current = currentPage.value
  let start = Math.max(1, current - 2)
  let end = Math.min(max, current + 2)

  if (end - start < 4) {
    if (start === 1) end = Math.min(max, start + 4)
    else if (end === max) start = Math.max(1, end - 4)
  }

  for (let i = start; i <= end; i++) {
    pages.push(i)
  }
  return pages
})

watch(
  [selectedBrands, selectedAuthors, selectedPublishers],
  () => {
    resetPageAndFetch()
  },
  { deep: true },
)

onMounted(() => {
  categoryService
    .getAll()
    .then((catRes) => {
      const raw = catRes.data?.data || catRes.data || []
      categories.value = Array.isArray(raw) ? raw : []
    })
    .catch((err) => {
      console.error('Error fetching categories', err)
    })
  fetchProducts()
})

watch(
  () => route.query,
  (newQuery, oldQuery) => {
    currentPage.value = parsePage(newQuery.page)
    const { page: _newPage, ...newRest } = newQuery
    const { page: _oldPage, ...oldRest } = oldQuery || {}
    if (JSON.stringify(newRest) === JSON.stringify(oldRest)) {
      // Chỉ đổi trang: giữ nguyên bộ lọc cục bộ, tải trang mới và cuộn lên đầu.
      fetchProducts()
      window.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }
    selectedCategory.value = (newQuery.category as string) || ''
    selectedProductType.value = (newQuery.productType as string) || ''
    searchQuery.value = (newQuery.q as string) || ''
    isDiscounted.value = newQuery.discounted === 'true'
    selectedSubOption.value = ''
    fetchProducts()
  },
)

async function fetchProducts() {
  loading.value = true
  fetchedPrice = { min: minPrice.value, max: maxPrice.value }
  try {
    const combinedQ = [searchQuery.value, selectedSubOption.value].filter(Boolean).join(' ')

    const params: any = {
      page: currentPage.value,
      limit,
      category: selectedCategory.value || undefined,
      productType: selectedProductType.value || undefined,
      q: combinedQ || undefined,
      minPrice: minPrice.value || undefined,
      maxPrice: maxPrice.value || undefined,
      sort: sortBy.value,
      discounted: isDiscounted.value ? true : undefined,
      brand: selectedBrands.value.length > 0 ? selectedBrands.value.join(',') : undefined,
      author: selectedAuthors.value.length > 0 ? selectedAuthors.value.join(',') : undefined,
      publisher: selectedPublishers.value.length > 0 ? selectedPublishers.value.join(',') : undefined,
      minRating: selectedRating.value || undefined,
      inStock: onlyInStock.value ? true : undefined,
      status: 'ACTIVE',
    }
    const res: any = await productService.getAll(params)
    const items = Array.isArray(res.data) ? res.data : res.data?.data || []
    products.value = items
    totalProducts.value = res.meta?.total || res.data?.total || items.length
    totalPages.value = res.meta?.totalPages || res.data?.totalPages || 1
  } catch {
    toast.error('Lỗi khi tải danh sách sản phẩm')
  } finally {
    loading.value = false
  }
}

function selectCategory(catId: string) {
  selectedCategory.value = catId
  selectedSubOption.value = ''
  currentPage.value = 1
  router.push({
    path: '/products',
    query: {
      ...route.query,
      page: undefined,
      category: catId || undefined,
    },
  })
}

function selectProductType(type: string) {
  selectedProductType.value = type
  currentPage.value = 1
  router.push({
    path: '/products',
    query: {
      ...route.query,
      page: undefined,
      productType: type || undefined,
    },
  })
}

function quickSearch(kw: string) {
  searchQuery.value = kw
  currentPage.value = 1
  router.push({
    path: '/products',
    query: {
      ...route.query,
      page: undefined,
      q: kw,
    },
  })
}

function clearSearch() {
  searchQuery.value = ''
  currentPage.value = 1
  router.push({
    path: '/products',
    query: {
      ...route.query,
      page: undefined,
      q: undefined,
    },
  })
}

function clearPriceFilter() {
  minPrice.value = null
  maxPrice.value = null
  applyFilters()
}

function clearRatingFilter() {
  selectedRating.value = null
  applyFilters()
}

function clearStockFilter() {
  onlyInStock.value = false
  applyFilters()
}

function clearDiscountFilter() {
  isDiscounted.value = false
  applyFilters()
}

function removeBrand(br: string) {
  selectedBrands.value = selectedBrands.value.filter((b) => b !== br)
}

function removeAuthor(au: string) {
  selectedAuthors.value = selectedAuthors.value.filter((a) => a !== au)
}

function removePublisher(pub: string) {
  selectedPublishers.value = selectedPublishers.value.filter((p) => p !== pub)
}

function clearAllFilters() {
  selectedCategory.value = ''
  searchQuery.value = ''
  selectedSubOption.value = ''
  minPrice.value = null
  maxPrice.value = null
  selectedBrands.value = []
  selectedAuthors.value = []
  selectedPublishers.value = []
  selectedRating.value = null
  onlyInStock.value = false
  isDiscounted.value = false
  currentPage.value = 1
  router.push({ path: '/products' })
}

function toggleSubOption(opt: string) {
  selectedSubOption.value = selectedSubOption.value === opt ? '' : opt
  resetPageAndFetch()
}

function applyFilters() {
  resetPageAndFetch()
}

function addToCart(product: Product) {
  cartStore.addToCart(product)
  toast.success(`Đã thêm "${product.name}" vào giỏ hàng`)
}
</script>
