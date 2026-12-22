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
import {
  intervalsOverlap,
  MAX_ATTENDANCE_MS,
  validateInterval,
  vnWorkDate,
  workedMinutes,
} from './attendance-time';
import { assertPeriodsOpen } from './attendance-period';
import {
  AdjustmentQueryDto,
  AssignmentQueryDto,
  AssignShiftDto,
  CreateShiftDto,
  DirectAdjustmentDto,
  RequestAdjustmentDto,
  ReviewAdjustmentDto,
  ShiftQueryDto,
  UpdateShiftDto,
} from './dto/shift.dto';
import {
  AttendanceRecord,
  AttendanceStatus,
} from './schemas/attendance.schema';
import {
  AdjustmentStatus,
  AttendanceAdjustment,
  AttendancePeriodLock,
  ShiftAssignment,
  ShiftDefinition,
} from './schemas/shift.schema';
import {
  Employee,
  WorkforceAudit,
  WorkforceAuditEntity,
} from './schemas/workforce.schema';
import {
  HalfDay,
  LeaveRequest,
  OvertimeRequest,
  RequestStatus,
} from './schemas/leave.schema';
import { leaveDaysWithin, periodBounds } from './leave-days';
import {
  compareToShift,
  graceMinutesFromEnv,
  nextVnDate,
  periodOf,
  previousVnDate,
  ShiftTimes,
  shiftDurationMinutes,
  ShiftWindow,
  shiftWindow,
  validateShiftTimes,
} from './shift-time';
import type { WorkforceActor } from './workforce.service';

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_RANGE_DAYS = 93;
/** Records that still count as worked time (rejected entries are excluded). */
const COUNTED = [
  AttendanceStatus.OPEN,
  AttendanceStatus.SUBMITTED,
  AttendanceStatus.APPROVED,
  AttendanceStatus.ADJUSTED,
];
/** Records an adjustment may be requested on (closed, not rejected). */
const ADJUSTABLE = [
  AttendanceStatus.SUBMITTED,
  AttendanceStatus.APPROVED,
  AttendanceStatus.ADJUSTED,
];

type Lean<T> = T & { _id: Types.ObjectId };

/**
 * WF-TIME-01b: shifts, shift assignment, timesheet, adjustment requests and
 * month locks. Technical foundation only: minutes are reported, but no pay,
 * deduction or penalty is computed. Grace minutes come from config and are
 * NOT an approved policy (default 0).
 */
@Injectable()
export class AttendanceTimeOpsService {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    @InjectModel(Employee.name) private readonly employees: Model<Employee>,
    @InjectModel(AttendanceRecord.name)
    private readonly records: Model<AttendanceRecord>,
    @InjectModel(WorkforceAudit.name)
    private readonly audits: Model<WorkforceAudit>,
    @InjectModel(ShiftDefinition.name)
    private readonly shifts: Model<ShiftDefinition>,
    @InjectModel(ShiftAssignment.name)
    private readonly assignments: Model<ShiftAssignment>,
    @InjectModel(AttendanceAdjustment.name)
    private readonly adjustments: Model<AttendanceAdjustment>,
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

  protected graceMinutes(): number {
    return graceMinutesFromEnv();
  }

  // ---------------------------------------------------------------- guards

