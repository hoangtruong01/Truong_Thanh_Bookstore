import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import { UserRole } from '../../common/enums';
import { parseVnDayStart } from '../../common/utils/date-range.util';
import {
  intervalsOverlap,
  MAX_ATTENDANCE_MS,
  validateInterval,
  vnWorkDate,
  workedMinutes,
} from './attendance-time';
import {
  AttendanceQueryDto,
  CreateManualAttendanceDto,
  MyAttendanceQueryDto,
  ReviewAttendanceDto,
} from './dto/attendance.dto';
import { WorkforcePageDto } from './dto/workforce.dto';
import {
  AttendanceRecord,
  AttendanceSource,
  AttendanceStatus,
} from './schemas/attendance.schema';
import {
  Employee,
  EmploymentStatus,
  WorkforceAudit,
} from './schemas/workforce.schema';
import {
  AttendancePeriodLock,
  AttendancePeriodLockSchema,
} from './schemas/shift.schema';
import { assertPeriodsOpen } from './attendance-period';
import type { WorkforceActor } from './workforce.service';

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_RANGE_DAYS = 31;
const MAX_RANGE_DAYS = 93;

/**
 * WF-TIME-01a: raw attendance evidence (clock-in/out, manual entry, review).
 * Deliberately no pay, overtime, break, rounding or lateness rules: those are
 * owner policies that have not been decided. Only raw minutes are derived.
 */
