<template>
  <Teleport to="body">
    <div class="fixed inset-0 z-[60]" data-test="audit-history-drawer">
      <Transition appear enter-from-class="opacity-0" enter-active-class="transition-opacity duration-200 motion-reduce:transition-none">
        <div class="absolute inset-0 bg-slate-900/40 backdrop-blur-[2px]" aria-hidden="true" @click="emit('close')"></div>
      </Transition>

      <Transition
        appear
        enter-from-class="translate-x-[110%]"
        enter-active-class="transition-transform duration-[250ms] ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none"
      >
        <aside
          ref="panelRef"
          role="dialog"
          aria-modal="true"
          :aria-labelledby="titleId"
          tabindex="-1"
          class="absolute top-3 right-3 bottom-3 w-[min(480px,calc(100%-24px))] flex flex-col bg-white border border-slate-200 rounded-3xl shadow-[0_24px_60px_-12px_rgba(15,23,42,0.28)] overflow-hidden focus:outline-none"
        >
          <header class="px-5 pt-[18px] pb-3 border-b border-slate-100">
            <div class="flex items-start justify-between gap-3">
              <div class="min-w-0">
                <p class="text-[11px] font-bold text-slate-400">Lịch sử cập nhật</p>
                <div class="mt-1.5 flex items-center gap-3 min-w-0">
                  <span
                    class="w-[34px] h-[34px] rounded-full grid place-items-center text-xs font-extrabold text-white flex-none"
                    :class="entityAvatarClass"
                    aria-hidden="true"
                  >{{ entityAvatarText }}</span>
                  <div class="min-w-0">
                    <h2 :id="titleId" class="text-[15px] font-bold text-slate-900 truncate">{{ title }}</h2>
                    <p v-if="subtitle" class="text-[11px] font-semibold text-slate-400 truncate">{{ subtitle }}</p>
                  </div>
                </div>
              </div>
              <button
                ref="closeRef"
                type="button"
                class="w-8 h-8 rounded-full bg-slate-100 text-slate-500 hover:bg-slate-200 hover:text-slate-900 grid place-items-center flex-none cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                aria-label="Đóng lịch sử"
                data-test="audit-drawer-close"
                @click="emit('close')"
              >
                <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
              </button>
            </div>

            <div
              v-if="segmentList.length"
              class="mt-3.5 flex gap-1 bg-slate-100 p-[3px] rounded-xl overflow-x-auto"
              role="group"
              aria-label="Lọc theo loại thao tác"
            >
              <button
                v-for="s in segmentList"
                :key="s.key"
                type="button"
                class="flex-1 shrink-0 whitespace-nowrap rounded-[9px] px-2.5 py-1.5 text-[11.5px] font-bold transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                :class="segment === s.key ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'"
                :aria-pressed="segment === s.key"
                :data-test="`audit-segment-${s.key}`"
                @click="segment = s.key"
              >
                {{ s.label }}
              </button>
            </div>
          </header>

          <div class="flex-1 overflow-y-auto px-5 pt-1.5 pb-5" :aria-busy="loading || loadingMore">
            <!-- Đang tải lần đầu -->
            <div v-if="loading" class="pt-4 space-y-5" aria-label="Đang tải lịch sử" data-test="audit-drawer-loading">
              <div v-for="n in 3" :key="n" class="relative pl-10">
                <span class="absolute left-0 top-0 w-[26px] h-[26px] rounded-full bg-slate-200 animate-pulse motion-reduce:animate-none"></span>
                <div class="h-3 rounded-md bg-slate-100 animate-pulse motion-reduce:animate-none" :style="{ width: `${40 + n * 12}%` }"></div>
                <div class="mt-2.5 h-9 rounded-xl bg-slate-100 animate-pulse motion-reduce:animate-none" :style="{ width: `${88 - n * 6}%` }"></div>
              </div>
            </div>

            <!-- Lỗi tải -->
            <div v-else-if="error" class="py-12 text-center space-y-3" role="alert" data-test="audit-drawer-error">
              <p class="text-sm font-bold text-slate-800">Không tải được lịch sử</p>
              <p class="text-xs text-slate-500">{{ error }}</p>
              <button type="button" class="btn-s" @click="reload">Thử lại</button>
            </div>

            <!-- Chưa có gì -->
            <div v-else-if="items.length === 0" class="py-12 text-center text-slate-500" data-test="audit-drawer-empty">
              <div class="w-12 h-12 mx-auto mb-3 rounded-2xl bg-slate-100 grid place-items-center text-slate-400">
                <svg class="w-[22px] h-[22px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /><path d="M12 7v5l3 2" /></svg>
              </div>
              <p class="text-sm font-bold text-slate-900">Chưa có thay đổi nào được ghi lại</p>
              <p class="mt-1 text-xs">Mọi chỉnh sửa từ khi bật tính năng sẽ hiện ở đây, kèm người làm và giá trị trước/sau.</p>
            </div>

            <template v-else>
              <p v-if="visible.length === 0" class="py-8 text-center text-xs text-slate-500" data-test="audit-drawer-segment-empty">
                Chưa có thao tác loại này trong {{ items.length }} thao tác đã tải.
              </p>

              <section v-for="g in groups" :key="g.key" :aria-labelledby="`${titleId}-${g.key}`">
                <h3
                  :id="`${titleId}-${g.key}`"
                  class="sticky top-0 z-[1] bg-white pt-3.5 pb-2 flex justify-between text-[11.5px] font-extrabold text-slate-700"
                >
                  {{ g.title }} <span class="font-semibold text-slate-400">{{ g.date }}</span>
                </h3>
                <ol
                  class="relative pl-10 before:content-[''] before:absolute before:left-3 before:top-1.5 before:bottom-1.5 before:w-0.5 before:bg-slate-200"
                >
                  <li v-for="item in g.items" :key="item.id" class="relative pb-4" data-test="audit-event">
                    <span
                      class="absolute -left-10 top-0 w-[26px] h-[26px] rounded-full grid place-items-center text-[10.5px] font-extrabold text-white ring-4 ring-white"
                      :class="avatarTone(item.actorId)"
                      aria-hidden="true"
                    >{{ item.actorId ? initials(item.actorName) : 'HT' }}</span>
                    <div class="flex justify-between gap-2.5 items-baseline">
                      <p class="min-w-0 text-[13px] font-extrabold text-slate-900">
                        {{ item.label }}
                        <span class="text-xs font-semibold text-slate-500">· {{ item.actorName }}</span>
                      </p>
                      <time :datetime="item.at" class="flex-none text-[11px] font-bold text-slate-400 tabular-nums">{{ formatVnTime(item.at) }}</time>
                    </div>
                    <p v-if="item.entityType !== entityType" class="text-[11px] font-semibold text-slate-400">
                      {{ ENTITY_TYPE_LABELS[item.entityType] }}<template v-if="item.entityLabel"> · {{ item.entityLabel }}</template>
                    </p>
                    <p v-if="item.source === 'ledger'" class="text-[11px] font-semibold text-slate-400" title="Ghi nhận từ sổ kho: có người làm và số tồn, không có máy và màn thao tác.">
                      Từ sổ kho
                    </p>
                    <AuditChangeBox v-if="item.rows.length || item.notes.length" :item="item" class="mt-2" />
                  </li>
                </ol>
              </section>

              <div class="mt-1 pl-10 space-y-2 text-[11.5px] font-semibold text-slate-400">
                <p v-if="moreError" class="text-rose-600" role="alert">{{ moreError }}</p>
                <button
                  v-if="hasMore"
                  type="button"
                  class="btn-s"
                  :disabled="loadingMore"
                  data-test="audit-load-more"
                  @click="loadMore"
                >
                  {{ loadingMore ? 'Đang tải...' : 'Tải thêm' }}
                </button>
                <p v-else data-test="audit-drawer-end">{{ endNote }}</p>
                <p v-if="logsRoute">
                  <RouterLink :to="logsRoute" class="text-blue-600 font-bold hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded" @click="emit('close')">
                    Xem toàn bộ trong Nhật ký thao tác
                  </RouterLink>
                </p>
              </div>
            </template>
          </div>
        </aside>
      </Transition>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import { RouterLink, useRouter, type RouteLocationRaw } from 'vue-router'
