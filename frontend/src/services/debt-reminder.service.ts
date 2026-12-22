import api from '@/utils/api'
import { utf8ToBase64 } from '@/utils/base64'
import type {
  BatchDetail,
  BatchListResponse,
  DebtorContact,
  DebtorDetail,
  DebtorListParams,
  DebtorListResponse,
  DebtorSummary,
  PreviewResponse,
  RenderedEmail,
  RetryItemResponse,
  SaveTemplatePayload,
  SendPayload,
  SendResponse,
  DebtReminderTemplate,
  TemplatePreviewPayload,
  TemplateResponse,
  UpdateContactPayload,
} from '@/types/debt-reminder'

const BASE = '/debt-reminders'

// Errors here are handled by the calling screen (409/400 need specific UX),
// so the global toast is skipped; 401 refresh still runs in the interceptor.
const quiet = { skipGlobalErrorHandler: true }

type Envelope = { data?: unknown; meta?: Record<string, unknown> | null } & Record<string, unknown>

/**
 * The api interceptor returns the `{ success, data, meta }` envelope when the backend
 * wraps the response, otherwise the axios response. Either way the payload is `.data`.
 */
function unwrap<T>(res: unknown): T {
  if (res && typeof res === 'object' && 'data' in res) return (res as Envelope).data as T
  return res as T
}

const EMPTY_SUMMARY: DebtorSummary = { customerCount: 0, totalRemaining: 0, totalOverdue: 0, dueIn7Days: 0 }

/**
 * Paginated lists: the backend TransformInterceptor moves `total/page/limit/...` into
 * `meta` (extra keys such as `summary` included). Accept both that envelope and the
 * plain `{ data, total, page, limit }` shape from the contract.
 */
function toPage<T extends { data: unknown[] }>(res: unknown, fallbackLimit: number): T {
  const env = (res ?? {}) as Envelope
  if (Array.isArray(env.data)) {
    const meta = (env.meta ?? env) as Record<string, unknown>
    return {
      ...meta,
      data: env.data,
      total: Number(meta.total ?? env.data.length) || 0,
      page: Number(meta.page ?? 1) || 1,
      limit: Number(meta.limit ?? fallbackLimit) || fallbackLimit,
    } as unknown as T
  }
  const inner = (env.data ?? {}) as Envelope
  if (Array.isArray(inner.data)) return toPage<T>(inner, fallbackLimit)
  return { data: [], total: 0, page: 1, limit: fallbackLimit } as unknown as T
}

export interface TemplateDraft {
  subject: string
  bodyHtml: string
  payBeforeDays: number
  cooldownDays: number
  internalCc: string[]
  expectedVersion?: number
}

export function buildSaveTemplatePayload(draft: TemplateDraft): SaveTemplatePayload {
  const payload: SaveTemplatePayload = {
    subject: draft.subject,
    bodyHtmlBase64: utf8ToBase64(draft.bodyHtml),
    payBeforeDays: draft.payBeforeDays,
    cooldownDays: draft.cooldownDays,
    internalCc: draft.internalCc,
  }
  if (typeof draft.expectedVersion === 'number') payload.expectedVersion = draft.expectedVersion
  return payload
}

