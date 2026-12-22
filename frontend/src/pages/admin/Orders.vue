<template>
  <div class="space-y-6">
    <!-- Header -->
    <div class="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-1">
      <h2 class="text-sm font-bold text-slate-800 uppercase tracking-wider">Quản lý đơn hàng</h2>
      <p class="text-[11px] text-slate-400 font-semibold">Theo dõi, kiểm tra thanh toán và cập nhật trạng thái đơn hàng của khách hàng.</p>
    </div>

    <!-- FilterBar with tabs and search -->
    <FilterBar
      v-model="orderQuery"
      v-model:active-tab="currentTab"
      :tabs="tabs"
      placeholder="Tìm kiếm theo mã đơn, tên khách hàng, số điện thoại..."
      @tab-change="onTabChange"
    />

    <!-- Danh sách đơn: bảng toàn chiều rộng (lg+), dạng thẻ khi hẹp hơn (< lg: điện thoại, và tablet vì menu trái
         còn chiếm ~256px nên bảng 7 cột không vừa) -->
    <div class="hidden lg:block">
      <DataTable
        :columns="columns"
        :items="orders"
        :loading="loading"
        :pagination="true"
        :current-page="currentPage"
        :total-items="totalOrders"
        :page-size="pageSize"
        clickable
        :selected-row-key="drawerOpen ? selectedOrder?._id : ''"
        empty-text="Chưa có đơn hàng nào."
        empty-subtext="Không tìm thấy đơn hàng nào phù hợp với bộ lọc hiện tại."
        @row-click="openOrder"
        @page-change="onPageChange"
      >
        <!-- Order Code -->
        <template #cell(orderCode)="{ row }">
          <span class="font-mono text-[11px] font-bold text-slate-900" :data-order-id="row._id">{{ row.orderCode }}</span>
        </template>

        <!-- Customer info: một dòng, tên dài bị cắt -->
        <template #cell(customer)="{ row }">
          <div class="flex items-baseline gap-2 max-w-[240px]" :title="[row.customerName || 'Vãng lai', row.phone].filter(Boolean).join(' · ')">
            <span class="font-bold text-slate-800 truncate">{{ row.customerName || 'Vãng lai' }}</span>
            <span v-if="row.phone" class="hidden min-[1440px]:inline text-[11px] text-slate-400 font-medium shrink-0">{{ row.phone }}</span>
          </div>
        </template>

        <!-- Created Date -->
        <template #cell(createdAt)="{ row }">
          <span class="text-slate-500 tabular-nums">{{ formatDate(row.createdAt) }}</span>
        </template>

        <!-- Payment: phương thức + nhãn trạng thái ngắn -->
        <template #cell(payment)="{ row }">
          <span class="inline-flex items-center gap-1.5">
            <span class="text-[11px] text-slate-800 font-bold" :title="getStatusLabel(row.paymentMethod)">{{ shortPaymentMethod(row.paymentMethod) }}</span>
            <span
              :class="['px-1.5 py-px rounded-full text-[10px] font-bold', paymentPill(row.paymentStatus).className]"
              :title="paymentPill(row.paymentStatus).fullLabel"
            >
              {{ paymentPill(row.paymentStatus).label }}
            </span>
          </span>
        </template>

        <!-- Total -->
        <template #cell(total)="{ row }">
          <span class="font-bold text-slate-900 tabular-nums">{{ formatCurrency(row.total) }}</span>
        </template>

        <!-- StatusBadge -->
        <template #cell(orderStatus)="{ row }">
          <StatusBadge :status="row.orderStatus" type="order" class="whitespace-nowrap" />
        </template>

        <!-- Action -->
        <template #cell(actions)="{ row }">
          <RowActions :actions="orderActions(row)" />
        </template>
      </DataTable>
    </div>

    <OrderCardList
      class="lg:hidden"
      :orders="orders"
      :loading="loading"
      :selected-id="drawerOpen ? selectedOrder?._id : ''"
      :current-page="currentPage"
      :page-size="pageSize"
      :total-items="totalOrders"
      empty-text="Chưa có đơn hàng nào."
      empty-subtext="Không tìm thấy đơn hàng nào phù hợp với bộ lọc hiện tại."
      @select="openOrder"
      @page-change="onPageChange"
    />

    <!-- Ngăn chi tiết đơn hàng (slide-over) -->
    <OrderDrawer
      :open="drawerOpen && !!selectedOrder"
      title-id="order-drawer-title"
      :close-on-esc="!showRejectReturnModal"
      @close="closeDrawer"
    >
      <template #header>
        <template v-if="selectedOrder">
          <p class="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Chi tiết đơn hàng</p>
          <h2 id="order-drawer-title" class="font-mono text-sm font-extrabold text-slate-900 truncate">{{ selectedOrder.orderCode }}</h2>
          <div class="flex flex-wrap items-center gap-1.5">
            <StatusBadge :status="selectedOrder.orderStatus" type="order" class="whitespace-nowrap" />
            <StatusBadge :status="selectedOrder.paymentStatus" type="payment" class="whitespace-nowrap" />
          </div>
        </template>
      </template>

      <div v-if="selectedOrder" class="space-y-5">
        <!-- Phương thức thanh toán -->
        <div class="flex justify-between items-center gap-3 text-xs">
          <span class="text-slate-400 font-bold">Phương thức:</span>
          <span class="font-extrabold text-slate-800 text-right">{{ getStatusLabel(selectedOrder.paymentMethod) }}</span>
        </div>

        <!-- Customer info block -->
        <div class="bg-slate-50 border border-slate-100 rounded-xl p-4 text-xs space-y-1.5">
          <p class="font-extrabold text-slate-900">{{ selectedOrder.customerName || 'Khách vãng lai' }}</p>
          <p class="text-slate-600">SĐT: {{ selectedOrder.phone }}</p>
          <p v-if="selectedOrder.customerEmail" class="text-slate-600 break-all">Email: {{ selectedOrder.customerEmail }}</p>
          <p class="text-slate-500 text-[11px] leading-relaxed pt-1 border-t border-slate-200/60 mt-2">
            <span class="font-bold">Địa chỉ:</span> {{ selectedOrder.shippingAddress }}
          </p>
          <p v-if="selectedOrder.note" class="text-amber-800 text-[11px] bg-amber-50 p-2 rounded-lg mt-2 border border-amber-200/60">
            <span class="font-bold">Ghi chú:</span> {{ selectedOrder.note }}
          </p>
        </div>

        <!-- Shipping & Tracking block if available -->
        <div v-if="selectedOrder.trackingCode" class="bg-blue-50/70 border border-blue-200/80 rounded-xl p-3 text-xs space-y-1">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="font-extrabold text-blue-900 flex items-center gap-1.5">
              <span>🚚</span> Vận đơn {{ selectedOrder.shippingProvider || 'GHN' }}:
              <span class="font-mono font-black text-blue-700">{{ selectedOrder.trackingCode }}</span>
            </span>
            <a
              :href="`https://tracking.ghn.vn/?order_code=${encodeURIComponent(selectedOrder.trackingCode)}`"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex items-center gap-1 text-[11px] font-bold text-blue-600 hover:text-blue-800 underline"
            >
              <span>Tra cứu GHN</span>
              <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
              </svg>
            </a>
          </div>
          <p v-if="selectedOrder.shippingStatus" class="text-slate-600 text-[11px]">
            <span class="font-bold">Trạng thái vận chuyển:</span> <span class="capitalize text-slate-800">{{ selectedOrder.shippingStatus }}</span>
          </p>
        </div>

        <!-- Order Items list -->
        <div class="space-y-3">
          <h3 class="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Danh sách sản phẩm ({{ selectedOrder.items?.length || 0 }})</h3>
          <div class="space-y-2">
            <div
              v-for="(item, idx) in selectedOrder.items"
              :key="idx"
              class="flex items-center justify-between text-xs py-1 border-b border-slate-100 last:border-0"
            >
              <div class="min-w-0 pr-2">
                <p class="font-bold text-slate-800 truncate" :title="item.name">{{ item.name }}</p>
                <p class="text-[10px] text-slate-400">{{ formatCurrency(item.price) }} × {{ item.quantity }}</p>
              </div>
              <span class="font-bold text-slate-900 whitespace-nowrap">{{ formatCurrency(item.price * item.quantity) }}</span>
            </div>
          </div>

          <!-- Price Breakdown -->
          <div class="border-t border-slate-100 pt-3 space-y-1 text-xs">
            <div class="flex justify-between text-slate-500">
              <span>Tạm tính</span>
              <span class="font-bold text-slate-800">{{ formatCurrency(selectedOrder.subtotal || selectedOrder.total) }}</span>
            </div>
            <div v-if="selectedOrder.shippingFee" class="flex justify-between text-slate-500">
              <span>Phí vận chuyển</span>
              <span class="font-bold text-slate-800">{{ formatCurrency(selectedOrder.shippingFee) }}</span>
            </div>
            <div v-if="selectedOrder.discount" class="flex justify-between text-red-600">
              <span>Giảm giá Voucher</span>
              <span class="font-bold">-{{ formatCurrency(selectedOrder.discount) }}</span>
            </div>
            <div v-if="selectedOrder.loyaltyDiscount" class="flex justify-between text-amber-600">
              <span>Điểm thưởng ({{ selectedOrder.loyaltyPointsUsed }} điểm)</span>
              <span class="font-bold">-{{ formatCurrency(selectedOrder.loyaltyDiscount) }}</span>
            </div>
            <div class="flex justify-between text-sm font-extrabold text-slate-900 pt-2 border-t border-slate-100">
              <span>Tổng tiền</span>
              <span class="text-[#dc2626] font-black">{{ formatCurrency(selectedOrder.total) }}</span>
            </div>
          </div>
        </div>

        <!-- Return Specific Actions (TASK 2 Return Flow) -->
        <div v-if="selectedOrder.orderStatus === 'RETURN_REQUESTED'" class="border-t border-amber-200/60 bg-amber-50/50 rounded-xl p-3 space-y-2">
          <p class="text-[11px] font-bold text-amber-900">Khách hàng yêu cầu trả hàng:</p>
          <p v-if="selectedOrder.returnReason" class="text-xs text-amber-800 italic">"{{ selectedOrder.returnReason }}"</p>
          <div class="flex gap-2 pt-1">
            <button
              type="button"
              :disabled="updatingStatus"
              class="flex-1 min-h-11 md:min-h-8 bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold px-3 py-2 rounded-xl text-xs transition-colors disabled:opacity-50 cursor-pointer"
              @click="handleApproveReturn"
            >
              Duyệt trả hàng
            </button>
            <button
              type="button"
              :disabled="updatingStatus"
              class="min-h-11 md:min-h-8 bg-slate-200 hover:bg-rose-100 hover:text-rose-700 text-slate-700 font-bold px-3 py-2 rounded-xl text-xs transition-colors disabled:opacity-50 cursor-pointer"
              @click="openRejectReturnModal"
            >
              Từ chối
            </button>
          </div>
        </div>

        <div v-else-if="selectedOrder.orderStatus === 'RETURN_APPROVED'" class="border-t border-sky-200/60 bg-sky-50/50 rounded-xl p-3 space-y-2">
          <p class="text-[11px] font-bold text-sky-900">Đơn đã duyệt trả. Chờ nhận lại hàng:</p>
          <p class="text-[10.5px] text-sky-700">Khi nhận được kiện hàng trả về từ khách, bấm xác nhận để hoàn lại tồn kho.</p>
          <button
            type="button"
            :disabled="updatingStatus"
            class="w-full min-h-11 md:min-h-8 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold px-3 py-2 rounded-xl text-xs transition-colors disabled:opacity-50 cursor-pointer"
            @click="handleConfirmReturnReceived"
          >
            Xác nhận đã nhận lại hàng (Hoàn kho)
          </button>
        </div>

        <!-- Status Update Action -->
        <div class="border-t border-slate-100 pt-4 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-1">
            <label for="order-status-select" class="text-[11px] font-bold text-slate-700 uppercase tracking-wider block">Cập nhật trạng thái</label>
            <span v-if="selectedOrder.shippingProvider === 'GHN' && selectedOrder.trackingCode" class="text-[10px] text-amber-600 font-semibold">
              Đồng bộ tự động qua GHN
            </span>
          </div>

          <div v-if="availableStatuses.length > 1" class="space-y-2">
            <div class="flex gap-2">
              <select
                id="order-status-select"
                v-model="newStatus"
                class="flex-grow min-w-0 min-h-11 md:min-h-8 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#dc2626]"
              >
                <option v-for="st in availableStatuses" :key="st.value" :value="st.value">
                  {{ st.label }}
                </option>
              </select>
              <button
                type="button"
                :disabled="updatingStatus || newStatus === selectedOrder.orderStatus"
                class="min-h-11 md:min-h-8 bg-[#dc2626] hover:bg-red-700 text-white font-extrabold px-4 py-2 rounded-xl text-xs transition-colors disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
                @click="updateStatus"
              >
                <svg v-if="updatingStatus" class="animate-spin h-3.5 w-3.5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                  <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
                  <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                </svg>
                <span>{{ updatingStatus ? 'Đang lưu...' : 'Lưu' }}</span>
              </button>
            </div>

            <div v-if="newStatus === 'CANCELLED' && selectedOrder.orderStatus !== 'CANCELLED'" class="space-y-1">
              <label for="order-cancel-reason" class="text-[10px] font-bold text-rose-700 uppercase">Lý do hủy đơn *</label>
              <input
                id="order-cancel-reason"
                v-model="cancelReason"
                type="text"
                placeholder="Nhập lý do hủy đơn (bắt buộc)..."
                class="w-full min-h-11 md:min-h-8 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-rose-500"
              />
            </div>
          </div>
          <div v-else class="text-[11px] text-slate-400 italic bg-slate-50 p-2.5 rounded-xl border border-slate-100">
            Đơn hàng đang ở trạng thái cuối ({{ getStatusLabel(selectedOrder.orderStatus) }}), không thể chuyển đổi trạng thái thêm.
          </div>
        </div>
      </div>

      <template #footer>
        <button
          v-if="selectedOrder"
          type="button"
          :disabled="downloadingInvoice"
          data-test="order-download-invoice"
          class="w-full min-h-11 md:min-h-8 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          @click="downloadInvoice(selectedOrder._id, selectedOrder.orderCode)"
        >
          <span aria-hidden="true">📄</span>
          <span>{{ downloadingInvoice ? 'Đang tải...' : 'Tải hóa đơn PDF' }}</span>
        </button>
      </template>
    </OrderDrawer>

    <!-- Reject Return Modal -->
    <div
      v-if="showRejectReturnModal && selectedOrder"
      class="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
      @keydown.esc.stop="showRejectReturnModal = false"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="reject-return-title"
        class="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-100 space-y-4"
      >
        <div class="flex items-center justify-between pb-3 border-b border-slate-100">
          <h3 id="reject-return-title" class="text-base font-extrabold text-slate-900">
            Từ Chối Yêu Cầu Trả Hàng
          </h3>
          <button
            type="button"
            class="w-11 h-11 md:w-8 md:h-8 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-400 cursor-pointer"
            aria-label="Đóng"
            @click="showRejectReturnModal = false"
          >
            ✕
          </button>
        </div>

        <p class="text-xs text-slate-600">
          Từ chối yêu cầu trả hàng cho đơn <strong class="font-mono text-slate-900">#{{ selectedOrder.orderCode }}</strong>. Vui lòng nêu rõ lý do để thông báo cho khách hàng:
        </p>

        <form class="space-y-4" @submit.prevent="submitRejectReturn">
          <div>
            <textarea
              ref="rejectReasonRef"
              v-model="rejectReturnReason"
              aria-label="Lý do từ chối trả hàng"
              rows="3"
              required
              placeholder="VD: Sách đã qua sử dụng, có vết ghi chú bút mực hoặc không đủ điều kiện theo chính sách đổi trả..."
              class="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl text-slate-800 focus:outline-none focus:ring-2 focus:ring-rose-500"
            ></textarea>
          </div>

          <div class="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
            <button
              type="button"
              class="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
              @click="showRejectReturnModal = false"
            >
              Hủy
            </button>
            <button
              type="submit"
              :disabled="updatingStatus || !rejectReturnReason.trim()"
              class="px-4 py-2 text-xs font-extrabold bg-rose-600 hover:bg-rose-700 text-white rounded-xl transition-colors cursor-pointer disabled:opacity-50"
            >
              {{ updatingStatus ? 'Đang xử lý...' : 'Xác nhận từ chối' }}
            </button>
          </div>
        </form>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, computed, watch, nextTick } from 'vue'