import AuditChangeBox from './AuditChangeBox.vue'
import {
  DRAWER_SEGMENTS,
  ENTITY_TYPE_LABELS,
  avatarTone,
  formatVnTime,
  groupByDay,
  initials,
  ledgerToTimelineItem,
  mergeTimeline,
  toTimelineItem,
  type Segment,
  type TimelineItem,
} from './auditLogUi'
import { auditErrorMessage, auditLogService } from '@/services/audit-log.service'
import { lockModalScroll } from '@/utils/modalScrollLock'
import type { AuditEntityType } from '@/types/audit-log'

const props = withDefaults(
  defineProps<{
    entityType: AuditEntityType
    entityId: string
    /** Tên đối tượng (họ tên, tên sản phẩm…). */
    title: string
    subtitle?: string
    /** Gồm thao tác liên quan (vd. phiếu chuyển kho, kiểm kê có sản phẩm này). */
    includeRelated?: boolean
    /** Tồn kho: gộp sổ kho (biến động trước ngày bật nhật ký, bán hàng POS/online). */
    includeLedger?: boolean
    /** Bộ lọc nhanh và kiểu ảnh đại diện. */
    variant?: 'user' | 'inventory'
    avatarText?: string
  }>(),
  { subtitle: '', includeRelated: false, includeLedger: false, variant: 'user', avatarText: '' },
)
const emit = defineEmits<{ (e: 'close'): void }>()

