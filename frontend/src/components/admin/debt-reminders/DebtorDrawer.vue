<template>
  <div class="fixed inset-0 z-40 flex justify-end bg-slate-900/30" @click.self="emit('close')" @keydown.esc="emit('close')">
    <aside
      class="w-full max-w-[640px] h-full bg-white border-l border-slate-200 shadow-xl flex flex-col"
      role="dialog"
      aria-modal="true"
      aria-labelledby="debtor-drawer-title"
    >
      <!-- Loading / error -->
      <div v-if="loading" class="p-6 space-y-3 animate-pulse">
        <div class="h-6 w-1/2 bg-slate-100 rounded"></div>
        <div v-for="n in 4" :key="n" class="h-12 bg-slate-100 rounded-2xl"></div>
      </div>
      <div v-else-if="error" class="p-6 text-sm space-y-3">
        <div class="flex justify-between items-start gap-2">
          <p id="debtor-drawer-title" class="font-bold text-rose-700">Không tải được công nợ của khách.</p>
          <button type="button" class="btn-s" @click="emit('close')">Đóng</button>
        </div>
        <p class="text-xs text-slate-500">{{ error }}</p>
        <button type="button" class="btn-s" @click="load">Thử lại</button>
      </div>

      <template v-else-if="detail">
        <header class="px-6 pt-5 pb-4 border-b border-slate-100 space-y-1">
          <div class="flex justify-between gap-2 items-start">
            <h3 id="debtor-drawer-title" class="text-base font-extrabold text-slate-900">{{ detail.customer.customerName }}</h3>
            <button type="button" class="btn-s" @click="emit('close')">Đóng</button>
          </div>
          <p class="text-xs text-slate-500">
            {{ customerTypeLabel(detail.customer.customerType) }}
            <template v-if="contact?.contactName"> · Người liên hệ: {{ contact.contactName }}</template>
            <template v-if="detail.customer.phone"> · {{ detail.customer.phone }}</template>
          </p>

          <!-- Contact (read mode) -->
          <div v-if="!editing" class="text-xs text-slate-500">
            <template v-if="contact?.email">
              Email nhận công nợ: <b class="text-slate-800">{{ contact.email }}</b>
              <template v-if="contact.cc?.length"> · CC: {{ contact.cc.join(', ') }}</template>
            </template>
            <span v-else class="inline-block px-2 py-0.5 rounded-md border text-[11px] font-bold bg-rose-50 text-rose-700 border-rose-200">
              Chưa có email nhận công nợ
            </span>
            <template v-if="contact?.address"><br />Địa chỉ: {{ contact.address }}</template>
            <button v-if="canManage" type="button" class="ml-2 text-blue-600 font-bold hover:underline" @click="startEdit">Sửa</button>
          </div>

          <!-- Contact (edit mode) -->
          <form v-else class="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs bg-slate-50 border border-slate-200 rounded-2xl p-3" @submit.prevent="saveContact">
            <div class="sm:col-span-2">
              <label for="ct-billing" class="block font-bold text-slate-700 mb-1">Tên trên thông báo</label>
              <input id="ct-billing" v-model="contactForm.billingName" type="text" class="input" maxlength="200" />
            </div>
            <div>
              <label for="ct-email" class="block font-bold text-slate-700 mb-1">Email nhận công nợ <span class="text-rose-500">*</span></label>
              <input id="ct-email" v-model="contactForm.email" type="email" class="input" :aria-invalid="!!emailError" />
              <p v-if="detail.customer.accountEmail && !contactForm.email" class="text-[11px] text-slate-400 mt-1">
                Email tài khoản: {{ detail.customer.accountEmail }}
                <button type="button" class="text-blue-600 font-bold" @click="contactForm.email = detail.customer.accountEmail || ''">Dùng email này</button>
              </p>
            </div>
            <div>
              <label for="ct-cc" class="block font-bold text-slate-700 mb-1">CC (tối đa {{ MAX_CC }}, cách nhau dấu phẩy)</label>
              <input id="ct-cc" v-model="contactForm.ccText" type="text" class="input" :aria-invalid="!!ccError" />
            </div>
            <div>
              <label for="ct-contact" class="block font-bold text-slate-700 mb-1">Người liên hệ</label>
              <input id="ct-contact" v-model="contactForm.contactName" type="text" class="input" maxlength="120" />
            </div>
            <div>
              <label for="ct-address" class="block font-bold text-slate-700 mb-1">Địa chỉ</label>
              <input id="ct-address" v-model="contactForm.address" type="text" class="input" maxlength="300" />
            </div>
            <p v-if="contactError" class="sm:col-span-2 text-rose-600 font-semibold" role="alert">{{ contactError }}</p>
            <div class="sm:col-span-2 flex justify-end gap-2">
              <button type="button" class="btn-s" :disabled="savingContact" @click="editing = false">Hủy</button>
              <button type="submit" class="btn-p" :disabled="savingContact">{{ savingContact ? 'Đang lưu...' : 'Lưu liên hệ' }}</button>
            </div>
          </form>

          <div class="flex flex-wrap gap-6 pt-2">
            <div>
              <span class="text-xs text-slate-500">Tổng còn nợ</span><br />
              <b class="text-lg text-slate-900">{{ formatCurrency(detail.totals.totalRemaining) }}</b>
            </div>
            <div>
              <span class="text-xs text-slate-500">Quá hạn</span><br />
              <b class="text-lg" :class="detail.totals.totalOverdue > 0 ? 'text-rose-600' : 'text-slate-900'">{{ formatCurrency(detail.totals.totalOverdue) }}</b>
            </div>
          </div>
        </header>

        <div class="flex-1 overflow-auto px-6 py-4 space-y-2 text-xs">
          <p class="text-slate-500">{{ detail.totals.invoiceCount }} hóa đơn còn nợ · bấm để xem các mặt hàng</p>
          <p v-if="detail.invoices.length === 0" class="text-slate-400">Không có hóa đơn còn nợ.</p>
          <details v-for="(inv, idx) in detail.invoices" :key="inv._id" :open="idx === 0" class="border border-slate-200 rounded-xl">
            <summary class="cursor-pointer px-3 py-2 flex items-center justify-between gap-2">
              <span>
                <b class="text-slate-900">{{ inv.invoiceCode }}</b>
                <template v-if="inv.purchasedAt"> · mua {{ formatDay(inv.purchasedAt) }}</template>
                · hạn {{ formatDay(inv.dueDate) }}
                <span class="ml-1 inline-block px-2 py-0.5 rounded-md border text-[11px] font-bold" :class="invoiceBadge(inv).cls">{{ invoiceBadge(inv).label }}</span>
              </span>
              <b class="tabular-nums text-slate-900">{{ formatAmount(inv.remainingAmount) }}</b>
            </summary>
            <div class="px-3 pb-3 space-y-2">
              <table v-if="inv.items && inv.items.length" class="w-full text-left border-collapse">
                <thead>
                  <tr class="text-slate-400 font-bold uppercase text-[10px] border-b border-slate-200">
                    <th class="py-1.5">Mặt hàng</th>
                    <th class="py-1.5 text-right">SL</th>
                    <th class="py-1.5 text-right">Đơn giá</th>
                    <th class="py-1.5 text-right">Thành tiền</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">
                  <tr v-for="(line, li) in inv.items" :key="li">
                    <td class="py-1.5">{{ line.name }}</td>
                    <td class="py-1.5 text-right tabular-nums">{{ formatAmount(line.quantity) }}</td>
                    <td class="py-1.5 text-right tabular-nums">{{ formatAmount(line.unitPrice) }}</td>
                    <td class="py-1.5 text-right tabular-nums">{{ formatAmount(line.lineTotal) }}</td>
                  </tr>
                </tbody>
              </table>
              <p v-else class="text-slate-400">Không có chi tiết mặt hàng cho hóa đơn này.</p>
              <p class="text-slate-500">
                Tổng {{ formatAmount(inv.totalAmount) }} · Đã trả {{ formatAmount(inv.paidAmount) }} ·
                <b class="text-slate-800">Còn nợ {{ formatAmount(inv.remainingAmount) }}</b>
              </p>
              <ul v-if="inv.payments.length" class="space-y-0.5">
                <li v-for="p in inv.payments" :key="p.entryCode" :class="p.reversed ? 'text-slate-400 line-through' : 'text-slate-600'">
                  {{ p.entryCode }} · {{ formatDay(p.collectedAt) }} · {{ formatAmount(p.amount) }}
                  <span v-if="p.reversed" class="no-underline inline-block ml-1 px-1.5 rounded border border-slate-200 text-[10px] font-bold text-slate-500">Đã hoàn đảo</span>
                </li>
              </ul>
              <p v-else class="text-slate-400">Chưa có lần thu.</p>
            </div>
          </details>

          <p class="pt-3 text-[11px] font-extrabold uppercase tracking-wider text-slate-400">Lịch sử nhắc nợ</p>
          <p v-if="detail.reminders.length === 0" class="text-slate-400">Chưa nhắc lần nào.</p>
          <ul v-else class="divide-y divide-slate-100 border border-slate-200 rounded-xl">
            <li v-for="r in detail.reminders" :key="r.itemId" class="px-3 py-2 flex flex-wrap items-center justify-between gap-2">
              <span>
                <b class="text-slate-800">{{ r.batchCode }}</b> · {{ formatDateTime(r.sentAt || r.createdAt) }} · {{ r.createdByName }}
                <span class="text-slate-400">· {{ formatAmount(r.totalRemaining) }} đ</span>
              </span>
              <span class="inline-block px-2 py-0.5 rounded-md border text-[11px] font-bold" :class="itemStatusMeta(r.status).cls">{{ itemStatusMeta(r.status).label }}</span>
            </li>
          </ul>
          <p v-if="detail.reminders.length" class="text-[11px] text-slate-400">
            “Đã gửi” nghĩa là máy chủ email đã nhận thư; hệ thống không xác nhận được khách đã đọc.
          </p>
        </div>

        <footer class="px-6 py-4 border-t border-slate-100 flex flex-wrap items-center justify-end gap-2">
          <span v-if="sendBlockedReason" class="text-xs text-slate-500 mr-auto">{{ sendBlockedReason }}</span>
          <button
            v-if="canManage"
            type="button"
            class="btn-p"
            :disabled="!!sendBlockedReason"
            @click="emit('send', detail.customer.customerId)"
          >
            Gửi nhắc nợ cho khách này
          </button>
        </footer>
      </template>
    </aside>
  </div>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useToast } from 'vue-toastification'