import { useToast } from 'vue-toastification'
import { orderService } from '@/services/order.service'
import { formatCurrency, formatDate, getStatusLabel } from '@/utils/helpers'
import type { Order } from '@/types'
import FilterBar, { type FilterTab } from '@/components/FilterBar.vue'
import DataTable, { type TableColumn } from '@/components/DataTable.vue'
import StatusBadge from '@/components/StatusBadge.vue'
import RowActions from '@/components/RowActions.vue'
import type { RowAction } from '@/components/rowActions'
import OrderDrawer from '@/components/admin/orders/OrderDrawer.vue'
import OrderCardList from '@/components/admin/orders/OrderCardList.vue'
import { paymentPill, shortPaymentMethod } from '@/components/admin/orders/orderDisplay'

const toast = useToast()

const orders = ref<Order[]>([])
const loading = ref(true)

const selectedOrder = ref<Order | null>(null)
const newStatus = ref('')
const updatingStatus = ref(false)
const orderQuery = ref('')
const showRejectReturnModal = ref(false)
const rejectReturnReason = ref('')
const cancelReason = ref('')
const downloadingInvoice = ref(false)
const rejectReasonRef = ref<HTMLTextAreaElement | null>(null)

/** Ngăn chi tiết đóng mặc định; chỉ mở khi người dùng bấm một đơn. */
const drawerOpen = ref(false)
/** Phần tử đã mở ngăn (nút "Chi tiết" hoặc thẻ đơn) để trả focus khi đóng. */
let drawerTrigger: HTMLElement | null = null

