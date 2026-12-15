<template>
  <div
    v-if="isOpen"
    class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
    @click.self="requestClose"
  >
    <div
      role="dialog"
      aria-modal="true"
      :aria-labelledby="titleId"
      class="bg-white rounded-3xl shadow-2xl border border-slate-100 w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh]"
    >
      <!-- Header -->
      <div class="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-4 bg-slate-50/50">
        <div class="min-w-0">
          <h3 :id="titleId" class="text-sm font-extrabold text-slate-800 uppercase tracking-wider">{{ config.title }}</h3>
          <ol class="flex items-center gap-2 mt-1.5 text-[11px] font-semibold" aria-label="Các bước">
            <li
              v-for="(label, idx) in STEP_LABELS"
              :key="label"
              class="flex items-center gap-1.5"
              :class="stepIndex === idx ? 'text-[#dc2626]' : stepIndex > idx ? 'text-slate-600' : 'text-slate-400'"
              :aria-current="stepIndex === idx ? 'step' : undefined"
            >
              <span
                class="w-4.5 h-4.5 rounded-full flex items-center justify-center text-[10px] font-bold"
                :class="stepIndex === idx ? 'bg-[#dc2626] text-white' : stepIndex > idx ? 'bg-slate-200 text-slate-700' : 'bg-slate-100 text-slate-400'"
              >{{ idx + 1 }}</span>
              <span>{{ label }}</span>
              <span v-if="idx < STEP_LABELS.length - 1" class="text-slate-300" aria-hidden="true">—</span>
            </li>
          </ol>
        </div>
        <button
          type="button"
          aria-label="Đóng"
          :disabled="busy"
          class="w-8 h-8 shrink-0 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50"
          @click="requestClose"
        >
          <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2.5" stroke="currentColor" class="w-4 h-4"><path stroke-linecap="round" stroke-linejoin="round" d="M6 18 18 6M6 6l12 12" /></svg>
        </button>
      </div>

      <!-- Body -->
      <div class="p-6 overflow-y-auto space-y-5 flex-1">
        <!-- BƯỚC 1: CHỌN FILE -->
        <template v-if="step === 'select'">
          <div class="bg-emerald-50 border border-emerald-200/80 rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div class="flex items-center gap-3">
              <div class="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 font-bold text-xs">XLSX</div>
              <div>
                <h4 class="text-xs font-bold text-emerald-950">Chưa có file mẫu?</h4>
                <p class="text-[11px] text-emerald-700 mt-0.5">Nhập ở sheet Du_Lieu, xem quy tắc từng cột ở sheet Huong_Dan.</p>
              </div>
            </div>
            <button
              type="button"
              data-test="download-template"
              :disabled="downloadingTemplate"
              class="bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-2 px-3.5 rounded-xl text-xs transition-colors cursor-pointer shrink-0 disabled:opacity-50"
              @click="downloadTemplate"
            >
              {{ downloadingTemplate ? 'Đang tải...' : 'Tải file mẫu (.xlsx)' }}
            </button>
          </div>

          <p v-if="config.intro" class="text-xs text-slate-600 leading-relaxed">{{ config.intro }}</p>

          <label
            :class="[
              'border-2 border-dashed rounded-2xl p-8 text-center transition-colors cursor-pointer flex flex-col items-center justify-center gap-2 focus-within:border-[#dc2626]',
              isDragging ? 'border-[#dc2626] bg-red-50/50' : 'border-slate-300 hover:border-red-400 bg-slate-50/50',
            ]"
            @dragover.prevent="isDragging = true"
            @dragleave.prevent="isDragging = false"
            @drop.prevent="handleDrop"
          >
            <input
              ref="fileInputRef"
              data-test="file-input"
              type="file"
              accept=".xlsx"
              class="sr-only"
              @change="handleFileChange"
            />
            <template v-if="!selectedFile">
              <span class="text-xs font-bold text-slate-700">
                Kéo & thả file Excel (.xlsx) vào đây hoặc <span class="text-[#dc2626] underline">chọn từ máy tính</span>
              </span>
              <span class="text-[11px] text-slate-400">Tối đa 10MB, 5.000 dòng</span>
            </template>
            <template v-else>
              <span class="text-xs font-bold text-slate-800 break-all">{{ selectedFile.name }}</span>
              <span class="text-[11px] text-slate-400">{{ formatSize(selectedFile.size) }} · bấm để chọn file khác</span>
            </template>
          </label>
        </template>

        <!-- BƯỚC 2: KIỂM TRA -->
        <template v-else-if="step === 'preview' && preview">
          <div class="flex items-center justify-between gap-3">
            <p class="text-xs font-bold text-slate-700 break-all">{{ selectedFile?.name }}</p>
            <button type="button" class="text-xs font-bold text-[#dc2626] hover:underline cursor-pointer shrink-0" @click="resetToSelect">
              Chọn file khác
            </button>
          </div>

          <div class="grid grid-cols-3 gap-3">
            <div class="rounded-2xl border border-slate-200 p-3">
              <p class="text-[11px] font-semibold text-slate-500">Tổng số dòng</p>
              <p class="text-lg font-extrabold text-slate-800 tabular-nums" data-test="total-rows">{{ preview.totalRows }}</p>
            </div>
            <div class="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-3">
              <p class="text-[11px] font-semibold text-emerald-700">Hợp lệ</p>
              <p class="text-lg font-extrabold text-emerald-700 tabular-nums" data-test="valid-rows">{{ preview.validRows }}</p>
            </div>
            <div class="rounded-2xl border p-3" :class="preview.invalidRows > 0 ? 'border-red-200 bg-red-50/60' : 'border-slate-200'">
              <p class="text-[11px] font-semibold" :class="preview.invalidRows > 0 ? 'text-red-700' : 'text-slate-500'">Dòng lỗi</p>
              <p class="text-lg font-extrabold tabular-nums" :class="preview.invalidRows > 0 ? 'text-red-700' : 'text-slate-800'" data-test="invalid-rows">{{ preview.invalidRows }}</p>
            </div>
          </div>

          <div
            v-if="preview.isDuplicateFile"
            role="alert"
            data-test="duplicate-warning"
            class="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 font-semibold"
          >
            File này đã từng được nhập trước đây. {{ config.duplicateHint }}
          </div>

          <ul v-if="preview.warnings.length" class="rounded-2xl border border-slate-200 bg-slate-50 p-3 space-y-1 text-[11px] text-slate-600 list-disc pl-6">
            <li v-for="(w, i) in visibleWarnings" :key="i">{{ w }}</li>
            <li v-if="preview.warnings.length > visibleWarnings.length" class="list-none -ml-3 text-slate-400">
              … và {{ preview.warnings.length - visibleWarnings.length }} lưu ý khác
            </li>
          </ul>

          <template v-if="preview.errors.length">
            <div class="flex items-center justify-between gap-3">
              <h4 class="text-xs font-bold text-slate-800">Dòng lỗi</h4>
              <button type="button" class="text-xs font-bold text-[#dc2626] hover:underline cursor-pointer" :disabled="downloadingErrors" @click="downloadErrors(preview.errors)">
                {{ downloadingErrors ? 'Đang tải...' : 'Tải danh sách lỗi (.xlsx)' }}
              </button>
            </div>
            <ErrorTable :errors="preview.errors" />

            <label class="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
              <input v-model="skipErrors" data-test="skip-errors" type="checkbox" class="mt-0.5 accent-[#dc2626]" />
              <span>Bỏ qua {{ preview.invalidRows }} dòng lỗi, chỉ nhập {{ preview.validRows }} dòng hợp lệ</span>
            </label>
          </template>
          <p v-else class="text-xs text-emerald-700 font-semibold">Không phát hiện lỗi. Có thể nhập ngay.</p>
        </template>

        <!-- BƯỚC 3: KẾT QUẢ -->
        <template v-else-if="step === 'result' && result">
          <div class="rounded-2xl border p-4" :class="hasProblems ? 'border-amber-200 bg-amber-50' : 'border-emerald-200 bg-emerald-50'">
            <p class="text-sm font-extrabold" :class="hasProblems ? 'text-amber-800' : 'text-emerald-800'">
              {{ hasProblems ? 'Đã xử lý xong, còn một số dòng chưa nhập' : 'Đã nhập xong' }}
            </p>
            <p class="text-xs text-slate-700 mt-1.5 tabular-nums" data-test="result-summary">
              {{ config.resultCreatedLabel }}: <b>{{ createdCount }}</b>
              <template v-if="config.showUpdated"> · Cập nhật: <b>{{ result.updatedCount }}</b></template>
              · Không nhập (lỗi): <b>{{ notImportedRows }}</b>
            </p>
          </div>
          <template v-if="result.errors.length">
            <div class="flex items-center justify-between gap-3">
              <h4 class="text-xs font-bold text-slate-800">Dòng chưa nhập</h4>
              <button type="button" class="text-xs font-bold text-[#dc2626] hover:underline cursor-pointer" :disabled="downloadingErrors" @click="downloadErrors(result.errors)">
                {{ downloadingErrors ? 'Đang tải...' : 'Tải danh sách lỗi (.xlsx)' }}
              </button>
            </div>
            <ErrorTable :errors="result.errors" />
          </template>
        </template>

        <p v-if="errorMessage" role="alert" data-test="error-message" class="rounded-2xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700">
          {{ errorMessage }}
        </p>
      </div>

      <!-- Footer -->
      <div class="px-6 py-4 border-t border-slate-100 flex items-center justify-end gap-2 bg-slate-50/50">
        <template v-if="step === 'select'">
          <button type="button" class="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer" @click="requestClose">Hủy</button>
          <button
            type="button"
            data-test="check-file"
            :disabled="!selectedFile || busy"
            class="px-4 py-2 rounded-xl bg-[#dc2626] hover:bg-red-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            @click="runPreview"
          >
            {{ busy ? 'Đang kiểm tra...' : 'Kiểm tra file →' }}
          </button>
        </template>
        <template v-else-if="step === 'preview'">
          <button type="button" :disabled="busy" class="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-50" @click="resetToSelect">← Quay lại</button>
          <button
            type="button"
            data-test="execute"
            :disabled="!canExecute || busy"
            class="px-4 py-2 rounded-xl bg-[#dc2626] hover:bg-red-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            @click="requestExecute"
          >
            {{ busy ? 'Đang nhập...' : `Nhập ${preview?.validRows ?? 0} dòng` }}
          </button>
        </template>
        <button
          v-else
          type="button"
          data-test="close-result"
          class="px-4 py-2 rounded-xl bg-[#dc2626] hover:bg-red-700 text-white text-xs font-bold cursor-pointer"
          @click="requestClose"
        >
          Đóng
        </button>
      </div>
    </div>

    <ConfirmModal
      :is-open="showConfirm"
      title="Xác nhận nhập dữ liệu"
      :message="confirmMessage"
      confirm-text="Nhập dữ liệu"
      cancel-text="Xem lại"
      variant="warning"
      :loading="busy"
      @confirm="runExecute"
      @cancel="showConfirm = false"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, defineComponent, h, onBeforeUnmount, ref, watch, type PropType } from 'vue'
