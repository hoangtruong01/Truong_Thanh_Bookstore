<template>
  <div class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4">
    <div
      class="bg-white border border-slate-200 rounded-3xl shadow-xl w-full max-w-6xl h-[92vh] flex flex-col"
      role="dialog"
      aria-modal="true"
      aria-labelledby="send-modal-title"
    >
      <div class="flex items-center justify-between gap-3 border-b border-slate-100 px-6 py-4">
        <h3 id="send-modal-title" class="text-base font-bold text-slate-900">
          <template v-if="phase === 'result'">Kết quả gửi nhắc nợ<template v-if="result"> · {{ result.code }}</template></template>
          <template v-else>Xem trước thông báo nhắc nợ · {{ customerIds.length }} khách</template>
        </h3>
        <button type="button" class="btn-s" :disabled="sending" @click="emit('close')">Đóng</button>
      </div>

      <!-- ─── PREVIEW PHASE ─── -->
      <template v-if="phase === 'preview'">
        <div v-if="loading" class="flex-1 p-6 grid grid-cols-[240px_1fr] gap-4 animate-pulse">
          <div class="space-y-2"><div v-for="n in 4" :key="n" class="h-10 bg-slate-100 rounded-xl"></div></div>
          <div class="bg-slate-100 rounded-2xl"></div>
        </div>
        <div v-else-if="loadError" class="flex-1 p-6 text-sm space-y-3">
          <p class="font-bold text-rose-700">Không tạo được bản xem trước.</p>
          <p class="text-xs text-slate-500">{{ loadError }}</p>
          <button type="button" class="btn-s" @click="loadPreview">Thử lại</button>
        </div>
        <div v-else-if="items.length === 0" class="flex-1 p-6 text-sm text-slate-500">Không còn khách nào trong đợt gửi.</div>

        <div v-else class="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[260px_1fr]">
          <!-- Left list -->
          <div class="border-b md:border-b-0 md:border-r border-slate-100 overflow-auto p-3 space-y-1 text-xs">
            <div
              v-for="it in items"
              :key="it.customerId"
              class="flex items-stretch gap-1 rounded-xl"
              :class="activeId === it.customerId ? 'bg-blue-50' : 'hover:bg-slate-50'"
            >
              <button
                type="button"
                class="flex-1 text-left px-3 py-2 flex items-center justify-between gap-2"
                :aria-current="activeId === it.customerId"
                :data-customer="it.customerId"
                @click="activeId = it.customerId"
              >
                <span class="min-w-0">
                  <span class="block font-bold truncate" :class="it.canSend ? 'text-slate-800' : 'text-slate-400'">{{ it.customerName }}</span>
                  <span v-if="!it.canSend" class="inline-block mt-0.5 px-1.5 py-0.5 rounded border text-[10px] font-bold bg-slate-50 text-slate-500 border-slate-200">
                    {{ blockReasonLabel(it.blockReason, cooldownDays) }} · không gửi
                  </span>
                  <span v-else class="block text-slate-400 tabular-nums">{{ formatAmount(it.totalRemaining) }} đ</span>
                </span>
                <span v-if="it.canSend" :class="seen.has(it.customerId) ? 'text-emerald-600 font-bold' : 'text-slate-300'" :aria-label="seen.has(it.customerId) ? 'Đã xem' : 'Chưa xem'">
                  {{ seen.has(it.customerId) ? '✓' : '○' }}
                </span>
              </button>
              <button
                type="button"
                class="px-2 text-slate-300 hover:text-rose-600"
                :title="`Bỏ ${it.customerName} khỏi đợt gửi`"
                :aria-label="`Bỏ ${it.customerName} khỏi đợt gửi`"
                :data-remove="it.customerId"
                @click="removeCustomer(it.customerId)"
              >
                ×
              </button>
            </div>
            <p class="text-[11px] text-slate-400 pt-2">✓ đã xem · bấm × để bỏ khách khỏi đợt gửi</p>
          </div>

          <!-- Right: email -->
          <div class="min-h-0 overflow-auto p-4 space-y-3 text-xs">
            <div v-if="changedNotice" class="bg-amber-50 border border-amber-200 text-amber-800 rounded-xl px-3 py-2 font-semibold" role="alert" data-test="changed-notice">
              {{ changedNotice }}
            </div>
            <div class="bg-blue-50 border border-blue-100 text-blue-800 rounded-xl px-3 py-2">
              Số liệu lấy lúc {{ formatClock(preview?.generatedAt) }}. Khi gửi, hệ thống tính lại: khách đã trả hết sẽ tự bỏ qua, số tiền đổi thì yêu cầu xem trước lại.
            </div>
            <template v-if="active">
              <div v-if="!active.canSend" class="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-600 font-semibold">
                Khách này không được gửi trong đợt này: {{ blockReasonLabel(active.blockReason, cooldownDays) }}.
              </div>
              <div class="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 leading-relaxed">
                <b>Đến:</b> {{ active.email || '—' }}
                <template v-if="active.cc?.length"> · <b>CC:</b> {{ active.cc.join(', ') }}</template>
                <br />
                <b>Tiêu đề:</b> {{ active.subject }}
              </div>
              <iframe
                :key="active.customerId"
                sandbox=""
                :srcdoc="active.html"
                :title="`Nội dung email gửi ${active.customerName}`"
                class="w-full h-[56vh] border border-slate-200 rounded-xl bg-white"
              ></iframe>
            </template>
          </div>
        </div>

        <div class="border-t border-slate-100 px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div class="space-y-1">
            <label class="flex items-center gap-2 font-semibold" :class="allSeen ? 'text-slate-700' : 'text-slate-400'">
              <input v-model="acknowledged" type="checkbox" :disabled="!allSeen || sendable.length === 0" data-test="ack" />
              Tôi đã xem nội dung và số tiền của {{ sendable.length }} thông báo
            </label>
            <p v-if="!allSeen && sendable.length" class="text-slate-400">Hãy mở từng khách ở danh sách bên trái ({{ seenCount }}/{{ sendable.length }} đã xem).</p>
            <p v-if="!emailConfigured" class="text-amber-700 font-semibold">Chưa cấu hình máy chủ gửi email — chưa thể gửi.</p>
            <div v-if="sendError" class="text-rose-600 font-semibold" role="alert" data-test="send-error">
              {{ sendError }}
              <ul v-if="sendSkipped.length" class="font-normal list-disc pl-4">
                <li v-for="s in sendSkipped" :key="s.customerId">{{ nameOf(s.customerId) }}: {{ blockReasonLabel(s.reason, cooldownDays) }}</li>
              </ul>
            </div>
          </div>
          <button type="button" class="btn-p" :disabled="!canConfirm" data-test="confirm" @click="openConfirm">Xác nhận gửi</button>
        </div>
      </template>

      <!-- ─── RESULT PHASE ─── -->
      <div v-else-if="result" class="flex-1 overflow-auto p-6 space-y-4 text-xs">
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div class="kpi"><span>Đã gửi</span><b class="text-emerald-600">{{ counts.SENT }}</b></div>
          <div class="kpi"><span>Đang chờ gửi</span><b class="text-amber-600">{{ counts.QUEUED }}</b></div>
          <div class="kpi"><span>Gửi lỗi</span><b class="text-rose-600">{{ counts.FAILED }}</b></div>
          <div class="kpi"><span>Bỏ qua</span><b class="text-slate-700">{{ result.skipped.length }}</b></div>
        </div>
        <p class="text-slate-500">
          “Đã gửi” nghĩa là máy chủ email đã nhận thư; hệ thống không xác nhận được khách đã đọc.
          <span v-if="pollingActive" class="ml-1 text-blue-600 font-semibold">Đang cập nhật trạng thái…</span>
          <span v-else-if="timedOut" class="ml-1 text-amber-600 font-semibold">Một số thư vẫn đang chờ; xem lại sau ở lịch sử nhắc nợ.</span>
        </p>
        <table class="w-full text-left border-collapse">
          <thead>
            <tr class="bg-slate-50 border-b border-slate-200 text-slate-400 font-bold uppercase text-[10px]">
              <th class="py-2 px-3">Khách hàng</th>
              <th class="py-2 px-3 text-right">Số tiền nhắc</th>
              <th class="py-2 px-3">Trạng thái</th>
              <th class="py-2 px-3"></th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr v-for="row in resultRows" :key="row.itemId">
              <td class="py-2 px-3 font-bold text-slate-800">
                {{ row.customerName }}
                <span v-if="row.lastError" class="block font-normal text-rose-600">{{ row.lastError }}</span>
              </td>
              <td class="py-2 px-3 text-right tabular-nums">{{ formatAmount(row.totalRemaining) }}</td>
              <td class="py-2 px-3">
                <span class="inline-block px-2 py-0.5 rounded-md border text-[11px] font-bold" :class="itemStatusMeta(row.status).cls">{{ itemStatusMeta(row.status).label }}</span>
              </td>
              <td class="py-2 px-3 text-right">
                <button
                  v-if="row.status === 'FAILED'"
                  type="button"
                  class="btn-s"
                  :disabled="isKeySubmitting(row.itemId)"
                  :data-retry="row.itemId"
                  @click="retry(row.itemId)"
                >
                  {{ isKeySubmitting(row.itemId) ? 'Đang gửi lại…' : 'Gửi lại' }}
                </button>
              </td>
            </tr>
            <tr v-for="s in result.skipped" :key="`skip-${s.customerId}`" class="text-slate-500">
              <td class="py-2 px-3">{{ nameOf(s.customerId) }}</td>
              <td class="py-2 px-3"></td>
              <td class="py-2 px-3" colspan="2">Bỏ qua: {{ blockReasonLabel(s.reason, cooldownDays) }}</td>
            </tr>
          </tbody>
        </table>
        <p v-if="retryError" class="text-rose-600 font-semibold" role="alert">{{ retryError }}</p>
      </div>
    </div>

    <ConfirmModal
      :is-open="confirmOpen"
      variant="primary"
      :title="`Gửi ${sendable.length} thông báo nhắc nợ?`"
      :message="`Tổng số tiền nhắc: ${formatCurrency(sendTotal)}. Email gửi đi không thu hồi được.`"
      confirm-text="Gửi nhắc nợ"
      cancel-text="Hủy"
      :loading="sending"
      @confirm="send"
      @cancel="confirmOpen = false"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useToast } from 'vue-toastification'