const currentPage = ref(1)
const pageSize = ref(10)
const totalOrders = ref(0)
const currentTab = ref('ALL')

const tabs: FilterTab[] = [
  { value: 'ALL', label: 'Tất cả' },
  { value: 'PENDING', label: 'Chờ xác nhận' },
  { value: 'CONFIRMED', label: 'Đã xác nhận' },
  { value: 'PROCESSING', label: 'Đang đóng gói' },
  { value: 'SHIPPING', label: 'Đang giao' },
  { value: 'DELIVERED', label: 'Đã giao' },
  { value: 'RETURN_REQUESTED', label: 'Yêu cầu trả hàng' },
  { value: 'RETURN_APPROVED', label: 'Đã duyệt trả' },
  { value: 'RETURNED', label: 'Hoàn trả' },
  { value: 'CANCELLED', label: 'Đã hủy' },
]

// Mọi ô giữ trên một dòng (whitespace-nowrap); bảng chiếm toàn chiều rộng vì chi tiết mở trong ngăn trượt.
const NOWRAP = 'whitespace-nowrap'
const columns: TableColumn[] = [
  { key: 'orderCode', label: 'MÃ ĐƠN', headerClass: NOWRAP, cellClass: NOWRAP },
  { key: 'customer', label: 'KHÁCH HÀNG', headerClass: NOWRAP, cellClass: NOWRAP },
  { key: 'createdAt', label: 'NGÀY ĐẶT', headerClass: NOWRAP, cellClass: NOWRAP },
  { key: 'payment', label: 'THANH TOÁN', headerClass: NOWRAP, cellClass: NOWRAP },
  { key: 'total', label: 'TỔNG TIỀN', align: 'right', headerClass: NOWRAP, cellClass: NOWRAP },
  { key: 'orderStatus', label: 'TRẠNG THÁI', headerClass: NOWRAP, cellClass: NOWRAP },
  { key: 'actions', label: 'Thao tác', align: 'right', headerClass: NOWRAP, cellClass: NOWRAP },
]

