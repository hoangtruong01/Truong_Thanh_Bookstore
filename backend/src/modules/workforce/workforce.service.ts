import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import { UserRole } from '../../common/enums';
import { User } from '../users/schemas/user.schema';
import { Order } from '../orders/schemas/order.schema';
import { POSOrder } from '../pos/schemas/pos-order.schema';
import {
  ApproveAttributionDto,
  CreateEmployeeDto,
  EmployeeProfileDto,
  EmployeeQueryDto,
  SaveAttributionDto,
  UpdateEmployeeDto,
  WorkforcePageDto,
} from './dto/workforce.dto';
import {
  AttributionSource,
  AttributionStatus,
  Employee,
  EmploymentStatus,
  SalesAttribution,
  WorkforceAudit,
  WorkforceAuditEntity,
} from './schemas/workforce.schema';
import { AttendanceRecord } from './schemas/attendance.schema';

export interface WorkforceActor {
  _id: string;
  role?: string;
  status?: boolean;
}

@Injectable()
export class WorkforceService {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    @InjectModel(Employee.name) private readonly employees: Model<Employee>,
    @InjectModel(SalesAttribution.name)
    private readonly attributions: Model<SalesAttribution>,
    @InjectModel(WorkforceAudit.name)
    private readonly audits: Model<WorkforceAudit>,
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(Order.name) private readonly orders: Model<Order>,
    @InjectModel(POSOrder.name) private readonly posOrders: Model<POSOrder>,
  ) {}

  private id(value: string): Types.ObjectId {
    if (!Types.ObjectId.isValid(value))
      throw new BadRequestException('ID không hợp lệ');
    return new Types.ObjectId(value);
  }

  private assertAdmin(actor: WorkforceActor): Types.ObjectId {
    if (
      actor.status === false ||
      ![UserRole.ADMIN, UserRole.SUPER_ADMIN].includes(actor.role as UserRole)
    ) {
      throw new ForbiddenException(
        'Chỉ quản trị viên được quản lý hồ sơ và phân bổ doanh số',
      );
    }
    return this.id(actor._id);
  }

  private profile(dto: EmployeeProfileDto) {
    if (dto.endedOn && dto.endedOn < dto.joinedOn)
      throw new BadRequestException('Ngày nghỉ không được trước ngày vào làm');
    if (dto.status === EmploymentStatus.TERMINATED && !dto.endedOn)
      throw new BadRequestException('Nhân viên đã nghỉ việc phải có ngày nghỉ');
    if (dto.status !== EmploymentStatus.TERMINATED && dto.endedOn)
      throw new BadRequestException('Chỉ hồ sơ đã nghỉ việc được có ngày nghỉ');
    return {
      employeeCode: dto.employeeCode.trim().toUpperCase(),
      department: dto.department.trim(),
      position: dto.position.trim(),
      storeCodes: dto.storeCodes,
      status: dto.status,
      joinedOn: dto.joinedOn,
      endedOn: dto.endedOn ?? null,
    };
  }

  private async transaction<T>(
    work: (session: ClientSession) => Promise<T>,
  ): Promise<T> {
    try {
      // No non-transaction fallback: profile/attribution and audit must commit together.
      return await this.connection.transaction(work);
    } catch (error: unknown) {
      if (
        error &&
        typeof error === 'object' &&
        'code' in error &&
        error.code === 11000
      ) {
        throw new ConflictException(
          'Mã nhân viên, tài khoản hoặc phiên bản đã tồn tại; tải lại dữ liệu',
        );
      }
      throw error;
    }
  }

  private async audit(
    session: ClientSession,
    entityType: WorkforceAuditEntity,
    entityId: Types.ObjectId,
    revision: number,
    actor: Types.ObjectId,
    action: string,
    reason: string,
    before: Employee | SalesAttribution | AttendanceRecord | null,
    after: Employee | SalesAttribution | AttendanceRecord,
  ) {
    await this.audits.create(
      [
        {
          entityType,
          entityId,
          revision,
          actor,
          action,
          reason: reason.trim(),
          before: before ? { ...before } : null,
          after: { ...after },
        },
      ],
      { session },
    );
  }

  async createEmployee(dto: CreateEmployeeDto, actor: WorkforceActor) {
    const actorId = this.assertAdmin(actor);
    const profile = this.profile(dto);
    const userId = this.id(dto.userId);
    return this.transaction(async (session) => {
      const user = await this.users
        .findOne({
          _id: userId,
          status: true,
          role: { $in: [UserRole.STAFF, UserRole.ADMIN, UserRole.SUPER_ADMIN] },
        })
        .select('_id')
        .session(session)
        .lean()
        .exec();
      if (!user)
        throw new BadRequestException(
          'Tài khoản phải là nhân viên hoặc quản trị viên đang hoạt động',
        );
      const [employee] = await this.employees.create(
        [{ ...profile, user: userId, revision: 1 }],
        { session },
      );
      await this.audit(
        session,
        'EMPLOYEE',
        employee._id,
        1,
        actorId,
        'CREATE',
        dto.reason,
        null,
        employee.toObject(),
      );
      return employee.toObject();
    });
  }

  async updateEmployee(
    id: string,
    dto: UpdateEmployeeDto,
    actor: WorkforceActor,
  ) {
    const actorId = this.assertAdmin(actor);
    const employeeId = this.id(id);
    const profile = this.profile(dto);
    return this.transaction(async (session) => {
      const before = await this.employees
        .findById(employeeId)
        .session(session)
        .lean()
        .exec();
      if (!before) throw new NotFoundException('Không tìm thấy nhân viên');
      const updated = await this.employees
        .findOneAndUpdate(
          { _id: employeeId, revision: dto.expectedRevision },
          { $set: profile, $inc: { revision: 1 } },
          { new: true, runValidators: true, session },
        )
        .lean()
        .exec();
      if (!updated)
        throw new ConflictException('Hồ sơ đã thay đổi; tải lại trước khi lưu');
      await this.audit(
        session,
        'EMPLOYEE',
        employeeId,
        updated.revision,
        actorId,
        'UPDATE',
        dto.reason,
        before,
        updated,
      );
      return updated;
    });
  }

  async listEmployees(query: EmployeeQueryDto, actor: WorkforceActor) {
    this.assertAdmin(actor);
    const filter = query.status ? { status: query.status } : {};
    const [data, total] = await Promise.all([
      this.employees
        .find(filter)
        .sort({ employeeCode: 1 })
        .skip((query.page - 1) * query.limit)
        .limit(query.limit)
        .populate('user', 'fullName email status')
        .lean()
        .exec(),
      this.employees.countDocuments(filter).exec(),
    ]);
    return { data, total, page: query.page, limit: query.limit };
  }

  async getEmployee(id: string, actor: WorkforceActor) {
    this.assertAdmin(actor);
    const employee = await this.employees
      .findById(this.id(id))
      .populate('user', 'fullName email status')
      .lean()
      .exec();
    if (!employee) throw new NotFoundException('Không tìm thấy nhân viên');
    return employee;
  }

  async getMyProfile(actor: WorkforceActor) {
    if (
      actor.status === false ||
      ![UserRole.STAFF, UserRole.ADMIN, UserRole.SUPER_ADMIN].includes(
        actor.role as UserRole,
      )
    ) {
      throw new ForbiddenException('Không có quyền xem hồ sơ nhân viên');
    }
    const employee = await this.employees
      .findOne({ user: this.id(actor._id) })
      .lean()
      .exec();
    if (!employee) throw new NotFoundException('Chưa có hồ sơ nhân viên');
    return employee;
  }

  private async source(
    sourceType: AttributionSource,
    sourceId: Types.ObjectId,
    session?: ClientSession,
  ) {
    if (sourceType === AttributionSource.POS) {
      const source = await this.posOrders
        .findById(sourceId)
        .select('createdAt status cashier customerType')
        .session(session ?? null)
        .lean()
        .exec();
      if (!source) throw new NotFoundException('Không tìm thấy đơn POS');
      return {
        createdAt: source.createdAt,
        status: source.status,
        cashierUserId: source.cashier,
        customerType: source.customerType,
      };
    }
    const source = await this.orders
      .findById(sourceId)
      .select('createdAt orderStatus orderSource')
      .session(session ?? null)
      .lean()
      .exec();
    if (!source) throw new NotFoundException('Không tìm thấy đơn online');
    return {
      createdAt: source.createdAt,
      status: source.orderStatus,
      cashierUserId: null,
      orderSource: source.orderSource,
    };
  }

  private async validateParticipants(
    dto: Pick<SaveAttributionDto, 'allocations' | 'accountManagerId'>,
    createdAt: Date,
    session: ClientSession,
  ) {
    const ids = dto.allocations.map((a) => this.id(a.employeeId).toString());
    if (new Set(ids).size !== ids.length)
      throw new BadRequestException('Không được phân bổ trùng nhân viên');
    const total = dto.allocations.reduce((sum, a) => sum + a.shareBps, 0);
    if (
      dto.allocations.some(
        (a) => !Number.isInteger(a.shareBps) || a.shareBps <= 0,
      ) ||
      total > 10000
    ) {
      throw new BadRequestException(
        'Tổng tỷ lệ phân bổ không được vượt quá 100%',
      );
    }
    const allIds = [
      ...new Set([
        ...ids,
        ...(dto.accountManagerId
          ? [this.id(dto.accountManagerId).toString()]
          : []),
      ]),
    ];
    if (!allIds.length) return;
    const saleDay = new Date(new Date(createdAt).getTime() + 7 * 3600000)
      .toISOString()
      .slice(0, 10);
    const count = await this.employees
      .countDocuments({
        _id: { $in: allIds.map((id) => new Types.ObjectId(id)) },
        joinedOn: { $lte: saleDay },
        $or: [{ endedOn: null }, { endedOn: { $gte: saleDay } }],
      })
      .session(session)
      .exec();
    if (count !== allIds.length)
      throw new BadRequestException(
        'Nhân viên phải có hồ sơ và thuộc thời gian làm việc tại ngày bán',
      );
  }

  async getAttribution(
    sourceType: AttributionSource,
    id: string,
    actor: WorkforceActor,
  ) {
    this.assertAdmin(actor);
    const sourceId = this.id(id);
    const source = await this.source(sourceType, sourceId);
    const record = await this.attributions
      .findOne({ sourceType, sourceId })
      .lean()
      .exec();
    const allocatedBps =
      record?.status === AttributionStatus.APPROVED
        ? record.allocations.reduce((sum, a) => sum + a.shareBps, 0)
        : 0;
    return {
      sourceType,
      sourceId,
      source,
      record,
      allocationStatus:
        allocatedBps === 10000
          ? 'ALLOCATED'
          : allocatedBps > 0
            ? 'PARTIAL'
            : 'UNALLOCATED',
      unallocatedBps: 10000 - allocatedBps,
    };
  }

  async saveAttribution(
    sourceType: AttributionSource,
    id: string,
    dto: SaveAttributionDto,
    actor: WorkforceActor,
  ) {
    const actorId = this.assertAdmin(actor);
    const sourceId = this.id(id);
    return this.transaction(async (session) => {
      const source = await this.source(sourceType, sourceId, session);
      await this.validateParticipants(dto, source.createdAt, session);
      const before = await this.attributions
        .findOne({ sourceType, sourceId })
        .session(session)
        .lean()
        .exec();
      if (before?.lockedAt)
        throw new ConflictException(
          'Phân bổ đã khóa theo kỳ; cần chứng từ điều chỉnh',
        );
      if ((before?.revision ?? 0) !== dto.expectedRevision)
        throw new ConflictException(
          'Phân bổ đã thay đổi; tải lại trước khi lưu',
        );
      const values = {
        allocations: dto.allocations.map((a) => ({
          employee: this.id(a.employeeId),
          shareBps: a.shareBps,
        })),
        accountManager: dto.accountManagerId
          ? this.id(dto.accountManagerId)
          : null,
        status: AttributionStatus.DRAFT,
        policyReference: null,
        approvedBy: null,
        approvedAt: null,
      };
      const record = before
        ? await this.attributions
            .findOneAndUpdate(
              {
                _id: before._id,
                revision: dto.expectedRevision,
                lockedAt: null,
              },
              { $set: values, $inc: { revision: 1 } },
              { new: true, runValidators: true, session },
            )
            .exec()
        : (
            await this.attributions.create(
              [{ ...values, sourceType, sourceId, revision: 1 }],
              { session },
            )
          )[0];
      if (!record)
        throw new ConflictException(
          'Phân bổ đã thay đổi; tải lại trước khi lưu',
        );
      await this.audit(
        session,
        'ATTRIBUTION',
        record._id,
        record.revision,
        actorId,
        'SAVE_DRAFT',
        dto.reason,
        before,
        record.toObject(),
      );
      return record.toObject();
    });
  }

  async approveAttribution(
    sourceType: AttributionSource,
    id: string,
    dto: ApproveAttributionDto,
    actor: WorkforceActor,
  ) {
    const actorId = this.assertAdmin(actor);
    const sourceId = this.id(id);
    return this.transaction(async (session) => {
      const source = await this.source(sourceType, sourceId, session);
      const before = await this.attributions
        .findOne({ sourceType, sourceId })
        .session(session)
        .lean()
        .exec();
      if (!before) throw new NotFoundException('Chưa có phân bổ nháp');
      if (before.lockedAt)
        throw new ConflictException(
          'Phân bổ đã khóa theo kỳ; cần chứng từ điều chỉnh',
        );
      await this.validateParticipants(
        {
          allocations: before.allocations.map((a) => ({
            employeeId: a.employee.toString(),
            shareBps: a.shareBps,
          })),
          accountManagerId: before.accountManager?.toString(),
        },
        source.createdAt,
        session,
      );
      const record = await this.attributions
        .findOneAndUpdate(
          {
            _id: before._id,
            revision: dto.expectedRevision,
            status: AttributionStatus.DRAFT,
            lockedAt: null,
          },
          {
            $set: {
              status: AttributionStatus.APPROVED,
              policyReference: dto.policyReference.trim(),
              approvedBy: actorId,
              approvedAt: new Date(),
            },
            $inc: { revision: 1 },
          },
          { new: true, runValidators: true, session },
        )
        .lean()
        .exec();
      if (!record)
        throw new ConflictException(
          'Phân bổ đã đổi hoặc đã duyệt; tải lại dữ liệu',
        );
      await this.audit(
        session,
        'ATTRIBUTION',
        record._id,
        record.revision,
        actorId,
        'APPROVE',
        dto.reason,
        before,
        record,
      );
      return record;
    });
  }

  async history(
    entityType: WorkforceAuditEntity,
    id: string,
    query: WorkforcePageDto,
    actor: WorkforceActor,
  ) {
    this.assertAdmin(actor);
    const filter = { entityType, entityId: this.id(id) };
    const [data, total] = await Promise.all([
      this.audits
        .find(filter)
        .sort({ revision: -1 })
        .skip((query.page - 1) * query.limit)
        .limit(query.limit)
        .lean()
        .exec(),
      this.audits.countDocuments(filter).exec(),
    ]);
    return { data, total, page: query.page, limit: query.limit };
  }
}