import { useToast } from 'vue-toastification'
import ConfirmModal from '@/components/ConfirmModal.vue'
import {
  dataExchangeService,
  extractApiError,
  saveBlob,
  type ImportExecuteResult,
  type ImportPreviewResult,
  type ImportRowError,
} from '@/services/data-exchange.service'

type ImportType = 'suppliers' | 'opening_stock'
type Step = 'select' | 'preview' | 'result'

interface TypeConfig {
  title: string
  templateFileName: string
  intro?: string
  duplicateHint: string
  resultCreatedLabel: string
  showUpdated: boolean
  /** Tồn đầu kỳ làm tăng tồn kho → luôn xác nhận trước khi ghi. */
  confirmBeforeExecute: boolean
}

const CONFIGS: Record<ImportType, TypeConfig> = {
  suppliers: {
    title: 'Nhập nhà cung cấp từ Excel',
    templateFileName: 'Mau_nhap_nha_cung_cap_TruongThanh.xlsx',
    duplicateHint: 'Nhập lại sẽ bị từ chối. Nếu cần cập nhật, hãy sửa file (đổi nội dung) rồi nhập.',
    resultCreatedLabel: 'Thêm mới',
    showUpdated: true,
    confirmBeforeExecute: false,
  },
  opening_stock: {
    title: 'Nhập tồn kho đầu kỳ từ Excel',
    templateFileName: 'Mau_nhap_ton_dau_ky_TruongThanh.xlsx',
    intro: 'Chỉ dùng cho sản phẩm đã có trong hệ thống. Mỗi dòng hợp lệ tạo một phiếu nhập kho, cộng thêm vào tồn hiện tại.',
    duplicateHint: 'Hệ thống sẽ từ chối nhập lại để tránh cộng tồn kho hai lần.',
    resultCreatedLabel: 'Đã ghi nhận',
    showUpdated: false,
    confirmBeforeExecute: true,
  },
}

