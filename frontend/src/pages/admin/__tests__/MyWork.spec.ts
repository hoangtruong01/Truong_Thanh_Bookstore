import { describe, it, expect, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { useAuthStore } from '@/stores/auth'
import MyWork from '@/pages/admin/MyWork.vue'

vi.mock('@/components/admin/workforce/ClockCard.vue', () => ({ default: { name: 'ClockCard', template: '<div data-testid="clock-card" />' } }))
vi.mock('@/components/admin/workforce/MyRequestsCard.vue', () => ({ default: { name: 'MyRequestsCard', template: '<div data-testid="my-requests-card" />' } }))
vi.mock('@/utils/api', () => ({ default: { get: vi.fn(() => Promise.resolve({ data: { data: [], meta: { total: 0 } } })) } }))

function mountAs(role: string, permissions: string[]) {
  setActivePinia(createPinia())
  useAuthStore().user = { id: 'u', role, permissions, fullName: 'Nguyễn Văn A', email: 'a@x.vn' } as any
  return mount(MyWork, { global: { stubs: { RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } } } })
}

describe('MyWork', () => {
  it('greets the user and shows only permitted shortcuts', () => {
    const w = mountAs('STAFF', ['MANAGE_ORDERS'])
    expect(w.text()).toContain('Xin chào, Nguyễn Văn A')
    expect(w.find('[data-testid="shortcut-orders"]').exists()).toBe(true)
    expect(w.find('[data-testid="shortcut-pos"]').exists()).toBe(false)
    expect(w.find('[data-testid="shortcut-reports"]').exists()).toBe(false)
    expect(w.find('[data-testid="clock-card"]').exists()).toBe(true)
    expect(w.find('[data-testid="my-requests-card"]').exists()).toBe(true)
  })

  it('POS shortcut opens POS in focus mode', () => {
    const w = mountAs('STAFF', ['POS_ACCESS'])
    expect(w.find('[data-testid="shortcut-pos"]').attributes('href')).toBe('/admin/pos?focus=1')
  })
})
