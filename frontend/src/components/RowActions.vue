<template>
  <!-- @click.stop: không kích hoạt click của cả dòng (DataTable clickable) -->
  <div class="inline-flex items-center justify-end gap-1 whitespace-nowrap" data-row-actions @click.stop>
    <!-- Nút chính: có chữ -->
    <component
      :is="primary.to ? RouterLink : 'button'"
      v-if="primary"
      v-bind="primary.to ? { to: primary.to } : { type: 'button', disabled: primary.disabled }"
      :class="[btnBase, 'h-8 px-3 text-xs font-bold gap-1.5', primaryTone(primary)]"
      :data-test="primary.dataTest"
      :title="primary.title"
      @click="onSelect(primary, $event)"
    >
      <RowActionIcon v-if="primary.icon" :name="primary.icon" class="w-3.5 h-3.5" />
      {{ primary.label }}
    </component>

    <!-- Nút biểu tượng: luôn có aria-label + tooltip -->
    <component
      :is="a.to ? RouterLink : 'button'"
      v-for="a in inline"
      :key="a.key"
      v-bind="a.to ? { to: a.to } : { type: 'button', disabled: a.disabled }"
      :class="[btnBase, 'w-8 h-8', iconTone(a)]"
      :aria-label="a.label"
      :title="a.title || a.label"
      :data-test="a.dataTest"
      @click="onSelect(a, $event)"
    >
      <RowActionIcon :name="a.icon || 'more'" class="w-4 h-4" />
    </component>

    <!-- Menu ⋯ cho thao tác phụ và thao tác nguy hiểm -->
    <template v-if="menu.length">
      <button
        ref="triggerRef"
        type="button"
        :class="[btnBase, 'w-8 h-8 text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-700', open ? 'bg-slate-100 text-slate-800 dark:bg-slate-700' : '']"
        aria-haspopup="menu"
        :aria-expanded="open"
        :aria-label="menuLabel"
        :title="menuLabel"
        data-test="row-actions-menu"
        @click="toggleMenu"
        @keydown.down.prevent="openMenu(0)"
        @keydown.up.prevent="openMenu(menu.length - 1)"
      >
        <RowActionIcon name="more" class="w-4 h-4" />
      </button>

      <Teleport to="body">
        <Transition
          enter-active-class="transition duration-100 ease-out"
          enter-from-class="opacity-0 scale-95"
          leave-active-class="transition duration-75 ease-in"
          leave-to-class="opacity-0 scale-95"
        >
          <div
            v-if="open"
            ref="menuRef"
            role="menu"
            :aria-label="menuLabel"
            class="fixed z-[1000] min-w-[184px] py-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg shadow-slate-900/10 origin-top-right"
            :style="menuStyle"
            data-test="row-actions-dropdown"
            @keydown.down.prevent="moveFocus(1)"
            @keydown.up.prevent="moveFocus(-1)"
            @keydown.home.prevent="focusItem(0)"
            @keydown.end.prevent="focusItem(menu.length - 1)"
            @keydown.esc.prevent="closeMenu(true)"
            @keydown.tab="closeMenu(false)"
          >
            <template v-for="(a, i) in menu" :key="a.key">
              <div
                v-if="a.variant === 'danger' && i > 0 && menu[i - 1].variant !== 'danger'"
                class="my-1 h-px bg-slate-100 dark:bg-slate-700"
                role="separator"
              />
              <component
                :is="a.to ? RouterLink : 'button'"
                v-bind="a.to ? { to: a.to } : { type: 'button', disabled: a.disabled }"
                role="menuitem"
                tabindex="-1"
                :data-test="a.dataTest"
                class="w-full flex items-center gap-2.5 px-3 py-2 text-left text-xs font-semibold transition-colors focus:outline-none disabled:opacity-40 disabled:cursor-not-allowed"
                :class="a.variant === 'danger'
                  ? 'text-red-600 hover:bg-red-50 focus:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40 dark:focus:bg-red-950/40'
                  : 'text-slate-700 hover:bg-slate-50 focus:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-700/60 dark:focus:bg-slate-700/60'"
                @click="onSelect(a, $event)"
              >
                <RowActionIcon :name="a.icon || 'dot'" class="w-4 h-4 shrink-0 opacity-80" />
                <span class="flex-1">{{ a.label }}</span>
              </component>
            </template>
          </div>
        </Transition>
      </Teleport>
    </template>

    <ConfirmModal
      v-if="pending"
      :is-open="true"
      :variant="pending.variant === 'danger' ? 'danger' : 'primary'"
      :title="pending.confirm?.title"
      :message="pending.confirm?.message"
      :confirm-text="pending.confirm?.confirmText || pending.label"
      :loading="running"
      @confirm="runPending"
      @cancel="pending = null"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref } from 'vue'
import { RouterLink } from 'vue-router'
import ConfirmModal from '@/components/ConfirmModal.vue'
import RowActionIcon from '@/components/RowActionIcon.vue'
import type { RowAction } from '@/components/rowActions'

const props = withDefaults(
  defineProps<{
    actions: RowAction[]
    /** Số nút biểu tượng tối đa hiển thị ngoài menu (không tính nút chính). */
    maxInline?: number
    menuLabel?: string
  }>(),
  { maxInline: 2, menuLabel: 'Thêm thao tác' },
)

const btnBase =
  'inline-flex items-center justify-center rounded-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-slate-400 disabled:opacity-40 disabled:cursor-not-allowed'

