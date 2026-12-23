<template>
  <!-- "Việc của tôi" — trang đầu của nhân viên (mockup docs/mockups/role-based-layouts.html, duyệt 23/12/2026) -->
  <div class="space-y-6">
    <header>
      <p class="text-sm text-slate-500 dark:text-slate-400">{{ todayLabel }}</p>
      <h1 class="text-xl font-extrabold text-slate-900 dark:text-white">Xin chào, {{ displayName }}</h1>
    </header>

    <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <ClockCard title="Chấm công hôm nay" />
      <MyRequestsCard title="Đơn nghỉ & tăng ca của tôi" :limit="3" />
    </div>

    <PendingWorkStrip />

    <section v-if="shortcuts.length" aria-labelledby="my-work-shortcuts">
      <h2 id="my-work-shortcuts" class="mb-3 text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
        Lối tắt
      </h2>
      <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <router-link
          v-for="s in shortcuts"
          :key="s.to"
          :to="s.to"
          :data-testid="`shortcut-${s.key}`"
          class="flex min-h-[56px] items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-800 hover:border-blue-300 hover:bg-blue-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
        >
          <span>{{ s.label }}</span>
          <span class="text-xs font-normal text-slate-500 dark:text-slate-400">{{ s.hint }}</span>
        </router-link>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useAuthStore } from '@/stores/auth'
import PendingWorkStrip from '@/components/admin/PendingWorkStrip.vue'
import ClockCard from '@/components/admin/workforce/ClockCard.vue'
import MyRequestsCard from '@/components/admin/workforce/MyRequestsCard.vue'

const auth = useAuthStore()

const displayName = computed(() => auth.user?.fullName || auth.user?.email || 'bạn')

const todayLabel = new Intl.DateTimeFormat('vi-VN', {
  weekday: 'long',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
}).format(new Date())

const isAdmin = computed(() => auth.user?.role === 'ADMIN' || auth.user?.role === 'SUPER_ADMIN')
const can = (perm: string) => isAdmin.value || (auth.user?.permissions || []).includes(perm)

const shortcuts = computed(() => {
  const list: Array<{ key: string; label: string; hint: string; to: string }> = []
  if (can('POS_ACCESS')) list.push({ key: 'pos', label: 'Mở POS', hint: 'Toàn màn hình', to: '/admin/pos?focus=1' })
  if (can('MANAGE_ORDERS')) list.push({ key: 'orders', label: 'Tra cứu đơn', hint: 'Đơn hàng', to: '/admin/orders' })
  if (can('VIEW_REPORTS')) list.push({ key: 'reports', label: 'Báo cáo', hint: 'Doanh thu, tồn kho', to: '/admin/reports' })
  return list
})
</script>
