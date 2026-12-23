<template>
  <div class="space-y-5">
    <header :class="[CARD_CLASS, 'p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4']">
      <div>
        <h1 class="text-lg font-extrabold text-slate-900">Hồ sơ nhân viên</h1>
        <p class="text-xs text-slate-500 font-medium">
          Mỗi hồ sơ gắn với một tài khoản nhân viên/quản trị đang hoạt động. Nhân viên cần hồ sơ để chấm công và gửi đơn.
        </p>
      </div>
      <button type="button" :class="BTN_PRIMARY" data-test="open-create-employee" @click="openCreate">+ Tạo hồ sơ</button>
    </header>

    <div class="flex flex-wrap items-end gap-3">
      <label class="block">
        <span :class="LABEL_CLASS">Trạng thái</span>
        <select v-model="statusFilter" :class="[INPUT_CLASS, 'w-52']" @change="load(1)">
          <option value="">Tất cả</option>
          <option v-for="o in EMPLOYMENT_STATUS_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
        </select>
      </label>
    </div>
    <p v-if="loadError" class="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-sm text-rose-700" role="alert">{{ loadError }}</p>

    <div class="hidden md:block">
      <DataTable :columns="columns" :items="rows" :loading="loading" empty-text="Chưa có hồ sơ nhân viên nào." empty-subtext="Bấm “Tạo hồ sơ” và chọn tài khoản nhân viên.">
        <template #cell(employeeCode)="{ row }"><span class="font-bold text-slate-900">{{ row.employeeCode }}</span></template>
        <template #cell(user)="{ row }">
          <p class="font-semibold text-slate-900">{{ userRef(row)?.fullName ?? '—' }}</p>
          <p class="text-[11px] text-slate-400">{{ userRef(row)?.email }}</p>
        </template>
        <template #cell(position)="{ row }">
          <p>{{ row.position }}</p>
          <p class="text-[11px] text-slate-400">{{ row.department }}</p>
        </template>
        <template #cell(storeCodes)="{ row }">{{ row.storeCodes.length ? row.storeCodes.join(', ') : '—' }}</template>
        <template #cell(joinedOn)="{ row }">
          {{ formatDay(row.joinedOn) }}<p v-if="row.endedOn" class="text-[11px] text-slate-400">Nghỉ {{ formatDay(row.endedOn) }}</p>
        </template>
        <template #cell(status)="{ row }"><WfStatusPill :status="row.status" kind="employment" /></template>
        <template #cell(actions)="{ row }">
          <RowActions
            :actions="[
              { key: 'edit', label: 'Sửa', icon: 'edit', placement: 'primary', dataTest: 'edit-employee', onSelect: () => openEdit(row) },
              { key: 'history', label: 'Lịch sử', icon: 'book', placement: 'inline', onSelect: () => openHistory(row) },
            ]"
          />
        </template>
      </DataTable>
    </div>

    <div class="md:hidden space-y-2">
      <div v-if="loading" class="space-y-2 animate-pulse"><div v-for="n in 3" :key="n" class="h-24 bg-slate-100 rounded-2xl"></div></div>
      <p v-else-if="!rows.length" class="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">Chưa có hồ sơ nhân viên nào.</p>
      <div v-for="row in loading ? [] : rows" :key="row._id" :class="[CARD_CLASS, 'p-4']">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <p class="text-sm font-bold text-slate-900 truncate">{{ row.employeeCode }} · {{ userRef(row)?.fullName ?? '—' }}</p>
            <p class="text-xs text-slate-500 truncate">{{ row.position }} · {{ row.department }}</p>
            <p class="text-xs text-slate-400">Vào làm {{ formatDay(row.joinedOn) }}</p>
          </div>
          <WfStatusPill :status="row.status" kind="employment" />
        </div>
        <div class="mt-2 flex justify-end gap-2">
          <button type="button" :class="BTN_SECONDARY" @click="openHistory(row)">Lịch sử</button>
          <button type="button" :class="BTN_SECONDARY" @click="openEdit(row)">Sửa</button>
        </div>
      </div>
    </div>

    <WfPager :page="page" :disabled="loading" @go="load" />

    <!-- Create / edit -->
    <FormModal v-model="formOpen" :title="editing ? `Sửa hồ sơ ${editing.employeeCode}` : 'Tạo hồ sơ nhân viên'" size="lg" :loading="busy" hide-footer>
      <form class="space-y-4" novalidate data-test="employee-form" @submit.prevent="submit">
        <!-- Account (create only) -->
        <fieldset v-if="!editing" class="space-y-2">
          <legend :class="LABEL_CLASS">Tài khoản đăng nhập *</legend>
          <div v-if="pickedUser" class="flex items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2">
            <div class="min-w-0">
              <p class="text-sm font-bold text-slate-900 truncate">{{ pickedUser.fullName }}</p>
              <p class="text-xs text-slate-500 truncate">{{ pickedUser.email }} · {{ ROLE_LABEL[pickedUser.role] ?? pickedUser.role }}</p>
            </div>
            <button type="button" class="min-h-11 px-3 text-sm font-semibold text-blue-700 hover:underline cursor-pointer" @click="pickedUser = null">Đổi</button>
          </div>
          <template v-else>
            <input v-model="userSearch" type="search" :class="INPUT_CLASS" placeholder="Tìm theo tên, email hoặc số điện thoại" aria-label="Tìm tài khoản" data-test="user-search" @input="onUserSearch" />
            <p v-if="userSearching" class="text-xs text-slate-500">Đang tìm…</p>
            <p v-else-if="userSearchError" class="text-xs text-rose-700">{{ userSearchError }}</p>
            <ul v-else-if="userResults.length" class="max-h-56 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100">
              <li v-for="u in userResults" :key="u._id">
                <button
                  type="button"
                  class="w-full min-h-11 px-3 py-2 text-left hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                  :disabled="!!byUserId(u._id)"
                  data-test="user-option"
                  @click="pickedUser = u"
                >
                  <span class="block text-sm font-semibold text-slate-900">{{ u.fullName }}</span>
                  <span class="block text-xs text-slate-500">
                    {{ u.email }} · {{ ROLE_LABEL[u.role] ?? u.role }}<template v-if="byUserId(u._id)"> · đã có hồ sơ</template>
                  </span>
                </button>
              </li>
            </ul>
            <p v-else-if="userSearch.trim()" class="text-xs text-slate-500">Không có tài khoản nhân viên đang hoạt động khớp từ khóa.</p>
            <p class="text-xs text-slate-400">Chỉ tài khoản Nhân viên/Quản trị đang hoạt động. Tạo tài khoản ở mục Người dùng & Phân quyền.</p>
          </template>
        </fieldset>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label class="block">
            <span :class="LABEL_CLASS">Mã nhân viên *</span>
            <input v-model="form.employeeCode" type="text" maxlength="40" :class="[INPUT_CLASS, 'uppercase']" placeholder="VD: NV001" data-test="employee-code" />
          </label>
          <label class="block">
            <span :class="LABEL_CLASS">Trạng thái *</span>
            <select v-model="form.status" :class="INPUT_CLASS">
              <option v-for="o in EMPLOYMENT_STATUS_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
            </select>
          </label>
          <label class="block">
            <span :class="LABEL_CLASS">Bộ phận *</span>
            <input v-model="form.department" type="text" maxlength="120" :class="INPUT_CLASS" placeholder="VD: Bán hàng" />
          </label>
          <label class="block">
            <span :class="LABEL_CLASS">Chức vụ *</span>
            <input v-model="form.position" type="text" maxlength="120" :class="INPUT_CLASS" placeholder="VD: Thu ngân" />
          </label>
          <label class="block">
            <span :class="LABEL_CLASS">Ngày vào làm *</span>
            <input v-model="form.joinedOn" type="date" :class="INPUT_CLASS" />
          </label>
          <label v-if="form.status === 'TERMINATED'" class="block">
            <span :class="LABEL_CLASS">Ngày nghỉ việc *</span>
            <input v-model="form.endedOn" type="date" :min="form.joinedOn" :class="INPUT_CLASS" />
          </label>
          <label class="block sm:col-span-2">
            <span :class="LABEL_CLASS">Mã cửa hàng</span>
            <input v-model="form.storeCodes" type="text" :class="[INPUT_CLASS, 'uppercase']" placeholder="Cách nhau bằng dấu phẩy, VD: Q1, THUDUC" />
            <span class="mt-1 block text-xs text-slate-400">Chỉ là nhãn tổ chức, không cấp quyền kho.</span>
          </label>
        </div>
        <label class="block">
          <span :class="LABEL_CLASS">Lý do {{ editing ? 'thay đổi' : 'tạo hồ sơ' }} *</span>
          <textarea v-model="form.reason" rows="2" maxlength="500" :class="INPUT_CLASS"></textarea>
        </label>
        <p v-if="formError" class="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700" role="alert" data-test="employee-form-error">{{ formError }}</p>
        <div class="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
          <button type="button" :class="BTN_SECONDARY" :disabled="busy" @click="formOpen = false">Hủy bỏ</button>
          <button type="submit" :class="BTN_PRIMARY" :disabled="busy" data-test="employee-submit">{{ editing ? 'Lưu thay đổi' : 'Tạo hồ sơ' }}</button>
        </div>
      </form>
    </FormModal>

    <HistoryModal
      v-model="historyOpen"
      :title="historyRow ? `Lịch sử hồ sơ ${historyRow.employeeCode}` : 'Lịch sử'"
      :loader="(p: number) => workforceService.employeeHistory(historyRow?._id ?? '', { page: p, limit: 20 })"
    />
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { useToast } from 'vue-toastification'
import DataTable from '@/components/DataTable.vue'
import FormModal from '@/components/FormModal.vue'
import RowActions from '@/components/RowActions.vue'
import WfStatusPill from '@/components/admin/workforce/WfStatusPill.vue'
import WfPager from '@/components/admin/workforce/WfPager.vue'
import HistoryModal from '@/components/admin/workforce/HistoryModal.vue'
import { useEmployeeDirectory } from '@/components/admin/workforce/useEmployeeDirectory'
import { workforceService, wfErrorMessage } from '@/services/workforce.service'
import { userService } from '@/services/user.service'
import type { Employee, EmployeeUserRef, EmploymentStatus, Paged } from '@/types/workforce'
import {
  BTN_PRIMARY,
  BTN_SECONDARY,
  CARD_CLASS,
  EMPLOYMENT_STATUS_OPTIONS,
  INPUT_CLASS,
  LABEL_CLASS,
  formatDay,
  reasonError,
  vnToday,
} from '@/components/admin/workforce/wfUi'

