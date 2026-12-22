/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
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
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AttendanceService } from './attendance.service';
import { AttendanceController } from './attendance.controller';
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
import { AttendancePeriodLock } from './schemas/shift.schema';
import {
  CreateManualAttendanceDto,
  MyAttendanceQueryDto,
  ReviewAttendanceDto,
} from './dto/attendance.dto';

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

// 2026-12-21 09:00 Vietnam time.
const NOW = new Date('2026-12-21T02:00:00.000Z');

describe('Attendance (WF-TIME-01a) invariants', () => {
  let service: AttendanceService;
  const admin = { _id: new Types.ObjectId().toString(), role: UserRole.ADMIN };
  const superAdmin = {
    _id: new Types.ObjectId().toString(),
    role: UserRole.SUPER_ADMIN,
  };
  const staff = { _id: new Types.ObjectId().toString(), role: UserRole.STAFF };
  const employeeId = new Types.ObjectId();
  const recordId = new Types.ObjectId();
  const employee = {
    _id: employeeId,
    user: new Types.ObjectId(staff._id),
    status: EmploymentStatus.ACTIVE,
    joinedOn: '2026-01-01',
    endedOn: null,
    revision: 1,
  };
  const openRecord = {
    _id: recordId,
    employee: employeeId,
    workDate: '2026-12-21',
    clockInAt: new Date('2026-12-21T01:00:00.000Z'),
    clockOutAt: null,
    source: AttendanceSource.SELF,
    status: AttendanceStatus.OPEN,
    note: null,
    revision: 1,
  };
  const submitted = {
    ...openRecord,
    clockOutAt: new Date('2026-12-21T01:45:30.000Z'),
    status: AttendanceStatus.SUBMITTED,
    revision: 2,
  };
  const employees = {
    findOne: jest.fn(),
    findById: jest.fn(),
    updateOne: jest.fn(),
  };
  const records = {
    findOne: jest.fn(),
    findById: jest.fn(),
    find: jest.fn(),
    findOneAndUpdate: jest.fn(),
    create: jest.fn(),
    countDocuments: jest.fn(),
  };
  const audits = {
    create: jest.fn(),
    find: jest.fn(),
    countDocuments: jest.fn(),
  };
  const session = { marker: 'transaction-session' };
  // WF-TIME-01b: open period by default.
  const periods = {
    findOneAndUpdate: jest.fn(),
  };
  const connection = { transaction: jest.fn() };
  const manual = (): CreateManualAttendanceDto => ({
    employeeId: employeeId.toString(),
    clockInAt: '2026-12-20T08:00:00+07:00',
    clockOutAt: '2026-12-20T17:00:00+07:00',
    reason: 'Nhân viên quên chấm công',
  });
  const reviewDto = (
    decision:
      | AttendanceStatus.APPROVED
      | AttendanceStatus.REJECTED = AttendanceStatus.APPROVED,
  ): ReviewAttendanceDto => ({
    decision,
    reason: 'Đã đối chiếu lịch làm',
    expectedRevision: 2,
  });
  const page = { page: 1, limit: 25 };

  beforeEach(async () => {
    jest.clearAllMocks();
    connection.transaction.mockImplementation(
      (work: (s: unknown) => Promise<unknown>) => work(session),
    );
    employees.findOne.mockReturnValue(query(employee));
    employees.findById.mockReturnValue(query(employee));
    employees.updateOne.mockReturnValue(query({ modifiedCount: 1 }));
    records.findOne.mockReturnValue(query(openRecord));
    records.findById.mockReturnValue(query(submitted));
    records.find.mockReturnValue(query([]));
    records.countDocuments.mockReturnValue(query(0));
    records.findOneAndUpdate.mockReturnValue(query(submitted));
    records.create.mockImplementation(
      async (docs: Record<string, unknown>[]) => [
        {
          ...docs[0],
          _id: recordId,
          toObject: () => ({ ...docs[0], _id: recordId }),
        },
      ],
    );
    audits.create.mockResolvedValue([]);
    periods.findOneAndUpdate.mockReturnValue(query({ locked: false }));
    audits.find.mockReturnValue(query([]));
    audits.countDocuments.mockReturnValue(query(0));
    const module = await Test.createTestingModule({
      providers: [
        AttendanceService,
        { provide: getConnectionToken(), useValue: connection },
        { provide: getModelToken(Employee.name), useValue: employees },
        { provide: getModelToken(AttendanceRecord.name), useValue: records },
        { provide: getModelToken(WorkforceAudit.name), useValue: audits },
        {
          provide: getModelToken(AttendancePeriodLock.name),
          useValue: periods,
        },
      ],
    }).compile();
    service = module.get(AttendanceService);
    jest
      .spyOn(service as unknown as { now: () => Date }, 'now')
      .mockReturnValue(NOW);
  });

  const auditedWith = (action: string) =>
    expect(audits.create).toHaveBeenCalledWith(
      [expect.objectContaining({ entityType: 'ATTENDANCE', action })],
      { session },
    );

  describe('clockIn', () => {
    it('resolves the employee from the JWT user and opens a SELF record', async () => {
      const result = await service.clockIn(staff, ' đầu ca ');
      expect(employees.findOne).toHaveBeenCalledWith({
        user: new Types.ObjectId(staff._id),
      });
      expect(records.create).toHaveBeenCalledWith(
        [
          expect.objectContaining({
            employee: employeeId,
            workDate: '2026-12-21',
            clockInAt: NOW,
            clockOutAt: null,
            source: AttendanceSource.SELF,
            status: AttendanceStatus.OPEN,
            note: 'đầu ca',
            revision: 1,
          }),
        ],
        { session },
      );
      expect(result.workedMinutes).toBeNull();
      expect(audits.create).toHaveBeenCalledWith(
        [
          expect.objectContaining({
            entityType: 'ATTENDANCE',
            action: 'CLOCK_IN',
            reason: 'Tự chấm công vào',
            revision: 1,
            actor: new Types.ObjectId(staff._id),
            before: null,
          }),
        ],
        { session },
      );
    });

    it('ignores any client-supplied employee/time and uses the server clock', async () => {
      const spoofed = Object.assign(
        { ...staff },
        { employeeId: new Types.ObjectId().toString() },
      );
      await service.clockIn(spoofed);
      expect(employees.findOne).toHaveBeenCalledWith({
        user: new Types.ObjectId(staff._id),
      });
      expect(records.create.mock.calls[0][0][0].employee).toBe(employeeId);
      expect(records.create.mock.calls[0][0][0].clockInAt).toBe(NOW);
    });

    it('rejects customers, non-employees and inactive or out-of-window employees', async () => {
      await expect(
        service.clockIn({ ...staff, role: UserRole.CUSTOMER }),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        service.clockIn({ ...staff, status: false }),
      ).rejects.toThrow(ForbiddenException);
      employees.findOne.mockReturnValue(query(null));
      await expect(service.clockIn(staff)).rejects.toThrow(NotFoundException);
      employees.findOne.mockReturnValue(
        query({ ...employee, status: EmploymentStatus.ON_LEAVE }),
      );
      await expect(service.clockIn(staff)).rejects.toThrow(BadRequestException);
      employees.findOne.mockReturnValue(
        query({ ...employee, joinedOn: '2026-12-22' }),
      );
      await expect(service.clockIn(staff)).rejects.toThrow(BadRequestException);
      employees.findOne.mockReturnValue(
        query({ ...employee, endedOn: '2026-12-20' }),
      );
      await expect(service.clockIn(staff)).rejects.toThrow(BadRequestException);
      expect(records.create).not.toHaveBeenCalled();
      expect(audits.create).not.toHaveBeenCalled();
    });

    it('maps the partial unique OPEN index violation to 409', async () => {
      records.create.mockRejectedValueOnce(
        Object.assign(new Error('E11000 duplicate key'), {
          code: 11000,
          keyPattern: { employee: 1 },
        }),
      );
      await expect(service.clockIn(staff)).rejects.toThrow(
        new ConflictException('Bạn đang có một lượt chấm công chưa kết thúc'),
      );
    });
  });

  describe('clockOut', () => {
    it('closes the OPEN record with CAS and audits CLOCK_OUT', async () => {
      const result = await service.clockOut(staff);
      expect(records.findOne).toHaveBeenCalledWith({
        employee: employeeId,
        status: AttendanceStatus.OPEN,
      });
      expect(records.findOneAndUpdate).toHaveBeenCalledWith(
        { _id: recordId, revision: 1, status: AttendanceStatus.OPEN },
        {
          $set: { clockOutAt: NOW, status: AttendanceStatus.SUBMITTED },
          $inc: { revision: 1 },
        },
        expect.objectContaining({ session }),
      );
      expect(result.workedMinutes).toBe(45);
      auditedWith('CLOCK_OUT');
      expect(audits.create.mock.calls[0][0][0].before).toEqual(openRecord);
    });

    it('returns 404 without an OPEN record', async () => {
      records.findOne.mockReturnValue(query(null));
      await expect(service.clockOut(staff)).rejects.toThrow(NotFoundException);
      expect(audits.create).not.toHaveBeenCalled();
    });

    it('returns 409 when the record changed concurrently (CAS miss)', async () => {
      records.findOneAndUpdate.mockReturnValue(query(null));
      await expect(service.clockOut(staff)).rejects.toThrow(ConflictException);
      expect(audits.create).not.toHaveBeenCalled();
    });

    it('rejects shifts over 24h and points to manual entry', async () => {
      records.findOne.mockReturnValue(
        query({
          ...openRecord,
          clockInAt: new Date('2026-12-20T01:59:59.000Z'),
        }),
      );
      await expect(service.clockOut(staff)).rejects.toThrow(
        /liên hệ quản trị viên/,
      );
      expect(records.findOneAndUpdate).not.toHaveBeenCalled();
    });
  });

  describe('myRecords', () => {
    it('returns only own records in the default 31-day VN range with minutes', async () => {
      records.find.mockReturnValue(query([submitted]));
      records.countDocuments.mockReturnValue(query(1));
      const result = await service.myRecords(staff, page);
      expect(records.find).toHaveBeenCalledWith({
        employee: employeeId,
        workDate: { $gte: '2026-11-21', $lte: '2026-12-21' },
      });
      expect(result.data[0].workedMinutes).toBe(45);
      expect(result.total).toBe(1);
    });

    it('rejects ranges over 93 days or inverted', async () => {
      await expect(
        service.myRecords(staff, {
          ...page,
          from: '2026-01-01',
          to: '2026-12-21',
        }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.myRecords(staff, {
          ...page,
          from: '2026-12-21',
          to: '2026-12-01',
        }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.myRecords(staff, {
          ...page,
          from: '2026-09-20',
          to: '2026-12-21',
        }),
      ).resolves.toBeDefined();
    });
  });

  describe('createManual', () => {
    it('creates a SUBMITTED MANUAL record with the admin reason', async () => {
      const result = await service.createManual(manual(), admin);
      expect(records.create).toHaveBeenCalledWith(
        [
          expect.objectContaining({
            employee: employeeId,
            workDate: '2026-12-20',
            source: AttendanceSource.MANUAL,
            status: AttendanceStatus.SUBMITTED,
          }),
        ],
        { session },
      );
      // Serialises concurrent manual entries for the same employee (WriteConflict)
      expect(employees.updateOne).toHaveBeenCalledWith(
        { _id: employeeId },
        { $currentDate: { updatedAt: true } },
        { session },
      );
      expect(employees.updateOne.mock.invocationCallOrder[0]).toBeLessThan(
        records.find.mock.invocationCallOrder[0],
      );
      expect(result.workedMinutes).toBe(540);
      expect(audits.create).toHaveBeenCalledWith(
        [
          expect.objectContaining({
            action: 'MANUAL_CREATE',
            reason: manual().reason,
            actor: new Types.ObjectId(admin._id),
          }),
        ],
        { session },
      );
    });

    it('rejects STAFF with 403', async () => {
      await expect(service.createManual(manual(), staff)).rejects.toThrow(
        ForbiddenException,
      );
      expect(records.create).not.toHaveBeenCalled();
    });

    it('rejects overlap with existing non-rejected records, including OPEN ones', async () => {
      records.find.mockReturnValue(
        query([
          {
            ...submitted,
            clockInAt: new Date('2026-12-20T09:00:00.000Z'),
            clockOutAt: new Date('2026-12-20T12:00:00.000Z'),
          },
        ]),
      );
      await expect(service.createManual(manual(), admin)).rejects.toThrow(
        ConflictException,
      );
      expect(records.find).toHaveBeenCalledWith(
        expect.objectContaining({
          employee: employeeId,
          status: { $ne: AttendanceStatus.REJECTED },
        }),
      );
      // An OPEN record that started earlier extends to now and overlaps.
      records.find.mockReturnValue(
        query([
          {
            ...openRecord,
            clockInAt: new Date('2026-12-20T00:30:00.000Z'),
          },
        ]),
      );
      await expect(service.createManual(manual(), admin)).rejects.toThrow(
        ConflictException,
      );
      expect(records.create).not.toHaveBeenCalled();
    });

    it('rejects work dates outside the employment window and invalid intervals', async () => {
      employees.findById.mockReturnValue(
        query({ ...employee, joinedOn: '2026-12-21' }),
      );
      await expect(service.createManual(manual(), admin)).rejects.toThrow(
        BadRequestException,
      );
      employees.findById.mockReturnValue(
        query({ ...employee, endedOn: '2026-12-19' }),
      );
      await expect(service.createManual(manual(), admin)).rejects.toThrow(
        BadRequestException,
      );
      await expect(
        service.createManual(
          { ...manual(), clockOutAt: '2026-12-20T07:00:00+07:00' },
          admin,
        ),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.createManual(
          { ...manual(), clockOutAt: '2026-12-21T09:00:00+07:00' },
          admin,
        ),
      ).rejects.toThrow(BadRequestException);
      expect(records.create).not.toHaveBeenCalled();
    });
  });

  describe('review', () => {
    it('approves a SUBMITTED record with CAS and audits the decision', async () => {
      records.findOneAndUpdate.mockReturnValue(
        query({ ...submitted, status: AttendanceStatus.APPROVED, revision: 3 }),
      );
      await service.review(recordId.toString(), reviewDto(), admin);
      expect(records.findOneAndUpdate).toHaveBeenCalledWith(
        { _id: recordId, revision: 2, status: AttendanceStatus.SUBMITTED },
        {
          $set: {
            status: AttendanceStatus.APPROVED,
            reviewedBy: new Types.ObjectId(admin._id),
            reviewedAt: NOW,
          },
          $inc: { revision: 1 },
        },
        expect.objectContaining({ session }),
      );
      expect(audits.create).toHaveBeenCalledWith(
        [
          expect.objectContaining({
            action: AttendanceStatus.APPROVED,
            revision: 3,
            before: submitted,
          }),
        ],
        { session },
      );
    });

    it('rejects non-SUBMITTED records with 409', async () => {
      for (const status of [
        AttendanceStatus.OPEN,
        AttendanceStatus.APPROVED,
        AttendanceStatus.REJECTED,
      ]) {
        records.findById.mockReturnValue(query({ ...submitted, status }));
        await expect(
          service.review(recordId.toString(), reviewDto(), admin),
        ).rejects.toThrow(ConflictException);
      }
      expect(records.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('forbids self-approval by ADMIN but allows SUPER_ADMIN', async () => {
      employees.findById.mockReturnValue(
        query({ ...employee, user: new Types.ObjectId(admin._id) }),
      );
      await expect(
        service.review(recordId.toString(), reviewDto(), admin),
      ).rejects.toThrow(ForbiddenException);
      expect(records.findOneAndUpdate).not.toHaveBeenCalled();
      employees.findById.mockReturnValue(
        query({ ...employee, user: new Types.ObjectId(superAdmin._id) }),
      );
      await expect(
        service.review(recordId.toString(), reviewDto(), superAdmin),
      ).resolves.toBeDefined();
      auditedWith(AttendanceStatus.APPROVED);
    });

    it('fails closed when the record employee cannot be resolved', async () => {
      employees.findById.mockReturnValue(query(null));
      await expect(
        service.review(recordId.toString(), reviewDto(), admin),
      ).rejects.toThrow(ConflictException);
      expect(records.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('returns 409 on a stale revision', async () => {
      records.findOneAndUpdate.mockReturnValue(query(null));
      await expect(
        service.review(
          recordId.toString(),
          reviewDto(AttendanceStatus.REJECTED),
          admin,
        ),
      ).rejects.toThrow(ConflictException);
      expect(audits.create).not.toHaveBeenCalled();
    });

    it('rejects STAFF reviewers', async () => {
      await expect(
        service.review(recordId.toString(), reviewDto(), staff),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  it('every write fails together with its audit (same transaction)', async () => {
    audits.create.mockRejectedValue(new Error('audit unavailable'));
    await expect(service.clockIn(staff)).rejects.toThrow('audit unavailable');
    await expect(service.clockOut(staff)).rejects.toThrow('audit unavailable');
    await expect(service.createManual(manual(), admin)).rejects.toThrow(
      'audit unavailable',
    );
    await expect(
      service.review(recordId.toString(), reviewDto(), admin),
    ).rejects.toThrow('audit unavailable');
    expect(connection.transaction).toHaveBeenCalledTimes(4);
    for (const call of audits.create.mock.calls)
      expect(call[1]).toEqual({ session });
  });

  it('list and history reject STAFF and include workedMinutes for admins', async () => {
    await expect(service.list(page, staff)).rejects.toThrow(ForbiddenException);
    await expect(
      service.history(recordId.toString(), page, staff),
    ).rejects.toThrow(ForbiddenException);
    records.find.mockReturnValue(query([submitted]));
    const result = await service.list(
      {
        ...page,
        employeeId: employeeId.toString(),
        status: AttendanceStatus.SUBMITTED,
      },
      admin,
    );
    expect(records.find).toHaveBeenCalledWith({
      workDate: { $gte: '2026-11-21', $lte: '2026-12-21' },
      employee: employeeId,
      status: AttendanceStatus.SUBMITTED,
    });
    expect(result.data[0].workedMinutes).toBe(45);
    await service.history(recordId.toString(), page, admin);
    expect(audits.find).toHaveBeenCalledWith({
      entityType: 'ATTENDANCE',
      entityId: recordId,
    });
  });

  it('validates DTOs: reason length, offset-bearing instants, review decision', async () => {
    expect(
      await validate(plainToInstance(CreateManualAttendanceDto, manual())),
    ).toHaveLength(0);
    for (const bad of [
      { reason: '  a  ' },
      { clockInAt: '2026-12-20T08:00:00' },
      { employeeId: 'not-an-id' },
    ]) {
      const errors = await validate(
        plainToInstance(CreateManualAttendanceDto, { ...manual(), ...bad }),
      );
      expect(errors.length).toBeGreaterThan(0);
    }
    const badReview = plainToInstance(ReviewAttendanceDto, {
      ...reviewDto(),
      decision: AttendanceStatus.OPEN,
      expectedRevision: 0,
    });
    expect((await validate(badReview)).length).toBe(2);
    const badRange = plainToInstance(MyAttendanceQueryDto, {
      from: '2026-02-30',
    });
    expect((await validate(badRange)).length).toBeGreaterThan(0);
  });

  it('controller roles: self routes allow STAFF, admin routes do not', () => {
    const roles = (name: keyof AttendanceController): string[] =>
      Reflect.getMetadata(ROLES_KEY, AttendanceController.prototype[name]) ??
      Reflect.getMetadata(ROLES_KEY, AttendanceController);
    for (const name of ['clockIn', 'clockOut', 'mine'] as const)
      expect(roles(name)).toContain(UserRole.STAFF);
    for (const name of ['list', 'createManual', 'review', 'history'] as const) {
      expect(roles(name)).not.toContain(UserRole.STAFF);
      expect(roles(name)).toEqual([UserRole.ADMIN, UserRole.SUPER_ADMIN]);
    }
  });
});
