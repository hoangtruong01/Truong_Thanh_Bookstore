<template>
  <div class="space-y-6">
    <!-- Header -->
    <div class="bg-white border border-slate-200 rounded-3xl p-6 shadow-xs">
      <p class="text-xs text-slate-500 font-medium">Cài đặt › Mẫu thông báo</p>
      <h2 class="text-lg font-extrabold text-slate-900">Mẫu thông báo nhắc nợ</h2>
      <p class="text-xs text-slate-500 font-medium italic">
        Cấu hình mẫu email nhắc nợ gửi đến khách sỉ (trường học, công ty, nhà máy…). Chèn biến để tự điền thông tin từng khách khi gửi.
      </p>
    </div>

    <div v-if="loading" class="bg-white border border-slate-200 rounded-3xl p-6 space-y-3 animate-pulse">
      <div v-for="n in 4" :key="n" class="h-12 bg-slate-100 rounded-2xl w-full"></div>
    </div>

    <div v-else-if="loadError" class="bg-white border border-rose-200 rounded-3xl p-6 text-sm">
      <p class="font-bold text-rose-700">Không tải được mẫu thông báo.</p>
      <p class="text-xs text-slate-500 mt-1">{{ loadError }}</p>
      <button type="button" class="mt-3 px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50" @click="load">Thử lại</button>
    </div>

    <template v-else>
      <div
        v-if="!emailConfigured"
        class="bg-amber-50 border border-amber-200 text-amber-800 rounded-2xl px-4 py-3 text-xs font-semibold"
        role="status"
      >
        Hệ thống chưa cấu hình máy chủ gửi email. Vẫn có thể soạn và lưu mẫu, nhưng chưa gửi được thông báo nhắc nợ.
      </div>
      <div
        v-if="!canEditTemplate"
        class="bg-slate-50 border border-slate-200 text-slate-600 rounded-2xl px-4 py-3 text-xs font-semibold"
        role="status"
      >
        Bạn đang xem ở chế độ chỉ đọc. Chỉ Quản trị viên được sửa mẫu thông báo.
      </div>

      <div class="bg-white border border-slate-200 rounded-3xl p-6 shadow-xs">
        <div class="grid grid-cols-1 lg:grid-cols-[1fr_300px] gap-6">
          <!-- Left: subject + body -->
          <div class="space-y-4 min-w-0">
            <div>
              <label for="tpl-type" class="block text-xs font-bold text-slate-700 mb-1">Loại mẫu</label>
              <select id="tpl-type" disabled class="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm bg-slate-50 text-slate-600">
                <option>Nhắc nợ khách sỉ (DEBT_REMINDER)</option>
              </select>
            </div>
            <div>
              <label for="tpl-subject" class="block text-xs font-bold text-slate-700 mb-1">Tiêu đề</label>
              <input
                id="tpl-subject"
                ref="subjectEl"
                v-model="form.subject"
                type="text"
                maxlength="300"
                :disabled="!canEditTemplate"
                class="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
                @focus="lastFocus = 'subject'"
              />
            </div>
            <div>
              <span class="block text-xs font-bold text-slate-700 mb-1">Nội dung thông báo</span>
              <EmailHtmlEditor ref="editorRef" v-model="form.bodyHtml" :disabled="!canEditTemplate" @focusin="lastFocus = 'body'" />
            </div>
          </div>

          <!-- Right: variables + settings -->
          <div class="space-y-4">
            <div>
              <p class="text-xs font-bold text-slate-700 mb-1">
                Biến có thể chèn <span class="font-normal text-slate-500">(bấm để chèn)</span>
              </p>
              <div class="border border-slate-200 rounded-xl max-h-[420px] overflow-auto">
                <template v-for="grp in variableGroups" :key="grp.group">
                  <p class="px-3 pt-3 pb-1 text-[11px] font-extrabold uppercase tracking-wider text-slate-400">{{ grp.group }}</p>
                  <button
                    v-for="v in grp.items"
                    :key="v.name"
                    type="button"
                    class="w-full text-left px-3 py-1.5 hover:bg-blue-50 focus-visible:bg-blue-50 focus:outline-none flex items-center justify-between gap-2 disabled:cursor-not-allowed disabled:hover:bg-transparent"
                    :disabled="!canEditTemplate"
                    :data-variable="v.name"
                    :title="`Chèn {:${v.name}:}`"
                    @mousedown.prevent
                    @click="insertVariable(v.name)"
                  >
                    <code class="text-[11.5px] text-blue-700 font-semibold break-all">{:{{ v.name }}:}</code>
                    <small class="text-[11px] text-slate-500 text-right shrink-0">{{ v.label }}</small>
                  </button>
                </template>
                <p v-if="variableGroups.length === 0" class="p-3 text-xs text-slate-400">Chưa có danh sách biến.</p>
              </div>
            </div>

            <div>
              <label for="tpl-pay-before" class="block text-xs font-bold text-slate-700 mb-1">Hạn đề nghị thanh toán (số ngày sau ngày gửi)</label>
              <input
                id="tpl-pay-before"
                v-model.number="form.payBeforeDays"
                type="number"
                min="1"
                max="90"
                :disabled="!canEditTemplate"
                class="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label for="tpl-cc" class="block text-xs font-bold text-slate-700 mb-1">CC nội bộ (không bắt buộc, tối đa {{ MAX_CC }})</label>
              <input
                id="tpl-cc"
                v-model="form.internalCcText"
                type="text"
                placeholder="ketoan@… , quanly@…"
                :disabled="!canEditTemplate"
                class="w-full border rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
                :class="ccError ? 'border-rose-300' : 'border-slate-200'"
                :aria-invalid="!!ccError"
                aria-describedby="tpl-cc-hint"
              />
              <p id="tpl-cc-hint" class="text-[11px] mt-1" :class="ccError ? 'text-rose-600 font-semibold' : 'text-slate-400'">
                {{ ccError || 'Ngăn cách bằng dấu phẩy.' }}
              </p>
            </div>
            <div>
              <label for="tpl-cooldown" class="block text-xs font-bold text-slate-700 mb-1">Không nhắc lại cùng khách trong (ngày)</label>
              <input
                id="tpl-cooldown"
                v-model.number="form.cooldownDays"
                type="number"
                min="0"
                max="30"
                :disabled="!canEditTemplate"
                class="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>
        </div>

        <!-- Errors -->
        <div v-if="formErrors.length || saveError" class="mt-4 bg-rose-50 border border-rose-200 rounded-2xl px-4 py-3 text-xs text-rose-700 space-y-1" role="alert">
          <p v-for="e in formErrors" :key="e">{{ e }}</p>
          <p v-if="saveError" class="font-semibold">{{ saveError }}</p>
          <p v-if="unknownVars.length" class="font-semibold">
            Biến không tồn tại: <code v-for="v in unknownVars" :key="v" class="mr-2">{:{{ v }}:}</code>
          </p>
          <button
            v-if="staleVersion"
            type="button"
            class="mt-1 px-3 py-1.5 rounded-lg bg-white border border-rose-200 font-bold text-rose-700 hover:bg-rose-100"
            @click="reloadLatest"
          >
            Tải lại mẫu mới nhất
          </button>
        </div>

        <!-- Footer bar -->
        <div class="mt-6 pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <span class="text-xs text-slate-500">
            <template v-if="version !== undefined">
              Phiên bản {{ version }}<template v-if="updatedAt"> · sửa lần cuối {{ formatDateTime(updatedAt) }}</template><template v-if="updatedByName"> · {{ updatedByName }}</template>
            </template>
            <template v-else>Chưa lưu mẫu riêng — đang dùng mẫu mặc định.</template>
            <span v-if="dirty" class="ml-2 font-bold text-amber-600">· Có thay đổi chưa lưu</span>
          </span>
          <div class="flex flex-wrap gap-2 justify-end">
            <template v-if="canEditTemplate">
              <button type="button" class="btn-secondary" :disabled="!dirty || saving" @click="discardChanges">Hủy</button>
              <button type="button" class="btn-secondary" :disabled="saving" @click="restoreDefault">Khôi phục mẫu mặc định</button>
              <button type="button" class="btn-secondary" :disabled="saving" @click="openPreview">Xem thử</button>
              <button type="button" class="btn-primary" :disabled="saving" @click="save">{{ saving ? 'Đang lưu...' : 'Lưu' }}</button>
            </template>
          </div>
        </div>
      </div>
    </template>

    <!-- Preview modal -->
    <div
      v-if="previewOpen"
      class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tpl-preview-title"
      @keydown.esc="previewOpen = false"
    >
      <div class="bg-white border border-slate-200 rounded-3xl shadow-xl w-full max-w-4xl max-h-[92vh] flex flex-col">
        <div class="flex items-center justify-between gap-3 border-b border-slate-100 px-6 py-4">
          <h3 id="tpl-preview-title" class="text-base font-bold text-slate-900">Xem thử mẫu thông báo</h3>
          <button type="button" class="btn-secondary" @click="previewOpen = false">Đóng</button>
        </div>
        <div class="px-6 py-3 border-b border-slate-100 flex flex-wrap items-center gap-2 text-xs">
          <label for="tpl-preview-customer" class="font-bold text-slate-700">Xem thử với khách</label>
          <select
            id="tpl-preview-customer"
            v-model="previewCustomerId"
            class="border border-slate-200 rounded-xl px-3 py-1.5 min-w-[240px]"
            @change="runPreview"
          >
            <option value="">Dữ liệu mẫu</option>
            <option v-for="d in previewDebtors" :key="d.customerId" :value="d.customerId">{{ d.customerName }}</option>
          </select>
          <span class="text-slate-400">Xem thử dùng nội dung đang soạn (chưa cần lưu).</span>
        </div>
        <div class="flex-1 overflow-auto p-6 space-y-3">
          <div v-if="previewLoading" class="h-64 bg-slate-100 rounded-2xl animate-pulse"></div>
          <div v-else-if="previewError" class="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-2xl px-4 py-3" role="alert">
            {{ previewError }}
          </div>
          <template v-else-if="previewResult">
            <div class="text-xs bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
              <b>Tiêu đề:</b> {{ previewResult.subject }}
            </div>
            <iframe
              sandbox=""
              :srcdoc="previewResult.html"
              title="Xem thử nội dung email"
              class="w-full h-[60vh] border border-slate-200 rounded-xl bg-white"
            ></iframe>
          </template>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import { useToast } from 'vue-toastification'