interface UserOption {
  _id: string
  fullName: string
  email: string
  role: string
  status: boolean
}

const ROLE_LABEL: Record<string, string> = { STAFF: 'Nhân viên', ADMIN: 'Quản trị', SUPER_ADMIN: 'Chủ hệ thống' }
const ELIGIBLE_ROLES = ['STAFF', 'ADMIN', 'SUPER_ADMIN']
const CODE = /^[A-Z0-9][A-Z0-9_-]{1,39}$/
const STORE = /^[A-Z0-9][A-Z0-9_-]{0,39}$/

const columns = [
  { key: 'employeeCode', label: 'Mã' },
  { key: 'user', label: 'Họ tên' },
  { key: 'position', label: 'Chức vụ / Bộ phận' },
  { key: 'storeCodes', label: 'Cửa hàng' },
  { key: 'joinedOn', label: 'Ngày vào' },
  { key: 'status', label: 'Trạng thái' },
  { key: 'actions', label: '', align: 'right' as const },
]

const toast = useToast()
const { reload: reloadDirectory, byUserId } = useEmployeeDirectory()
const statusFilter = ref<EmploymentStatus | ''>('')
const rows = ref<Employee[]>([])
const page = ref<Paged<Employee> | null>(null)
const loading = ref(false)
const loadError = ref('')
const busy = ref(false)

