<template>
  <div class="email-editor">
    <!-- Toolbar -->
    <div
      class="flex flex-wrap items-center gap-0.5 border border-b-0 border-slate-200 rounded-t-xl bg-slate-50 px-2 py-1.5"
      role="toolbar"
      aria-label="Định dạng nội dung"
    >
      <template v-if="!sourceMode">
        <button type="button" :class="btn(isActive('bold'))" title="In đậm" aria-label="In đậm" :disabled="disabled" @click="run((c) => c.toggleBold())"><b>B</b></button>
        <button type="button" :class="btn(isActive('italic'))" title="In nghiêng" aria-label="In nghiêng" :disabled="disabled" @click="run((c) => c.toggleItalic())"><i>I</i></button>
        <button type="button" :class="btn(isActive('underline'))" title="Gạch chân" aria-label="Gạch chân" :disabled="disabled" @click="run((c) => c.toggleUnderline())"><u>U</u></button>
        <button type="button" :class="btn(isActive('strike'))" title="Gạch ngang" aria-label="Gạch ngang" :disabled="disabled" @click="run((c) => c.toggleStrike())"><s>S</s></button>
        <span class="sep" aria-hidden="true"></span>

        <select
          class="tb-select w-28"
          aria-label="Phông chữ"
          title="Phông chữ"
          :disabled="disabled"
          :value="currentFontFamily"
          @change="onFontFamily(($event.target as HTMLSelectElement).value)"
        >
          <option value="">Phông chữ</option>
          <option v-for="f in FONT_FAMILIES" :key="f.value" :value="f.value">{{ f.label }}</option>
        </select>
        <select
          class="tb-select w-20"
          aria-label="Cỡ chữ"
          title="Cỡ chữ"
          :disabled="disabled"
          :value="currentFontSize"
          @change="onFontSize(($event.target as HTMLSelectElement).value)"
        >
          <option value="">Cỡ chữ</option>
          <option v-for="s in FONT_SIZES" :key="s" :value="s">{{ s }}</option>
        </select>
        <label class="tb-btn relative" title="Màu chữ">
          <span class="font-bold" :style="{ borderBottom: `3px solid ${currentColor || '#0f172a'}` }">A</span>
          <span class="sr-only">Màu chữ</span>
          <input
            type="color"
            class="absolute inset-0 opacity-0 cursor-pointer"
            :disabled="disabled"
            :value="currentColor || '#000000'"
            @input="onColor(($event.target as HTMLInputElement).value)"
          />
        </label>
        <span class="sep" aria-hidden="true"></span>

        <button type="button" :class="btn(false)" title="Chèn bảng 3×3" aria-label="Chèn bảng" :disabled="disabled" @click="run((c) => c.insertTable({ rows: 3, cols: 3, withHeaderRow: false }))">▦</button>
        <button type="button" :class="btn(isAlign('left'))" title="Căn trái" aria-label="Căn trái" :disabled="disabled" @click="run((c) => c.setTextAlign('left'))">⯇</button>
        <button type="button" :class="btn(isAlign('center'))" title="Căn giữa" aria-label="Căn giữa" :disabled="disabled" @click="run((c) => c.setTextAlign('center'))">≡</button>
        <button type="button" :class="btn(isAlign('right'))" title="Căn phải" aria-label="Căn phải" :disabled="disabled" @click="run((c) => c.setTextAlign('right'))">⯈</button>
        <button type="button" :class="btn(isAlign('justify'))" title="Căn đều hai bên" aria-label="Căn đều" :disabled="disabled" @click="run((c) => c.setTextAlign('justify'))">☰</button>
        <button type="button" :class="btn(isActive('bulletList'))" title="Danh sách dấu chấm" aria-label="Danh sách dấu chấm" :disabled="disabled" @click="run((c) => c.toggleBulletList())">•</button>
        <button type="button" :class="btn(isActive('orderedList'))" title="Danh sách đánh số" aria-label="Danh sách đánh số" :disabled="disabled" @click="run((c) => c.toggleOrderedList())">1.</button>
        <span class="sep" aria-hidden="true"></span>

        <button type="button" :class="btn(isActive('link'))" title="Liên kết" aria-label="Liên kết" :disabled="disabled" @click="openUrlBar('link')">🔗</button>
        <button type="button" :class="btn(false)" title="Ảnh / logo theo đường dẫn" aria-label="Chèn ảnh" :disabled="disabled" @click="openUrlBar('image')">🖼</button>
        <button type="button" :class="btn(false)" title="Xóa định dạng" aria-label="Xóa định dạng" :disabled="disabled" @click="run((c) => c.unsetAllMarks().clearNodes())">⌫</button>
        <span class="sep" aria-hidden="true"></span>
      </template>

      <button
        type="button"
        class="tb-btn border px-2"
        :class="sourceMode ? 'bg-blue-600 text-white border-blue-600' : 'bg-white border-slate-300 text-slate-700'"
        title="Mã nguồn HTML"
        :aria-pressed="sourceMode"
        @click="toggleSource"
      >
        &lt;/&gt; Mã nguồn
      </button>

      <template v-if="!sourceMode">
        <span class="sep" aria-hidden="true"></span>
        <button type="button" :class="btn(false)" title="Hoàn tác" aria-label="Hoàn tác" :disabled="disabled || !canUndo" @click="run((c) => c.undo())">↶</button>
        <button type="button" :class="btn(false)" title="Làm lại" aria-label="Làm lại" :disabled="disabled || !canRedo" @click="run((c) => c.redo())">↷</button>
      </template>
    </div>

    <!-- Table tools (only inside a table) -->
    <div
      v-if="!sourceMode && !disabled && isActive('table')"
      class="flex flex-wrap items-center gap-1 border border-b-0 border-slate-200 bg-white px-2 py-1 text-[11px]"
    >
      <span class="font-bold text-slate-500 mr-1">Bảng:</span>
      <button type="button" class="tb-chip" @click="run((c) => c.addRowAfter())">+ Dòng</button>
      <button type="button" class="tb-chip" @click="run((c) => c.addColumnAfter())">+ Cột</button>
      <button type="button" class="tb-chip" @click="run((c) => c.deleteRow())">− Dòng</button>
      <button type="button" class="tb-chip" @click="run((c) => c.deleteColumn())">− Cột</button>
      <button type="button" class="tb-chip" @click="run((c) => c.mergeOrSplit())">Gộp / tách ô</button>
      <button type="button" class="tb-chip" @click="run((c) => c.toggleHeaderRow())">Dòng tiêu đề</button>
      <button type="button" class="tb-chip text-rose-600" @click="run((c) => c.deleteTable())">Xóa bảng</button>
    </div>

    <!-- URL bar for link / image -->
    <form
      v-if="urlBar"
      class="flex flex-wrap items-center gap-2 border border-b-0 border-slate-200 bg-white px-3 py-2 text-xs"
      @submit.prevent="applyUrl"
    >
      <label :for="urlInputId" class="font-bold text-slate-600">{{ urlBar === 'link' ? 'Đường dẫn liên kết' : 'Đường dẫn ảnh (chỉ https://)' }}</label>
      <input
        :id="urlInputId"
        ref="urlInputEl"
        v-model="urlValue"
        type="url"
        class="flex-1 min-w-[220px] border border-slate-200 rounded-lg px-2 py-1 focus:outline-none focus:border-blue-500"
        :placeholder="urlBar === 'link' ? 'https://… hoặc mailto:…' : 'https://…/logo.png'"
      />
      <button type="submit" class="px-3 py-1 rounded-lg bg-blue-600 text-white font-bold">Áp dụng</button>
      <button v-if="urlBar === 'link' && isActive('link')" type="button" class="px-3 py-1 rounded-lg border border-slate-200 font-bold text-slate-600" @click="removeLink">Bỏ liên kết</button>
      <button type="button" class="px-3 py-1 rounded-lg border border-slate-200 font-bold text-slate-600" @click="urlBar = null">Hủy</button>
      <span v-if="urlError" class="w-full text-rose-600 font-semibold">{{ urlError }}</span>
    </form>

    <!-- Editors -->
    <div class="border border-slate-200 rounded-b-xl bg-white">
      <EditorContent v-show="!sourceMode" :editor="editor" class="email-editor__visual" />
      <textarea
        v-if="sourceMode"
        ref="sourceEl"
        v-model="html"
        class="w-full h-[520px] p-4 font-mono text-[12.5px] leading-relaxed text-slate-700 rounded-b-xl focus:outline-none resize-y"
        spellcheck="false"
        aria-label="Mã nguồn HTML của nội dung thông báo"
        :readonly="disabled"
      ></textarea>
    </div>
    <p v-if="sourceMode" class="mt-1 text-[11px] text-slate-500">
      Đang sửa mã nguồn. Khi chuyển lại chế độ soạn thảo, trình soạn thảo có thể bỏ bớt định dạng không hỗ trợ;
      nếu cần giữ nguyên HTML, hãy lưu ngay ở chế độ này.
    </p>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { EditorContent, useEditor, Extension } from '@tiptap/vue-3'
