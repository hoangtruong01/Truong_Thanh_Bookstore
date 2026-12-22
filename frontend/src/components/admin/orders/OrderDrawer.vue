<template>
  <Transition
    enter-active-class="transition-opacity duration-150 ease-out"
    enter-from-class="opacity-0"
    leave-active-class="transition-opacity duration-100 ease-in"
    leave-to-class="opacity-0"
  >
    <div v-if="open" class="fixed inset-0 z-50 flex justify-end" data-test="order-drawer">
      <!-- Nền mờ: bấm để đóng -->
      <div class="absolute inset-0 bg-slate-900/30" data-test="order-drawer-scrim" aria-hidden="true" @click="emit('close')"></div>

      <aside
        ref="panelRef"
        role="dialog"
        aria-modal="true"
        :aria-labelledby="titleId"
        tabindex="-1"
        class="relative w-full md:w-[420px] h-full bg-white border-l border-slate-200 shadow-xl flex flex-col focus:outline-none"
        @keydown.tab="trapTab"
      >
        <header class="flex items-start justify-between gap-3 px-5 pt-4 pb-3 border-b border-slate-100">
          <div class="min-w-0 space-y-1.5">
            <slot name="header" />
          </div>
          <button
            type="button"
            data-test="order-drawer-close"
            class="shrink-0 w-11 h-11 md:w-8 md:h-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            aria-label="Đóng chi tiết đơn hàng"
            title="Đóng (Esc)"
            @click="emit('close')"
          >
            <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true">
              <path stroke-linecap="round" stroke-linejoin="round" d="M6 18 18 6M6 6l12 12" />
            </svg>
          </button>
        </header>

        <div class="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-4">
          <slot />
        </div>

        <footer v-if="$slots.footer" class="shrink-0 border-t border-slate-100 px-5 py-3">
          <slot name="footer" />
        </footer>
      </aside>
    </div>
  </Transition>
</template>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'

/**
 * Ngăn chi tiết trượt từ phải (slide-over) cho trang Đơn hàng.
 * Chỉ lo phần khung: nền mờ, Esc, đưa focus vào khi mở và trả focus khi đóng.
 * Nội dung và thao tác nghiệp vụ do trang cha truyền qua slot.
 */
const props = withDefaults(
  defineProps<{
    open: boolean
    titleId: string
    /** Tắt khi có modal con đang mở để Esc chỉ đóng modal đó. */
    closeOnEsc?: boolean
  }>(),
  { closeOnEsc: true },
)

const emit = defineEmits<{ (e: 'close'): void }>()

const panelRef = ref<HTMLElement | null>(null)

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

function focusables(): HTMLElement[] {
  if (!panelRef.value) return []
  return Array.from(panelRef.value.querySelectorAll<HTMLElement>(FOCUSABLE))
}

/** Giữ Tab/Shift+Tab trong ngăn khi đang mở (aria-modal). */
function trapTab(e: KeyboardEvent) {
  const items = focusables()
  if (items.length === 0) {
    e.preventDefault()
    panelRef.value?.focus()
    return
  }
  const first = items[0]
  const last = items[items.length - 1]
  const active = document.activeElement
  if (e.shiftKey && (active === first || active === panelRef.value)) {
    e.preventDefault()
    last.focus()
  } else if (!e.shiftKey && active === last) {
    e.preventDefault()
    first.focus()
  }
}

function onDocumentKeydown(e: KeyboardEvent) {
  if (e.key !== 'Escape' || !props.open || !props.closeOnEsc) return
  e.preventDefault()
  emit('close')
}

watch(
  () => props.open,
  async (isOpen) => {
    if (isOpen) {
      document.addEventListener('keydown', onDocumentKeydown)
      await nextTick()
      panelRef.value?.focus()
    } else {
      document.removeEventListener('keydown', onDocumentKeydown)
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => document.removeEventListener('keydown', onDocumentKeydown))
</script>
