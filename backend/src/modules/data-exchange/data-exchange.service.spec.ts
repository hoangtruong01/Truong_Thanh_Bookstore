/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { BadRequestException } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import {
  DataExchangeService,
  OnDuplicateSkuAction,
} from './data-exchange.service';
import { Product } from '../products/schemas/product.schema';
import { Category } from '../categories/schemas/category.schema';
import { Supplier } from '../suppliers/schemas/supplier.schema';
import { ImportBatch, ImportBatchStatus } from './schemas/import-batch.schema';
import { InventoryService } from '../inventory/inventory.service';
import {
  OPENING_STOCK_FORM,
  PRODUCT_FORM,
  SUPPLIER_FORM,
} from '../../common/excel/excel-forms';

describe('DataExchangeService (TASK XLS-01 & SEC-01)', () => {
  let service: DataExchangeService;
  let mockProductModel: any;
  let mockCategoryModel: any;
  let mockSupplierModel: any;
  let mockImportBatchModel: any;
  let mockInventoryService: any;

  beforeEach(async () => {
    mockProductModel = jest.fn().mockImplementation((dto) => ({
      ...dto,
      _id: 'mock_prod_id',
      save: jest.fn().mockResolvedValue({ _id: 'mock_prod_id', ...dto }),
    }));
    mockProductModel.findOne = jest.fn();

    mockCategoryModel = jest.fn().mockImplementation((dto) => ({
      ...dto,
      _id: 'mock_cat_id',
      save: jest.fn().mockResolvedValue({ _id: 'mock_cat_id', ...dto }),
    }));
    mockCategoryModel.findOne = jest.fn();

    mockSupplierModel = jest.fn().mockImplementation((dto) => ({
      ...dto,
      _id: 'mock_sup_id',
      save: jest.fn().mockResolvedValue({ _id: 'mock_sup_id', ...dto }),
    }));
    mockSupplierModel.findOne = jest.fn();

    mockImportBatchModel = {
      findOne: jest.fn().mockResolvedValue(null),
      create: jest
        .fn()
        .mockImplementation((dto) =>
          Promise.resolve({ _id: 'mock_batch_doc_id', ...dto }),
        ),
    };

    mockInventoryService = {
      importStock: jest.fn().mockResolvedValue({}),
      adjustStock: jest.fn().mockResolvedValue({}),
      ensureInventoryRecord: jest.fn().mockResolvedValue({}),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DataExchangeService,
        {
          provide: getModelToken(Product.name),
          useValue: mockProductModel,
        },
        {
          provide: getModelToken(Category.name),
          useValue: mockCategoryModel,
        },
        {
          provide: getModelToken(Supplier.name),
          useValue: mockSupplierModel,
        },
        {
          provide: getModelToken(ImportBatch.name),
          useValue: mockImportBatchModel,
        },
        {
          provide: InventoryService,
          useValue: mockInventoryService,
        },
      ],
    }).compile();

    service = module.get<DataExchangeService>(DataExchangeService);
  });

  describe('SEC-01: File Safety & Integrity', () => {
    it('SEC-01-T02: Từ chối file không có zip/xlsx magic bytes', () => {
      const fakeExeBuffer = Buffer.from('MZ\x90\x00\x03\x00\x00\x00\x04\x00');
      expect(() =>
        service.validateFileSafety(fakeExeBuffer, 'virus.xlsx'),
      ).toThrow(BadRequestException);
    });

    it('SEC-01-T07: Từ chối filename có ký tự path traversal (../ hoặc ..\\)', () => {
      const validZipHeader = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00]);
      expect(() =>
        service.validateFileSafety(validZipHeader, '../../etc/passwd.xlsx'),
      ).toThrow(BadRequestException);
    });

    it('SEC-01-T05: Từ chối workbook có quá nhiều sheet (> 10 sheets)', async () => {
      const workbook = new ExcelJS.Workbook();
      for (let i = 1; i <= 12; i++) {
        workbook.addWorksheet(`Sheet_${i}`);
      }
      const buffer = Buffer.from(await workbook.xlsx.writeBuffer());

      await expect(service.parseWorkbook(buffer, 'products')).rejects.toThrow(
        'File Excel có quá nhiều sheet',
      );
    });

    it('SEC-01-T08: Từ chối file .xls nhị phân cũ (OLE2) với hướng dẫn rõ ràng', () => {
      const xlsBuffer = Buffer.from([
        0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1,
      ]);
      expect(() => service.validateFileSafety(xlsBuffer, 'data.xls')).toThrow(
        /Hệ thống chỉ hỗ trợ định dạng Excel chuẩn OpenXML \(\.xlsx\)/,
      );
    });
  });

  describe('SEC-014: Escape regex khi tra cứu danh mục từ Excel', () => {
    it('Tên danh mục chứa ký tự regex -> findOne dùng pattern đã escape, khớp theo nghĩa đen', async () => {
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('Du_Lieu');
      sheet.addRow(['SKU', 'Tên', 'Danh mục', 'Giá bán']);
      sheet.addRow(['SKU-RE-01', 'Sách', '(a+)+$.*', 50000]);

      const buffer = Buffer.from(await workbook.xlsx.writeBuffer());

      mockCategoryModel.findOne.mockResolvedValue({ _id: 'cat_re' });
      mockProductModel.findOne.mockResolvedValue(null);

      await service.executeImport('products', buffer, 'user_1');

      expect(mockCategoryModel.findOne).toHaveBeenCalled();
      const filter = mockCategoryModel.findOne.mock.calls[0][0];
      const regex: RegExp = filter.name;
      expect(regex).toBeInstanceOf(RegExp);
      expect(regex.source).toBe('^\\(a\\+\\)\\+\\$\\.\\*$');
      expect(regex.flags).toContain('i');
      // Không bị hiểu là pattern (a+)+ -> không khớp chuỗi 'aaaa'
      expect(regex.test('aaaa')).toBe(false);
      expect(regex.test('(A+)+$.*')).toBe(true);
    });
  });

  describe('XLS-01: Shared Validation & Business Rules', () => {
    it('XLS-T01: Supplier thiếu phone, skipErrors=true -> Dòng invalid không được import', async () => {
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('Du_Lieu');
      sheet.addRow([
        'Mã NCC',
        'Tên NCC',
        'Người LH',
        'Số ĐT',
        'Email',
        'Địa chỉ',
        'Mã số thuế',
      ]);
      sheet.addRow(['NCC-01', 'Công ty ABC', 'Nguyễn A', '0901234567']); // Hợp lệ
      sheet.addRow(['NCC-02', 'Công ty Thiếu Phone', 'Trần B', '']); // Thiếu phone

      const buffer = Buffer.from(await workbook.xlsx.writeBuffer());

      const result = await service.executeImport(
        'suppliers',
        buffer,
        'user_1',
        {
          skipErrors: true,
        },
      );

      expect(result.success).toBe(false);
      expect(result.partialSuccess).toBe(true);
      expect(result.importedCount).toBe(1);
      expect(result.skippedCount).toBe(1);
      expect(result.importedCodes).toEqual(['NCC-01']);
      // Verify NCC-02 was never saved
      expect(mockSupplierModel).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'NCC-01' }),
      );
      expect(mockSupplierModel).not.toHaveBeenCalledWith(
        expect.objectContaining({ code: 'NCC-02' }),
      );
    });

    it('XLS-T02: Product thiếu category -> Invalid và không tạo product', async () => {
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('Du_Lieu');
      sheet.addRow(['SKU', 'Tên', 'Danh mục', 'Giá bán']);
      sheet.addRow(['SKU-NOCAT', 'Sách Không Danh Mục', '', 50000]);

      const buffer = Buffer.from(await workbook.xlsx.writeBuffer());

      const preview = await service.previewImport('products', buffer);
      expect(preview.validRows).toBe(0);
      expect(preview.invalidRows).toBe(1);
      expect(preview.errors[0].field).toBe('category');

      await expect(
        service.executeImport('products', buffer, 'user_1', {
          skipErrors: false,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('XLS-T03: Product thiếu price -> Invalid, không tự đổi thành 0', async () => {
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('Du_Lieu');
      sheet.addRow(['SKU', 'Tên', 'Danh mục', 'Giá bán']);
      sheet.addRow(['SKU-NOPRICE', 'Sách Không Giá', 'Sách', '']); // Cột giá để trống

      const buffer = Buffer.from(await workbook.xlsx.writeBuffer());

      const preview = await service.previewImport('products', buffer);
      expect(preview.validRows).toBe(0);
      expect(preview.invalidRows).toBe(1);
      expect(preview.errors[0].field).toBe('price');
      expect(preview.errors[0].message).toContain('không được để trống');
    });

    it('XLS-T04: Product price = 0 -> Áp dụng rule quà tặng, không lỗi nhưng có cảnh báo', async () => {
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('Du_Lieu');
      sheet.addRow(['SKU', 'Tên', 'Danh mục', 'Giá bán']);
      sheet.addRow(['SKU-GIFT', 'Bút Tặng Kèm', 'VPP', 0]);

      const buffer = Buffer.from(await workbook.xlsx.writeBuffer());

      const preview = await service.previewImport('products', buffer);
      expect(preview.validRows).toBe(1);
      expect(preview.invalidRows).toBe(0);
      expect(preview.warnings.some((w) => w.includes('Giá bán bằng 0'))).toBe(
        true,
      );
    });

    it('XLS-T05: Opening stock = 0 -> Khởi tạo bản ghi tồn kho, không âm thầm bỏ qua', async () => {
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('Du_Lieu');
      sheet.addRow(['SKU', 'Tên', 'Tồn đầu kỳ', 'Giá vốn']);
      sheet.addRow(['SKU-ZERO-STOCK', 'Sách Hết Hàng', 0, 50000]);

      const buffer = Buffer.from(await workbook.xlsx.writeBuffer());

      mockProductModel.findOne.mockResolvedValue({
        _id: 'prod_zero_123',
        sku: 'SKU-ZERO-STOCK',
      });

      const result = await service.executeImport(
        'opening_stock',
        buffer,
        'user_1',
      );

      expect(result.success).toBe(true);
      expect(result.importedCount).toBe(1);
      expect(mockInventoryService.ensureInventoryRecord).toHaveBeenCalledWith(
        'prod_zero_123',
      );
      expect(mockInventoryService.importStock).not.toHaveBeenCalled();
    });

    it('XLS-T06: SKU trùng trong cùng file -> Preview và Execute báo đúng dòng trùng lặp', async () => {
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('Du_Lieu');
      sheet.addRow(['SKU', 'Tên', 'Danh mục', 'Giá bán']);
      sheet.addRow(['SKU-DUP', 'Sản phẩm 1', 'Văn phòng', 10000]);
      sheet.addRow(['SKU-DUP', 'Sản phẩm 1 lặp lại', 'Văn phòng', 12000]);

      const buffer = Buffer.from(await workbook.xlsx.writeBuffer());

      const preview = await service.previewImport('products', buffer);
      expect(preview.totalRows).toBe(2);
      expect(preview.validRows).toBe(1);
      expect(preview.invalidRows).toBe(1);
      expect(preview.errors[0].message).toContain('bị trùng lặp trong file');
      expect(preview.errors[0].rowNumber).toBe(3);
    });

    it('XLS-T07: 99 dòng valid, 1 invalid, skipErrors=true -> Import 99, báo 1 lỗi, partialSuccess=true', async () => {
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('Du_Lieu');
      sheet.addRow(['Mã NCC', 'Tên NCC', 'Người LH', 'Số ĐT']);

      for (let i = 1; i <= 99; i++) {
        sheet.addRow([
          `NCC-${i}`,
          `Nhà Cung Cấp ${i}`,
          'Người A',
          `09000000${i.toString().padStart(2, '0')}`,
        ]);
      }
      sheet.addRow(['NCC-100', 'NCC Thiếu Phone', 'Người B', '']); // 1 dòng lỗi

      const buffer = Buffer.from(await workbook.xlsx.writeBuffer());

      const result = await service.executeImport(
        'suppliers',
        buffer,
        'user_1',
        {
          skipErrors: true,
        },
      );

      expect(result.totalRows).toBe(100);
      expect(result.importedCount).toBe(99);
      expect(result.skippedCount).toBe(1);
      expect(result.failedCount).toBe(1);
      expect(result.partialSuccess).toBe(true);
      expect(result.success).toBe(false);
    });

    it('XLS-T08: 1 dòng invalid, skipErrors=false -> Chặn toàn bộ batch không cho execute', async () => {
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('Du_Lieu');
      sheet.addRow(['SKU', 'Tên', 'Danh mục', 'Giá bán']);
      sheet.addRow(['SKU-VALID', 'Hợp Lệ', 'Sách', 50000]);
      sheet.addRow(['', 'Không có SKU', 'Sách', 50000]); // Invalid

      const buffer = Buffer.from(await workbook.xlsx.writeBuffer());

      await expect(
        service.executeImport('products', buffer, 'user_1', {
          skipErrors: false,
        }),
      ).rejects.toThrow(BadRequestException);

      expect(mockProductModel).not.toHaveBeenCalled();
    });

    it('XLS-T09 & XLS-T10: File hash đã import trước đó -> Cảnh báo duplicate / từ chối reimport', async () => {
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('Du_Lieu');
      sheet.addRow(['SKU', 'Tên', 'Tồn đầu kỳ', 'Giá vốn']);
      sheet.addRow(['SKU-REIMPORT', 'Sách Test Reimport', 10, 40000]);

      const buffer = Buffer.from(await workbook.xlsx.writeBuffer());

      mockImportBatchModel.findOne.mockResolvedValueOnce({
        batchId: 'IB-PREVIOUS-BATCH-001',
        status: ImportBatchStatus.COMPLETED,
      });

      // XLS-T10: Preview có cảnh báo file trùng lặp
      const preview = await service.previewImport('opening_stock', buffer);
      expect(preview.isDuplicateFile).toBe(true);
      expect(
        preview.warnings.some((w) => w.includes('IB-PREVIOUS-BATCH-001')),
      ).toBe(true);

      // XLS-T09: Execute từ chối re-import nếu không bật allowReimport
      mockImportBatchModel.findOne.mockResolvedValueOnce({
        batchId: 'IB-PREVIOUS-BATCH-001',
        status: ImportBatchStatus.COMPLETED,
      });

      await expect(
        service.executeImport('opening_stock', buffer, 'user_1', {
          allowReimport: false,
        }),
      ).rejects.toThrow('File này đã từng được import thành công');
    });

    it('XLS-T11: Lỗi giữa batch -> Batch ghi nhận trạng thái PARTIAL, không báo success giả', async () => {
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('Du_Lieu');
      sheet.addRow(['SKU', 'Tên', 'Tồn đầu kỳ', 'Giá vốn']);
      sheet.addRow(['SKU-EXIST', 'Có Sẵn', 10, 50000]);
      sheet.addRow(['SKU-MISSING', 'Không Tồn Tại', 10, 50000]);

      const buffer = Buffer.from(await workbook.xlsx.writeBuffer());

      mockProductModel.findOne
        .mockResolvedValueOnce({ _id: 'prod_exist', sku: 'SKU-EXIST' }) // SKU 1 tìm thấy
        .mockResolvedValueOnce(null); // SKU 2 không tìm thấy

      const result = await service.executeImport(
        'opening_stock',
        buffer,
        'user_1',
      );

      expect(result.success).toBe(false);
      expect(result.partialSuccess).toBe(true);
      expect(result.importedCount).toBe(1);
      expect(result.failedCount).toBe(1);
      expect(
        result.errors.some((e) =>
          e.message.includes('Không tìm thấy sản phẩm'),
        ),
      ).toBe(true);
    });

    it('XLS-T12: Export error report -> Tạo buffer Excel có đủ thông tin chi tiết lỗi', async () => {
      const errors = [
        {
          rowNumber: 2,
          column: 'A',
          field: 'sku',
          value: '',
          message: 'Mã SKU không được để trống',
        },
        {
          rowNumber: 5,
          column: 'D',
          field: 'phone',
          value: null,
          message: 'Số điện thoại không được để trống',
        },
      ];

      const buffer = await service.exportErrorReport(errors);
      expect(buffer).toBeDefined();

      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(buffer as any);
      const sheet = workbook.getWorksheet('Bao_Cao_Loi');

      expect(sheet).toBeDefined();
      expect(sheet!.rowCount).toBe(3); // 1 header + 2 error rows
      expect(sheet!.getRow(2).getCell(5).value).toBe(
        'Mã SKU không được để trống',
      );
    });

    it('XLS-T13: Import product SKU tồn tại -> Xử lý theo onDuplicateSku (UPDATE / SKIP / REJECT)', async () => {
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('Du_Lieu');
      sheet.addRow(['SKU', 'Tên', 'Danh mục', 'Giá bán']);
      sheet.addRow(['SKU-EXIST-01', 'Tên Mới Cập Nhật', 'Sách', 60000]);

      const buffer = Buffer.from(await workbook.xlsx.writeBuffer());

      mockCategoryModel.findOne.mockResolvedValue({ _id: 'cat_book' });

      // Case 1: UPDATE (mặc định)
      const existingDoc = {
        _id: 'prod_exist_id',
        sku: 'SKU-EXIST-01',
        name: 'Tên Cũ',
        price: 50000,
        save: jest.fn().mockResolvedValue(true),
      };
      mockProductModel.findOne.mockResolvedValueOnce(existingDoc);

      const resultUpdate = await service.executeImport(
        'products',
        buffer,
        'user_1',
        {
          onDuplicateSku: OnDuplicateSkuAction.UPDATE,
        },
      );
      expect(resultUpdate.updatedCount).toBe(1);
      expect(existingDoc.name).toBe('Tên Mới Cập Nhật');

      // Case 2: SKIP
      mockProductModel.findOne.mockResolvedValueOnce(existingDoc);
      const resultSkip = await service.executeImport(
        'products',
        buffer,
        'user_1',
        {
          onDuplicateSku: OnDuplicateSkuAction.SKIP,
        },
      );
      expect(resultSkip.skippedCount).toBe(1);
      expect(resultSkip.importedCount).toBe(0);

      // Case 3: REJECT
      mockProductModel.findOne.mockResolvedValueOnce(existingDoc);
      const resultReject = await service.executeImport(
        'products',
        buffer,
        'user_1',
        {
          onDuplicateSku: OnDuplicateSkuAction.REJECT,
        },
      );
      expect(resultReject.failedCount).toBe(1);
      expect(
        resultReject.errors.some((e) =>
          e.message.includes('đã tồn tại trong hệ thống'),
        ),
      ).toBe(true);
    });

    it('XLS-T14: Từ chối file chỉ có sheet Huong_Dan hoặc không có sheet dữ liệu', async () => {
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('Huong_Dan');
      sheet.addRow(['Mục', 'Hướng dẫn']);
      sheet.addRow(['Quy tắc', 'Vui lòng điền dữ liệu']);
      const buffer = Buffer.from(await workbook.xlsx.writeBuffer());

      await expect(service.parseWorkbook(buffer, 'products')).rejects.toThrow(
        /Không tìm thấy sheet dữ liệu trong file Excel/,
      );
    });

    it('XLS-T15: Từ chối khi tải nhầm file mẫu NCC vào nghiệp vụ Sản phẩm (mismatch type)', async () => {
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('Du_Lieu');
      sheet.addRow([
        'Mã NCC (*)',
        'Tên nhà cung cấp (*)',
        'Người liên hệ',
        'Số điện thoại (*)',
      ]);
      sheet.addRow(['NCC01', 'Công ty A', 'Nguyễn Văn A', '0901234567']);
      const buffer = Buffer.from(await workbook.xlsx.writeBuffer());

      await expect(service.parseWorkbook(buffer, 'products')).rejects.toThrow(
        /File tải lên là mẫu Nhà cung cấp, không phải mẫu Sản phẩm/,
      );
    });

    it('XLS-T16: Hỗ trợ ánh xạ cột linh hoạt qua headerMap khi thứ tự cột thay đổi', async () => {
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('Du_Lieu');
      // Tên sản phẩm before Mã SKU
      sheet.addRow([
        'Tên sản phẩm (*)',
        'Mã SKU (*)',
        'Danh mục (*)',
        'Giá bán VND (*)',
      ]);
      sheet.addRow([
        'Vở kẻ ngang 200 trang',
        'VO-200-KN',
        'Văn phòng phẩm',
        18000,
      ]);
      const buffer = Buffer.from(await workbook.xlsx.writeBuffer());

      const { rows, headerMap } = await service.parseWorkbook(
        buffer,
        'products',
      );
      expect(headerMap.name).toBe(1);
      expect(headerMap.sku).toBe(2);

      const norm = service.normalizeRow(
        'products',
        rows[0].cells,
        2,
        headerMap,
      );
      expect(norm.data.sku).toBe('VO-200-KN');
      expect(norm.data.name).toBe('Vở kẻ ngang 200 trang');
      expect(norm.data.price).toBe(18000);
    });

    it('BE-003 / ADMCAT-B11: previewImport flags missing category when createCategoryIfMissing is false, matching executeImport', async () => {
      mockCategoryModel.find = jest.fn().mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([{ name: 'Văn phòng phẩm' }]),
        }),
      });

      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('Du_Lieu');
      sheet.addRow(['SKU', 'Tên', 'Danh mục', 'Giá bán']);
      sheet.addRow(['SKU-MISS-CAT', 'Sách Mới', 'Danh mục chưa có', 50000]);

      const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
      const preview = await service.previewImport('products', buffer, {
        createCategoryIfMissing: false,
      });

      expect(preview.validRows).toBe(0);
      expect(preview.invalidRows).toBe(1);
      expect(preview.errors[0].field).toBe('category');
      expect(preview.errors[0].message).toContain('chưa tồn tại');

      const previewAutoCreate = await service.previewImport(
        'products',
        buffer,
        { createCategoryIfMissing: true },
      );
      expect(previewAutoCreate.validRows).toBe(1);
      expect(previewAutoCreate.invalidRows).toBe(0);
    });
  });

  describe('XLS-02: Đồng bộ file mẫu / file nhập theo bộ cột chung', () => {
    const loadWb = async (buf: Buffer) => {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buf as any);
      return wb;
    };
    const headersOf = (sheet: ExcelJS.Worksheet) => {
      const out: string[] = [];
      sheet.getRow(1).eachCell((c) => out.push(c.text));
      return out;
    };
    /** Điền dòng dữ liệu vào sheet Du_Lieu của file mẫu theo key cột. */
    const fillTemplate = async (
      buf: Buffer,
      form: typeof PRODUCT_FORM,
      rows: Record<string, unknown>[],
    ) => {
      const wb = await loadWb(buf);
      const sheet = wb.getWorksheet('Du_Lieu')!;
      rows.forEach((r) =>
        sheet.addRow(form.columns.map((c) => (r[c.key] ?? null) as any)),
      );
      return Buffer.from(await wb.xlsx.writeBuffer());
    };

    beforeEach(() => {
      const cats = [{ name: 'Văn phòng phẩm', slug: 'vpp' }];
      mockCategoryModel.find = jest.fn().mockReturnValue({
        sort: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue(cats),
        }),
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(cats),
        }),
      });
    });

    it.each([
      ['products', PRODUCT_FORM],
      ['suppliers', SUPPLIER_FORM],
      ['opening_stock', OPENING_STOCK_FORM],
    ] as const)(
      'Mẫu %s: Du_Lieu đứng đầu, đúng bộ cột chung và có sheet Huong_Dan',
      async (type, form) => {
        const wb = await loadWb(await service.generateTemplate(type));
        expect(wb.worksheets[0].name).toBe('Du_Lieu');
        expect(headersOf(wb.getWorksheet('Du_Lieu')!)).toEqual(
          form.columns.map((c) => c.header),
        );
        expect(wb.getWorksheet('Du_Lieu')!.rowCount).toBe(1);
        const guide = wb.getWorksheet('Huong_Dan')!;
        expect(guide).toBeDefined();
        // Hướng dẫn liệt kê đủ từng cột
        const guideText: string[] = [];
        guide.eachRow((row) => row.eachCell((c) => guideText.push(c.text)));
        form.columns.forEach((c) => expect(guideText).toContain(c.header));
      },
    );

    it('Nhập lại file mẫu NCC đã điền: đọc được Trạng thái và Ghi chú', async () => {
      const buf = await fillTemplate(
        await service.generateTemplate('suppliers'),
        SUPPLIER_FORM,
        [
          {
            code: 'NCC-77',
            name: 'Công ty Giấy',
            phone: '0901234567',
            taxCode: '0301234567',
            status: 'Ngừng hợp tác',
            notes: 'Tạm dừng',
          },
        ],
      );
      mockSupplierModel.findOne.mockResolvedValue(null);

      const result = await service.executeImport('suppliers', buf, 'user_1');

      expect(result.importedCount).toBe(1);
      expect(mockSupplierModel).toHaveBeenCalledWith(
        expect.objectContaining({
          code: 'NCC-77',
          taxCode: '0301234567',
          status: 'INACTIVE',
          notes: 'Tạm dừng',
        }),
      );
    });

    it('NCC: Trạng thái sai giá trị → lỗi đúng cột H', async () => {
      const buf = await fillTemplate(
        await service.generateTemplate('suppliers'),
        SUPPLIER_FORM,
        [{ code: 'NCC-78', name: 'ABC', phone: '0901', status: 'Tạm nghỉ' }],
      );
      const preview = await service.previewImport('suppliers', buf);
      expect(preview.invalidRows).toBe(1);
      expect(preview.errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ field: 'status', column: 'H' }),
        ]),
      );
    });

    it('Nhập lại file mẫu sản phẩm: tạo mới với Giá KM, Trạng thái, Nổi bật, Ảnh, Mô tả', async () => {
      const buf = await fillTemplate(
        await service.generateTemplate('products'),
        PRODUCT_FORM,
        [
          {
            name: 'Bút bi TL-027',
            sku: 'TL-027',
            category: 'Văn phòng phẩm',
            price: 5000,
            discountPrice: 4500,
            stock: 0,
            unit: 'cây',
            brand: 'Thiên Long',
            status: 'Ngừng bán',
            isFeatured: 'Có',
            images: 'https://a.test/1.jpg, https://a.test/2.jpg',
            description: 'Mực xanh',
          },
        ],
      );
      mockCategoryModel.findOne.mockResolvedValue({ _id: 'cat_1' });
      mockProductModel.findOne.mockResolvedValue(null);

      const result = await service.executeImport('products', buf, 'user_1');

      expect(result.importedCount).toBe(1);
      expect(mockProductModel).toHaveBeenCalledWith(
        expect.objectContaining({
          sku: 'TL-027',
          price: 5000,
          discountPrice: 4500,
          brand: 'Thiên Long',
          status: 'INACTIVE',
          isFeatured: true,
          images: ['https://a.test/1.jpg', 'https://a.test/2.jpg'],
          description: 'Mực xanh',
        }),
      );
    });

    it('Sản phẩm: báo lỗi theo đúng chữ cái cột của file (SKU = B, Giá KM = E)', async () => {
      const buf = await fillTemplate(
        await service.generateTemplate('products'),
        PRODUCT_FORM,
        [
          { name: 'Thiếu SKU', category: 'Văn phòng phẩm', price: 1000 },
          {
            name: 'KM lớn hơn giá',
            sku: 'SKU-KM',
            category: 'Văn phòng phẩm',
            price: 1000,
            discountPrice: 2000,
          },
        ],
      );
      const preview = await service.previewImport('products', buf);
      expect(preview.errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ field: 'sku', column: 'B' }),
          expect.objectContaining({ field: 'discountPrice', column: 'E' }),
        ]),
      );
    });

    it('Tải file mẫu Sản phẩm vào chức năng nhập NCC → báo sai loại mẫu', async () => {
      const buf = await fillTemplate(
        await service.generateTemplate('products'),
        PRODUCT_FORM,
        [{ name: 'A', sku: 'A1', category: 'Văn phòng phẩm', price: 1 }],
      );
      await expect(service.previewImport('suppliers', buf)).rejects.toThrow(
        /mẫu Sản phẩm, không phải mẫu Nhà cung cấp/,
      );
    });
  });
});
