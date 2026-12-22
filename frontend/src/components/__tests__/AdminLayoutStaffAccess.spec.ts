import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { ref } from 'vue'
import { createRouter, createWebHistory } from 'vue-router'
import { createPinia, setActivePinia } from 'pinia'
import AdminLayout from '@/layouts/AdminLayout.vue'
import { useAuthStore } from '@/stores/auth'
import warehouseService from '@/services/warehouse.service'

const locale = ref('vi')
vi.mock('vue-i18n', () => ({ useI18n: () => ({ locale }) }))
vi.mock('@/services/report.service', () => ({
  reportService: { getNotifications: vi.fn().mockResolvedValue({ data: [] }) },
}))
vi.mock('@/services/warehouse.service', () => ({
  default: { getMode: vi.fn().mockResolvedValue({ singleWarehouseMode: true }) },
}))
vi.mock('@/components/ProfileModal.vue', () => ({
  default: { name: 'ProfileModal', props: ['isOpen'], template: '<div />' },
}))

// UI audit 22/12: staff saw "Người dùng & Phân quyền" and a 403 toast from GET /warehouses/mode.
describe('AdminLayout — staff access', () => {
  async function mountAs(role: string, permissions: string[]) {
    setActivePinia(createPinia())
    localStorage.clear()
    useAuthStore().user = { id: 'u1', fullName: 'Nhân viên', role, permissions } as any
    const router = createRouter({
      history: createWebHistory(),
      routes: ['/admin/dashboard', '/admin/orders', '/admin/users', '/admin/warehouses', '/'].map((path) => ({
        path,
        component: { template: '<div />' },
      })),
    })
    router.push('/admin/dashboard')
    await router.isReady()
    const wrapper = mount(AdminLayout, { global: { plugins: [router], stubs: { 'router-view': true } } })
    await flushPromises()
    return wrapper
  }

  beforeEach(() => vi.mocked(warehouseService.getMode).mockClear())

  it('staff without MANAGE_INVENTORY: no Users entry, no warehouse-mode request', async () => {
    const wrapper = await mountAs('STAFF', ['MANAGE_ORDERS', 'VIEW_REPORTS'])
    const sidebar = wrapper.find('aside').text()
    expect(sidebar).toContain('Đơn hàng')
    expect(sidebar).not.toContain('Người dùng & Phân quyền')
    expect(warehouseService.getMode).not.toHaveBeenCalled()
  })

  it('staff with MANAGE_INVENTORY loads the warehouse mode quietly', async () => {
    await mountAs('STAFF', ['MANAGE_INVENTORY'])
    expect(warehouseService.getMode).toHaveBeenCalledWith({ skipGlobalToast: true })
  })

  it('admin keeps the Users entry and loads the warehouse mode', async () => {
    const wrapper = await mountAs('ADMIN', [])
    expect(wrapper.find('aside').text()).toContain('Người dùng & Phân quyền')
    expect(warehouseService.getMode).toHaveBeenCalledTimes(1)
  })
})
