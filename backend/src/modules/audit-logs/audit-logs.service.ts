import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import {
  assertValidDateOrder,
  parseVnDayEnd,
  parseVnDayStart,
} from '../../common/utils/date-range.util';
import { paginate, PaginatedResult } from '../../common/dto/pagination.dto';
import { Product, ProductDocument } from '../products/schemas/product.schema';
import { User, UserDocument } from '../users/schemas/user.schema';
import { getAuditContext } from './audit-context';
import {
  AuditEntityType,
  AuditRecordInput,
  AuditViewer,
  viewableEntityTypes,
} from './audit-log.types';
import { sanitizeChanges, sanitizeMeta } from './audit-log.sanitize';
import { AuditLogQueryDto } from './dto/audit-log-query.dto';
import { AuditLog, AuditLogDocument } from './schemas/audit-log.schema';

const MAX_LABEL = 120;

/**
 * AUDIT-LOG-01: ghi và đọc nhật ký thao tác.
 *
 * Quy tắc ghi:
 * - Có `session`: ghi cùng transaction với nghiệp vụ; lỗi ghi sẽ làm transaction
 *   thất bại, và nếu nghiệp vụ rollback thì nhật ký cũng rollback.
 * - Không có `session`: ghi sau khi nghiệp vụ đã lưu; lỗi ghi chỉ được log
 *   (không kèm giá trị) và KHÔNG làm hỏng thao tác của người dùng.
 */
@Injectable()
export class AuditLogsService {
  private readonly logger = new Logger(AuditLogsService.name);

  constructor(
    @InjectModel(AuditLog.name)
    private readonly auditModel: Model<AuditLogDocument>,
    @Optional()
    @InjectModel(Product.name)
    private readonly productModel?: Model<ProductDocument>,
    @Optional()
    @InjectModel(User.name)
    private readonly userModel?: Model<UserDocument>,
  ) {}

  buildDocument(input: AuditRecordInput): Partial<AuditLog> {
    const ctx = getAuditContext();
    const actor = input.actor ?? ctx?.actor;
    const actorIdRaw = actor?.id ?? input.actorId;
    const actorId =
      actorIdRaw && Types.ObjectId.isValid(actorIdRaw)
        ? new Types.ObjectId(actorIdRaw)
        : null;
    return {
      actorId,
      actorName: actor?.name?.slice(0, MAX_LABEL),
      actorRole: actor?.role,
      entityType: input.entityType,
      entityId: String(input.entityId),
      entityLabel: input.entityLabel?.slice(0, MAX_LABEL),
      action: input.action,
      changes: sanitizeChanges(input.changes),
      meta: sanitizeMeta(input.meta),
      refs: [...new Set((input.refs || []).map(String))].slice(0, 200),
      ip: ctx?.ip,
      correlationId: ctx?.correlationId,
      route: ctx?.route,
    };
  }

