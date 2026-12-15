import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import ExcelImportModal from '../ExcelImportModal.vue'
import { dataExchangeService } from '@/services/data-exchange.service'

const mockToast = { success: vi.fn(), error: vi.fn(), info: vi.fn() }
vi.mock('vue-toastification', () => ({ useToast: () => mockToast }))

vi.mock('@/services/data-exchange.service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/data-exchange.service')>()
  return {
    ...actual,
    saveBlob: vi.fn(),
    dataExchangeService: {
      downloadTemplate: vi.fn().mockResolvedValue(new Blob(['x'])),
      preview: vi.fn(),
      execute: vi.fn(),
      exportErrors: vi.fn().mockResolvedValue(new Blob(['x'])),
    },
  }
})

const svc = dataExchangeService as unknown as Record<string, ReturnType<typeof vi.fn>>

const xlsx = () => new File(['PK'], 'ncc.xlsx', {
  type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
})

const previewWithErrors = {
  templateType: 'suppliers',
  fileHash: 'h',
  isDuplicateFile: false,
  totalRows: 3,
  validRows: 2,
  invalidRows: 1,
  skippedRows: 0,
  errors: [{ rowNumber: 3, column: 'D', field: 'phone', value: '', message: 'Số điện thoại không được để trống' }],
  warnings: [],
}

const cleanPreview = { ...previewWithErrors, totalRows: 2, invalidRows: 0, errors: [] }

const executeOk = {
  batchId: 'IB-1',
  success: true,
  partialSuccess: false,
  totalRows: 2,
  importedCount: 1,
  updatedCount: 1,
  failedCount: 0,
  skippedCount: 0,
  errors: [],
}

async function mountAndSelect(type: 'suppliers' | 'opening_stock' = 'suppliers') {
  const wrapper = mount(ExcelImportModal, { props: { isOpen: true, type } })
  const input = wrapper.get('[data-test="file-input"]')
  Object.defineProperty(input.element, 'files', { value: [xlsx()] })
  await input.trigger('change')
  return wrapper
}

describe('ExcelImportModal (XLS-02 UI)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('Bước 1: chưa chọn file thì không cho kiểm tra; file không phải .xlsx bị từ chối', async () => {
    const wrapper = mount(ExcelImportModal, { props: { isOpen: true, type: 'suppliers' } })
    expect(wrapper.get('[data-test="check-file"]').attributes('disabled')).toBeDefined()

    const input = wrapper.get('[data-test="file-input"]')
    Object.defineProperty(input.element, 'files', { value: [new File(['x'], 'a.xls')] })
    await input.trigger('change')

    expect(wrapper.get('[data-test="error-message"]').text()).toContain('.xlsx')
    expect(wrapper.get('[data-test="check-file"]').attributes('disabled')).toBeDefined()
  })

  it('Tải file mẫu gọi đúng loại dữ liệu', async () => {
    const wrapper = mount(ExcelImportModal, { props: { isOpen: true, type: 'opening_stock' } })
    await wrapper.get('[data-test="download-template"]').trigger('click')
    await flushPromises()
    expect(svc.downloadTemplate).toHaveBeenCalledWith('opening_stock')
  })

  it('Bước 2: còn dòng lỗi thì khóa nút Nhập cho tới khi chọn bỏ qua dòng lỗi', async () => {
    svc.preview.mockResolvedValue(previewWithErrors)
    svc.execute.mockResolvedValue({ ...executeOk, skippedCount: 1, errors: previewWithErrors.errors })
    const wrapper = await mountAndSelect()

    await wrapper.get('[data-test="check-file"]').trigger('click')
    await flushPromises()

    expect(svc.preview).toHaveBeenCalledWith('suppliers', expect.any(File))
    expect(wrapper.get('[data-test="invalid-rows"]').text()).toBe('1')
    expect(wrapper.get('[data-test="error-table"]').text()).toContain('Số điện thoại không được để trống')
    const executeBtn = wrapper.get('[data-test="execute"]')
    expect(executeBtn.attributes('disabled')).toBeDefined()

    await wrapper.get('[data-test="skip-errors"]').setValue(true)
    expect(executeBtn.attributes('disabled')).toBeUndefined()

    await executeBtn.trigger('click')
    await flushPromises()

    expect(svc.execute).toHaveBeenCalledWith('suppliers', expect.any(File), { skipErrors: true })
    expect(wrapper.get('[data-test="result-summary"]').text()).toContain('Không nhập (lỗi): 1')
    expect(wrapper.emitted('imported')).toHaveLength(1)
  })

  it('File đã từng nhập: hiện cảnh báo và không cho nhập lại', async () => {
    svc.preview.mockResolvedValue({ ...cleanPreview, isDuplicateFile: true })
    const wrapper = await mountAndSelect()

    await wrapper.get('[data-test="check-file"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-test="duplicate-warning"]').exists()).toBe(true)
    expect(wrapper.get('[data-test="execute"]').attributes('disabled')).toBeDefined()
  })

  it('Tồn đầu kỳ: phải xác nhận trước khi ghi', async () => {
    svc.preview.mockResolvedValue({ ...cleanPreview, templateType: 'opening_stock' })
    svc.execute.mockResolvedValue({ ...executeOk, updatedCount: 0, importedCount: 2 })
    const wrapper = await mountAndSelect('opening_stock')

    await wrapper.get('[data-test="check-file"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-test="execute"]').trigger('click')
    await flushPromises()

    // Chưa ghi khi chưa xác nhận
    expect(svc.execute).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('Sẽ tạo 2 phiếu nhập kho')

    const confirmBtn = wrapper.findAll('button').find((b) => b.text() === 'Nhập dữ liệu')!
    await confirmBtn.trigger('click')
    await flushPromises()

    expect(svc.execute).toHaveBeenCalledWith('opening_stock', expect.any(File), { skipErrors: false })
    expect(wrapper.get('[data-test="result-summary"]').text()).toContain('Đã ghi nhận: 2')
  })

  it('Lỗi từ backend (sai loại mẫu) hiển thị ngay trong hộp thoại', async () => {
    svc.preview.mockRejectedValue({
      message: 'File tải lên là mẫu Sản phẩm, không phải mẫu Nhà cung cấp. Vui lòng chọn đúng file mẫu.',
    })
    const wrapper = await mountAndSelect()

    await wrapper.get('[data-test="check-file"]').trigger('click')
    await flushPromises()

    expect(wrapper.get('[data-test="error-message"]').text()).toContain('không phải mẫu Nhà cung cấp')
    expect(wrapper.find('[data-test="execute"]').exists()).toBe(false)
  })
})
