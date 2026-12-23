import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises, enableAutoUnmount } from '@vue/test-utils'
import { ref } from 'vue'
import Users from '../Users.vue'
import Inventory from '../Inventory.vue'
import AuditHistoryDrawer from '@/components/admin/audit/AuditHistoryDrawer.vue'
import { userService } from '@/services/user.service'
import { inventoryService } from '@/services/inventory.service'

/** AUDIT-LOG-01: nút "Lịch sử cập nhật" ở màn Người dùng và Quản lý kho mở đúng ngăn lịch sử. */

vi.mock('vue-toastification', () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }) }))

vi.mock('@/services/user.service', () => ({
  userService: { getAll: vi.fn(), createStaff: vi.fn(), updatePermissions: vi.fn(), updateRole: vi.fn(), updateStatus: vi.fn() },
}))

vi.mock('@/services/inventory.service', () => ({
  inventoryService: {
    getAll: vi.fn(),
    getTransactions: vi.fn(),
    exportTransactions: vi.fn(),
    reconcile: vi.fn(),
    adjustStock: vi.fn(),
    importStock: vi.fn(),
    saleStock: vi.fn(),
    returnStock: vi.fn(),
    damageStock: vi.fn(),
  },
}))

vi.mock('@/composables/useWarehouseMode', () => ({
  useWarehouseMode: () => ({ isSingleWarehouse: ref(true), defaultWarehouseInfo: ref(null), fetchWarehouseMode: vi.fn() }),
}))

enableAutoUnmount(afterEach)

const stubs = { AuditHistoryDrawer: true, ExcelImportModal: true }

describe('Lịch sử cập nhật — điểm mở từ màn quản trị', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('Người dùng: nút đồng hồ trên dòng mở lịch sử đúng tài khoản', async () => {
    vi.mocked(userService.getAll).mockResolvedValue({
      data: [
        { _id: 'u1', fullName: 'Lê Thu Hà', email: 'ha.le@truongthanh.vn', role: 'STAFF', status: true, permissions: [], createdAt: '2026-11-02T03:00:00.000Z' },
        { _id: 'u2', fullName: 'Trần Minh', email: 'minh@truongthanh.vn', role: 'ADMIN', status: true, permissions: [], createdAt: '2026-10-15T03:00:00.000Z' },
      ],
    } as never)
    const w = mount(Users, { global: { stubs } })
    await flushPromises()
    expect(w.findComponent(AuditHistoryDrawer).exists()).toBe(false)

    const btn = w.findAll('[data-test="user-history"]')
    expect(btn).toHaveLength(2)
    expect(btn[0].attributes('aria-label')).toBe('Lịch sử cập nhật')
    expect(btn[0].attributes('title')).toBe('Lịch sử cập nhật của Lê Thu Hà')
    await btn[0].trigger('click')

    const drawer = w.findComponent(AuditHistoryDrawer)
    expect(drawer.props()).toMatchObject({
      entityType: 'USER',
      entityId: 'u1',
      title: 'Lê Thu Hà',
      subtitle: 'ha.le@truongthanh.vn · Nhân viên',
      variant: 'user',
      includeRelated: false,
      includeLedger: false,
    })

    drawer.vm.$emit('close')
    await flushPromises()
    expect(w.findComponent(AuditHistoryDrawer).exists()).toBe(false)
  })

  it('Quản lý kho: mở lịch sử tồn của sản phẩm, gồm sổ kho và phiếu liên quan, không đổi dòng đang chọn', async () => {
    vi.mocked(inventoryService.getAll).mockResolvedValue({
      data: [
        { _id: 'inv1', product: { _id: 'p1', name: 'Bút bi TL-027', sku: 'BB-027', unit: 'cây' }, currentStock: 80, minStock: 10, status: 'IN_STOCK' },
        { _id: 'inv2', product: { _id: 'p2', name: 'Vở 96 trang', sku: 'VO-96', unit: 'quyển' }, currentStock: 1240, minStock: 10, status: 'IN_STOCK' },
      ],
      meta: { total: 2 },
    } as never)
    vi.mocked(inventoryService.getTransactions).mockResolvedValue({ data: [] } as never)
    const w = mount(Inventory, { global: { stubs } })
    await flushPromises()

    const selectedBefore = (w.vm as unknown as { selectedStock: { _id: string } | null }).selectedStock?._id
    expect(selectedBefore).toBe('inv1')

    const btn = w.findAll('[data-test="stock-history"]')
    expect(btn).toHaveLength(2)
    expect(btn[1].attributes('title')).toBe('Lịch sử cập nhật của Vở 96 trang')
    await btn[1].trigger('click')

    expect(w.findComponent(AuditHistoryDrawer).props()).toMatchObject({
      entityType: 'INVENTORY',
      entityId: 'p2',
      title: 'Vở 96 trang',
      subtitle: 'VO-96 · tồn hiện tại 1.240 quyển',
      avatarText: 'VO',
      includeRelated: true,
      includeLedger: true,
      variant: 'inventory',
    })
    // Nút nằm trong dòng bấm được: không được chọn luôn dòng đó cho form điều chỉnh.
    expect((w.vm as unknown as { selectedStock: { _id: string } | null }).selectedStock?._id).toBe('inv1')
  })

  it('Quản lý kho: dòng thiếu mã sản phẩm thì nút lịch sử bị vô hiệu', async () => {
    vi.mocked(inventoryService.getAll).mockResolvedValue({
      data: [{ _id: 'inv9', product: null, currentStock: 0, minStock: 0, status: 'OUT_OF_STOCK' }],
      meta: { total: 1 },
    } as never)
    vi.mocked(inventoryService.getTransactions).mockResolvedValue({ data: [] } as never)
    const w = mount(Inventory, { global: { stubs } })
    await flushPromises()

    const btn = w.find('[data-test="stock-history"]')
    expect(btn.attributes('disabled')).toBeDefined()
    await btn.trigger('click')
    expect(w.findComponent(AuditHistoryDrawer).exists()).toBe(false)
  })
})
