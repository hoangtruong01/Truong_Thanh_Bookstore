import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises, enableAutoUnmount } from '@vue/test-utils'
import { reactive } from 'vue'
import { createRouter, createMemoryHistory } from 'vue-router'
import AuditLogs from '../AuditLogs.vue'
import { auditLogService } from '@/services/audit-log.service'
import type { AuditLogEntry, AuditLogPage } from '@/types/audit-log'

const authState = reactive<{ user: { role: string; permissions?: string[] } | null }>({ user: { role: 'ADMIN' } })

vi.mock('@/stores/auth', () => ({ useAuthStore: () => authState }))

vi.mock('@/services/audit-log.service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/audit-log.service')>()
  return { ...actual, auditLogService: { list: vi.fn(), actors: vi.fn(), ledger: vi.fn() } }
})
const svc = vi.mocked(auditLogService)

// Trang trước còn gắn sẽ phản ứng theo authState dùng chung — gỡ sau mỗi test.
enableAutoUnmount(afterEach)

const AN ='65f000000000000000000001'

function entry(id: string, extra: Partial<AuditLogEntry> = {}): AuditLogEntry {
  return {
    _id: id,
    actorId: AN,
    actorName: 'Nguyễn Văn An',
    actorRole: 'ADMIN',
    entityType: 'USER',
    entityId: 'u1',
    entityLabel: 'Lê Thu Hà',
    action: 'USER_PERMISSIONS_CHANGE',
    changes: [{ field: 'permissions', label: 'Quyền', before: ['MANAGE_FINANCE'], after: ['MANAGE_INVENTORY'] }],
    createdAt: '2026-12-23T02:42:00.000Z',
    ...extra,
  }
}

function page(data: AuditLogEntry[], p = 1, total = data.length, totalPages = Math.ceil(total / 20)): AuditLogPage {
  return { data, total, page: p, limit: 20, totalPages }
}

async function mountAt(url = '/admin/audit-logs') {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/admin/audit-logs', name: 'AdminAuditLogs', component: AuditLogs },
      { path: '/admin/other', component: { template: '<div />' } },
    ],
  })
  router.push(url)
  await router.isReady()
  const w = mount(AuditLogs, { global: { plugins: [router] } })
  await flushPromises()
  return { w, router }
}