import EmailHtmlEditor from '@/components/admin/debt-reminders/EmailHtmlEditor.vue'
import {
  apiErrorMessage,
  apiErrorStatus,
  buildSaveTemplatePayload,
  debtReminderService,
  unknownVariables,
} from '@/services/debt-reminder.service'
import { utf8ToBase64 } from '@/utils/base64'
import { formatDateTime } from '@/utils/helpers'
import { useSubmitLock } from '@/composables/useSubmitLock'
import { useDebtReminderAccess } from '@/composables/useDebtReminderAccess'
import { MAX_CC, parseEmailList, validateEmailList } from '@/components/admin/debt-reminders/debtReminderUi'
import type { Debtor, DebtReminderTemplate, DebtReminderTemplateFields, RenderedEmail, TemplateVariable } from '@/types/debt-reminder'

const toast = useToast()
const { canEditTemplate } = useDebtReminderAccess()

const loading = ref(true)
const loadError = ref('')
const emailConfigured = ref(true)
const variables = ref<TemplateVariable[]>([])
const defaultTemplate = ref<DebtReminderTemplateFields | null>(null)
const version = ref<number | undefined>(undefined)
const updatedAt = ref<string>('')
const updatedByName = ref<string>('')

const form = reactive({
  subject: '',
  bodyHtml: '',
  payBeforeDays: 7,
  cooldownDays: 3,
  internalCcText: '',
})
const savedSnapshot = ref('')