  private id(value: string): Types.ObjectId {
    if (!Types.ObjectId.isValid(value))
      throw new BadRequestException('ID không hợp lệ');
    return new Types.ObjectId(value);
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
      'Chỉ quản trị viên được thực hiện thao tác chấm công này',
    );
  }

  private assertSelf(actor: WorkforceActor) {
    return this.assertRoles(
      actor,
      [UserRole.STAFF, UserRole.ADMIN, UserRole.SUPER_ADMIN],
      'Không có quyền chấm công',
    );
  }

  private isAdmin(actor: WorkforceActor) {
    return [UserRole.ADMIN, UserRole.SUPER_ADMIN].includes(
      actor.role as UserRole,
    );
  }

  private range(from: string, to: string) {
    const a = parseVnDayStart(from);
    const b = parseVnDayStart(to);
    if (a > b)
      throw new BadRequestException(
        'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc',
      );
    if (Math.round((b.getTime() - a.getTime()) / DAY_MS) + 1 > MAX_RANGE_DAYS)
      throw new BadRequestException(
        `Khoảng thời gian tối đa ${MAX_RANGE_DAYS} ngày`,
      );
  }

  private async transaction<T>(
    work: (session: ClientSession) => Promise<T>,
  ): Promise<T> {
    try {
      // No non-transaction fallback: data and audit must commit together.
      return await this.connection.transaction(work);
    } catch (error: unknown) {
      const e = error as { code?: number; keyPattern?: object } | null;
      if (e && e.code === 11000) {
        const keys = Object.keys(e.keyPattern ?? {}).join(',');
        if (keys === 'code') throw new ConflictException('Mã ca đã tồn tại');
        if (keys === 'employee,workDate')
          throw new ConflictException(
            'Nhân viên đã được gán ca trong ngày này',
          );
        if (keys === 'record')
          throw new ConflictException(
            'Lượt chấm công đã có yêu cầu điều chỉnh đang chờ duyệt',
          );
        throw new ConflictException('Dữ liệu đã thay đổi; tải lại dữ liệu');
      }
      rethrowIfWriteConflict(error, 'Cập nhật chấm công');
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
    before: object | null,
    after: object,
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

  // ---------------------------------------------------------------- shifts

  async listShifts(query: ShiftQueryDto, actor: WorkforceActor) {
    this.assertAdmin(actor);
    const filter: Record<string, unknown> = {};
    if (query.active !== undefined) filter.active = query.active;
    const [data, total] = await Promise.all([
      this.shifts
        .find(filter)
        .sort({ code: 1 })
        .skip((query.page - 1) * query.limit)
        .limit(query.limit)
        .lean()
        .exec(),
      this.shifts.countDocuments(filter).exec(),
    ]);
    return { data, total, page: query.page, limit: query.limit };
  }

  async createShift(dto: CreateShiftDto, actor: WorkforceActor) {
    const actorId = this.assertAdmin(actor);
    const values = {
      code: dto.code.trim().toUpperCase(),
      name: dto.name.trim(),
      startTime: dto.startTime,
      endTime: dto.endTime,
      overnight: dto.overnight,
      breakMinutes: dto.breakMinutes,
    };
    validateShiftTimes(values);
    return this.transaction(async (session) => {
      const [shift] = await this.shifts.create(
        [{ ...values, active: true, revision: 1 }],
        { session },
      );
      const after = shift.toObject();
      await this.audit(
        session,
        'SHIFT',
        shift._id,
        1,
        actorId,
        'SHIFT_CREATE',
        'Tạo ca làm việc',
        null,
        after,
      );
      return after;
    });
  }

  /** Changes apply to future reads of all assignments; history stays in the audit. */
  async updateShift(id: string, dto: UpdateShiftDto, actor: WorkforceActor) {
    const actorId = this.assertAdmin(actor);
    const shiftId = this.id(id);
    return this.transaction(async (session) => {
      const before = await this.shifts
        .findById(shiftId)
        .session(session)
        .lean()
        .exec();
      if (!before) throw new NotFoundException('Không tìm thấy ca làm việc');
      const next: ShiftTimes = {
        startTime: dto.startTime ?? before.startTime,
        endTime: dto.endTime ?? before.endTime,
        overnight: dto.overnight ?? before.overnight,
        breakMinutes: dto.breakMinutes ?? before.breakMinutes,
      };
      validateShiftTimes(next);
      const set: Record<string, unknown> = { ...next };
      if (dto.name !== undefined) set.name = dto.name.trim();
      if (dto.active !== undefined) set.active = dto.active;
      const updated = await this.shifts
        .findOneAndUpdate(
          { _id: shiftId, revision: dto.expectedRevision },
          { $set: set, $inc: { revision: 1 } },
          { new: true, runValidators: true, session },
        )
        .lean()
        .exec();
      if (!updated)
        throw new ConflictException('Ca làm việc đã thay đổi; tải lại dữ liệu');
      await this.audit(
        session,
        'SHIFT',
        shiftId,
        updated.revision,
        actorId,
        'SHIFT_UPDATE',
        dto.reason,
        before,
        updated,
      );
      return updated;
    });
  }

  // ----------------------------------------------------------- assignments

  async assignShift(dto: AssignShiftDto, actor: WorkforceActor) {
    const actorId = this.assertAdmin(actor);
    const employeeId = this.id(dto.employeeId);
    const shiftId = this.id(dto.shiftId);
    parseVnDayStart(dto.workDate);
    return this.transaction(async (session) => {
      const employee = await this.employees
        .findById(employeeId)
        .session(session)
        .lean()
        .exec();
      if (!employee) throw new NotFoundException('Không tìm thấy nhân viên');
      if (
        employee.joinedOn > dto.workDate ||
        (employee.endedOn && employee.endedOn < dto.workDate)
      )
        throw new BadRequestException(
          'Ngày gán ca nằm ngoài thời gian làm việc của nhân viên',
        );
      const shift = await this.shifts
        .findById(shiftId)
        .session(session)
        .lean()
        .exec();
      if (!shift) throw new NotFoundException('Không tìm thấy ca làm việc');
      if (!shift.active)
        throw new BadRequestException('Ca làm việc đã ngừng sử dụng');
      await assertPeriodsOpen(this.periods, session, [dto.workDate]);

      const before = await this.assignments
        .findOne({ employee: employeeId, workDate: dto.workDate })
        .session(session)
        .lean()
        .exec();
      if (!before) {
        if (dto.expectedRevision !== undefined)
          throw new ConflictException('Ca của ngày này đã thay đổi; tải lại');
        // Unique (employee, workDate) index turns a concurrent duplicate into 409.
        const [created] = await this.assignments.create(
          [
            {
              employee: employeeId,
              workDate: dto.workDate,
              shift: shiftId,
              revision: 1,
            },
          ],
          { session },
        );
        const after = created.toObject();
        await this.audit(
          session,
          'SHIFT_ASSIGNMENT',
          created._id,
          1,
          actorId,
          'SHIFT_ASSIGN',
          dto.reason,
          null,
          after,
        );
        return after;
      }
      if (dto.expectedRevision === undefined)
        throw new ConflictException(
          'Nhân viên đã được gán ca trong ngày này; gửi expectedRevision để đổi ca',
        );
      const updated = await this.assignments
        .findOneAndUpdate(
          { _id: before._id, revision: dto.expectedRevision },
          { $set: { shift: shiftId }, $inc: { revision: 1 } },
          { new: true, runValidators: true, session },
        )
        .lean()
        .exec();
      if (!updated)
        throw new ConflictException('Ca của ngày này đã thay đổi; tải lại');
      await this.audit(
        session,
        'SHIFT_ASSIGNMENT',
        before._id,
        updated.revision,
        actorId,
        'SHIFT_REASSIGN',
        dto.reason,
        before,
        updated,
      );
      return updated;
    });
  }

  async listAssignments(query: AssignmentQueryDto, actor: WorkforceActor) {
    this.assertAdmin(actor);
    const today = vnWorkDate(this.now());
    const to = query.to ?? today;
    const from = query.from ?? to;
    this.range(from, to);
    const filter: Record<string, unknown> = {
      workDate: { $gte: from, $lte: to },
    };
    if (query.employeeId) filter.employee = this.id(query.employeeId);
    const [data, total] = await Promise.all([
      this.assignments
        .find(filter)
        .sort({ workDate: 1 })
        .skip((query.page - 1) * query.limit)
        .limit(query.limit)
        .populate('shift')
        .lean()
        .exec(),
      this.assignments.countDocuments(filter).exec(),
    ]);
    return { data, total, page: query.page, limit: query.limit, from, to };
  }

  // -------------------------------------------------------------- timesheet

  async timesheet(
    employeeId: string,
    from: string,
    to: string,
    actor: WorkforceActor,
  ) {
    this.assertAdmin(actor);
    const employee = await this.employees
      .findById(this.id(employeeId))
      .lean()
      .exec();
    if (!employee) throw new NotFoundException('Không tìm thấy nhân viên');
    return this.buildTimesheet(employee._id, from, to);
  }

  async myTimesheet(from: string, to: string, actor: WorkforceActor) {
    const userId = this.assertSelf(actor);
    // Employee is resolved from the authenticated user, never from the client.
    const employee = await this.employees
      .findOne({ user: userId })
      .lean()
      .exec();
    if (!employee) throw new NotFoundException('Chưa có hồ sơ nhân viên');
    return this.buildTimesheet(employee._id, from, to);
  }

  private async buildTimesheet(
    employeeId: Types.ObjectId,
    from: string,
    to: string,
  ) {
    this.range(from, to);
    const now = this.now();
    const grace = this.graceMinutes();
    const today = vnWorkDate(now);
    const [assignmentRows, recordRows, leaveRows, overtimeRows] =
      await Promise.all([
        this.assignments
          .find({
            employee: employeeId,
            workDate: { $gte: previousVnDate(from), $lte: to },
          })
          .populate('shift')
          .lean()
          .exec(),
        // Next day too: an overnight shift's late clock-in may fall after midnight.
        this.records
          .find({
            employee: employeeId,
            status: { $in: COUNTED },
            workDate: { $gte: from, $lte: nextVnDate(to) },
          })
          .sort({ clockInAt: 1 })
          .lean()
          .exec(),
        // WF-TIME-01c: only APPROVED requests affect the timesheet.
        this.leaves
          .find({
            employee: employeeId,
            status: RequestStatus.APPROVED,
            fromDate: { $lte: to },
            toDate: { $gte: from },
          })
          .lean()
          .exec(),
        this.overtimes
          .find({
            employee: employeeId,
            status: RequestStatus.APPROVED,
            workDate: { $gte: from, $lte: to },
          })
          .lean()
          .exec(),
      ]);
    const leaveOn = new Map<
      string,
      { _id: Types.ObjectId; type: string; halfDay: HalfDay | null }[]
    >();
    for (const l of leaveRows)
      for (
        let d = l.fromDate > from ? l.fromDate : from;
        d <= l.toDate && d <= to;
        d = nextVnDate(d)
      ) {
        const list = leaveOn.get(d) ?? [];
        list.push({ _id: l._id, type: l.type, halfDay: l.halfDay ?? null });
        leaveOn.set(d, list);
      }
    const overtimeOn = new Map<string, number>();
    for (const o of overtimeRows)
      overtimeOn.set(o.workDate, (overtimeOn.get(o.workDate) ?? 0) + o.minutes);
    const shiftOn = new Map<string, Lean<ShiftDefinition>>();
    for (const a of assignmentRows) {
      const s = a.shift as unknown as Lean<ShiftDefinition> | null;
      if (s && typeof s === 'object' && 'startTime' in s)
        shiftOn.set(a.workDate, s);
    }
    const windowOn = (date: string): ShiftWindow | null => {
      const s = shiftOn.get(date);
      return s ? shiftWindow(date, s) : null;
    };

    // Attribute each record to the shift day it belongs to.
    const byDay = new Map<string, Lean<AttendanceRecord>[]>();
    for (const r of recordRows) {
      let day = r.workDate;
      if (!shiftOn.has(day)) {
        const prev = previousVnDate(day);
        const prevShift = shiftOn.get(prev);
        const prevWindow = windowOn(prev);
        if (
          prevShift?.overnight &&
          prevWindow &&
          new Date(r.clockInAt) < prevWindow.end
        )
          day = prev;
      }
      if (day < from || day > to) continue;
      const list = byDay.get(day) ?? [];
      list.push(r);
      byDay.set(day, list);
    }

    const days: Record<string, unknown>[] = [];
    const totals = {
      workedMinutes: 0,
      lateMinutes: 0,
      earlyLeaveMinutes: 0,
      missingClockOutCount: 0,
      scheduledDays: 0,
      workedDays: 0,
      leaveDays: 0,
      leaveDaysByType: {} as Record<string, number>,
      overtimeMinutes: 0,
      absentDays: 0,
    };
    for (const l of leaveRows) {
      const n = leaveDaysWithin(l, from, to);
      totals.leaveDays += n;
      totals.leaveDaysByType[l.type] =
        (totals.leaveDaysByType[l.type] ?? 0) + n;
    }
    for (let day = from; day <= to; day = nextVnDate(day)) {
      const shift = shiftOn.get(day) ?? null;
      const window = windowOn(day);
      const records = byDay.get(day) ?? [];
      const leave = leaveOn.get(day) ?? [];
      const overtimeMinutes = overtimeOn.get(day) ?? 0;
      if (!shift && !records.length && !leave.length && !overtimeMinutes)
        continue;
      // Scheduled, past, nothing recorded and no approved leave (any half).
      const absent = !!shift && !records.length && !leave.length && day < today;
      if (absent) totals.absentDays += 1;
      totals.overtimeMinutes += overtimeMinutes;
      if (shift) totals.scheduledDays += 1;
      if (records.length) totals.workedDays += 1;

      const items = records.map((r) => {
        const open = !r.clockOutAt;
        const dueBy = window
          ? window.end.getTime()
          : new Date(r.clockInAt).getTime() + MAX_ATTENDANCE_MS;
        return {
          _id: r._id,
          status: r.status,
          clockInAt: r.clockInAt,
          clockOutAt: r.clockOutAt,
          workedMinutes: workedMinutes(r.clockInAt, r.clockOutAt),
          missingClockOut: open && now.getTime() > dueBy,
          adjusted: r.status === AttendanceStatus.ADJUSTED,
        };
      });
      const worked = items.reduce((s, i) => s + (i.workedMinutes ?? 0), 0);
      const missing = items.filter((i) => i.missingClockOut).length;
      const inProgress = items.some((i) => !i.clockOutAt && !i.missingClockOut);
      let lateMinutes: number | null = null;
      let earlyLeaveMinutes: number | null = null;
      if (window && items.length) {
        // Span of the day: first clock-in vs shift start, last clock-out vs shift end.
        const first = items[0];
        const anyOpen = items.some((i) => !i.clockOutAt);
        const lastOut = anyOpen
          ? null
          : items.reduce(
              (m, i) =>
                !m || new Date(i.clockOutAt!) > m ? new Date(i.clockOutAt!) : m,
              null as Date | null,
            );
        const cmp = compareToShift(
          { clockInAt: new Date(first.clockInAt), clockOutAt: lastOut },
          window,
          grace,
        );
        lateMinutes = cmp.lateMinutes;
        earlyLeaveMinutes = cmp.earlyLeaveMinutes;
      }
      totals.workedMinutes += worked;
      totals.lateMinutes += lateMinutes ?? 0;
      totals.earlyLeaveMinutes += earlyLeaveMinutes ?? 0;
      totals.missingClockOutCount += missing;
      days.push({
        date: day,
        shift: shift
          ? {
              _id: shift._id,
              code: shift.code,
              name: shift.name,
              startTime: shift.startTime,
              endTime: shift.endTime,
              overnight: shift.overnight,
              breakMinutes: shift.breakMinutes,
              scheduledMinutes: shiftDurationMinutes(shift),
            }
          : null,
        records: items,
        workedMinutes: worked,
        lateMinutes,
        earlyLeaveMinutes,
        missingClockOut: missing > 0,
        inProgress,
        leave,
        overtimeMinutes,
        absent,
      });
    }
    return {
      employeeId,
      from,
      to,
      graceMinutes: grace,
      days,
      totals,
      definition:
        'Phút làm = tổng (giờ ra − giờ vào) của các lượt không bị từ chối, chưa trừ giờ nghỉ. ' +
        'Đi muộn = lượt vào đầu tiên so với giờ bắt đầu ca; về sớm = lượt ra cuối cùng so với giờ kết thúc ca. ' +
        'Ca qua đêm tính theo ngày bắt đầu ca (giờ Việt Nam). ' +
        'Nghỉ phép và tăng ca chỉ tính đơn ĐÃ DUYỆT; ngày nghỉ tính theo ngày lịch, nửa ngày = 0,5. ' +
        'Vắng = ngày đã qua có ca, không có lượt chấm công và không có đơn nghỉ đã duyệt.',
      limitations: [
        'Chỉ báo số phút; KHÔNG áp dụng khấu trừ, phạt hay tính lương.',
        `Số phút cho phép (grace) = ${grace} lấy từ cấu hình WF_TIME_GRACE_MINUTES, CHƯA được chủ cửa hàng phê duyệt.`,
        'Giờ nghỉ của ca chỉ hiển thị, chưa trừ vào phút làm.',
        'Phút tăng ca là số phút đã duyệt trên đơn, không đối chiếu với giờ chấm công; KHÔNG có hệ số/đơn giá.',
        'Không có quỹ phép/định mức: số ngày nghỉ chỉ là số đã duyệt, không phải số còn lại.',
      ],
    };
  }

  // ------------------------------------------------------------ adjustments

  async requestAdjustment(
    recordId: string,
    dto: RequestAdjustmentDto,
    actor: WorkforceActor,
  ) {
    const actorId = this.assertSelf(actor);
    const rid = this.id(recordId);
    const clockInAt = new Date(dto.clockInAt);
    const clockOutAt = new Date(dto.clockOutAt);
    validateInterval(clockInAt, clockOutAt);
    if (clockOutAt.getTime() > this.now().getTime())
      throw new BadRequestException('Giờ ra không được ở tương lai');
    return this.transaction(async (session) => {
      const record = await this.records
        .findById(rid)
        .session(session)
        .lean()
        .exec();
      if (!record) throw new NotFoundException('Không tìm thấy lượt chấm công');
      const employee = await this.employees
        .findById(record.employee)
        .select('user')
        .session(session)
        .lean()
        .exec();
      if (!employee?.user)
        throw new ConflictException(
          'Không xác định được nhân viên của lượt chấm công',
        );
      // Staff may only ask to correct their own records.
      if (
        !this.isAdmin(actor) &&
        employee.user.toString() !== actorId.toString()
      )
        throw new ForbiddenException(
          'Chỉ được yêu cầu điều chỉnh lượt chấm công của mình',
        );
      if (!ADJUSTABLE.includes(record.status))
        throw new ConflictException(
          'Chỉ điều chỉnh lượt chấm công đã kết thúc và chưa bị từ chối',
        );
      if (record.revision !== dto.expectedRevision)
        throw new ConflictException(
          'Lượt chấm công đã thay đổi; tải lại dữ liệu',
        );
      await assertPeriodsOpen(this.periods, session, [
        record.workDate,
        vnWorkDate(clockInAt),
      ]);
      // Partial unique index: one REQUESTED adjustment per record (409 on race).
      const [adj] = await this.adjustments.create(
        [
          {
            record: rid,
            employee: record.employee,
            requestedBy: actorId,
            recordRevision: record.revision,
            clockInAt,
            clockOutAt,
            reason: dto.reason.trim(),
            status: AdjustmentStatus.REQUESTED,
            revision: 1,
          },
        ],
        { session },
      );
      const after = adj.toObject();
      await this.audit(
        session,
        'ATTENDANCE_ADJUSTMENT',
        adj._id,
        1,
        actorId,
        'ADJUSTMENT_REQUEST',
        dto.reason,
        null,
        after,
      );
      return after;
    });
  }

  async reviewAdjustment(
    adjustmentId: string,
    dto: ReviewAdjustmentDto,
    actor: WorkforceActor,
  ) {
    const actorId = this.assertAdmin(actor);
    const aid = this.id(adjustmentId);
    if (
      ![AdjustmentStatus.APPROVED, AdjustmentStatus.REJECTED].includes(
        dto.decision,
      )
    )
      throw new BadRequestException('Quyết định duyệt không hợp lệ');
    return this.transaction(async (session) => {
      const adj = await this.adjustments
        .findById(aid)
        .session(session)
        .lean()
        .exec();
      if (!adj)
        throw new NotFoundException('Không tìm thấy yêu cầu điều chỉnh');
      if (adj.status !== AdjustmentStatus.REQUESTED)
        throw new ConflictException('Yêu cầu điều chỉnh đã được xử lý');
      const employee = await this.employees
        .findById(adj.employee)
        .select('user')
        .session(session)
        .lean()
        .exec();
      // Fail closed: without the employee we cannot rule out self-approval.
      if (!employee?.user)
        throw new ConflictException(
          'Không xác định được nhân viên của yêu cầu; không thể duyệt',
        );
      // No self-approval (requester or employee). Owner decision: SUPER_ADMIN is
      // exempt and may approve a correction it filed or that concerns itself.
      if (
        actor.role !== UserRole.SUPER_ADMIN &&
        (adj.requestedBy.toString() === actorId.toString() ||
          employee.user.toString() === actorId.toString())
      )
        throw new ForbiddenException(
          'Không được tự duyệt yêu cầu điều chỉnh chấm công',
        );

      const now = this.now();
      const decided = await this.adjustments
        .findOneAndUpdate(
          {
            _id: aid,
            revision: dto.expectedRevision,
            status: AdjustmentStatus.REQUESTED,
          },
          {
            $set: {
              status: dto.decision,
              reviewedBy: actorId,
              reviewedAt: now,
              reviewReason: dto.reason.trim(),
            },
            $inc: { revision: 1 },
          },
          { new: true, runValidators: true, session },
        )
        .lean()
        .exec();
      if (!decided)
        throw new ConflictException(
          'Yêu cầu điều chỉnh đã thay đổi; tải lại trước khi duyệt',
        );

      let record: Lean<AttendanceRecord> | null = null;
      if (dto.decision === AdjustmentStatus.APPROVED) {
        record = await this.applyAdjustment(
          session,
          adj,
          actorId,
          dto.reason,
          now,
        );
      }
      await this.audit(
        session,
        'ATTENDANCE_ADJUSTMENT',
        aid,
        decided.revision,
        actorId,
        dto.decision === AdjustmentStatus.APPROVED
          ? 'ADJUSTMENT_APPROVE'
          : 'ADJUSTMENT_REJECT',
        dto.reason,
        adj,
        decided,
      );
      return { adjustment: decided, record };
    });
  }

  /**
   * SUPER_ADMIN corrects a record directly (owner decision): one transaction
   * creates an APPROVED `direct` adjustment and applies it with the same
   * checks as request + approval (interval, not future, status, record CAS,
   * overlap, period lock for old and new workDate). A pending request on the
   * same record then fails its own approval by record-revision CAS.
   */
  async directAdjust(
    recordId: string,
    dto: DirectAdjustmentDto,
    actor: WorkforceActor,
  ) {
    const actorId = this.assertRoles(
      actor,
      [UserRole.SUPER_ADMIN],
      'Chỉ chủ hệ thống (SUPER_ADMIN) được điều chỉnh trực tiếp',
    );
    const rid = this.id(recordId);
    const clockInAt = new Date(dto.clockInAt);
    const clockOutAt = new Date(dto.clockOutAt);
    validateInterval(clockInAt, clockOutAt);
    const now = this.now();
    if (clockOutAt.getTime() > now.getTime())
      throw new BadRequestException('Giờ ra không được ở tương lai');
    const reason = dto.reason.trim();
    if (!reason) throw new BadRequestException('Cần nêu lý do điều chỉnh');
    return this.transaction(async (session) => {
      const record = await this.records
        .findById(rid)
        .session(session)
        .lean()
        .exec();
      if (!record) throw new NotFoundException('Không tìm thấy lượt chấm công');
      if (!ADJUSTABLE.includes(record.status))
        throw new ConflictException(
          'Chỉ điều chỉnh lượt chấm công đã kết thúc và chưa bị từ chối',
        );
      if (record.revision !== dto.expectedRevision)
        throw new ConflictException(
          'Lượt chấm công đã thay đổi; tải lại dữ liệu',
        );
      const [adj] = await this.adjustments.create(
        [
          {
            record: rid,
            employee: record.employee,
            requestedBy: actorId,
            // Client's revision, so the apply CAS also guards against staleness.
            recordRevision: dto.expectedRevision,
            clockInAt,
            clockOutAt,
            reason,
            status: AdjustmentStatus.APPROVED,
            reviewedBy: actorId,
            reviewedAt: now,
            reviewReason: reason,
            direct: true,
            revision: 1,
          },
        ],
        { session },
      );
      const adjustment = adj.toObject() as Lean<AttendanceAdjustment>;
      const updated = await this.applyAdjustment(
        session,
        adjustment,
        actorId,
        reason,
        now,
      );
      await this.audit(
        session,
        'ATTENDANCE_ADJUSTMENT',
        adj._id,
        1,
        actorId,
        'ADJUSTMENT_DIRECT',
        reason,
        null,
        adjustment,
      );
      return { adjustment, record: updated };
    });
  }

  private async applyAdjustment(
    session: ClientSession,
    adj: Lean<AttendanceAdjustment>,
    actorId: Types.ObjectId,
    reason: string,
    now: Date,
  ) {
    const before = await this.records
      .findById(adj.record)
      .session(session)
      .lean()
      .exec();
    if (!before) throw new NotFoundException('Không tìm thấy lượt chấm công');
    if (
      before.revision !== adj.recordRevision ||
      !ADJUSTABLE.includes(before.status)
    )
      throw new ConflictException(
        'Lượt chấm công đã thay đổi sau khi gửi yêu cầu; cần gửi yêu cầu mới',
      );
    const clockInAt = new Date(adj.clockInAt);
    const clockOutAt = new Date(adj.clockOutAt);
    validateInterval(clockInAt, clockOutAt);
    const workDate = vnWorkDate(clockInAt);
    await assertPeriodsOpen(this.periods, session, [before.workDate, workDate]);
    // Serialise with manual entry / other adjustments of the same employee.
    await this.employees
      .updateOne(
        { _id: before.employee },
        { $currentDate: { updatedAt: true } },
        { session },
      )
      .exec();
    const candidates = await this.records
      .find({
        _id: { $ne: before._id },
        employee: before.employee,
        status: { $ne: AttendanceStatus.REJECTED },
        clockInAt: { $lt: clockOutAt },
        $or: [{ clockOutAt: null }, { clockOutAt: { $gt: clockInAt } }],
      })
      .session(session)
      .lean()
      .exec();
    if (
      candidates.some((r) =>
        intervalsOverlap(
          clockInAt,
          clockOutAt,
          new Date(r.clockInAt),
          r.clockOutAt ? new Date(r.clockOutAt) : now,
        ),
      )
    )
      throw new ConflictException(
        'Giờ điều chỉnh trùng với lượt chấm công khác của nhân viên',
      );
    const updated = await this.records
      .findOneAndUpdate(
        { _id: before._id, revision: adj.recordRevision },
        {
          $set: {
            clockInAt,
            clockOutAt,
            workDate,
            status: AttendanceStatus.ADJUSTED,
            reviewedBy: actorId,
            reviewedAt: now,
            // Keep the very first values; later adjustments do not overwrite them.
            original: before.original ?? {
              clockInAt: before.clockInAt,
              clockOutAt: before.clockOutAt,
              workDate: before.workDate,
            },
          },
          $inc: { revision: 1 },
        },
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
      'ATTENDANCE',
      before._id,
      updated.revision,
      actorId,
      'ADJUSTED',
      reason,
      before,
      updated,
    );
    return updated;
  }

  async listAdjustments(query: AdjustmentQueryDto, actor: WorkforceActor) {
    this.assertAdmin(actor);
    const filter: Record<string, unknown> = {};
    if (query.status) filter.status = query.status;
    if (query.employeeId) filter.employee = this.id(query.employeeId);
    const [data, total] = await Promise.all([
      this.adjustments
        .find(filter)
        .sort({ createdAt: -1 })
        .skip((query.page - 1) * query.limit)
        .limit(query.limit)
        .lean()
        .exec(),
      this.adjustments.countDocuments(filter).exec(),
    ]);
    return { data, total, page: query.page, limit: query.limit };
  }

  // ---------------------------------------------------------- period locks

  async listPeriods(actor: WorkforceActor) {
    this.assertAdmin(actor);
    return this.periods
      .find({ locked: true })
      .select('period locked lockedBy lockedAt revision')
      .sort({ period: -1 })
      .lean()
      .exec();
  }

  async lockPeriod(period: string, reason: string, actor: WorkforceActor) {
    const actorId = this.assertAdmin(actor);
    this.assertPeriod(period);
    if (period > periodOf(vnWorkDate(this.now())))
      throw new BadRequestException('Không khóa kỳ trong tương lai');
    return this.transaction(async (session) => {
      const current = await this.ensurePeriod(session, period);
      if (current.locked) throw new ConflictException(`Kỳ ${period} đã khóa`);
      const inPeriod = { workDate: { $regex: `^${period}-` } };
      const unfinished = await this.records
        .countDocuments({
          ...inPeriod,
          status: { $in: [AttendanceStatus.OPEN, AttendanceStatus.SUBMITTED] },
        })
        .session(session)
        .exec();
      if (unfinished > 0)
        throw new ConflictException(
          `Còn ${unfinished} lượt chấm công chưa kết thúc hoặc chưa duyệt trong kỳ ${period}`,
        );
      const pendingIds = await this.adjustments
        .find({ status: AdjustmentStatus.REQUESTED })
        .select('record')
        .session(session)
        .lean()
        .exec();
      if (pendingIds.length) {
        const pending = await this.records
          .countDocuments({
            ...inPeriod,
            _id: { $in: pendingIds.map((p) => p.record) },
          })
          .session(session)
          .exec();
        if (pending > 0)
          throw new ConflictException(
            `Còn ${pending} yêu cầu điều chỉnh chờ duyệt trong kỳ ${period}`,
          );
      }
      // WF-TIME-01c: pending leave/overtime would otherwise be stuck in a locked period.
      const { first, last } = periodBounds(period);
      const [pendingLeave, pendingOvertime] = await Promise.all([
        this.leaves
          .countDocuments({
            status: RequestStatus.REQUESTED,
            fromDate: { $lte: last },
            toDate: { $gte: first },
          })
          .session(session)
          .exec(),
        this.overtimes
          .countDocuments({
            status: RequestStatus.REQUESTED,
            ...inPeriod,
          })
          .session(session)
          .exec(),
      ]);
      if (pendingLeave + pendingOvertime > 0)
        throw new ConflictException(
          `Còn ${pendingLeave} đơn nghỉ và ${pendingOvertime} đơn tăng ca chờ duyệt trong kỳ ${period}`,
        );
      return this.setLock(session, current, true, actorId, reason);
    });
  }

  /** Unlock is restricted to SUPER_ADMIN and always audited with a reason. */
  async unlockPeriod(period: string, reason: string, actor: WorkforceActor) {
    const actorId = this.assertRoles(
      actor,
      [UserRole.SUPER_ADMIN],
      'Chỉ chủ hệ thống (SUPER_ADMIN) được mở khóa kỳ chấm công',
    );
    return this.transaction(async (session) => {
      const current = await this.ensurePeriod(session, period);
      if (!current.locked)
        throw new ConflictException(`Kỳ ${period} chưa khóa`);
      return this.setLock(session, current, false, actorId, reason);
    });
  }

  private assertPeriod(period: string) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period))
      throw new BadRequestException('Kỳ phải theo định dạng YYYY-MM');
  }

  private async ensurePeriod(session: ClientSession, period: string) {
    this.assertPeriod(period);
    const doc = await this.periods
      .findOneAndUpdate(
        { period },
        { $setOnInsert: { period, locked: false, writeSeq: 0, revision: 1 } },
        { upsert: true, new: true, session },
      )
      .lean()
      .exec();
    if (!doc) throw new ConflictException('Không đọc được kỳ chấm công');
    return doc;
  }

  private async setLock(
    session: ClientSession,
    current: Lean<AttendancePeriodLock>,
    locked: boolean,
    actorId: Types.ObjectId,
    reason: string,
  ) {
    const updated = await this.periods
      .findOneAndUpdate(
        { _id: current._id, revision: current.revision, locked: !locked },
        {
          $set: locked
            ? { locked: true, lockedBy: actorId, lockedAt: this.now() }
            : { locked: false, lockedBy: null, lockedAt: null },
          // writeSeq bump makes in-flight attendance writes of this period conflict.
          $inc: { revision: 1, writeSeq: 1 },
        },
        { new: true, session },
      )
      .lean()
      .exec();
    if (!updated)
      throw new ConflictException('Kỳ chấm công đã thay đổi; tải lại dữ liệu');
    await this.audit(
      session,
      'ATTENDANCE_PERIOD',
      current._id,
      updated.revision,
      actorId,
      locked ? 'PERIOD_LOCK' : 'PERIOD_UNLOCK',
      reason,
      current,
      updated,
    );
    return updated;
  }
}
