<template>
  <section
    class="relative overflow-hidden bg-white border border-slate-200 rounded-3xl shadow-xs"
    aria-labelledby="revenue-definition-title"
  >
    <!-- Dải nhấn mảnh phía trên, đổi màu theo trạng thái -->
    <div
      class="absolute inset-x-0 top-0 h-1 transition-colors duration-300"
      :class="includeShipping ? 'bg-blue-600' : 'bg-slate-300'"
      aria-hidden="true"
    />

    <!-- Đang tải -->
    <div v-if="loading" class="p-5 flex items-center gap-4 animate-pulse" data-test="settings-loading">
      <div class="w-11 h-11 rounded-2xl bg-slate-100" />
      <div class="flex-1 space-y-2">
        <div class="h-3 w-40 rounded bg-slate-100" />
        <div class="h-3 w-72 max-w-full rounded bg-slate-100" />
      </div>
      <div class="w-12 h-7 rounded-full bg-slate-100" />
    </div>

    <!-- Lỗi tải -->
    <div
      v-else-if="loadError"
      class="p-5 flex items-center justify-between gap-3 text-xs text-slate-600"
      data-test="settings-error"
    >
      <span>Không tải được cách tính doanh thu. Số liệu bên dưới vẫn theo cấu hình đang lưu trên máy chủ.</span>
      <button
        class="shrink-0 px-3 py-1.5 rounded-lg font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 transition-colors"
        @click="load"
      >
        Thử lại
      </button>
    </div>

    <div v-else class="p-5 space-y-4">
      <div class="flex flex-col md:flex-row md:items-center gap-4">
        <!-- Icon + mô tả -->
        <div class="flex items-start gap-4 flex-1 min-w-0">
          <div
            class="w-11 h-11 shrink-0 rounded-2xl flex items-center justify-center transition-colors"
            :class="includeShipping ? 'bg-blue-50 text-blue-600' : 'bg-slate-100 text-slate-500'"
            aria-hidden="true"
          >
            <svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" d="M9 7h6m0 10v-3m-3 3v-6m-3 6v-1M6 21h12a2 2 0 002-2V5a2 2 0 00-2-2H6a2 2 0 00-2 2v14a2 2 0 002 2z" />
            </svg>
          </div>
          <div class="min-w-0 space-y-1">
            <h3 id="revenue-definition-title" class="text-sm font-extrabold text-slate-900">
              Cách tính doanh thu
            </h3>
            <p class="text-xs text-slate-500 leading-relaxed" data-test="settings-formula">
              Doanh thu thuần = Bán ra sau giảm giá
              <span :class="includeShipping ? 'text-slate-700 font-semibold' : 'line-through text-slate-400'">+ Phí vận chuyển</span>
              − Tiền hoàn trong kỳ
            </p>
          </div>
        </div>

        <!-- Công tắc (ADMIN) hoặc nhãn chỉ đọc (STAFF) -->
        <div class="flex items-center gap-3 md:pl-4 md:border-l md:border-slate-100">
          <template v-if="canEdit">
            <span id="shipping-switch-label" class="text-xs font-bold text-slate-700">
              Gồm phí vận chuyển
            </span>
            <button
              type="button"
              role="switch"
              :aria-checked="includeShipping"
              aria-labelledby="shipping-switch-label"
              :disabled="saving"
              data-test="shipping-switch"
              class="relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 disabled:opacity-60 disabled:cursor-wait"
              :class="includeShipping ? 'bg-blue-600' : 'bg-slate-300'"
              @click="confirmOpen = true"
            >
              <span
                class="inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-200"
                :class="includeShipping ? 'translate-x-6' : 'translate-x-1'"
              />
            </button>
          </template>
          <span
            v-else
            class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold"
            :class="includeShipping ? 'bg-blue-50 text-blue-700' : 'bg-slate-100 text-slate-600'"
            data-test="shipping-readonly"
          >
            <span class="w-1.5 h-1.5 rounded-full" :class="includeShipping ? 'bg-blue-600' : 'bg-slate-400'" />
            {{ includeShipping ? 'Đang tính gồm phí ship' : 'Đang tính không gồm phí ship' }}
          </span>
        </div>
      </div>

      <!-- Quy tắc cố định + lần đổi gần nhất -->
      <div class="flex flex-wrap items-center gap-2 text-[11px]">
        <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-50 text-amber-700 font-semibold">
          <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true">
            <path stroke-linecap="round" stroke-linejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
          </svg>
          Tiền hoàn trừ vào ngày hoàn tiền
        </span>
        <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 font-semibold">
          <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true">
            <path stroke-linecap="round" stroke-linejoin="round" d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
          </svg>
          Giá vốn trừ hàng trả còn tốt nhập lại kho
        </span>

        <span v-if="lastChange" class="ml-auto text-slate-400 font-medium" data-test="settings-last-change">
          Đổi lần cuối: <b class="text-slate-600">{{ lastChange.changedByName || 'Không rõ' }}</b>
          · {{ formatDateTime(lastChange.changedAt) }}
        </span>
        <button
          v-if="history.length"
          type="button"
          class="text-blue-700 font-bold hover:underline"
          :class="lastChange ? '' : 'ml-auto'"
          :aria-expanded="historyOpen"
          aria-controls="revenue-definition-history"
          @click="historyOpen = !historyOpen"
        >
          {{ historyOpen ? 'Ẩn lịch sử' : 'Lịch sử' }}
        </button>
      </div>

      <!-- Lịch sử thay đổi -->
      <Transition
        enter-active-class="transition duration-200 ease-out"
        enter-from-class="opacity-0 -translate-y-1"
        leave-active-class="transition duration-150 ease-in"
        leave-to-class="opacity-0 -translate-y-1"
      >
        <ol
          v-if="historyOpen"
          id="revenue-definition-history"
          class="border-t border-slate-100 pt-3 space-y-2"
          data-test="settings-history"
        >
          <li
            v-for="(h, i) in history"
            :key="i"
            class="flex items-center justify-between gap-3 text-xs"
          >
            <span class="text-slate-600">
              <b class="text-slate-800">{{ h.changedByName || 'Không rõ' }}</b>
              {{ h.to ? 'bật' : 'tắt' }} tính phí vận chuyển vào doanh thu
            </span>
            <span class="text-slate-400 shrink-0">{{ formatDateTime(h.changedAt) }}</span>
          </li>
        </ol>
      </Transition>
    </div>

    <ConfirmModal
      :is-open="confirmOpen"
      variant="warning"
      :loading="saving"
      :title="includeShipping ? 'Không tính phí vận chuyển vào doanh thu?' : 'Tính phí vận chuyển vào doanh thu?'"
      message="Thay đổi áp dụng cho mọi kỳ báo cáo, dashboard và trợ lý AI. Số doanh thu của các ngày đã qua sẽ được tính lại theo cách mới."
      confirm-text="Áp dụng"
      @confirm="toggle"
      @cancel="confirmOpen = false"
    />
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useToast } from 'vue-toastification'
import ConfirmModal from '@/components/ConfirmModal.vue'
import { reportService, type ReportSettingsChange } from '@/services/report.service'
import { useAuthStore } from '@/stores/auth'
import { formatDateTime } from '@/utils/helpers'

