<template>
  <div class="space-y-6">
    <!-- Header -->
    <div class="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs">
      <h2 class="text-sm font-bold text-slate-800 uppercase tracking-wider">Nhật ký thao tác</h2>
      <p class="text-[11px] text-slate-400 font-semibold mt-0.5">
        Ai đã thay đổi gì và khi nào. Nhật ký chỉ để xem, không ai sửa hay xóa được.
      </p>
    </div>

    <div
      v-if="viewable.length === 0"
      class="bg-white border border-slate-200 rounded-3xl p-10 text-center text-sm font-semibold text-slate-500"
      data-test="audit-no-access"
    >
      Bạn chưa có quyền xem nhật ký thao tác.
    </div>

    <div v-else class="bg-white border border-slate-200 rounded-3xl overflow-hidden shadow-xs">
      <!-- Bộ lọc -->
      <form
        class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-[1.3fr_1fr_1fr_1.4fr_auto] gap-2.5 p-4 border-b border-slate-200"
        data-test="audit-filters"
        @submit.prevent="applyFilters"
      >
        <div>
          <label for="al-actor" class="lbl">Người thao tác</label>
          <select id="al-actor" v-model="draft.actorId" class="in">
            <option value="">Tất cả mọi người</option>
            <option v-for="a in actors" :key="a.id" :value="a.id">{{ a.name }}</option>
          </select>
        </div>
        <div>
          <label for="al-type" class="lbl">Đối tượng</label>
          <select id="al-type" v-model="draft.entityType" class="in" @change="onDraftTypeChange">
            <option value="">Tất cả</option>
            <option v-for="t in viewable" :key="t" :value="t">{{ ENTITY_TYPE_LABELS[t] }}</option>
          </select>
        </div>
        <div>
          <label for="al-action" class="lbl">Hành động</label>
          <select id="al-action" v-model="draft.action" class="in">
            <option value="">Tất cả</option>
            <option v-for="a in actionOptions" :key="a" :value="a">{{ actionLabel(a) }}</option>
          </select>
        </div>
        <fieldset class="min-w-0">
          <legend class="lbl">Khoảng ngày</legend>
          <div class="flex gap-1.5">
            <input v-model="draft.from" type="date" class="in min-w-0" aria-label="Từ ngày" :max="draft.to || undefined" />
            <input v-model="draft.to" type="date" class="in min-w-0" aria-label="Đến ngày" :min="draft.from || undefined" />
          </div>
        </fieldset>
        <div class="self-end">
          <button
            type="submit"
            class="w-full sm:w-auto inline-flex justify-center items-center bg-[#dc2626] hover:bg-red-700 text-white font-extrabold px-5 py-2.5 rounded-xl text-xs transition-colors cursor-pointer shadow-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-red-500"
          >
            Lọc
          </button>
        </div>
        <p v-if="draftError" class="sm:col-span-2 xl:col-span-5 text-xs font-semibold text-rose-600" role="alert">{{ draftError }}</p>
      </form>

      <!-- Phạm vi đang xem -->
      <div class="flex flex-wrap items-center gap-2 px-4 py-2.5 border-b border-slate-100 text-[11.5px] font-semibold text-slate-500" data-test="audit-scope">
        <span>Đang xem:</span>
        <span v-for="c in scopeChips" :key="c.key" class="inline-flex items-center gap-1 rounded-full bg-slate-100 text-slate-700 px-2.5 py-0.5 font-bold">
          {{ c.text }}
          <button
            v-if="c.clear"
            type="button"
            class="ml-0.5 text-slate-400 hover:text-slate-800 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded"
            :aria-label="`Bỏ lọc ${c.text}`"
            @click="c.clear"
          >
            ×
          </button>
        </span>
        <span v-if="!loading && !error">· {{ formatNumber(total) }} thao tác</span>
        <button
          v-if="hasActiveFilters"
          type="button"
          class="ml-auto text-blue-600 font-bold hover:underline cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded"
          @click="clearFilters"
        >
          Xóa bộ lọc
        </button>
      </div>

      <!-- Đang tải -->
      <div v-if="loading" class="p-6 space-y-3 animate-pulse motion-reduce:animate-none" aria-label="Đang tải nhật ký" data-test="audit-loading">
        <div v-for="n in 6" :key="n" class="h-12 bg-slate-100 rounded-2xl w-full"></div>
      </div>

      <!-- Lỗi -->
      <div v-else-if="error" class="p-12 text-center space-y-3" role="alert" data-test="audit-error">
        <p class="text-sm font-bold text-slate-800">Không tải được nhật ký thao tác</p>
        <p class="text-xs text-slate-500">{{ error }}</p>
        <button type="button" class="btn-s" @click="load">Thử lại</button>
      </div>

      <!-- Trống -->
      <div v-else-if="items.length === 0" class="py-14 px-5 text-center text-slate-500" data-test="audit-empty">
        <div class="w-12 h-12 mx-auto mb-3 rounded-2xl bg-slate-100 grid place-items-center text-slate-400">
          <svg class="w-[22px] h-[22px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M8 6h12M8 12h12M8 18h12" /><circle cx="4" cy="6" r="1" /><circle cx="4" cy="12" r="1" /><circle cx="4" cy="18" r="1" /></svg>
        </div>
        <template v-if="hasActiveFilters">
          <p class="text-sm font-bold text-slate-900">Không có thao tác phù hợp bộ lọc</p>
          <p class="mt-1 mb-3 text-xs">Thử mở rộng khoảng ngày hoặc chọn “Tất cả” ở mục Đối tượng.</p>
          <button type="button" class="btn-s" @click="clearFilters">Xóa bộ lọc</button>
        </template>
        <template v-else>
          <p class="text-sm font-bold text-slate-900">Chưa có thao tác nào được ghi lại</p>
          <p class="mt-1 text-xs">Thay đổi về tài khoản, khách hàng và kho từ khi bật tính năng sẽ hiện ở đây.</p>
        </template>
      </div>

      <template v-else>
        <!-- Bảng (màn rộng) -->
        <div class="hidden md:block overflow-x-auto">
          <table class="w-full text-left border-collapse text-xs" data-test="audit-table">
            <thead>
              <tr class="bg-slate-50 border-b border-slate-200 text-slate-400 font-bold uppercase tracking-wider">
                <th scope="col" class="py-3.5 px-5 w-[110px]">Thời gian</th>
                <th scope="col" class="py-3.5 px-5">Người thao tác</th>
                <th scope="col" class="py-3.5 px-5">Hành động</th>
                <th scope="col" class="py-3.5 px-5">Đối tượng</th>
                <th scope="col" class="py-3.5 px-5">Thay đổi</th>
                <th scope="col" class="py-3.5 px-3 w-12"><span class="sr-only">Chi tiết</span></th>
              </tr>
            </thead>
            <tbody class="font-medium text-slate-800">
              <template v-for="item in items" :key="item.id">
                <tr class="border-b border-slate-100 hover:bg-slate-50/60 transition-colors" data-test="audit-row">
                  <td class="py-3 px-5 align-middle whitespace-nowrap">
                    <time :datetime="item.at">
                      <span class="block font-bold text-slate-900 tabular-nums">{{ formatVnTime(item.at) }}</span>
                      <span class="block text-[11px] font-semibold text-slate-400 tabular-nums">{{ formatVnDate(item.at) }}</span>
                    </time>
                  </td>
                  <td class="py-3 px-5 align-middle">
                    <div class="flex items-center gap-2.5 min-w-0">
                      <span class="w-[26px] h-[26px] rounded-full grid place-items-center text-[10.5px] font-extrabold text-white flex-none" :class="avatarTone(item.actorId)" aria-hidden="true">
                        {{ item.actorId ? initials(item.actorName) : 'HT' }}
                      </span>
                      <div class="min-w-0">
                        <p class="font-bold text-slate-900 truncate">{{ item.actorName }}</p>
                        <p v-if="item.actorRole" class="text-[11px] font-semibold text-slate-400">{{ roleLabel(item.actorRole) }}</p>
                      </div>
                    </div>
                  </td>
                  <td class="py-3 px-5 align-middle">
                    <span class="inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold whitespace-nowrap" :class="TONE_CLASS[item.tone]">{{ item.label }}</span>
                  </td>
                  <td class="py-3 px-5 align-middle">
                    <span class="block text-[11px] font-bold text-slate-400">{{ ENTITY_TYPE_LABELS[item.entityType] }}</span>
                    <span class="block font-bold text-slate-900 max-w-[240px] truncate" :title="item.entityLabel">{{ item.entityLabel || '—' }}</span>
                  </td>
                  <td class="py-3 px-5 align-middle">
                    <AuditSummary :item="item" />
                  </td>
                  <td class="py-3 px-3 align-middle text-right">
                    <button
                      type="button"
                      class="w-8 h-8 inline-grid place-items-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                      :aria-expanded="expanded.has(item.id)"
                      :aria-controls="`al-exp-${item.id}`"
                      :aria-label="`Xem chi tiết: ${item.label}`"
                      data-test="audit-expand"
                      @click="toggle(item.id)"
                    >
                      <svg class="w-4 h-4 transition-transform motion-reduce:transition-none" :class="expanded.has(item.id) ? 'rotate-180' : ''" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
                    </button>
                  </td>
                </tr>
                <tr v-if="expanded.has(item.id)" :id="`al-exp-${item.id}`" class="border-b border-slate-100 bg-slate-50/70">
                  <td colspan="6" class="px-5 pb-3.5 pt-1">
                    <AuditChangeBox :item="item" show-meta />
                  </td>
                </tr>
              </template>
            </tbody>
          </table>
        </div>

        <!-- Danh sách thẻ (màn hẹp) -->
        <ul class="md:hidden divide-y divide-slate-100" data-test="audit-cards">
          <li v-for="item in items" :key="item.id" class="px-4 py-3 space-y-2 text-xs">
            <div class="flex items-start justify-between gap-3">
              <div class="flex items-center gap-2.5 min-w-0">
                <span class="w-[26px] h-[26px] rounded-full grid place-items-center text-[10.5px] font-extrabold text-white flex-none" :class="avatarTone(item.actorId)" aria-hidden="true">
                  {{ item.actorId ? initials(item.actorName) : 'HT' }}
                </span>
                <div class="min-w-0">
                  <p class="font-bold text-slate-900 truncate">{{ item.actorName }}</p>
                  <p v-if="item.actorRole" class="text-[11px] font-semibold text-slate-400">{{ roleLabel(item.actorRole) }}</p>
                </div>
              </div>
              <time :datetime="item.at" class="text-right flex-none">
                <span class="block font-bold text-slate-900 tabular-nums">{{ formatVnTime(item.at) }}</span>
                <span class="block text-[11px] font-semibold text-slate-400 tabular-nums">{{ formatVnDate(item.at) }}</span>
              </time>
            </div>
            <div class="flex items-center justify-between gap-3">
              <span class="inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold" :class="TONE_CLASS[item.tone]">{{ item.label }}</span>
              <button
                type="button"
                class="w-8 h-8 inline-grid place-items-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                :aria-expanded="expanded.has(item.id)"
                :aria-controls="`al-card-exp-${item.id}`"
                :aria-label="`Xem chi tiết: ${item.label}`"
                @click="toggle(item.id)"
              >
                <svg class="w-4 h-4 transition-transform motion-reduce:transition-none" :class="expanded.has(item.id) ? 'rotate-180' : ''" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
              </button>
            </div>
            <p>
              <span class="text-[11px] font-bold text-slate-400">{{ ENTITY_TYPE_LABELS[item.entityType] }}</span>
              <span v-if="item.entityLabel" class="font-bold text-slate-900"> · {{ item.entityLabel }}</span>
            </p>
            <AuditSummary :item="item" />
            <AuditChangeBox v-if="expanded.has(item.id)" :id="`al-card-exp-${item.id}`" :item="item" show-meta />
          </li>
        </ul>

        <!-- Phân trang -->
        <div class="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-slate-200 text-xs font-semibold text-slate-500" data-test="audit-pagination">
          <span>Hiển thị {{ formatNumber(rangeStart) }}–{{ formatNumber(rangeEnd) }} / {{ formatNumber(total) }}</span>
          <span class="flex gap-1.5">
            <button type="button" class="btn-s" :disabled="page <= 1" data-test="audit-prev" @click="goToPage(page - 1)">Trang trước</button>
            <button type="button" class="btn-s" :disabled="page >= totalPages" data-test="audit-next" @click="goToPage(page + 1)">Trang sau</button>
          </span>
        </div>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useRoute, useRouter, type LocationQuery } from 'vue-router'
