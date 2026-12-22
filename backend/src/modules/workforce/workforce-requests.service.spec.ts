/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/unbound-method */
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { WorkforceRequestsService } from './workforce-requests.service';
import { WorkforceRequestsController } from './workforce-requests.controller';
import { UserRole } from '../../common/enums';
import { ROLES_KEY } from '../../common/decorators/roles.decorator';
import {
  Employee,
  EmploymentStatus,
  WorkforceAudit,
} from './schemas/workforce.schema';
import {
  AttendanceRecord,
  AttendanceStatus,
} from './schemas/attendance.schema';
import { AttendancePeriodLock } from './schemas/shift.schema';
import {
  HalfDay,
  LeaveRequest,
  OvertimeRequest,
  OvertimeTiming,
  RequestStatus,
} from './schemas/leave.schema';
import { leaveDaysWithin, leaveOverlaps, leaveSpanDays } from './leave-days';
import { leaveTypesFromEnv } from './shift-time';

const query = (value: unknown) => ({
  select: jest.fn().mockReturnThis(),
  session: jest.fn().mockReturnThis(),
  lean: jest.fn().mockReturnThis(),
  sort: jest.fn().mockReturnThis(),
  skip: jest.fn().mockReturnThis(),
  limit: jest.fn().mockReturnThis(),
  exec: jest.fn().mockResolvedValue(value),
});

// 2026-12-22 09:00 Vietnam time.
const NOW = new Date('2026-12-22T02:00:00.000Z');

class TestRequests extends WorkforceRequestsService {
  types = ['ANNUAL', 'SICK', 'UNPAID', 'OTHER'];
  protected now() {
    return NOW;
  }
  protected leaveTypes() {
    return this.types;
  }
}

describe('WF-TIME-01c pure helpers', () => {
  const span = (fromDate: string, toDate: string, halfDay: HalfDay | null) => ({
    fromDate,
    toDate,
    halfDay,
  });

  it('overlap: intersecting ranges clash; AM + PM on the same day do not', () => {
    expect(
      leaveOverlaps(
        span('2026-12-01', '2026-12-05', null),
        span('2026-12-05', '2026-12-06', null),
      ),
    ).toBe(true);
    expect(
      leaveOverlaps(
        span('2026-12-01', '2026-12-04', null),
        span('2026-12-05', '2026-12-06', null),
      ),
    ).toBe(false);
    expect(
      leaveOverlaps(
        span('2026-12-05', '2026-12-05', HalfDay.AM),
        span('2026-12-05', '2026-12-05', HalfDay.PM),
      ),
    ).toBe(false);
    expect(
      leaveOverlaps(
        span('2026-12-05', '2026-12-05', HalfDay.AM),
        span('2026-12-05', '2026-12-05', HalfDay.AM),
      ),
    ).toBe(true);
    expect(
      leaveOverlaps(
        span('2026-12-05', '2026-12-05', HalfDay.AM),
        span('2026-12-05', '2026-12-05', null),
      ),
    ).toBe(true);
  });

  it('days: calendar days, half = 0.5, clipped to the range, across months', () => {
    expect(leaveSpanDays(span('2026-11-29', '2026-12-02', null))).toBe(4);
    expect(leaveSpanDays(span('2026-12-02', '2026-12-02', HalfDay.PM))).toBe(
      0.5,
    );
    expect(
      leaveDaysWithin(
        span('2026-11-29', '2026-12-02', null),
        '2026-12-01',
        '2026-12-31',
      ),
    ).toBe(2);
    expect(
      leaveDaysWithin(
        span('2026-11-01', '2026-11-02', null),
        '2026-12-01',
        '2026-12-31',
      ),
    ).toBe(0);
  });

  it('leave types from env: default list, custom list, invalid falls back', () => {
    expect(leaveTypesFromEnv({})).toEqual([
      'ANNUAL',
      'SICK',
      'UNPAID',
      'OTHER',
    ]);
    expect(
      leaveTypesFromEnv({ WF_LEAVE_TYPES: ' annual, wedding ,annual' }),
    ).toEqual(['ANNUAL', 'WEDDING']);
    expect(leaveTypesFromEnv({ WF_LEAVE_TYPES: 'ANNUAL,bad type' })).toEqual([
      'ANNUAL',
      'SICK',
      'UNPAID',
      'OTHER',
    ]);
  });
});