const editorRef = ref<InstanceType<typeof EmailHtmlEditor> | null>(null)
const subjectEl = ref<HTMLInputElement | null>(null)
const lastFocus = ref<'subject' | 'body'>('body')

const { isSubmitting: saving, withSubmitLock } = useSubmitLock()
const saveError = ref('')
const unknownVars = ref<string[]>([])
const staleVersion = ref(false)

function snapshot(): string {
  return JSON.stringify([form.subject, form.bodyHtml, form.payBeforeDays, form.cooldownDays, parseEmailList(form.internalCcText)])
}
const dirty = computed(() => !loading.value && !loadError.value && snapshot() !== savedSnapshot.value)

function applyFields(f: DebtReminderTemplateFields) {
  form.subject = f.subject ?? ''
  form.bodyHtml = f.bodyHtml ?? ''
  form.payBeforeDays = f.payBeforeDays ?? 7
  form.cooldownDays = f.cooldownDays ?? 0
  form.internalCcText = (f.internalCc || []).join(', ')
}

function applySaved(t: DebtReminderTemplate | null) {
  if (t) {
    applyFields(t)
    version.value = t.version
    updatedAt.value = t.updatedAt || ''
    updatedByName.value = t.updatedByName || ''
  } else if (defaultTemplate.value) {
    applyFields(defaultTemplate.value)
    version.value = undefined
    updatedAt.value = ''
    updatedByName.value = ''
  }
  savedSnapshot.value = snapshot()
}