import AuditChangeBox from '@/components/admin/audit/AuditChangeBox.vue'
import AuditSummary from '@/components/admin/audit/AuditSummary.vue'
import {
  ACTION_META,
  ENTITY_TYPE_LABELS,
  ROLE_LABELS,
  TONE_CLASS,
  actionLabel,
  actionsFor,
  avatarTone,
  formatNumber,
  formatVnDate,
  formatVnTime,
  initials,
  toTimelineItem,
  viewableEntityTypes,
  type TimelineItem,
} from '@/components/admin/audit/auditLogUi'
import { auditErrorMessage, auditLogService } from '@/services/audit-log.service'
import { useAuthStore } from '@/stores/auth'
import type { AuditAction, AuditActorOption, AuditEntityType } from '@/types/audit-log'

const PAGE_SIZE = 20
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()

const viewable = computed(() => viewableEntityTypes(authStore.user))

interface Filters {
  actorId: string
  entityType: '' | AuditEntityType
  action: '' | AuditAction
  from: string
  to: string
  /** Lọc một đối tượng (mở từ ngăn Lịch sử cập nhật). */
  entityId: string
  entityLabel: string
  includeRelated: boolean
}

function emptyFilters(): Filters {
  return { actorId: '', entityType: '', action: '', from: '', to: '', entityId: '', entityLabel: '', includeRelated: false }
}