const STATUS_LABELS: Record<string, string> = {
  PENDING: 'Chờ xác nhận',
  CONFIRMED: 'Đã xác nhận',
  PROCESSING: 'Đang đóng gói',
  SHIPPING: 'Đang giao hàng',
  DELIVERED: 'Đã giao thành công',
  RETURN_REQUESTED: 'Yêu cầu trả hàng',
  RETURN_APPROVED: 'Đã duyệt trả hàng',
  RETURNED: 'Đã nhận hoàn trả & hoàn kho',
  COMPLETED: 'Hoàn thành đơn',
  CANCELLED: 'Hủy đơn hàng',
}

const ALLOWED_TRANSITIONS: Record<string, string[]> = {
  PENDING: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PROCESSING', 'CANCELLED'],
  PROCESSING: ['SHIPPING', 'CANCELLED'],
  SHIPPING: ['DELIVERED', 'RETURNED'],
  DELIVERED: ['COMPLETED', 'RETURN_REQUESTED', 'RETURNED'],
  RETURN_REQUESTED: ['RETURN_APPROVED', 'DELIVERED'],
  RETURN_APPROVED: ['RETURNED'],
  COMPLETED: ['RETURN_REQUESTED', 'RETURNED'],
  RETURNED: [],
  CANCELLED: [],
}