  async record(
    input: AuditRecordInput,
    session?: ClientSession | null,
  ): Promise<void> {
    const doc = this.buildDocument(input);
    if (session) {
      await this.auditModel.create([doc], { session });
      return;
    }
    try {
      await this.auditModel.create(doc);
    } catch (err) {
      this.logger.error(
        `Không ghi được nhật ký thao tác ${input.entityType}/${input.action}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  // ==================== ĐỌC ====================

  private resolveTypes(
    viewer: AuditViewer,
    requested?: AuditEntityType,
  ): AuditEntityType[] {
    const allowed = viewableEntityTypes(viewer);
    if (allowed.length === 0) {
      throw new ForbiddenException('Bạn không có quyền xem nhật ký thao tác');
    }
    if (requested) {
      if (!allowed.includes(requested)) {
        throw new ForbiddenException(
          'Bạn không có quyền xem nhật ký của loại đối tượng này',
        );
      }
      return [requested];
    }
    return allowed;
  }

  buildFilter(
    query: AuditLogQueryDto,
    viewer: AuditViewer,
  ): Record<string, unknown> {
    if (query.entityId && !query.entityType) {
      throw new BadRequestException('entityId cần đi kèm entityType');
    }
    const types = this.resolveTypes(viewer, query.entityType);
    const filter: Record<string, unknown> = {};

    if (query.entityId) {
      const own = { entityType: types[0], entityId: query.entityId };
      filter.$or = query.includeRelated
        ? [
            own,
            {
              refs: query.entityId,
              entityType: { $in: viewableEntityTypes(viewer) },
            },
          ]
        : [own];
    } else {
      filter.entityType = { $in: types };
    }

    if (query.actorId) filter.actorId = new Types.ObjectId(query.actorId);
    if (query.action) filter.action = query.action;

    const start = query.from ? parseVnDayStart(query.from) : undefined;
    const end = query.to ? parseVnDayEnd(query.to) : undefined;
    assertValidDateOrder(start, end);
    if (start || end) {
      filter.createdAt = {
        ...(start ? { $gte: start } : {}),
        ...(end ? { $lte: end } : {}),
      };
    }
    return filter;
  }

  async list(
    query: AuditLogQueryDto,
    viewer: AuditViewer,
  ): Promise<PaginatedResult<Record<string, unknown>>> {
    const filter = this.buildFilter(query, viewer);
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.max(1, Math.min(100, Number(query.limit) || 20));
    const [rows, total] = await Promise.all([
      this.auditModel
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean()
        .exec(),
      this.auditModel.countDocuments(filter).exec(),
    ]);
    const data = await this.fillLabels(
      rows as unknown as Record<string, unknown>[],
    );
    return paginate(data, total, page, limit);
  }

  /** Danh sách người đã thao tác trên các loại đối tượng người xem được phép đọc. */
  async actors(
    viewer: AuditViewer,
  ): Promise<Array<{ id: string; name: string; role?: string }>> {
    const types = this.resolveTypes(viewer);
    const rows = await this.auditModel
      .aggregate<{
        _id: Types.ObjectId;
        name?: string;
        role?: string;
      }>([
        { $match: { entityType: { $in: types }, actorId: { $ne: null } } },
        { $sort: { createdAt: -1 } },
        {
          $group: {
            _id: '$actorId',
            name: { $first: '$actorName' },
            role: { $first: '$actorRole' },
          },
        },
        { $sort: { name: 1 } },
        { $limit: 200 },
      ])
      .exec();
    return rows.map((r) => ({
      id: String(r._id),
      name: r.name || 'Không rõ tên',
      role: r.role,
    }));
  }

  /**
   * Nhãn hiển thị cho bản ghi thiếu nhãn lúc ghi (tồn kho → tên/SKU sản phẩm,
   * khách hàng → họ tên). Chỉ đọc, không sửa bản ghi nhật ký.
   */
  private async fillLabels(
    rows: Record<string, unknown>[],
  ): Promise<Record<string, unknown>[]> {
    const need = (type: AuditEntityType) =>
      rows
        .filter((r) => r.entityType === type && !r.entityLabel)
        .map((r) => String(r.entityId))
        .filter((id) => Types.ObjectId.isValid(id));

    const productIds = [...new Set(need(AuditEntityType.INVENTORY))];
    const customerIds = [...new Set(need(AuditEntityType.CUSTOMER))];
    const labels = new Map<string, string>();

    if (productIds.length && this.productModel) {
      const products = await this.productModel
        .find({ _id: { $in: productIds.map((id) => new Types.ObjectId(id)) } })
        .select('name sku')
        .lean()
        .exec();
      for (const p of products) {
        labels.set(String(p._id), p.sku ? `${p.sku} · ${p.name}` : p.name);
      }
    }
    if (customerIds.length && this.userModel) {
      const users = await this.userModel
        .find({ _id: { $in: customerIds.map((id) => new Types.ObjectId(id)) } })
        .select('fullName')
        .lean()
        .exec();
      for (const u of users) labels.set(String(u._id), u.fullName);
    }

    return rows.map((r) =>
      r.entityLabel || !labels.has(String(r.entityId))
        ? r
        : { ...r, entityLabel: labels.get(String(r.entityId)) },
    );
  }
}