async function load() {
  loading.value = true
  loadError.value = ''
  try {
    const res = await debtReminderService.getTemplate()
    emailConfigured.value = res.emailConfigured !== false
    variables.value = res.variables || []
    defaultTemplate.value = res.defaultTemplate
    applySaved(res.template)
    staleVersion.value = false
    saveError.value = ''
    unknownVars.value = []
  } catch (err) {
    loadError.value = apiErrorMessage(err, 'Vui lòng thử lại sau.')
  } finally {
    loading.value = false
  }
}

onMounted(load)

const variableGroups = computed(() => {
  const groups = new Map<string, TemplateVariable[]>()
  for (const v of variables.value) {
    const key = v.group || 'Khác'
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(v)
  }
  return Array.from(groups, ([group, items]) => ({ group, items }))
})

const ccList = computed(() => parseEmailList(form.internalCcText))
const ccError = computed(() => validateEmailList(ccList.value, MAX_CC))

/** Unknown {:VAR:} tokens in subject/body (the server checks too). */
function findUnknownVariables(): string[] {
  if (!variables.value.length) return []
  const known = new Set(variables.value.map((v) => v.name))
  const text = `${form.subject}\n${form.bodyHtml}`
  const found = Array.from(text.matchAll(/\{:([A-Za-z0-9_]+):\}/g), (m) => m[1])
  return Array.from(new Set(found.filter((n) => !known.has(n))))
}

const formErrors = computed(() => {
  const errs: string[] = []
  if (!form.subject.trim()) errs.push('Vui lòng nhập tiêu đề.')
  if (!form.bodyHtml.replace(/<[^>]*>/g, '').trim() && !/<img|<table/i.test(form.bodyHtml)) errs.push('Nội dung thông báo đang trống.')
  if (!Number.isInteger(form.payBeforeDays) || form.payBeforeDays < 1 || form.payBeforeDays > 90) errs.push('Hạn đề nghị thanh toán phải từ 1 đến 90 ngày.')
  if (!Number.isInteger(form.cooldownDays) || form.cooldownDays < 0 || form.cooldownDays > 30) errs.push('Số ngày không nhắc lại phải từ 0 đến 30.')
  if (ccError.value) errs.push(`CC nội bộ: ${ccError.value}`)
  return showErrors.value ? errs : []
})
const showErrors = ref(false)

function insertVariable(name: string) {
  if (!canEditTemplate.value) return
  if (lastFocus.value === 'subject' && subjectEl.value) {
    const el = subjectEl.value
    const token = `{:${name}:}`
    const start = el.selectionStart ?? form.subject.length
    const end = el.selectionEnd ?? form.subject.length
    form.subject = form.subject.slice(0, start) + token + form.subject.slice(end)
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(start + token.length, start + token.length)
    })
    return
  }
  editorRef.value?.insertVariable(name)
}

async function save() {
  if (!canEditTemplate.value) return
  await withSubmitLock(async () => {
    saveError.value = ''
    unknownVars.value = []
    staleVersion.value = false
    showErrors.value = true
    if (formErrors.value.length) return
    const localUnknown = findUnknownVariables()
    if (localUnknown.length) {
      unknownVars.value = localUnknown
      saveError.value = 'Mẫu có biến không nằm trong danh sách. Vui lòng sửa trước khi lưu.'
      return
    }
    try {
      const saved = await debtReminderService.saveTemplate(
        buildSaveTemplatePayload({
          subject: form.subject,
          bodyHtml: form.bodyHtml,
          payBeforeDays: form.payBeforeDays,
          cooldownDays: form.cooldownDays,
          internalCc: ccList.value,
          expectedVersion: version.value,
        }),
      )
      applySaved(saved)
      showErrors.value = false
      toast.success(
        `Đã lưu mẫu (phiên bản ${saved.version}). Hệ thống có thể đã lược bỏ phần HTML không an toàn; nội dung đang hiển thị là bản đã lưu.`,
      )
    } catch (err) {
      const status = apiErrorStatus(err)
      if (status === 409) {
        staleVersion.value = true
        saveError.value = 'Mẫu vừa được người khác cập nhật. Hãy tải lại mẫu mới nhất rồi sửa lại (thay đổi chưa lưu của bạn sẽ mất).'
      } else if (status === 400) {
        unknownVars.value = unknownVariables(err)
        saveError.value = apiErrorMessage(err, 'Dữ liệu mẫu không hợp lệ.')
      } else {
        saveError.value = apiErrorMessage(err, 'Không lưu được mẫu. Vui lòng thử lại.')
      }
    }
  })
}