const formOpen = ref(false)
const editing = ref<Employee | null>(null)
const form = reactive({
  employeeCode: '',
  department: '',
  position: '',
  storeCodes: '',
  status: 'ACTIVE' as EmploymentStatus,
  joinedOn: '',
  endedOn: '',
  reason: '',
})
const formError = ref('')

const pickedUser = ref<UserOption | null>(null)
const userSearch = ref('')
const userResults = ref<UserOption[]>([])
const userSearching = ref(false)
const userSearchError = ref('')
let searchTimer: ReturnType<typeof setTimeout> | undefined
let searchSeq = 0

const historyOpen = ref(false)
const historyRow = ref<Employee | null>(null)

function userRef(row: Employee): EmployeeUserRef | null {
  return row.user && typeof row.user === 'object' ? row.user : null
}

async function load(p = 1) {
  loading.value = true
  loadError.value = ''
  try {
    const res = await workforceService.listEmployees({ page: p, limit: 25, status: statusFilter.value || undefined })
    rows.value = res.data
    page.value = res
  } catch (err) {
    loadError.value = wfErrorMessage(err, 'Không tải được hồ sơ nhân viên')
  } finally {
    loading.value = false
  }
}

function resetForm(e: Employee | null) {
  Object.assign(form, {
    employeeCode: e?.employeeCode ?? '',
    department: e?.department ?? '',
    position: e?.position ?? '',
    storeCodes: e?.storeCodes.join(', ') ?? '',
    status: e?.status ?? 'ACTIVE',
    joinedOn: e?.joinedOn ?? vnToday(),
    endedOn: e?.endedOn ?? '',
    reason: '',
  })
  formError.value = ''
}