import { apiErrorMessage, apiErrorStatus, debtReminderService } from '@/services/debt-reminder.service'
import { formatCurrency, formatDateTime } from '@/utils/helpers'
import { useSubmitLock } from '@/composables/useSubmitLock'
import {
  MAX_CC,
  blockReasonLabel,
  customerTypeLabel,
  dueBadge,
  formatAmount,
  formatDay,
  isValidEmail,
  itemStatusMeta,
  parseEmailList,
  validateEmailList,
} from './debtReminderUi'
import type { Debtor, DebtorDetail, DebtorInvoice } from '@/types/debt-reminder'

const props = defineProps<{
  customerId: string
  /** Row from the table (for canSend / blockReason / cooldown). */
  row?: Debtor | null
  canManage: boolean
  /** Non-empty when sending is globally unavailable (no SMTP / no saved template). */
  sendDisabledReason?: string
  cooldownDays?: number | null
}>()
const emit = defineEmits<{
  (e: 'close'): void
  (e: 'send', customerId: string): void
  (e: 'contact-updated', customerId: string): void
}>()

const toast = useToast()
const loading = ref(true)
const error = ref('')
const detail = ref<DebtorDetail | null>(null)
const contact = computed(() => detail.value?.customer.contact ?? null)

async function load() {
  loading.value = true
  error.value = ''
  try {
    detail.value = await debtReminderService.getDebtor(props.customerId)
  } catch (err) {
    error.value = apiErrorMessage(err, 'Vui lòng thử lại.')
  } finally {
    loading.value = false
  }
}
watch(() => props.customerId, load, { immediate: true })

