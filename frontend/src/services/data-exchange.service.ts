import api from '@/utils/api'

/** Loại dữ liệu nhập Excel qua pipeline dùng chung `data-exchange` (backend). */
export type DataExchangeType = 'products' | 'suppliers' | 'opening_stock'

export interface ImportRowError {
  rowNumber: number
  column: string
  field: string
  value: unknown
  message: string
}

export interface ImportPreviewResult {
  templateType: string
  fileHash: string
  isDuplicateFile: boolean
  totalRows: number
  validRows: number
  invalidRows: number
  skippedRows: number
  errors: ImportRowError[]
  warnings: string[]
}

export interface ImportExecuteResult {
  batchId: string
  success: boolean
  partialSuccess: boolean
  totalRows: number
  importedCount: number
  updatedCount: number
  failedCount: number
  skippedCount: number
  errors: ImportRowError[]
}

/** Nhập/kiểm tra file có thể lâu hơn timeout mặc định 15s. */
const IMPORT_TIMEOUT_MS = 120000

/**
 * API trả về `{ success, data }` (interceptor giữ nguyên envelope) còn request blob
 * trả về axios response → đều lấy `.data`.
 */
function unwrap<T>(res: unknown): T {
  const r = res as { data?: T } | undefined
  return (r && r.data !== undefined ? r.data : res) as T
}

function toFormData(file: File): FormData {
  const formData = new FormData()
  formData.append('file', file)
  return formData
}

export const dataExchangeService = {
  async downloadTemplate(type: DataExchangeType): Promise<Blob> {
    const res = await api.get(`/data-exchange/templates/${type}`, {
      responseType: 'blob',
      skipGlobalToast: true,
    } as never)
    return unwrap<Blob>(res)
  },

  async preview(type: DataExchangeType, file: File): Promise<ImportPreviewResult> {
    const res = await api.post(`/data-exchange/preview/${type}`, toFormData(file), {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: IMPORT_TIMEOUT_MS,
      skipGlobalToast: true,
    } as never)
    return unwrap<ImportPreviewResult>(res)
  },

  async execute(
    type: DataExchangeType,
    file: File,
    options: { skipErrors: boolean },
  ): Promise<ImportExecuteResult> {
    const res = await api.post(`/data-exchange/execute/${type}`, toFormData(file), {
      params: { skipErrors: options.skipErrors ? 'true' : 'false' },
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: IMPORT_TIMEOUT_MS,
      skipGlobalToast: true,
    } as never)
    return unwrap<ImportExecuteResult>(res)
  },

  async exportErrors(errors: ImportRowError[]): Promise<Blob> {
    const res = await api.post(
      '/data-exchange/errors/export',
      { errors },
      { responseType: 'blob', skipGlobalToast: true } as never,
    )
    return unwrap<Blob>(res)
  },
}

/** Lưu Blob thành file tải xuống trên trình duyệt. */
export function saveBlob(blob: Blob, fileName: string): void {
  const url = window.URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.setAttribute('download', fileName)
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.URL.revokeObjectURL(url)
}

/** Lấy thông báo lỗi từ lỗi API (kể cả khi body lỗi là Blob của request tải file). */
export async function extractApiError(err: unknown, fallback: string): Promise<string> {
  const e = err as { message?: unknown; response?: { data?: unknown } } | Blob | undefined
  const body = e instanceof Blob ? e : (e as { response?: { data?: unknown } })?.response?.data
  if (body instanceof Blob) {
    try {
      const json = JSON.parse(await body.text()) as { message?: unknown }
      return messageText(json.message) || fallback
    } catch {
      return fallback
    }
  }
  return messageText((e as { message?: unknown })?.message) || fallback
}

function messageText(msg: unknown): string {
  if (Array.isArray(msg)) return msg.filter((m) => typeof m === 'string').join('; ')
  return typeof msg === 'string' ? msg : ''
}