describe('WF-TIME-01c: leave and overtime requests', () => {
  let service: TestRequests;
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
  const customer = {
    _id: new Types.ObjectId().toString(),
    role: UserRole.CUSTOMER,
  };
  const employeeId = new Types.ObjectId();
  const otherEmployeeId = new Types.ObjectId();
  const leaveId = new Types.ObjectId();
  const overtimeId = new Types.ObjectId();
  const recordId = new Types.ObjectId();
  const employee = {
    _id: employeeId,
    user: new Types.ObjectId(staff._id),
    status: EmploymentStatus.ACTIVE,
    joinedOn: '2026-01-01',
    endedOn: null,
  };
  const otherEmployee = {
    ...employee,
    _id: otherEmployeeId,
    user: new Types.ObjectId(otherStaff._id),
  };
  const pendingLeave = {
    _id: leaveId,
    employee: employeeId,
    requestedBy: new Types.ObjectId(staff._id),
    type: 'ANNUAL',
    fromDate: '2026-12-28',
    toDate: '2026-12-29',
    halfDay: null,
    reason: 'Về quê',
    status: RequestStatus.REQUESTED,
    revision: 1,
  };
  const pendingOvertime = {
    _id: overtimeId,
    employee: employeeId,
    requestedBy: new Types.ObjectId(staff._id),
    workDate: '2026-12-21',
    minutes: 120,
    timing: OvertimeTiming.POST,
    attendanceRecord: null,
    reason: 'Kiểm kho cuối năm',
    status: RequestStatus.REQUESTED,
    revision: 1,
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
  let periods: ReturnType<typeof model>;
  let leaves: ReturnType<typeof model>;
  let overtimes: ReturnType<typeof model>;

  const created = (doc: object) => [
    { ...doc, _id: new Types.ObjectId(), toObject: () => ({ ...doc }) },
  ];
  const lockedPeriod = () =>
    periods.findOneAndUpdate.mockReturnValue(
      query({ period: '2026-12', locked: true, revision: 2 }),
    );

  beforeEach(async () => {
    jest.clearAllMocks();
    employees = model();
    records = model();
    audits = model();
    periods = model();
    leaves = model();
    overtimes = model();
    connection.transaction.mockImplementation((work: (s: unknown) => unknown) =>
      work(session),
    );
    employees.findOne.mockImplementation((f: { user: Types.ObjectId }) =>
      query(
        [employee, otherEmployee].find((e) => e.user.equals(f.user)) ?? null,
      ),
    );
    employees.findById.mockImplementation((id: Types.ObjectId) =>
      query([employee, otherEmployee].find((e) => e._id.equals(id)) ?? null),
    );
    employees.updateOne.mockReturnValue(query({}));
    records.findById.mockReturnValue(
      query({
        _id: recordId,
        employee: employeeId,
        workDate: '2026-12-21',
        status: AttendanceStatus.APPROVED,
      }),
    );
    audits.create.mockResolvedValue([]);
    periods.findOneAndUpdate.mockReturnValue(
      query({ period: '2026-12', locked: false, revision: 1 }),
    );
    leaves.find.mockReturnValue(query([]));
    leaves.findById.mockReturnValue(query(pendingLeave));
    leaves.create.mockImplementation(([doc]: any[]) => created(doc));
    leaves.countDocuments.mockReturnValue(query(0));
    leaves.findOneAndUpdate.mockImplementation((_f: unknown, u: any) =>
      query({ ...pendingLeave, ...u.$set, revision: 2 }),
    );
    overtimes.find.mockReturnValue(query([]));
    overtimes.findById.mockReturnValue(query(pendingOvertime));
    overtimes.create.mockImplementation(([doc]: any[]) => created(doc));
    overtimes.countDocuments.mockReturnValue(query(0));
    overtimes.findOneAndUpdate.mockImplementation((_f: unknown, u: any) =>
      query({ ...pendingOvertime, ...u.$set, revision: 2 }),
    );

    const module = await Test.createTestingModule({
      providers: [
        { provide: WorkforceRequestsService, useClass: TestRequests },
        { provide: getConnectionToken(), useValue: connection },
        { provide: getModelToken(Employee.name), useValue: employees },
        { provide: getModelToken(AttendanceRecord.name), useValue: records },
        { provide: getModelToken(WorkforceAudit.name), useValue: audits },
        {
          provide: getModelToken(AttendancePeriodLock.name),
          useValue: periods,
        },
        { provide: getModelToken(LeaveRequest.name), useValue: leaves },
        { provide: getModelToken(OvertimeRequest.name), useValue: overtimes },
      ],
    }).compile();
    service = module.get(WorkforceRequestsService);
  });

  const leaveDto = (over: object = {}) => ({
    type: 'ANNUAL',
    fromDate: '2026-12-28',
    toDate: '2026-12-29',
    reason: 'Về quê',
    ...over,
  });
  const otDto = (over: object = {}) => ({
    workDate: '2026-12-21',
    minutes: 120,
    reason: 'Kiểm kho cuối năm',
    ...over,
  });
  const review = (decision: RequestStatus, over: object = {}) => ({
    decision: decision as RequestStatus.APPROVED,
    expectedRevision: 1,
    reason: 'Đồng ý',
    ...over,
  });

  describe('permissions and routes', () => {
    it('customers cannot file; staff cannot review, list all or file for others', async () => {
      await expect(
        service.createLeave(leaveDto(), customer),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        service.reviewLeave(
          String(leaveId),
          review(RequestStatus.APPROVED),
          otherStaff,
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        service.reviewOvertime(
          String(overtimeId),
          review(RequestStatus.APPROVED),
          otherStaff,
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(() => service.listLeave({ page: 1, limit: 25 }, staff)).toThrow(
        ForbiddenException,
      );
      await expect(
        service.leaveSummary(
          {
            employeeId: String(employeeId),
            from: '2026-12-01',
            to: '2026-12-31',
          },
          staff,
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        service.createLeave(
          leaveDto({ employeeId: String(otherEmployeeId) }),
          staff,
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        service.createOvertime(
          otDto({ employeeId: String(otherEmployeeId) }),
          staff,
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        service.createLeave(leaveDto(), { ...staff, status: false }),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(leaves.create).not.toHaveBeenCalled();
      expect(overtimes.create).not.toHaveBeenCalled();
    });

    it('route roles: review/list/summary admin-only; create/cancel/me include STAFF', () => {
      const roles = (name: keyof WorkforceRequestsController) =>
        Reflect.getMetadata(
          ROLES_KEY,
          WorkforceRequestsController.prototype[name],
        ) ?? Reflect.getMetadata(ROLES_KEY, WorkforceRequestsController);
      const adminOnly = [UserRole.ADMIN, UserRole.SUPER_ADMIN];
      for (const name of [
        'reviewLeave',
        'reviewOvertime',
        'listLeave',
        'listOvertime',
        'leaveSummary',
      ] as const)
        expect(roles(name)).toEqual(adminOnly);
      for (const name of [
        'createLeave',
        'createOvertime',
        'cancelLeave',
        'cancelOvertime',
        'myLeave',
        'myOvertime',
        'myLeaveSummary',
      ] as const)
        expect(roles(name)).toContain(UserRole.STAFF);
    });

    it('staff files for themselves: employee resolved from the logged-in user', async () => {
      const res: any = await service.createLeave(leaveDto(), staff);
      expect(res).toMatchObject({
        employee: employeeId,
        requestedBy: new Types.ObjectId(staff._id),
        status: RequestStatus.REQUESTED,
        revision: 1,
      });
      // Passing one's own employeeId is fine too.
      await service.createLeave(
        leaveDto({
          employeeId: String(employeeId),
          fromDate: '2027-01-04',
          toDate: '2027-01-04',
        }),
        staff,
      );
      expect(leaves.create).toHaveBeenCalledTimes(2);
    });

    it('admin may file on behalf of an employee', async () => {
      const res: any = await service.createLeave(
        leaveDto({ employeeId: String(employeeId) }),
        admin,
      );
      expect(res.employee).toEqual(employeeId);
      expect(res.requestedBy).toEqual(new Types.ObjectId(admin._id));
    });
  });

  describe('leave', () => {
    it('create: REQUESTED + audit in the same transaction, employee touched for serialisation', async () => {
      await service.createLeave(leaveDto(), staff);
      expect(leaves.create).toHaveBeenCalledWith(
        [expect.objectContaining({ type: 'ANNUAL', halfDay: null })],
        { session },
      );
      expect(audits.create).toHaveBeenCalledWith(
        [
          expect.objectContaining({
            entityType: 'LEAVE_REQUEST',
            action: 'LEAVE_REQUEST',
            revision: 1,
          }),
        ],
        { session },
      );
      expect(employees.updateOne).toHaveBeenCalledWith(
        { _id: employeeId },
        expect.anything(),
        { session },
      );
    });

    it('validation: unknown type, reversed range, half-day over several days, >31 days, outside employment', async () => {
      await expect(
        service.createLeave(leaveDto({ type: 'HOLIDAY' }), staff),
      ).rejects.toThrow('Loại nghỉ không hợp lệ');
      await expect(
        service.createLeave(
          leaveDto({ fromDate: '2026-12-29', toDate: '2026-12-28' }),
          staff,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.createLeave(leaveDto({ halfDay: HalfDay.AM }), staff),
      ).rejects.toThrow('nửa ngày');
      await expect(
        service.createLeave(
          leaveDto({ fromDate: '2026-12-01', toDate: '2027-01-01' }),
          staff,
        ),
      ).rejects.toThrow('tối đa 31 ngày');
      await expect(
        service.createLeave(
          leaveDto({ fromDate: '2025-12-30', toDate: '2026-01-02' }),
          staff,
        ),
      ).rejects.toThrow('ngoài thời gian làm việc');
      await expect(
        service.createLeave(
          leaveDto({ fromDate: '2028-01-02', toDate: '2028-01-02' }),
          staff,
        ),
      ).rejects.toThrow('trước tối đa');
      expect(leaves.create).not.toHaveBeenCalled();
    });

    it('overlap with a REQUESTED/APPROVED leave -> 409; AM + PM same day allowed', async () => {
      leaves.find.mockReturnValue(
        query([
          { ...pendingLeave, fromDate: '2026-12-29', toDate: '2026-12-30' },
        ]),
      );
      await expect(
        service.createLeave(leaveDto(), staff),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(leaves.find).toHaveBeenCalledWith({
        employee: employeeId,
        status: { $in: [RequestStatus.REQUESTED, RequestStatus.APPROVED] },
        fromDate: { $lte: '2026-12-29' },
        toDate: { $gte: '2026-12-28' },
      });
      expect(leaves.create).not.toHaveBeenCalled();

      leaves.find.mockReturnValue(
        query([
          {
            ...pendingLeave,
            fromDate: '2026-12-30',
            toDate: '2026-12-30',
            halfDay: HalfDay.AM,
          },
        ]),
      );
      await service.createLeave(
        leaveDto({
          fromDate: '2026-12-30',
          toDate: '2026-12-30',
          halfDay: HalfDay.PM,
        }),
        staff,
      );
      expect(leaves.create).toHaveBeenCalledTimes(1);
    });

    it('create in a locked period -> 409, nothing written', async () => {
      lockedPeriod();
      await expect(service.createLeave(leaveDto(), staff)).rejects.toThrow(
        'đã khóa',
      );
      expect(leaves.create).not.toHaveBeenCalled();
      expect(audits.create).not.toHaveBeenCalled();
    });

    it('self-approval rejected: requester, the employee, and also SUPER_ADMIN filing for self', async () => {
      // Employee's own user (also the requester).
      await expect(
        service.reviewLeave(String(leaveId), review(RequestStatus.APPROVED), {
          ...staff,
          role: UserRole.ADMIN,
        }),
      ).rejects.toBeInstanceOf(ForbiddenException);
      // Admin who filed on behalf of someone else cannot approve it either.
      leaves.findById.mockReturnValue(
        query({
          ...pendingLeave,
          requestedBy: new Types.ObjectId(superAdmin._id),
        }),
      );
      await expect(
        service.reviewLeave(
          String(leaveId),
          review(RequestStatus.APPROVED),
          superAdmin,
        ),
      ).rejects.toThrow('Không được tự duyệt');
      expect(leaves.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('the employee cannot approve a request someone else filed for them', async () => {
      leaves.findById.mockReturnValue(
        query({ ...pendingLeave, requestedBy: new Types.ObjectId(admin2._id) }),
      );
      await expect(
        service.reviewLeave(String(leaveId), review(RequestStatus.APPROVED), {
          ...staff,
          role: UserRole.SUPER_ADMIN,
        }),
      ).rejects.toThrow('Không được tự duyệt');
      expect(leaves.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('fails closed when the employee cannot be resolved', async () => {
      leaves.findById.mockReturnValue(
        query({ ...pendingLeave, employee: new Types.ObjectId() }),
      );
      await expect(
        service.reviewLeave(
          String(leaveId),
          review(RequestStatus.APPROVED),
          admin,
        ),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('approve by another admin: CAS on revision + REQUESTED, audit LEAVE_APPROVE', async () => {
      const res: any = await service.reviewLeave(
        String(leaveId),
        review(RequestStatus.APPROVED),
        admin2,
      );
      expect(res.status).toBe(RequestStatus.APPROVED);
      expect(leaves.findOneAndUpdate).toHaveBeenCalledWith(
        { _id: leaveId, revision: 1, status: RequestStatus.REQUESTED },
        expect.objectContaining({ $inc: { revision: 1 } }),
        expect.objectContaining({ session }),
      );
      expect(audits.create).toHaveBeenCalledWith(
        [
          expect.objectContaining({
            entityType: 'LEAVE_REQUEST',
            action: 'LEAVE_APPROVE',
            revision: 2,
          }),
        ],
        { session },
      );
    });

    it('CAS: stale revision -> 409, no audit', async () => {
      leaves.findOneAndUpdate.mockReturnValue(query(null));
      await expect(
        service.reviewLeave(
          String(leaveId),
          review(RequestStatus.APPROVED, { expectedRevision: 7 }),
          admin2,
        ),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(audits.create).not.toHaveBeenCalled();
    });

    it('already decided -> 409; review in a locked period -> 409', async () => {
      leaves.findById.mockReturnValue(
        query({ ...pendingLeave, status: RequestStatus.APPROVED }),
      );
      await expect(
        service.reviewLeave(
          String(leaveId),
          review(RequestStatus.REJECTED),
          admin2,
        ),
      ).rejects.toThrow('đã xử lý');
      leaves.findById.mockReturnValue(query(pendingLeave));
      lockedPeriod();
      await expect(
        service.reviewLeave(
          String(leaveId),
          review(RequestStatus.APPROVED),
          admin2,
        ),
      ).rejects.toThrow('đã khóa');
      expect(leaves.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('cancel: only the requester, only while REQUESTED, with CAS', async () => {
      const dto = { expectedRevision: 1, reason: 'Đổi kế hoạch' };
      await expect(
        service.cancelLeave(String(leaveId), dto, otherStaff),
      ).rejects.toBeInstanceOf(ForbiddenException);
      // Even an admin who did not file it.
      await expect(
        service.cancelLeave(String(leaveId), dto, admin),
      ).rejects.toBeInstanceOf(ForbiddenException);
      const res: any = await service.cancelLeave(String(leaveId), dto, staff);
      expect(res.status).toBe(RequestStatus.CANCELLED);
      expect(leaves.findOneAndUpdate).toHaveBeenCalledWith(
        { _id: leaveId, revision: 1, status: RequestStatus.REQUESTED },
        expect.anything(),
        expect.anything(),
      );
      expect(audits.create).toHaveBeenCalledWith(
        [expect.objectContaining({ action: 'LEAVE_CANCEL' })],
        { session },
      );

      leaves.findById.mockReturnValue(
        query({ ...pendingLeave, status: RequestStatus.APPROVED }),
      );
      await expect(
        service.cancelLeave(String(leaveId), dto, staff),
      ).rejects.toThrow('đang chờ duyệt');
      leaves.findById.mockReturnValue(query(pendingLeave));
      leaves.findOneAndUpdate.mockReturnValue(query(null));
      await expect(
        service.cancelLeave(String(leaveId), dto, staff),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('summary counts APPROVED days per type in range; not a balance', async () => {
      leaves.find.mockReturnValue(
        query([
          {
            type: 'ANNUAL',
            fromDate: '2026-11-30',
            toDate: '2026-12-02',
            halfDay: null,
          },
          {
            type: 'SICK',
            fromDate: '2026-12-10',
            toDate: '2026-12-10',
            halfDay: HalfDay.PM,
          },
        ]),
      );
      const res: any = await service.myLeaveSummary(
        { from: '2026-12-01', to: '2026-12-31' },
        staff,
      );
      expect(res.approvedDaysByType).toEqual({
        ANNUAL: 2,
        SICK: 0.5,
        UNPAID: 0,
        OTHER: 0,
      });
      expect(res.totalApprovedDays).toBe(2.5);
      expect(leaves.find).toHaveBeenCalledWith(
        expect.objectContaining({
          employee: employeeId,
          status: RequestStatus.APPROVED,
        }),
      );
      expect(res.limitations.join(' ')).toContain(
        'Không phải số ngày phép còn lại',
      );
      await expect(
        service.myLeaveSummary({ from: '2026-01-01', to: '2027-02-01' }, staff),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('my lists are scoped to the caller', async () => {
      leaves.countDocuments.mockReturnValue(query(0));
      await service.myLeave({ page: 1, limit: 25 }, otherStaff);
      expect(leaves.find).toHaveBeenCalledWith({ employee: otherEmployeeId });
      employees.findOne.mockReturnValue(query(null));
      await expect(
        service.myOvertime({ page: 1, limit: 25 }, customer as any),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        service.myOvertime({ page: 1, limit: 25 }, staff),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('overtime', () => {
    it('post-hoc request with a linked record of the same employee/day', async () => {
      const res: any = await service.createOvertime(
        otDto({ attendanceRecordId: String(recordId) }),
        staff,
      );
      expect(res).toMatchObject({
        timing: OvertimeTiming.POST,
        attendanceRecord: recordId,
        minutes: 120,
        status: RequestStatus.REQUESTED,
      });
      expect(res).not.toHaveProperty('rate');
      expect(res).not.toHaveProperty('multiplier');
      expect(audits.create).toHaveBeenCalledWith(
        [expect.objectContaining({ entityType: 'OVERTIME_REQUEST' })],
        { session },
      );
    });

    it('timing is derived and validated against today', async () => {
      const future: any = await service.createOvertime(
        otDto({ workDate: '2026-12-24' }),
        staff,
      );
      expect(future.timing).toBe(OvertimeTiming.PRE);
      await expect(
        service.createOvertime(
          otDto({ workDate: '2026-12-21', timing: OvertimeTiming.PRE }),
          staff,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.createOvertime(
          otDto({ workDate: '2026-12-24', timing: OvertimeTiming.POST }),
          staff,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.createOvertime(
          otDto({
            workDate: '2026-12-24',
            attendanceRecordId: String(recordId),
          }),
          staff,
        ),
      ).rejects.toThrow('khai báo sau');
    });

    it('linked record of another employee or another day -> 400', async () => {
      records.findById.mockReturnValue(
        query({
          _id: recordId,
          employee: otherEmployeeId,
          workDate: '2026-12-21',
          status: AttendanceStatus.APPROVED,
        }),
      );
      await expect(
        service.createOvertime(
          otDto({ attendanceRecordId: String(recordId) }),
          staff,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      records.findById.mockReturnValue(
        query({
          _id: recordId,
          employee: employeeId,
          workDate: '2026-12-21',
          status: AttendanceStatus.REJECTED,
        }),
      );
      await expect(
        service.createOvertime(
          otDto({ attendanceRecordId: String(recordId) }),
          staff,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(overtimes.create).not.toHaveBeenCalled();
    });

    it('second active request for the same day -> 409; locked period -> 409', async () => {
      overtimes.countDocuments.mockReturnValue(query(1));
      await expect(
        service.createOvertime(otDto(), staff),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(overtimes.countDocuments).toHaveBeenCalledWith({
        employee: employeeId,
        workDate: '2026-12-21',
        status: { $in: [RequestStatus.REQUESTED, RequestStatus.APPROVED] },
      });
      overtimes.countDocuments.mockReturnValue(query(0));
      lockedPeriod();
      await expect(service.createOvertime(otDto(), staff)).rejects.toThrow(
        'đã khóa',
      );
      expect(overtimes.create).not.toHaveBeenCalled();
    });

    it('self-approval rejected; another admin approves with CAS', async () => {
      await expect(
        service.reviewOvertime(
          String(overtimeId),
          review(RequestStatus.APPROVED),
          {
            ...staff,
            role: UserRole.SUPER_ADMIN,
          },
        ),
      ).rejects.toThrow('Không được tự duyệt');
      const res: any = await service.reviewOvertime(
        String(overtimeId),
        review(RequestStatus.REJECTED),
        admin2,
      );
      expect(res.status).toBe(RequestStatus.REJECTED);
      expect(overtimes.findOneAndUpdate).toHaveBeenCalledWith(
        { _id: overtimeId, revision: 1, status: RequestStatus.REQUESTED },
        expect.anything(),
        expect.anything(),
      );
      expect(audits.create).toHaveBeenCalledWith(
        [expect.objectContaining({ action: 'OVERTIME_REJECT' })],
        { session },
      );
    });

    it('cancel by the requester only', async () => {
      const dto = { expectedRevision: 1, reason: 'Không cần nữa' };
      await expect(
        service.cancelOvertime(String(overtimeId), dto, admin),
      ).rejects.toBeInstanceOf(ForbiddenException);
      const res: any = await service.cancelOvertime(
        String(overtimeId),
        dto,
        staff,
      );
      expect(res.status).toBe(RequestStatus.CANCELLED);
    });
  });
});