async function reloadLatest() {
  if (dirty.value && !window.confirm('Tải lại sẽ bỏ các thay đổi chưa lưu. Tiếp tục?')) return
  await load()
}

function discardChanges() {
  if (!window.confirm('Bỏ các thay đổi chưa lưu?')) return
  const saved = JSON.parse(savedSnapshot.value) as [string, string, number, number, string[]]
  form.subject = saved[0]
  form.bodyHtml = saved[1]
  form.payBeforeDays = saved[2]
  form.cooldownDays = saved[3]
  form.internalCcText = saved[4].join(', ')
  showErrors.value = false
  saveError.value = ''
  unknownVars.value = []
}

function restoreDefault() {
  if (!defaultTemplate.value) return
  if (!window.confirm('Thay nội dung đang soạn bằng mẫu mặc định? Mẫu chỉ được áp dụng sau khi bấm Lưu.')) return
  applyFields(defaultTemplate.value)
}

// ─── Preview ───
const previewOpen = ref(false)
const previewLoading = ref(false)
const previewError = ref('')
const previewResult = ref<RenderedEmail | null>(null)
const previewCustomerId = ref('')
const previewDebtors = ref<Debtor[]>([])
let previewDebtorsLoaded = false

async function openPreview() {
  previewOpen.value = true
  if (!previewDebtorsLoaded) {
    previewDebtorsLoaded = true
    debtReminderService
      .getDebtors({ page: 1, limit: 50, scope: 'all' })
      .then((res) => (previewDebtors.value = res.data))
      .catch(() => (previewDebtors.value = []))
  }
  await runPreview()
}

async function runPreview() {
  previewLoading.value = true
  previewError.value = ''
  previewResult.value = null
  try {
    previewResult.value = await debtReminderService.previewTemplate({
      subject: form.subject,
      bodyHtmlBase64: utf8ToBase64(form.bodyHtml),
      payBeforeDays: form.payBeforeDays,
      ...(previewCustomerId.value ? { customerId: previewCustomerId.value } : {}),
    })
  } catch (err) {
    const vars = unknownVariables(err)
    previewError.value = apiErrorMessage(err, 'Không tạo được bản xem thử.') + (vars.length ? ` (${vars.map((v) => `{:${v}:}`).join(', ')})` : '')
  } finally {
    previewLoading.value = false
  }
}

// ─── Unsaved changes guard ───
onBeforeRouteLeave(() => {
  if (dirty.value && !window.confirm('Mẫu thông báo có thay đổi chưa lưu. Rời trang?')) return false
  return true
})

function onBeforeUnload(e: BeforeUnloadEvent) {
  if (!dirty.value) return
  e.preventDefault()
  e.returnValue = ''
}
window.addEventListener('beforeunload', onBeforeUnload)
onBeforeUnmount(() => window.removeEventListener('beforeunload', onBeforeUnload))

defineExpose({ form, version, dirty, save, insertVariable, lastFocus })
</script>

<style scoped>
.btn-secondary {
  padding: 0.5rem 1rem;
  border: 1px solid #e2e8f0;
  border-radius: 0.75rem;
  background: #fff;
  color: #475569;
  font-weight: 700;
  font-size: 0.75rem;
  cursor: pointer;
}
.btn-secondary:hover:not(:disabled) {
  background: #f8fafc;
}
.btn-primary {
  padding: 0.5rem 1.25rem;
  border-radius: 0.75rem;
  background: #2563eb;
  color: #fff;
  font-weight: 700;
  font-size: 0.75rem;
  cursor: pointer;
}
.btn-primary:hover:not(:disabled) {
  background: #1d4ed8;
}
.btn-secondary:disabled,
.btn-primary:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
</style>