const PAGE_SIZE = 30

const titleId = `audit-drawer-${useId()}`
const panelRef = ref<HTMLElement | null>(null)
const closeRef = ref<HTMLButtonElement | null>(null)

const segmentList = computed<Segment[]>(() => DRAWER_SEGMENTS[props.variant] ?? [])
const segment = ref<Segment['key']>('all')

const entityAvatarText = computed(() => props.avatarText || initials(props.title))
const entityAvatarClass = computed(() => (props.variant === 'inventory' ? 'bg-slate-900' : avatarTone(props.entityId)))

// ─── Dữ liệu ───
const auditItems = ref<TimelineItem[]>([])
const ledgerItems = ref<TimelineItem[]>([])
const auditPage = ref(0)
const auditTotalPages = ref(0)
const ledgerPage = ref(0)
const ledgerTotalPages = ref(0)
const loading = ref(true)
const loadingMore = ref(false)
const error = ref('')
const moreError = ref('')
let requestToken = 0

const hasMoreAudit = computed(() => auditPage.value < auditTotalPages.value)
const hasMoreLedger = computed(() => props.includeLedger && ledgerPage.value < ledgerTotalPages.value)
const hasMore = computed(() => hasMoreAudit.value || hasMoreLedger.value)

/**
 * Hai nguồn phân trang riêng: chỉ hiện phần chắc chắn đầy đủ (mới hơn mốc cũ nhất của nguồn
 * còn trang), tránh dòng sổ kho cũ hiện trước các thao tác chưa tải.
 */
const items = computed<TimelineItem[]>(() => {
  const merged = props.includeLedger ? mergeTimeline(auditItems.value, ledgerItems.value) : auditItems.value
  let horizon = -Infinity
  const lastAudit = auditItems.value[auditItems.value.length - 1]
  const lastLedger = ledgerItems.value[ledgerItems.value.length - 1]
  if (hasMoreAudit.value && lastAudit) horizon = Math.max(horizon, Date.parse(lastAudit.at))
  if (hasMoreLedger.value && lastLedger) horizon = Math.max(horizon, Date.parse(lastLedger.at))
  return horizon === -Infinity ? merged : merged.filter((i) => Date.parse(i.at) >= horizon)
})

const visible = computed(() => (segment.value === 'all' ? items.value : items.value.filter((i) => i.group === segment.value)))
const groups = computed(() => groupByDay(visible.value))

const endNote = computed(() =>
  props.includeLedger
    ? 'Hết lịch sử. Biến động tồn lấy từ sổ kho; các thao tác khác chỉ có từ ngày bật nhật ký.'
    : 'Hết lịch sử. Thao tác trước ngày bật tính năng không có dữ liệu.',
)