import ConfirmModal from '@/components/ConfirmModal.vue'
import {
  apiErrorMessage,
  apiErrorStatus,
  changedCustomerIds,
  debtReminderService,
  skippedFromError,
} from '@/services/debt-reminder.service'
import { generateIdempotencyKey } from '@/utils/base64'
import { formatCurrency } from '@/utils/helpers'
import { useBatchPolling } from '@/composables/useBatchPolling'
import { useKeyedDoubleSubmit } from '@/composables/useDoubleSubmit'
import { blockReasonLabel, formatAmount, formatClock, itemStatusMeta } from './debtReminderUi'
import type { BatchDetail, PreviewItem, PreviewResponse, ReminderItemStatus, SendResponse } from '@/types/debt-reminder'

const props = defineProps<{
  initialCustomerIds: string[]
  emailConfigured: boolean
  cooldownDays?: number | null
}>()
const emit = defineEmits<{
  (e: 'close'): void
  (e: 'remove', customerId: string): void
  /** Debtor table should be refreshed (after send / status changes). */
  (e: 'refresh'): void
}>()

const toast = useToast()

const phase = ref<'preview' | 'result'>('preview')
const customerIds = ref<string[]>([...props.initialCustomerIds])
const loading = ref(false)
const loadError = ref('')
const preview = ref<PreviewResponse | null>(null)
const activeId = ref<string | null>(null)
const seen = reactive(new Set<string>())
const acknowledged = ref(false)
const changedNotice = ref('')