const availableStatuses = computed(() => {
  if (!selectedOrder.value) return []
  const current = selectedOrder.value.orderStatus
  const next = ALLOWED_TRANSITIONS[current] || []
  return [
    { value: current, label: `${STATUS_LABELS[current] || current} (Hiện tại)` },
    ...next.map(s => ({ value: s, label: STATUS_LABELS[s] || s })),
  ]
})

onMounted(fetchOrders)

async function fetchOrders() {
  loading.value = true
  try {
    const params: any = {
      page: currentPage.value,
      limit: pageSize.value,
    }
    if (currentTab.value !== 'ALL') {
      params.status = currentTab.value
    }
    if (orderQuery.value.trim()) {
      params.search = orderQuery.value.trim()
    }
    const res: any = await orderService.getAll(params)
    const data = res?.data?.data || (Array.isArray(res?.data) ? res.data : [])
    orders.value = data
    totalOrders.value = res?.data?.total !== undefined ? res.data.total : data.length
    // Ngăn đang mở: giữ đơn đang xem (cập nhật dữ liệu mới nếu đơn còn trong trang này).
    // Ngăn đóng: không tự chọn đơn nào.
    if (selectedOrder.value) {
      const fresh = orders.value.find(o => o._id === selectedOrder.value?._id)
      if (fresh) {
        selectedOrder.value = fresh
        if (!updatingStatus.value) newStatus.value = fresh.orderStatus
      } else if (!drawerOpen.value) {
        selectedOrder.value = null
      }
    }
  } catch {
    toast.error('Lỗi khi tải danh sách đơn hàng')
  } finally {
    loading.value = false
  }
}

