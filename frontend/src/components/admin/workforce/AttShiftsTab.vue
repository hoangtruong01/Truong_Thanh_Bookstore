<template>
  <div class="space-y-6">
    <!-- Shift definitions -->
    <section class="space-y-3" aria-labelledby="shift-defs-title">
      <div class="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 id="shift-defs-title" class="text-sm font-bold text-slate-900">Danh sách ca</h3>
          <p class="text-xs text-slate-500">Giờ theo giờ Việt Nam. Ca qua đêm kết thúc vào ngày hôm sau. Không lưu đơn giá hay phụ cấp.</p>
        </div>
        <div class="flex gap-2">
          <select v-model="activeFilter" :class="[INPUT_CLASS, 'w-40']" aria-label="Lọc ca" @change="loadShifts(1)">
            <option value="">Tất cả ca</option>
            <option value="true">Đang dùng</option>
            <option value="false">Ngừng dùng</option>
          </select>
          <button type="button" :class="BTN_PRIMARY" data-test="open-shift-create" @click="openShift(null)">+ Thêm ca</button>
        </div>
      </div>
      <p v-if="shiftError" class="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-sm text-rose-700" role="alert">{{ shiftError }}</p>

      <div class="hidden md:block">
        <DataTable :columns="shiftColumns" :items="shifts" :loading="shiftLoading" empty-text="Chưa có ca làm việc nào." empty-subtext="Bấm “Thêm ca” để tạo ca đầu tiên.">
          <template #cell(code)="{ row }"><span class="font-bold text-slate-900">{{ row.code }}</span></template>
          <template #cell(time)="{ row }"><span class="tabular-nums">{{ row.startTime }} – {{ row.endTime }}</span><span v-if="row.overnight" class="ml-1 text-[11px] text-indigo-700 font-semibold">qua đêm</span></template>
          <template #cell(breakMinutes)="{ row }">{{ row.breakMinutes }} phút</template>
          <template #cell(active)="{ row }">
            <span :class="['px-2 py-0.5 rounded-full text-[11px] font-bold', row.active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500']">{{ row.active ? 'Đang dùng' : 'Ngừng dùng' }}</span>
          </template>
          <template #cell(actions)="{ row }">
            <RowActions :actions="[{ key: 'edit', label: 'Sửa', icon: 'edit', placement: 'primary', onSelect: () => openShift(row) }]" />
          </template>
        </DataTable>
      </div>
      <div class="md:hidden space-y-2">
        <div v-if="shiftLoading" class="h-20 bg-slate-100 rounded-2xl animate-pulse"></div>
        <p v-else-if="!shifts.length" class="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">Chưa có ca làm việc nào.</p>
        <div v-for="row in shiftLoading ? [] : shifts" :key="row._id" :class="[CARD_CLASS, 'p-4 flex items-center justify-between gap-3']">
          <div class="min-w-0">
            <p class="text-sm font-bold text-slate-900">{{ row.code }} · {{ row.name }}</p>
            <p class="text-xs text-slate-500 tabular-nums">{{ row.startTime }} – {{ row.endTime }}{{ row.overnight ? ' (qua đêm)' : '' }} · nghỉ {{ row.breakMinutes }}p · {{ row.active ? 'Đang dùng' : 'Ngừng dùng' }}</p>
          </div>
          <button type="button" :class="BTN_SECONDARY" @click="openShift(row)">Sửa</button>
        </div>
      </div>
      <WfPager :page="shiftPage" :disabled="shiftLoading" @go="loadShifts" />
    </section>

    <!-- Assignments -->
    <section class="space-y-3" aria-labelledby="assign-title">
      <div>
        <h3 id="assign-title" class="text-sm font-bold text-slate-900">Gán ca theo ngày</h3>
        <p class="text-xs text-slate-500">Mỗi nhân viên một ca mỗi ngày. Đổi ca của ngày đã gán bằng nút “Đổi ca”.</p>
      </div>
      <div :class="[CARD_CLASS, 'p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr_auto] gap-3 items-end']">
        <label class="block min-w-0">
          <span :class="LABEL_CLASS">Nhân viên</span>
          <EmployeeSelect v-model="assignFilters.employeeId" all-label="Tất cả nhân viên" />
        </label>
        <label class="block">
          <span :class="LABEL_CLASS">Từ ngày</span>
          <input v-model="assignFilters.from" type="date" :class="INPUT_CLASS" />
        </label>
        <label class="block">
          <span :class="LABEL_CLASS">Đến ngày</span>
          <input v-model="assignFilters.to" type="date" :class="INPUT_CLASS" />
        </label>
        <div class="flex gap-2">
          <button type="button" :class="BTN_SECONDARY" @click="loadAssignments(1)">Xem</button>
          <button type="button" :class="BTN_PRIMARY" data-test="open-assign" @click="openAssign(null)">+ Gán ca</button>
        </div>
      </div>
      <p v-if="assignError" class="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-sm text-rose-700" role="alert">{{ assignError }}</p>

      <div class="hidden md:block">
        <DataTable :columns="assignColumns" :items="assignments" :loading="assignLoading" empty-text="Chưa gán ca nào trong khoảng này.">
          <template #cell(workDate)="{ row }">{{ weekdayOf(row.workDate) }} {{ formatDay(row.workDate) }}</template>
          <template #cell(employee)="{ row }"><span class="font-semibold text-slate-900">{{ nameOf(row.employee) }}</span></template>
          <template #cell(shift)="{ row }">
            <template v-if="row.shift">{{ row.shift.code }} · {{ row.shift.name }} <span class="text-slate-400 tabular-nums">{{ row.shift.startTime }}–{{ row.shift.endTime }}</span></template>
            <span v-else class="text-slate-400">Ca không còn tồn tại</span>
          </template>
          <template #cell(actions)="{ row }">
            <RowActions :actions="[{ key: 'reassign', label: 'Đổi ca', icon: 'edit', placement: 'primary', onSelect: () => openAssign(row) }]" />
          </template>
        </DataTable>
      </div>
      <div class="md:hidden space-y-2">
        <div v-if="assignLoading" class="h-20 bg-slate-100 rounded-2xl animate-pulse"></div>
        <p v-else-if="!assignments.length" class="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">Chưa gán ca nào trong khoảng này.</p>
        <div v-for="row in assignLoading ? [] : assignments" :key="row._id" :class="[CARD_CLASS, 'p-4 flex items-center justify-between gap-3']">
          <div class="min-w-0">
            <p class="text-sm font-bold text-slate-900 truncate">{{ nameOf(row.employee) }}</p>
            <p class="text-xs text-slate-500">{{ weekdayOf(row.workDate) }} {{ formatDay(row.workDate) }} · {{ row.shift ? `${row.shift.code} ${row.shift.startTime}–${row.shift.endTime}` : '—' }}</p>
          </div>
          <button type="button" :class="BTN_SECONDARY" @click="openAssign(row)">Đổi ca</button>
        </div>
      </div>
      <WfPager :page="assignPage" :disabled="assignLoading" @go="loadAssignments" />
    </section>

    <!-- Shift create / edit -->
    <FormModal v-model="shiftOpen" :title="editing ? `Sửa ca ${editing.code}` : 'Thêm ca làm việc'" size="md" :loading="busy" hide-footer>
      <form class="space-y-3" novalidate data-test="shift-form" @submit.prevent="submitShift">
        <div class="grid grid-cols-2 gap-3">
          <label class="block">
            <span :class="LABEL_CLASS">Mã ca *</span>
            <input v-model="shiftForm.code" type="text" maxlength="20" :disabled="!!editing" :class="INPUT_CLASS" placeholder="VD: SANG" />
          </label>
          <label class="block">
            <span :class="LABEL_CLASS">Tên ca *</span>
            <input v-model="shiftForm.name" type="text" maxlength="100" :class="INPUT_CLASS" placeholder="Ca sáng" />
          </label>
          <label class="block">
            <span :class="LABEL_CLASS">Bắt đầu *</span>
            <input v-model="shiftForm.startTime" type="time" :class="INPUT_CLASS" />
          </label>
          <label class="block">
            <span :class="LABEL_CLASS">Kết thúc *</span>
            <input v-model="shiftForm.endTime" type="time" :class="INPUT_CLASS" />
          </label>
          <label class="block">
            <span :class="LABEL_CLASS">Nghỉ giữa ca (phút)</span>
            <input v-model.number="shiftForm.breakMinutes" type="number" min="0" max="720" step="1" :class="INPUT_CLASS" />
          </label>
          <label class="flex items-center gap-2 min-h-11 mt-5">
            <input v-model="shiftForm.overnight" type="checkbox" class="w-5 h-5 rounded border-slate-300" />
            <span class="text-sm text-slate-700">Ca qua đêm</span>
          </label>
        </div>
        <template v-if="editing">
          <label class="flex items-center gap-2 min-h-11">
            <input v-model="shiftForm.active" type="checkbox" class="w-5 h-5 rounded border-slate-300" />
            <span class="text-sm text-slate-700">Đang sử dụng (bỏ chọn để ngừng gán ca này)</span>
          </label>
          <label class="block">
            <span :class="LABEL_CLASS">Lý do thay đổi *</span>
            <textarea v-model="shiftForm.reason" rows="2" maxlength="500" :class="INPUT_CLASS"></textarea>
          </label>
          <p class="text-xs text-amber-700">Thay đổi giờ ca áp dụng cho mọi ngày đã gán ca này khi xem bảng công.</p>
        </template>
        <p v-if="shiftFormError" class="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700" role="alert">{{ shiftFormError }}</p>
        <div class="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
          <button type="button" :class="BTN_SECONDARY" :disabled="busy" @click="shiftOpen = false">Hủy bỏ</button>
          <button type="submit" :class="BTN_PRIMARY" :disabled="busy">{{ editing ? 'Lưu thay đổi' : 'Tạo ca' }}</button>
        </div>
      </form>
    </FormModal>

    <!-- Assign -->
    <FormModal v-model="assignOpen" :title="reassigning ? 'Đổi ca' : 'Gán ca'" size="md" :loading="busy" hide-footer>
      <form class="space-y-3" novalidate data-test="assign-form" @submit.prevent="submitAssign">
        <label class="block">
          <span :class="LABEL_CLASS">Nhân viên *</span>
          <EmployeeSelect v-model="assignForm.employeeId" :disabled="!!reassigning" />
        </label>
        <div class="grid grid-cols-2 gap-3">
          <label class="block">
            <span :class="LABEL_CLASS">Ngày *</span>
            <input v-model="assignForm.workDate" type="date" :disabled="!!reassigning" :class="INPUT_CLASS" />
          </label>
          <label class="block">
            <span :class="LABEL_CLASS">Ca *</span>
            <select v-model="assignForm.shiftId" :class="INPUT_CLASS">
              <option value="" disabled>{{ activeShifts.length ? 'Chọn ca' : 'Chưa có ca đang dùng' }}</option>
              <option v-for="s in activeShifts" :key="s._id" :value="s._id">{{ s.code }} · {{ s.startTime }}–{{ s.endTime }}</option>
            </select>
          </label>
        </div>
        <label class="block">
          <span :class="LABEL_CLASS">Lý do *</span>
          <textarea v-model="assignForm.reason" rows="2" maxlength="500" :class="INPUT_CLASS"></textarea>
        </label>
        <p v-if="assignFormError" class="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700" role="alert">{{ assignFormError }}</p>
        <div class="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
          <button type="button" :class="BTN_SECONDARY" :disabled="busy" @click="assignOpen = false">Hủy bỏ</button>
          <button type="submit" :class="BTN_PRIMARY" :disabled="busy">{{ reassigning ? 'Đổi ca' : 'Gán ca' }}</button>
        </div>
      </form>
    </FormModal>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useToast } from 'vue-toastification'
