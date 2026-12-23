import { describe, it, expect } from 'vitest'
import {
  ACTION_META,
  actionsFor,
  formatAuditValue,
  formatSigned,
  groupByDay,
  initials,
  isReadableReference,
  ledgerToTimelineItem,
  mergeTimeline,
  permissionDiff,
  routeLabel,
  toTimelineItem,
  viewableEntityTypes,
  vnDayKey,
} from '../auditLogUi'
import type { AuditLogEntry } from '@/types/audit-log'

function entry(extra: Partial<AuditLogEntry>): AuditLogEntry {
  return {
    _id: 'a1',
    actorId: '65f000000000000000000001',
    actorName: 'Nguyễn Văn An',
    actorRole: 'ADMIN',
    entityType: 'USER',
    entityId: 'u1',
    entityLabel: 'Lê Thu Hà',
    action: 'USER_LOCK',
    changes: [],
    createdAt: '2026-12-23T02:42:00.000Z',
    ...extra,
  }
}

describe('auditLogUi — nhãn và quyền xem', () => {
  it('mọi hành động đều có nhãn tiếng Việt và thuộc một loại đối tượng', () => {
    for (const [action, meta] of Object.entries(ACTION_META)) {
      expect(meta.label, action).not.toMatch(/_/)
      expect(meta.entityType).toBeTruthy()
    }
    expect(actionsFor(['USER'])).toEqual([
      'USER_CREATE',
      'USER_ROLE_CHANGE',
      'USER_PERMISSIONS_CHANGE',
      'USER_LOCK',
      'USER_UNLOCK',
      'USER_DELETE',
    ])
  })

  it('cùng quy tắc với backend: admin xem hết, nhân viên theo quyền, tài khoản chỉ admin', () => {
    expect(viewableEntityTypes({ role: 'SUPER_ADMIN' })).toHaveLength(6)
    expect(viewableEntityTypes({ role: 'STAFF', permissions: ['MANAGE_INVENTORY'] })).toEqual([
      'INVENTORY',
      'WAREHOUSE',
      'STOCK_TRANSFER',
      'STOCK_AUDIT',
    ])
    expect(viewableEntityTypes({ role: 'STAFF', permissions: ['MANAGE_CUSTOMERS'] })).toEqual(['CUSTOMER'])
    expect(viewableEntityTypes({ role: 'STAFF', permissions: ['MANAGE_ORDERS'] })).toEqual([])
    expect(viewableEntityTypes({ role: 'CUSTOMER', permissions: ['MANAGE_INVENTORY'] })).toEqual([])
    expect(viewableEntityTypes(null)).toEqual([])
  })
})

describe('auditLogUi — giá trị', () => {
  it('đổi mã thành chữ theo trường và loại đối tượng', () => {
    expect(formatAuditValue('role', 'STAFF')).toBe('Nhân viên')
    expect(formatAuditValue('status', false, 'USER')).toBe('Đã khóa')
    expect(formatAuditValue('status', 'IN_TRANSIT', 'STOCK_TRANSFER')).toBe('Đang vận chuyển')
    expect(formatAuditValue('status', 'PENDING_APPROVAL', 'STOCK_AUDIT')).toBe('Chờ duyệt')
    expect(formatAuditValue('tier', 'PLATINUM')).toBe('Bạch Kim')
    expect(formatAuditValue('customerType', 'SCHOOL')).toBe('Trường học')
    expect(formatAuditValue('carePriority', 'HIGH')).toBe('Cao')
    expect(formatAuditValue('type', 'MAIN', 'WAREHOUSE')).toBe('Kho Tổng')
    expect(formatAuditValue('creditBlocked', true)).toBe('Có')
    expect(formatAuditValue('currentStock', 1240)).toBe('1.240')
    expect(formatAuditValue('role', null)).toBeNull()
    expect(formatAuditValue('address', '')).toBeNull()
  })

  it('dấu trừ đúng kiểu chữ, số theo vi-VN', () => {
    expect(formatSigned(500)).toBe('+500')
    expect(formatSigned(-1250)).toBe('−1.250')
    expect(formatSigned(0)).toBe('0')
  })

  it('so quyền như tập hợp: thêm / bỏ / giữ nguyên, nhãn ngắn kèm nhãn đầy đủ', () => {
    const d = permissionDiff(['VIEW_REPORTS', 'MANAGE_FINANCE'], ['MANAGE_INVENTORY', 'VIEW_REPORTS'])
    expect(d.added).toEqual([{ key: 'MANAGE_INVENTORY', label: 'Kho', title: 'Quản lý kho & Nhập/Xuất' }])
    expect(d.removed.map((p) => p.label)).toEqual(['Tài chính'])
    expect(d.kept.map((p) => p.label)).toEqual(['Báo cáo'])
  })

  it('ẩn khóa chống trùng tự sinh, giữ mã chứng từ do người nhập', () => {
    expect(isReadableReference('NK-1222-004')).toBe(true)
    expect(isReadableReference('3f2b8c1e-9d4a-4f1b-8c2d-1a2b3c4d5e6f')).toBe(false)
    expect(isReadableReference('')).toBe(false)
    expect(isReadableReference(undefined)).toBe(false)
  })
})

