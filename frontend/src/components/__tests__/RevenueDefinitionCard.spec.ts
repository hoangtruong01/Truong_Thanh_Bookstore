import { describe, it, expect, vi, beforeEach } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import RevenueDefinitionCard from '../RevenueDefinitionCard.vue'
import ConfirmModal from '../ConfirmModal.vue'
import { useAuthStore } from '@/stores/auth'

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }))
vi.mock('vue-toastification', () => ({ useToast: () => toast }))

const api = vi.hoisted(() => ({ getSettings: vi.fn(), updateSettings: vi.fn() }))
vi.mock('@/services/report.service', () => ({ reportService: api }))

const history = [
  {
    field: 'revenueIncludesShipping',
    from: false,
    to: true,
    changedByName: 'Quản trị A',
    changedAt: '2026-12-15T03:20:00.000Z',
  },
]

async function mountAs(role: string, settings = { revenueIncludesShipping: true, history }) {
  setActivePinia(createPinia())
  const auth = useAuthStore()
  auth.user = { _id: 'u1', role, fullName: 'U' } as never
  api.getSettings.mockResolvedValue({ data: settings })
  const wrapper = mount(RevenueDefinitionCard)
  await flushPromises()
  return wrapper
}

describe('DI-01: RevenueDefinitionCard', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows an accessible switch for ADMIN reflecting the stored setting', async () => {
    const wrapper = await mountAs('ADMIN')
    const sw = wrapper.get('[data-test="shipping-switch"]')
    expect(sw.attributes('role')).toBe('switch')
    expect(sw.attributes('aria-checked')).toBe('true')
    expect(wrapper.find('[data-test="shipping-readonly"]').exists()).toBe(false)
    expect(wrapper.get('[data-test="settings-last-change"]').text()).toContain('Quản trị A')
    expect(wrapper.emitted('loaded')?.[0]).toEqual([true])
  })

  it('shows a read-only label (no switch) for STAFF', async () => {
    const wrapper = await mountAs('STAFF', { revenueIncludesShipping: false, history: [] })
    expect(wrapper.find('[data-test="shipping-switch"]').exists()).toBe(false)
    expect(wrapper.get('[data-test="shipping-readonly"]').text()).toContain('không gồm phí ship')
    expect(wrapper.get('[data-test="settings-formula"]').find('.line-through').exists()).toBe(true)
  })

  it('asks for confirmation before saving, then saves the opposite value and emits changed', async () => {
    const wrapper = await mountAs('ADMIN')
    api.updateSettings.mockResolvedValue({ data: { revenueIncludesShipping: false, history } })

    await wrapper.get('[data-test="shipping-switch"]').trigger('click')
    expect(api.updateSettings).not.toHaveBeenCalled()
    const modal = wrapper.findComponent(ConfirmModal)
    expect(modal.props('isOpen')).toBe(true)

    modal.vm.$emit('confirm')
    await flushPromises()

    expect(api.updateSettings).toHaveBeenCalledWith({ revenueIncludesShipping: false })
    expect(wrapper.emitted('changed')?.[0]).toEqual([false])
    expect(wrapper.get('[data-test="shipping-switch"]').attributes('aria-checked')).toBe('false')
    expect(toast.success).toHaveBeenCalled()
  })

  it('cancelling the confirmation changes nothing', async () => {
    const wrapper = await mountAs('ADMIN')
    await wrapper.get('[data-test="shipping-switch"]').trigger('click')
    wrapper.findComponent(ConfirmModal).vm.$emit('cancel')
    await flushPromises()
    expect(api.updateSettings).not.toHaveBeenCalled()
    expect(wrapper.findComponent(ConfirmModal).props('isOpen')).toBe(false)
  })

  it('keeps the old value and explains a 403 from the server', async () => {
    const wrapper = await mountAs('ADMIN')
    api.updateSettings.mockRejectedValue({ response: { status: 403 } })
    await wrapper.get('[data-test="shipping-switch"]').trigger('click')
    wrapper.findComponent(ConfirmModal).vm.$emit('confirm')
    await flushPromises()
    expect(toast.error).toHaveBeenCalledWith('Chỉ quản trị viên mới được đổi cách tính doanh thu')
    expect(wrapper.get('[data-test="shipping-switch"]').attributes('aria-checked')).toBe('true')
    expect(wrapper.emitted('changed')).toBeUndefined()
  })

  it('shows a retryable error state when settings cannot be loaded', async () => {
    setActivePinia(createPinia())
    api.getSettings.mockRejectedValueOnce(new Error('network'))
    const wrapper = mount(RevenueDefinitionCard)
    await flushPromises()
    expect(wrapper.find('[data-test="settings-error"]').exists()).toBe(true)

    api.getSettings.mockResolvedValueOnce({ data: { revenueIncludesShipping: true, history: [] } })
    await wrapper.get('[data-test="settings-error"] button').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-test="settings-error"]').exists()).toBe(false)
  })

  it('toggles the change history list', async () => {
    const wrapper = await mountAs('ADMIN')
    expect(wrapper.find('[data-test="settings-history"]').exists()).toBe(false)
    await wrapper.get('[aria-controls="revenue-definition-history"]').trigger('click')
    expect(wrapper.get('[data-test="settings-history"]').text()).toContain('bật tính phí vận chuyển')
  })
})