let searchTimeout: any = null
watch(orderQuery, () => {
  clearTimeout(searchTimeout)
  searchTimeout = setTimeout(() => {
    currentPage.value = 1
    fetchOrders()
  }, 350)
})

function onPageChange(page: number) {
  currentPage.value = page
  fetchOrders()
}

function onTabChange(tabVal: string) {
  currentTab.value = tabVal
  currentPage.value = 1
  fetchOrders()
}

/** "Chi tiết" mở ngăn chi tiết trượt từ phải; nút trung tính, không dùng màu đỏ thương hiệu. */
function orderActions(row: Order): RowAction[] {
  return [{ key: 'view', label: 'Chi tiết', icon: 'view', onSelect: () => openOrder(row) }]
}

/** Mở ngăn chi tiết cho một đơn (bấm dòng, nút "Chi tiết" hoặc thẻ trên điện thoại). */
function openOrder(order: Order, event?: unknown) {
  const fromEvent = event instanceof Event && event.currentTarget instanceof HTMLElement ? event.currentTarget : null
  const active = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null
  drawerTrigger = fromEvent || active
  selectOrder(order)
  drawerOpen.value = true
}

/** Phần tử nhận lại focus khi đóng ngăn: phần tử đã mở, nếu không thì nút "Chi tiết" / thẻ của đơn đang hiển thị. */
function findReturnFocusTarget(orderId: string): HTMLElement | null {
  if (drawerTrigger && drawerTrigger.isConnected && drawerTrigger.offsetParent !== null) return drawerTrigger
  const marks = Array.from(document.querySelectorAll<HTMLElement>('[data-order-id]'))
  for (const el of marks) {
    if (el.dataset.orderId !== orderId) continue
    if (el.offsetParent === null) continue // bảng hoặc thẻ đang bị ẩn theo kích thước màn hình
    if (el.tagName === 'BUTTON') return el
    const rowButton = el.closest('tr')?.querySelector<HTMLElement>('[data-row-actions] button')
    if (rowButton) return rowButton
  }
  return null
}