import type { ChainedCommands } from '@tiptap/vue-3'
import StarterKit from '@tiptap/starter-kit'
import Underline from '@tiptap/extension-underline'
import Link from '@tiptap/extension-link'
import Image from '@tiptap/extension-image'
import TextAlign from '@tiptap/extension-text-align'
import { TextStyle, FontSize } from '@tiptap/extension-text-style'
import { Color } from '@tiptap/extension-color'
import { FontFamily } from '@tiptap/extension-font-family'
import { Table } from '@tiptap/extension-table'
import { TableRow } from '@tiptap/extension-table-row'
import { TableCell } from '@tiptap/extension-table-cell'
import { TableHeader } from '@tiptap/extension-table-header'

const props = withDefaults(defineProps<{ disabled?: boolean }>(), { disabled: false })
const html = defineModel<string>({ required: true })

const FONT_FAMILIES = [
  { value: 'Times New Roman, serif', label: 'Times New Roman' },
  { value: 'Arial, sans-serif', label: 'Arial' },
  { value: 'Tahoma, sans-serif', label: 'Tahoma' },
  { value: 'Verdana, sans-serif', label: 'Verdana' },
  { value: 'Georgia, serif', label: 'Georgia' },
  { value: 'Courier New, monospace', label: 'Courier New' },
]
const FONT_SIZES = ['10pt', '11pt', '12pt', '13pt', '14pt', '16pt', '18pt', '20pt', '24pt']