import DataTable from '@/components/DataTable.vue'
import FormModal from '@/components/FormModal.vue'
import RowActions from '@/components/RowActions.vue'
import EmployeeSelect from './EmployeeSelect.vue'
import WfPager from './WfPager.vue'
import { workforceService, wfErrorMessage } from '@/services/workforce.service'
import type { Paged, Shift, ShiftAssignment } from '@/types/workforce'
import { addDays, BTN_PRIMARY, BTN_SECONDARY, CARD_CLASS, INPUT_CLASS, LABEL_CLASS, formatDay, reasonError, vnToday, weekdayOf } from './wfUi'
import { useEmployeeDirectory } from './useEmployeeDirectory'

const shiftColumns = [
  { key: 'code', label: 'Mã' },
  { key: 'name', label: 'Tên ca' },
  { key: 'time', label: 'Giờ' },
  { key: 'breakMinutes', label: 'Nghỉ giữa ca' },
  { key: 'active', label: 'Trạng thái' },
  { key: 'actions', label: '', align: 'right' as const },
]
const assignColumns = [
  { key: 'workDate', label: 'Ngày' },
  { key: 'employee', label: 'Nhân viên' },
  { key: 'shift', label: 'Ca' },
  { key: 'actions', label: '', align: 'right' as const },
]
const HM = /^([01]\d|2[0-3]):[0-5]\d$/