describe('AuditLogs.vue — Nhật ký thao tác', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    authState.user = { role: 'ADMIN' }
    svc.list.mockResolvedValue(page([]))
    svc.actors.mockResolvedValue([{ id: AN, name: 'Nguyễn Văn An', role: 'ADMIN' }])
  })

  it('quản trị: tải trang đầu, hiện bảng, tổng số và phân trang', async () => {
    svc.list.mockResolvedValue(page([entry('a1'), entry('a2', { action: 'USER_LOCK', changes: [{ field: 'status', before: true, after: false }] })]))
    const { w } = await mountAt()

    expect(svc.list).toHaveBeenCalledTimes(1)
    expect(svc.list.mock.calls[0][0]).toEqual({ page: 1, limit: 20 })
    expect(svc.actors).toHaveBeenCalledTimes(1)
    const rows = w.findAll('[data-test="audit-row"]')
    expect(rows).toHaveLength(2)
    expect(rows[0].text()).toContain('Nguyễn Văn An')
    expect(rows[0].text()).toContain('Quản trị viên')
    expect(rows[0].text()).toContain('Đổi quyền')
    expect(rows[0].text()).toContain('Lê Thu Hà')
    expect(rows[0].text()).toContain('09:42')
    expect(rows[1].text()).toContain('Đã khóa')
    expect(w.find('[data-test="audit-scope"]').text()).toContain('Mọi thời gian')
    expect(w.find('[data-test="audit-scope"]').text()).toContain('2 thao tác')
    expect(w.find('[data-test="audit-pagination"]').text()).toContain('Hiển thị 1–2 / 2')
    expect(w.find('[data-test="audit-prev"]').attributes('disabled')).toBeDefined()
    expect(w.find('[data-test="audit-next"]').attributes('disabled')).toBeDefined()
    expect(w.findAll('#al-type option')).toHaveLength(7)
    expect(w.find('#al-actor').text()).toContain('Nguyễn Văn An')
  })

  it('đọc bộ lọc từ URL (mở từ ngăn Lịch sử cập nhật)', async () => {
    svc.list.mockResolvedValue(page([entry('a1', { action: 'USER_LOCK' })], 2, 21))
    const { w } = await mountAt(
      `/admin/audit-logs?entityType=USER&entityId=u1&label=${encodeURIComponent('Lê Thu Hà')}&includeRelated=1&action=USER_LOCK&actorId=${AN}&from=2026-12-01&to=2026-12-23&page=2`,
    )

    expect(svc.list.mock.calls[0][0]).toEqual({
      entityType: 'USER',
      entityId: 'u1',
      includeRelated: true,
      actorId: AN,
      action: 'USER_LOCK',
      from: '2026-12-01',
      to: '2026-12-23',
      page: 2,
      limit: 20,
    })
    const scope = w.find('[data-test="audit-scope"]').text()
    for (const chip of ['01/12/2026 – 23/12/2026', 'Tài khoản', 'Lê Thu Hà', 'Nguyễn Văn An', 'Khóa tài khoản']) expect(scope).toContain(chip)
    expect(w.find('[data-test="audit-pagination"]').text()).toContain('Hiển thị 21–21 / 21')
    expect((w.find('#al-type').element as HTMLSelectElement).value).toBe('USER')
    expect((w.find('#al-action').element as HTMLSelectElement).value).toBe('USER_LOCK')
  })

  it('bỏ giá trị không hợp lệ trên URL', async () => {
    await mountAt('/admin/audit-logs?entityType=HACK&entityId=u1&action=NOPE&actorId=abc&from=2026/12/01&to=x&page=-3')
    expect(svc.list.mock.calls[0][0]).toEqual({ page: 1, limit: 20 })

    svc.list.mockClear()
    await mountAt('/admin/audit-logs?entityType=USER&action=STOCK_IMPORT')
    expect(svc.list.mock.calls[0][0]).toEqual({ entityType: 'USER', page: 1, limit: 20 })
  })

  it('bấm Lọc: ghi bộ lọc lên URL, về trang 1 và tải lại', async () => {
    svc.list.mockResolvedValue(page([entry('a1')], 3, 50))
    const { w, router } = await mountAt('/admin/audit-logs?page=3')
    expect(svc.list.mock.calls[0][0]).toEqual({ page: 3, limit: 20 })

    await w.find('#al-type').setValue('INVENTORY')
    expect(w.find('#al-action').text()).not.toContain('Khóa tài khoản')
    await w.find('#al-action').setValue('STOCK_IMPORT')
    await w.find('#al-actor').setValue(AN)
    await w.find('input[aria-label="Từ ngày"]').setValue('2026-12-01')
    await w.find('input[aria-label="Đến ngày"]').setValue('2026-12-20')
    await w.find('[data-test="audit-filters"]').trigger('submit')
    await flushPromises()

    expect(router.currentRoute.value.query).toEqual({
      entityType: 'INVENTORY',
      action: 'STOCK_IMPORT',
      actorId: AN,
      from: '2026-12-01',
      to: '2026-12-20',
    })
    expect(svc.list).toHaveBeenLastCalledWith({
      entityType: 'INVENTORY',
      actorId: AN,
      action: 'STOCK_IMPORT',
      from: '2026-12-01',
      to: '2026-12-20',
      page: 1,
      limit: 20,
    })
  })

  it('ngày bắt đầu sau ngày kết thúc: báo lỗi, không lọc', async () => {
    const { w, router } = await mountAt()
    await w.find('input[aria-label="Từ ngày"]').setValue('2026-12-20')
    await w.find('input[aria-label="Đến ngày"]').setValue('2026-12-01')
    await w.find('[data-test="audit-filters"]').trigger('submit')
    await flushPromises()

    expect(w.find('[data-test="audit-filters"] [role="alert"]').text()).toBe('Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.')
    expect(router.currentRoute.value.query).toEqual({})
    expect(svc.list).toHaveBeenCalledTimes(1)
  })

  it('nhân viên chỉ thấy loại đối tượng mình có quyền', async () => {
    authState.user = { role: 'STAFF', permissions: ['MANAGE_INVENTORY'] }
    const { w } = await mountAt('/admin/audit-logs?entityType=USER&action=USER_LOCK')

    expect(svc.list.mock.calls[0][0]).toEqual({ page: 1, limit: 20 })
    const types = w.findAll('#al-type option').map((o) => o.text())
    expect(types).toEqual(['Tất cả', 'Tồn kho', 'Kho hàng', 'Chuyển kho', 'Kiểm kê'])
    const actions = w.find('#al-action').text()
    expect(actions).toContain('Nhập kho')
    expect(actions).not.toContain('Khóa tài khoản')
    expect(actions).not.toContain('Cập nhật hồ sơ khách')
  })

  it('không có quyền xem loại nào: báo rõ, không gọi API', async () => {
    authState.user = { role: 'STAFF', permissions: ['MANAGE_ORDERS'] }
    const { w } = await mountAt()
    expect(w.find('[data-test="audit-no-access"]').exists()).toBe(true)
    expect(w.find('[data-test="audit-filters"]').exists()).toBe(false)
    expect(svc.list).not.toHaveBeenCalled()
    expect(svc.actors).not.toHaveBeenCalled()
  })

  it('thông tin tài khoản nạp sau khi mở trang thì tự tải', async () => {
    authState.user = null
    const { w } = await mountAt()
    expect(w.find('[data-test="audit-no-access"]').exists()).toBe(true)
    expect(svc.list).not.toHaveBeenCalled()

    authState.user = { role: 'ADMIN' }
    await flushPromises()
    expect(svc.list).toHaveBeenCalledTimes(1)
    expect(svc.actors).toHaveBeenCalledTimes(1)
    expect(w.find('[data-test="audit-empty"]').text()).toContain('Chưa có thao tác nào được ghi lại')
  })

  it('lỗi tải: thông báo dễ hiểu và Thử lại', async () => {
    svc.list.mockRejectedValueOnce({ statusCode: 403, message: 'Forbidden' })
    svc.list.mockResolvedValueOnce(page([entry('a1')]))
    const { w } = await mountAt()

    const err = w.find('[data-test="audit-error"]')
    expect(err.text()).toContain('Bạn không có quyền xem lịch sử này.')
    await err.find('button').trigger('click')
    await flushPromises()
    expect(svc.list).toHaveBeenCalledTimes(2)
    expect(w.findAll('[data-test="audit-row"]')).toHaveLength(1)
  })

  it('không có kết quả theo bộ lọc: gợi ý và Xóa bộ lọc', async () => {
    const { w, router } = await mountAt('/admin/audit-logs?entityType=USER')
    const empty = w.find('[data-test="audit-empty"]')
    expect(empty.text()).toContain('Không có thao tác phù hợp bộ lọc')

    await empty.find('button').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({})
    expect(svc.list).toHaveBeenLastCalledWith({ page: 1, limit: 20 })
    expect(w.find('[data-test="audit-empty"]').text()).toContain('Chưa có thao tác nào được ghi lại')
  })

  it('bỏ một bộ lọc bằng nút × trên chip, giữ bộ lọc khác', async () => {
    const { w, router } = await mountAt('/admin/audit-logs?entityType=USER&action=USER_LOCK')
    await w.find('button[aria-label="Bỏ lọc Khóa tài khoản"]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ entityType: 'USER' })
    expect(svc.list).toHaveBeenLastCalledWith({ entityType: 'USER', page: 1, limit: 20 })
  })

  it('mở chi tiết một dòng: thấy máy, mã yêu cầu và màn thao tác', async () => {
    svc.list.mockResolvedValue(page([entry('a1', { ip: '10.0.0.5', correlationId: 'req-123', route: 'PATCH /api/users/u1/permissions' })]))
    const { w } = await mountAt()

    const btn = w.find('[data-test="audit-expand"]')
    expect(btn.attributes('aria-expanded')).toBe('false')
    await btn.trigger('click')
    expect(btn.attributes('aria-expanded')).toBe('true')
    const detail = w.find('#al-exp-a1')
    expect(detail.text()).toContain('Máy: 10.0.0.5')
    expect(detail.text()).toContain('Mã yêu cầu: req-123')
    expect(detail.text()).toContain('Thao tác qua: Người dùng & Phân quyền')
    expect(detail.text()).toContain('Kho')
  })

  it('Trang sau: đổi URL và tải trang kế', async () => {
    svc.list.mockResolvedValue(page(Array.from({ length: 20 }, (_, i) => entry(`a${i}`)), 1, 45))
    const { w, router } = await mountAt()
    expect(w.find('[data-test="audit-prev"]').attributes('disabled')).toBeDefined()

    await w.find('[data-test="audit-next"]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ page: '2' })
    expect(svc.list).toHaveBeenLastCalledWith({ page: 2, limit: 20 })
  })

  it('số trang vượt quá (sửa tay trên URL): tự về trang cuối có dữ liệu', async () => {
    svc.list.mockImplementation((q) =>
      Promise.resolve(q.page === 9 ? page([], 9, 45) : page(Array.from({ length: 5 }, (_, i) => entry(`a${i}`)), q.page ?? 1, 45)),
    )
    const { w, router } = await mountAt('/admin/audit-logs?page=9')

    expect(router.currentRoute.value.query).toEqual({ page: '3' })
    expect(svc.list).toHaveBeenLastCalledWith({ page: 3, limit: 20 })
    expect(w.findAll('[data-test="audit-row"]')).toHaveLength(5)
    expect(w.find('[data-test="audit-pagination"]').text()).toContain('Hiển thị 41–45 / 45')
  })

  it('kết quả cũ về muộn không ghi đè kết quả mới', async () => {
    let resolveFirst: (v: AuditLogPage) => void = () => {}
    svc.list.mockReturnValueOnce(new Promise<AuditLogPage>((r) => (resolveFirst = r)))
    svc.list.mockResolvedValueOnce(page([entry('new', { entityLabel: 'Kết quả mới' })]))
    const { w, router } = await mountAt()

    await router.replace({ query: { entityType: 'USER' } })
    await flushPromises()
    resolveFirst(page([entry('old', { entityLabel: 'Kết quả cũ' })]))
    await flushPromises()

    const rows = w.findAll('[data-test="audit-row"]')
    expect(rows).toHaveLength(1)
    expect(rows[0].text()).toContain('Kết quả mới')
  })

  it('rời sang trang khác thì không tải lại theo query của trang đó', async () => {
    const { router } = await mountAt()
    expect(svc.list).toHaveBeenCalledTimes(1)
    await router.push('/admin/other?entityType=USER')
    await flushPromises()
    expect(svc.list).toHaveBeenCalledTimes(1)
  })
})
