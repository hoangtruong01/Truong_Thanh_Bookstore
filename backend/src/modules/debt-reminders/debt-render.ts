// sanitize-html exposes a CommonJS callable; this import keeps Jest and Node aligned.
// eslint-disable-next-line @typescript-eslint/no-require-imports
import sanitizeHtml = require('sanitize-html');
import { createHash } from 'crypto';

/**
 * Pure helpers for debt-reminder emails: template sanitising, variable
 * rendering, VND formatting and Vietnamese amount-in-words.
 * Variables use the `{:NAME:}` syntax. Every value is HTML-escaped except
 * DEBT_TABLE, which is generated here from escaped cells.
 */

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
export const MAX_TEMPLATE_HTML = 200_000;

const STYLE_VALUE = [/^[-#%.,()\w\s'"/]+$/];
const STYLE_PROPS = [
  'color',
  'background-color',
  'background',
  'font-size',
  'font-weight',
  'font-style',
  'font-family',
  'text-align',
  'text-decoration',
  'vertical-align',
  'line-height',
  'width',
  'height',
  'max-width',
  'min-width',
  'border',
  'border-top',
  'border-bottom',
  'border-left',
  'border-right',
  'border-collapse',
  'border-color',
  'border-width',
  'border-style',
  'padding',
  'padding-top',
  'padding-bottom',
  'padding-left',
  'padding-right',
  'margin',
  'margin-top',
  'margin-bottom',
  'margin-left',
  'margin-right',
  'table-layout',
  'white-space',
];

/** Email-safe allowlist: formatting and tables; no script, form, iframe, event handlers. */
export const TEMPLATE_ALLOWLIST: sanitizeHtml.IOptions = {
  allowedTags: [
    'p',
    'br',
    'hr',
    'div',
    'span',
    'b',
    'strong',
    'i',
    'em',
    'u',
    's',
    'sub',
    'sup',
    'h1',
    'h2',
    'h3',
    'h4',
    'ul',
    'ol',
    'li',
    'blockquote',
    'a',
    'img',
    'table',
    'thead',
    'tbody',
    'tfoot',
    'tr',
    'td',
    'th',
    'colgroup',
    'col',
  ],
  allowedAttributes: {
    '*': ['style', 'align'],
    a: ['href', 'title', 'target'],
    img: ['src', 'alt', 'width', 'height'],
    td: ['colspan', 'rowspan', 'width'],
    th: ['colspan', 'rowspan', 'width'],
    col: ['width', 'span'],
    table: ['width', 'cellpadding', 'cellspacing', 'border'],
  },
  allowedStyles: {
    '*': Object.fromEntries(STYLE_PROPS.map((p) => [p, STYLE_VALUE])),
  },
  allowedSchemes: ['https', 'mailto', 'tel'],
  allowedSchemesByTag: { img: ['https'] },
  allowProtocolRelative: false,
  disallowedTagsMode: 'discard',
  transformTags: {
    a: (_tag, attribs) => ({
      tagName: 'a',
      attribs: { ...attribs, rel: 'noopener noreferrer' },
    }),
  },
};

export function sanitizeTemplateHtml(html: string): string {
  return sanitizeHtml(html, TEMPLATE_ALLOWLIST).trim();
}

/** Subject is plain text: strip tags and line breaks (header injection). */
export function cleanSubject(subject: string): string {
  return decodeBasicEntities(
    sanitizeHtml(subject, { allowedTags: [], allowedAttributes: {} }),
  )
    .replace(/[\r\n]+/g, ' ')
    .trim();
}

function decodeBasicEntities(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Integer VND with dot thousands separator, e.g. 62.300.000 */
export function formatVnd(amount: number): string {
  const n = Math.round(amount);
  const sign = n < 0 ? '-' : '';
  return sign + String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** 'YYYY-MM-DD' Vietnam calendar date of an instant. */
export function vnDateKey(at: Date): string {
  return new Date(at.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10);
}

/** dd/mm/yyyy in Vietnam time. */
export function formatVnDate(at: Date): string {
  const [y, m, d] = vnDateKey(at).split('-');
  return `${d}/${m}/${y}`;
}

/** Whole days `due` is past `today` (Vietnam calendar); 0 when not overdue. */
export function overdueDays(due: Date, now: Date): number {
  const a = Date.parse(`${vnDateKey(due)}T00:00:00Z`);
  const b = Date.parse(`${vnDateKey(now)}T00:00:00Z`);
  return Math.max(0, Math.round((b - a) / 86_400_000));
}

const DIGITS = [
  'không',
  'một',
  'hai',
  'ba',
  'bốn',
  'năm',
  'sáu',
  'bảy',
  'tám',
  'chín',
];
const UNITS = ['', ' nghìn', ' triệu', ' tỷ', ' nghìn tỷ', ' triệu tỷ'];

function readTriple(n: number, full: boolean): string {
  const h = Math.floor(n / 100);
  const t = Math.floor((n % 100) / 10);
  const u = n % 10;
  const parts: string[] = [];
  if (full || h > 0) parts.push(`${DIGITS[h]} trăm`);
  if (t > 1) {
    parts.push(`${DIGITS[t]} mươi`);
    if (u === 1) parts.push('mốt');
    else if (u === 4) parts.push('tư');
    else if (u === 5) parts.push('lăm');
    else if (u > 0) parts.push(DIGITS[u]);
  } else if (t === 1) {
    parts.push('mười');
    if (u === 5) parts.push('lăm');
    else if (u > 0) parts.push(DIGITS[u]);
  } else if (u > 0) {
    if (full || h > 0) parts.push('lẻ');
    parts.push(DIGITS[u]);
  }
  return parts.join(' ');
}

/** Vietnamese words for a non-negative integer amount, e.g. "Sáu mươi hai triệu ba trăm nghìn đồng". */
export function amountInWords(amount: number): string {
  let n = Math.round(Math.abs(amount));
  if (n === 0) return 'Không đồng';
  const groups: number[] = [];
  while (n > 0) {
    groups.push(n % 1000);
    n = Math.floor(n / 1000);
  }
  const words: string[] = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i];
    if (g === 0) continue;
    const full = i < groups.length - 1;
    words.push(readTriple(g, full) + UNITS[i]);
  }
  const text = words.join(' ').replace(/\s+/g, ' ').trim();
  return `${text.charAt(0).toUpperCase()}${text.slice(1)} đồng`;
}

export interface DebtLine {
  invoiceCode: string;
  purchasedAt: Date | null;
  dueDate: Date;
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
}

const CELL = 'border:1px solid #000;padding:4px 6px;';

/** The {:DEBT_TABLE:} block, built only from escaped values. */
export function renderDebtTable(lines: DebtLine[], now: Date): string {
  const head = [
    'STT',
    'Số hóa đơn',
    'Ngày mua',
    'Hạn thanh toán',
    'Tổng tiền',
    'Đã trả',
    'Còn nợ',
    'Quá hạn (ngày)',
  ]
    .map(
      (h) =>
        `<th style="${CELL}background-color:#d9ead3;text-align:center;">${h}</th>`,
    )
    .join('');
  const num = `${CELL}text-align:right;`;
  const rows = lines
    .map((l, i) => {
      const od = overdueDays(l.dueDate, now);
      return (
        '<tr>' +
        `<td style="${CELL}text-align:center;">${i + 1}</td>` +
        `<td style="${CELL}">${escapeHtml(l.invoiceCode)}</td>` +
        `<td style="${CELL}text-align:center;">${l.purchasedAt ? formatVnDate(l.purchasedAt) : ''}</td>` +
        `<td style="${CELL}text-align:center;">${formatVnDate(l.dueDate)}</td>` +
        `<td style="${num}">${formatVnd(l.totalAmount)}</td>` +
        `<td style="${num}">${formatVnd(l.paidAmount)}</td>` +
        `<td style="${num}font-weight:bold;">${formatVnd(l.remainingAmount)}</td>` +
        `<td style="${CELL}text-align:center;">${od > 0 ? od : ''}</td>` +
        '</tr>'
      );
    })
    .join('');
  const total = lines.reduce((s, l) => s + l.remainingAmount, 0);
  return (
    '<table style="width:100%;border-collapse:collapse;" cellpadding="0" cellspacing="0">' +
    `<thead><tr>${head}</tr></thead><tbody>${rows}` +
    `<tr><td colspan="6" style="${CELL}font-weight:bold;">Tổng còn nợ</td>` +
    `<td style="${num}font-weight:bold;">${formatVnd(total)}</td><td style="${CELL}"></td></tr>` +
    '</tbody></table>'
  );
}

export const TEMPLATE_VARIABLES = [
  'CUSTOMER_NAME',
  'CUSTOMER_REF',
  'CUSTOMER_ADDRESS',
  'CUSTOMER_PHONE',
  'CONTACT_NAME',
  'DEBT_TABLE',
  'INVOICE_COUNT',
  'TOTAL_REMAINING',
  'TOTAL_OVERDUE',
  'TOTAL_REMAINING_IN_WORDS',
  'EARLIEST_DUE_DATE',
  'PAY_BEFORE_DATE',
  'BANK_NAME',
  'BANK_ACCOUNT_NUMBER',
  'REPORT_DATE',
  'SENDER_NAME',
] as const;
export type TemplateVariable = (typeof TEMPLATE_VARIABLES)[number];

const VAR_RE = /\{:([A-Z0-9_]+):\}/g;

/** Unknown variable names used in a template (to reject typos on save). */
export function unknownVariables(text: string): string[] {
  const known = new Set<string>(TEMPLATE_VARIABLES);
  const out = new Set<string>();
  for (const m of text.matchAll(VAR_RE)) if (!known.has(m[1])) out.add(m[1]);
  return [...out];
}

/**
 * Replace `{:NAME:}`. `html` mode escapes values (DEBT_TABLE inserted as is);
 * `text` mode (subject) uses raw text and drops DEBT_TABLE.
 */
export function renderVariables(
  template: string,
  values: Record<TemplateVariable, string>,
  mode: 'html' | 'text',
): string {
  return template.replace(VAR_RE, (whole, name: string) => {
    if (!(name in values)) return whole;
    const v = values[name as TemplateVariable];
    if (name === 'DEBT_TABLE') return mode === 'html' ? v : '';
    return mode === 'html' ? escapeHtml(v) : v.replace(/[\r\n]+/g, ' ');
  });
}

/** Stable hash of what the user previewed (amounts + template version). */
export function debtFingerprint(
  templateVersion: number,
  lines: { id: string; remainingAmount: number }[],
): string {
  const key = [
    `v${templateVersion}`,
    ...lines.map((l) => `${l.id}:${Math.round(l.remainingAmount)}`).sort(),
  ].join('|');
  return createHash('sha256').update(key).digest('hex').slice(0, 32);
}