export const debtReminderService = {
  getTemplate(): Promise<TemplateResponse> {
    return api.get(`${BASE}/template`).then((r) => unwrap<TemplateResponse>(r))
  },
  saveTemplate(payload: SaveTemplatePayload): Promise<DebtReminderTemplate> {
    return api.put(`${BASE}/template`, payload, quiet).then((r) => unwrap<DebtReminderTemplate>(r))
  },
  previewTemplate(payload: TemplatePreviewPayload): Promise<RenderedEmail> {
    return api.post(`${BASE}/template/preview`, payload, quiet).then((r) => unwrap<RenderedEmail>(r))
  },
  getDebtors(params: DebtorListParams): Promise<DebtorListResponse> {
    const clean: Record<string, string | number> = {}
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== '') clean[k] = v as string | number
    }
    return api.get(`${BASE}/debtors`, { params: clean }).then((r) => {
      const page = toPage<DebtorListResponse>(r, params.limit ?? 20)
      return { ...page, summary: page.summary ?? EMPTY_SUMMARY }
    })
  },
  getDebtor(customerId: string): Promise<DebtorDetail> {
    return api.get(`${BASE}/debtors/${encodeURIComponent(customerId)}`).then((r) => unwrap<DebtorDetail>(r))
  },
  updateContact(customerId: string, payload: UpdateContactPayload): Promise<DebtorContact> {
    return api
      .put(`${BASE}/contacts/${encodeURIComponent(customerId)}`, payload, quiet)
      .then((r) => unwrap<DebtorContact>(r))
  },
  preview(customerIds: string[]): Promise<PreviewResponse> {
    return api.post(`${BASE}/preview`, { customerIds }, quiet).then((r) => unwrap<PreviewResponse>(r))
  },
  send(payload: SendPayload): Promise<SendResponse> {
    return api.post(`${BASE}/send`, payload, quiet).then((r) => unwrap<SendResponse>(r))
  },
  getBatches(params: { customerId?: string; page?: number; limit?: number } = {}): Promise<BatchListResponse> {
    return api.get(`${BASE}/batches`, { params }).then((r) => toPage<BatchListResponse>(r, params.limit ?? 20))
  },
  getBatch(batchId: string): Promise<BatchDetail> {
    return api.get(`${BASE}/batches/${encodeURIComponent(batchId)}`, quiet).then((r) => unwrap<BatchDetail>(r))
  },
  retryItem(batchId: string, itemId: string): Promise<RetryItemResponse> {
    return api
      .post(`${BASE}/batches/${encodeURIComponent(batchId)}/items/${encodeURIComponent(itemId)}/retry`, {}, quiet)
      .then((r) => unwrap<RetryItemResponse>(r))
  },
}

// ─── Error helpers ───────────────────────────────────────────────────────────
// Rejections are the backend error body `{ message, errorCode, details, statusCode }`
// (HttpExceptionFilter) or, for network errors, `{ message, isNetworkError }`.

type ApiErrorLike = {
  statusCode?: number
  status?: number
  response?: { status?: number; data?: unknown }
  message?: unknown
  details?: unknown
  [key: string]: unknown
}

export function apiErrorStatus(err: unknown): number | undefined {
  const e = (err ?? {}) as ApiErrorLike
  const s = e.statusCode ?? e.response?.status ?? e.status
  return typeof s === 'number' ? s : undefined
}

export function apiErrorMessage(err: unknown, fallback: string): string {
  const e = (err ?? {}) as ApiErrorLike
  if (typeof e.message === 'string' && e.message.trim()) return e.message
  if (Array.isArray(e.message)) return e.message.filter((m) => typeof m === 'string').join('; ') || fallback
  return fallback
}

/** Reads a string[] field from the error body or its `details` (the filter keeps only `details`). */
function stringListFrom(err: unknown, keys: string[]): string[] {
  const e = (err ?? {}) as ApiErrorLike
  const sources: unknown[] = [e, e.details, (e.response?.data as ApiErrorLike | undefined)?.details, e.response?.data]
  for (const src of sources) {
    if (!src || typeof src !== 'object') continue
    for (const key of keys) {
      const v = (src as Record<string, unknown>)[key]
      if (Array.isArray(v)) return v.filter((x): x is string => typeof x === 'string')
    }
  }
  return []
}

/** 409 on send: customers whose amounts changed since the preview. */
export function changedCustomerIds(err: unknown): string[] {
  return stringListFrom(err, ['changed', 'changedCustomerIds'])
}

/** 400 on send when nobody is sendable: `{ message, skipped: [{ customerId, reason }] }`. */
export function skippedFromError(err: unknown): { customerId: string; reason: string }[] {
  const e = (err ?? {}) as ApiErrorLike
  for (const src of [e, e.details as ApiErrorLike | undefined, e.response?.data as ApiErrorLike | undefined]) {
    const v = src && typeof src === 'object' ? (src as Record<string, unknown>).skipped : undefined
    if (Array.isArray(v)) {
      return v.filter(
        (x): x is { customerId: string; reason: string } =>
          !!x && typeof x === 'object' && typeof (x as { customerId?: unknown }).customerId === 'string',
      )
    }
  }
  return []
}

/** 400 on template save: unknown `{:VARIABLE:}` names. */
export function unknownVariables(err: unknown): string[] {
  const list = stringListFrom(err, ['unknownVariables', 'unknown', 'variables'])
  if (list.length) return list
  // Fall back to parsing names out of the message, e.g. "Biến không hợp lệ: {:FOO:}, {:BAR:}".
  const msg = apiErrorMessage(err, '')
  return Array.from(new Set(Array.from(msg.matchAll(/\{:([A-Z0-9_]+):\}/g), (m) => m[1])))
}

export default debtReminderService
