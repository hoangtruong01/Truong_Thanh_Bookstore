import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'
import { createRouter, createMemoryHistory } from 'vue-router'
import AuditHistoryDrawer from '../AuditHistoryDrawer.vue'
import { auditLogService } from '@/services/audit-log.service'
import type { AuditLogEntry } from '@/types/audit-log'

vi.mock('@/services/audit-log.service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/audit-log.service')>()
  return { ...actual, auditLogService: { list: vi.fn(), ledger: vi.fn(), actors: vi.fn() } }
})
const svc = vi.mocked(auditLogService)

function entry(id: string, extra: Partial<AuditLogEntry> = {}): AuditLogEntry {
  return {
    _id: id,
    actorId: '65f000000000000000000001',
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

function page<T>(data: T[], p = 1, totalPages = 1) {
  return { data, total: data.length, page: p, limit: 30, totalPages }
}

let wrapper: VueWrapper | null = null

function mountDrawer(props: Record<string, unknown> = {}, router?: ReturnType<typeof createRouter>) {
  wrapper = mount(AuditHistoryDrawer, {
    attachTo: document.body,
    props: { entityType: 'USER', entityId: 'u1', title: 'Lê Thu Hà', subtitle: 'ha.le@truongthanh.vn · Nhân viên', ...props },
    global: { stubs: { teleport: true }, plugins: router ? [router] : [] },
  })
  return wrapper
}

describe('AuditHistoryDrawer', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    svc.ledger.mockResolvedValue(page([]))
  })
  afterEach(() => {
    wrapper?.unmount()
    wrapper = null
    document.body.innerHTML = ''
  })

  it('tải lịch sử của đúng đối tượng, hiện người làm, giờ và thay đổi', async () => {
    svc.list.mockResolvedValue(page([entry('a1')]))
    const w = mountDrawer()
    expect(w.find('[data-test="audit-drawer-loading"]').exists()).toBe(true)
    await flushPromises()

    expect(svc.list).toHaveBeenCalledWith({ entityType: 'USER', entityId: 'u1', includeRelated: false, page: 1, limit: 30 })
    expect(svc.ledger).not.toHaveBeenCalled()
    const ev = w.find('[data-test="audit-event"]')
    expect(ev.text()).toContain('Đổi quyền')
    expect(ev.text()).toContain('Nguyễn Văn An')
    expect(ev.text()).toContain('09:42') // 02:42 UTC = 09:42 giờ VN
    expect(ev.text()).toContain('Kho')
    expect(ev.text()).toContain('Tài chính')
    expect(w.find('[role="dialog"]').attributes('aria-modal')).toBe('true')
    expect(w.find('[data-test="audit-drawer-end"]').text()).toContain('Hết lịch sử')
  })

  it('bộ lọc nhanh chỉ giữ đúng nhóm thao tác', async () => {
    svc.list.mockResolvedValue(
      page([
        entry('a1'),
        entry('a2', { action: 'USER_LOCK', changes: [{ field: 'status', before: true, after: false }], createdAt: '2026-12-23T01:00:00.000Z' }),
      ]),
    )
    const w = mountDrawer()
    await flushPromises()
    expect(w.findAll('[data-test="audit-event"]')).toHaveLength(2)

    await w.find('[data-test="audit-segment-status"]').trigger('click')
    const events = w.findAll('[data-test="audit-event"]')
    expect(events).toHaveLength(1)
    expect(events[0].text()).toContain('Khóa tài khoản')
    expect(events[0].text()).toContain('Đã khóa')
    expect(w.find('[data-test="audit-segment-status"]').attributes('aria-pressed')).toBe('true')

    await w.find('[data-test="audit-segment-lifecycle"]').trigger('click')
    expect(w.find('[data-test="audit-drawer-segment-empty"]').exists()).toBe(true)
  })

  it('chưa có gì thì hiện trạng thái trống có giải thích', async () => {
    svc.list.mockResolvedValue(page([]))
    const w = mountDrawer()
    await flushPromises()
    expect(w.find('[data-test="audit-drawer-empty"]').text()).toContain('Chưa có thay đổi nào được ghi lại')
  })

  it('lỗi tải: báo lỗi dễ hiểu và cho thử lại', async () => {
    svc.list.mockRejectedValueOnce({ statusCode: 403, message: 'Forbidden' })
    svc.list.mockResolvedValueOnce(page([entry('a1')]))
    const w = mountDrawer()
    await flushPromises()
    const err = w.find('[data-test="audit-drawer-error"]')
    expect(err.text()).toContain('Bạn không có quyền xem lịch sử này.')
    await err.find('button').trigger('click')
    await flushPromises()
    expect(svc.list).toHaveBeenCalledTimes(2)
    expect(w.findAll('[data-test="audit-event"]')).toHaveLength(1)
  })

  it('Tải thêm lấy trang kế tiếp rồi báo hết lịch sử', async () => {
    svc.list.mockResolvedValueOnce(page([entry('a1')], 1, 2))
    svc.list.mockResolvedValueOnce(page([entry('a0', { createdAt: '2026-12-20T02:00:00.000Z' })], 2, 2))
    const w = mountDrawer()
    await flushPromises()
    expect(w.find('[data-test="audit-drawer-end"]').exists()).toBe(false)

    await w.find('[data-test="audit-load-more"]').trigger('click')
    await flushPromises()
    expect(svc.list).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }))
    expect(w.findAll('[data-test="audit-event"]')).toHaveLength(2)
    expect(w.find('[data-test="audit-load-more"]').exists()).toBe(false)
    expect(w.find('[data-test="audit-drawer-end"]').exists()).toBe(true)
  })

  it('tồn kho: gộp sổ kho, bỏ dòng trùng, chỉ hiện phần đầy đủ khi nhật ký còn trang', async () => {
    const adjust = entry('s1', {
      entityType: 'INVENTORY',
      entityId: 'p1',
      entityLabel: 'VO-96 · Vở 96 trang',
      action: 'STOCK_ADJUST',
      changes: [{ field: 'currentStock', label: 'Tồn', before: 1250, after: 1240 }],
      meta: { change: -10, note: 'Hư hỏng do nước' },
      createdAt: '2026-12-23T02:15:00.300Z',
    })
    const transfer = entry('t1', {
      entityType: 'STOCK_TRANSFER',
      entityId: 'tr1',
      entityLabel: 'TRF-0012',
      action: 'TRANSFER_CREATE',
      changes: [],
      meta: { from: 'Kho chính', to: 'Cửa hàng Q.3', totalQty: 120 },
      createdAt: '2026-12-22T01:40:00.000Z',
    })
    svc.list.mockResolvedValue(page([adjust, transfer], 1, 2))
    svc.ledger.mockResolvedValue(
      page([
        { _id: 'l1', type: 'SALE', change: -2, stockBefore: 1240, stockAfter: 1238, createdAt: '2026-12-23T04:00:00.000Z', reference: 'POS-0001' },
        { _id: 'l2', type: 'ADJUSTMENT', change: -10, stockBefore: 1250, stockAfter: 1240, createdAt: '2026-12-23T02:15:00.000Z' },
        { _id: 'l3', type: 'OPENING_BALANCE', change: 1250, stockBefore: 0, stockAfter: 1250, createdAt: '2026-10-01T01:00:00.000Z' },
      ]),
    )
    const w = mountDrawer({
      entityType: 'INVENTORY',
      entityId: 'p1',
      title: 'Vở 96 trang',
      includeRelated: true,
      includeLedger: true,
      variant: 'inventory',
      avatarText: 'VO',
    })
    await flushPromises()

    expect(svc.list).toHaveBeenCalledWith(expect.objectContaining({ entityType: 'INVENTORY', entityId: 'p1', includeRelated: true }))
    expect(svc.ledger).toHaveBeenCalledWith('p1', 1, 30)
    const texts = w.findAll('[data-test="audit-event"]').map((e) => e.text())
    // POS (sổ kho) + điều chỉnh (nhật ký, bản sổ kho trùng bị bỏ) + phiếu chuyển; tồn đầu kỳ chờ "Tải thêm".
    expect(texts).toHaveLength(3)
    expect(texts[0]).toContain('Bán hàng / xuất kho')
    expect(texts[0]).toContain('Từ sổ kho')
    expect(texts[1]).toContain('Điều chỉnh tồn')
    expect(texts[1]).toContain('Hư hỏng do nước')
    expect(texts[2]).toContain('Chuyển kho · TRF-0012')
    expect(texts.join(' ')).not.toContain('Tồn đầu kỳ')

    await w.find('[data-test="audit-segment-flow"]').trigger('click')
    expect(w.findAll('[data-test="audit-event"]')).toHaveLength(1)
  })

  it('Esc đóng; mở thì đưa tiêu điểm vào nút Đóng, đóng thì trả về chỗ cũ', async () => {
    svc.list.mockResolvedValue(page([]))
    const trigger = document.createElement('button')
    document.body.appendChild(trigger)
    trigger.focus()
    const w = mountDrawer()
    await flushPromises()
    expect(document.activeElement?.getAttribute('data-test')).toBe('audit-drawer-close')

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(w.emitted('close')).toHaveLength(1)

    w.unmount()
    wrapper = null
    expect(document.activeElement).toBe(trigger)
  })

  it('chỉ hiện liên kết sang trang Nhật ký thao tác khi route đã có', async () => {
    svc.list.mockResolvedValue(page([entry('a1')]))
    const withoutRoute = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { template: '<div />' } }] })
    let w = mountDrawer({}, withoutRoute)
    await flushPromises()
    expect(w.text()).not.toContain('Xem toàn bộ trong Nhật ký thao tác')
    w.unmount()

    const withRoute = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: { template: '<div />' } },
        { path: '/admin/audit-logs', name: 'AdminAuditLogs', component: { template: '<div />' } },
      ],
    })
    w = mountDrawer({}, withRoute)
    await flushPromises()
    const link = w.findAll('a').find((a) => a.text().includes('Xem toàn bộ trong Nhật ký thao tác'))
    expect(link?.attributes('href')).toBe('/admin/audit-logs?entityType=USER&entityId=u1&label=L%C3%AA+Thu+H%C3%A0')
  })
})