function invoiceBadge(inv: DebtorInvoice) {
  return dueBadge(inv.overdueDays, inv.dueDate)
}

const sendBlockedReason = computed(() => {
  if (props.sendDisabledReason) return `${props.sendDisabledReason}.`
  if (!contact.value?.email) return blockReasonLabel('NO_EMAIL')
  if (props.row && !props.row.canSend) return blockReasonLabel(props.row.blockReason, props.cooldownDays)
  if (detail.value && detail.value.totals.totalRemaining <= 0) return blockReasonLabel('PAID')
  return ''
})

// ─── Contact edit ───
const editing = ref(false)
const contactForm = reactive({ billingName: '', email: '', ccText: '', contactName: '', address: '' })
const contactError = ref('')
const { isSubmitting: savingContact, withSubmitLock } = useSubmitLock()

const emailError = computed(() => (contactForm.email && !isValidEmail(contactForm.email) ? 'Email không hợp lệ.' : ''))
const ccError = computed(() => validateEmailList(parseEmailList(contactForm.ccText), MAX_CC))

function startEdit() {
  const c = contact.value
  contactForm.billingName = c?.billingName || detail.value?.customer.customerName || ''
  contactForm.email = c?.email || ''
  contactForm.ccText = (c?.cc || []).join(', ')
  contactForm.contactName = c?.contactName || ''
  contactForm.address = c?.address || ''
  contactError.value = ''
  editing.value = true
}