const visible = computed(() => props.actions.filter((a) => !a.hidden))

/**
 * Bố cục cố định cho mọi dòng:
 * - nút chính (placement 'primary', hoặc action đầu tiên không nguy hiểm) hiện có chữ;
 * - tối đa `maxInline` nút biểu tượng;
 * - còn lại + mọi thao tác nguy hiểm vào menu ⋯ (trừ khi chỉ định placement).
 */
const layout = computed(() => {
  const list = visible.value
  let primary = list.find((a) => a.placement === 'primary')
  if (!primary) primary = list.find((a) => a.placement === undefined && a.variant !== 'danger')
  // Dòng chỉ có đúng một thao tác (kể cả nguy hiểm, vd. "Hoàn đảo"): hiện nút có chữ cho dễ nhận ra.
  if (!primary && list.length === 1 && list[0].placement !== 'menu') primary = list[0]
  const rest = list.filter((a) => a !== primary)
  const inline: RowAction[] = []
  const menu: RowAction[] = []
  for (const a of rest) {
    const wantInline =
      a.placement === 'inline' ||
      (a.placement === undefined && a.variant !== 'danger' && !!a.icon)
    if (a.placement !== 'menu' && wantInline && inline.length < props.maxInline) inline.push(a)
    else menu.push(a)
  }
  // Menu chỉ có một mục và có icon → hiện ra ngoài luôn, khỏi bấm 2 lần.
  if (menu.length === 1 && menu[0].icon && menu[0].placement !== 'menu') {
    inline.push(menu.pop() as RowAction)
  }
  // Thao tác nguy hiểm luôn nằm cuối menu.
  menu.sort((a, b) => Number(a.variant === 'danger') - Number(b.variant === 'danger'))
  return { primary, inline, menu }
})

const primary = computed(() => layout.value.primary)
const inline = computed(() => layout.value.inline)
const menu = computed(() => layout.value.menu)

function primaryTone(a: RowAction) {
  switch (a.variant) {
    case 'danger':
      return 'text-red-600 bg-red-50 hover:bg-red-100 dark:bg-red-950/40 dark:text-red-400'
    case 'success':
      return 'text-white bg-emerald-600 hover:bg-emerald-700 shadow-sm shadow-emerald-600/20'
    case 'primary':
      return 'text-white bg-slate-900 hover:bg-slate-700 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200'
    default:
      return 'text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 hover:border-slate-300 dark:bg-slate-800 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700'
  }
}

function iconTone(a: RowAction) {
  if (a.variant === 'danger')
    return 'text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40'
  if (a.variant === 'success')
    return 'text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
  return 'text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-700'
}

// ---- Menu ----
const open = ref(false)
const triggerRef = ref<HTMLElement | null>(null)
const menuRef = ref<HTMLElement | null>(null)
const menuStyle = ref<Record<string, string>>({})

function position() {
  const t = triggerRef.value?.getBoundingClientRect()
  if (!t) return
  const width = 200
  const estimated = menu.value.length * 36 + 16
  const below = window.innerHeight - t.bottom > estimated + 8
  menuStyle.value = {
    top: below ? `${t.bottom + 4}px` : `${Math.max(8, t.top - estimated - 4)}px`,
    left: `${Math.max(8, Math.min(t.right - width, window.innerWidth - width - 8))}px`,
  }
}

function items(): HTMLElement[] {
  return Array.from(menuRef.value?.querySelectorAll<HTMLElement>('[role="menuitem"]') || [])
}
function focusItem(i: number) {
  const list = items()
  if (list.length) list[(i + list.length) % list.length].focus()
}
function moveFocus(delta: number) {
  const list = items()
  const idx = list.indexOf(document.activeElement as HTMLElement)
  focusItem(idx + delta)
}

function onOutside(e: Event) {
  const target = e.target as Node
  if (menuRef.value?.contains(target) || triggerRef.value?.contains(target)) return
  closeMenu(false)
}
function onViewportChange() {
  closeMenu(false)
}

async function openMenu(focusIndex = 0) {
  if (open.value) return focusItem(focusIndex)
  position()
  open.value = true
  document.addEventListener('mousedown', onOutside, true)
  window.addEventListener('scroll', onViewportChange, true)
  window.addEventListener('resize', onViewportChange)
  await nextTick()
  focusItem(focusIndex)
}

function closeMenu(returnFocus: boolean) {
  if (!open.value) return
  open.value = false
  document.removeEventListener('mousedown', onOutside, true)
  window.removeEventListener('scroll', onViewportChange, true)
  window.removeEventListener('resize', onViewportChange)
  if (returnFocus) triggerRef.value?.focus()
}

function toggleMenu() {
  if (open.value) closeMenu(true)
  else openMenu(0)
}

onBeforeUnmount(() => closeMenu(false))

// ---- Chạy thao tác ----
const pending = ref<RowAction | null>(null)
const running = ref(false)

function onSelect(a: RowAction, e: Event) {
  if (a.disabled) return
  closeMenu(false)
  if (a.to) return // RouterLink tự điều hướng
  e.preventDefault()
  if (a.confirm) {
    pending.value = a
    return
  }
  void a.onSelect?.()
}

async function runPending() {
  const a = pending.value
  if (!a) return
  running.value = true
  try {
    await a.onSelect?.()
  } finally {
    running.value = false
    pending.value = null
  }
}
</script>
