/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/unbound-method */
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { AttendanceTimeOpsService } from './attendance-time-ops.service';
import {
  AttendanceTimeOpsController,
  ShiftController,
} from './attendance-time-ops.controller';
import { AttendanceService } from './attendance.service';
import { UserRole } from '../../common/enums';
import { ROLES_KEY } from '../../common/decorators/roles.decorator';
import {
  Employee,
  EmploymentStatus,
  WorkforceAudit,
} from './schemas/workforce.schema';
import {
  AttendanceRecord,
  AttendanceSource,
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
  HalfDay,
  LeaveRequest,
  OvertimeRequest,
  RequestStatus,
} from './schemas/leave.schema';

const query = (value: unknown) => ({
  select: jest.fn().mockReturnThis(),
  session: jest.fn().mockReturnThis(),
  lean: jest.fn().mockReturnThis(),
  populate: jest.fn().mockReturnThis(),
  sort: jest.fn().mockReturnThis(),
  skip: jest.fn().mockReturnThis(),
  limit: jest.fn().mockReturnThis(),
  exec: jest.fn().mockResolvedValue(value),
});

// 2026-12-22 09:00 Vietnam time.
const NOW = new Date('2026-12-22T02:00:00.000Z');

class TestOps extends AttendanceTimeOpsService {
  grace = 0;
  protected now() {
    return NOW;
  }
  protected graceMinutes() {
    return this.grace;
  }
}

