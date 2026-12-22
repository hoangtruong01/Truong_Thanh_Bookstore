<template>
  <div class="space-y-4">
    <div v-if="!canManage" class="bg-white border border-slate-200 rounded-3xl p-6 text-sm text-slate-600">
      Bạn cần quyền quản lý tài chính để xem công nợ khách sỉ.
    </div>

    <template v-else>
      <!-- Notices -->
      <div v-if="settingsLoaded && !emailConfigured" class="notice-amber" role="status" data-test="no-smtp">
        Hệ thống chưa cấu hình máy chủ gửi email nên chưa gửi được thông báo nhắc nợ. Vẫn có thể xem công nợ và cập nhật liên hệ.
      </div>
      <div v-if="settingsLoaded && !hasTemplate" class="notice-amber" role="status" data-test="no-template">
        Chưa thiết lập mẫu thông báo nhắc nợ nên chưa gửi được.
        <router-link v-if="canEditTemplate" :to="{ name: 'AdminDebtReminderTemplate' }" class="font-bold underline">
          Mở trang Mẫu thông báo nhắc nợ và bấm Lưu
        </router-link>
        <span v-else>Vui lòng nhờ Quản trị viên thiết lập mẫu.</span>
      </div>

      <!-- KPI cards -->
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div class="kpi"><span>Khách còn nợ</span><b>{{ summary.customerCount }}</b></div>
        <div class="kpi"><span>Tổng còn nợ</span><b>{{ formatCurrency(summary.totalRemaining) }}</b></div>
        <div class="kpi"><span>Đã quá hạn</span><b class="text-rose-600">{{ formatCurrency(summary.totalOverdue) }}</b></div>
        <div class="kpi"><span>Đến hạn trong 7 ngày</span><b class="text-amber-700">{{ formatCurrency(summary.dueIn7Days) }}</b></div>
      </div>

      <!-- Filters -->
      <FilterBar v-model="search" placeholder="Tìm tên trường, công ty, email…" :debounce-ms="350" @search="onSearch">
        <template #filters>
          <select v-model="customerType" aria-label="Loại khách" class="filter-select" @change="reload(1)">
            <option value="">Tất cả loại khách</option>
            <option v-for="o in CUSTOMER_TYPE_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
          </select>
          <select v-model="scope" aria-label="Phạm vi công nợ" class="filter-select" @change="reload(1)">
            <option value="all">Tất cả còn nợ</option>
            <option value="overdue">Có khoản quá hạn</option>
            <option value="due7">Đến hạn trong 7 ngày</option>
          </select>
        </template>
        <template #actions>
          <div class="flex flex-col items-end">
            <button
              type="button"
              class="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-50 disabled:cursor-not-allowed"
              :disabled="!sendingAllowed || selectedCount === 0"
              :title="sendingAllowed ? '' : sendDisabledReason"
              data-test="bulk-send"
              @click="openSend(selectedIds)"
            >
              Gửi nhắc nợ ({{ selectedCount }})
            </button>
            <span class="text-[10px] text-slate-400 mt-0.5">Tối đa {{ MAX_BATCH_SIZE }} khách mỗi đợt</span>
          </div>
        </template>
      </FilterBar>

      <div v-if="loadError" class="notice-rose" role="alert">
        {{ loadError }}
        <button type="button" class="ml-2 underline font-bold" @click="reload()">Thử lại</button>
      </div>

      <div class="flex flex-wrap items-center gap-3 text-xs text-slate-500 px-1">
        <label class="flex items-center gap-2">
          <input type="checkbox" :checked="pageAllSelected" :disabled="selectablePageRows.length === 0" data-test="select-page" @change="togglePage" />
          Chọn tất cả khách gửi được trên trang này
        </label>
        <button v-if="selectedCount" type="button" class="text-blue-600 font-bold" @click="clearSelection">Bỏ chọn ({{ selectedCount }})</button>
      </div>

      <DataTable
        :columns="columns"
        :items="rows"
        :loading="loading"
        row-key="customerId"
        clickable
        pagination
        :current-page="page"
        :page-size="limit"
        :total-items="total"
        empty-text="Không có khách nào còn nợ."
        empty-subtext="Thử đổi bộ lọc hoặc từ khóa tìm kiếm."
        @row-click="openDrawer"
        @page-change="reload"
      >
        <template #cell(select)="{ row }">
          <input
            type="checkbox"
            :checked="isSelected(row.customerId)"
            :disabled="!row.canSend"
            :aria-label="`Chọn ${row.customerName}`"
            :data-select="row.customerId"
            @click.stop
            @change="toggleRow(row)"
          />
        </template>
        <template #cell(customer)="{ row }">
          <p class="font-bold text-slate-900">{{ row.customerName }}</p>
          <p class="text-xs text-slate-400 font-normal">
            {{ customerTypeLabel(row.customerType) }}
            <template v-if="row.email"> · {{ row.email }}</template>
            <span v-if="row.blockReason === 'NO_EMAIL'" class="badge bg-rose-50 text-rose-700 border-rose-200" data-test="reason">{{ blockReasonLabel('NO_EMAIL') }}</span>
          </p>
        </template>
        <template #cell(invoiceCount)="{ row }">
          <span class="tabular-nums">{{ row.invoiceCount }}</span>
        </template>
        <template #cell(totalRemaining)="{ row }">
          <b class="tabular-nums">{{ formatAmount(row.totalRemaining) }}</b>
        </template>
        <template #cell(totalOverdue)="{ row }">
          <span class="tabular-nums" :class="row.totalOverdue > 0 ? 'text-rose-600' : ''">{{ formatAmount(row.totalOverdue) }}</span>
        </template>
        <template #cell(due)="{ row }">
          <span class="badge" :class="dueBadge(row.maxOverdueDays, row.earliestDueDate).cls">{{ dueBadge(row.maxOverdueDays, row.earliestDueDate).label }}</span>
        </template>
        <template #cell(lastReminder)="{ row }">
          <span v-if="!row.lastReminder" class="text-slate-400">Chưa nhắc</span>
          <span v-else class="text-slate-500">
            {{ formatDay(row.lastReminder.sentAt || row.lastReminder.createdAt) }} · {{ row.lastReminder.createdByName }}
            <span class="badge" :class="itemStatusMeta(row.lastReminder.status).cls">{{ itemStatusMeta(row.lastReminder.status).label }}</span>
          </span>
          <span
            v-if="row.blockReason === 'COOLDOWN'"
            class="badge bg-slate-100 text-slate-600 border-slate-200"
            :title="row.cooldownUntil ? `Có thể nhắc lại từ ${formatDateTime(row.cooldownUntil)}` : ''"
            data-test="reason"
          >
            {{ blockReasonLabel('COOLDOWN', cooldownDays) }}
          </span>
        </template>
        <template #cell(actions)>
          <span class="text-blue-600 font-bold">Chi tiết</span>
        </template>
      </DataTable>
    </template>

    <DebtorDrawer
      v-if="drawerCustomerId"
      :customer-id="drawerCustomerId"
      :row="drawerRow"
      :can-manage="canManage"
      :send-disabled-reason="sendDisabledReason"
      :cooldown-days="cooldownDays"
      @close="drawerCustomerId = null"
      @send="sendOne"
      @contact-updated="reload()"
    />

    <ReminderSendModal
      v-if="sendIds"
      :initial-customer-ids="sendIds"
      :email-configured="sendingAllowed"
      :cooldown-days="cooldownDays"
      @close="sendIds = null"
      @remove="deselect"
      @refresh="onSent"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useToast } from 'vue-toastification'
