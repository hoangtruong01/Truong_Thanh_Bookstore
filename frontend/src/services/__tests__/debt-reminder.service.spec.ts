import { describe, it, expect, vi, beforeEach } from 'vitest'

const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), post: vi.fn() }))
vi.mock('@/utils/api', () => ({ default: api }))

import {
  debtReminderService,
  buildSaveTemplatePayload,
  changedCustomerIds,
  skippedFromError,
  unknownVariables,
  apiErrorStatus,
} from '../debt-reminder.service'
import { base64ToUtf8 } from '@/utils/base64'

const envelope = (data: unknown, meta: unknown = null) => ({ success: true, data, meta })

describe('debtReminderService', () => {
  beforeEach(() => vi.clearAllMocks())

  it('GET /debt-reminders/template unwraps the envelope', async () => {
    const payload = { template: null, defaultTemplate: { subject: 's' }, variables: [], emailConfigured: true }
    api.get.mockResolvedValue(envelope(payload))
    await expect(debtReminderService.getTemplate()).resolves.toEqual(payload)
    expect(api.get).toHaveBeenCalledWith('/debt-reminders/template')
  })

  it('PUT template sends base64 body, expectedVersion and skips the global toast', async () => {
    api.put.mockResolvedValue(envelope({ version: 4 }))
    const payload = buildSaveTemplatePayload({
      subject: 'Thông báo công nợ {:CUSTOMER_NAME:}',
      bodyHtml: '<table><tr><td style="text-align:center">Kính gửi</td></tr></table>',
      payBeforeDays: 7,
      cooldownDays: 3,
      internalCc: ['ketoan@example.vn'],
      expectedVersion: 3,
    })
    expect(payload).not.toHaveProperty('bodyHtml')
    expect(base64ToUtf8(payload.bodyHtmlBase64)).toContain('Kính gửi')
    await debtReminderService.saveTemplate(payload)
    expect(api.put).toHaveBeenCalledWith('/debt-reminders/template', payload, { skipGlobalErrorHandler: true })
  })

  it('omits expectedVersion when there is no saved template yet', () => {
    const p = buildSaveTemplatePayload({ subject: 's', bodyHtml: 'b', payBeforeDays: 7, cooldownDays: 0, internalCc: [] })
    expect(p).not.toHaveProperty('expectedVersion')
  })

  it('GET debtors maps the paginated envelope (meta + summary) and drops empty params', async () => {
    const summary = { customerCount: 2, totalRemaining: 10, totalOverdue: 5, dueIn7Days: 1 }
    api.get.mockResolvedValue(envelope([{ customerId: 'c1' }], { page: 2, limit: 20, total: 41, totalPages: 3, summary }))
    const res = await debtReminderService.getDebtors({ page: 2, limit: 20, search: '', scope: 'overdue', customerType: undefined })
    expect(api.get).toHaveBeenCalledWith('/debt-reminders/debtors', { params: { page: 2, limit: 20, scope: 'overdue' } })
    expect(res).toMatchObject({ data: [{ customerId: 'c1' }], total: 41, page: 2, limit: 20, summary })
  })

  it('GET debtors also accepts the plain contract shape', async () => {
    const summary = { customerCount: 1, totalRemaining: 1, totalOverdue: 0, dueIn7Days: 0 }
    api.get.mockResolvedValue({ data: { data: [], total: 0, page: 1, limit: 20, summary } })
    const res = await debtReminderService.getDebtors({ page: 1, limit: 20 })
    expect(res.summary).toEqual(summary)
  })

  it('uses the documented URLs for detail, contact, preview, send, batches and retry', async () => {
    api.get.mockResolvedValue(envelope({}))
    api.put.mockResolvedValue(envelope({}))
    api.post.mockResolvedValue(envelope({}))
    await debtReminderService.getDebtor('c1')
    await debtReminderService.updateContact('c1', { billingName: 'A', email: 'a@x.vn', cc: [], contactName: '', address: '', expectedRevision: 2 })
    await debtReminderService.preview(['c1', 'c2'])
    const sendPayload = { customerIds: ['c1'], fingerprints: { c1: 'f1' }, idempotencyKey: 'drs_abcdefabcdef1234', confirmed: true as const }
    await debtReminderService.send(sendPayload)
    await debtReminderService.getBatch('b1')
    await debtReminderService.retryItem('b1', 'i1')
    expect(api.get).toHaveBeenCalledWith('/debt-reminders/debtors/c1')
    expect(api.put).toHaveBeenCalledWith('/debt-reminders/contacts/c1', expect.objectContaining({ expectedRevision: 2 }), expect.anything())
    expect(api.post).toHaveBeenCalledWith('/debt-reminders/preview', { customerIds: ['c1', 'c2'] }, expect.anything())
    expect(api.post).toHaveBeenCalledWith('/debt-reminders/send', sendPayload, expect.anything())
    expect(api.get).toHaveBeenCalledWith('/debt-reminders/batches/b1', expect.anything())
    expect(api.post).toHaveBeenCalledWith('/debt-reminders/batches/b1/items/i1/retry', {}, expect.anything())
  })
})

describe('error helpers', () => {
  it('reads `changed` from a 409 body without statusCode', () => {
    expect(changedCustomerIds({ message: 'Số liệu đã thay đổi', changed: ['c1', 'c2'] })).toEqual(['c1', 'c2'])
    expect(changedCustomerIds({ message: 'x', details: { changed: ['c3'] } })).toEqual(['c3'])
    expect(changedCustomerIds({ message: 'Chưa thiết lập mẫu nhắc nợ', statusCode: 409 })).toEqual([])
  })

  it('reads skipped reasons from a 400 send body', () => {
    expect(skippedFromError({ message: 'x', skipped: [{ customerId: 'c1', reason: 'NO_EMAIL' }] })).toEqual([
      { customerId: 'c1', reason: 'NO_EMAIL' },
    ])
  })

  it('reads unknown variables from details or the message', () => {
    expect(unknownVariables({ statusCode: 400, details: { unknownVariables: ['FOO'] } })).toEqual(['FOO'])
    expect(unknownVariables({ statusCode: 400, message: 'Biến không hợp lệ: {:FOO:}, {:BAR:}' })).toEqual(['FOO', 'BAR'])
  })

  it('reads the HTTP status from the filter body or an axios error', () => {
    expect(apiErrorStatus({ statusCode: 409 })).toBe(409)
    expect(apiErrorStatus({ response: { status: 400 } })).toBe(400)
    expect(apiErrorStatus({})).toBeUndefined()
  })
})
