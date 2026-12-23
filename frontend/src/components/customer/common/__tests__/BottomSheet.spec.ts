import { describe, it, expect, afterEach } from 'vitest'
import { defineComponent, ref, nextTick } from 'vue'
import { mount, enableAutoUnmount } from '@vue/test-utils'
import BottomSheet from '../BottomSheet.vue'

enableAutoUnmount(afterEach)

/** Parent that owns `open`, like ProductList does, with a trigger button outside the sheet. */
const Host = defineComponent({
  components: { BottomSheet },
  setup() {
    const open = ref(false)
    return { open }
  },
  template: `
    <div>
      <button id="trigger" @click="open = true">Bộ lọc</button>
      <BottomSheet :open="open" title="Bộ lọc" @close="open = false">
        <button id="first-inside">Danh mục</button>
        <input id="price" />
        <template #footer><button id="submit">Xem 3 sản phẩm</button></template>
      </BottomSheet>
    </div>
  `,
})

function dialog(): HTMLElement | null {
  return document.body.querySelector('[role="dialog"]')
}

async function openSheet() {
  const wrapper = mount(Host, { attachTo: document.body })
  const trigger = wrapper.get('#trigger')
  ;(trigger.element as HTMLElement).focus()
  await trigger.trigger('click')
  await nextTick()
  await nextTick()
  return wrapper
}

describe('BottomSheet', () => {
  afterEach(() => {
    document.body.innerHTML = ''
    document.body.style.overflow = ''
  })

  it('renders nothing while closed', () => {
    mount(Host, { attachTo: document.body })
    expect(dialog()).toBeNull()
  })

  it('opens as a labelled modal dialog, locks body scroll and takes focus', async () => {
    await openSheet()
    const el = dialog()!
    expect(el).not.toBeNull()
    expect(el.getAttribute('aria-modal')).toBe('true')
    const labelId = el.getAttribute('aria-labelledby')!
    expect(document.getElementById(labelId)?.textContent).toBe('Bộ lọc')
    expect(document.body.style.overflow).toBe('hidden')
    expect(el.contains(document.activeElement)).toBe(true)
  })

  it('closes on Escape, restores body scroll and returns focus to the trigger', async () => {
    const wrapper = await openSheet()
    dialog()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await nextTick()
    await nextTick()
    expect(dialog()).toBeNull()
    expect(document.body.style.overflow).toBe('')
    expect(document.activeElement).toBe(wrapper.get('#trigger').element)
  })

  it('closes on a scrim click and on the close button', async () => {
    await openSheet()
    ;(document.body.querySelector('[data-testid="bottom-sheet-scrim"]') as HTMLElement).click()
    await nextTick()
    expect(dialog()).toBeNull()

    document.body.innerHTML = ''
    await openSheet()
    ;(document.body.querySelector('[data-testid="bottom-sheet-close"]') as HTMLElement).click()
    await nextTick()
    expect(dialog()).toBeNull()
  })

  it('keeps Tab focus inside the sheet (wraps last -> first and first -> last)', async () => {
    await openSheet()
    const el = dialog()!
    const close = el.querySelector<HTMLElement>('[data-testid="bottom-sheet-close"]')!
    const submit = el.querySelector<HTMLElement>('#submit')!

    submit.focus()
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    submit.dispatchEvent(tab)
    expect(tab.defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(close)

    const shiftTab = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true })
    close.dispatchEvent(shiftTab)
    expect(shiftTab.defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(submit)
  })
})
