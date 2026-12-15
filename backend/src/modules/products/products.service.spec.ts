import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { NotFoundException, BadRequestException } from '@nestjs/common';
import { Mongoose, Types } from 'mongoose';
import * as ExcelJS from 'exceljs';
import { PRODUCT_FORM } from '../../common/excel/excel-forms';
import { ProductsService } from './products.service';
import { Product, ProductSchema } from './schemas/product.schema';
import { StockAlert, StockAlertSchema } from './schemas/stock-alert.schema';
import {
  Category,
  CategorySchema,
} from '../categories/schemas/category.schema';
import { Inventory } from '../inventory/schemas/inventory.schema';
import { ReviewsService } from '../reviews/reviews.service';
import { EmailService } from '../email/email.service';
import { ConfigService } from '@nestjs/config';
import { ProductStatus } from '../../common/enums';
import { CreateProductDto, UpdateProductDto } from './dto/product.dto';

interface MockQuery<T = unknown> {
  populate: jest.Mock<MockQuery<T>>;
  sort: jest.Mock<MockQuery<T>>;
  select: jest.Mock<MockQuery<T>>;
  skip: jest.Mock<MockQuery<T>>;
  limit: jest.Mock<MockQuery<T>>;
  lean: jest.Mock<{
    exec: jest.Mock<Promise<T>>;
    populate: jest.Mock;
    sort: jest.Mock;
    select: jest.Mock;
    skip: jest.Mock;
    limit: jest.Mock;
    then: <TResult1 = T, TResult2 = never>(
      onfulfilled?: ((value: T) => TResult1 | PromiseLike<TResult1>) | null,
      onrejected?:
        | ((reason: unknown) => TResult2 | PromiseLike<TResult2>)
        | null,
    ) => Promise<TResult1 | TResult2>;
    catch: <TResult = never>(
      onrejected?: ((reason: unknown) => TResult | PromiseLike<TResult>) | null,
    ) => Promise<T | TResult>;
  }>;
  exec: jest.Mock<Promise<T>>;
  then: <TResult1 = T, TResult2 = never>(
    onfulfilled?: ((value: T) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ) => Promise<TResult1 | TResult2>;
  catch: <TResult = never>(
    onrejected?: ((reason: unknown) => TResult | PromiseLike<TResult>) | null,
  ) => Promise<T | TResult>;
}

const createMockQuery = <T = unknown>(
  result: T = null as unknown as T,
): MockQuery<T> => {
  const query = {
    populate: jest.fn().mockImplementation(() => query),
    sort: jest.fn().mockImplementation(() => query),
    select: jest.fn().mockImplementation(() => query),
    skip: jest.fn().mockImplementation(() => query),
    limit: jest.fn().mockImplementation(() => query),
    lean: jest.fn().mockImplementation(() => {
      const leanQuery = {
        exec: jest.fn().mockResolvedValue(result),
        populate: jest.fn().mockImplementation(() => leanQuery),
        sort: jest.fn().mockImplementation(() => leanQuery),
        select: jest.fn().mockImplementation(() => leanQuery),
        skip: jest.fn().mockImplementation(() => leanQuery),
        limit: jest.fn().mockImplementation(() => leanQuery),
        then: <TResult1 = T, TResult2 = never>(
          onResolve?: ((value: T) => TResult1 | PromiseLike<TResult1>) | null,
          onReject?:
            | ((reason: unknown) => TResult2 | PromiseLike<TResult2>)
            | null,
        ) => Promise.resolve(result).then(onResolve, onReject),
        catch: <TResult = never>(
          onReject?:
            | ((reason: unknown) => TResult | PromiseLike<TResult>)
            | null,
        ) => Promise.resolve(result).catch(onReject),
      };
      return leanQuery;
    }),
    exec: jest.fn().mockResolvedValue(result),
    then: <TResult1 = T, TResult2 = never>(
      onResolve?: ((value: T) => TResult1 | PromiseLike<TResult1>) | null,
      onReject?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
    ) => Promise.resolve(result).then(onResolve, onReject),
    catch: <TResult = never>(
      onReject?: ((reason: unknown) => TResult | PromiseLike<TResult>) | null,
    ) => Promise.resolve(result).catch(onReject),
  } as unknown as MockQuery<T>;
  return query;
};

interface MongoFilterQuery {
  isDeleted?: boolean;
  $or?: unknown[];
  price?: { $gte?: number; $lte?: number };
  rating?: { $gte?: number };
  stock?: { $gt?: number };
  isFlashSale?: boolean;
  discountPrice?: { $gt?: number };
  brand?: { $in?: string[] };
  author?: { $in?: string[] };
  publisher?: { $in?: string[] };
  parentId?: unknown;
  [key: string]: unknown;
}

interface MockProductInstance {
  _id: string;
  name: string;
  slug: string;
  sku: string;
  price: number;
  discountPrice: number;
  stock: number;
  sold: number;
  unit: string;
  brand: string;
  category: string;
  images: string[];
  status: ProductStatus;
  isFeatured: boolean;
  isDeleted: boolean;
  author?: string;
  publisher?: string;
  save: jest.Mock<Promise<MockProductInstance>>;
}

interface MockProductModelType {
  (dto: Partial<CreateProductDto>): MockProductInstance;
  find: jest.Mock;
  findOne: jest.Mock;
  findById: jest.Mock;
  findByIdAndUpdate: jest.Mock;
  countDocuments: jest.Mock;
  distinct: jest.Mock;
  applyDefaults: jest.Mock;
}

interface MockCategoryModelType {
  find: jest.Mock;
  findOne: jest.Mock;
  create: jest.Mock;
  applyDefaults: jest.Mock;
}

interface MockInventoryModelType {
  create: jest.Mock;
  findOneAndUpdate: jest.Mock;
}

describe('ProductsService (TASK 10: Product Management & Excel)', () => {
  let service: ProductsService;
  let mockProductModel: MockProductModelType;
  let mockCategoryModel: MockCategoryModelType;
  let mockInventoryModel: MockInventoryModelType;

  const mockCategory = {
    _id: '507f1f77bcf86cd799439011',
    name: 'Văn phòng phẩm',
    slug: 'van-phong-pham',
    status: true,
  };

  const mockProduct: MockProductInstance = {
    _id: '507f1f77bcf86cd799439022',
    name: 'Bút bi Thiên Long TL-027',
    slug: 'but-bi-thien-long-tl-027-abcd',
    sku: 'TL-027-BLUE',
    price: 5000,
    discountPrice: 4500,
    stock: 100,
    sold: 25,
    unit: 'cây',
    brand: 'Thiên Long',
    category: mockCategory._id,
    images: ['https://example.com/pen.jpg'],
    status: ProductStatus.ACTIVE,
    isFeatured: true,
    isDeleted: false,
    save: jest.fn().mockImplementation(function (this: MockProductInstance) {
      return Promise.resolve(this);
    }) as jest.Mock<Promise<MockProductInstance>>,
  };

  beforeEach(async () => {
    const fnConstructor = jest
      .fn()
      .mockImplementation((dto: Partial<CreateProductDto>) => ({
        ...dto,
        _id: '507f1f77bcf86cd799439022',
        save: jest.fn().mockResolvedValue({
          _id: '507f1f77bcf86cd799439022',
          ...dto,
        }),
      })) as unknown as MockProductModelType;

    mockProductModel = fnConstructor;

    mockProductModel.find = jest
      .fn()
      .mockImplementation(() => createMockQuery([mockProduct]));
    mockProductModel.findOne = jest.fn().mockImplementation((filter: any) => {
      if (filter?.sku && filter.sku !== mockProduct.sku) {
        return createMockQuery(null);
      }
      if (filter?.slug && filter.slug !== mockProduct.slug) {
        return createMockQuery(null);
      }
      return createMockQuery(mockProduct);
    });
    mockProductModel.findById = jest
      .fn()
      .mockImplementation(() => createMockQuery(mockProduct));
    mockProductModel.findByIdAndUpdate = jest.fn().mockImplementation(() =>
      createMockQuery({
        ...mockProduct,
        name: 'Bút bi Thiên Long Cập Nhật',
      }),
    );

    (mockProductModel as any).db = {
      collection: jest.fn().mockReturnValue({
        findOne: jest.fn().mockResolvedValue({ seq: 0 }),
        updateOne: jest.fn().mockResolvedValue({}),
        findOneAndUpdate: jest.fn().mockResolvedValue({ seq: 1 }),
      }),
    };

    mockProductModel.countDocuments = jest.fn().mockReturnValue({
      exec: jest.fn().mockResolvedValue(1),
    });

    mockProductModel.distinct = jest.fn().mockReturnValue({
      exec: jest.fn().mockResolvedValue(['Thiên Long', 'Bến Nghé']),
    });
    // Mặc định không đổi object (tránh mutate fixture dùng chung); test lean dùng bản thật.
    mockProductModel.applyDefaults = jest.fn((doc: unknown) => doc);

    mockCategoryModel = {
      find: jest.fn().mockImplementation(() => createMockQuery([mockCategory])),
      findOne: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue(mockCategory),
        exec: jest.fn().mockResolvedValue(mockCategory),
      }),
      create: jest.fn().mockResolvedValue(mockCategory),
      applyDefaults: jest.fn((doc: unknown) => doc),
    };

    mockInventoryModel = {
      create: jest.fn().mockResolvedValue({}),
      findOneAndUpdate: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue({}),
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ProductsService,
        { provide: getModelToken(Product.name), useValue: mockProductModel },
        {
          provide: ReviewsService,
          useValue: {
            findByProduct: jest.fn(),
            create: jest.fn(),
            update: jest.fn(),
            delete: jest.fn(),
          },
        },
        { provide: getModelToken(StockAlert.name), useValue: {} },
        { provide: getModelToken(Category.name), useValue: mockCategoryModel },
        {
          provide: getModelToken(Inventory.name),
          useValue: mockInventoryModel,
        },
        {
          provide: EmailService,
          useValue: { sendStockAlert: jest.fn().mockResolvedValue(true) },
        },
        {
          provide: ConfigService,
          useValue: { get: jest.fn().mockReturnValue('http://localhost:5173') },
        },
      ],
    }).compile();