/**
 * Keeps inline `style` on tables, cells and images so email layout written in
 * "Mã nguồn" (widths, borders, padding) survives a round trip through the editor.
 */
const PreserveInlineStyle = Extension.create({
  name: 'preserveInlineStyle',
  addGlobalAttributes() {
    return [
      {
        types: ['table', 'tableCell', 'tableHeader', 'image'],
        attributes: {
          style: {
            default: null,
            parseHTML: (el: HTMLElement) => el.getAttribute('style'),
            renderHTML: (attrs: Record<string, unknown>) => (attrs.style ? { style: attrs.style } : {}),
          },
        },
      },
    ]
  },
})

const sourceMode = ref(false)
const sourceEl = ref<HTMLTextAreaElement | null>(null)
let lastEditorHtml = html.value

const editor = useEditor({
  content: html.value,
  editable: !props.disabled,
  extensions: [
    StarterKit.configure({ link: false, underline: false }),
    Underline,
    Link.configure({ openOnClick: false, autolink: false, protocols: ['mailto'] }),
    Image.configure({ inline: true }),
    TextStyle,
    FontSize,
    Color,
    FontFamily,
    TextAlign.configure({ types: ['heading', 'paragraph'] }),
    Table.configure({ resizable: false }),
    TableRow,
    TableHeader,
    TableCell,
    PreserveInlineStyle,
  ],
  onUpdate: ({ editor: ed }) => {
    if (sourceMode.value) return
    lastEditorHtml = ed.getHTML()
    html.value = lastEditorHtml
  },
})

// External changes (template loaded, default restored) → editor, without echoing back.
watch(html, (value) => {
  if (sourceMode.value || !editor.value) return
  if (value === lastEditorHtml) return
  lastEditorHtml = value
  editor.value.commands.setContent(value, { emitUpdate: false })
})

watch(
  () => props.disabled,
  (d) => editor.value?.setEditable(!d),
)

onBeforeUnmount(() => editor.value?.destroy())

function toggleSource() {
  if (sourceMode.value) {
    sourceMode.value = false
    if (editor.value) {
      lastEditorHtml = html.value
      editor.value.commands.setContent(html.value, { emitUpdate: false })
    }
  } else {
    urlBar.value = null
    sourceMode.value = true
  }
}

function run(fn: (c: ChainedCommands) => ChainedCommands) {
  if (!editor.value || props.disabled) return
  fn(editor.value.chain().focus()).run()
}

function isActive(name: string): boolean {
  return !!editor.value?.isActive(name)
}
function isAlign(align: string): boolean {
  return !!editor.value?.isActive({ textAlign: align })
}
const canUndo = computed(() => !!editor.value?.can().undo())
const canRedo = computed(() => !!editor.value?.can().redo())
const currentFontFamily = computed(() => (editor.value?.getAttributes('textStyle').fontFamily as string) || '')
const currentFontSize = computed(() => (editor.value?.getAttributes('textStyle').fontSize as string) || '')
const currentColor = computed(() => (editor.value?.getAttributes('textStyle').color as string) || '')

function onFontFamily(v: string) {
  run((c) => (v ? c.setFontFamily(v) : c.unsetFontFamily()))
}
function onFontSize(v: string) {
  run((c) => (v ? c.setFontSize(v) : c.unsetFontSize()))
}
function onColor(v: string) {
  run((c) => c.setColor(v))
}

