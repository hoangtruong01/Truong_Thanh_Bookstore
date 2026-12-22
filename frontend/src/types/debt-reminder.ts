// Types for the debt reminder email API (base /api/debt-reminders).

export type DebtorScope = 'all' | 'overdue' | 'due7'
export type DebtorBlockReason = 'NO_EMAIL' | 'COOLDOWN'
export type PreviewBlockReason = DebtorBlockReason | 'PAID'
export type ReminderItemStatus = 'QUEUED' | 'SENT' | 'FAILED'

export interface DebtReminderTemplateFields {
  subject: string
  bodyHtml: string
  payBeforeDays: number
  cooldownDays: number
  internalCc: string[]
}

export interface DebtReminderTemplate extends DebtReminderTemplateFields {
  version: number
  updatedAt: string
  /** Optional: shown in the footer when the server provides it. */
  updatedByName?: string
}

export interface TemplateVariable {
  name: string
  label: string
  group: string
}

export interface TemplateResponse {
  template: DebtReminderTemplate | null
  defaultTemplate: DebtReminderTemplateFields
  variables: TemplateVariable[]
  emailConfigured: boolean
}

export interface SaveTemplatePayload {
  subject: string
  bodyHtmlBase64: string
  payBeforeDays: number
  cooldownDays: number
  internalCc: string[]
  expectedVersion?: number
}

export interface TemplatePreviewPayload {
  subject: string
  bodyHtmlBase64: string
  payBeforeDays: number
  customerId?: string
}

export interface RenderedEmail {
  subject: string
  html: string
}

export interface LastReminder {
  batchId: string
  sentAt: string | null
  status: ReminderItemStatus
  createdByName: string
  createdAt: string
}

export interface Debtor {
  customerId: string
  customerName: string
  customerType: string | null
  email: string | null
  cc: string[]
  contactName: string
  invoiceCount: number
  totalRemaining: number
  totalOverdue: number
  earliestDueDate: string
  maxOverdueDays: number
  lastReminder: LastReminder | null
  cooldownUntil: string | null
  canSend: boolean
  blockReason: DebtorBlockReason | null
}

export interface DebtorSummary {
  customerCount: number
  totalRemaining: number
  totalOverdue: number
  dueIn7Days: number
}

export interface DebtorListParams {
  page?: number
  limit?: number
  search?: string
  customerType?: string
  scope?: DebtorScope
}

export interface DebtorListResponse {
  data: Debtor[]
  total: number
  page: number
  limit: number
  summary: DebtorSummary
}

export interface DebtorContact {
  billingName: string
  email: string
  cc: string[]
  contactName: string
  address: string
  revision: number
}

export interface InvoiceItemLine {
  name: string
  quantity: number
  unitPrice: number
  lineTotal: number
}

export interface InvoicePayment {
  entryCode: string
  amount: number
  collectedAt: string
  reversed: boolean
}

export interface DebtorInvoice {
  _id: string
  invoiceCode: string
  purchasedAt: string | null
  dueDate: string
  totalAmount: number
  paidAmount: number
  remainingAmount: number
  overdueDays: number
  status: string
  items: InvoiceItemLine[] | null
  payments: InvoicePayment[]
}

export interface DebtorReminderHistory {
  batchId: string
  batchCode: string
  itemId: string
  status: ReminderItemStatus
  totalRemaining: number
  sentAt: string | null
  createdByName: string
  createdAt: string
}

export interface DebtorDetail {
  customer: {
    customerId: string
    customerName: string
    customerType: string | null
    contact: DebtorContact | null
    accountEmail: string | null
    phone: string | null
  }
  totals: { totalRemaining: number; totalOverdue: number; invoiceCount: number }
  invoices: DebtorInvoice[]
  reminders: DebtorReminderHistory[]
}

export interface UpdateContactPayload {
  billingName: string
  email: string
  cc: string[]
  contactName: string
  address: string
  expectedRevision?: number
}

export interface PreviewItem {
  customerId: string
  customerName: string
  email: string | null
  cc: string[]
  subject: string
  html: string
  invoiceCount: number
  totalRemaining: number
  totalOverdue: number
  fingerprint: string
  canSend: boolean
  blockReason: PreviewBlockReason | null
}

export interface PreviewResponse {
  templateVersion: number
  generatedAt: string
  items: PreviewItem[]
}

export interface SendPayload {
  customerIds: string[]
  fingerprints: Record<string, string>
  idempotencyKey: string
  confirmed: true
}

export interface SendResultItem {
  itemId: string
  customerId: string
  customerName: string
  status: ReminderItemStatus
  totalRemaining: number
}

export interface SendResponse {
  batchId: string
  code: string
  items: SendResultItem[]
  skipped: { customerId: string; reason: string }[]
}

export interface BatchSummary {
  _id: string
  code: string
  createdByName: string
  createdAt: string
  templateVersion: number
  counts: Record<ReminderItemStatus, number>
}

export interface BatchListResponse {
  data: BatchSummary[]
  total: number
  page: number
  limit: number
}

/** `cc` already includes the template's internal CC — display as-is. */
export interface BatchItem {
  _id: string
  customerId: string
  customerName: string
  email: string | null
  cc: string[]
  status: ReminderItemStatus
  attempts: number
  lastError: string | null
  sentAt: string | null
  totalRemaining: number
  subject: string
  html: string
}

export interface BatchDetail extends Omit<BatchSummary, 'counts'> {
  counts?: Record<ReminderItemStatus, number>
  items: BatchItem[]
}

export interface RetryItemResponse {
  itemId: string
  status: ReminderItemStatus
}