async function saveContact() {
  if (!detail.value) return
  await withSubmitLock(async () => {
    contactError.value = ''
    if (!contactForm.email.trim()) {
      contactError.value = 'Vui lòng nhập email nhận công nợ.'
      return
    }
    if (emailError.value) {
      contactError.value = emailError.value
      return
    }
    if (ccError.value) {
      contactError.value = `CC: ${ccError.value}`
      return
    }
    try {
      const saved = await debtReminderService.updateContact(props.customerId, {
        billingName: contactForm.billingName.trim(),
        email: contactForm.email.trim(),
        cc: parseEmailList(contactForm.ccText),
        contactName: contactForm.contactName.trim(),
        address: contactForm.address.trim(),
        ...(typeof contact.value?.revision === 'number' ? { expectedRevision: contact.value.revision } : {}),
      })
      if (detail.value) detail.value.customer.contact = saved
      editing.value = false
      toast.success('Đã cập nhật liên hệ nhận công nợ.')
      emit('contact-updated', props.customerId)
    } catch (err) {
      if (apiErrorStatus(err) === 409) {
        contactError.value = 'Liên hệ vừa được người khác cập nhật. Đã tải lại thông tin mới nhất, vui lòng kiểm tra rồi sửa lại.'
        editing.value = false
        await load()
      } else {
        contactError.value = apiErrorMessage(err, 'Không lưu được liên hệ.')
      }
    }
  })
}
</script>

<style scoped>
.input {
  width: 100%;
  border: 1px solid #e2e8f0;
  border-radius: 0.75rem;
  padding: 0.45rem 0.75rem;
  background: #fff;
}
.input:focus {
  outline: none;
  border-color: #3b82f6;
}
.input[aria-invalid='true'] {
  border-color: #fda4af;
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
  padding: 0.5rem 1.1rem;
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
