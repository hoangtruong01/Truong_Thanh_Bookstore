<template>
  <Teleport to="body">
    <Transition
      enter-active-class="motion-safe:transition-opacity duration-200 ease-out"
      enter-from-class="opacity-0"
      leave-active-class="motion-safe:transition-opacity duration-150 ease-in"
      leave-to-class="opacity-0"
    >
      <div v-if="open" class="fixed inset-0 z-[60] flex flex-col justify-end" data-testid="bottom-sheet">
        <!-- Scrim -->
        <div class="absolute inset-0 bg-slate-900/40" aria-hidden="true" data-testid="bottom-sheet-scrim" @click="close"></div>

        <!-- Panel -->
        <div
          ref="panelRef"
          role="dialog"
          aria-modal="true"
          :aria-labelledby="titleId"
          tabindex="-1"
          class="relative bg-white rounded-t-3xl shadow-2xl max-h-[85vh] flex flex-col outline-none pb-[env(safe-area-inset-bottom)]"
          @keydown="onKeydown"
        >
          <!-- Drag handle (visual only) -->
          <div class="pt-2.5 pb-1 flex justify-center" aria-hidden="true">
            <span class="w-10 h-1 rounded-full bg-slate-300"></span>
          </div>

          <div class="px-4 pb-2 flex items-center justify-between gap-3 border-b border-slate-100">
            <h2 :id="titleId" class="text-base font-black text-slate-900">{{ title }}</h2>
            <div class="flex items-center gap-1">
              <slot name="header-actions" />
              <button
                type="button"
                aria-label="Đóng"
                class="w-11 h-11 -mr-2 rounded-full flex items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#dc2626] cursor-pointer"
                data-testid="bottom-sheet-close"
                @click="close"
              >
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor" class="w-5 h-5" aria-hidden="true">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M6 18 18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>

          <div class="flex-1 overflow-y-auto overscroll-contain px-4 py-4">
            <slot />
          </div>

          <div v-if="$slots.footer" class="px-4 pt-3 pb-4 border-t border-slate-100">
            <slot name="footer" />
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { nextTick, onUnmounted, ref, useId, watch } from 'vue'
import { lockModalScroll } from '@/utils/modalScrollLock'

/**
 * Mobile bottom sheet: scrim, drag-handle look, Esc / scrim / close button close it,
 * body scroll is locked and focus stays inside while open, then returns to the trigger.
 */
const props = defineProps<{ open: boolean; title: string }>()
const emit = defineEmits<{ close: [] }>()

const titleId = `sheet-title-${useId()}`
const panelRef = ref<HTMLElement | null>(null)
let releaseScroll: (() => void) | undefined
let returnFocusTo: HTMLElement | null = null

function close() {
  emit('close')
}

function focusables(): HTMLElement[] {
  if (!panelRef.value) return []
  return Array.from(
    panelRef.value.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((el) => !el.closest('[hidden]'))
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    e.stopPropagation()
    close()
    return
  }
  if (e.key !== 'Tab') return
  const list = focusables()
  if (!list.length) {
    e.preventDefault()
    return
  }
  const first = list[0]
  const last = list[list.length - 1]
  const active = document.activeElement
  if (e.shiftKey && (active === first || active === panelRef.value)) {
    e.preventDefault()
    last.focus()
  } else if (!e.shiftKey && active === last) {
    e.preventDefault()
    first.focus()
  }
}

/** Esc pressed while focus is somewhere outside the panel (e.g. on the body). */
function onDocumentKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && !panelRef.value?.contains(document.activeElement)) close()
}

watch(
  () => props.open,
  async (open) => {
    if (open) {
      returnFocusTo = document.activeElement as HTMLElement | null
      releaseScroll = lockModalScroll()
      document.addEventListener('keydown', onDocumentKeydown)
      await nextTick()
      panelRef.value?.focus()
    } else {
      releaseScroll?.()
      releaseScroll = undefined
      document.removeEventListener('keydown', onDocumentKeydown)
      returnFocusTo?.focus?.()
      returnFocusTo = null
    }
  },
  { immediate: true },
)

onUnmounted(() => {
  releaseScroll?.()
  document.removeEventListener('keydown', onDocumentKeydown)
})
</script>
