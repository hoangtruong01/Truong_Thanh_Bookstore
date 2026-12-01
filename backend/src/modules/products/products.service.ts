import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Logger,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import * as ExcelJS from 'exceljs';
import { Product, ProductDocument } from './schemas/product.schema';
import { StockAlert, StockAlertDocument } from './schemas/stock-alert.schema';
import {
  Category,
  CategoryDocument,
} from '../categories/schemas/category.schema';
import {
  CategoryParentLink,
  collectDescendantCategoryIds,
} from '../categories/categories.service';
import {
  Inventory,
  InventoryDocument,
  InventoryTransaction,
  InventoryTransactionDocument,
} from '../inventory/schemas/inventory.schema';
import { ReviewsService } from '../reviews/reviews.service';
import { CreateReviewDto, UpdateReviewDto } from '../reviews/dto/review.dto';
import { EmailService } from '../email/email.service';
import { ConfigService } from '@nestjs/config';
import {
  CreateProductDto,
  UpdateProductDto,
  ProductQueryDto,
} from './dto/product.dto';
import {
  PaginatedResult,
  paginate,
  clampLimit,
} from '../../common/dto/pagination.dto';
import {
  InventoryStatus,
  InventoryTransactionType,
  ProductStatus,
  UserRole,
} from '../../common/enums';

/** SEC-025: Giới hạn an toàn cho import Excel sản phẩm. */
export const PRODUCT_IMPORT_MAX_ROWS = 5000;
export const PRODUCT_IMPORT_MAX_BYTES = 10 * 1024 * 1024;

/** SEC-016: Người xem (từ OptionalJwtAuthGuard) — null/undefined = khách vãng lai. */
export type ProductViewer = { role?: string } | null | undefined;

/** SEC-016: Chỉ ADMIN / SUPER_ADMIN / STAFF được xem sản phẩm ẩn và giá nội bộ. */
export function isStaffViewer(viewer: ProductViewer): boolean {
  const role = viewer?.role;
  return (
    role === UserRole.SUPER_ADMIN ||
    role === UserRole.ADMIN ||
    role === UserRole.STAFF
  );
}

/** SEC-016: Các trường giá nội bộ không được lộ ra API công khai. */
const PRIVATE_PRODUCT_FIELDS = [
  'wholesalePrice',
  'costPrice',
  'purchasePrice',
  'importPrice',
] as const;

/**
 * SEC-016: Loại bỏ giá sỉ / giá vốn khỏi sản phẩm (document hoặc object thường)
 * trước khi trả cho khách. Đệ quy cho mảng và kết quả phân trang `{ data: [] }`.
 */
export function stripPrivateProductFields<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripPrivateProductFields(item)) as T;
  }
  if (!value || typeof value !== 'object') return value;
  const source = value as unknown as {
    toJSON?: () => Record<string, unknown>;
    data?: unknown;
  };
  if (Array.isArray(source.data) && typeof source.toJSON !== 'function') {
    return {
      ...(value as Record<string, unknown>),
      data: stripPrivateProductFields(source.data),
    } as T;
  }
  const plain: Record<string, unknown> =
    typeof source.toJSON === 'function'
      ? { ...source.toJSON() }
      : { ...(value as Record<string, unknown>) };
  for (const field of PRIVATE_PRODUCT_FIELDS) delete plain[field];
  if (Array.isArray(plain.products)) {
    plain.products = stripPrivateProductFields(plain.products);
  }
  return plain as T;
}

interface LeanProductExportItem {
  sku?: string;
  name?: string;
  category?: { name?: string } | string | null;
  status?: string;
  isFeatured?: boolean;
  images?: string[];
  createdAt?: Date | string;
  price?: number;
  discountPrice?: number;
  stock?: number;
  sold?: number;
  unit?: string;
  brand?: string;
}

function makeDiacriticRegex(str: string): string {
  if (!str) return '';
  const escaped = str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const diacriticsMap: { [key: string]: string } = {
    a: '[aàáảãạăằắẳẵặâầấẩẫậ]',
    d: '[dđ]',
    e: '[eèéẻẽẹêềếểễệ]',
    i: '[iìíỉĩị]',
    o: '[oòóỏõọôồốổỗộơờớởỡợ]',
    u: '[uùúủũụưừứửữự]',
    y: '[yỳýỷỹỵ]',
  };
  const normalized = escaped
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  let pattern = '';
  for (const char of normalized) {
    pattern += diacriticsMap[char] || char;
  }
  return pattern;
}

@Injectable()
export class ProductsService {
  private readonly logger = new Logger(ProductsService.name);

  constructor(
    @InjectModel(Product.name)
    private readonly productModel: Model<ProductDocument>,
    @InjectModel(Category.name)
    private readonly categoryModel: Model<CategoryDocument>,
    @InjectModel(Inventory.name)
    private readonly inventoryModel: Model<InventoryDocument>,
    @InjectModel(StockAlert.name)
    private readonly stockAlertModel: Model<StockAlertDocument>,
    private readonly reviewsService: ReviewsService,
    private readonly emailService: EmailService,
    private readonly configService: ConfigService,
    @Optional()
    @InjectModel(InventoryTransaction.name)
    private readonly transactionModel?: Model<InventoryTransactionDocument>,
  ) {}

  /**
   * Các truy vấn danh sách công khai dùng `.lean()` để bỏ chi phí hydrate Mongoose document.
   * Product/Category không có virtual hay toJSON transform, nên JSON trả về chỉ khác ở chỗ:
   * lean KHÔNG áp default của schema cho document cũ thiếu trường (vd. unitConversions, language).
   * Hàm này bù lại phần đó cho sản phẩm và danh mục được populate để response giữ nguyên shape.
   * Lưu ý: applyDefaults không biết projection — nếu thêm select('-field') vào các truy vấn
   * dùng hàm này thì phải loại bỏ field đó SAU khi gọi hàm này.
   */
  private withLeanDefaults(products: ProductDocument[]): ProductDocument[] {
    for (const product of products) {
      this.productModel.applyDefaults(product);
      const category: unknown = (product as { category?: unknown }).category;
      if (
        category &&
        typeof category === 'object' &&
        !(category instanceof Types.ObjectId)
      ) {
        this.categoryModel.applyDefaults(category);
      }
    }
    return products;
  }

  /**
   * TT-009: Sinh mã SKU tuần tự tự động dạng SP000001, SP000002...
   * Sử dụng atomic increment trên MongoDB counters collection để chống trùng lặp tuyệt đối.
   */
  async generateNextSku(): Promise<string> {
    const counterCollection = this.productModel.db.collection('counters');

    const counterDoc = await counterCollection.findOne({
      _id: 'product_sku' as any,
    });
    if (!counterDoc) {
      // Tìm SKU lớn nhất dạng SPxxxxxx hiện có trong CSDL để khởi tạo counter chính xác
      const latestSpProduct = await this.productModel
        .findOne({ sku: { $regex: /^SP\d{6}$/ } })
        .sort({ sku: -1 })
        .select('sku')
        .lean()
        .exec();

      let initialSeq = 0;
      if (latestSpProduct && latestSpProduct.sku) {
        const numPart = parseInt(latestSpProduct.sku.replace('SP', ''), 10);
        if (!isNaN(numPart)) {
          initialSeq = numPart;
        }
      }
      await counterCollection.updateOne(
        { _id: 'product_sku' as any },
        { $setOnInsert: { seq: initialSeq } },
        { upsert: true },
      );
    }

    const res = await counterCollection.findOneAndUpdate(
      { _id: 'product_sku' as any },
      { $inc: { seq: 1 } },
      { upsert: true, returnDocument: 'after' },
    );

    const nextSeq = (res as any)?.seq || 1;
    return `SP${String(nextSeq).padStart(6, '0')}`;
  }

