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
import { parseVnDayStart } from '../../common/utils/date-range.util';
import { rethrowIfWriteConflict } from '../../common/utils/transaction.util';
import { vnWorkDate } from './attendance-time';
import { assertPeriodsOpen } from './attendance-period';
import {
  CancelRequestDto,
  CreateLeaveRequestDto,
  CreateOvertimeRequestDto,
  LeaveSummaryQueryDto,
  MyLeaveSummaryQueryDto,
  MyRequestQueryDto,
  RequestQueryDto,
  ReviewRequestDto,
} from './dto/request.dto';
import { leaveDaysWithin, leaveOverlaps, MAX_LEAVE_DAYS } from './leave-days';
import {
  AttendanceRecord,
  AttendanceStatus,
} from './schemas/attendance.schema';
import { AttendancePeriodLock } from './schemas/shift.schema';
import {
  LeaveRequest,
  OvertimeRequest,
  OvertimeTiming,
  RequestStatus,
} from './schemas/leave.schema';
import {
  Employee,
  WorkforceAudit,
  WorkforceAuditEntity,
} from './schemas/workforce.schema';
import { leaveTypesFromEnv, vnDatesBetween } from './shift-time';
import type { WorkforceActor } from './workforce.service';

/** Requests that still block an overlapping/duplicate request. */
const ACTIVE = [RequestStatus.REQUESTED, RequestStatus.APPROVED];
/** Attendance statuses an overtime request may be linked to. */
const LINKABLE = [
  AttendanceStatus.SUBMITTED,
  AttendanceStatus.APPROVED,
  AttendanceStatus.ADJUSTED,
];
/** How far ahead a request may be filed (calendar days). */
const MAX_AHEAD_DAYS = 366;
const MAX_SUMMARY_DAYS = 366;

type Kind = 'LEAVE' | 'OVERTIME';
export interface RequestBase {
  employee: Types.ObjectId;
  requestedBy: Types.ObjectId;
  status: RequestStatus;
  revision: number;
}
type Lean<T> = T & { _id: Types.ObjectId };

const LABEL: Record<Kind, string> = {
  LEAVE: 'đơn nghỉ phép',
  OVERTIME: 'đơn tăng ca',
};
const ENTITY: Record<Kind, WorkforceAuditEntity> = {
  LEAVE: 'LEAVE_REQUEST',
  OVERTIME: 'OVERTIME_REQUEST',
};

/**
 * WF-TIME-01c: leave and overtime requests with a separate-approver workflow.
 * Requests only: no leave balance/entitlement, no pay, no overtime rate or
 * multiplier. Leave type codes come from WF_LEAVE_TYPES (chưa phê duyệt).
 */
