import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  Logger,
  Optional,
} from '@nestjs/common';
import { vnRangeStart, vnRangeEnd } from '../../common/utils/date-range.util';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types, ClientSession } from 'mongoose';
import {
  StockAudit,
  StockAuditDocument,
  StockAuditStatus,
} from './schemas/stock-audit.schema';
import {
  CreateStockAuditDto,
  SubmitStockAuditDto,
  ApproveStockAuditDto,
  RejectStockAuditDto,
  StockAuditQueryDto,
} from './dto/stock-audit.dto';
import { Product, ProductDocument } from '../products/schemas/product.schema';
import {
  Inventory,
  InventoryDocument,
} from '../inventory/schemas/inventory.schema';
import { InventoryService } from '../inventory/inventory.service';
import { paginate, PaginatedResult } from '../../common/dto/pagination.dto';
import { escapeRegex } from '../../common/security/security.sanitizer';
import {
  failClosedIfTransactionUnavailable,
  rethrowIfTransactionUnsupported,
  rethrowIfWriteConflict,
} from '../../common/utils/transaction.util';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { AuditAction, AuditEntityType } from '../audit-logs/audit-log.types';

@Injectable()
export class StockAuditsService {
  private readonly logger = new Logger(StockAuditsService.name);

  constructor(
    @InjectModel(StockAudit.name)
    private readonly auditModel: Model<StockAuditDocument>,
    @InjectModel(Product.name)
    private readonly productModel: Model<ProductDocument>,
    @InjectModel(Inventory.name)
    private readonly inventoryModel: Model<InventoryDocument>,
    private readonly inventoryService: InventoryService,
    @Optional()
    private readonly auditLogs?: AuditLogsService,
  ) {}

  private auditBase(audit: StockAuditDocument) {
    return {
      entityType: AuditEntityType.STOCK_AUDIT,
      entityId: String(audit._id),
      entityLabel: audit.title
        ? `${audit.auditCode} · ${audit.title}`
        : audit.auditCode,
      refs: audit.items.map((i) => String(i.product)),
    };
  }

  private statusChange(before: string | null, after: string) {
    return [{ field: 'status', label: 'Trạng thái', before, after }];
  }

  /**
   * Sinh mã kiểm kê duy nhất: AUD + YYMMDD + -XXXX
   */
  async generateAuditCode(session?: ClientSession): Promise<string> {
    const now = new Date();
    const vnDateStr = now.toLocaleDateString('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh',
    });
    const [yyyy, mm, dd] = vnDateStr.split('-');
    const yy = yyyy.slice(-2);
    const datePrefix = `AUD${yy}${mm}${dd}`;

    const counterKey = `stock_audit_code_${datePrefix}`;
    const counterCollection = this.auditModel.db.collection('counters');

    const counterRes = await counterCollection.findOneAndUpdate(
      { _id: counterKey as any },
      { $inc: { seq: 1 } },
      { upsert: true, returnDocument: 'after' },
    );

    const seq = (counterRes as any)?.seq || 1;
    let code = `${datePrefix}-${String(seq).padStart(4, '0')}`;

    let existsQuery = this.auditModel.findOne({
      auditCode: code,
      isDeleted: false,
    });
    if (session && typeof existsQuery?.session === 'function') {
      existsQuery.session(session);
    }
    let attempts = 0;
    while ((await existsQuery.exec()) && attempts < 5) {
      attempts++;
      const nextRes = await counterCollection.findOneAndUpdate(
        { _id: counterKey as any },
        { $inc: { seq: 1 } },
        { upsert: true, returnDocument: 'after' },
      );
      const nextSeq = (nextRes as any)?.seq || seq + attempts;
      code = `${datePrefix}-${String(nextSeq).padStart(4, '0')}`;
      existsQuery = this.auditModel.findOne({
        auditCode: code,
        isDeleted: false,
      });
      if (session && typeof existsQuery?.session === 'function') {
        existsQuery.session(session);
      }
    }