function openCreate() {
  editing.value = null
  pickedUser.value = null
  userSearch.value = ''
  userResults.value = []
  resetForm(null)
  formOpen.value = true
  void reloadDirectory()
}

function openEdit(e: Employee) {
  editing.value = e
  resetForm(e)
  formOpen.value = true
}

function openHistory(e: Employee) {
  historyRow.value = e
  historyOpen.value = true
}

function onUserSearch() {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(searchUsers, 300)
}

async function searchUsers() {
  const q = userSearch.value.trim()
  const seq = ++searchSeq
  if (!q) {
    userResults.value = []
    return
  }
  userSearching.value = true
  userSearchError.value = ''
  try {
    const res: unknown = await userService.getAll({ search: q, status: true, limit: 20 })
    if (seq !== searchSeq) return
    const data = res && typeof res === 'object' && 'data' in res ? (res as { data: unknown }).data : []
    userResults.value = (Array.isArray(data) ? (data as UserOption[]) : []).filter((u) => ELIGIBLE_ROLES.includes(u.role) && u.status !== false)
  } catch (err) {
    if (seq === searchSeq) userSearchError.value = wfErrorMessage(err, 'Không tìm được tài khoản')
  } finally {
    if (seq === searchSeq) userSearching.value = false
  }
}

function validate(): string {
  if (!editing.value && !pickedUser.value) return 'Vui lòng chọn tài khoản đăng nhập của nhân viên'
  const code = form.employeeCode.trim().toUpperCase()
  if (!CODE.test(code)) return 'Mã nhân viên 2–40 ký tự: chữ in hoa, số, “-” hoặc “_”, bắt đầu bằng chữ/số'
  if (!form.department.trim()) return 'Vui lòng nhập bộ phận'
  if (!form.position.trim()) return 'Vui lòng nhập chức vụ'
  if (!form.joinedOn) return 'Vui lòng chọn ngày vào làm'
  if (form.status === 'TERMINATED' && !form.endedOn) return 'Nhân viên đã nghỉ việc phải có ngày nghỉ'
  if (form.status === 'TERMINATED' && form.endedOn < form.joinedOn) return 'Ngày nghỉ không được trước ngày vào làm'
  const stores = storeList()
  if (stores.length > 20) return 'Tối đa 20 mã cửa hàng'
  if (stores.some((s) => !STORE.test(s))) return 'Mã cửa hàng chỉ gồm chữ in hoa, số, “-” hoặc “_”'
  return reasonError(form.reason)
}

function storeList(): string[] {
  return [...new Set(form.storeCodes.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean))]
}

async function submit() {
  if (busy.value) return
  formError.value = validate()
  if (formError.value) return
  const profile = {
    employeeCode: form.employeeCode.trim().toUpperCase(),
    department: form.department.trim(),
    position: form.position.trim(),
    storeCodes: storeList(),
    status: form.status,
    joinedOn: form.joinedOn,
    // Only TERMINATED profiles carry an end date (backend rule).
    ...(form.status === 'TERMINATED' ? { endedOn: form.endedOn } : {}),
    reason: form.reason.trim(),
  }
  busy.value = true
  try {
    if (editing.value) {
      await workforceService.updateEmployee(editing.value._id, { ...profile, expectedRevision: editing.value.revision })
      toast.success('Đã cập nhật hồ sơ')
    } else {
      await workforceService.createEmployee({ ...profile, userId: pickedUser.value!._id })
      toast.success('Đã tạo hồ sơ nhân viên')
    }
    formOpen.value = false
    await Promise.all([load(editing.value ? (page.value?.page ?? 1) : 1), reloadDirectory()])
  } catch (err) {
    formError.value = wfErrorMessage(err, 'Không lưu được hồ sơ, vui lòng thử lại')
  } finally {
    busy.value = false
  }
}

onMounted(() => {
  void load(1)
  void reloadDirectory()
})
onBeforeUnmount(() => clearTimeout(searchTimer))
</script>