    service = module.get<ProductsService>(ProductsService);
  });

  describe('1. Product CRUD Operations', () => {
    it('should create a new product and auto-create inventory entry', async () => {
      const createDto: CreateProductDto = {
        name: 'Tập vở 96 trang',
        sku: 'VO-96-01',
        price: 8000,
        stock: 50,
        category: mockCategory._id,
      };

      const result = await service.create(createDto);
      expect(result).toBeDefined();
      expect(result.name).toBe('Tập vở 96 trang');
      expect(result.slug).toBeDefined();
      expect(mockInventoryModel.create).toHaveBeenCalled();
    });

    it('should find all products with pagination and filter', async () => {
      const result = await service.findAll({
        page: 1,
        limit: 10,
        brand: 'Thiên Long',
      });

      expect(result).toBeDefined();
      expect(result.data).toHaveLength(1);
      expect(result.total).toBe(1);
    });

    it('should find product by id', async () => {
      const result = await service.findById(mockProduct._id);
      expect(result).toBeDefined();
      expect(result.sku).toBe('TL-027-BLUE');
    });

    it('should throw NotFoundException when product is not found by id', async () => {
      mockProductModel.findById.mockReturnValueOnce(createMockQuery(null));

      await expect(
        service.findById('507f1f77bcf86cd799439099'),
      ).rejects.toThrow(NotFoundException);
    });

    it('should update product details', async () => {
      const updateDto: UpdateProductDto = {
        name: 'Bút bi Thiên Long Cập Nhật',
        price: 6000,
      };

      const result = await service.update(mockProduct._id, updateDto);
      expect(result.name).toBe('Bút bi Thiên Long Cập Nhật');
    });

    it('should soft delete product (isDeleted = true)', async () => {
      mockProductModel.findByIdAndUpdate.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({ ...mockProduct, isDeleted: true }),
      });

      await expect(
        service.softDelete(mockProduct._id),
      ).resolves.toBeUndefined();
      expect(mockProductModel.findByIdAndUpdate).toHaveBeenCalledWith(
        mockProduct._id,
        { isDeleted: true },
      );
    });

    it('TT-009: should auto-generate sequential SKU (SP000001) when sku is omitted', async () => {
      const createDto: CreateProductDto = {
        name: 'Bút máy học sinh',
        price: 15000,
        category: mockCategory._id,
      };

      const result = await service.create(createDto);
      expect(result).toBeDefined();
      expect(result.sku).toBe('SP000001');
    });

    it('TT-009: should reject duplicate custom SKU', async () => {
      const createDto: CreateProductDto = {
        name: 'Bút bi trùng SKU',
        sku: 'TL-027-BLUE', // Trùng mockProduct.sku
        price: 10000,
        category: mockCategory._id,
      };

      await expect(service.create(createDto)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('TT-011: should allow gift product with price 0, but reject negative price', async () => {
      const giftProduct: CreateProductDto = {
        name: 'Voucher quà tặng 0đ',
        price: 0,
        category: mockCategory._id,
      };
      const result = await service.create(giftProduct);
      expect(result.price).toBe(0);

      const negativeProduct: CreateProductDto = {
        name: 'Sản phẩm giá âm',
        price: -1000,
        category: mockCategory._id,
      };
      await expect(service.create(negativeProduct)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('TT-011: should reject when discountPrice > price', async () => {
      const invalidDiscount: CreateProductDto = {
        name: 'Sản phẩm giảm giá sai',
        price: 10000,
        discountPrice: 15000,
        category: mockCategory._id,
      };
      await expect(service.create(invalidDiscount)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('TT-018: should generate clean Vietnamese SEO slug without random suffix', async () => {
      const slug = await service.generateUniqueSlug(
        'Sách Giáo Khoa Lớp 1 - Cánh Diều',
      );
      expect(slug).toBe('sach-giao-khoa-lop-1-canh-dieu');
    });
  });

  describe('2. Excel Import & Export Operations', () => {
    it('should generate a valid Excel import template (.xlsx)', async () => {
      const buffer = await service.generateImportTemplate();
      expect(buffer).toBeInstanceOf(Buffer);
      expect(buffer.length).toBeGreaterThan(0);

      // Verify Excel contents
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer);
      // XLS-02: sheet dữ liệu chuẩn là Du_Lieu, đứng đầu file
      const sheet = workbook.getWorksheet('Du_Lieu');
      expect(workbook.worksheets[0].name).toBe('Du_Lieu');
      expect(sheet?.getRow(1).getCell(1).text).toContain('Tên sản phẩm');
      expect(sheet?.getRow(1).getCell(2).text).toContain('Mã SKU');
      // Sheet dữ liệu KHÔNG chứa dòng mẫu (chỉ có dòng tiêu đề)
      expect(sheet?.rowCount).toBe(1);
      // Cột SKU định dạng Text (@) để giữ số 0 ở đầu
      expect(sheet?.getColumn(2).numFmt).toBe('@');
      // Có sheet hướng dẫn và sheet danh mục tham chiếu
      const guideSheet = workbook.getWorksheet('Huong_Dan');
      expect(guideSheet).toBeDefined();
      expect(guideSheet?.rowCount).toBeGreaterThan(10);
      expect(workbook.getWorksheet('Danh_Muc')).toBeDefined();
    });

    it('XLS-02: file mẫu nhập và file xuất có CÙNG bộ cột (cùng thứ tự, cùng tiêu đề)', async () => {
      const headersOf = async (buf: Buffer) => {
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(buf as unknown as ExcelJS.Buffer);
        const row = wb.getWorksheet('Du_Lieu')!.getRow(1);
        const out: string[] = [];
        row.eachCell((cell) => out.push(cell.text));
        return { out, wb };
      };
      const tpl = await headersOf(await service.generateImportTemplate());
      const exp = await headersOf(await service.exportToExcel());

      expect(exp.out).toEqual(tpl.out);
      expect(tpl.out).toEqual(PRODUCT_FORM.columns.map((c) => c.header));
      // File xuất cũng có sheet hướng dẫn; số liệu chỉ-xem tách sheet riêng
      expect(exp.wb.getWorksheet('Huong_Dan')).toBeDefined();
      expect(exp.wb.getWorksheet('Thong_Tin_Them')).toBeDefined();
      // Không còn cột báo cáo (Đã bán/STT/Ngày tạo) trên sheet dữ liệu
      expect(exp.out).not.toContain('Đã bán');
      expect(exp.out).not.toContain('STT');
    });

    it('should export products to Excel file (.xlsx)', async () => {
      const buffer = await service.exportToExcel();
      expect(buffer).toBeInstanceOf(Buffer);
      expect(buffer.length).toBeGreaterThan(0);

      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer);
      const sheet = workbook.getWorksheet('Du_Lieu');
      expect(sheet).toBeDefined();
      expect(sheet?.rowCount).toBeGreaterThanOrEqual(2); // Header + at least 1 row
    });

    it('should throw BadRequestException when importing corrupt/invalid file buffer', async () => {
      const invalidBuffer = Buffer.from('Not a valid excel file content');
      await expect(service.importFromExcel(invalidBuffer)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should reject legacy binary .xls (BIFF8) files with clear guidance to save as .xlsx', async () => {
      // Magic bytes for OLE2 compound document (.xls): 0xD0, 0xCF, 0x11, 0xE0
      const xlsBuffer = Buffer.from([
        0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1,
      ]);
      await expect(service.importFromExcel(xlsBuffer)).rejects.toThrow(
        /Hệ thống chỉ hỗ trợ định dạng Excel chuẩn OpenXML \(\.xlsx\)/,
      );
    });

    it('should detect and reject export report files uploaded to import with clear guidance', async () => {
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('DanhSachSanPham');
      sheet.columns = [
        { header: 'STT', key: 'stt' },
        { header: 'Mã SKU', key: 'sku' },
        { header: 'Tên sản phẩm', key: 'name' },
        { header: 'Danh mục', key: 'category' },
        { header: 'Giá bán (VNĐ)', key: 'price' },
        { header: 'Đã bán', key: 'sold' },
        { header: 'Ngày tạo', key: 'createdAt' },
      ];
      sheet.addRow({
        stt: 1,
        sku: 'TL-027',
        name: 'Bút bi Thiên Long',
        category: 'Văn phòng phẩm',
        price: 5000,
        sold: 25,
        createdAt: '2026-11-23',
      });
      const buffer = await workbook.xlsx.writeBuffer();

      await expect(
        service.importFromExcel(Buffer.from(buffer)),
      ).rejects.toThrow(/file báo cáo sản phẩm theo mẫu cũ/);
    });

    it('should dynamically map columns regardless of column order (e.g. SKU before Name) and preserve leading zeros', async () => {
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('DanhSachSanPham');
      // Column order swapped: SKU is column 1, Name is column 2!
      sheet.columns = [
        { header: 'Mã SKU (*)', key: 'sku', width: 20 },
        { header: 'Tên sản phẩm (*)', key: 'name', width: 30 },
        { header: 'Tên danh mục (*)', key: 'category', width: 20 },
        { header: 'Giá bán (*)', key: 'price', width: 15 },
        { header: 'Số lượng kho', key: 'stock', width: 15 },
      ];

      sheet.addRow({
        sku: '000125',
        name: 'Bút dạ quang vàng',
        category: 'Văn phòng phẩm',
        price: 12000,
        stock: 50,
      });

      const excelBuffer = await workbook.xlsx.writeBuffer();

      mockProductModel.findOne = jest.fn().mockReturnValue({
        select: jest.fn().mockReturnThis(),
        lean: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue(null),
      });

      const importResult = await service.importFromExcel(
        Buffer.from(excelBuffer),
      );
      expect(importResult).toBeDefined();
      expect(importResult.success).toBe(true);
      expect(importResult.summary.createdCount).toBe(1);
      // SKU must be '000125' with leading zeros preserved, not 'Bút dạ quang vàng'
      expect(importResult.details.created[0].sku).toBe('000125');
      expect(importResult.details.created[0].name).toBe('Bút dạ quang vàng');
    });

    it('should neutralize formula injection in static text fields (CWE-1236)', async () => {
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('DanhSachSanPham');
      sheet.columns = [
        { header: 'Tên sản phẩm (*)', key: 'name', width: 30 },
        { header: 'Mã SKU (*)', key: 'sku', width: 20 },
        { header: 'Tên danh mục (*)', key: 'category', width: 20 },
        { header: 'Giá bán (*)', key: 'price', width: 15 },
      ];

      sheet.addRow({
        name: '+cmd| /C calc!A0',
        sku: '=SUM(1+1)',
        category: 'Văn phòng phẩm',
        price: 15000,
      });

      const excelBuffer = await workbook.xlsx.writeBuffer();

      mockProductModel.findOne = jest.fn().mockReturnValue({
        select: jest.fn().mockReturnThis(),
        lean: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue(null),
      });

      const importResult = await service.importFromExcel(
        Buffer.from(excelBuffer),
      );
      expect(importResult.success).toBe(true);
      expect(importResult.summary.createdCount).toBe(1);
      // Neutralized with single quote prefix
      expect(importResult.details.created[0].sku).toBe("'=SUM(1+1)");
      expect(importResult.details.created[0].name).toBe("'+cmd| /C calc!A0");
    });

    it('should successfully parse and import valid Excel worksheet', async () => {
      // Create a test Excel workbook
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('DanhSachSanPham');
      sheet.columns = [
        { header: 'Tên sản phẩm (*)', key: 'name', width: 30 },
        { header: 'Mã SKU (*)', key: 'sku', width: 20 },
        { header: 'Tên danh mục (*)', key: 'category', width: 20 },
        { header: 'Giá bán (*)', key: 'price', width: 15 },
        { header: 'Giá khuyến mãi', key: 'discountPrice', width: 15 },
        { header: 'Số lượng kho', key: 'stock', width: 15 },
        { header: 'Đơn vị tính', key: 'unit', width: 10 },
        { header: 'Thương hiệu / Tác giả', key: 'brand', width: 20 },
        { header: 'Trạng thái', key: 'status', width: 15 },
        { header: 'Nổi bật', key: 'isFeatured', width: 10 },
        { header: 'Link hình ảnh', key: 'images', width: 30 },
        { header: 'Mô tả sản phẩm', key: 'description', width: 30 },
      ];

      sheet.addRow({
        name: 'Thước kẻ dẻo 20cm',
        sku: 'TK-DEO-20',
        category: 'Văn phòng phẩm',
        price: 7000,
        discountPrice: 0,
        stock: 150,
        unit: 'cây',
        brand: 'Thiên Long',
        status: 'Đang bán',
        isFeatured: 'Không',
        images: '',
        description: 'Thước kẻ dẻo học sinh độ bền cao',
      });

      const excelBuffer = await workbook.xlsx.writeBuffer();

      // Mock findOne to return null for new product SKU check and slug check
      mockProductModel.findOne = jest.fn().mockReturnValue({
        select: jest.fn().mockReturnThis(),
        lean: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue(null),
      });

      const importResult = await service.importFromExcel(
        Buffer.from(excelBuffer),
      );
      expect(importResult).toBeDefined();
      expect(importResult.success).toBe(true);
      expect(importResult.summary.createdCount).toBe(1);
      expect(importResult.summary.errorCount).toBe(0);
    });
  });

  describe('3. TASK 12: Full-text Search, Multi-Criteria Filtering & Suggestions', () => {
    it('should search products with diacritic-insensitive regex (Vietnamese accents)', async () => {
      const result = await service.search('dac nhan tam');
      expect(result).toBeDefined();
      expect(mockProductModel.find).toHaveBeenCalled();
      const calls = mockProductModel.find.mock.calls as [MongoFilterQuery][];
      const findArgs = calls[calls.length - 1][0];
      expect(findArgs.isDeleted).toBe(false);
      expect(findArgs.$or).toBeDefined();
      expect(findArgs.$or?.length).toBeGreaterThan(0);
    });

    it('should search products by SKU, ISBN, Author, Publisher, Brand', async () => {
      const result = await service.search('TL-027');
      expect(result).toBeDefined();
      expect(mockProductModel.find).toHaveBeenCalled();
    });

    it('should return empty array for empty or whitespace search query', async () => {
      const result = await service.search('   ');
      expect(result).toEqual([]);
    });

    it('should filter products by price range, rating, stock status, and flash sale', async () => {
      const result = await service.findAll({
        minPrice: 10000,
        maxPrice: 50000,
        minRating: 4,
        inStock: true,
        isFlashSale: true,
        discounted: true,
      });

      expect(result).toBeDefined();
      expect(result.data).toBeDefined();
      const calls = mockProductModel.find.mock.calls as [MongoFilterQuery][];
      const findArgs = calls[calls.length - 1][0];
      expect(findArgs.price?.$gte).toBe(10000);
      expect(findArgs.price?.$lte).toBe(50000);
      expect(findArgs.rating?.$gte).toBe(4);
      expect(findArgs.stock?.$gt).toBe(0);
      expect(findArgs.isFlashSale).toBe(true);
      expect(findArgs.discountPrice?.$gt).toBe(0);
    });

    it('should support multi-brand and multi-author filtering via comma-separated values', async () => {
      await service.findAll({
        brand: 'Thiên Long, Deli, Hồng Hà',
        author: 'Nguyễn Nhật Ánh, Dale Carnegie',
        publisher: 'NXB Trẻ, NXB Kim Đồng',
      });

      const calls = mockProductModel.find.mock.calls as [MongoFilterQuery][];
      const findArgs = calls[calls.length - 1][0];
      expect(findArgs.brand?.$in).toEqual(['Thiên Long', 'Deli', 'Hồng Hà']);
      expect(findArgs.author?.$in).toEqual([
        'Nguyễn Nhật Ánh',
        'Dale Carnegie',
      ]);
      expect(findArgs.publisher?.$in).toEqual(['NXB Trẻ', 'NXB Kim Đồng']);
    });

    it('should handle recursive category filtering when parent category ID is provided', async () => {
      // Cây 3 cấp: root -> child -> grandChild, cộng 1 danh mục ngoài cây.
      const rootId = new Types.ObjectId('507f1f77bcf86cd799439011');
      const childId = new Types.ObjectId('507f1f77bcf86cd799439099');
      const grandChildId = new Types.ObjectId('507f1f77bcf86cd799439098');
      const otherId = new Types.ObjectId('507f1f77bcf86cd799439097');
      mockCategoryModel.find.mockReturnValueOnce(
        createMockQuery([
          { _id: rootId, parentId: null },
          { _id: grandChildId, parentId: childId },
          { _id: childId, parentId: rootId },
          { _id: otherId, parentId: null },
        ]),
      );

      await service.findAll({ category: rootId.toHexString() });

      // Chỉ MỘT truy vấn danh mục (không còn 1 truy vấn / cấp)
      expect(mockCategoryModel.find).toHaveBeenCalledTimes(1);
      expect(mockCategoryModel.find).toHaveBeenCalledWith({});
      const calls = mockProductModel.find.mock.calls as [MongoFilterQuery][];
      const findArgs = calls[calls.length - 1][0];
      const ids = (findArgs.category as { $in: Types.ObjectId[] }).$in.map(
        (id) => id.toString(),
      );
      expect(ids).toEqual([
        rootId.toHexString(),
        childId.toHexString(),
        grandChildId.toHexString(),
      ]);
    });

    it('findAll and public lists use lean() and keep populated category + price fields', async () => {
      // applyDefaults thật của schema (static, không cần DB) để kiểm tra shape sau lean.
      const realMongoose = new Mongoose();
      const realProductModel = realMongoose.model(Product.name, ProductSchema);
      const realCategoryModel = realMongoose.model(
        Category.name,
        CategorySchema,
      );
      mockProductModel.applyDefaults.mockImplementation((doc: object) =>
        realProductModel.applyDefaults(doc),
      );
      mockCategoryModel.applyDefaults.mockImplementation((doc: object) =>
        realCategoryModel.applyDefaults(doc),
      );

      // Bản ghi lean "cũ": thiếu các trường có default (unitConversions, language...)
      const leanProduct = () => ({
        _id: new Types.ObjectId('507f1f77bcf86cd799439022'),
        name: 'Bút bi Thiên Long TL-027',
        slug: 'but-bi-thien-long-tl-027',
        sku: 'TL-027-BLUE',
        price: 5000,
        discountPrice: 4500,
        stock: 100,
        status: ProductStatus.ACTIVE,
        isDeleted: false,
        category: {
          _id: new Types.ObjectId(mockCategory._id),
          name: 'Văn phòng phẩm',
          slug: 'van-phong-pham',
          parentId: { _id: new Types.ObjectId(), name: 'Gốc', slug: 'goc' },
        },
      });

      const leanQueries: MockQuery[] = [];
      mockProductModel.find.mockImplementation(() => {
        const q = createMockQuery([leanProduct()]);
        leanQueries.push(q);
        return q;
      });

      const page = await service.findAll({});
      const lists = await Promise.all([
        service.getFeatured(),
        service.getBestSelling(5),
        service.getDiscounted(5),
        service.getNew(5),
        service.search('but'),
      ]);

      expect(leanQueries).toHaveLength(6);
      for (const q of leanQueries) expect(q.lean).toHaveBeenCalledTimes(1);

      for (const product of [page.data[0], ...lists.map((l) => l[0])]) {
        const p = product as unknown as Record<string, any>;
        expect(p.discountPrice).toBe(4500);
        expect(p.price).toBe(5000);
        expect(p.category.name).toBe('Văn phòng phẩm');
        expect(p.category.parentId.name).toBe('Gốc');
        // Default của schema được áp lại như document Mongoose
        expect(p.unitConversions).toEqual([]);
        expect(p.language).toBe('Tiếng Việt');
        expect(p.category.options).toEqual([]);
        expect(p.category.status).toBe(true);
        expect(typeof p.save).toBe('undefined');
      }
    });

    it('should handle all 7 sorting modes correctly', async () => {
      const sortModes = [
        'price_asc',
        'price_desc',
        'rating',
        'best_selling',
        'name_asc',
        'name_desc',
        'discount_desc',
        'newest',
      ];

      for (const sort of sortModes) {
        const result = await service.findAll({ sort });
        expect(result).toBeDefined();
      }
    });

    it('should provide search autocomplete suggestions with keywords, categories and products', async () => {
      mockProductModel.find.mockReturnValueOnce({
        populate: jest.fn().mockReturnValue({
          limit: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue([
              {
                ...mockProduct,
                author: 'Thiên Long Design',
              },
            ]),
          }),
        }),
      });

      const suggestions = await service.getSuggestions('but', 5);
      expect(suggestions).toBeDefined();
      expect(suggestions.keywords).toBeDefined();
      expect(suggestions.categories).toBeDefined();
      expect(suggestions.products).toBeDefined();
    });

    it('should return empty suggestions when query is empty', async () => {
      const suggestions = await service.getSuggestions('');
      expect(suggestions).toEqual({
        keywords: [],
        categories: [],
        products: [],
      });
    });

    it('should safely sanitize and prevent ReDoS attacks for long inputs or special regex characters', async () => {
      const maliciousInput = 'a'.repeat(300) + '.*+?^${}()|[]\\';
      const result = await service.findAll({ q: maliciousInput });
      expect(result).toBeDefined();
    });
  });

  describe('4. TASK 13: Product Detail, SEO Slug & Related Products', () => {
    it('should find product detail by valid ID', async () => {
      mockProductModel.findById.mockReturnValueOnce(
        createMockQuery(mockProduct),
      );
      const res = await service.findById(mockProduct._id.toString());
      expect(res).toBeDefined();
      expect(res.name).toBe(mockProduct.name);
    });

    it('should fallback to finding by slug when ID is not found or is a slug string', async () => {
      mockProductModel.findById.mockReturnValueOnce(createMockQuery(null));
      mockProductModel.findOne.mockReturnValueOnce(
        createMockQuery(mockProduct),
      );
      const res = await service.findById('but-bi-thien-long');
      expect(res).toBeDefined();
      expect(res.slug).toBe(mockProduct.slug);
    });

    it('should throw NotFoundException when product is not found by ID or slug', async () => {
      mockProductModel.findById.mockReturnValueOnce(createMockQuery(null));
      mockProductModel.findOne.mockReturnValueOnce(createMockQuery(null));
      await expect(service.findById('non-existent-product')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should find product detail by SEO slug', async () => {
      mockProductModel.findOne.mockReturnValueOnce(
        createMockQuery(mockProduct),
      );
      const res = await service.findBySlug('but-bi-thien-long');
      expect(res).toBeDefined();
      expect(res.slug).toBe(mockProduct.slug);
    });

    it('should throw NotFoundException when slug does not exist', async () => {
      mockProductModel.findOne.mockReturnValueOnce(createMockQuery(null));
      await expect(service.findBySlug('unknown-slug')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should return related products matching category, author or brand', async () => {
      mockProductModel.findById.mockReturnValueOnce(
        createMockQuery({
          ...mockProduct,
          author: 'Nguyễn Nhật Ánh',
          publisher: 'NXB Trẻ',
          brand: 'Thiên Long',
        }),
      );

      const relatedList = [
        {
          _id: new Types.ObjectId(),
          name: 'Sách Tôi Thấy Hoa Vàng Trên Cỏ Xanh',
          author: 'Nguyễn Nhật Ánh',
          category: mockProduct.category,
        },
        {
          _id: new Types.ObjectId(),
          name: 'Sách Mắt Biếc',
          author: 'Nguyễn Nhật Ánh',
          category: mockProduct.category,
        },
      ];

      mockProductModel.find.mockReturnValueOnce(createMockQuery(relatedList));

      const res = await service.getRelated(mockProduct._id.toString(), 8);
      expect(res).toBeDefined();
      expect(Array.isArray(res)).toBe(true);
      expect(res.length).toBe(2);
    });

    it('should return empty array if product to find related items for is not found', async () => {
      mockProductModel.findById.mockReturnValueOnce(createMockQuery(null));
      mockProductModel.findOne.mockReturnValueOnce(createMockQuery(null));
      const res = await service.getRelated('unknown-id', 8);
      expect(res).toEqual([]);
    });
  });

  describe('StockAlertSchema indexes', () => {
    it('has a non-unique {product, email} index matching subscribe/notify queries', () => {
      const entry = StockAlertSchema.indexes().find(
        ([fields]) =>
          JSON.stringify(fields) === JSON.stringify({ product: 1, email: 1 }),
      );
      expect(entry).toBeDefined();
      expect(entry![1]?.unique).not.toBe(true);
    });
  });

  describe('ProductSchema MongoDB Text Index & Language Override Isolation', () => {
    it('should configure text index with default_language: "none" and language_override: "none" to safely support Vietnamese documents', () => {
      const indexes = ProductSchema.indexes();
      const textIndexEntry = indexes.find(
        ([fields]) => (fields as Record<string, unknown>).name === 'text',
      );
      expect(textIndexEntry).toBeDefined();
      const [, options] = textIndexEntry!;
      expect(options).toEqual(
        expect.objectContaining({
          default_language: 'none',
          language_override: 'none',
        }),
      );
    });
  });

  describe('BE-003 / ADMCAT-B9 & SEC-003 / ADMCAT-R2 Excel safety', () => {
    it('rejects Excel import row when discountPrice exceeds price (ADMCAT-B9)', async () => {
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('DanhSachSanPham');
      sheet.columns = [
        { header: 'Tên sản phẩm (*)', key: 'name', width: 30 },
        { header: 'Mã SKU (*)', key: 'sku', width: 20 },
        { header: 'Tên danh mục (*)', key: 'category', width: 20 },
        { header: 'Giá bán (*)', key: 'price', width: 15 },
        { header: 'Giá khuyến mãi', key: 'discountPrice', width: 15 },
      ];
      sheet.addRow({
        name: 'Sổ tay bìa cứng',
        sku: 'ST-001',
        category: 'Văn phòng phẩm',
        price: 50000,
        discountPrice: 90000,
      });

      const excelBuffer = await workbook.xlsx.writeBuffer();
      const result = await service.importFromExcel(Buffer.from(excelBuffer));

      expect(result.summary.createdCount).toBe(0);
      expect(result.summary.errorCount).toBe(1);
      expect(result.details.errors[0].reason).toContain('Giá khuyến mãi');
    });

    it('neutralizes formula injection cells when exporting products to Excel (ADMCAT-R2)', async () => {
      mockProductModel.find.mockReturnValueOnce(
        createMockQuery([
          {
            ...mockProduct,
            name: '=HYPERLINK("http://evil.test","Click")',
            sku: '+SKU01',
            category: { name: '@Cat' },
          },
        ]),
      );

      const buffer = await service.exportToExcel();
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buffer as unknown as ArrayBuffer);
      const sheet = wb.getWorksheet('Du_Lieu');
      const dataRow = sheet!.getRow(2);

      // XLS-02: thứ tự cột theo PRODUCT_FORM — Tên, SKU, Danh mục
      expect(dataRow.getCell(1).value).toBe(
        '\'=HYPERLINK("http://evil.test","Click")',
      );
      expect(dataRow.getCell(2).value).toBe("'+SKU01");
      expect(dataRow.getCell(3).value).toBe("'@Cat");
    });
  });
});