async function fetchNext(first: boolean): Promise<void> {
  const token = requestToken
  const tasks: Promise<void>[] = []
  if (first || hasMoreAudit.value) {
    tasks.push(
      auditLogService
        .list({
          entityType: props.entityType,
          entityId: props.entityId,
          includeRelated: props.includeRelated,
          page: auditPage.value + 1,
          limit: PAGE_SIZE,
        })
        .then((p) => {
          if (token !== requestToken) return
          auditItems.value = [...auditItems.value, ...p.data.map(toTimelineItem)]
          auditPage.value = p.page
          auditTotalPages.value = p.totalPages
        }),
    )
  }
  if (props.includeLedger && (first || hasMoreLedger.value)) {
    tasks.push(
      auditLogService.ledger(props.entityId, ledgerPage.value + 1, PAGE_SIZE).then((p) => {
        if (token !== requestToken) return
        ledgerItems.value = [...ledgerItems.value, ...p.data.map((r) => ledgerToTimelineItem(r, props.entityId))]
        ledgerPage.value = p.page
        ledgerTotalPages.value = p.totalPages
      }),
    )
  }
  await Promise.all(tasks)
}

async function reload() {
  requestToken++
  auditItems.value = []
  ledgerItems.value = []
  auditPage.value = auditTotalPages.value = ledgerPage.value = ledgerTotalPages.value = 0
  loading.value = true
  error.value = ''
  moreError.value = ''
  const token = requestToken
  try {
    await fetchNext(true)
  } catch (err) {
    if (token === requestToken) error.value = auditErrorMessage(err)
  } finally {
    if (token === requestToken) loading.value = false
  }
}

async function loadMore() {
  if (loadingMore.value || !hasMore.value) return
  loadingMore.value = true
  moreError.value = ''
  try {
    await fetchNext(false)
  } catch (err) {
    moreError.value = auditErrorMessage(err, 'Không tải thêm được. Vui lòng thử lại.')
  } finally {
    loadingMore.value = false
  }
}

watch(
  () => [props.entityType, props.entityId, props.includeRelated, props.includeLedger],
  () => {
    segment.value = 'all'
    reload()
  },
  { immediate: true },
)

// ─── Liên kết sang trang Nhật ký thao tác (khi route đã được thêm) ───
const router = useRouter()
const logsRoute = computed<RouteLocationRaw | null>(() => {
  if (!router?.hasRoute?.('AdminAuditLogs')) return null
  const query: Record<string, string> = { entityType: props.entityType, entityId: props.entityId }
  if (props.includeRelated) query.includeRelated = '1'
  if (props.title) query.label = props.title
  return { name: 'AdminAuditLogs', query }
})

// ─── Bàn phím, tiêu điểm, khóa cuộn ───
let releaseScroll: (() => void) | null = null
let returnFocusTo: HTMLElement | null = null

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    emit('close')
    return
  }
  if (e.key !== 'Tab' || !panelRef.value) return
  const nodes = Array.from(panelRef.value.querySelectorAll<HTMLElement>(FOCUSABLE))
  if (!nodes.length) return
  const first = nodes[0]
  const last = nodes[nodes.length - 1]
  const active = document.activeElement
  if (e.shiftKey && (active === first || active === panelRef.value || !panelRef.value.contains(active))) {
    e.preventDefault()
    last.focus()
  } else if (!e.shiftKey && (active === last || !panelRef.value.contains(active))) {
    e.preventDefault()
    first.focus()
  }
}

onMounted(() => {
  returnFocusTo = document.activeElement instanceof HTMLElement ? document.activeElement : null
  releaseScroll = lockModalScroll()
  window.addEventListener('keydown', onKeydown, true)
  nextTick(() => closeRef.value?.focus())
})

onBeforeUnmount(() => {
  requestToken++
  window.removeEventListener('keydown', onKeydown, true)
  releaseScroll?.()
  if (returnFocusTo && returnFocusTo.isConnected) returnFocusTo.focus()
})
</script>

<style scoped>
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