const toast = useToast()
const { nameOf, ensureLoaded } = useEmployeeDirectory()
const busy = ref(false)

// Shifts
const shifts = ref<Shift[]>([])
const shiftPage = ref<Paged<Shift> | null>(null)
const shiftLoading = ref(false)
const shiftError = ref('')
const activeFilter = ref<'' | 'true' | 'false'>('')
const allActiveShifts = ref<Shift[]>([])
const activeShifts = computed(() => allActiveShifts.value)
const shiftOpen = ref(false)
const editing = ref<Shift | null>(null)
const shiftForm = reactive({ code: '', name: '', startTime: '08:00', endTime: '17:00', overnight: false, breakMinutes: 60 as number | '', active: true, reason: '' })
const shiftFormError = ref('')

// Assignments
const today = vnToday()
const assignFilters = reactive({ employeeId: '', from: today, to: addDays(today, 6) })
const assignments = ref<ShiftAssignment[]>([])
const assignPage = ref<Paged<ShiftAssignment> | null>(null)
const assignLoading = ref(false)
const assignError = ref('')
const assignOpen = ref(false)
const reassigning = ref<ShiftAssignment | null>(null)
const assignForm = reactive({ employeeId: '', workDate: today, shiftId: '', reason: '' })
const assignFormError = ref('')