  /**
   * Sinh slug cơ bản từ text (dùng cho danh mục hoặc các tiện ích khác)
   */
  generateSlug(text: string): string {
    return (
      text
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/Đ/g, 'd')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'danh-muc'
    );
  }

  /**
   * TT-018: Sinh slug chuẩn SEO tiếng Việt không bị mất chữ, không dùng chuỗi ngẫu nhiên.
   * Nếu trùng lặp thì tự động thêm hậu tố số tăng dần (-1, -2...).
   */
  async generateUniqueSlug(name: string, excludeId?: string): Promise<string> {
    const baseSlug = name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'd')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');

    const base = baseSlug || 'san-pham';
    let slug = base;
    let counter = 1;
    while (true) {
      const query: Record<string, unknown> = { slug, isDeleted: false };
      if (excludeId) {
        query._id = { $ne: excludeId };
      }
      const existing = await this.productModel
        .findOne(query)
        .select('_id')
        .lean()
        .exec();
      if (!existing) {
        break;
      }
      slug = `${base}-${counter}`;
      counter++;
    }
    return slug;
  }

  private safeString(val: unknown): string {
    if (typeof val === 'string') return val.trim();
    if (typeof val === 'number' || typeof val === 'boolean') {
      return String(val).trim();
    }
    return '';
  }

  private extractCellValue(cell: unknown): string {
    if (cell === null || cell === undefined) return '';
    if (cell instanceof Date) return cell.toISOString().slice(0, 10);
    if (typeof cell === 'object') {
      const cellObj = cell as Record<string, unknown>;
      if (cellObj.text !== undefined) return this.safeString(cellObj.text);
      if (cellObj.result !== undefined) return this.safeString(cellObj.result);
      if (cellObj.richText && Array.isArray(cellObj.richText)) {
        return (cellObj.richText as Array<{ text?: unknown }>)
          .map((r) => (typeof r.text === 'string' ? r.text : ''))
          .join('')
          .trim();
      }
      if (cellObj.hyperlink !== undefined) {
        return this.safeString(cellObj.hyperlink);
      }
      if (cellObj.error !== undefined) return '';
      return '';
    }
    return this.safeString(cell);
  }

  /**
   * Bảo mật: Khử nguy cơ Formula Injection (CSV/Excel Formula Injection - CWE-1236)
   */
  public sanitizeCellValue(val: any): string {
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (/^[=+\-@|\t\r]/.test(trimmed)) {
        return `'${trimmed}`;
      }
      return trimmed;
    }
    if (val === null || val === undefined) return '';
    return String(val).trim();
  }

  async create(
    dto: CreateProductDto,
    userId?: string,
  ): Promise<ProductDocument> {
    // ADMCAT-B8: Kiểm tra danh mục tồn tại
    if (
      dto.category &&
      this.categoryModel &&
      (typeof this.categoryModel.findById === 'function' ||
        typeof this.categoryModel.findOne === 'function')
    ) {
      let cat: any = null;
      if (typeof this.categoryModel.findById === 'function') {
        const q = this.categoryModel.findById(dto.category);
        cat = typeof q?.exec === 'function' ? await q.exec() : await q;
      } else if (typeof this.categoryModel.findOne === 'function') {
        const q = this.categoryModel.findOne({ _id: dto.category });
        cat =
          typeof q?.exec === 'function'
            ? await q.exec()
            : typeof q?.lean === 'function'
              ? await q.lean()
              : await q;
      }
      if (cat === null || cat === undefined) {
        throw new BadRequestException('Danh mục không tồn tại');
      }
    }

    // TT-011: Kiểm tra giá bán và giá khuyến mãi
    if (dto.price < 0) {
      throw new BadRequestException('Giá sản phẩm không được âm');
    }
    if (dto.discountPrice !== undefined && dto.discountPrice > 0) {
      if (dto.discountPrice > dto.price) {
        throw new BadRequestException(
          'Giá khuyến mãi không được lớn hơn giá bán gốc',
        );
      }
    }

    // TT-009: Xử lý mã SKU (tự sinh SP000001 nếu không nhập, hoặc validate tính duy nhất)
    let sku = (dto.sku || '').trim().toUpperCase();
    if (sku) {
      const existingSku = await this.productModel
        .findOne({ sku, isDeleted: false })
        .select('_id')
        .lean()
        .exec();
      if (existingSku) {
        throw new BadRequestException(
          `Mã SKU "${sku}" đã tồn tại trên hệ thống`,
        );
      }
    } else {
      sku = await this.generateNextSku();
    }

    // TT-018: Sinh slug chuẩn SEO tiếng Việt
    const slug = dto.slug
      ? dto.slug.trim().toLowerCase()
      : await this.generateUniqueSlug(dto.name);

    const product = new this.productModel({
      ...dto,
      sku,
      slug,
      unit: dto.unit || 'cái',
      productType: dto.productType || 'BOOK',
    });
    const savedProduct = await product.save();

    // Automatically create inventory entry - BE-04: Do not swallow core inventory errors
    try {
      const currentStock = savedProduct.stock || 0;
      let status = InventoryStatus.IN_STOCK;
      if (currentStock <= 0) {
        status = InventoryStatus.OUT_OF_STOCK;
      } else if (currentStock <= 10) {
        status = InventoryStatus.LOW_STOCK;
      }

      await this.inventoryModel.create({
        product: savedProduct._id,
        currentStock,
        minStock: 10,
        maxStock: 1000,
        status,
        lastUpdated: new Date(),
      });

      // TT-007: Ghi nhận lịch sử tồn đầu kỳ nếu sản phẩm có số lượng ban đầu
      if (currentStock > 0 && this.transactionModel) {
        await this.transactionModel.create({
          product: savedProduct._id,
          type: InventoryTransactionType.OPENING_BALANCE,
          quantity: currentStock,
          change: currentStock,
          stockBefore: 0,
          stockAfter: currentStock,
          note: 'Tồn kho ban đầu khi tạo sản phẩm',
          createdBy:
            userId && Types.ObjectId.isValid(userId)
              ? new Types.ObjectId(userId)
              : undefined,
        });
      }
    } catch (err) {
      this.logger.error(
        'Failed to auto-create inventory for new product:',
        err,
      );
      await this.productModel.deleteOne({ _id: savedProduct._id }).exec();
      throw new BadRequestException(
        'Không thể khởi tạo bản ghi dữ liệu kho cho sản phẩm mới',
      );
    }

    return savedProduct;
  }

  /**
   * SEC-016: `viewer` mặc định là khách vãng lai — bị ép status=ACTIVE, bỏ qua
   * query.status. Chỉ ADMIN/SUPER_ADMIN/STAFF mới được lọc theo status tuỳ ý.
   */
  async findAll(
    query: ProductQueryDto,
    viewer?: ProductViewer,
  ): Promise<PaginatedResult<ProductDocument>> {
    const {
      page = 1,
      category,
      brand,
      author,
      publisher,
      isbn,
      subOption,
      minPrice,
      maxPrice,
      status,
      sort,
      sortBy,
      q,
      discounted,
      minRating,
      inStock,
      isFlashSale,
    } = query;
    // SEC-012: limit=0 / NaN / âm không bao giờ có nghĩa là "không giới hạn".
    const limit = clampLimit(query.limit, 10);
    const filter: Record<string, unknown> = { isDeleted: false };

    if (isStaffViewer(viewer)) {
      if (status) filter.status = status;
    } else {
      filter.status = ProductStatus.ACTIVE;
    }

    if (discounted === true || String(discounted) === 'true') {
      filter.discountPrice = { $gt: 0 };
    }

    if (isFlashSale === true || String(isFlashSale) === 'true') {
      filter.isFlashSale = true;
    }

    if (category) {
      try {
        let catObjId: Types.ObjectId | null = null;
        if (Types.ObjectId.isValid(category)) {
          catObjId = new Types.ObjectId(category);
        } else {
          const matchedBySlug = await this.categoryModel
            .findOne({ slug: category })
            .select('_id')
            .lean()
            .exec();
          if (matchedBySlug) {
            catObjId = matchedBySlug._id;
          }
        }

        if (catObjId) {
          // TT-010: Tìm toàn bộ ID danh mục con và cháu cấp sâu để hiển thị đủ sản phẩm.
          // Nạp phẳng {_id, parentId} trong 1 truy vấn rồi duyệt cây trong bộ nhớ (chống vòng lặp).
          const allCategoryLinks = await this.categoryModel
            .find({})
            .select('_id parentId')
            .lean<CategoryParentLink[]>()
            .exec();
          const categoryIds = collectDescendantCategoryIds(
            catObjId,
            allCategoryLinks,
          );
          filter.category = { $in: categoryIds };
        } else {
          filter.category = category;
        }
      } catch {
        filter.category = category;
      }
    }

    if (query.productType) {
      filter.productType = query.productType;
    }

    if (brand) {
      if (typeof brand === 'string' && brand.includes(',')) {
        filter.brand = { $in: brand.split(',').map((b) => b.trim()) };
      } else {
        filter.brand = brand;
      }
    }

    if (author) {
      if (typeof author === 'string' && author.includes(',')) {
        const authors = author.split(',').map((a) => a.trim());
        filter.author = { $in: authors };
      } else {
        const authorRegex = makeDiacriticRegex(author.trim().substring(0, 100));
        filter.author = { $regex: authorRegex, $options: 'i' };
      }
    }

    if (publisher) {
      if (typeof publisher === 'string' && publisher.includes(',')) {
        const publishers = publisher.split(',').map((p) => p.trim());
        filter.publisher = { $in: publishers };
      } else {
        const pubRegex = makeDiacriticRegex(publisher.trim().substring(0, 100));
        filter.publisher = { $regex: pubRegex, $options: 'i' };
      }
    }

    if (isbn) {
      const safeIsbn = isbn
        .trim()
        .substring(0, 50)
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.isbn = { $regex: safeIsbn, $options: 'i' };
    }

    if (subOption) {
      filter.subOptions = { $in: [subOption] };
    }

    if (minPrice !== undefined || maxPrice !== undefined) {
      const priceFilter: Record<string, number> = {};
      if (
        minPrice !== undefined &&
        minPrice !== null &&
        !isNaN(Number(minPrice))
      ) {
        priceFilter.$gte = Number(minPrice);
      }
      if (
        maxPrice !== undefined &&
        maxPrice !== null &&
        !isNaN(Number(maxPrice))
      ) {
        priceFilter.$lte = Number(maxPrice);
      }
      if (Object.keys(priceFilter).length > 0) {
        filter.price = priceFilter;
      }
    }

    if (minRating) {
      filter.rating = { $gte: Number(minRating) };
    }

    if (inStock !== undefined && inStock !== '') {
      const isInStock = inStock === true || String(inStock) === 'true';
      if (isInStock) {
        filter.stock = { $gt: 0 };
      } else {
        filter.stock = { $lte: 0 };
      }
    }

    if (query.barcode && query.barcode.trim()) {
      const bEscaped = query.barcode
        .trim()
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [
        { barcode: { $regex: bEscaped, $options: 'i' } },
        { 'unitConversions.barcode': { $regex: bEscaped, $options: 'i' } },
        { sku: { $regex: bEscaped, $options: 'i' } },
      ];
    } else if (q && q.trim()) {
      // ReDoS Prevention: Limit search query length to 100 characters
      const safeQ = q.trim().substring(0, 100);
      const regexPattern = makeDiacriticRegex(safeQ);
      const rawEscaped = safeQ.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

      filter.$or = [
        { name: { $regex: regexPattern, $options: 'i' } },
        { description: { $regex: regexPattern, $options: 'i' } },
        { sku: { $regex: rawEscaped, $options: 'i' } },
        { barcode: { $regex: rawEscaped, $options: 'i' } },
        { 'unitConversions.barcode': { $regex: rawEscaped, $options: 'i' } },
        { isbn: { $regex: rawEscaped, $options: 'i' } },
        { author: { $regex: regexPattern, $options: 'i' } },
        { publisher: { $regex: regexPattern, $options: 'i' } },
        { brand: { $regex: regexPattern, $options: 'i' } },
      ];
    }

    const sortChoice = sort || sortBy || 'newest';
    let sortObj: Record<string, 1 | -1> = { createdAt: -1 };
    switch (sortChoice) {
      case 'price_asc':
        sortObj = { price: 1 };
        break;
      case 'price_desc':
        sortObj = { price: -1 };
        break;
      case 'rating':
        sortObj = { rating: -1 };
        break;
      case 'best_selling':
        sortObj = { sold: -1 };
        break;
      case 'name_asc':
        sortObj = { name: 1 };
        break;
      case 'name_desc':
        sortObj = { name: -1 };
        break;
      case 'discount_desc':
        sortObj = { discountPrice: -1, price: -1 };
        break;
      case 'newest':
      default:
        sortObj = { createdAt: -1 };
        break;
    }

    const skip = (page - 1) * limit;
    const [data, total] = await Promise.all([
      this.productModel
        .find(filter as never)
        .populate({
          path: 'category',
          populate: { path: 'parentId', select: 'name slug' },
        })
        .sort(sortObj as never)
        .skip(skip)
        .limit(limit)
        .lean<ProductDocument[]>()
        .exec(),
      this.productModel.countDocuments(filter as never).exec(),
    ]);

    return paginate(this.withLeanDefaults(data), total, page, limit);
  }

  async findById(id: string): Promise<ProductDocument> {
    let product: ProductDocument | null = null;
    if (Types.ObjectId.isValid(id)) {
      product = await this.productModel
        .findById(id)
        .populate('category')
        .exec();
    } else {
      product = await this.productModel
        .findOne({ slug: id, isDeleted: false })
        .populate('category')
        .exec();
    }
    if (!product || product.isDeleted) {
      throw new NotFoundException('Sản phẩm không tồn tại hoặc đã bị xóa');
    }
    return product;
  }

  /**
   * SEC-016: Chi tiết sản phẩm cho API công khai — khách chỉ thấy sản phẩm ACTIVE
   * (sản phẩm INACTIVE/OUT_OF_STOCK trả 404). Nhân sự nội bộ xem được mọi trạng thái.
   * `findById` giữ nguyên cho các module nội bộ (checkout, landing page...).
   */
  async findByIdForViewer(
    id: string,
    viewer?: ProductViewer,
  ): Promise<ProductDocument> {
    const product = await this.findById(id);
    if (!isStaffViewer(viewer) && product.status !== ProductStatus.ACTIVE) {
      throw new NotFoundException('Sản phẩm không tồn tại hoặc đã bị xóa');
    }
    return product;
  }

  async findBySlug(slug: string): Promise<ProductDocument> {
    const product = await this.productModel
      .findOne({ slug, isDeleted: false, status: ProductStatus.ACTIVE })
      .populate('category')
      .exec();
    if (!product) {
      throw new NotFoundException(
        'Sản phẩm không tồn tại hoặc đã ngừng kinh doanh',
      );
    }
    return product;
  }

  async findByIds(ids: string[]): Promise<ProductDocument[]> {
    const validIds = [
      ...new Set(ids.filter((id) => Types.ObjectId.isValid(id))),
    ];
    if (validIds.length === 0) {
      return [];
    }
    const objectIds = validIds.map((id) => new Types.ObjectId(id));
    return this.productModel
      .find({ _id: { $in: objectIds }, isDeleted: false })
      .populate('category', 'name')
      .exec();
  }

  async getRelated(
    id: string,
    rawLimit: unknown = 8,
  ): Promise<ProductDocument[]> {
    const limit = clampLimit(rawLimit, 8, 100); // SEC-012
    let currentProduct: ProductDocument | null = null;
    if (Types.ObjectId.isValid(id)) {
      currentProduct = await this.productModel.findById(id).exec();
    }
    if (!currentProduct) {
      currentProduct = await this.productModel.findOne({ slug: id }).exec();
    }
    if (!currentProduct) {
      return [];
    }

    const conditions: Array<Record<string, unknown>> = [];
    if (currentProduct.category) {
      const catObj =
        typeof currentProduct.category === 'object' &&
        currentProduct.category !== null
          ? (currentProduct.category as unknown as Record<string, unknown>)
          : null;
      const catId = catObj?._id ? catObj._id : currentProduct.category;
      conditions.push({ category: catId });
    }
    if (currentProduct.author && currentProduct.author.trim()) {
      conditions.push({ author: currentProduct.author });
    }
    if (currentProduct.publisher && currentProduct.publisher.trim()) {
      conditions.push({ publisher: currentProduct.publisher });
    }
    if (
      currentProduct.brand &&
      currentProduct.brand.trim() &&
      currentProduct.brand !== 'Khác' &&
      currentProduct.brand !== 'Chưa rõ'
    ) {
      conditions.push({ brand: currentProduct.brand });
    }

    const query: Record<string, unknown> = {
      _id: { $ne: currentProduct._id },
      isDeleted: false,
      status: ProductStatus.ACTIVE,
    };

    if (conditions.length > 0) {
      query.$or = conditions;
    }

    let related = await this.productModel
      .find(query as never)
      .populate('category')
      .sort({ rating: -1, sold: -1, createdAt: -1 })
      .limit(limit)
      .lean<ProductDocument[]>()
      .exec();

    // Fallback if no matching related items found
    if (related.length === 0) {
      related = await this.productModel
        .find({
          _id: { $ne: currentProduct._id },
          isDeleted: false,
          status: ProductStatus.ACTIVE,
        })
        .populate('category')
        .sort({ rating: -1, sold: -1, createdAt: -1 })
        .limit(limit)
        .lean<ProductDocument[]>()
        .exec();
    }

    return this.withLeanDefaults(related);
  }

  async update(id: string, dto: UpdateProductDto): Promise<ProductDocument> {
    const existing = await this.productModel.findById(id).exec();
    if (!existing) throw new NotFoundException('Product not found');

    // ADMCAT-B8: Kiểm tra danh mục tồn tại
    if (
      dto.category &&
      this.categoryModel &&
      (typeof this.categoryModel.findById === 'function' ||
        typeof this.categoryModel.findOne === 'function')
    ) {
      let cat: any = null;
      if (typeof this.categoryModel.findById === 'function') {
        const q = this.categoryModel.findById(dto.category);
        cat = typeof q?.exec === 'function' ? await q.exec() : await q;
      } else if (typeof this.categoryModel.findOne === 'function') {
        const q = this.categoryModel.findOne({ _id: dto.category });
        cat =
          typeof q?.exec === 'function'
            ? await q.exec()
            : typeof q?.lean === 'function'
              ? await q.lean()
              : await q;
      }
      if (cat === null || cat === undefined) {
        throw new BadRequestException('Danh mục không tồn tại');
      }
    }

    // TT-011: Kiểm tra giá bán và giá khuyến mãi
    const effectivePrice = dto.price !== undefined ? dto.price : existing.price;
    const effectiveDiscountPrice =
      dto.discountPrice !== undefined
        ? dto.discountPrice
        : existing.discountPrice;
    if (effectivePrice < 0) {
      throw new BadRequestException('Giá sản phẩm không được âm');
    }
    if (effectiveDiscountPrice < 0) {
      throw new BadRequestException('Giá khuyến mãi không được âm');
    }
    if (effectiveDiscountPrice > 0 && effectiveDiscountPrice > effectivePrice) {
      throw new BadRequestException(
        'Giá khuyến mãi không được lớn hơn giá gốc',
      );
    }

    // TT-009: Nếu đổi SKU, kiểm tra tính duy nhất
    if (dto.sku && dto.sku.trim().toUpperCase() !== existing.sku) {
      const newSku = dto.sku.trim().toUpperCase();
      const duplicateSku = await this.productModel
        .findOne({ sku: newSku, _id: { $ne: id }, isDeleted: false })
        .select('_id')
        .lean()
        .exec();
      if (duplicateSku) {
        throw new BadRequestException(
          `Mã SKU "${newSku}" đã tồn tại trên hệ thống`,
        );
      }
      dto.sku = newSku;
    }

    // TT-018: Cập nhật slug chuẩn SEO nếu đổi tên và không truyền slug thủ công
    if (dto.name && !dto.slug && dto.name !== existing.name) {
      dto.slug = await this.generateUniqueSlug(dto.name, id);
    }

    // BE-04: Disallow modifying stock directly via generic product update.
    // All stock adjustments must go through InventoryService with actor and reason.
    const cleanDto = { ...dto };
    if ('stock' in cleanDto) {
      delete (cleanDto as any).stock;
    }

    const product = await this.productModel
      .findByIdAndUpdate(id, cleanDto, { returnDocument: 'after' })
      .populate('category')
      .exec();
    if (!product) throw new NotFoundException('Product not found');
    return product;
  }

  async softDelete(id: string): Promise<void> {
    const result = await this.productModel
      .findByIdAndUpdate(id, { isDeleted: true })
      .exec();
    if (!result) throw new NotFoundException('Product not found');
  }

  async getFeatured(): Promise<ProductDocument[]> {
    const products = await this.productModel
      .find({
        isFeatured: true,
        isDeleted: false,
        status: ProductStatus.ACTIVE,
      })
      .populate('category')
      .limit(12)
      .lean<ProductDocument[]>()
      .exec();
    return this.withLeanDefaults(products);
  }

  async search(q: string): Promise<ProductDocument[]> {
    if (!q || !q.trim()) return [];
    const safeQ = q.trim().substring(0, 100);
    const regexPattern = makeDiacriticRegex(safeQ);
    const rawEscaped = safeQ.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    const products = await this.productModel
      .find({
        isDeleted: false,
        status: ProductStatus.ACTIVE,
        $or: [
          { name: { $regex: regexPattern, $options: 'i' } },
          { description: { $regex: regexPattern, $options: 'i' } },
          { sku: { $regex: rawEscaped, $options: 'i' } },
          { barcode: { $regex: rawEscaped, $options: 'i' } },
          { 'unitConversions.barcode': { $regex: rawEscaped, $options: 'i' } },
          { isbn: { $regex: rawEscaped, $options: 'i' } },
          { author: { $regex: regexPattern, $options: 'i' } },
          { publisher: { $regex: regexPattern, $options: 'i' } },
          { brand: { $regex: regexPattern, $options: 'i' } },
        ],
      })
      .populate('category')
      .limit(20)
      .lean<ProductDocument[]>()
      .exec();
    return this.withLeanDefaults(products);
  }

  async getSuggestions(
    q: string,
    rawLimit: unknown = 6,
  ): Promise<{
    keywords: string[];
    categories: any[];
    products: ProductDocument[];
  }> {
    const limit = clampLimit(rawLimit, 6, 50); // SEC-012
    if (!q || !q.trim()) {
      return { keywords: [], categories: [], products: [] };
    }

    const safeQ = q.trim().substring(0, 100);
    const regexPattern = makeDiacriticRegex(safeQ);
    const rawEscaped = safeQ.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    const [matchedCategories, matchedProducts] = await Promise.all([
      this.categoryModel
        .find({
          name: { $regex: regexPattern, $options: 'i' },
          status: true,
        })
        .select('_id name slug')
        .limit(4)
        .exec(),
      this.productModel
        .find({
          isDeleted: false,
          status: ProductStatus.ACTIVE,
          $or: [
            { name: { $regex: regexPattern, $options: 'i' } },
            { sku: { $regex: rawEscaped, $options: 'i' } },
            { isbn: { $regex: rawEscaped, $options: 'i' } },
            { author: { $regex: regexPattern, $options: 'i' } },
            { brand: { $regex: regexPattern, $options: 'i' } },
          ],
        })
        .populate('category', 'name slug')
        .limit(limit)
        .exec(),
    ]);

    // Extract keyword recommendations
    const keywordSet = new Set<string>();
    for (const p of matchedProducts) {
      if (p.name) keywordSet.add(p.name);
      if (p.author) keywordSet.add(p.author);
      if (p.brand) keywordSet.add(p.brand);
    }
    for (const c of matchedCategories) {
      if (c.name) keywordSet.add(c.name);
    }

    const keywords = Array.from(keywordSet).slice(0, 6);

    return {
      keywords,
      categories: matchedCategories,
      products: matchedProducts,
    };
  }

  async getBestSelling(rawLimit: unknown = 10): Promise<ProductDocument[]> {
    const limit = clampLimit(rawLimit, 10, 100); // SEC-012
    const products = await this.productModel
      .find({ isDeleted: false, status: ProductStatus.ACTIVE })
      .sort({ sold: -1 })
      .limit(limit)
      .populate('category')
      .lean<ProductDocument[]>()
      .exec();
    return this.withLeanDefaults(products);
  }

  async getDiscounted(rawLimit: unknown = 10): Promise<ProductDocument[]> {
    const limit = clampLimit(rawLimit, 10, 100); // SEC-012
    const products = await this.productModel
      .find({
        isDeleted: false,
        status: ProductStatus.ACTIVE,
        discountPrice: { $gt: 0 },
      })
      .sort({ createdAt: -1 })
      .limit(limit)
      .populate('category')
      .lean<ProductDocument[]>()
      .exec();
    return this.withLeanDefaults(products);
  }

  async getNew(rawLimit: unknown = 10): Promise<ProductDocument[]> {
    const limit = clampLimit(rawLimit, 10, 100); // SEC-012
    const products = await this.productModel
      .find({ isDeleted: false, status: ProductStatus.ACTIVE })
      .sort({ createdAt: -1 })
      .limit(limit)
      .populate('category')
      .lean<ProductDocument[]>()
      .exec();
    return this.withLeanDefaults(products);
  }

  async count(): Promise<number> {
    return this.productModel.countDocuments({ isDeleted: false }).exec();
  }

  async updateStock(
    id: string,
    quantity: number,
    session?: ClientSession,
  ): Promise<void> {
    const updated = await this.productModel
      .findByIdAndUpdate(
        id,
        { $inc: { stock: quantity } },
        { returnDocument: 'after', ...(session ? { session } : {}) },
      )
      .exec();
    if (updated) {
      const oldStock = updated.stock - quantity;

      // TT-008: Lấy minStock thực tế cấu hình trong kho thay vì hardcode 10
      let minStock = 10;
      const invQuery = this.inventoryModel.findOne({ product: id });
      if (session) invQuery.session(session);
      const inv = await invQuery.exec();
      if (inv && typeof inv.minStock === 'number') {
        minStock = inv.minStock;
      }

      let status = InventoryStatus.IN_STOCK;
      if (updated.stock <= 0) {
        status = InventoryStatus.OUT_OF_STOCK;
      } else if (updated.stock <= minStock) {
        status = InventoryStatus.LOW_STOCK;
      }

      // TT-002: Đồng bộ Inventory không nuốt lỗi để transaction rollback nếu thất bại
      await this.inventoryModel
        .findOneAndUpdate(
          { product: id },
          { currentStock: updated.stock, status, lastUpdated: new Date() },
          { upsert: true, ...(session ? { session } : {}) },
        )
        .exec();

      // Trigger back-in-stock alerts if stock transitioned from <= 0 to > 0
      if (oldStock <= 0 && updated.stock > 0) {
        this.checkAndTriggerStockAlerts(id, updated.stock).catch((err) =>
          this.logger.error('Failed to trigger stock alerts:', err),
        );
      }
    }
  }

  async setStock(
    id: string,
    quantity: number,
    session?: ClientSession,
  ): Promise<void> {
    const productBeforeQuery = this.productModel.findById(id);
    if (session) productBeforeQuery.session(session);
    const productBefore = await productBeforeQuery.exec();
    const oldStock = productBefore?.stock || 0;

    const updated = await this.productModel
      .findByIdAndUpdate(
        id,
        { stock: quantity },
        { returnDocument: 'after', ...(session ? { session } : {}) },
      )
      .exec();
    if (updated) {
      // TT-008: Lấy minStock thực tế cấu hình trong kho thay vì hardcode 10
      let minStock = 10;
      const invQuery = this.inventoryModel.findOne({ product: id });
      if (session) invQuery.session(session);
      const inv = await invQuery.exec();
      if (inv && typeof inv.minStock === 'number') {
        minStock = inv.minStock;
      }

      let status = InventoryStatus.IN_STOCK;
      if (updated.stock <= 0) {
        status = InventoryStatus.OUT_OF_STOCK;
      } else if (updated.stock <= minStock) {
        status = InventoryStatus.LOW_STOCK;
      }

      // TT-002: Đồng bộ Inventory không nuốt lỗi
      await this.inventoryModel
        .findOneAndUpdate(
          { product: id },
          { currentStock: updated.stock, status, lastUpdated: new Date() },
          { upsert: true, ...(session ? { session } : {}) },
        )
        .exec();

      // Trigger back-in-stock alerts if stock transitioned from <= 0 to > 0
      if (oldStock <= 0 && updated.stock > 0) {
        this.checkAndTriggerStockAlerts(id, updated.stock).catch((err) =>
          this.logger.error('Failed to trigger stock alerts:', err),
        );
      }
    }
  }

  // FIX-C04: Safe stock deduction with atomic check
  async deductStock(
    id: string,
    quantity: number,
    session?: ClientSession,
  ): Promise<void> {
    const updated = await this.productModel
      .findOneAndUpdate(
        { _id: id, stock: { $gte: quantity } },
        { $inc: { stock: -quantity } },
        { returnDocument: 'after', ...(session ? { session } : {}) },
      )
      .exec();
    if (!updated) {
      throw new BadRequestException(
        `Không đủ tồn kho cho sản phẩm (ID: ${id})`,
      );
    }

    // TT-008: Lấy minStock thực tế cấu hình trong kho thay vì hardcode 10
    let minStock = 10;
    const invQuery = this.inventoryModel.findOne({ product: id });
    if (session) invQuery.session(session);
    const inv = await invQuery.exec();
    if (inv && typeof inv.minStock === 'number') {
      minStock = inv.minStock;
    }

    let status = InventoryStatus.IN_STOCK;
    if (updated.stock <= 0) {
      status = InventoryStatus.OUT_OF_STOCK;
    } else if (updated.stock <= minStock) {
      status = InventoryStatus.LOW_STOCK;
    }

    // TT-002: Đồng bộ Inventory không nuốt lỗi
    await this.inventoryModel
      .findOneAndUpdate(
        { product: id },
        { currentStock: updated.stock, status, lastUpdated: new Date() },
        { upsert: true, ...(session ? { session } : {}) },
      )
      .exec();
  }

  async incrementSold(
    id: string,
    quantity: number,
    session?: ClientSession,
  ): Promise<void> {
    await this.productModel
      .findByIdAndUpdate(
        id,
        { $inc: { sold: quantity } },
        session ? { session } : {},
      )
      .exec();
  }

  async getReviews(productId: string): Promise<any[]> {
    return this.reviewsService.findByProduct(productId);
  }

  async addReview(
    productId: string,
    userId: string,
    userName: string,
    dto: CreateReviewDto,
  ): Promise<unknown> {
    return this.reviewsService.create(productId, userId, userName, dto);
  }

  async updateReview(
    productId: string,
    reviewId: string,
    userId: string,
    dto: UpdateReviewDto,
  ): Promise<unknown> {
    return this.reviewsService.update(productId, reviewId, userId, dto);
  }

  async deleteReview(
    productId: string,
    reviewId: string,
    userId: string,
    userRole: string,
  ): Promise<unknown> {
    return this.reviewsService.delete(productId, reviewId, userId, userRole);
  }

  async subscribeToStockAlert(
    productId: string,
    email: string,
    userId?: string,
  ): Promise<boolean> {
    const product = await this.productModel.findById(productId).exec();
    if (!product) throw new NotFoundException('Sản phẩm không tồn tại');

    // Check if subscription already exists
    const existing = await this.stockAlertModel
      .findOne({
        product: new Types.ObjectId(productId),
        email: email.toLowerCase().trim(),
      })
      .exec();

    if (existing) {
      return true; // Already subscribed
    }

    await this.stockAlertModel.create({
      product: new Types.ObjectId(productId),
      email: email.toLowerCase().trim(),
      user: userId ? new Types.ObjectId(userId) : undefined,
    });

    return true;
  }

  async checkAndTriggerStockAlerts(
    productId: string,
    newStock: number,
  ): Promise<void> {
    if (newStock <= 0) return;
    if (
      !this.stockAlertModel ||
      typeof this.stockAlertModel.find !== 'function'
    ) {
      return;
    }

    // Fetch all alerts for this product
    const alerts = await this.stockAlertModel
      .find({ product: new Types.ObjectId(productId) })
      .exec();
    if (alerts.length === 0) return;

    const product = await this.productModel.findById(productId).exec();
    if (!product) return;

    this.logger.log(
      `🔔 Triggering back-in-stock alerts for "${product.name}" to ${alerts.length} subscribers`,
    );

    // Trigger emails async
    for (const alert of alerts) {
      const subject = `[Có hàng trở lại] Sản phẩm "${product.name}" đã có hàng!`;
      const html = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; background-color: #ffffff;">
          <h2 style="color: #dc2626; text-align: center; border-bottom: 2px solid #dc2626; padding-bottom: 10px; margin-bottom: 20px;">SẢN PHẨM CÓ HÀNG TRỞ LẠI</h2>
          <p>Xin chào,</p>
          <p>Sản phẩm mà bạn đang quan tâm: <strong>"${product.name}"</strong> hiện đã có hàng trở lại tại <strong>Trường Thành Bookstore</strong>!</p>
          
          <div style="text-align: center; margin: 30px 0;">
             <a href="${this.configService.get('FRONTEND_URL') || 'http://localhost:5173'}/products/${product._id.toString()}"
               style="background-color: #dc2626; color: #ffffff; padding: 12px 25px; text-decoration: none; border-radius: 8px; font-weight: bold; display: inline-block;">
              Mua Ngay
            </a>
          </div>

          <p style="color: #64748b; font-size: 12px; text-align: center; border-top: 1px solid #e2e8f0; padding-top: 15px; margin-top: 30px;">
            Cảm ơn bạn đã quan tâm đến Trường Thành Bookstore.<br>
            Hotline: 0982938316
          </p>
        </div>
      `;

      this.emailService.sendMail(alert.email, subject, html).catch((err) => {
        this.logger.error(
          `Failed to send stock alert email to ${alert.email}:`,
          err,
        );
      });
    }

    // Clear alerts
    await this.stockAlertModel
      .deleteMany({ product: new Types.ObjectId(productId) })
      .exec();
  }

  /**
   * 1. Tạo file Excel mẫu (.xlsx) đa sheet chuẩn cho Admin nhập sản phẩm
   */
  async generateImportTemplate(): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Trường Thành Bookstore';
    workbook.lastModifiedBy = 'Trường Thành Bookstore Admin';
    workbook.created = new Date();

    // ====== SHEET 1: DANH SÁCH SẢN PHẨM (MẪU) ======
    const sheet = workbook.addWorksheet('DanhSachSanPham', {
      views: [{ showGridLines: true }],
    });

    sheet.columns = [
      { header: 'Tên sản phẩm (*)', key: 'name', width: 36 },
      { header: 'Mã SKU (*)', key: 'sku', width: 22 },
      { header: 'Tên danh mục (*)', key: 'category', width: 25 },
      { header: 'Giá bán (*)', key: 'price', width: 18 },
      { header: 'Giá khuyến mãi', key: 'discountPrice', width: 18 },
      { header: 'Số lượng kho', key: 'stock', width: 15 },
      { header: 'Đơn vị tính', key: 'unit', width: 14 },
      { header: 'Thương hiệu / Tác giả', key: 'brand', width: 24 },
      { header: 'Trạng thái (Đang bán / Ngừng bán)', key: 'status', width: 26 },
      { header: 'Nổi bật (Có / Không)', key: 'isFeatured', width: 20 },
      { header: 'Link hình ảnh', key: 'images', width: 40 },
      { header: 'Mô tả sản phẩm', key: 'description', width: 45 },
    ];

    // Định dạng Text (@) cho các cột mã/chữ và Number cho cột giá/tồn
    sheet.getColumn('name').numFmt = '@';
    sheet.getColumn('sku').numFmt = '@';
    sheet.getColumn('category').numFmt = '@';
    sheet.getColumn('price').numFmt = '#,##0';
    sheet.getColumn('discountPrice').numFmt = '#,##0';
    sheet.getColumn('stock').numFmt = '#,##0';
    sheet.getColumn('unit').numFmt = '@';
    sheet.getColumn('brand').numFmt = '@';
    sheet.getColumn('status').numFmt = '@';
    sheet.getColumn('isFeatured').numFmt = '@';
    sheet.getColumn('images').numFmt = '@';
    sheet.getColumn('description').numFmt = '@';

    // Định dạng Header Sheet 1
    const headerRow = sheet.getRow(1);
    headerRow.height = 32;
    headerRow.eachCell((cell) => {
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFDC2626' }, // Màu đỏ Trường Thành Bookstore
      };
      cell.font = {
        name: 'Segoe UI',
        bold: true,
        color: { argb: 'FFFFFFFF' },
        size: 11,
      };
      cell.alignment = {
        vertical: 'middle',
        horizontal: 'center',
        wrapText: true,
      };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        bottom: { style: 'medium', color: { argb: 'FF991B1B' } },
        right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      };
    });

    // Lấy danh mục đầu tiên thực tế từ database để làm mẫu chuẩn xác
    const firstCat = await this.categoryModel.findOne({ status: true }).lean();
    const sampleCategoryName = firstCat ? firstCat.name : 'Văn phòng phẩm';

    // Dòng dữ liệu mẫu để đưa sang Sheet 3 (Hướng dẫn sử dụng), KHÔNG thêm vào Sheet 1
    // để tránh nhân viên nhập nhầm dòng mẫu vào kho thực tế
    const sampleRows = [
      {
        name: 'Bút bi Thiên Long TL-027 (Mực Xanh)',
        sku: 'TL-027-BLUE',
        category: sampleCategoryName,
        price: 5000,
        discountPrice: 4500,
        stock: 200,
        unit: 'cây',
        brand: 'Thiên Long',
        status: 'Đang bán',
        isFeatured: 'Có',
        images:
          'https://res.cloudinary.com/truongthanh/image/upload/sample_but_tl027.jpg',
        description:
          'Bút bi đầu bấm 0.5mm êm trơn, mực đậm rõ nét, thích hợp học sinh và văn phòng.',
      },
      {
        name: 'Sách Đắc Nhân Tâm (Khổ Lớn - Bìa Mềm)',
        sku: 'SACH-DNT-01',
        category: sampleCategoryName,
        price: 86000,
        discountPrice: 68000,
        stock: 50,
        unit: 'cuốn',
        brand: 'NXB First News',
        status: 'Đang bán',
        isFeatured: 'Có',
        images: '',
        description:
          'Cuốn sách nghệ thuật ứng xử kinh điển được hàng triệu độc giả yêu thích.',
      },
    ];

    // ====== SHEET 2: DANH MỤC CÓ SẴN TRONG CƠ SỞ DỮ LIỆU ======
    const catSheet = workbook.addWorksheet('DanhSachDanhMuc', {
      views: [{ showGridLines: true }],
    });

    catSheet.columns = [
      { header: 'STT', key: 'stt', width: 8 },
      { header: 'Tên danh mục', key: 'name', width: 32 },
      { header: 'Mã định danh (Slug)', key: 'slug', width: 28 },
      { header: 'Mô tả danh mục', key: 'description', width: 45 },
    ];

    const catHeaderRow = catSheet.getRow(1);
    catHeaderRow.height = 30;
    catHeaderRow.eachCell((cell) => {
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF2563EB' }, // Màu xanh dương
      };
      cell.font = {
        name: 'Segoe UI',
        bold: true,
        color: { argb: 'FFFFFFFF' },
        size: 11,
      };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
    });

    const categories = await this.categoryModel.find().sort({ name: 1 }).lean();
    categories.forEach((cat, idx) => {
      const row = catSheet.addRow({
        stt: idx + 1,
        name: cat.name,
        slug: cat.slug || '',
        description: cat.description || '',
      });
      row.height = 22;
      row.eachCell((cell) => {
        cell.alignment = { vertical: 'middle' };
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        };
      });
    });

    // ====== SHEET 3: HƯỚNG DẪN SỬ DỤNG VÀ QUY TẮC NHẬP LIỆU ======
    const guideSheet = workbook.addWorksheet('HuongDanSuDung', {
      views: [{ showGridLines: true }],
    });

    guideSheet.columns = [
      { header: 'Cột thông tin', key: 'column', width: 28 },
      { header: 'Bắt buộc', key: 'required', width: 14 },
      { header: 'Định dạng dữ liệu', key: 'type', width: 22 },
      { header: 'Quy tắc & Ghi chú quan trọng', key: 'rule', width: 65 },
    ];

    const guideHeaderRow = guideSheet.getRow(1);
    guideHeaderRow.height = 30;
    guideHeaderRow.eachCell((cell) => {
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF475569' }, // Màu Slate
      };
      cell.font = {
        name: 'Segoe UI',
        bold: true,
        color: { argb: 'FFFFFFFF' },
        size: 11,
      };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
    });

    const guideRows = [
      {
        column: 'Tên sản phẩm (*)',
        required: 'BẮT BUỘC',
        type: 'Văn bản (Text)',
        rule: 'Tên đầy đủ của sản phẩm. Không được để trống.',
      },
      {
        column: 'Mã SKU (*)',
        required: 'BẮT BUỘC',
        type: 'Mã duy nhất (Text)',
        rule: 'QUAN TRỌNG: Mã SKU là định danh duy nhất. Nếu SKU ĐÃ TỒN TẠI trong hệ thống, sản phẩm đó sẽ BỎ QUA / TỪ CHỐI tải lên để tránh ghi đè sai lệch dữ liệu kho.',
      },
      {
        column: 'Tên danh mục (*)',
        required: 'BẮT BUỘC',
        type: 'Văn bản (Text)',
        rule: 'Nên copy chính xác tên danh mục tại Sheet "DanhSachDanhMuc" để tự động liên kết chuẩn xác nhất.',
      },
      {
        column: 'Giá bán (*)',
        required: 'BẮT BUỘC',
        type: 'Số nguyên (VNĐ)',
        rule: 'Giá bán lẻ của sản phẩm (>= 0). Ví dụ: 50000',
      },
      {
        column: 'Giá khuyến mãi',
        required: 'Tùy chọn',
        type: 'Số nguyên (VNĐ)',
        rule: 'Giá sau khi giảm hoặc để 0 nếu không có giảm giá.',
      },
      {
        column: 'Số lượng kho',
        required: 'Tùy chọn',
        type: 'Số nguyên >= 0',
        rule: 'Số lượng tồn kho ban đầu (mặc định 0 nếu để trống). Hệ thống sẽ tự động cập nhật kho.',
      },
      {
        column: 'Đơn vị tính',
        required: 'Tùy chọn',
        type: 'Văn bản (Text)',
        rule: 'Ví dụ: cuốn, cái, cây, hộp, bộ, vỉ... (Mặc định: cái).',
      },
      {
        column: 'Thương hiệu / Tác giả',
        required: 'Tùy chọn',
        type: 'Văn bản (Text)',
        rule: 'Tên thương hiệu, nhà sản xuất hoặc tác giả sách.',
      },
      {
        column: 'Trạng thái',
        required: 'Tùy chọn',
        type: 'Đang bán / Ngừng bán',
        rule: 'Điền "Đang bán" hoặc "Ngừng bán" (Mặc định: Đang bán).',
      },
      {
        column: 'Nổi bật',
        required: 'Tùy chọn',
        type: 'Có / Không',
        rule: 'Điền "Có" nếu muốn ghim sản phẩm nổi bật ở trang chủ (Mặc định: Không).',
      },
      {
        column: 'Link hình ảnh',
        required: 'Tùy chọn',
        type: 'Đường dẫn URL',
        rule: 'Link ảnh trực tuyến (https://...). Nếu có nhiều ảnh, phân cách bằng dấu phẩy (,).',
      },
      {
        column: 'Mô tả sản phẩm',
        required: 'Tùy chọn',
        type: 'Văn bản (Text)',
        rule: 'Mô tả chi tiết, đặc điểm nổi bật hoặc thông số kỹ thuật của sản phẩm.',
      },
    ];

    guideRows.forEach((g) => {
      const row = guideSheet.addRow(g);
      row.height = 24;
      row.eachCell((cell) => {
        cell.alignment = { vertical: 'middle', wrapText: true };
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        };
      });
    });

    // Thêm phần ví dụ dữ liệu mẫu để nhân viên tham khảo (không đưa vào Sheet 1)
    guideSheet.addRow({});
    const exHeader = guideSheet.addRow({
      column: 'VÍ DỤ DỮ LIỆU MẪU (THAM KHẢO)',
      required: 'MÃ SKU',
      type: 'GIÁ BÁN',
      rule: 'THÔNG TIN BỔ SUNG',
    });
    exHeader.height = 26;
    exHeader.eachCell((cell) => {
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFCBD5E1' },
      };
      cell.font = { bold: true, name: 'Segoe UI', size: 10 };
      cell.alignment = { vertical: 'middle' };
    });

    sampleRows.forEach((item) => {
      const row = guideSheet.addRow({
        column: item.name,
        required: item.sku,
        type: `${item.price.toLocaleString('vi-VN')} đ`,
        rule: `Danh mục: ${item.category} | ĐVT: ${item.unit} | Tồn: ${item.stock} | Hãng: ${item.brand}`,
      });
      row.height = 22;
      row.eachCell((cell) => {
        cell.alignment = { vertical: 'middle', wrapText: true };
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        };
      });
    });

    const buffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(buffer);
  }

  /**
   * 2. Xuất toàn bộ danh sách sản phẩm hiện có ra file Excel (.xlsx)
   */
  async exportToExcel(): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Trường Thành Bookstore';
    workbook.lastModifiedBy = 'Trường Thành Bookstore Admin';
    workbook.created = new Date();

    const sheet = workbook.addWorksheet('DanhSachSanPham', {
      views: [{ showGridLines: true }],
    });

    sheet.columns = [
      { header: 'STT', key: 'stt', width: 8 },
      { header: 'Mã SKU', key: 'sku', width: 18 },
      { header: 'Tên sản phẩm', key: 'name', width: 36 },
      { header: 'Danh mục', key: 'category', width: 24 },
      { header: 'Giá bán (VNĐ)', key: 'price', width: 16 },
      { header: 'Giá KM (VNĐ)', key: 'discountPrice', width: 16 },
      { header: 'Tồn kho', key: 'stock', width: 14 },
      { header: 'Đã bán', key: 'sold', width: 12 },
      { header: 'Đơn vị', key: 'unit', width: 12 },
      { header: 'Thương hiệu', key: 'brand', width: 20 },
      { header: 'Trạng thái', key: 'status', width: 16 },
      { header: 'Nổi bật', key: 'isFeatured', width: 14 },
      { header: 'Link ảnh', key: 'images', width: 36 },
      { header: 'Ngày tạo', key: 'createdAt', width: 20 },
    ];

    // Header styling
    const headerRow = sheet.getRow(1);
    headerRow.height = 30;
    headerRow.eachCell((cell) => {
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFDC2626' },
      };
      cell.font = {
        name: 'Segoe UI',
        bold: true,
        color: { argb: 'FFFFFFFF' },
        size: 11,
      };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        bottom: { style: 'medium', color: { argb: 'FF991B1B' } },
        right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      };
    });

    const products = await this.productModel
      .find({ isDeleted: false })
      .populate('category')
      .sort({ createdAt: -1 })
      .lean();

    (products as unknown as LeanProductExportItem[]).forEach((prod, idx) => {
      const categoryName =
        prod.category && typeof prod.category === 'object'
          ? prod.category.name
          : 'Chưa phân loại';

      const statusText =
        prod.status === ProductStatus.ACTIVE ||
        prod.status === 'ACTIVE' ||
        prod.status === 'active'
          ? 'Đang bán'
          : 'Ngừng bán';

      const isFeaturedText = prod.isFeatured ? 'Có' : 'Không';
      const imagesText = Array.isArray(prod.images)
        ? prod.images.join(', ')
        : '';
      const createdDateText = prod.createdAt
        ? new Date(prod.createdAt).toLocaleString('vi-VN')
        : '';

      const row = sheet.addRow({
        stt: idx + 1,
        sku: this.sanitizeCellValue(prod.sku || ''),
        name: this.sanitizeCellValue(prod.name || ''),
        category: this.sanitizeCellValue(categoryName),
        price: prod.price || 0,
        discountPrice: prod.discountPrice || 0,
        stock: prod.stock || 0,
        sold: prod.sold || 0,
        unit: this.sanitizeCellValue(prod.unit || 'cái'),
        brand: this.sanitizeCellValue(prod.brand || ''),
        status: statusText,
        isFeatured: isFeaturedText,
        images: this.sanitizeCellValue(imagesText),
        createdAt: createdDateText,
      });

      row.height = 22;
      row.getCell('price').numFmt = '#,##0';
      row.getCell('discountPrice').numFmt = '#,##0';
      row.getCell('stock').numFmt = '#,##0';
      row.getCell('sold').numFmt = '#,##0';

      // Màu nền so le cho dễ nhìn
      if (idx % 2 === 1) {
        row.eachCell((cell) => {
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FFF8FAFC' },
          };
        });
      }

      row.eachCell((cell) => {
        cell.alignment = { vertical: 'middle' };
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        };
      });
    });

    const buffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(buffer);
  }

  /**
   * SEC-025: Mirror DataExchangeService.validateFileSafety (không import trực tiếp
   * để tránh phụ thuộc vòng giữa module products <-> data-exchange).
   * .xlsx là file zip nên buffer phải bắt đầu bằng "PK" + signature zip hợp lệ.
   */
  private validateImportFileSafety(buffer: Buffer, fileName?: string): void {
    if (!buffer || buffer.length === 0) {
      throw new BadRequestException('File tải lên không có nội dung');
    }
    if (buffer.length > PRODUCT_IMPORT_MAX_BYTES) {
      throw new BadRequestException(
        'File Excel vượt quá dung lượng tối đa 10MB',
      );
    }
    // Phát hiện file Excel nhị phân cũ (.xls - OLE2 BIFF8)
    if (buffer.length >= 2 && buffer[0] === 0xd0 && buffer[1] === 0xcf) {
      throw new BadRequestException(
        'Hệ thống chỉ hỗ trợ định dạng Excel chuẩn OpenXML (.xlsx). Vui lòng mở file .xls bằng Excel và Lưu dưới dạng (Save As) .xlsx rồi tải lên lại.',
      );
    }
    const isZip =
      buffer.length >= 4 &&
      buffer[0] === 0x50 &&
      buffer[1] === 0x4b &&
      (buffer[2] === 0x03 || buffer[2] === 0x05 || buffer[2] === 0x07) &&
      (buffer[3] === 0x04 || buffer[3] === 0x06 || buffer[3] === 0x08);
    if (!isZip) {
      throw new BadRequestException(
        'Định dạng file không phải file Excel .xlsx hợp lệ',
      );
    }
    if (
      fileName &&
      (fileName.includes('..') ||
        fileName.includes('/') ||
        fileName.includes('\\'))
    ) {
      throw new BadRequestException(
        'Tên file không hợp lệ hoặc chứa ký tự nguy hiểm',
      );
    }
  }

  /**
   * 3. Nhập sản phẩm từ file Excel (.xlsx), kiểm tra trùng lặp SKU & Tên,
   * từ chối tải lại những sản phẩm đã có và báo cáo thống kê chi tiết.
   */
  async importFromExcel(buffer: Buffer, userId?: string, fileName?: string) {
    // SEC-025: kiểm tra magic bytes / kích thước / tên file TRƯỚC khi nạp workbook.
    this.validateImportFileSafety(buffer, fileName);

    const workbook = new ExcelJS.Workbook();
    try {
      await workbook.xlsx.load(buffer as never);
    } catch {
      throw new BadRequestException(
        'Định dạng file Excel không hợp lệ hoặc file bị hỏng.',
      );
    }

    if (workbook.worksheets.length > 10) {
      throw new BadRequestException(
        'File Excel có quá nhiều sheet (tối đa 10 sheets)',
      );
    }

    const sheet =
      workbook.getWorksheet('DanhSachSanPham') ||
      workbook.getWorksheet('Du_Lieu') ||
      workbook.getWorksheet('SanPham') ||
      workbook.getWorksheet('Products') ||
      workbook.getWorksheet('Sheet1') ||
      workbook.worksheets.find((w) => {
        const norm = w.name
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]/g, '');
        return ![
          'huongdan',
          'huongdansudung',
          'huong_dan',
          'guide',
          'instructions',
          'readme',
          'danhsachdanhmuc',
        ].includes(norm);
      });

    if (!sheet) {
      throw new BadRequestException(
        'Không tìm thấy Sheet dữ liệu trong file Excel. Vui lòng đảm bảo file có Sheet "DanhSachSanPham" hoặc "Du_Lieu".',
      );
    }

    // SEC-025: giới hạn số dòng (đồng bộ với data-exchange) trước khi truy vấn DB / duyệt dòng.
    if (sheet.rowCount > PRODUCT_IMPORT_MAX_ROWS) {
      throw new BadRequestException(
        `File Excel vượt quá giới hạn tối đa ${PRODUCT_IMPORT_MAX_ROWS} dòng`,
      );
    }

    // Duyệt qua từng dòng trong Excel (bắt đầu từ dòng 2 vì dòng 1 là Tiêu đề)
    const rowCount = sheet.rowCount;
    if (rowCount < 2) {
      throw new BadRequestException(
        'File Excel không có dòng dữ liệu sản phẩm nào.',
      );
    }

    // 1. Kiểm tra và chặn file "Báo cáo danh sách sản phẩm" đưa vào màn hình Nhập
    const headerRow = sheet.getRow(1);
    const headerTexts: { col: number; text: string; raw: string }[] = [];
    const maxCols = Math.min(sheet.columnCount || 30, 50);
    for (let c = 1; c <= maxCols; c++) {
      const cellVal = this.extractCellValue(headerRow.getCell(c).value);
      if (cellVal) {
        headerTexts.push({
          col: c,
          raw: cellVal,
          text: cellVal.toLowerCase().trim(),
        });
      }
    }

    const normList = headerTexts.map((h) => h.text);
    const hasSoldCol = normList.some(
      (t) => t.includes('đã bán') || t.includes('da ban') || t === 'sold',
    );
    const hasSttCol = normList.some((t) => t === 'stt' || t.startsWith('stt '));
    const hasCreatedAtCol = normList.some(
      (t) =>
        t.includes('ngày tạo') ||
        t.includes('ngay tao') ||
        t === 'createdat' ||
        t === 'created_at',
    );

    if (hasSoldCol || (hasSttCol && hasCreatedAtCol)) {
      throw new BadRequestException(
        'File bạn vừa tải lên là "Báo cáo danh sách sản phẩm" (có cột Báo cáo như STT, Đã bán, Ngày tạo), không phải file mẫu nhập liệu. ' +
          'Vui lòng bấm nút "Tải file mẫu" trên giao diện để sử dụng đúng mẫu nhập sản phẩm (.xlsx).',
      );
    }

    // 2. Dynamic Column Mapping - Ánh xạ cột theo tiêu đề (chống nhầm thứ tự cột Tên và SKU)
    type ProductField =
      | 'name'
      | 'sku'
      | 'category'
      | 'price'
      | 'discountPrice'
      | 'stock'
      | 'unit'
      | 'brand'
      | 'status'
      | 'isFeatured'
      | 'images'
      | 'description';

    const normalizeHeader = (str: string): string => {
      return str
        .toLowerCase()
        .replace(/\(\*\)/g, '')
        .replace(/\(đang bán \/ ngừng bán\)/g, '')
        .replace(/\(có \/ không\)/g, '')
        .replace(/\(vnđ\)/g, '')
        .replace(/\(vnd\)/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    };

    const matchField = (clean: string): ProductField | null => {
      // 1. Category check first so "tên danh mục" is never matched as "tên sản phẩm"
      if (
        clean === 'danh mục' ||
        clean === 'tên danh mục' ||
        clean.includes('danh mục') ||
        clean === 'category' ||
        clean === 'nhóm sản phẩm'
      ) {
        return 'category';
      }
      // 2. SKU check
      if (
        clean === 'mã sku' ||
        clean === 'sku' ||
        clean === 'mã sản phẩm' ||
        clean === 'mã sp' ||
        clean.includes('sku') ||
        clean.includes('mã barcode')
      ) {
        return 'sku';
      }
      // 3. Name check
      if (
        clean === 'tên sản phẩm' ||
        clean === 'tên sp' ||
        clean === 'tên' ||
        clean === 'product name' ||
        clean === 'name' ||
        clean.startsWith('tên sản phẩm') ||
        clean.startsWith('tên sp')
      ) {
        return 'name';
      }
      // 4. Discount price before Price
      if (
        clean.includes('khuyến mãi') ||
        clean.includes('khuyen mai') ||
        clean.includes('giá km') ||
        clean.includes('giá giảm') ||
        clean.includes('discount')
      ) {
        return 'discountPrice';
      }
      // 5. Price
      if (
        clean === 'giá bán' ||
        clean === 'giá' ||
        clean === 'đơn giá' ||
        clean.includes('giá bán') ||
        clean === 'price'
      ) {
        return 'price';
      }
      // 6. Stock
      if (
        clean.includes('số lượng') ||
        clean.includes('tồn kho') ||
        clean.includes('kho') ||
        clean.includes('stock') ||
        clean === 'tồn'
      ) {
        return 'stock';
      }
      // 7. Unit
      if (
        clean === 'đơn vị tính' ||
        clean === 'đơn vị' ||
        clean === 'dvt' ||
        clean === 'unit'
      ) {
        return 'unit';
      }
      // 8. Brand / Author
      if (
        clean.includes('thương hiệu') ||
        clean.includes('tác giả') ||
        clean.includes('brand') ||
        clean.includes('author') ||
        clean.includes('nhà sản xuất')
      ) {
        return 'brand';
      }
      // 9. Status
      if (
        clean.includes('trạng thái') ||
        clean.includes('tình trạng') ||
        clean === 'status'
      ) {
        return 'status';
      }
      // 10. Featured
      if (clean.includes('nổi bật') || clean.includes('featured')) {
        return 'isFeatured';
      }
      // 11. Images
      if (
        clean.includes('hình ảnh') ||
        clean.includes('link ảnh') ||
        clean.includes('ảnh') ||
        clean.includes('images') ||
        clean.includes('image')
      ) {
        return 'images';
      }
      // 12. Description
      if (
        clean.includes('mô tả') ||
        clean.includes('description') ||
        clean.includes('chi tiết')
      ) {
        return 'description';
      }
      return null;
    };

    const colMap: Partial<Record<ProductField, number>> = {};
    for (const h of headerTexts) {
      const cleanHeader = normalizeHeader(h.text);
      const field = matchField(cleanHeader);
      if (field) {
        if (colMap[field] && colMap[field] !== h.col) {
          throw new BadRequestException(
            `Phát hiện cột trùng lặp trong file: Trường "${field}" xuất hiện ở cả cột ${colMap[field]} và cột ${h.col}.`,
          );
        }
        colMap[field] = h.col;
      }
    }

    const missingFields: string[] = [];
    if (!colMap.name) missingFields.push('Tên sản phẩm');
    if (!colMap.sku) missingFields.push('Mã SKU');
    if (!colMap.category) missingFields.push('Tên danh mục');
    if (!colMap.price) missingFields.push('Giá bán');

    if (missingFields.length > 0) {
      throw new BadRequestException(
        `File Excel thiếu các cột bắt buộc: ${missingFields.join(', ')}. Vui lòng kiểm tra lại dòng tiêu đề hoặc tải file mẫu chuẩn.`,
      );
    }

    const created: Array<{
      row: number;
      sku: string;
      name: string;
      category: string;
      price: number;
      stock: number;
    }> = [];

    const skipped: Array<{
      row: number;
      sku: string;
      name: string;
      reason: string;
    }> = [];

    const errors: Array<{
      row: number;
      sku?: string;
      name?: string;
      reason: string;
    }> = [];

    const seenInFile = new Set<string>();

    // Lấy toàn bộ sản phẩm hiện có trong CSDL (chưa bị xóa mềm) để kiểm tra trùng lặp
    const existingProducts = await this.productModel
      .find({ isDeleted: false }, { sku: 1, name: 1, slug: 1 })
      .lean();

    const existingSkuMap = new Map<string, { sku?: string; name?: string }>();
    for (const p of existingProducts) {
      if (p.sku) {
        existingSkuMap.set(p.sku.trim().toUpperCase(), p);
      }
    }

    // Lấy toàn bộ danh mục hiện có
    const existingCategories = await this.categoryModel.find().lean();

    for (let r = 2; r <= rowCount; r++) {
      const row = sheet.getRow(r);

      const name = this.sanitizeCellValue(
        this.extractCellValue(row.getCell(colMap.name!).value),
      );
      const sku = this.sanitizeCellValue(
        this.extractCellValue(row.getCell(colMap.sku!).value),
      );
      const categoryName = this.sanitizeCellValue(
        this.extractCellValue(row.getCell(colMap.category!).value),
      );
      const priceRaw = this.extractCellValue(row.getCell(colMap.price!).value);
      const discountPriceRaw = colMap.discountPrice
        ? this.extractCellValue(row.getCell(colMap.discountPrice).value)
        : '';
      const stockRaw = colMap.stock
        ? this.extractCellValue(row.getCell(colMap.stock).value)
        : '';
      const unit = colMap.unit
        ? this.sanitizeCellValue(
            this.extractCellValue(row.getCell(colMap.unit).value),
          )
        : '';
      const brand = colMap.brand
        ? this.sanitizeCellValue(
            this.extractCellValue(row.getCell(colMap.brand).value),
          )
        : '';
      const statusRaw = colMap.status
        ? this.extractCellValue(row.getCell(colMap.status).value)
        : '';
      const isFeaturedRaw = colMap.isFeatured
        ? this.extractCellValue(row.getCell(colMap.isFeatured).value)
        : '';
      const imagesRaw = colMap.images
        ? this.sanitizeCellValue(
            this.extractCellValue(row.getCell(colMap.images).value),
          )
        : '';
      const description = colMap.description
        ? this.sanitizeCellValue(
            this.extractCellValue(row.getCell(colMap.description).value),
          )
        : '';

      // Nếu cả dòng trống hoàn toàn thì bỏ qua
      if (!name && !sku && !priceRaw && !categoryName) {
        continue;
      }

      // 1. Kiểm tra trường bắt buộc
      if (!name) {
        errors.push({
          row: r,
          sku: sku || undefined,
          name: undefined,
          reason: 'Thiếu Tên sản phẩm (Bắt buộc).',
        });
        continue;
      }

      if (!sku) {
        errors.push({
          row: r,
          sku: undefined,
          name,
          reason: 'Thiếu Mã SKU sản phẩm (Bắt buộc).',
        });
        continue;
      }

      // Xử lý giá bán & giá khuyến mãi (ADMCAT-B9)
      const cleanPriceStr = priceRaw.replace(/[^0-9.-]+/g, '');
      const price = Number(cleanPriceStr);
      if (isNaN(price) || price < 0) {
        errors.push({
          row: r,
          sku,
          name,
          reason: `Giá bán không hợp lệ: "${priceRaw}" (Phải là số >= 0).`,
        });
        continue;
      }

      let discountPrice = 0;
      if (discountPriceRaw && discountPriceRaw.trim() !== '') {
        const cleanDiscountStr = discountPriceRaw.replace(/[^0-9.-]+/g, '');
        const parsedDiscount =
          cleanDiscountStr === '' ? NaN : Number(cleanDiscountStr);
        if (isNaN(parsedDiscount) || parsedDiscount < 0) {
          errors.push({
            row: r,
            sku,
            name,
            reason: `Giá khuyến mãi không hợp lệ: "${discountPriceRaw}" (Phải là số >= 0).`,
          });
          continue;
        }
        if (parsedDiscount > price) {
          errors.push({
            row: r,
            sku,
            name,
            reason: `Giá khuyến mãi (${parsedDiscount.toLocaleString('vi-VN')}đ) không được lớn hơn giá bán gốc (${price.toLocaleString('vi-VN')}đ).`,
          });
          continue;
        }
        discountPrice = parsedDiscount;
      }

      // 2. KIỂM TRA TRÙNG LẶP SẢN PHẨM (DUPLICATE DETECTION)
      const normalizedSku = sku.trim().toUpperCase();

      // Kiểm tra xem SKU đã có trong CSDL chưa
      if (existingSkuMap.has(normalizedSku)) {
        const existProd = existingSkuMap.get(normalizedSku);
        skipped.push({
          row: r,
          sku: sku.trim(),
          name: name.trim(),
          reason: `Mã SKU "${sku.trim()}" đã tồn tại trong kho (Sản phẩm: "${existProd?.name || ''}"). Hệ thống từ chối tải lại để tránh trùng lặp.`,
        });
        continue;
      }

      // Kiểm tra xem SKU có bị lặp lại trong chính file Excel tải lên không
      if (seenInFile.has(normalizedSku)) {
        skipped.push({
          row: r,
          sku: sku.trim(),
          name: name.trim(),
          reason: `Mã SKU "${sku.trim()}" bị lặp lại nhiều lần trong file Excel. Bỏ qua dòng này.`,
        });
        continue;
      }

      // Đánh dấu đã thấy SKU
      seenInFile.add(normalizedSku);
      existingSkuMap.set(normalizedSku, { sku, name });

      // 3. Khớp danh mục sản phẩm (Category Matching)
      let categoryId: Types.ObjectId | null = null;
      let matchedCategoryName = categoryName || '';

      if (!categoryName || !categoryName.trim()) {
        errors.push({
          row: r,
          sku: sku.trim(),
          name: name.trim(),
          reason: 'Thiếu tên danh mục cho sản phẩm.',
        });
        continue;
      }

      const normalizedInputCat = categoryName.trim().toLowerCase();
      const matched = existingCategories.find(
        (c) =>
          c.name.trim().toLowerCase() === normalizedInputCat ||
          (c.slug && c.slug.toLowerCase() === normalizedInputCat) ||
          String(c._id) === categoryName.trim() ||
          makeDiacriticRegex(c.name).toLowerCase() ===
            makeDiacriticRegex(categoryName).toLowerCase(),
      );

      if (matched) {
        categoryId = matched._id;
        matchedCategoryName = matched.name;
      } else {
        // Nếu danh mục chưa có trong DB, tạo danh mục mới tự động
        try {
          const newCat = new this.categoryModel({
            name: categoryName.trim(),
            slug: this.generateSlug(categoryName.trim()),
            description: 'Danh mục được tạo tự động từ Import Excel',
            status: true,
          });
          const savedCat = await newCat.save();
          existingCategories.push(savedCat.toObject());
          categoryId = savedCat._id;
          matchedCategoryName = savedCat.name;
        } catch (catErr: any) {
          errors.push({
            row: r,
            sku: sku.trim(),
            name: name.trim(),
            reason: `Không thể tạo danh mục mới "${categoryName.trim()}": ${catErr?.message || 'Lỗi không xác định'}`,
          });
          continue;
        }
      }

      if (!categoryId) {
        errors.push({
          row: r,
          sku: sku.trim(),
          name: name.trim(),
          reason: `Không xác định được danh mục "${categoryName}".`,
        });
        continue;
      }

      // Xử lý các trường phụ
      const cleanStockStr = stockRaw ? stockRaw.replace(/[^0-9.-]+/g, '') : '0';
      const stock = Math.max(0, Math.floor(Number(cleanStockStr) || 0));

      const finalUnit = unit && unit.trim() ? unit.trim() : 'cái';
      const finalBrand = brand && brand.trim() ? brand.trim() : '';

      const statusLower = (statusRaw || '').toLowerCase();
      const finalStatus =
        statusLower.includes('ngừng') ||
        statusLower.includes('ngung') ||
        statusLower.includes('dừng') ||
        statusLower.includes('inactive') ||
        statusLower === 'false' ||
        statusRaw === '0'
          ? ProductStatus.INACTIVE
          : ProductStatus.ACTIVE;

      const featLower = (isFeaturedRaw || '').toLowerCase();
      const finalIsFeatured =
        featLower.includes('có') ||
        featLower.includes('co') ||
        featLower === 'true' ||
        featLower === '1' ||
        featLower === 'yes' ||
        featLower === 'x' ||
        featLower === 'v';

      const imagesList = imagesRaw
        ? imagesRaw
            .split(/[\n,;]+/)
            .map((img) => img.replace(/^["']|["']$/g, '').trim())
            .filter((img) => img.length > 0)
        : [];

      // 4. TIẾN HÀNH TẠO MỚI SẢN PHẨM & TỒN KHO
      try {
        const slug = await this.generateUniqueSlug(name.trim());
        const product = new this.productModel({
          name: name.trim(),
          sku: sku.trim(),
          slug,
          category: categoryId,
          brand: finalBrand,
          price,
          discountPrice,
          stock,
          unit: finalUnit,
          status: finalStatus,
          isFeatured: finalIsFeatured,
          images: imagesList,
          description: description || '',
          sold: 0,
          rating: 0,
          isDeleted: false,
        });

        const savedProduct = await product.save();

        // Tự động tạo bản ghi quản lý kho (Inventory)
        try {
          let invStatus = InventoryStatus.IN_STOCK;
          if (stock <= 0) invStatus = InventoryStatus.OUT_OF_STOCK;
          else if (stock <= 10) invStatus = InventoryStatus.LOW_STOCK;

          await this.inventoryModel.create({
            product: savedProduct._id,
            currentStock: stock,
            minStock: 10,
            maxStock: 1000,
            status: invStatus,
            lastUpdated: new Date(),
          });

          // TT-007: Ghi nhận lịch sử tồn đầu kỳ nếu sản phẩm import có số lượng ban đầu
          if (stock > 0 && this.transactionModel) {
            await this.transactionModel.create({
              product: savedProduct._id,
              type: InventoryTransactionType.OPENING_BALANCE,
              quantity: stock,
              change: stock,
              stockBefore: 0,
              stockAfter: stock,
              note: 'Tồn kho đầu kỳ khi import Excel',
              createdBy:
                userId && Types.ObjectId.isValid(userId)
                  ? new Types.ObjectId(userId)
                  : undefined,
            });
          }
        } catch (invErr) {
          this.logger.error(
            'Lỗi khi tự động tạo kho cho sản phẩm import:',
            invErr,
          );
          // TT-003: Rollback sản phẩm vừa tạo để không tồn tại sản phẩm thiếu bản ghi kho
          await this.productModel.deleteOne({ _id: savedProduct._id }).exec();
          throw new Error(
            'Lỗi tạo dữ liệu kho: ' +
              (invErr instanceof Error ? invErr.message : String(invErr)),
          );
        }

        created.push({
          row: r,
          sku: sku.trim(),
          name: name.trim(),
          category: matchedCategoryName,
          price,
          stock,
        });
      } catch (saveErr: unknown) {
        this.logger.error(`Lỗi lưu sản phẩm tại dòng ${r}:`, saveErr);
        const errMsg =
          saveErr instanceof Error ? saveErr.message : 'Không xác định';
        errors.push({
          row: r,
          sku,
          name,
          reason: `Lỗi CSDL khi tạo sản phẩm: ${errMsg}`,
        });
      }
    }

    return {
      success: true,
      message: `Xử lý hoàn tất: Đã thêm mới ${created.length} sản phẩm, Bỏ qua ${skipped.length} sản phẩm đã có, ${errors.length} dòng bị lỗi.`,
      summary: {
        totalRows: created.length + skipped.length + errors.length,
        createdCount: created.length,
        skippedCount: skipped.length,
        errorCount: errors.length,
      },
      details: {
        created,
        skipped,
        errors,
      },
    };
  }
}