describe('WF-TIME-01b: shifts, timesheet, adjustments, period lock', () => {
  let service: TestOps;
  const admin = { _id: new Types.ObjectId().toString(), role: UserRole.ADMIN };
  const admin2 = { _id: new Types.ObjectId().toString(), role: UserRole.ADMIN };
  const superAdmin = {
    _id: new Types.ObjectId().toString(),
    role: UserRole.SUPER_ADMIN,
  };
  const staff = { _id: new Types.ObjectId().toString(), role: UserRole.STAFF };
  const otherStaff = {
    _id: new Types.ObjectId().toString(),
    role: UserRole.STAFF,
  };
  const employeeId = new Types.ObjectId();
  const recordId = new Types.ObjectId();
  const adjustmentId = new Types.ObjectId();
  const shiftId = new Types.ObjectId();
  const employee = {
    _id: employeeId,
    user: new Types.ObjectId(staff._id),
    status: EmploymentStatus.ACTIVE,
    joinedOn: '2026-01-01',
    endedOn: null,
  };
  const record = {
    _id: recordId,
    employee: employeeId,
    workDate: '2026-12-21',
    clockInAt: new Date('2026-12-21T01:10:00Z'),
    clockOutAt: new Date('2026-12-21T10:00:00Z'),
    source: AttendanceSource.SELF,
    status: AttendanceStatus.APPROVED,
    original: null,
    revision: 3,
  };
  const pending = {
    _id: adjustmentId,
    record: recordId,
    employee: employeeId,
    requestedBy: new Types.ObjectId(staff._id),
    recordRevision: 3,
    clockInAt: new Date('2026-12-21T01:00:00Z'),
    clockOutAt: new Date('2026-12-21T10:00:00Z'),
    reason: 'Quên bấm giờ vào',
    status: AdjustmentStatus.REQUESTED,
    revision: 1,
  };
  const dayShift = {
    _id: shiftId,
    code: 'SANG',
    name: 'Ca sáng',
    startTime: '08:00',
    endTime: '17:00',
    overnight: false,
    breakMinutes: 60,
    active: true,
    revision: 1,
  };
  const nightShift = {
    ...dayShift,
    code: 'DEM',
    startTime: '22:00',
    endTime: '06:00',
    overnight: true,
    breakMinutes: 30,
  };

  const session = { marker: 'tx' };
  const connection = { transaction: jest.fn() };
  const model = () => ({
    find: jest.fn(),
    findOne: jest.fn(),
    findById: jest.fn(),
    findOneAndUpdate: jest.fn(),
    updateOne: jest.fn(),
    countDocuments: jest.fn(),
    create: jest.fn(),
  });
  let employees: ReturnType<typeof model>;
  let records: ReturnType<typeof model>;
  let audits: ReturnType<typeof model>;
  let shifts: ReturnType<typeof model>;
  let assignments: ReturnType<typeof model>;
  let adjustments: ReturnType<typeof model>;
  let periods: ReturnType<typeof model>;
  let leaves: ReturnType<typeof model>;
  let overtimes: ReturnType<typeof model>;

  const created = (doc: object) => [
    { ...doc, _id: new Types.ObjectId(), toObject: () => ({ ...doc }) },
  ];

  beforeEach(async () => {
    jest.clearAllMocks();
    employees = model();
    records = model();
    audits = model();
    shifts = model();
    assignments = model();
    adjustments = model();
    periods = model();
    leaves = model();
    overtimes = model();
    leaves.find.mockReturnValue(query([]));
    leaves.countDocuments.mockReturnValue(query(0));
    overtimes.find.mockReturnValue(query([]));
    overtimes.countDocuments.mockReturnValue(query(0));
    connection.transaction.mockImplementation((work: (s: unknown) => unknown) =>
      work(session),
    );
    employees.findById.mockReturnValue(query(employee));
    employees.findOne.mockReturnValue(query(employee));
    employees.updateOne.mockReturnValue(query({}));
    records.findById.mockReturnValue(query(record));
    records.find.mockReturnValue(query([]));
    records.countDocuments.mockReturnValue(query(0));
    records.findOneAndUpdate.mockImplementation((_f: unknown, u: any) =>
      query({ ...record, ...u.$set, revision: record.revision + 1 }),
    );
    audits.create.mockResolvedValue([]);
    shifts.findById.mockReturnValue(query(dayShift));
    shifts.create.mockImplementation(([doc]: any[]) => created(doc));
    assignments.findOne.mockReturnValue(query(null));
    assignments.find.mockReturnValue(query([]));
    assignments.create.mockImplementation(([doc]: any[]) => created(doc));
    adjustments.findById.mockReturnValue(query(pending));
    adjustments.find.mockReturnValue(query([]));
    adjustments.create.mockImplementation(([doc]: any[]) => created(doc));
    adjustments.findOneAndUpdate.mockImplementation((_f: unknown, u: any) =>
      query({ ...pending, ...u.$set, revision: 2 }),
    );
    periods.findOneAndUpdate.mockReturnValue(
      query({
        _id: new Types.ObjectId(),
        period: '2026-12',
        locked: false,
        revision: 1,
      }),
    );

    const module = await Test.createTestingModule({
      providers: [
        { provide: AttendanceTimeOpsService, useClass: TestOps },
        { provide: getConnectionToken(), useValue: connection },
        { provide: getModelToken(Employee.name), useValue: employees },
        { provide: getModelToken(AttendanceRecord.name), useValue: records },
        { provide: getModelToken(WorkforceAudit.name), useValue: audits },
        { provide: getModelToken(ShiftDefinition.name), useValue: shifts },
        { provide: getModelToken(ShiftAssignment.name), useValue: assignments },
        {
          provide: getModelToken(AttendanceAdjustment.name),
          useValue: adjustments,
        },
        {
          provide: getModelToken(AttendancePeriodLock.name),
          useValue: periods,
        },
        { provide: getModelToken(LeaveRequest.name), useValue: leaves },
        { provide: getModelToken(OvertimeRequest.name), useValue: overtimes },
      ],
    }).compile();
    service = module.get(AttendanceTimeOpsService);
  });

  const lockedPeriod = () =>
    periods.findOneAndUpdate.mockReturnValue(
      query({
        _id: new Types.ObjectId(),
        period: '2026-12',
        locked: true,
        revision: 2,
      }),
    );

  describe('permissions', () => {
    it('staff cannot manage shifts, assignments, adjustments review or locks', async () => {
      await expect(
        service.createShift(
          {
            code: 'X',
            name: 'X',
            startTime: '08:00',
            endTime: '17:00',
            overnight: false,
            breakMinutes: 0,
          },
          staff,
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        service.assignShift(
          {
            employeeId: String(employeeId),
            workDate: '2026-12-22',
            shiftId: String(shiftId),
            reason: 'Phân ca',
          },
          staff,
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        service.reviewAdjustment(
          String(adjustmentId),
          {
            decision: AdjustmentStatus.APPROVED,
            reason: 'Đồng ý',
            expectedRevision: 1,
          },
          staff,
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        service.lockPeriod('2026-11', 'Chốt kỳ', staff),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        service.timesheet(
          String(employeeId),
          '2026-12-01',
          '2026-12-21',
          staff,
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(shifts.create).not.toHaveBeenCalled();
      expect(audits.create).not.toHaveBeenCalled();
    });

    it('unlock is SUPER_ADMIN only; inactive accounts are rejected', async () => {
      await expect(
        service.unlockPeriod('2026-11', 'Sửa sai', admin),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        service.lockPeriod('2026-11', 'Chốt kỳ', { ...admin, status: false }),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('staff may request an adjustment only for their own record', async () => {
      await expect(
        service.requestAdjustment(
          String(recordId),
          {
            clockInAt: '2026-12-21T08:00:00+07:00',
            clockOutAt: '2026-12-21T17:00:00+07:00',
            reason: 'Sửa giờ',
            expectedRevision: 3,
          },
          otherStaff,
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(adjustments.create).not.toHaveBeenCalled();
    });

    it('route roles: shift and review routes admin-only, unlock SUPER_ADMIN, self routes include STAFF', () => {
      const roles = (target: object) =>
        Reflect.getMetadata(ROLES_KEY, target) as UserRole[];
      expect(roles(ShiftController)).toEqual([
        UserRole.ADMIN,
        UserRole.SUPER_ADMIN,
      ]);
      expect(roles(AttendanceTimeOpsController)).toEqual([
        UserRole.ADMIN,
        UserRole.SUPER_ADMIN,
      ]);
      const p = AttendanceTimeOpsController.prototype;
      expect(roles(p.unlock)).toEqual([UserRole.SUPER_ADMIN]);
      expect(roles(p.directAdjust)).toEqual([UserRole.SUPER_ADMIN]);
      expect(roles(p.myTimesheet)).toContain(UserRole.STAFF);
      expect(roles(p.requestAdjustment)).toContain(UserRole.STAFF);
      expect(roles(p.reviewAdjustment)).toBeUndefined();
      expect(roles(p.lock)).toBeUndefined();
    });
  });

  describe('shifts and assignments', () => {
    it('rejects an overnight flag that does not match the times', async () => {
      await expect(
        service.createShift(
          {
            code: 'DEM',
            name: 'Ca đêm',
            startTime: '22:00',
            endTime: '06:00',
            overnight: false,
            breakMinutes: 30,
          },
          admin,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('duplicate shift code -> 409', async () => {
      shifts.create.mockRejectedValue(
        Object.assign(new Error('dup'), {
          code: 11000,
          keyPattern: { code: 1 },
        }),
      );
      await expect(
        service.createShift(
          {
            code: 'sang',
            name: 'Ca sáng',
            startTime: '08:00',
            endTime: '17:00',
            overnight: false,
            breakMinutes: 60,
          },
          admin,
        ),
      ).rejects.toThrow('Mã ca đã tồn tại');
    });

    it('second assignment for the same employee/day without revision -> 409', async () => {
      assignments.findOne.mockReturnValue(
        query({
          _id: new Types.ObjectId(),
          employee: employeeId,
          workDate: '2026-12-22',
          shift: shiftId,
          revision: 1,
        }),
      );
      await expect(
        service.assignShift(
          {
            employeeId: String(employeeId),
            workDate: '2026-12-22',
            shiftId: String(shiftId),
            reason: 'Phân ca',
          },
          admin,
        ),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(assignments.create).not.toHaveBeenCalled();
    });

    it('concurrent duplicate assignment (unique index) -> 409', async () => {
      assignments.create.mockRejectedValue(
        Object.assign(new Error('dup'), {
          code: 11000,
          keyPattern: { employee: 1, workDate: 1 },
        }),
      );
      await expect(
        service.assignShift(
          {
            employeeId: String(employeeId),
            workDate: '2026-12-22',
            shiftId: String(shiftId),
            reason: 'Phân ca',
          },
          admin,
        ),
      ).rejects.toThrow('Nhân viên đã được gán ca trong ngày này');
    });

    it('inactive shift cannot be assigned', async () => {
      shifts.findById.mockReturnValue(query({ ...dayShift, active: false }));
      await expect(
        service.assignShift(
          {
            employeeId: String(employeeId),
            workDate: '2026-12-22',
            shiftId: String(shiftId),
            reason: 'Phân ca',
          },
          admin,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('assignment in a locked period -> 409', async () => {
      lockedPeriod();
      await expect(
        service.assignShift(
          {
            employeeId: String(employeeId),
            workDate: '2026-12-22',
            shiftId: String(shiftId),
            reason: 'Phân ca',
          },
          admin,
        ),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(assignments.create).not.toHaveBeenCalled();
    });

    it('shift update uses CAS on revision', async () => {
      shifts.findById.mockReturnValue(query(dayShift));
      shifts.findOneAndUpdate.mockReturnValue(query(null));
      await expect(
        service.updateShift(
          String(shiftId),
          { name: 'Ca sáng mới', expectedRevision: 1, reason: 'Đổi tên' },
          admin,
        ),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(audits.create).not.toHaveBeenCalled();
    });
  });

  describe('timesheet', () => {
    it('overnight: clock-in after midnight counts for the previous shift day', async () => {
      assignments.find.mockReturnValue(
        query([
          { employee: employeeId, workDate: '2026-12-20', shift: nightShift },
        ]),
      );
      records.find.mockReturnValue(
        query([
          {
            ...record,
            workDate: '2026-12-21', // 00:10 VN on 21/12
            clockInAt: new Date('2026-12-20T17:10:00Z'),
            clockOutAt: new Date('2026-12-20T23:00:00Z'),
          },
        ]),
      );
      const res: any = await service.timesheet(
        String(employeeId),
        '2026-12-20',
        '2026-12-21',
        admin,
      );
      expect(res.days).toHaveLength(1);
      expect(res.days[0]).toMatchObject({
        date: '2026-12-20',
        lateMinutes: 130,
        earlyLeaveMinutes: 0,
        workedMinutes: 350,
        missingClockOut: false,
      });
      expect(res.totals).toMatchObject({
        lateMinutes: 130,
        workedMinutes: 350,
        scheduledDays: 1,
        workedDays: 1,
      });
      expect(res.graceMinutes).toBe(0);
      expect(res.limitations.join(' ')).toContain(
        'CHƯA được chủ cửa hàng phê duyệt',
      );
    });

    it('flags missing clock-out after the shift ended; grace applies', async () => {
      service.grace = 15;
      assignments.find.mockReturnValue(
        query([
          { employee: employeeId, workDate: '2026-12-21', shift: dayShift },
        ]),
      );
      records.find.mockReturnValue(
        query([
          {
            ...record,
            status: AttendanceStatus.OPEN,
            clockInAt: new Date('2026-12-21T01:10:00Z'), // 10 min late
            clockOutAt: null,
          },
        ]),
      );
      const res: any = await service.timesheet(
        String(employeeId),
        '2026-12-21',
        '2026-12-21',
        admin,
      );
      expect(res.days[0]).toMatchObject({
        lateMinutes: 0,
        earlyLeaveMinutes: null,
        missingClockOut: true,
        inProgress: false,
      });
      expect(res.totals.missingClockOutCount).toBe(1);
    });

    it('rejects ranges longer than 93 days', async () => {
      await expect(
        service.timesheet(
          String(employeeId),
          '2026-01-01',
          '2026-12-21',
          admin,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('my timesheet resolves the employee from the logged-in user', async () => {
      await service.myTimesheet('2026-12-21', '2026-12-21', staff);
      expect(employees.findOne).toHaveBeenCalledWith({
        user: new Types.ObjectId(staff._id),
      });
    });
  });

  describe('timesheet with leave and overtime (WF-TIME-01c)', () => {
    const scheduled = (dates: string[]) =>
      assignments.find.mockReturnValue(
        query(
          dates.map((workDate) => ({
            employee: employeeId,
            workDate,
            shift: dayShift,
          })),
        ),
      );

    it('approved leave day without a record is not absent; a plain missed day is', async () => {
      scheduled(['2026-12-18', '2026-12-19']);
      leaves.find.mockReturnValue(
        query([
          {
            _id: new Types.ObjectId(),
            type: 'SICK',
            fromDate: '2026-12-19',
            toDate: '2026-12-19',
            halfDay: null,
            status: RequestStatus.APPROVED,
          },
        ]),
      );
      const res: any = await service.timesheet(
        String(employeeId),
        '2026-12-18',
        '2026-12-19',
        admin,
      );
      const [d18, d19] = res.days;
      expect(d18).toMatchObject({ date: '2026-12-18', absent: true });
      expect(d19).toMatchObject({ date: '2026-12-19', absent: false });
      expect(d19.leave).toEqual([
        expect.objectContaining({ type: 'SICK', halfDay: null }),
      ]);
      expect(res.totals).toMatchObject({
        absentDays: 1,
        leaveDays: 1,
        leaveDaysByType: { SICK: 1 },
      });
      // Only APPROVED requests are read.
      expect(leaves.find).toHaveBeenCalledWith(
        expect.objectContaining({ status: RequestStatus.APPROVED }),
      );
      expect(res.limitations.join(' ')).toContain('Không có quỹ phép');
    });

    it('today and future scheduled days are never absent', async () => {
      scheduled(['2026-12-22', '2026-12-23']);
      const res: any = await service.timesheet(
        String(employeeId),
        '2026-12-22',
        '2026-12-23',
        admin,
      );
      expect(res.days.map((d: any) => d.absent)).toEqual([false, false]);
      expect(res.totals.absentDays).toBe(0);
    });

    it('half-day leave counts 0.5; leave is clipped to the range; approved OT minutes per day', async () => {
      leaves.find.mockReturnValue(
        query([
          {
            _id: new Types.ObjectId(),
            type: 'ANNUAL',
            fromDate: '2026-12-10',
            toDate: '2026-12-10',
            halfDay: HalfDay.AM,
          },
          {
            _id: new Types.ObjectId(),
            type: 'ANNUAL',
            fromDate: '2026-11-28',
            toDate: '2026-12-02',
            halfDay: null,
          },
        ]),
      );
      overtimes.find.mockReturnValue(
        query([
          { workDate: '2026-12-05', minutes: 90 },
          { workDate: '2026-12-05', minutes: 30 },
        ]),
      );
      const res: any = await service.timesheet(
        String(employeeId),
        '2026-12-01',
        '2026-12-10',
        admin,
      );
      expect(res.totals).toMatchObject({
        leaveDays: 2.5,
        leaveDaysByType: { ANNUAL: 2.5 },
        overtimeMinutes: 120,
      });
      const byDate = Object.fromEntries(res.days.map((d: any) => [d.date, d]));
      expect(Object.keys(byDate).sort()).toEqual([
        '2026-12-01',
        '2026-12-02',
        '2026-12-05',
        '2026-12-10',
      ]);
      expect(byDate['2026-12-05'].overtimeMinutes).toBe(120);
      expect(byDate['2026-12-10'].leave[0].halfDay).toBe(HalfDay.AM);
    });
  });

  describe('adjustments', () => {
    const request = {
      clockInAt: '2026-12-21T08:00:00+07:00',
      clockOutAt: '2026-12-21T17:00:00+07:00',
      reason: 'Quên bấm giờ vào',
      expectedRevision: 3,
    };

    it('request on own record creates REQUESTED + audit', async () => {
      const res: any = await service.requestAdjustment(
        String(recordId),
        request,
        staff,
      );
      expect(res).toMatchObject({
        status: AdjustmentStatus.REQUESTED,
        recordRevision: 3,
      });
      expect(audits.create).toHaveBeenCalledWith(
        [
          expect.objectContaining({
            entityType: 'ATTENDANCE_ADJUSTMENT',
            action: 'ADJUSTMENT_REQUEST',
          }),
        ],
        { session },
      );
    });

    it('request with a stale record revision -> 409', async () => {
      await expect(
        service.requestAdjustment(
          String(recordId),
          { ...request, expectedRevision: 2 },
          staff,
        ),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(adjustments.create).not.toHaveBeenCalled();
    });

    it('request on an OPEN or REJECTED record -> 409', async () => {
      for (const status of [AttendanceStatus.OPEN, AttendanceStatus.REJECTED]) {
        records.findById.mockReturnValue(query({ ...record, status }));
        await expect(
          service.requestAdjustment(String(recordId), request, staff),
        ).rejects.toBeInstanceOf(ConflictException);
      }
    });

    it('second pending request on the same record -> 409 (unique index)', async () => {
      adjustments.create.mockRejectedValue(
        Object.assign(new Error('dup'), {
          code: 11000,
          keyPattern: { record: 1 },
        }),
      );
      await expect(
        service.requestAdjustment(String(recordId), request, staff),
      ).rejects.toThrow('đã có yêu cầu điều chỉnh đang chờ duyệt');
    });

    it('request in a locked period -> 409', async () => {
      lockedPeriod();
      await expect(
        service.requestAdjustment(String(recordId), request, staff),
      ).rejects.toThrow('đã khóa');
      expect(adjustments.create).not.toHaveBeenCalled();
    });

    const approve = {
      decision: AdjustmentStatus.APPROVED as AdjustmentStatus.APPROVED,
      reason: 'Đồng ý',
      expectedRevision: 1,
    };

    it('ADMIN self-approval is rejected: requester or employee', async () => {
      // Requester (an admin who filed it) cannot approve.
      adjustments.findById.mockReturnValue(
        query({ ...pending, requestedBy: new Types.ObjectId(admin._id) }),
      );
      await expect(
        service.reviewAdjustment(String(adjustmentId), approve, admin),
      ).rejects.toBeInstanceOf(ForbiddenException);
      // Employee's own account (ADMIN) cannot approve a request filed by staff.
      adjustments.findById.mockReturnValue(query(pending));
      employees.findById.mockReturnValue(
        query({ ...employee, user: new Types.ObjectId(admin2._id) }),
      );
      await expect(
        service.reviewAdjustment(String(adjustmentId), approve, admin2),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(adjustments.findOneAndUpdate).not.toHaveBeenCalled();
      expect(records.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('SUPER_ADMIN is exempt: may approve as requester and as the employee (owner decision)', async () => {
      adjustments.findById.mockReturnValue(
        query({ ...pending, requestedBy: new Types.ObjectId(superAdmin._id) }),
      );
      employees.findById.mockReturnValue(
        query({ ...employee, user: new Types.ObjectId(superAdmin._id) }),
      );
      const res: any = await service.reviewAdjustment(
        String(adjustmentId),
        approve,
        superAdmin,
      );
      expect(res.adjustment.status).toBe(AdjustmentStatus.APPROVED);
      expect(res.record.status).toBe(AttendanceStatus.ADJUSTED);
    });

    it('approve by another admin: record ADJUSTED, original kept, two audit rows', async () => {
      const res: any = await service.reviewAdjustment(
        String(adjustmentId),
        {
          decision: AdjustmentStatus.APPROVED,
          reason: 'Đã đối chiếu camera',
          expectedRevision: 1,
        },
        admin2,
      );
      expect(res.adjustment.status).toBe(AdjustmentStatus.APPROVED);
      const [filter, update] = records.findOneAndUpdate.mock.calls[0];
      expect(filter).toEqual({ _id: recordId, revision: 3 });
      expect(update.$set).toMatchObject({
        status: AttendanceStatus.ADJUSTED,
        clockInAt: pending.clockInAt,
        original: {
          clockInAt: record.clockInAt,
          clockOutAt: record.clockOutAt,
          workDate: '2026-12-21',
        },
      });
      const actions = audits.create.mock.calls.map(
        (c: any[]) => c[0][0].action,
      );
      expect(actions).toEqual(['ADJUSTED', 'ADJUSTMENT_APPROVE']);
    });

    it('a second adjustment keeps the first original values', async () => {
      const first = {
        clockInAt: new Date('2026-12-21T01:30:00Z'),
        clockOutAt: null,
        workDate: '2026-12-21',
      };
      records.findById.mockReturnValue(
        query({
          ...record,
          status: AttendanceStatus.ADJUSTED,
          original: first,
        }),
      );
      await service.reviewAdjustment(
        String(adjustmentId),
        {
          decision: AdjustmentStatus.APPROVED,
          reason: 'Đồng ý',
          expectedRevision: 1,
        },
        admin2,
      );
      expect(records.findOneAndUpdate.mock.calls[0][1].$set.original).toBe(
        first,
      );
    });

    it('CAS: stale adjustment revision -> 409, record untouched', async () => {
      adjustments.findOneAndUpdate.mockReturnValue(query(null));
      await expect(
        service.reviewAdjustment(
          String(adjustmentId),
          {
            decision: AdjustmentStatus.APPROVED,
            reason: 'Đồng ý',
            expectedRevision: 1,
          },
          admin2,
        ),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(records.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('CAS: record changed after the request -> 409', async () => {
      records.findById.mockReturnValue(query({ ...record, revision: 4 }));
      await expect(
        service.reviewAdjustment(
          String(adjustmentId),
          {
            decision: AdjustmentStatus.APPROVED,
            reason: 'Đồng ý',
            expectedRevision: 1,
          },
          admin2,
        ),
      ).rejects.toThrow('cần gửi yêu cầu mới');
      expect(records.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('approve rejected when the new times overlap another record', async () => {
      records.find.mockReturnValue(
        query([
          {
            _id: new Types.ObjectId(),
            clockInAt: new Date('2026-12-21T09:00:00Z'),
            clockOutAt: new Date('2026-12-21T11:00:00Z'),
          },
        ]),
      );
      await expect(
        service.reviewAdjustment(
          String(adjustmentId),
          {
            decision: AdjustmentStatus.APPROVED,
            reason: 'Đồng ý',
            expectedRevision: 1,
          },
          admin2,
        ),
      ).rejects.toThrow('trùng với lượt chấm công khác');
    });

    it('approve in a locked period -> 409', async () => {
      lockedPeriod();
      await expect(
        service.reviewAdjustment(
          String(adjustmentId),
          {
            decision: AdjustmentStatus.APPROVED,
            reason: 'Đồng ý',
            expectedRevision: 1,
          },
          admin2,
        ),
      ).rejects.toThrow('đã khóa');
      expect(records.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('reject leaves the record unchanged', async () => {
      const res: any = await service.reviewAdjustment(
        String(adjustmentId),
        {
          decision: AdjustmentStatus.REJECTED,
          reason: 'Không có căn cứ',
          expectedRevision: 1,
        },
        admin2,
      );
      expect(res.record).toBeNull();
      expect(records.findOneAndUpdate).not.toHaveBeenCalled();
    });
  });

  describe('direct adjustment by SUPER_ADMIN (owner decision)', () => {
    const dto = (over: object = {}) => ({
      clockInAt: '2026-12-21T08:00:00+07:00',
      clockOutAt: '2026-12-21T17:00:00+07:00',
      reason: 'Máy chấm công lỗi, có xác nhận của quản lý',
      expectedRevision: 3,
      ...over,
    });

    it('ADMIN and STAFF -> 403, nothing written', async () => {
      for (const actor of [admin, staff, { ...superAdmin, status: false }])
        await expect(
          service.directAdjust(String(recordId), dto(), actor),
        ).rejects.toBeInstanceOf(ForbiddenException);
      expect(adjustments.create).not.toHaveBeenCalled();
      expect(records.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('creates an APPROVED direct adjustment and applies it in one transaction', async () => {
      const res: any = await service.directAdjust(
        String(recordId),
        dto(),
        superAdmin,
      );
      const sa = new Types.ObjectId(superAdmin._id);
      expect(adjustments.create).toHaveBeenCalledWith(
        [
          expect.objectContaining({
            status: AdjustmentStatus.APPROVED,
            direct: true,
            requestedBy: sa,
            reviewedBy: sa,
            recordRevision: 3,
          }),
        ],
        { session },
      );
      expect(res.record).toMatchObject({
        status: AttendanceStatus.ADJUSTED,
        original: {
          clockInAt: record.clockInAt,
          clockOutAt: record.clockOutAt,
          workDate: '2026-12-21',
        },
      });
      expect(records.findOneAndUpdate).toHaveBeenCalledWith(
        { _id: recordId, revision: 3 },
        expect.anything(),
        expect.objectContaining({ session }),
      );
      const actions = audits.create.mock.calls.map((c: any) => c[0][0].action);
      expect(actions).toEqual(['ADJUSTED', 'ADJUSTMENT_DIRECT']);
      expect(audits.create.mock.calls[1][0][0].reason).toBe(
        'Máy chấm công lỗi, có xác nhận của quản lý',
      );
      expect(connection.transaction).toHaveBeenCalledTimes(1);
    });

    it('locked period -> 409; stale revision -> 409; empty reason -> 400; future -> 400', async () => {
      lockedPeriod();
      await expect(
        service.directAdjust(String(recordId), dto(), superAdmin),
      ).rejects.toThrow('đã khóa');
      periods.findOneAndUpdate.mockReturnValue(
        query({ period: '2026-12', locked: false, revision: 1 }),
      );
      await expect(
        service.directAdjust(
          String(recordId),
          dto({ expectedRevision: 2 }),
          superAdmin,
        ),
      ).rejects.toBeInstanceOf(ConflictException);
      await expect(
        service.directAdjust(
          String(recordId),
          dto({ reason: '   ' }),
          superAdmin,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.directAdjust(
          String(recordId),
          dto({ clockOutAt: '2026-12-23T17:00:00+07:00' }),
          superAdmin,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(records.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('overlap with another record -> 409; OPEN record -> 409', async () => {
      records.find.mockReturnValue(
        query([
          {
            _id: new Types.ObjectId(),
            clockInAt: new Date('2026-12-21T09:00:00Z'),
            clockOutAt: new Date('2026-12-21T11:00:00Z'),
          },
        ]),
      );
      await expect(
        service.directAdjust(String(recordId), dto(), superAdmin),
      ).rejects.toThrow('trùng');
      records.findById.mockReturnValue(
        query({ ...record, status: AttendanceStatus.OPEN }),
      );
      await expect(
        service.directAdjust(String(recordId), dto(), superAdmin),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('a pending request on the same record then fails its approval by record CAS', async () => {
      await service.directAdjust(String(recordId), dto(), superAdmin);
      // Record is now at revision 4; the pending request was based on 3.
      records.findById.mockReturnValue(
        query({ ...record, status: AttendanceStatus.ADJUSTED, revision: 4 }),
      );
      records.findOneAndUpdate.mockClear();
      await expect(
        service.reviewAdjustment(
          String(adjustmentId),
          {
            decision: AdjustmentStatus.APPROVED,
            reason: 'Đồng ý',
            expectedRevision: 1,
          },
          admin2,
        ),
      ).rejects.toThrow('cần gửi yêu cầu mới');
      expect(records.findOneAndUpdate).not.toHaveBeenCalled();
    });
  });

  describe('period lock', () => {
    it('lock with open/unreviewed records -> 409', async () => {
      records.countDocuments.mockReturnValue(query(2));
      await expect(
        service.lockPeriod('2026-11', 'Chốt kỳ', admin),
      ).rejects.toThrow('chưa kết thúc hoặc chưa duyệt');
    });

    it('lock with pending adjustments in the period -> 409', async () => {
      adjustments.find.mockReturnValue(query([{ record: recordId }]));
      records.countDocuments
        .mockReturnValueOnce(query(0))
        .mockReturnValueOnce(query(1));
      await expect(
        service.lockPeriod('2026-12', 'Chốt kỳ', admin),
      ).rejects.toThrow('yêu cầu điều chỉnh chờ duyệt');
    });

    it('lock with pending leave or overtime requests in the period -> 409', async () => {
      leaves.countDocuments.mockReturnValue(query(1));
      await expect(
        service.lockPeriod('2026-11', 'Chốt kỳ', admin),
      ).rejects.toThrow('1 đơn nghỉ và 0 đơn tăng ca');
      expect(leaves.countDocuments).toHaveBeenCalledWith({
        status: RequestStatus.REQUESTED,
        fromDate: { $lte: '2026-11-31' },
        toDate: { $gte: '2026-11-01' },
      });
      leaves.countDocuments.mockReturnValue(query(0));
      overtimes.countDocuments.mockReturnValue(query(2));
      await expect(
        service.lockPeriod('2026-11', 'Chốt kỳ', admin),
      ).rejects.toThrow('0 đơn nghỉ và 2 đơn tăng ca');
      expect(periods.findOneAndUpdate).not.toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          $set: expect.objectContaining({ locked: true }),
        }),
        expect.anything(),
      );
    });

    it('lock: future period rejected, already-locked 409, success audited with CAS', async () => {
      await expect(
        service.lockPeriod('2027-01', 'Chốt', admin),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.lockPeriod('2026-13', 'Chốt', admin),
      ).rejects.toBeInstanceOf(BadRequestException);
      lockedPeriod();
      await expect(
        service.lockPeriod('2026-12', 'Chốt', admin),
      ).rejects.toThrow('đã khóa');

      const doc = {
        _id: new Types.ObjectId(),
        period: '2026-11',
        locked: false,
        revision: 1,
      };
      periods.findOneAndUpdate
        .mockReset()
        .mockReturnValueOnce(query(doc))
        .mockReturnValueOnce(query({ ...doc, locked: true, revision: 2 }));
      const res: any = await service.lockPeriod(
        '2026-11',
        'Chốt kỳ tháng 11',
        admin,
      );
      expect(res.locked).toBe(true);
      expect(periods.findOneAndUpdate.mock.calls[1][0]).toEqual({
        _id: doc._id,
        revision: 1,
        locked: false,
      });
      expect(audits.create).toHaveBeenCalledWith(
        [
          expect.objectContaining({
            entityType: 'ATTENDANCE_PERIOD',
            action: 'PERIOD_LOCK',
            reason: 'Chốt kỳ tháng 11',
          }),
        ],
        { session },
      );
    });

    it('unlock by SUPER_ADMIN is audited; concurrent change -> 409', async () => {
      const doc = {
        _id: new Types.ObjectId(),
        period: '2026-11',
        locked: true,
        revision: 2,
      };
      periods.findOneAndUpdate
        .mockReturnValueOnce(query(doc))
        .mockReturnValueOnce(query({ ...doc, locked: false, revision: 3 }));
      const res: any = await service.unlockPeriod(
        '2026-11',
        'Sửa sai bảng công',
        superAdmin,
      );
      expect(res.locked).toBe(false);
      expect(audits.create.mock.calls[0][0][0]).toMatchObject({
        action: 'PERIOD_UNLOCK',
        reason: 'Sửa sai bảng công',
      });

      periods.findOneAndUpdate
        .mockReturnValueOnce(query(doc))
        .mockReturnValueOnce(query(null));
      await expect(
        service.unlockPeriod('2026-11', 'Sửa sai', superAdmin),
      ).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('WF-TIME-01a writes respect the lock', () => {
    it('clock-in / manual entry in a locked period -> 409, nothing written', async () => {
      lockedPeriod();
      const attendance = new AttendanceService(
        connection as any,
        employees as any,
        records as any,
        audits as any,
        periods as any,
      );
      jest.spyOn(attendance as any, 'now').mockReturnValue(NOW);
      await expect(attendance.clockIn(staff)).rejects.toThrow('đã khóa');
      await expect(
        attendance.createManual(
          {
            employeeId: String(employeeId),
            clockInAt: '2026-12-21T08:00:00+07:00',
            clockOutAt: '2026-12-21T17:00:00+07:00',
            reason: 'Nhập bù',
          },
          admin,
        ),
      ).rejects.toThrow('đã khóa');
      expect(records.create).not.toHaveBeenCalled();
    });
  });
});