import FilterBar from '@/components/FilterBar.vue'
import DataTable, { type TableColumn } from '@/components/DataTable.vue'
import DebtorDrawer from './DebtorDrawer.vue'
import ReminderSendModal from './ReminderSendModal.vue'
import { apiErrorMessage, debtReminderService } from '@/services/debt-reminder.service'
import { useDebtReminderAccess } from '@/composables/useDebtReminderAccess'
import { formatCurrency, formatDateTime } from '@/utils/helpers'
import {
  CUSTOMER_TYPE_OPTIONS,
  MAX_BATCH_SIZE,
  blockReasonLabel,
  customerTypeLabel,
  dueBadge,
  formatAmount,
  formatDay,
  itemStatusMeta,
} from './debtReminderUi'
import type { Debtor, DebtorScope, DebtorSummary } from '@/types/debt-reminder'

const toast = useToast()
const { canManageDebts: canManage, canEditTemplate } = useDebtReminderAccess()

const columns: TableColumn[] = [
  { key: 'select', label: '', width: '40px' },
  { key: 'customer', label: 'Khách hàng' },
  { key: 'invoiceCount', label: 'Số HĐ nợ', align: 'right' },
  { key: 'totalRemaining', label: 'Tổng còn nợ (đ)', align: 'right' },
  { key: 'totalOverdue', label: 'Quá hạn (đ)', align: 'right' },
  { key: 'due', label: 'Hạn sớm nhất' },
  { key: 'lastReminder', label: 'Nhắc gần nhất' },
  { key: 'actions', label: '' },
]