async function loadShifts(p = 1) {
  shiftLoading.value = true
  shiftError.value = ''
  try {
    const res = await workforceService.listShifts({ page: p, limit: 50, active: activeFilter.value === '' ? undefined : activeFilter.value === 'true' })
    shifts.value = res.data
    shiftPage.value = res
  } catch (err) {
    shiftError.value = wfErrorMessage(err, 'Không tải được danh sách ca')
  } finally {
    shiftLoading.value = false
  }
}

async function loadActiveShifts() {
  try {
    allActiveShifts.value = (await workforceService.listShifts({ active: true, limit: 100 })).data
  } catch {
    allActiveShifts.value = []
  }
}

async function loadAssignments(p = 1) {
  assignLoading.value = true
  assignError.value = ''
  try {
    const res = await workforceService.listAssignments({
      page: p,
      limit: 50,
      from: assignFilters.from || undefined,
      to: assignFilters.to || undefined,
      employeeId: assignFilters.employeeId || undefined,
    })
    assignments.value = res.data
    assignPage.value = res
  } catch (err) {
    assignError.value = wfErrorMessage(err, 'Không tải được lịch gán ca')
  } finally {
    assignLoading.value = false
  }
}

function openShift(row: Shift | null) {
  editing.value = row
  shiftFormError.value = ''
  Object.assign(
    shiftForm,
    row
      ? { code: row.code, name: row.name, startTime: row.startTime, endTime: row.endTime, overnight: row.overnight, breakMinutes: row.breakMinutes, active: row.active, reason: '' }
      : { code: '', name: '', startTime: '08:00', endTime: '17:00', overnight: false, breakMinutes: 60, active: true, reason: '' },
  )
  shiftOpen.value = true
}