const items = computed<PreviewItem[]>(() => (preview.value?.items ?? []).filter((i) => customerIds.value.includes(i.customerId)))
const active = computed(() => items.value.find((i) => i.customerId === activeId.value) ?? null)
const sendable = computed(() => items.value.filter((i) => i.canSend))
const seenCount = computed(() => sendable.value.filter((i) => seen.has(i.customerId)).length)
const allSeen = computed(() => sendable.value.length > 0 && seenCount.value === sendable.value.length)
const sendTotal = computed(() => sendable.value.reduce((sum, i) => sum + (Number(i.totalRemaining) || 0), 0))

// An email counts as seen once it has been displayed on the right side.
watch(active, (it) => {
  if (it && it.canSend) seen.add(it.customerId)
})
watch(allSeen, (v) => {
  if (!v) acknowledged.value = false
})

async function loadPreview() {
  if (customerIds.value.length === 0) return
  loading.value = true
  loadError.value = ''
  seen.clear()
  acknowledged.value = false
  try {
    preview.value = await debtReminderService.preview([...customerIds.value])
    const first = items.value.find((i) => i.canSend) ?? items.value[0]
    activeId.value = first?.customerId ?? null
  } catch (err) {
    loadError.value = apiErrorMessage(err, 'Vui lòng thử lại.')
  } finally {
    loading.value = false
  }
}
void loadPreview()