@Injectable()
export class AttendanceService {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    @InjectModel(Employee.name) private readonly employees: Model<Employee>,
    @InjectModel(AttendanceRecord.name)
    private readonly records: Model<AttendanceRecord>,
    @InjectModel(WorkforceAudit.name)
    private readonly audits: Model<WorkforceAudit>,
    // WF-TIME-01b: locked months reject every attendance write (409).
    // Optional only for direct construction (older callers/tests); see `periods`.
    @Optional()
    @InjectModel(AttendancePeriodLock.name)
    private readonly periodModel?: Model<AttendancePeriodLock>,
  ) {}

  /** Never skipped: without an injected model the same connection's model is used. */
  private get periods(): Model<AttendancePeriodLock> {
    if (this.periodModel) return this.periodModel;
    const name = AttendancePeriodLock.name;
    return (this.connection.models?.[name] ??
      this.connection.model(
        name,
        AttendancePeriodLockSchema,
      )) as Model<AttendancePeriodLock>;
  }

  /** Server clock; overridable in tests. Client-supplied times are never used for self clock-in/out. */
  protected now(): Date {
    return new Date();
  }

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
        'Chỉ quản trị viên được nhập và duyệt chấm công',
      );
    }
    return this.id(actor._id);
  }

  private assertSelf(actor: WorkforceActor): Types.ObjectId {
    if (
      actor.status === false ||
      ![UserRole.STAFF, UserRole.ADMIN, UserRole.SUPER_ADMIN].includes(
        actor.role as UserRole,
      )
    ) {
      throw new ForbiddenException('Không có quyền chấm công');
    }
    return this.id(actor._id);
  }

  private inEmployment(employee: Employee, workDate: string): boolean {
    return (
      employee.joinedOn <= workDate &&
      (!employee.endedOn || employee.endedOn >= workDate)
    );
  }

  private withMinutes<T extends AttendanceRecord>(record: T) {
    return {
      ...record,
      workedMinutes: workedMinutes(record.clockInAt, record.clockOutAt),
    };
  }

  /** Inclusive VN-date range on workDate; default last 31 days, max 93. */
  private range(query: { from?: string; to?: string }) {
    const today = vnWorkDate(this.now());
    const to = query.to ?? today;
    const toStart = parseVnDayStart(to);
    const from =
      query.from ??
      vnWorkDate(
        new Date(toStart.getTime() + (1 - DEFAULT_RANGE_DAYS) * DAY_MS),
      );
    const fromStart = parseVnDayStart(from);
    if (fromStart > toStart)
      throw new BadRequestException(
        'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc',
      );
    const days =
      Math.round((toStart.getTime() - fromStart.getTime()) / DAY_MS) + 1;
    if (days > MAX_RANGE_DAYS)
      throw new BadRequestException(
        `Khoảng thời gian tối đa ${MAX_RANGE_DAYS} ngày`,
      );
    return { from, to };
  }

  private async transaction<T>(
    work: (session: ClientSession) => Promise<T>,
  ): Promise<T> {
    try {
      // No non-transaction fallback: attendance and audit must commit together.
      return await this.connection.transaction(work);
    } catch (error: unknown) {
      if (
        error &&
        typeof error === 'object' &&
        'code' in error &&
        error.code === 11000
      ) {
        const keys =
          'keyPattern' in error &&
          error.keyPattern &&
          typeof error.keyPattern === 'object'
            ? Object.keys(error.keyPattern)
            : [];
        // Only the partial unique index on OPEN records is keyed by employee alone.
        if (keys.length === 1 && keys[0] === 'employee')
          throw new ConflictException(
            'Bạn đang có một lượt chấm công chưa kết thúc',
          );
        throw new ConflictException(
          'Dữ liệu chấm công đã thay đổi; tải lại dữ liệu',
        );
      }
      throw error;
    }
  }

  private async audit(
    session: ClientSession,
    entityId: Types.ObjectId,
    revision: number,
    actor: Types.ObjectId,
    action: string,
    reason: string,
    before: AttendanceRecord | null,
    after: AttendanceRecord,
  ) {
    await this.audits.create(
      [
        {
          entityType: 'ATTENDANCE',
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

  private async myEmployee(userId: Types.ObjectId, session?: ClientSession) {
    const employee = await this.employees
      .findOne({ user: userId })
      .session(session ?? null)
      .lean()
      .exec();
    if (!employee) throw new NotFoundException('Chưa có hồ sơ nhân viên');
    return employee;
  }

  async clockIn(actor: WorkforceActor, note?: string) {
    const userId = this.assertSelf(actor);
    const now = this.now();
    const workDate = vnWorkDate(now);
    return this.transaction(async (session) => {
      // Employee is resolved from the authenticated user, never from the client.
      const employee = await this.myEmployee(userId, session);
      if (employee.status !== EmploymentStatus.ACTIVE)
        throw new BadRequestException(
          'Chỉ nhân viên đang làm việc được chấm công',
        );
      if (!this.inEmployment(employee, workDate))
        throw new BadRequestException(
          'Ngày chấm công nằm ngoài thời gian làm việc',
        );
      await assertPeriodsOpen(this.periods, session, [workDate]);
      const [record] = await this.records.create(
        [
          {
            employee: employee._id,
            workDate,
            clockInAt: now,
            clockOutAt: null,
            source: AttendanceSource.SELF,
            status: AttendanceStatus.OPEN,
            note: note?.trim() || null,
            revision: 1,
          },
        ],
        { session },
      );
      const after = record.toObject();
      await this.audit(
        session,
        record._id,
        1,
        userId,
        'CLOCK_IN',
        'Tự chấm công vào',
        null,
        after,
      );
      return this.withMinutes(after);
    });
  }

  async clockOut(actor: WorkforceActor, note?: string) {
    const userId = this.assertSelf(actor);
    const now = this.now();
    return this.transaction(async (session) => {
      const employee = await this.myEmployee(userId, session);
      const before = await this.records
        .findOne({ employee: employee._id, status: AttendanceStatus.OPEN })
        .session(session)
        .lean()
        .exec();
      if (!before)
        throw new NotFoundException('Không có lượt chấm công đang mở');
      if (
        now.getTime() - new Date(before.clockInAt).getTime() >
        MAX_ATTENDANCE_MS
      )
        throw new BadRequestException(
          'Lượt chấm công đã quá 24 giờ; liên hệ quản trị viên để nhập thủ công',
        );
      validateInterval(new Date(before.clockInAt), now);
      await assertPeriodsOpen(this.periods, session, [before.workDate]);
      const set: Record<string, unknown> = {
        clockOutAt: now,
        status: AttendanceStatus.SUBMITTED,
      };
      // A clock-out note replaces the clock-in note; the audit keeps the previous value.
      if (note?.trim()) set.note = note.trim();
      const updated = await this.records
        .findOneAndUpdate(
          {
            _id: before._id,
            revision: before.revision,
            status: AttendanceStatus.OPEN,
          },
          { $set: set, $inc: { revision: 1 } },
          { new: true, runValidators: true, session },
        )
        .lean()
        .exec();
      if (!updated)
        throw new ConflictException(
          'Lượt chấm công đã thay đổi; tải lại dữ liệu',
        );
      await this.audit(
        session,
        updated._id,
        updated.revision,
        userId,
        'CLOCK_OUT',
        'Tự chấm công ra',
        before,
        updated,
      );
      return this.withMinutes(updated);
    });
  }

  async myRecords(actor: WorkforceActor, query: MyAttendanceQueryDto) {
    const userId = this.assertSelf(actor);
    const employee = await this.myEmployee(userId);
    const { from, to } = this.range(query);
    const filter = {
      employee: employee._id,
      workDate: { $gte: from, $lte: to },
    };
    const [data, total] = await Promise.all([
      this.records
        .find(filter)
        .sort({ clockInAt: -1 })
        .skip((query.page - 1) * query.limit)
        .limit(query.limit)
        .lean()
        .exec(),
      this.records.countDocuments(filter).exec(),
    ]);
    return {
      data: data.map((r) => this.withMinutes(r)),
      total,
      page: query.page,
      limit: query.limit,
      from,
      to,
    };
  }

  async createManual(dto: CreateManualAttendanceDto, actor: WorkforceActor) {
    const actorId = this.assertAdmin(actor);
    const employeeId = this.id(dto.employeeId);
    const clockInAt = new Date(dto.clockInAt);
    const clockOutAt = new Date(dto.clockOutAt);
    validateInterval(clockInAt, clockOutAt);
    const now = this.now();
    if (clockOutAt.getTime() > now.getTime())
      throw new BadRequestException('Giờ ra không được ở tương lai');
    const workDate = vnWorkDate(clockInAt);
    return this.transaction(async (session) => {
      const employee = await this.employees
        .findById(employeeId)
        .session(session)
        .lean()
        .exec();
      if (!employee) throw new NotFoundException('Không tìm thấy nhân viên');
      if (!this.inEmployment(employee, workDate))
        throw new BadRequestException(
          'Ngày chấm công nằm ngoài thời gian làm việc của nhân viên',
        );
      await assertPeriodsOpen(this.periods, session, [workDate]);
      // Serialise manual entries per employee: two concurrent transactions that both
      // write this employee document get a WriteConflict, so the retried one sees the
      // other's record in the overlap check below (inserts alone would not conflict).
      await this.employees
        .updateOne(
          { _id: employeeId },
          { $currentDate: { updatedAt: true } },
          { session },
        )
        .exec();
      // Candidates: non-rejected records starting before the new end that are
      // still open or end after the new start. Open records extend to now.
      const candidates = await this.records
        .find({
          employee: employeeId,
          status: { $ne: AttendanceStatus.REJECTED },
          clockInAt: { $lt: clockOutAt },
          $or: [{ clockOutAt: null }, { clockOutAt: { $gt: clockInAt } }],
        })
        .session(session)
        .lean()
        .exec();
      const overlap = candidates.some((r) =>
        intervalsOverlap(
          clockInAt,
          clockOutAt,
          new Date(r.clockInAt),
          r.clockOutAt ? new Date(r.clockOutAt) : now,
        ),
      );
      if (overlap)
        throw new ConflictException(
          'Khoảng thời gian trùng với lượt chấm công khác của nhân viên',
        );
      const [record] = await this.records.create(
        [
          {
            employee: employeeId,
            workDate,
            clockInAt,
            clockOutAt,
            source: AttendanceSource.MANUAL,
            status: AttendanceStatus.SUBMITTED,
            note: dto.note?.trim() || null,
            revision: 1,
          },
        ],
        { session },
      );
      const after = record.toObject();
      await this.audit(
        session,
        record._id,
        1,
        actorId,
        'MANUAL_CREATE',
        dto.reason,
        null,
        after,
      );
      return this.withMinutes(after);
    });
  }

  async review(id: string, dto: ReviewAttendanceDto, actor: WorkforceActor) {
    const actorId = this.assertAdmin(actor);
    const recordId = this.id(id);
    if (
      ![AttendanceStatus.APPROVED, AttendanceStatus.REJECTED].includes(
        dto.decision,
      )
    )
      throw new BadRequestException('Quyết định duyệt không hợp lệ');
    return this.transaction(async (session) => {
      const before = await this.records
        .findById(recordId)
        .session(session)
        .lean()
        .exec();
      if (!before) throw new NotFoundException('Không tìm thấy lượt chấm công');
      if (before.status !== AttendanceStatus.SUBMITTED)
        throw new ConflictException('Chỉ duyệt lượt chấm công đã gửi');
      const employee = await this.employees
        .findById(before.employee)
        .select('user')
        .session(session)
        .lean()
        .exec();
      // Fail closed: without the employee we cannot rule out self-approval.
      if (!employee?.user)
        throw new ConflictException(
          'Không xác định được nhân viên của lượt chấm công; không thể duyệt',
        );
      // Self-approval is forbidden. SUPER_ADMIN is exempt so a single-owner shop
      // (where the owner is also the only admin) can still close its own records;
      // the audit row still records who approved what.
      if (
        employee.user.toString() === actorId.toString() &&
        actor.role !== UserRole.SUPER_ADMIN
      )
        throw new ForbiddenException('Không được tự duyệt chấm công của mình');
      await assertPeriodsOpen(this.periods, session, [before.workDate]);
      const updated = await this.records
        .findOneAndUpdate(
          {
            _id: recordId,
            revision: dto.expectedRevision,
            status: AttendanceStatus.SUBMITTED,
          },
          {
            $set: {
              status: dto.decision,
              reviewedBy: actorId,
              reviewedAt: this.now(),
            },
            $inc: { revision: 1 },
          },
          { new: true, runValidators: true, session },
        )
        .lean()
        .exec();
      if (!updated)
        throw new ConflictException(
          'Lượt chấm công đã thay đổi; tải lại trước khi duyệt',
        );
      await this.audit(
        session,
        recordId,
        updated.revision,
        actorId,
        dto.decision,
        dto.reason,
        before,
        updated,
      );
      return this.withMinutes(updated);
    });
  }

  async list(query: AttendanceQueryDto, actor: WorkforceActor) {
    this.assertAdmin(actor);
    const { from, to } = this.range(query);
    const filter: Record<string, unknown> = {
      workDate: { $gte: from, $lte: to },
    };
    if (query.employeeId) filter.employee = this.id(query.employeeId);
    if (query.status) filter.status = query.status;
    const limit = Math.min(query.limit, 100);
    const [data, total] = await Promise.all([
      this.records
        .find(filter)
        .sort({ clockInAt: -1 })
        .skip((query.page - 1) * limit)
        .limit(limit)
        .populate('employee', 'employeeCode department position user')
        .lean()
        .exec(),
      this.records.countDocuments(filter).exec(),
    ]);
    return {
      data: data.map((r) => this.withMinutes(r)),
      total,
      page: query.page,
      limit,
      from,
      to,
    };
  }

  async history(id: string, query: WorkforcePageDto, actor: WorkforceActor) {
    this.assertAdmin(actor);
    const filter = { entityType: 'ATTENDANCE', entityId: this.id(id) };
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
