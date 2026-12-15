import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import Suppliers from '../Suppliers.vue'
import { supplierService } from '@/services/supplier.service'

const mockToast = { success: vi.fn(), error: vi.fn(), info: vi.fn() }
vi.mock('vue-toastification', () => ({ useToast: () => mockToast }))

vi.mock('@/services/supplier.service', () => ({
  supplierService: {
    getAll: vi.fn().mockResolvedValue({ data: { data: [], total: 0, totalPages: 1 } }),
    exportToExcel: vi.fn().mockResolvedValue({ data: new Blob(['x']) }),
  },
}))

vi.mock('@/services/data-exchange.service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/data-exchange.service')>()
  return { ...actual, saveBlob: vi.fn() }
})

describe('Suppliers.vue — Xuất/Nhập Excel (XLS-02)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('Xuất Excel gửi đúng bộ lọc đang chọn', async () => {
    const wrapper = mount(Suppliers, { global: { stubs: { ExcelImportModal: true } } })
    await flushPromises()
    ;(wrapper.vm as any).searchQuery = 'Thiên Long'
    ;(wrapper.vm as any).statusFilter = 'INACTIVE'

    await wrapper.get('[data-test="export-suppliers"]').trigger('click')
    await flushPromises()

    expect(supplierService.exportToExcel).toHaveBeenCalledWith({
      search: 'Thiên Long',
      status: 'INACTIVE',
    })
    expect(mockToast.success).toHaveBeenCalled()
  })

  it('Nút Nhập Excel mở hộp thoại nhập nhà cung cấp', async () => {
    const wrapper = mount(Suppliers, { global: { stubs: { ExcelImportModal: true } } })
    await flushPromises()
    await wrapper.get('[data-test="import-suppliers"]').trigger('click')
    const modal = wrapper.findComponent({ name: 'ExcelImportModal' })
    expect(modal.props('isOpen')).toBe(true)
    expect(modal.props('type')).toBe('suppliers')
  })
})