function closeDrawer() {
  if (!drawerOpen.value) return
  const orderId = selectedOrder.value?._id
  drawerOpen.value = false
  showRejectReturnModal.value = false
  nextTick(() => {
    const target = orderId ? findReturnFocusTarget(orderId) : null
    target?.focus()
    drawerTrigger = null
  })
}

function selectOrder(order: Order) {
  selectedOrder.value = order
  newStatus.value = order.orderStatus
  cancelReason.value = ''
}

async function downloadInvoice(orderId: string, orderCode: string) {
  if (downloadingInvoice.value) return
  downloadingInvoice.value = true
  try {
    const res: any = await orderService.getInvoice(orderId)
    const blob = new Blob([res.data], { type: 'application/pdf' })
    const url = window.URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.setAttribute('download', `Hoa_don_${orderCode}.pdf`)
    document.body.appendChild(link)
    link.click()
    link.remove()
    window.URL.revokeObjectURL(url)
    toast.success('Đã tải hóa đơn thành công')
  } catch {
    toast.error('Lỗi khi tải hóa đơn PDF')
  } finally {
    downloadingInvoice.value = false
  }
}

async function updateStatus() {
  if (updatingStatus.value || !selectedOrder.value) return
  if (newStatus.value === 'CANCELLED' && !cancelReason.value.trim()) {
    toast.warning('Vui lòng nhập lý do hủy đơn')
    return
  }
  updatingStatus.value = true
  try {
    await orderService.updateStatus(
      selectedOrder.value._id,
      newStatus.value,
      newStatus.value === 'CANCELLED' ? cancelReason.value.trim() : undefined,
      { skipGlobalToast: true }
    )
    toast.success('Cập nhật trạng thái đơn hàng thành công')
    selectedOrder.value.orderStatus = newStatus.value as any
    cancelReason.value = ''
    fetchOrders()
  } catch (err: any) {
    newStatus.value = selectedOrder.value.orderStatus
    toast.error(err.message || 'Cập nhật trạng thái thất bại')
  } finally {
    updatingStatus.value = false
  }
}

async function handleApproveReturn() {
  if (updatingStatus.value || !selectedOrder.value) return
  updatingStatus.value = true
  try {
    await orderService.approveReturn(selectedOrder.value._id, undefined, { skipGlobalToast: true })
    toast.success('Đã duyệt yêu cầu trả hàng thành công')
    selectedOrder.value.orderStatus = 'RETURN_APPROVED' as any
    newStatus.value = 'RETURN_APPROVED'
    fetchOrders()
  } catch (err: any) {
    toast.error(err.message || 'Duyệt trả hàng thất bại')
  } finally {
    updatingStatus.value = false
  }
}

function openRejectReturnModal() {
  rejectReturnReason.value = ''
  showRejectReturnModal.value = true
  nextTick(() => rejectReasonRef.value?.focus())
}

async function submitRejectReturn() {
  if (updatingStatus.value || !selectedOrder.value || !rejectReturnReason.value.trim()) return
  updatingStatus.value = true
  try {
    await orderService.rejectReturn(selectedOrder.value._id, rejectReturnReason.value.trim(), { skipGlobalToast: true })
    toast.success('Đã từ chối yêu cầu trả hàng')
    showRejectReturnModal.value = false
    fetchOrders()
  } catch (err: any) {
    toast.error(err.message || 'Từ chối trả hàng thất bại')
  } finally {
    updatingStatus.value = false
  }
}

async function handleConfirmReturnReceived() {
  if (updatingStatus.value || !selectedOrder.value) return
  if (!window.confirm('Xác nhận đã nhận lại hàng và tiến hành nhập lại kho?')) return
  updatingStatus.value = true
  try {
    await orderService.confirmReturnReceived(selectedOrder.value._id, undefined, { skipGlobalToast: true })
    toast.success('Đã nhận hàng hoàn trả và cập nhật tồn kho thành công')
    selectedOrder.value.orderStatus = 'RETURNED' as any
    newStatus.value = 'RETURNED'
    fetchOrders()
  } catch (err: any) {
    toast.error(err.message || 'Xác nhận nhận hàng thất bại')
  } finally {
    updatingStatus.value = false
  }
}
</script>