const emit = defineEmits<{
  /** Báo trang cha cấu hình hiện tại (lần tải đầu và sau mỗi lần đổi). */
  (e: 'loaded', includeShipping: boolean): void
  /** Cấu hình vừa đổi thành công: trang cha cần tải lại số liệu. */
  (e: 'changed', includeShipping: boolean): void
}>()

const toast = useToast()
const auth = useAuthStore()

const loading = ref(true)
const loadError = ref(false)
const saving = ref(false)
const confirmOpen = ref(false)
const historyOpen = ref(false)
const includeShipping = ref(true)
const history = ref<ReportSettingsChange[]>([])

// Chỉ để ẩn/hiện công tắc; quyền thật do backend (RolesGuard ADMIN) quyết định.
const canEdit = computed(() => auth.isAdmin)
const lastChange = computed(() => history.value[0])

function apply(data: { revenueIncludesShipping: boolean; history?: ReportSettingsChange[] }) {
  includeShipping.value = data.revenueIncludesShipping !== false
  history.value = data.history || []
}

async function load() {
  loading.value = true
  loadError.value = false
  try {
    const res = await reportService.getSettings()
    apply(res.data)
    emit('loaded', includeShipping.value)
  } catch {
    loadError.value = true
  } finally {
    loading.value = false
  }
}

async function toggle() {
  if (saving.value) return
  saving.value = true
  const next = !includeShipping.value
  try {
    const res = await reportService.updateSettings({ revenueIncludesShipping: next })
    apply(res.data)
    confirmOpen.value = false
    toast.success(next ? 'Đã tính phí vận chuyển vào doanh thu' : 'Đã bỏ phí vận chuyển khỏi doanh thu')
    emit('changed', includeShipping.value)
  } catch (err: unknown) {
    const status = (err as { response?: { status?: number } })?.response?.status
    toast.error(status === 403 ? 'Chỉ quản trị viên mới được đổi cách tính doanh thu' : 'Không lưu được thay đổi, vui lòng thử lại')
  } finally {
    saving.value = false
  }
}

onMounted(load)
</script>