describe('auditLogUi — dòng thay đổi', () => {
  it('đổi quyền: chỉ một dòng chip thêm/bỏ', () => {
    const item = toTimelineItem(
      entry({
        action: 'USER_PERMISSIONS_CHANGE',
        changes: [{ field: 'permissions', label: 'Quyền', before: ['MANAGE_FINANCE'], after: ['MANAGE_INVENTORY'] }],
      }),
    )
    expect(item.label).toBe('Đổi quyền')
    expect(item.tone).toBe('perm')
    expect(item.group).toBe('access')
    expect(item.rows).toHaveLength(1)
    expect(item.rows[0]).toMatchObject({ kind: 'set', label: 'Quyền' })
  })

  it('tạo tài khoản: giá trị mới không có giá trị cũ để gạch', () => {
    const item = toTimelineItem(
      entry({
        action: 'USER_CREATE',
        changes: [
          { field: 'role', label: 'Vai trò', before: null, after: 'STAFF' },
          { field: 'permissions', label: 'Quyền', before: [], after: ['VIEW_REPORTS'] },
        ],
      }),
    )
    expect(item.rows[0]).toEqual({ kind: 'diff', label: 'Vai trò', before: null, after: 'Nhân viên' })
    expect(item.rows[1]).toMatchObject({ kind: 'set', added: [{ key: 'VIEW_REPORTS' }], removed: [] })
  })

  it('biến động kho: tồn trước → sau, chênh lệch, chứng từ, ghi chú; bỏ thông tin nội bộ', () => {
    const item = toTimelineItem(
      entry({
        entityType: 'INVENTORY',
        entityId: 'p1',
        action: 'STOCK_IMPORT',
        changes: [{ field: 'currentStock', label: 'Tồn', before: 1550, after: 2050 }],
        meta: { movementType: 'IMPORT', change: 500, reference: 'NK-1222-004', note: 'Nhập lô mới', importCostPrice: 12000 },
      }),
    )
    expect(item.rows).toEqual([
      { kind: 'stock', label: 'Tồn', before: 1550, after: 2050, delta: 500 },
      { kind: 'text', label: 'Chứng từ', value: 'NK-1222-004' },
      { kind: 'text', label: 'Giá nhập', value: '12.000 đ' },
    ])
    expect(item.notes).toEqual([{ label: 'Ghi chú', text: 'Nhập lô mới' }])
  })

  it('hồ sơ khách: ghi chú chỉ báo đã sửa; xét hạng có lý do và chi tiêu', () => {
    const crm = toTimelineItem(entry({ entityType: 'CUSTOMER', action: 'CUSTOMER_CRM_UPDATE', meta: { notesChanged: true } }))
    expect(crm.rows).toEqual([{ kind: 'text', label: 'Ghi chú', value: 'Đã sửa (nội dung không lưu trong lịch sử)' }])

    const tier = toTimelineItem(
      entry({
        entityType: 'CUSTOMER',
        action: 'CUSTOMER_TIER_EVALUATE',
        changes: [{ field: 'tier', label: 'Hạng', before: 'SILVER', after: 'GOLD' }],
        meta: { reason: 'Đủ doanh số 12 tháng', spent365d: 35000000 },
      }),
    )
    expect(tier.rows).toContainEqual({ kind: 'diff', label: 'Hạng', before: 'Hạng Bạc', after: 'Hạng Vàng' })
    expect(tier.rows).toContainEqual({ kind: 'text', label: 'Chi tiêu 365 ngày', value: '35.000.000 đ' })
    expect(tier.notes).toEqual([{ label: 'Lý do', text: 'Đủ doanh số 12 tháng' }])
  })

  it('chuyển kho: tuyến và tổng số lượng', () => {
    const item = toTimelineItem(
      entry({
        entityType: 'STOCK_TRANSFER',
        action: 'TRANSFER_CREATE',
        meta: { from: 'KHO-TONG · Kho chính', to: 'CH-Q3 · Cửa hàng Q.3', itemCount: 2, totalQty: 120 },
      }),
    )
    expect(item.rows).toEqual([
      { kind: 'text', label: 'Tuyến', value: 'KHO-TONG · Kho chính → CH-Q3 · Cửa hàng Q.3' },
      { kind: 'text', label: 'Số dòng hàng', value: '2' },
      { kind: 'text', label: 'Tổng số lượng', value: '120' },
    ])
  })

  it('người thao tác trống là Hệ thống', () => {
    expect(toTimelineItem(entry({ actorId: null, actorName: undefined })).actorName).toBe('Hệ thống')
  })
})