// ─── Settings (template + SMTP) ───
const settingsLoaded = ref(false)
const emailConfigured = ref(true)
const hasTemplate = ref(true)
const cooldownDays = ref<number | null>(null)

async function loadSettings() {
  try {
    const res = await debtReminderService.getTemplate()
    emailConfigured.value = res.emailConfigured !== false
    hasTemplate.value = !!res.template
    cooldownDays.value = res.template?.cooldownDays ?? res.defaultTemplate?.cooldownDays ?? null
    settingsLoaded.value = true
  } catch {
    // Leave sending enabled; the server still refuses when not configured.
  }
}

const sendingAllowed = computed(() => emailConfigured.value && hasTemplate.value)
const sendDisabledReason = computed(() =>
  !emailConfigured.value ? 'Chưa cấu hình máy chủ gửi email' : !hasTemplate.value ? 'Chưa thiết lập mẫu nhắc nợ' : '',
)

// ─── List ───
const rows = ref<Debtor[]>([])
const loading = ref(false)
const loadError = ref('')
const page = ref(1)
const limit = ref(20)
const total = ref(0)
const summary = ref<DebtorSummary>({ customerCount: 0, totalRemaining: 0, totalOverdue: 0, dueIn7Days: 0 })
const search = ref('')
const customerType = ref('')
const scope = ref<DebtorScope>('all')
let requestSeq = 0

async function reload(toPage?: number) {
  if (!canManage.value) return
  if (typeof toPage === 'number') page.value = toPage
  const seq = ++requestSeq
  loading.value = true
  loadError.value = ''
  try {
    const res = await debtReminderService.getDebtors({
      page: page.value,
      limit: limit.value,
      search: search.value.trim() || undefined,
      customerType: customerType.value || undefined,
      scope: scope.value,
    })
    if (seq !== requestSeq) return
    rows.value = res.data
    total.value = res.total
    summary.value = res.summary
    // Keep selected rows in sync with fresh canSend flags.
    for (const r of res.data) {
      if (selected.has(r.customerId)) {
        if (r.canSend) selected.set(r.customerId, r)
        else selected.delete(r.customerId)
      }
    }
  } catch (err) {
    if (seq !== requestSeq) return
    loadError.value = `Không tải được danh sách công nợ. ${apiErrorMessage(err, '')}`.trim()
  } finally {
    if (seq === requestSeq) loading.value = false
  }
}

function onSearch() {
  void reload(1)
}

onMounted(() => {
  if (!canManage.value) return
  void loadSettings()
  void reload(1)
})