function str(v: LocationQuery[string]): string {
  return typeof v === 'string' ? v : ''
}

/** Đọc bộ lọc từ URL, bỏ giá trị không hợp lệ hoặc ngoài quyền xem. */
function parseQuery(q: LocationQuery): { filters: Filters; page: number } {
  const f = emptyFilters()
  const type = str(q.entityType) as AuditEntityType
  if (viewable.value.includes(type)) f.entityType = type
  const action = str(q.action) as AuditAction
  const actionType = ACTION_META[action]?.entityType
  if (actionType && viewable.value.includes(actionType) && (!f.entityType || actionType === f.entityType)) f.action = action
  f.actorId = /^[a-f0-9]{24}$/i.test(str(q.actorId)) ? str(q.actorId) : ''
  f.from = DATE_RE.test(str(q.from)) ? str(q.from) : ''
  f.to = DATE_RE.test(str(q.to)) ? str(q.to) : ''
  if (f.entityType && str(q.entityId)) {
    f.entityId = str(q.entityId).slice(0, 64)
    f.entityLabel = str(q.label).slice(0, 120)
    f.includeRelated = str(q.includeRelated) === '1'
  }
  const page = Math.max(1, Number.parseInt(str(q.page), 10) || 1)
  return { filters: f, page }
}