@Injectable()
export class WorkforceRequestsService {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    @InjectModel(Employee.name) private readonly employees: Model<Employee>,
    @InjectModel(AttendanceRecord.name)
    private readonly records: Model<AttendanceRecord>,
    @InjectModel(WorkforceAudit.name)
    private readonly audits: Model<WorkforceAudit>,
    @InjectModel(AttendancePeriodLock.name)
    private readonly periods: Model<AttendancePeriodLock>,
    @InjectModel(LeaveRequest.name)
    private readonly leaves: Model<LeaveRequest>,
    @InjectModel(OvertimeRequest.name)
    private readonly overtimes: Model<OvertimeRequest>,
  ) {}

  protected now(): Date {
    return new Date();
  }

  protected leaveTypes(): string[] {
    return leaveTypesFromEnv();
  }

  // ---------------------------------------------------------------- guards

  private id(value: string): Types.ObjectId {
    if (!Types.ObjectId.isValid(value))
      throw new BadRequestException('ID không hợp lệ');
    return new Types.ObjectId(value);
  }

  private isAdmin(actor: WorkforceActor) {
    return [UserRole.ADMIN, UserRole.SUPER_ADMIN].includes(
      actor.role as UserRole,
    );
  }

  private assertRoles(actor: WorkforceActor, roles: UserRole[], msg: string) {
    if (actor.status === false || !roles.includes(actor.role as UserRole))
      throw new ForbiddenException(msg);
    return this.id(actor._id);
  }

  private assertAdmin(actor: WorkforceActor) {
    return this.assertRoles(
      actor,
      [UserRole.ADMIN, UserRole.SUPER_ADMIN],
      'Chỉ quản trị viên được thực hiện thao tác này',
    );
  }

  private assertSelf(actor: WorkforceActor) {
    return this.assertRoles(
      actor,
      [UserRole.STAFF, UserRole.ADMIN, UserRole.SUPER_ADMIN],
      'Không có quyền gửi đơn',
    );
  }

  private model(kind: Kind): Model<RequestBase> {
    const model: unknown = kind === 'LEAVE' ? this.leaves : this.overtimes;
    return model as Model<RequestBase>;
  }

  private today() {
    return vnWorkDate(this.now());
  }

  private daysBetween(from: string, to: string) {
    return Math.round(
      (parseVnDayStart(to).getTime() - parseVnDayStart(from).getTime()) /
        86_400_000,
    );
  }

  private async transaction<T>(
    work: (session: ClientSession) => Promise<T>,
  ): Promise<T> {
    try {
      // No non-transaction fallback: data and audit must commit together.
      return await this.connection.transaction(work);
    } catch (error: unknown) {
      const e = error as { code?: number } | null;
      if (e && e.code === 11000)
        throw new ConflictException('Dữ liệu đã thay đổi; tải lại dữ liệu');
      rethrowIfWriteConflict(error, 'Cập nhật đơn nhân sự');
      throw error;
    }
  }

  private async audit(
    session: ClientSession,
    kind: Kind,
    entityId: Types.ObjectId,
    revision: number,
    actor: Types.ObjectId,
    action: string,
    reason: string,
    before: object | null,
    after: object,
  ) {
    await this.audits.create(
      [
        {
          entityType: ENTITY[kind],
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

  /**
   * The employee a new request is for. Staff always file for themselves (the
   * employee is resolved from the authenticated user); admins may file for
   * another employee via `employeeId`.
   */
  private async targetEmployee(
    actor: WorkforceActor,
    actorId: Types.ObjectId,
    employeeId: string | undefined,
    session: ClientSession,
  ) {
    const own = await this.employees
      .findOne({ user: actorId })
      .session(session)
      .lean()
      .exec();
    if (employeeId && employeeId !== own?._id.toString()) {
      if (!this.isAdmin(actor))
        throw new ForbiddenException('Chỉ được gửi đơn cho chính mình');
      const other = await this.employees
        .findById(this.id(employeeId))
        .session(session)
        .lean()
        .exec();
      if (!other) throw new NotFoundException('Không tìm thấy nhân viên');
      return other;
    }
    if (!own) throw new NotFoundException('Chưa có hồ sơ nhân viên');
    return own;
  }

  private assertEmployed(employee: Lean<Employee>, from: string, to: string) {
    if (employee.joinedOn > from || (employee.endedOn && employee.endedOn < to))
      throw new BadRequestException(
        'Ngày trong đơn nằm ngoài thời gian làm việc của nhân viên',
      );
  }

  /** Serialise request writes of one employee (overlap/duplicate checks). */
  private async touchEmployee(session: ClientSession, id: Types.ObjectId) {
    await this.employees
      .updateOne(
        { _id: id },
        { $currentDate: { updatedAt: true } },
        { session },
      )
      .exec();
  }

  private datesOf(kind: Kind, doc: Record<string, unknown>): string[] {
    return kind === 'LEAVE'
      ? [doc.fromDate as string, doc.toDate as string]
      : [doc.workDate as string];
  }

  // ----------------------------------------------------------------- leave

  async createLeave(dto: CreateLeaveRequestDto, actor: WorkforceActor) {
    const actorId = this.assertSelf(actor);
    const type = dto.type.trim().toUpperCase();
    if (!this.leaveTypes().includes(type))
      throw new BadRequestException(
        `Loại nghỉ không hợp lệ; cho phép: ${this.leaveTypes().join(', ')}`,
      );
    parseVnDayStart(dto.fromDate);
    parseVnDayStart(dto.toDate);
    if (dto.fromDate > dto.toDate)
      throw new BadRequestException(
        'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc',
      );
    const halfDay = dto.halfDay ?? null;
    if (halfDay && dto.fromDate !== dto.toDate)
      throw new BadRequestException('Nghỉ nửa ngày chỉ áp dụng cho một ngày');
    const span = { fromDate: dto.fromDate, toDate: dto.toDate, halfDay };
    if (vnDatesBetween(dto.fromDate, dto.toDate).length > MAX_LEAVE_DAYS)
      throw new BadRequestException(
        `Một đơn nghỉ tối đa ${MAX_LEAVE_DAYS} ngày`,
      );
    if (this.daysBetween(this.today(), dto.toDate) > MAX_AHEAD_DAYS)
      throw new BadRequestException(
        `Chỉ gửi đơn trước tối đa ${MAX_AHEAD_DAYS} ngày`,
      );

    return this.transaction(async (session) => {
      const employee = await this.targetEmployee(
        actor,
        actorId,
        dto.employeeId,
        session,
      );
      this.assertEmployed(employee, dto.fromDate, dto.toDate);
      await assertPeriodsOpen(this.periods, session, [
        dto.fromDate,
        dto.toDate,
      ]);
      await this.touchEmployee(session, employee._id);
      const candidates = await this.leaves
        .find({
          employee: employee._id,
          status: { $in: ACTIVE },
          fromDate: { $lte: dto.toDate },
          toDate: { $gte: dto.fromDate },
        })
        .session(session)
        .lean()
        .exec();
      const clash = candidates.find((c) => leaveOverlaps(c, span));
      if (clash)
        throw new ConflictException(
          `Trùng với đơn nghỉ ${clash.fromDate}–${clash.toDate} đang chờ duyệt hoặc đã duyệt`,
        );
      const [leave] = await this.leaves.create(
        [
          {
            employee: employee._id,
            requestedBy: actorId,
            type,
            ...span,
            reason: dto.reason.trim(),
            status: RequestStatus.REQUESTED,
            revision: 1,
          },
        ],
        { session },
      );
      const after = leave.toObject();
      await this.audit(
        session,
        'LEAVE',
        leave._id,
        1,
        actorId,
        'LEAVE_REQUEST',
        dto.reason,
        null,
        after,
      );
      return after;
    });
  }

  // -------------------------------------------------------------- overtime

  async createOvertime(dto: CreateOvertimeRequestDto, actor: WorkforceActor) {
    const actorId = this.assertSelf(actor);
    parseVnDayStart(dto.workDate);
    const today = this.today();
    const timing =
      dto.timing ??
      (dto.workDate >= today ? OvertimeTiming.PRE : OvertimeTiming.POST);
    if (timing === OvertimeTiming.PRE && dto.workDate < today)
      throw new BadRequestException(
        'Đăng ký tăng ca trước chỉ áp dụng cho hôm nay hoặc ngày sau',
      );
    if (timing === OvertimeTiming.POST && dto.workDate > today)
      throw new BadRequestException(
        'Khai báo tăng ca sau chỉ áp dụng cho hôm nay hoặc ngày đã qua',
      );
    if (this.daysBetween(today, dto.workDate) > MAX_AHEAD_DAYS)
      throw new BadRequestException(
        `Chỉ gửi đơn trước tối đa ${MAX_AHEAD_DAYS} ngày`,
      );
    if (dto.attendanceRecordId && timing !== OvertimeTiming.POST)
      throw new BadRequestException(
        'Chỉ đơn tăng ca khai báo sau mới gắn với lượt chấm công',
      );

    return this.transaction(async (session) => {
      const employee = await this.targetEmployee(
        actor,
        actorId,
        dto.employeeId,
        session,
      );
      this.assertEmployed(employee, dto.workDate, dto.workDate);
      let attendanceRecord: Types.ObjectId | null = null;
      if (dto.attendanceRecordId) {
        const record = await this.records
          .findById(this.id(dto.attendanceRecordId))
          .session(session)
          .lean()
          .exec();
        if (
          !record ||
          record.employee.toString() !== employee._id.toString() ||
          record.workDate !== dto.workDate ||
          !LINKABLE.includes(record.status)
        )
          throw new BadRequestException(
            'Lượt chấm công phải của cùng nhân viên, cùng ngày và đã kết thúc',
          );
        attendanceRecord = record._id;
      }
      await assertPeriodsOpen(this.periods, session, [dto.workDate]);
      await this.touchEmployee(session, employee._id);
      const duplicate = await this.overtimes
        .countDocuments({
          employee: employee._id,
          workDate: dto.workDate,
          status: { $in: ACTIVE },
        })
        .session(session)
        .exec();
      if (duplicate > 0)
        throw new ConflictException(
          `Đã có đơn tăng ca ngày ${dto.workDate} đang chờ duyệt hoặc đã duyệt`,
        );
      const [ot] = await this.overtimes.create(
        [
          {
            employee: employee._id,
            requestedBy: actorId,
            workDate: dto.workDate,
            minutes: dto.minutes,
            timing,
            attendanceRecord,
            reason: dto.reason.trim(),
            status: RequestStatus.REQUESTED,
            revision: 1,
          },
        ],
        { session },
      );
      const after = ot.toObject();
      await this.audit(
        session,
        'OVERTIME',
        ot._id,
        1,
        actorId,
        'OVERTIME_REQUEST',
        dto.reason,
        null,
        after,
      );
      return after;
    });
  }

  // ---------------------------------------------------- review and cancel

  reviewLeave(id: string, dto: ReviewRequestDto, actor: WorkforceActor) {
    return this.review('LEAVE', id, dto, actor);
  }

  reviewOvertime(id: string, dto: ReviewRequestDto, actor: WorkforceActor) {
    return this.review('OVERTIME', id, dto, actor);
  }

  cancelLeave(id: string, dto: CancelRequestDto, actor: WorkforceActor) {
    return this.cancel('LEAVE', id, dto, actor);
  }

  cancelOvertime(id: string, dto: CancelRequestDto, actor: WorkforceActor) {
    return this.cancel('OVERTIME', id, dto, actor);
  }

  private async review(
    kind: Kind,
    id: string,
    dto: ReviewRequestDto,
    actor: WorkforceActor,
  ) {
    const actorId = this.assertAdmin(actor);
    const rid = this.id(id);
    if (
      ![RequestStatus.APPROVED, RequestStatus.REJECTED].includes(dto.decision)
    )
      throw new BadRequestException('Quyết định duyệt không hợp lệ');
    const model = this.model(kind);
    return this.transaction(async (session) => {
      const before = await model.findById(rid).session(session).lean().exec();
      if (!before) throw new NotFoundException(`Không tìm thấy ${LABEL[kind]}`);
      if (before.status !== RequestStatus.REQUESTED)
        throw new ConflictException(`Không thể duyệt ${LABEL[kind]} đã xử lý`);
      const employee = await this.employees
        .findById(before.employee)
        .select('user')
        .session(session)
        .lean()
        .exec();
      // Fail closed: without the employee we cannot rule out self-approval.
      if (!employee?.user)
        throw new ConflictException(
          `Không xác định được nhân viên của ${LABEL[kind]}; không thể duyệt`,
        );
      // No self-approval, no exemption: neither the requester nor the employee.
      if (
        before.requestedBy.toString() === actorId.toString() ||
        employee.user.toString() === actorId.toString()
      )
        throw new ForbiddenException(`Không được tự duyệt ${LABEL[kind]}`);
      await assertPeriodsOpen(
        this.periods,
        session,
        this.datesOf(kind, before as unknown as Record<string, unknown>),
      );
      const updated = await model
        .findOneAndUpdate(
          {
            _id: rid,
            revision: dto.expectedRevision,
            status: RequestStatus.REQUESTED,
          },
          {
            $set: {
              status: dto.decision,
              reviewedBy: actorId,
              reviewedAt: this.now(),
              reviewReason: dto.reason.trim(),
            },
            $inc: { revision: 1 },
          },
          { new: true, runValidators: true, session },
        )
        .lean()
        .exec();
      if (!updated)
        throw new ConflictException(
          `${LABEL[kind]} đã thay đổi; tải lại trước khi duyệt`,
        );
      await this.audit(
        session,
        kind,
        rid,
        updated.revision,
        actorId,
        `${kind}_${dto.decision === RequestStatus.APPROVED ? 'APPROVE' : 'REJECT'}`,
        dto.reason,
        before,
        updated,
      );
      return updated;
    });
  }

  /** Only the requester may cancel, and only while the request is pending. */
  private async cancel(
    kind: Kind,
    id: string,
    dto: CancelRequestDto,
    actor: WorkforceActor,
  ) {
    const actorId = this.assertSelf(actor);
    const rid = this.id(id);
    const model = this.model(kind);
    return this.transaction(async (session) => {
      const before = await model.findById(rid).session(session).lean().exec();
      if (!before) throw new NotFoundException(`Không tìm thấy ${LABEL[kind]}`);
      if (before.requestedBy.toString() !== actorId.toString())
        throw new ForbiddenException(`Chỉ người gửi được hủy ${LABEL[kind]}`);
      if (before.status !== RequestStatus.REQUESTED)
        throw new ConflictException(
          `Chỉ hủy được ${LABEL[kind]} đang chờ duyệt`,
        );
      await assertPeriodsOpen(
        this.periods,
        session,
        this.datesOf(kind, before as unknown as Record<string, unknown>),
      );
      const updated = await model
        .findOneAndUpdate(
          {
            _id: rid,
            revision: dto.expectedRevision,
            status: RequestStatus.REQUESTED,
          },
          { $set: { status: RequestStatus.CANCELLED }, $inc: { revision: 1 } },
          { new: true, runValidators: true, session },
        )
        .lean()
        .exec();
      if (!updated)
        throw new ConflictException(`${LABEL[kind]} đã thay đổi; tải lại`);
      await this.audit(
        session,
        kind,
        rid,
        updated.revision,
        actorId,
        `${kind}_CANCEL`,
        dto.reason,
        before,
        updated,
      );
      return updated;
    });
  }

  // ------------------------------------------------------------------ lists

  listLeave(query: RequestQueryDto, actor: WorkforceActor) {
    this.assertAdmin(actor);
    return this.list('LEAVE', query, query.employeeId);
  }

  listOvertime(query: RequestQueryDto, actor: WorkforceActor) {
    this.assertAdmin(actor);
    return this.list('OVERTIME', query, query.employeeId);
  }

  async myLeave(query: MyRequestQueryDto, actor: WorkforceActor) {
    const employee = await this.ownEmployee(actor);
    return this.list('LEAVE', query, employee._id.toString());
  }

  async myOvertime(query: MyRequestQueryDto, actor: WorkforceActor) {
    const employee = await this.ownEmployee(actor);
    return this.list('OVERTIME', query, employee._id.toString());
  }

  private async ownEmployee(actor: WorkforceActor) {
    const userId = this.assertSelf(actor);
    const employee = await this.employees
      .findOne({ user: userId })
      .lean()
      .exec();
    if (!employee) throw new NotFoundException('Chưa có hồ sơ nhân viên');
    return employee;
  }

  private async list(
    kind: Kind,
    query: MyRequestQueryDto & { from?: string; to?: string },
    employeeId?: string,
  ) {
    const filter: Record<string, unknown> = {};
    if (query.status) filter.status = query.status;
    if (employeeId) filter.employee = this.id(employeeId);
    if (query.from || query.to) {
      const from = query.from ?? '0000-01-01';
      const to = query.to ?? '9999-12-31';
      if (from > to)
        throw new BadRequestException(
          'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc',
        );
      if (kind === 'LEAVE') {
        filter.fromDate = { $lte: to };
        filter.toDate = { $gte: from };
      } else filter.workDate = { $gte: from, $lte: to };
    }
    const model = this.model(kind);
    const [data, total] = await Promise.all([
      model
        .find(filter)
        .sort({ createdAt: -1 })
        .skip((query.page - 1) * query.limit)
        .limit(query.limit)
        .lean()
        .exec(),
      model.countDocuments(filter).exec(),
    ]);
    return { data, total, page: query.page, limit: query.limit };
  }

  // ---------------------------------------------------------------- summary

  async leaveSummary(query: LeaveSummaryQueryDto, actor: WorkforceActor) {
    this.assertAdmin(actor);
    const employee = await this.employees
      .findById(this.id(query.employeeId))
      .lean()
      .exec();
    if (!employee) throw new NotFoundException('Không tìm thấy nhân viên');
    return this.summarize(employee._id, query.from, query.to);
  }

  async myLeaveSummary(query: MyLeaveSummaryQueryDto, actor: WorkforceActor) {
    const employee = await this.ownEmployee(actor);
    return this.summarize(employee._id, query.from, query.to);
  }

  /** Counts of APPROVED leave days per type in a range. Not a balance. */
  private async summarize(
    employeeId: Types.ObjectId,
    from: string,
    to: string,
  ) {
    parseVnDayStart(from);
    parseVnDayStart(to);
    if (from > to)
      throw new BadRequestException(
        'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc',
      );
    if (this.daysBetween(from, to) + 1 > MAX_SUMMARY_DAYS)
      throw new BadRequestException(
        `Khoảng thời gian tối đa ${MAX_SUMMARY_DAYS} ngày`,
      );
    const rows = await this.leaves
      .find({
        employee: employeeId,
        status: RequestStatus.APPROVED,
        fromDate: { $lte: to },
        toDate: { $gte: from },
      })
      .lean()
      .exec();
    const byType: Record<string, number> = {};
    for (const type of this.leaveTypes()) byType[type] = 0;
    for (const r of rows)
      byType[r.type] = (byType[r.type] ?? 0) + leaveDaysWithin(r, from, to);
    const totalDays = Object.values(byType).reduce((s, d) => s + d, 0);
    return {
      employeeId,
      from,
      to,
      approvedDaysByType: byType,
      totalApprovedDays: totalDays,
      requestCount: rows.length,
      definition:
        'Số ngày nghỉ ĐÃ DUYỆT trong khoảng, tính theo ngày lịch (giờ Việt Nam); nghỉ nửa ngày = 0,5.',
      limitations: [
        'Không phải số ngày phép còn lại: hệ thống chưa có định mức/quỹ phép.',
        'Tính theo ngày lịch, chưa trừ ngày nghỉ cuối tuần hay ngày lễ.',
        `Danh sách loại nghỉ (${this.leaveTypes().join(', ')}) lấy từ cấu hình WF_LEAVE_TYPES, CHƯA được phê duyệt.`,
      ],
    };
  }
}