describe('auditLogUi — gộp sổ kho', () => {
  const audit = toTimelineItem(
    entry({
      _id: 'audit-1',
      entityType: 'INVENTORY',
      entityId: 'p1',
      action: 'STOCK_ADJUST',
      changes: [{ field: 'currentStock', before: 1250, after: 1240 }],
      meta: { change: -10 },
      createdAt: '2026-12-23T02:15:00.400Z',
    }),
  )

  it('dòng sổ kho trùng biến động đã có trong nhật ký bị bỏ; dòng khác giữ, mới nhất trước', () => {
    const twin = ledgerToTimelineItem(
      { _id: 't1', type: 'ADJUSTMENT', change: -10, stockBefore: 1250, stockAfter: 1240, createdAt: '2026-12-23T02:15:00.000Z', createdBy: { _id: 'u9', fullName: 'Lê Thu Hà' } },
      'p1',
    )
    const posSale = ledgerToTimelineItem(
      { _id: 't2', type: 'SALE', change: -2, stockBefore: 1240, stockAfter: 1238, createdAt: '2026-12-23T03:00:00.000Z', reference: 'POS-0001' },
      'p1',
    )
    const old = ledgerToTimelineItem(
      { _id: 't0', type: 'OPENING_BALANCE', change: 1250, stockBefore: 0, stockAfter: 1250, createdAt: '2026-10-01T01:00:00.000Z' },
      'p1',
    )
    const merged = mergeTimeline([audit], [posSale, twin, old])
    expect(merged.map((i) => i.id)).toEqual(['ledger:t2', 'audit-1', 'ledger:t0'])
    expect(merged[0]).toMatchObject({ source: 'ledger', label: 'Bán hàng / xuất kho', actorName: 'Hệ thống', group: 'out' })
    expect(merged[2]).toMatchObject({ label: 'Tồn đầu kỳ', group: 'adjust' })
  })

  it('cùng tồn trước/sau nhưng cách xa về thời gian thì không coi là trùng', () => {
    const later = ledgerToTimelineItem(
      { _id: 't3', type: 'ADJUSTMENT', change: -10, stockBefore: 1250, stockAfter: 1240, createdAt: '2026-12-24T02:15:00.000Z' },
      'p1',
    )
    expect(mergeTimeline([audit], [later])).toHaveLength(2)
  })
})

describe('auditLogUi — ngày giờ Việt Nam', () => {
  it('nhóm theo ngày giờ VN: 00:30 sáng 23/12 (VN) là Hôm nay dù UTC vẫn là 22/12', () => {
    const now = new Date('2026-12-23T05:00:00.000Z') // 12:00 ngày 23/12 giờ VN
    const groups = groupByDay(
      [
        { at: '2026-12-22T17:30:00.000Z' }, // 00:30 23/12 VN
        { at: '2026-12-22T16:59:00.000Z' }, // 23:59 22/12 VN
        { at: '2026-12-18T07:00:00.000Z' }, // Thứ Sáu 18/12/2026
      ],
      now,
    )
    expect(groups.map((g) => [g.title, g.date, g.items.length])).toEqual([
      ['Hôm nay', '23/12/2026', 1],
      ['Hôm qua', '22/12/2026', 1],
      ['Thứ Sáu', '18/12/2026', 1],
    ])
    expect(vnDayKey('2026-12-22T17:30:00.000Z')).toBe('2026-12-23')
  })

  it('chữ cái tên gọi và màn thao tác', () => {
    expect(initials('Lê Thu Hà')).toBe('H')
    expect(initials('')).toBe('?')
    expect(routeLabel('PATCH /api/users/:id/permissions')).toBe('Người dùng & Phân quyền')
    expect(routeLabel('POST /api/goods-receipts/:id/confirm')).toBe('Phiếu nhập hàng')
    expect(routeLabel('POST /api/unknown')).toBe('POST /api/unknown')
    expect(routeLabel(undefined)).toBeNull()
  })
})