function buildQuery(f: Filters, page: number): Record<string, string> {
  const q: Record<string, string> = {}
  if (f.actorId) q.actorId = f.actorId
  if (f.entityType) q.entityType = f.entityType
  if (f.action) q.action = f.action
  if (f.from) q.from = f.from
  if (f.to) q.to = f.to
  if (f.entityType && f.entityId) {
    q.entityId = f.entityId
    if (f.entityLabel) q.label = f.entityLabel
    if (f.includeRelated) q.includeRelated = '1'
  }
  if (page > 1) q.page = String(page)
  return q
}

const applied = ref<Filters>(emptyFilters())
const page = ref(1)
const draft = reactive<Filters>(emptyFilters())
const draftError = ref('')

const actionOptions = computed(() => actionsFor(draft.entityType ? [draft.entityType] : viewable.value))

function onDraftTypeChange() {
  if (draft.action && !actionOptions.value.includes(draft.action)) draft.action = ''
  // Đổi loại đối tượng thì bỏ lọc theo một đối tượng cụ thể.
  draft.entityId = ''
  draft.entityLabel = ''
  draft.includeRelated = false
}

function applyFilters() {
  draftError.value = ''
  if (draft.from && draft.to && draft.from > draft.to) {
    draftError.value = 'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.'
    return
  }
  router.replace({ query: buildQuery({ ...draft }, 1) })
}

function clearFilters() {
  Object.assign(draft, emptyFilters())
  draftError.value = ''
  router.replace({ query: {} })
}

function goToPage(p: number) {
  if (p < 1 || p > totalPages.value) return
  router.replace({ query: buildQuery(applied.value, p) })
}

const hasActiveFilters = computed(() => {
  const f = applied.value
  return !!(f.actorId || f.entityType || f.action || f.from || f.to || f.entityId)
})

// ─── Dữ liệu ───
const items = ref<TimelineItem[]>([])
const total = ref(0)
const totalPages = ref(0)
const loading = ref(true)
const error = ref('')
const expanded = ref(new Set<string>())
const actors = ref<AuditActorOption[]>([])
let requestToken = 0

async function load() {
  if (viewable.value.length === 0) {
    loading.value = false
    return
  }
  const token = ++requestToken
  const f = applied.value
  loading.value = true
  error.value = ''
  try {
    const res = await auditLogService.list({
      entityType: f.entityType || undefined,
      entityId: f.entityType && f.entityId ? f.entityId : undefined,
      includeRelated: f.includeRelated || undefined,
      actorId: f.actorId || undefined,
      action: f.action || undefined,
      from: f.from || undefined,
      to: f.to || undefined,
      page: page.value,
      limit: PAGE_SIZE,
    })
    if (token !== requestToken) return
    if (res.data.length === 0 && page.value > 1 && res.totalPages >= 1) {
      // Số trang vượt quá (vd. sửa tay trên URL): về trang cuối có dữ liệu, giữ trạng thái đang tải.
      requestToken++
      router.replace({ query: buildQuery(f, Math.min(page.value - 1, res.totalPages)) })
      return
    }
    items.value = res.data.map(toTimelineItem)
    total.value = res.total
    totalPages.value = res.totalPages
    expanded.value = new Set()
  } catch (err) {
    if (token !== requestToken) return
    items.value = []
    error.value = auditErrorMessage(err, 'Vui lòng thử lại.')
  } finally {
    if (token === requestToken) loading.value = false
  }
}

