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
  async function mountAs(role: string, permissions: string[], start = '/admin/dashboard') {
    setActivePinia(createPinia())
    localStorage.clear()
    useAuthStore().user = { id: 'u1', fullName: 'Nhân viên', role, permissions } as any
    const router = createRouter({
      history: createWebHistory(),
      routes: ['/admin/dashboard', '/admin/my-work', '/admin/orders', '/admin/pos', '/admin/users', '/admin/warehouses', '/'].map((path) => ({
        path,
        component: { template: '<div />' },
      })),
    })
    router.push(start)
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

  it('staff sees Việc của tôi and the personal group, not admin HR pages', async () => {
    const wrapper = await mountAs('STAFF', ['MANAGE_ORDERS'])
    const sidebar = wrapper.find('aside').text()
    expect(sidebar).toContain('Việc của tôi')
    expect(sidebar).toContain('Chấm công của tôi')
    expect(sidebar).not.toContain('Tổng quan')
    expect(sidebar).not.toContain('Chấm công & Ca')
    expect(sidebar).not.toContain('Hồ sơ nhân viên')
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

  it('mobile tab bar: staff gets Việc của tôi / Đơn hàng / Chấm công + Thêm', async () => {
    const wrapper = await mountAs('STAFF', ['MANAGE_ORDERS'])
    const tabs = wrapper.find('[data-testid="admin-mobile-tabs"]').text()
    expect(tabs).toContain('Việc của tôi')
    expect(tabs).toContain('Đơn hàng')
    expect(tabs).toContain('Chấm công')
    expect(tabs).toContain('Thêm')
    expect(tabs).not.toContain('POS')
  })

  it('mobile tab bar: admin gets Tổng quan / Đơn hàng / POS + Thêm', async () => {
    const wrapper = await mountAs('ADMIN', [])
    const tabs = wrapper.find('[data-testid="admin-mobile-tabs"]').text()
    expect(tabs).toContain('Tổng quan')
    expect(tabs).toContain('POS')
    expect(tabs).not.toContain('Chấm công')
  })

  it('?focus=1 hides the shell; exit button restores it and drops the query', async () => {
    const wrapper = await mountAs('ADMIN', [], '/admin/pos?focus=1')
    const router = (wrapper.vm as any).$router
    expect(wrapper.find('aside').attributes('style')).toContain('display: none')
    await wrapper.find('[data-testid="exit-focus-mode"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('aside').attributes('style') ?? '').not.toContain('display: none')
    expect(router.currentRoute.value.query.focus).toBeUndefined()
    expect(router.currentRoute.value.path).toBe('/admin/pos')
  })
})