const STEP_LABELS = ['Chọn file', 'Kiểm tra', 'Kết quả']
const MAX_FILE_BYTES = 10 * 1024 * 1024
const MAX_WARNINGS = 5

const props = defineProps<{
  isOpen: boolean
  type: ImportType
}>()

const emit = defineEmits<{
  (e: 'close'): void
  /** Đã ghi ít nhất một dòng → trang cha tải lại dữ liệu. */
  (e: 'imported', result: ImportExecuteResult): void
}>()

const toast = useToast()
const titleId = `excel-import-title-${props.type}`

const step = ref<Step>('select')
const selectedFile = ref<File | null>(null)
const preview = ref<ImportPreviewResult | null>(null)
const result = ref<ImportExecuteResult | null>(null)
const skipErrors = ref(false)
const busy = ref(false)
const isDragging = ref(false)
const downloadingTemplate = ref(false)
const downloadingErrors = ref(false)
const showConfirm = ref(false)
const errorMessage = ref('')
const fileInputRef = ref<HTMLInputElement | null>(null)

const config = computed(() => CONFIGS[props.type])
const stepIndex = computed(() => (step.value === 'select' ? 0 : step.value === 'preview' ? 1 : 2))
const visibleWarnings = computed(() => preview.value?.warnings.slice(0, MAX_WARNINGS) ?? [])
/** Backend: importedCount = số dòng tạo mới; updatedCount tách riêng. */
const createdCount = computed(() => result.value?.importedCount ?? 0)
/** failedCount của backend đếm theo SỐ LỖI (một dòng có thể nhiều lỗi) → đếm số dòng riêng biệt. */
const notImportedRows = computed(
  () => new Set((result.value?.errors ?? []).map((e) => e.rowNumber)).size,
)
const hasProblems = computed(() => notImportedRows.value > 0)