// Đường dẫn của trang: khi rời trang, route.query đổi trước lúc gỡ component — bỏ qua để không gọi API thừa.
const ownPath = route.path
let actorsRequested = false

async function loadActors() {
  if (actorsRequested || viewable.value.length === 0) return
  actorsRequested = true
  try {
    actors.value = await auditLogService.actors()
  } catch {
    actors.value = [] // Bộ lọc người thao tác vẫn dùng được với "Tất cả mọi người".
  }
}

// Theo dõi cả quyền xem: thông tin tài khoản có thể được làm mới sau khi trang đã mở.
watch(
  [() => route.query, () => viewable.value.join(',')],
  ([q]) => {
    if (route.path !== ownPath) return
    const parsed = parseQuery(q)
    applied.value = parsed.filters
    page.value = parsed.page
    Object.assign(draft, parsed.filters)
    load()
    loadActors()
  },
  { immediate: true },
)

function toggle(id: string) {
  const next = new Set(expanded.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  expanded.value = next
}

const rangeStart = computed(() => (total.value === 0 ? 0 : (page.value - 1) * PAGE_SIZE + 1))
const rangeEnd = computed(() => Math.min(total.value, (page.value - 1) * PAGE_SIZE + items.value.length))

function roleLabel(role: string): string {
  return ROLE_LABELS[role] ?? role
}

function shortDate(key: string): string {
  const [y, m, d] = key.split('-')
  return `${d}/${m}/${y}`
}

const scopeChips = computed(() => {
  const f = applied.value
  const chips: Array<{ key: string; text: string; clear?: () => void }> = []
  const without = (patch: Partial<Filters>) => () => router.replace({ query: buildQuery({ ...f, ...patch }, 1) })
  if (f.from || f.to) {
    const text = f.from && f.to ? `${shortDate(f.from)} – ${shortDate(f.to)}` : f.from ? `Từ ${shortDate(f.from)}` : `Đến ${shortDate(f.to)}`
    chips.push({ key: 'range', text, clear: without({ from: '', to: '' }) })
  } else {
    chips.push({ key: 'range', text: 'Mọi thời gian' })
  }
  chips.push(
    f.entityType
      ? { key: 'type', text: ENTITY_TYPE_LABELS[f.entityType], clear: without({ entityType: '', action: '', entityId: '', entityLabel: '', includeRelated: false }) }
      : { key: 'type', text: 'Tất cả đối tượng' },
  )
  if (f.entityId) {
    chips.push({ key: 'entity', text: f.entityLabel || `Mã …${f.entityId.slice(-6)}`, clear: without({ entityId: '', entityLabel: '', includeRelated: false }) })
  }
  if (f.actorId) {
    const name = actors.value.find((a) => a.id === f.actorId)?.name || 'Một người thao tác'
    chips.push({ key: 'actor', text: name, clear: without({ actorId: '' }) })
  }
  if (f.action) chips.push({ key: 'action', text: actionLabel(f.action), clear: without({ action: '' }) })
  return chips
})
</script>

<style scoped>
.lbl {
  display: block;
  font-size: 11px;
  font-weight: 700;
  color: #334155;
  margin-bottom: 5px;
}
.in {
  width: 100%;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 0.75rem;
  padding: 0.5rem 0.625rem;
  font-size: 0.75rem;
  font-weight: 600;
  color: #334155;
}
.in:focus {
  outline: none;
  box-shadow: 0 0 0 2px #dc2626;
  background: #fff;
}
.btn-s {
  padding: 0.4rem 0.9rem;
  border: 1px solid #e2e8f0;
  border-radius: 0.75rem;
  background: #fff;
  color: #475569;
  font-weight: 700;
  font-size: 0.75rem;
  cursor: pointer;
}
.btn-s:hover:not(:disabled) {
  background: #f8fafc;
}
.btn-s:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.btn-s:focus-visible {
  outline: 2px solid #3b82f6;
  outline-offset: 2px;
}
</style>