    return code;
  }

  /**
   * ERP-04: Tạo đợt kiểm kê mới
   * - Chốt danh sách SKU và đóng băng số tồn hệ thống (systemStock) tại thời điểm tạo
   */
  async create(
    dto: CreateStockAuditDto,
    userId: string,
  ): Promise<StockAuditDocument> {
    const auditCode = await this.generateAuditCode();

    const productFilter: Record<string, any> = { isDeleted: false };
    if (dto.productIds && dto.productIds.length > 0) {
      productFilter._id = {
        $in: dto.productIds.map((id) => new Types.ObjectId(id)),
      };
    }

    const products = await this.productModel.find(productFilter).exec();
    if (products.length === 0) {
      throw new BadRequestException(
        'Không tìm thấy sản phẩm nào phù hợp để tạo đợt kiểm kê',
      );
    }

    // Lấy tồn kho và giá vốn hiện tại từ Inventory
    const productObjectIds = products.map((p) => p._id);
    const inventories = await this.inventoryModel
      .find({ product: { $in: productObjectIds } })
      .exec();

    const inventoryMap = new Map<string, InventoryDocument>();
    for (const inv of inventories) {
      inventoryMap.set(inv.product.toString(), inv);
    }

    const items = products.map((prod) => {
      const inv = inventoryMap.get(prod._id.toString());
      const systemStock =
        inv?.currentStock !== undefined ? inv.currentStock : 0;
      const costPrice = inv?.costPrice || 0;

      return {
        product: prod._id,
        productName: prod.name,
        sku: prod.sku,
        unit: prod.unit || 'cái',
        systemStock,
        actualStock: systemStock, // Khởi tạo bằng systemStock, nhân viên sẽ kiểm đếm
        discrepancy: 0,
        costPrice,
        discrepancyValue: 0,
        isCounted: false,
        reason: '',
      };
    });

    const newAudit = new this.auditModel({
      auditCode,
      title: dto.title,
      items,
      totalDiscrepancyQty: 0,
      totalDiscrepancyValue: 0,
      totalItemsCount: items.length,
      countedItemsCount: 0,
      uncountedItemsCount: items.length,
      requiresApproval: false,
      status: StockAuditStatus.DRAFT,
      createdBy: new Types.ObjectId(userId),
      note: dto.note,
      isDeleted: false,
    });

    const saved = await newAudit.save();
    await this.auditLogs?.record({
      ...this.auditBase(saved),
      action: AuditAction.STOCK_AUDIT_CREATE,
      actorId: userId,
      changes: this.statusChange(null, saved.status),
      meta: { itemCount: saved.items.length },
    });
    return saved;
  }

  /**
   * ERP-04: Nhập số lượng thực đếm và gửi phê duyệt
   * - Tự động tính chênh lệch: discrepancy = actualStock - systemStock
   * - Tự động tính giá trị chênh lệch: discrepancyValue = discrepancy * costPrice
   * - Kiểm tra ngưỡng phê duyệt (lệch > 5 cái hoặc giá trị lệch > 500.000 đ)
   */
  async submitCount(
    id: string,
    dto: SubmitStockAuditDto,
    userId: string,
  ): Promise<StockAuditDocument> {
    const audit = await this.findById(id);

    if (
      audit.status !== StockAuditStatus.DRAFT &&
      audit.status !== StockAuditStatus.PENDING_APPROVAL
    ) {
      throw new BadRequestException(
        `Không thể nhập số liệu kiểm kê khi đang ở trạng thái "${audit.status}"`,
      );
    }

    const countMap = new Map<
      string,
      { actualStock: number; reason?: string }
    >();
    for (const countItem of dto.items) {
      countMap.set(countItem.product, countItem);
    }

    let totalDiscrepancyQty = 0;
    let totalDiscrepancyValue = 0;
    let requiresApproval = false;

    for (const item of audit.items) {
      const submitted = countMap.get(item.product.toString());
      if (submitted) {
        item.actualStock = submitted.actualStock;
        if (submitted.reason) item.reason = submitted.reason;
        item.isCounted = true;
        item.countedAt = new Date();
        item.countedBy = new Types.ObjectId(userId);
      }

      item.discrepancy = item.actualStock - item.systemStock;
      item.discrepancyValue = item.discrepancy * item.costPrice;

      totalDiscrepancyQty += Math.abs(item.discrepancy);
      totalDiscrepancyValue += item.discrepancyValue;

      // Ngưỡng kiểm soát nghiệp vụ ERP-04:
      // Nếu có bất kỳ dòng nào lệch > 5 sản phẩm -> Bắt buộc quản lý duyệt
      if (Math.abs(item.discrepancy) > 5) {
        requiresApproval = true;
      }
    }

    // Nếu tổng giá trị chênh lệch > 500,000 VND -> Bắt buộc quản lý duyệt
    if (Math.abs(totalDiscrepancyValue) > 500000) {
      requiresApproval = true;
    }

    audit.totalDiscrepancyQty = totalDiscrepancyQty;
    audit.totalDiscrepancyValue = totalDiscrepancyValue;
    audit.totalItemsCount = audit.items.length;
    audit.countedItemsCount = audit.items.filter((it) => it.isCounted).length;
    audit.uncountedItemsCount = audit.totalItemsCount - audit.countedItemsCount;
    audit.requiresApproval = requiresApproval;
    const statusBefore = audit.status;
    audit.status = StockAuditStatus.PENDING_APPROVAL;
    audit.submittedBy = new Types.ObjectId(userId);
    audit.submittedAt = new Date();
    if (dto.note) audit.note = dto.note;

    const saved = await audit.save();
    await this.auditLogs?.record({
      ...this.auditBase(saved),
      action: AuditAction.STOCK_AUDIT_SUBMIT,
      actorId: userId,
      changes: this.statusChange(statusBefore, saved.status),
      meta: {
        countedItems: saved.countedItemsCount,
        totalItems: saved.totalItemsCount,
        totalDiscrepancyQty: saved.totalDiscrepancyQty,
        totalDiscrepancyValue: saved.totalDiscrepancyValue,
        requiresApproval: saved.requiresApproval,
      },
    });
    return saved;
  }

  /**
   * ERP-04: Phê duyệt kết quả kiểm kê và áp dụng điều chỉnh kho
   * - Chỉ cập nhật kho sau khi được phê duyệt
   * - Kiểm tra tranh chấp (optimistic locking): nếu số tồn hệ thống đã thay đổi so với systemStock lúc kiểm kê,
   *   báo lỗi 409 Conflict để yêu cầu đối soát lại, không ghi đè số lượng bán vừa phát sinh.
   */
  async approve(
    id: string,
    userId: string,
    dto?: ApproveStockAuditDto,
  ): Promise<StockAuditDocument> {
    const audit = await this.findById(id);

    if (audit.status !== StockAuditStatus.PENDING_APPROVAL) {
      throw new BadRequestException(
        `Chỉ đợt kiểm kê đang ở trạng thái PENDING_APPROVAL mới có thể phê duyệt. Trạng thái hiện tại: ${audit.status}`,
      );
    }

    let session: ClientSession | null = null;
    let isTransactionActive = false;

    try {
      session = await this.auditModel.db.startSession();
      session.startTransaction();
      isTransactionActive = true;
    } catch (sessionErr: unknown) {
      // DI-TX-01: production fail-closed (503); dev/test chạy tiếp nhưng log cảnh báo
      await session?.endSession().catch(() => undefined);
      session = null;
      isTransactionActive = false;
      failClosedIfTransactionUnavailable(
        this.logger,
        'Phê duyệt kiểm kê',
        sessionErr,
      );
    }

    try {
      // Áp dụng điều chỉnh kho cho các mặt hàng có chênh lệch
      for (const item of audit.items) {
        if (item.discrepancy !== 0) {
          try {
            const adjustDto = {
              product: item.product.toString(),
              newStock: item.actualStock,
              expectedCurrentStock: item.systemStock, // NEW-011: Optimistic lock kiểm tra tồn thực tế
              reference: audit.auditCode,
              note: `Điều chỉnh sau kiểm kê ${audit.auditCode}: Lệch ${item.discrepancy > 0 ? '+' : ''}${item.discrepancy} ${item.unit}. Lý do: ${item.reason || 'Kiểm kê định kỳ'}`,
            };
            if (session) {
              await this.inventoryService.adjustStock(
                adjustDto,
                userId,
                session,
              );
            } else {
              await this.inventoryService.adjustStock(adjustDto, userId);
            }
          } catch (err: any) {
            if (err instanceof ConflictException) {
              throw new ConflictException(
                `Xung đột tồn kho tại sản phẩm "${item.productName}": Tồn kho thực tế trong hệ thống đã thay đổi so với số lúc bắt đầu kiểm kê (${item.systemStock}). Vui lòng kiểm đếm lại hoặc đối soát giao dịch phát sinh.`,
              );
            }
            throw err;
          }
        }
      }

      audit.status = StockAuditStatus.APPROVED;
      audit.approvedBy = new Types.ObjectId(userId);
      audit.approvedAt = new Date();
      audit.appliedAt = new Date();
      if (dto?.note) {
        audit.note = audit.note ? `${audit.note} | ${dto.note}` : dto.note;
      }

      const savedAudit = session
        ? await audit.save({ session })
        : await audit.save();
      await this.auditLogs?.record(
        {
          ...this.auditBase(savedAudit),
          action: AuditAction.STOCK_AUDIT_APPROVE,
          actorId: userId,
          changes: this.statusChange(
            StockAuditStatus.PENDING_APPROVAL,
            StockAuditStatus.APPROVED,
          ),
          meta: {
            adjustedItems: savedAudit.items.filter((i) => i.discrepancy !== 0)
              .length,
            totalDiscrepancyQty: savedAudit.totalDiscrepancyQty,
            totalDiscrepancyValue: savedAudit.totalDiscrepancyValue,
            note: dto?.note,
          },
        },
        session,
      );

      if (isTransactionActive && session) {
        await session.commitTransaction();
      }

      return savedAudit;
    } catch (err) {
      if (isTransactionActive && session) {
        await session.abortTransaction();
      }
      rethrowIfTransactionUnsupported(err, 'Phê duyệt kiểm kê');
      rethrowIfWriteConflict(err, 'Phê duyệt kiểm kê');
      throw err;
    } finally {
      if (session) {
        await session.endSession();
      }
    }
  }

  /**
   * ERP-04: Từ chối kết quả kiểm kê
   */
  async reject(
    id: string,
    userId: string,
    dto: RejectStockAuditDto,
  ): Promise<StockAuditDocument> {
    const audit = await this.findById(id);

    if (audit.status !== StockAuditStatus.PENDING_APPROVAL) {
      throw new BadRequestException(
        `Chỉ đợt kiểm kê đang ở trạng thái PENDING_APPROVAL mới có thể từ chối. Trạng thái hiện tại: ${audit.status}`,
      );
    }

    audit.status = StockAuditStatus.REJECTED;
    audit.rejectedBy = new Types.ObjectId(userId);
    audit.rejectedAt = new Date();
    audit.rejectionReason = dto.reason;

    const saved = await audit.save();
    await this.auditLogs?.record({
      ...this.auditBase(saved),
      action: AuditAction.STOCK_AUDIT_REJECT,
      actorId: userId,
      changes: this.statusChange(
        StockAuditStatus.PENDING_APPROVAL,
        StockAuditStatus.REJECTED,
      ),
      meta: { reason: dto.reason },
    });
    return saved;
  }

  /**
   * Lấy danh sách đợt kiểm kê
   */
  async findAll(
    query: StockAuditQueryDto,
  ): Promise<PaginatedResult<StockAuditDocument>> {
    const { page = 1, limit = 20, search, status, startDate, endDate } = query;
    const skip = (page - 1) * limit;

    const filter: Record<string, any> = { isDeleted: false };

    if (status) {
      filter.status = status;
    }

    if (search && search.trim()) {
      const searchRegex = new RegExp(escapeRegex(search.trim()), 'i');
      filter.$or = [{ auditCode: searchRegex }, { title: searchRegex }];
    }

    if (startDate || endDate) {
      filter.createdAt = {};
      if (startDate) filter.createdAt.$gte = vnRangeStart(startDate);
      if (endDate) filter.createdAt.$lte = vnRangeEnd(endDate);
    }

    const [items, total] = await Promise.all([
      this.auditModel
        .find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate('createdBy', 'name email')
        .populate('submittedBy', 'name email')
        .populate('approvedBy', 'name email')
        .exec(),
      this.auditModel.countDocuments(filter).exec(),
    ]);

    return paginate(items, total, page, limit);
  }

  /**
   * Xem chi tiết đợt kiểm kê
   */
  async findById(id: string): Promise<StockAuditDocument> {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('ID đợt kiểm kê không hợp lệ');
    }

    const audit = await this.auditModel
      .findOne({ _id: id, isDeleted: false })
      .populate('createdBy', 'name email')
      .populate('submittedBy', 'name email')
      .populate('approvedBy', 'name email')
      .populate('rejectedBy', 'name email')
      .exec();

    if (!audit) {
      throw new NotFoundException('Không tìm thấy đợt kiểm kê');
    }

    return audit;
  }

  /**
   * ERP-04: Lập biên bản kiểm kê kho (tách rõ ràng các mặt hàng đã đếm và chưa đếm, lưu trữ chính thức)
   */
  async generateAuditMinutes(
    id: string,
    userId: string,
    notes?: string,
  ): Promise<any> {
    const audit = await this.findById(id);
    const countedItems = audit.items.filter((it) => it.isCounted);
    const uncountedItems = audit.items.filter((it) => !it.isCounted);

    const matchedCount = countedItems.filter(
      (it) => it.discrepancy === 0,
    ).length;
    const surplusCount = countedItems.filter((it) => it.discrepancy > 0).length;
    const shortageCount = countedItems.filter(
      (it) => it.discrepancy < 0,
    ).length;

    const totalCountedSystemQty = countedItems.reduce(
      (sum, it) => sum + it.systemStock,
      0,
    );
    const totalCountedActualQty = countedItems.reduce(
      (sum, it) => sum + it.actualStock,
      0,
    );

    const minutesCode = `BBKK-${audit.auditCode}`;
    const minutes = {
      minutesCode,
      auditCode: audit.auditCode,
      title: audit.title,
      generatedAt: new Date(),
      generatedBy: new Types.ObjectId(userId),
      totalItemsCount: audit.items.length,
      countedItemsCount: countedItems.length,
      uncountedItemsCount: uncountedItems.length,
      completionRate:
        audit.items.length > 0
          ? Math.round((countedItems.length / audit.items.length) * 100)
          : 100,
      matchedCount,
      surplusCount,
      shortageCount,
      totalCountedSystemQty,
      totalCountedActualQty,
      totalDiscrepancyQty: audit.totalDiscrepancyQty,
      totalDiscrepancyValue: audit.totalDiscrepancyValue,
      requiresApproval: audit.requiresApproval,
      status: audit.status,
      signOff: {
        createdBy: audit.createdBy,
        submittedBy: audit.submittedBy,
        approvedBy: audit.approvedBy,
      },
      notes: notes || audit.note,
      countedItems: countedItems.map((it) => ({
        product: it.product,
        productName: it.productName,
        sku: it.sku,
        unit: it.unit,
        systemStock: it.systemStock,
        actualStock: it.actualStock,
        discrepancy: it.discrepancy,
        discrepancyValue: it.discrepancyValue,
        reason: it.reason,
        countedAt: it.countedAt,
      })),
      uncountedItems: uncountedItems.map((it) => ({
        product: it.product,
        productName: it.productName,
        sku: it.sku,
        unit: it.unit,
        systemStock: it.systemStock,
      })),
    };

    audit.auditMinutes = minutes;
    await audit.save();
    return minutes;
  }

  /**
   * Xem biên bản kiểm kê kho đã lập
   */
  async getAuditMinutes(id: string): Promise<any> {
    const audit = await this.findById(id);
    if (!audit.auditMinutes) {
      throw new NotFoundException(
        'Đợt kiểm kê này chưa được lập biên bản kiểm kê',
      );
    }
    return audit.auditMinutes;
  }
}