/** Nhập được khi có dòng hợp lệ, file chưa từng nhập, và nếu còn lỗi thì đã chọn bỏ qua. */
const canExecute = computed(() => {
  const p = preview.value
  if (!p || p.validRows === 0 || p.isDuplicateFile) return false
  return p.invalidRows === 0 || skipErrors.value
})

const confirmMessage = computed(() => {
  const n = preview.value?.validRows ?? 0
  return `Sẽ tạo ${n} phiếu nhập kho, cộng thêm vào tồn kho hiện tại. Không nhập lại cùng file này. Tiếp tục?`
})

function resetAll() {
  step.value = 'select'
  selectedFile.value = null
  preview.value = null
  result.value = null
  skipErrors.value = false
  busy.value = false
  showConfirm.value = false
  errorMessage.value = ''
  if (fileInputRef.value) fileInputRef.value.value = ''
}

watch(
  () => props.isOpen,
  (open) => {
    if (open) {
      resetAll()
      window.addEventListener('keydown', onKeydown)
    } else {
      window.removeEventListener('keydown', onKeydown)
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && !showConfirm.value) requestClose()
}

function requestClose() {
  if (busy.value) return
  emit('close')
}

function setFile(file: File | undefined | null) {
  errorMessage.value = ''
  if (!file) return
  if (!file.name.toLowerCase().endsWith('.xlsx')) {
    errorMessage.value = 'Chỉ chấp nhận file Excel .xlsx. Với file .xls, hãy mở bằng Excel và lưu lại dạng .xlsx.'
    return
  }
  if (file.size > MAX_FILE_BYTES) {
    errorMessage.value = 'File vượt quá dung lượng tối đa 10MB.'
    return
  }
  selectedFile.value = file
}

function handleFileChange(e: Event) {
  setFile((e.target as HTMLInputElement).files?.[0])
}

function handleDrop(e: DragEvent) {
  isDragging.value = false
  setFile(e.dataTransfer?.files?.[0])
}

function resetToSelect() {
  if (busy.value) return
  step.value = 'select'
  preview.value = null
  skipErrors.value = false
  errorMessage.value = ''
}

async function runPreview() {
  if (!selectedFile.value || busy.value) return
  busy.value = true
  errorMessage.value = ''
  try {
    preview.value = await dataExchangeService.preview(props.type, selectedFile.value)
    skipErrors.value = false
    step.value = 'preview'
  } catch (err) {
    errorMessage.value = await extractApiError(err, 'Không kiểm tra được file. Vui lòng thử lại.')
  } finally {
    busy.value = false
  }
}

function requestExecute() {
  if (!canExecute.value || busy.value) return
  if (config.value.confirmBeforeExecute) {
    showConfirm.value = true
    return
  }
  void runExecute()
}

async function runExecute() {
  if (!selectedFile.value || !canExecute.value || busy.value) return
  busy.value = true
  errorMessage.value = ''
  try {
    const res = await dataExchangeService.execute(props.type, selectedFile.value, {
      skipErrors: skipErrors.value,
    })
    result.value = res
    step.value = 'result'
    if (res.importedCount + (res.updatedCount || 0) > 0) emit('imported', res)
  } catch (err) {
    errorMessage.value = await extractApiError(err, 'Nhập dữ liệu không thành công. Chưa có dòng nào được ghi.')
  } finally {
    busy.value = false
    showConfirm.value = false
  }
}

async function downloadTemplate() {
  downloadingTemplate.value = true
  try {
    saveBlob(await dataExchangeService.downloadTemplate(props.type), config.value.templateFileName)
  } catch (err) {
    toast.error(await extractApiError(err, 'Không tải được file mẫu. Vui lòng thử lại.'))
  } finally {
    downloadingTemplate.value = false
  }
}

async function downloadErrors(errors: ImportRowError[]) {
  downloadingErrors.value = true
  try {
    saveBlob(await dataExchangeService.exportErrors(errors), 'Danh_sach_loi_nhap.xlsx')
  } catch (err) {
    toast.error(await extractApiError(err, 'Không tải được danh sách lỗi.'))
  } finally {
    downloadingErrors.value = false
  }
}

function formatSize(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
}

/** Bảng lỗi theo dòng/cột, giới hạn số dòng hiển thị; danh sách đầy đủ tải bằng file Excel. */
const ErrorTable = defineComponent({
  name: 'ExcelImportErrorTable',
  props: { errors: { type: Array as PropType<ImportRowError[]>, required: true } },
  setup(p) {
    const LIMIT = 50
    const cell = 'px-3 py-2 align-top'
    const showValue = (v: unknown) => (v === null || v === undefined || v === '' ? '(trống)' : String(v))
    return () =>
      h('div', { class: 'rounded-2xl border border-slate-200 overflow-hidden' }, [
        h('div', { class: 'max-h-64 overflow-y-auto' }, [
          h('table', { class: 'w-full text-left text-xs', 'data-test': 'error-table' }, [
            h('thead', { class: 'bg-slate-50 text-slate-500 sticky top-0' }, [
              h('tr', [
                h('th', { class: `${cell} font-bold w-14 text-right`, scope: 'col' }, 'Dòng'),
                h('th', { class: `${cell} font-bold w-12 text-center`, scope: 'col' }, 'Cột'),
                h('th', { class: `${cell} font-bold w-40`, scope: 'col' }, 'Giá trị'),
                h('th', { class: `${cell} font-bold`, scope: 'col' }, 'Lý do'),
              ]),
            ]),
            h(
              'tbody',
              { class: 'divide-y divide-slate-100' },
              p.errors.slice(0, LIMIT).map((e, i) =>
                h('tr', { key: `${e.rowNumber}-${e.field}-${i}` }, [
                  h('td', { class: `${cell} text-right tabular-nums font-semibold text-slate-700` }, String(e.rowNumber)),
                  h('td', { class: `${cell} text-center text-slate-500` }, !e.column || e.column === 'ALL' ? '—' : e.column),
                  h('td', { class: `${cell} text-slate-500 break-all` }, showValue(e.value)),
                  h('td', { class: `${cell} text-slate-800` }, e.message),
                ]),
              ),
            ),
          ]),
        ]),
        p.errors.length > LIMIT
          ? h('p', { class: 'px-3 py-2 text-[11px] text-slate-500 bg-slate-50 border-t border-slate-100' }, `Hiển thị ${LIMIT}/${p.errors.length} lỗi. Tải danh sách lỗi để xem đầy đủ.`)
          : null,
      ])
  },
})
</script>