function removeCustomer(id: string) {
  customerIds.value = customerIds.value.filter((c) => c !== id)
  seen.delete(id)
  emit('remove', id)
  if (activeId.value === id) {
    activeId.value = (items.value.find((i) => i.canSend) ?? items.value[0])?.customerId ?? null
  }
}

function nameOf(customerId: string): string {
  return preview.value?.items.find((i) => i.customerId === customerId)?.customerName ?? customerId
}

// ─── Confirm + send ───
const confirmOpen = ref(false)
const sending = ref(false)
const sendError = ref('')
const sendSkipped = ref<{ customerId: string; reason: string }[]>([])
let idempotencyKey: string | null = null
let keySignature = ''

const canConfirm = computed(
  () => props.emailConfigured && !loading.value && sendable.value.length > 0 && allSeen.value && acknowledged.value && !sending.value,
)

function currentSignature(): string {
  return sendable.value
    .map((i) => `${i.customerId}:${i.fingerprint}`)
    .sort()
    .join('|')
}

function openConfirm() {
  if (!canConfirm.value) return
  // One key per reviewed snapshot: reopening the dialog or retrying after a network
  // error reuses it, so the server can de-duplicate; a new preview gets a new key.
  const sig = currentSignature()
  if (!idempotencyKey || sig !== keySignature) {
    idempotencyKey = generateIdempotencyKey('drs')
    keySignature = sig
  }
  sendError.value = ''
  sendSkipped.value = []
  confirmOpen.value = true
}

const result = ref<SendResponse | null>(null)
const statusById = reactive<Record<string, { status: ReminderItemStatus; lastError: string | null }>>({})