function btn(active: boolean): string {
  return `tb-btn ${active ? 'bg-blue-50 text-blue-700' : 'text-slate-700'}`
}

// ─── Link / image URL bar ───
const urlBar = ref<'link' | 'image' | null>(null)
const urlValue = ref('')
const urlError = ref('')
const urlInputEl = ref<HTMLInputElement | null>(null)
const urlInputId = `email-editor-url-${Math.random().toString(36).slice(2, 8)}`

function openUrlBar(kind: 'link' | 'image') {
  urlBar.value = kind
  urlError.value = ''
  urlValue.value = kind === 'link' ? ((editor.value?.getAttributes('link').href as string) || '') : ''
  nextTick(() => urlInputEl.value?.focus())
}

function applyUrl() {
  const value = urlValue.value.trim()
  const allowed = urlBar.value === 'link' ? /^(https?:\/\/|mailto:)/i : /^https:\/\//i
  if (!allowed.test(value)) {
    urlError.value = urlBar.value === 'link' ? 'Chỉ chấp nhận đường dẫn http(s):// hoặc mailto:' : 'Ảnh phải dùng đường dẫn https:// (máy chủ chỉ giữ ảnh https)'
    return
  }
  if (urlBar.value === 'link') {
    run((c) => c.extendMarkRange('link').setLink({ href: value }))
  } else {
    run((c) => c.setImage({ src: value, alt: '' }))
  }
  urlBar.value = null
}

function removeLink() {
  run((c) => c.extendMarkRange('link').unsetLink())
  urlBar.value = null
}

/** Inserts `{:NAME:}` at the cursor in whichever mode is active. */
function insertVariable(name: string) {
  if (props.disabled) return
  const token = `{:${name}:}`
  if (sourceMode.value) {
    const el = sourceEl.value
    const value = html.value ?? ''
    const start = el ? el.selectionStart : value.length
    const end = el ? el.selectionEnd : value.length
    html.value = value.slice(0, start) + token + value.slice(end)
    nextTick(() => {
      if (!el) return
      el.focus()
      const pos = start + token.length
      el.setSelectionRange(pos, pos)
    })
    return
  }
  run((c) => c.insertContent(token))
}

defineExpose({ insertVariable, sourceMode })
</script>

<style scoped>
.tb-btn {
  min-width: 30px;
  height: 30px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 6px;
  padding: 0 6px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}
.tb-btn:hover:not(:disabled) {
  background: #f1f5f9;
}
.tb-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.tb-btn:focus-visible,
.tb-select:focus-visible,
.tb-chip:focus-visible {
  outline: 2px solid #2563eb;
  outline-offset: 1px;
}
.tb-select {
  height: 30px;
  border: 1px solid #e2e8f0;
  border-radius: 6px;
  background: #fff;
  font-size: 12px;
  padding: 0 4px;
  margin: 0 2px;
}
.tb-chip {
  border: 1px solid #e2e8f0;
  border-radius: 6px;
  padding: 2px 8px;
  font-weight: 600;
  color: #334155;
  cursor: pointer;
}
.tb-chip:hover {
  background: #f8fafc;
}
.sep {
  width: 1px;
  height: 20px;
  background: #e2e8f0;
  margin: 0 4px;
}
.email-editor__visual :deep(.ProseMirror) {
  min-height: 520px;
  max-height: 70vh;
  overflow: auto;
  padding: 20px;
  outline: none;
  font-family: 'Times New Roman', serif;
  font-size: 14px;
  line-height: 1.5;
  color: #0f172a;
}
.email-editor__visual :deep(.ProseMirror p) {
  margin: 0 0 8px;
}
.email-editor__visual :deep(.ProseMirror table) {
  border-collapse: collapse;
  width: 100%;
  margin: 8px 0;
  table-layout: fixed;
}
.email-editor__visual :deep(.ProseMirror td),
.email-editor__visual :deep(.ProseMirror th) {
  border: 1px solid #94a3b8;
  padding: 6px 8px;
  vertical-align: top;
  position: relative;
}
.email-editor__visual :deep(.ProseMirror .selectedCell) {
  background: #eff6ff;
}
.email-editor__visual :deep(.ProseMirror ul) {
  list-style: disc;
  padding-left: 24px;
}
.email-editor__visual :deep(.ProseMirror ol) {
  list-style: decimal;
  padding-left: 24px;
}
.email-editor__visual :deep(.ProseMirror a) {
  color: #1d4ed8;
  text-decoration: underline;
}
.email-editor__visual :deep(.ProseMirror img) {
  max-width: 100%;
  display: inline-block;
}
</style>
