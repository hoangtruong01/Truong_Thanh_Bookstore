import { describe, it, expect, vi, afterEach } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import RowActions from '../RowActions.vue'
import ConfirmModal from '../ConfirmModal.vue'
import type { RowAction } from '../rowActions'

const RouterLinkStub = { props: ['to'], template: '<a :href="String(to)"><slot /></a>' }

function mountActions(actions: RowAction[], props: Record<string, unknown> = {}) {
  return mount(RowActions, {
    props: { actions, ...props },
    attachTo: document.body,
    global: { stubs: { RouterLink: RouterLinkStub } },
  })
}

const dropdown = () => document.body.querySelector('[data-test="row-actions-dropdown"]')

afterEach(() => {
  document.body.innerHTML = ''
})

describe('RowActions', () => {
  it('lays out: first non-danger action as labelled button, icon actions inline, danger in menu', async () => {
    const wrapper = mountActions([
      { key: 'view', label: 'Chi tiết', icon: 'view', onSelect: vi.fn() },
      { key: 'edit', label: 'Sửa', icon: 'edit', onSelect: vi.fn() },
      { key: 'print', label: 'In hóa đơn', icon: 'print', onSelect: vi.fn() },
      { key: 'copy', label: 'Nhân bản', icon: 'link', onSelect: vi.fn() },
      { key: 'del', label: 'Xóa', icon: 'delete', variant: 'danger', onSelect: vi.fn() },
    ])
    const buttons = wrapper.findAll('[data-row-actions] > button')
    expect(buttons[0].text()).toBe('Chi tiết')
    // 2 icon buttons with accessible names
    expect(buttons[1].attributes('aria-label')).toBe('Sửa')
    expect(buttons[2].attributes('aria-label')).toBe('In hóa đơn')
    // menu trigger
    const trigger = wrapper.get('[data-test="row-actions-menu"]')
    expect(trigger.attributes('aria-haspopup')).toBe('menu')
    expect(trigger.attributes('aria-expanded')).toBe('false')

    await trigger.trigger('click')
    const items = Array.from(dropdown()!.querySelectorAll('[role="menuitem"]')).map((el) => el.textContent?.trim())
    expect(items).toEqual(['Nhân bản', 'Xóa'])
    expect(trigger.attributes('aria-expanded')).toBe('true')
  })

  it('a single leftover action is shown inline instead of a one-item menu', () => {
    const wrapper = mountActions([
      { key: 'edit', label: 'Sửa', icon: 'edit', onSelect: vi.fn() },
      { key: 'del', label: 'Xóa', icon: 'delete', variant: 'danger', onSelect: vi.fn() },
    ])
    expect(wrapper.find('[data-test="row-actions-menu"]').exists()).toBe(false)
    expect(wrapper.find('[aria-label="Xóa"]').exists()).toBe(true)
  })

  it('asks for confirmation before running a destructive action', async () => {
    const onDelete = vi.fn().mockResolvedValue(undefined)
    const wrapper = mountActions([
      { key: 'edit', label: 'Sửa', icon: 'edit', onSelect: vi.fn() },
      {
        key: 'del',
        label: 'Xóa',
        icon: 'delete',
        variant: 'danger',
        onSelect: onDelete,
        confirm: { title: 'Xóa sản phẩm?', message: 'Không thể hoàn tác.' },
      },
    ])
    await wrapper.get('[aria-label="Xóa"]').trigger('click')
    expect(onDelete).not.toHaveBeenCalled()
    const modal = wrapper.findComponent(ConfirmModal)
    expect(modal.props('title')).toBe('Xóa sản phẩm?')
    expect(modal.props('variant')).toBe('danger')

    modal.vm.$emit('confirm')
    await flushPromises()
    expect(onDelete).toHaveBeenCalledTimes(1)
    expect(wrapper.findComponent(ConfirmModal).exists()).toBe(false)
  })

  it('cancel closes the confirmation without running the action', async () => {
    const onDelete = vi.fn()
    const wrapper = mountActions([
      { key: 'del', label: 'Xóa', icon: 'delete', variant: 'danger', onSelect: onDelete, confirm: { title: 'T', message: 'M' } },
    ])
    await wrapper.get('[data-row-actions] > button').trigger('click')
    wrapper.findComponent(ConfirmModal).vm.$emit('cancel')
    await flushPromises()
    expect(onDelete).not.toHaveBeenCalled()
  })

  it('runs a menu item and closes the menu', async () => {
    const onCopy = vi.fn()
    const wrapper = mountActions([
      { key: 'a', label: 'A', icon: 'view', onSelect: vi.fn() },
      { key: 'b', label: 'B', icon: 'edit', onSelect: vi.fn() },
      { key: 'c', label: 'C', icon: 'print', onSelect: vi.fn() },
      { key: 'd', label: 'Nhân bản', placement: 'menu', onSelect: onCopy },
      { key: 'e', label: 'Lưu trữ', placement: 'menu', onSelect: vi.fn() },
    ])
    await wrapper.get('[data-test="row-actions-menu"]').trigger('click')
    ;(dropdown()!.querySelector('[role="menuitem"]') as HTMLElement).click()
    await flushPromises()
    expect(onCopy).toHaveBeenCalled()
    expect(dropdown()).toBeNull()
  })

  it('Escape closes the menu and returns focus to the trigger', async () => {
    const wrapper = mountActions([
      { key: 'x', label: 'X', placement: 'menu', onSelect: vi.fn() },
      { key: 'y', label: 'Y', placement: 'menu', onSelect: vi.fn() },
    ])
    const trigger = wrapper.get('[data-test="row-actions-menu"]')
    await trigger.trigger('click')
    await flushPromises()
    expect(document.activeElement?.getAttribute('role')).toBe('menuitem')
    dropdown()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()
    expect(dropdown()).toBeNull()
    expect(document.activeElement).toBe(trigger.element)
  })

  it('hidden actions are not rendered and disabled actions do not run', async () => {
    const onEdit = vi.fn()
    const wrapper = mountActions([
      { key: 'edit', label: 'Sửa', onSelect: onEdit, disabled: true },
      { key: 'secret', label: 'Ẩn', icon: 'hide', hidden: true, onSelect: vi.fn() },
    ])
    expect(wrapper.text()).not.toContain('Ẩn')
    await wrapper.get('button').trigger('click')
    expect(onEdit).not.toHaveBeenCalled()
  })

  it('does not bubble clicks to a clickable row', async () => {
    const onRow = vi.fn()
    const Host = {
      components: { RowActions },
      setup: () => ({ onRow, actions: [{ key: 'v', label: 'Xem', onSelect: vi.fn() }] }),
      template: '<div @click="onRow"><RowActions :actions="actions" /></div>',
    }
    const wrapper = mount(Host, { global: { stubs: { RouterLink: RouterLinkStub } } })
    await wrapper.get('button').trigger('click')
    expect(onRow).not.toHaveBeenCalled()
  })

  it('a row with a single (even destructive) action shows it as a labelled button', () => {
    const wrapper = mountActions([{ key: 'rev', label: 'Hoàn đảo', icon: 'reverse', variant: 'danger', onSelect: vi.fn() }])
    const btn = wrapper.get('[data-row-actions] > button')
    expect(btn.text()).toBe('Hoàn đảo')
    expect(btn.classes().join(' ')).toContain('text-red-600')
  })

  it('renders router links for navigation actions', () => {
    const wrapper = mountActions([{ key: 'edit', label: 'Sửa', icon: 'edit', to: '/admin/products/1/edit' }])
    expect(wrapper.get('a').attributes('href')).toBe('/admin/products/1/edit')
    expect(wrapper.get('a').text()).toContain('Sửa')
  })
})