async function send() {
  if (sending.value || !idempotencyKey) return
  sending.value = true
  sendError.value = ''
  sendSkipped.value = []
  const list = sendable.value
  const fingerprints: Record<string, string> = {}
  for (const i of list) fingerprints[i.customerId] = i.fingerprint
  try {
    const res = await debtReminderService.send({
      customerIds: list.map((i) => i.customerId),
      fingerprints,
      idempotencyKey,
      confirmed: true,
    })
    confirmOpen.value = false
    result.value = { ...res, items: res.items || [], skipped: res.skipped || [] }
    for (const it of result.value.items) statusById[it.itemId] = { status: it.status, lastError: null }
    phase.value = 'result'
    emit('refresh')
    if (result.value.items.some((i) => i.status === 'QUEUED')) polling.start(res.batchId)
  } catch (err) {
    confirmOpen.value = false
    // A changed-preview 409 carries `changed: [customerId]` (its body has no statusCode).
    const changed = changedCustomerIds(err)
    const skipped = skippedFromError(err)
    if (changed.length) {
      const names = changed.map(nameOf)
      changedNotice.value = `Số liệu công nợ của ${names.length} khách đã thay đổi (${names.join(', ')}). Đã tạo lại bản xem trước, vui lòng xem lại trước khi gửi.`
      idempotencyKey = null
      keySignature = ''
      await loadPreview()
    } else if (skipped.length) {
      // 400: nobody in the selection can be sent.
      sendSkipped.value = skipped
      sendError.value = apiErrorMessage(err, 'Không có khách nào gửi được trong đợt này.')
    } else {
      // Keep the key: retrying the same reviewed batch must not create a duplicate.
      sendError.value = apiErrorMessage(err, 'Không gửi được. Vui lòng thử lại.')
    }
  } finally {
    sending.value = false
  }
}

// ─── Result + polling + retry ───
function applyBatch(batch: BatchDetail) {
  for (const it of batch.items || []) statusById[it._id] = { status: it.status, lastError: it.lastError ?? null }
}
const polling = useBatchPolling({
  onUpdate: applyBatch,
  onSettled: () => emit('refresh'),
})
const pollingActive = polling.polling
const timedOut = polling.timedOut

const resultRows = computed(() =>
  (result.value?.items ?? []).map((it) => ({
    ...it,
    status: statusById[it.itemId]?.status ?? it.status,
    lastError: statusById[it.itemId]?.status === 'FAILED' ? statusById[it.itemId]?.lastError : null,
  })),
)
const counts = computed(() => {
  const c: Record<ReminderItemStatus, number> = { QUEUED: 0, SENT: 0, FAILED: 0 }
  for (const r of resultRows.value) c[r.status] = (c[r.status] ?? 0) + 1
  return c
})

const { isKeySubmitting, runKeyProtected } = useKeyedDoubleSubmit(500)
const retryError = ref('')

async function retry(itemId: string) {
  if (!result.value) return
  const batchId = result.value.batchId
  await runKeyProtected(itemId, async () => {
    retryError.value = ''
    try {
      const item = await debtReminderService.retryItem(batchId, itemId)
      statusById[itemId] = { status: item?.status ?? 'QUEUED', lastError: null }
      toast.info('Đã đưa thư vào hàng chờ gửi lại.')
      polling.restart(batchId)
    } catch (err) {
      retryError.value =
        apiErrorStatus(err) === 409
          ? 'Chưa thể gửi lại thư này: hệ thống vẫn đang tự thử lại hoặc thư đã được gửi.'
          : apiErrorMessage(err, 'Không gửi lại được. Vui lòng thử lại.')
    }
  })
}

defineExpose({ seen, acknowledged, openConfirm, send, items, activeId, customerIds })
</script>

<style scoped>
.kpi {
  border: 1px solid #e2e8f0;
  border-radius: 1rem;
  padding: 0.75rem 1rem;
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}
.kpi span {
  color: #64748b;
}
.kpi b {
  font-size: 1.25rem;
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
.btn-p {
  padding: 0.5rem 1.25rem;
  border-radius: 0.75rem;
  background: #2563eb;
  color: #fff;
  font-weight: 700;
  font-size: 0.75rem;
  cursor: pointer;
}
.btn-p:hover:not(:disabled) {
  background: #1d4ed8;
}
.btn-s:disabled,
.btn-p:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
</style>