async function submitShift() {
  if (busy.value) return
  shiftFormError.value = ''
  const breakMinutes = Number(shiftForm.breakMinutes)
  if (!editing.value && !/^[A-Za-z0-9_-]{1,20}$/.test(shiftForm.code.trim())) return void (shiftFormError.value = 'Mã ca gồm chữ, số, “-” hoặc “_”, tối đa 20 ký tự')
  if (!shiftForm.name.trim()) return void (shiftFormError.value = 'Vui lòng nhập tên ca')
  if (!HM.test(shiftForm.startTime) || !HM.test(shiftForm.endTime)) return void (shiftFormError.value = 'Giờ bắt đầu/kết thúc theo dạng HH:mm')
  if (!Number.isInteger(breakMinutes) || breakMinutes < 0 || breakMinutes > 720) return void (shiftFormError.value = 'Phút nghỉ là số nguyên từ 0 đến 720')
  if (editing.value) {
    const rErr = reasonError(shiftForm.reason)
    if (rErr) return void (shiftFormError.value = rErr)
  }
  busy.value = true
  try {
    if (editing.value) {
      await workforceService.updateShift(editing.value._id, {
        name: shiftForm.name.trim(),
        startTime: shiftForm.startTime,
        endTime: shiftForm.endTime,
        overnight: shiftForm.overnight,
        breakMinutes,
        active: shiftForm.active,
        expectedRevision: editing.value.revision,
        reason: shiftForm.reason.trim(),
      })
      toast.success('Đã cập nhật ca')
    } else {
      await workforceService.createShift({
        code: shiftForm.code.trim(),
        name: shiftForm.name.trim(),
        startTime: shiftForm.startTime,
        endTime: shiftForm.endTime,
        overnight: shiftForm.overnight,
        breakMinutes,
      })
      toast.success('Đã tạo ca')
    }
    shiftOpen.value = false
    await Promise.all([loadShifts(shiftPage.value?.page ?? 1), loadActiveShifts(), loadAssignments(assignPage.value?.page ?? 1)])
  } catch (err) {
    shiftFormError.value = wfErrorMessage(err, 'Không lưu được ca, vui lòng thử lại')
  } finally {
    busy.value = false
  }
}

function openAssign(row: ShiftAssignment | null) {
  reassigning.value = row
  assignFormError.value = ''
  Object.assign(
    assignForm,
    row
      ? { employeeId: row.employee, workDate: row.workDate, shiftId: row.shift?._id ?? '', reason: '' }
      : { employeeId: assignFilters.employeeId, workDate: assignFilters.from || today, shiftId: '', reason: '' },
  )
  assignOpen.value = true
}

async function submitAssign() {
  if (busy.value) return
  assignFormError.value = ''
  if (!assignForm.employeeId) return void (assignFormError.value = 'Vui lòng chọn nhân viên')
  if (!assignForm.workDate) return void (assignFormError.value = 'Vui lòng chọn ngày')
  if (!assignForm.shiftId) return void (assignFormError.value = 'Vui lòng chọn ca')
  const rErr = reasonError(assignForm.reason)
  if (rErr) return void (assignFormError.value = rErr)
  // Changing an existing day requires its revision (CAS); a new day must omit it.
  const existing =
    reassigning.value ?? assignments.value.find((a) => a.employee === assignForm.employeeId && a.workDate === assignForm.workDate) ?? null
  busy.value = true
  try {
    await workforceService.assignShift({
      employeeId: assignForm.employeeId,
      workDate: assignForm.workDate,
      shiftId: assignForm.shiftId,
      ...(existing ? { expectedRevision: existing.revision } : {}),
      reason: assignForm.reason.trim(),
    })
    toast.success(existing ? 'Đã đổi ca' : 'Đã gán ca')
    assignOpen.value = false
    await loadAssignments(assignPage.value?.page ?? 1)
  } catch (err) {
    assignFormError.value = wfErrorMessage(err, 'Không gán được ca, vui lòng thử lại')
  } finally {
    busy.value = false
  }
}

onMounted(() => {
  void ensureLoaded()
  void loadShifts(1)
  void loadActiveShifts()
  void loadAssignments(1)
})
</script>