// ─── Selection (persists across pages, capped at MAX_BATCH_SIZE) ───
const selected = reactive(new Map<string, Debtor>())
const selectedIds = computed(() => Array.from(selected.keys()))
const selectedCount = computed(() => selected.size)
const selectablePageRows = computed(() => rows.value.filter((r) => r.canSend))
const pageAllSelected = computed(
  () => selectablePageRows.value.length > 0 && selectablePageRows.value.every((r) => selected.has(r.customerId)),
)

function isSelected(id: string) {
  return selected.has(id)
}

function warnLimit() {
  toast.warning(`Mỗi đợt gửi tối đa ${MAX_BATCH_SIZE} khách để kịp xem lại từng thông báo. Hãy gửi phần còn lại ở đợt sau.`)
}

function toggleRow(row: Debtor) {
  if (!row.canSend) return
  if (selected.has(row.customerId)) {
    selected.delete(row.customerId)
    return
  }
  if (selected.size >= MAX_BATCH_SIZE) {
    warnLimit()
    return
  }
  selected.set(row.customerId, row)
}

function togglePage() {
  if (pageAllSelected.value) {
    for (const r of selectablePageRows.value) selected.delete(r.customerId)
    return
  }
  let capped = false
  for (const r of selectablePageRows.value) {
    if (selected.has(r.customerId)) continue
    if (selected.size >= MAX_BATCH_SIZE) {
      capped = true
      break
    }
    selected.set(r.customerId, r)
  }
  if (capped) warnLimit()
}

function deselect(id: string) {
  selected.delete(id)
}
function clearSelection() {
  selected.clear()
}

// ─── Drawer / send ───
const drawerCustomerId = ref<string | null>(null)
const drawerRow = computed(() => rows.value.find((r) => r.customerId === drawerCustomerId.value) ?? null)
function openDrawer(row: Debtor) {
  drawerCustomerId.value = row.customerId
}

const sendIds = ref<string[] | null>(null)
function openSend(ids: string[]) {
  if (!sendingAllowed.value || ids.length === 0) return
  if (ids.length > MAX_BATCH_SIZE) {
    warnLimit()
    return
  }
  sendIds.value = [...ids]
}
function sendOne(customerId: string) {
  drawerCustomerId.value = null
  openSend([customerId])
}
function onSent() {
  void reload()
}

defineExpose({ selected, toggleRow, togglePage, openSend, reload, sendIds })
</script>

<style scoped>
.kpi {
  background: #fff;
  border: 1px solid #e2e8f0;
  border-radius: 1rem;
  padding: 0.9rem 1rem;
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}
.kpi span {
  font-size: 0.75rem;
  color: #64748b;
  font-weight: 600;
}
.kpi b {
  font-size: 1.15rem;
  color: #0f172a;
  font-variant-numeric: tabular-nums;
}
.kpi b.text-rose-600 {
  color: #e11d48;
}
.kpi b.text-amber-700 {
  color: #b45309;
}
.filter-select {
  border: 1px solid #e2e8f0;
  border-radius: 0.75rem;
  padding: 0.45rem 0.75rem;
  font-size: 0.75rem;
  font-weight: 600;
  background: #fff;
  color: #334155;
}
.badge {
  display: inline-block;
  margin-left: 0.25rem;
  padding: 0.1rem 0.45rem;
  border-width: 1px;
  border-style: solid;
  border-radius: 0.4rem;
  font-size: 10.5px;
  font-weight: 700;
  white-space: nowrap;
}
.notice-amber {
  background: #fffbeb;
  border: 1px solid #fde68a;
  color: #92400e;
  border-radius: 1rem;
  padding: 0.75rem 1rem;
  font-size: 0.75rem;
  font-weight: 600;
}
.notice-rose {
  background: #fff1f2;
  border: 1px solid #fecdd3;
  color: #be123c;
  border-radius: 1rem;
  padding: 0.75rem 1rem;
  font-size: 0.75rem;
  font-weight: 600;
}
</style>
