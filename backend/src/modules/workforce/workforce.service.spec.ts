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
import { WorkforceService } from './workforce.service';
import { UserRole } from '../../common/enums';
import { User } from '../users/schemas/user.schema';
import { Order } from '../orders/schemas/order.schema';
import { POSOrder } from '../pos/schemas/pos-order.schema';
import {
  AttributionSource,
  AttributionStatus,
  Employee,
  EmploymentStatus,
  SalesAttribution,
  WorkforceAudit,
} from './schemas/workforce.schema';
import { CreateEmployeeDto, SaveAttributionDto } from './dto/workforce.dto';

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

describe('Workforce identity and attribution invariants', () => {
  let service: WorkforceService;
  const admin = { _id: new Types.ObjectId().toString(), role: UserRole.ADMIN };
  const staff = { _id: new Types.ObjectId().toString(), role: UserRole.STAFF };
  const employeeId = new Types.ObjectId();
  const sourceId = new Types.ObjectId().toString();
  const recordId = new Types.ObjectId();
  const employee = {
    _id: employeeId,
    user: new Types.ObjectId(staff._id),
    revision: 1,
    employeeCode: 'NV01',
  };
  const employees = {
    findOne: jest.fn(),
    findById: jest.fn(),
    findOneAndUpdate: jest.fn(),
    create: jest.fn(),
    countDocuments: jest.fn(),
  };
  const attributions = {
    findOne: jest.fn(),
    findOneAndUpdate: jest.fn(),
    create: jest.fn(),
  };
  const audits = { create: jest.fn() };
  const users = { findOne: jest.fn() };
  const orders = { findById: jest.fn() };
  const posOrders = { findById: jest.fn() };
  const session = { marker: 'transaction-session' };
  const connection = { transaction: jest.fn() };
  const draft = (): SaveAttributionDto => ({
    expectedRevision: 0,
    allocations: [{ employeeId: employeeId.toString(), shareBps: 6000 }],
    reason: 'Có chứng từ tư vấn',
  });
  const profile = (): CreateEmployeeDto => ({
    userId: staff._id,
    employeeCode: 'NV01',
    department: 'Kinh doanh',
    position: 'Tư vấn',
    storeCodes: ['TT01'],
    status: EmploymentStatus.ACTIVE,
    joinedOn: '2026-01-01',
    reason: 'Tạo hồ sơ nhân viên',
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    connection.transaction.mockImplementation(
      (work: (s: unknown) => Promise<unknown>) => work(session),
    );
    users.findOne.mockReturnValue(query({ _id: staff._id }));
    employees.findOne.mockReturnValue(query(employee));
    employees.findById.mockReturnValue(query(employee));
    employees.findOneAndUpdate.mockReturnValue(
      query({ ...employee, revision: 2 }),
    );
    employees.countDocuments.mockReturnValue(query(1));
    employees.create.mockImplementation(
      async (docs: Record<string, unknown>[]) => [
        {
          ...docs[0],
          _id: employeeId,
          toObject: () => ({ ...docs[0], _id: employeeId }),
        },
      ],
    );
    attributions.findOne.mockReturnValue(query(null));
    attributions.create.mockImplementation(
      async (docs: Record<string, unknown>[]) => [
        {
          ...docs[0],
          _id: recordId,
          toObject: () => ({ ...docs[0], _id: recordId }),
        },
      ],
    );
    audits.create.mockResolvedValue([]);
    const source = {
      createdAt: new Date('2026-12-10T00:00:00+07:00'),
      status: 'COMPLETED',
      cashier: new Types.ObjectId(admin._id),
    };
    posOrders.findById.mockReturnValue(query(source));
    orders.findById.mockReturnValue(
      query({
        createdAt: source.createdAt,
        orderStatus: 'DELIVERED',
        orderSource: 'WEB',
      }),
    );
    const module = await Test.createTestingModule({
      providers: [
        WorkforceService,
        { provide: getConnectionToken(), useValue: connection },
        { provide: getModelToken(Employee.name), useValue: employees },
        {
          provide: getModelToken(SalesAttribution.name),
          useValue: attributions,
        },
        { provide: getModelToken(WorkforceAudit.name), useValue: audits },
        { provide: getModelToken(User.name), useValue: users },
        { provide: getModelToken(Order.name), useValue: orders },
        { provide: getModelToken(POSOrder.name), useValue: posOrders },
      ],
    }).compile();
    service = module.get(WorkforceService);
  });

  it('isolates self-service by authenticated user and rejects customers', async () => {
    await service.getMyProfile(staff);
    expect(employees.findOne).toHaveBeenCalledWith({
      user: new Types.ObjectId(staff._id),
    });
    await expect(
      service.getMyProfile({ ...staff, role: UserRole.CUSTOMER }),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      service.getEmployee(employeeId.toString(), staff),
    ).rejects.toThrow(ForbiddenException);
  });

  it('records employee and audit with the same transaction and excludes DTO extras', async () => {
    const dto = Object.assign(profile(), {
      salary: 9000000,
      permissions: ['ADMIN'],
    });
    const result = await service.createEmployee(dto, admin);
    expect(result).not.toHaveProperty('salary');
    expect(result).not.toHaveProperty('permissions');
    expect(audits.create).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          entityType: 'EMPLOYEE',
          revision: 1,
          actor: new Types.ObjectId(admin._id),
        }),
      ],
      { session },
    );
    expect(employees.create).toHaveBeenCalledWith(expect.any(Array), {
      session,
    });
  });

  it('does not create a profile for a customer or disabled account', async () => {
    users.findOne.mockReturnValue(query(null));
    await expect(service.createEmployee(profile(), admin)).rejects.toThrow(
      BadRequestException,
    );
    expect(employees.create).not.toHaveBeenCalled();
    expect(users.findOne).toHaveBeenCalledWith(
      expect.objectContaining({
        status: true,
        role: { $in: [UserRole.STAFF, UserRole.ADMIN, UserRole.SUPER_ADMIN] },
      }),
    );
  });

  it('rejects invalid employment dates and stale profile revisions', async () => {
    await expect(
      service.createEmployee(
        { ...profile(), status: EmploymentStatus.TERMINATED },
        admin,
      ),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.createEmployee({ ...profile(), endedOn: '2025-01-01' }, admin),
    ).rejects.toThrow(BadRequestException);
    employees.findOneAndUpdate.mockReturnValue(query(null));
    await expect(
      service.updateEmployee(
        employeeId.toString(),
        { ...profile(), expectedRevision: 1 },
        admin,
      ),
    ).rejects.toThrow(ConflictException);
    expect(audits.create).not.toHaveBeenCalled();
  });

  it('fails the transaction when audit cannot be persisted', async () => {
    audits.create.mockRejectedValueOnce(new Error('audit unavailable'));
    await expect(service.createEmployee(profile(), admin)).rejects.toThrow(
      'audit unavailable',
    );
    expect(connection.transaction).toHaveBeenCalledTimes(1);
  });

  it('keeps online without evidence unallocated and never substitutes the cashier', async () => {
    const online = await service.getAttribution(
      AttributionSource.ONLINE,
      sourceId,
      admin,
    );
    expect(online).toMatchObject({
      allocationStatus: 'UNALLOCATED',
      unallocatedBps: 10000,
      record: null,
    });
    const pos = await service.getAttribution(
      AttributionSource.POS,
      sourceId,
      admin,
    );
    expect(pos.source.cashierUserId?.toString()).toBe(admin._id);
    expect(pos.record).toBeNull();
    expect(attributions.create).not.toHaveBeenCalled();
  });

  it('saves a salesperson distinct from cashier as a draft and records evidence', async () => {
    const result = await service.saveAttribution(
      AttributionSource.POS,
      sourceId,
      draft(),
      admin,
    );
    expect(result.allocations[0].employee.toString()).toBe(
      employeeId.toString(),
    );
    expect(result.status).toBe(AttributionStatus.DRAFT);
    expect(result.approvedBy).toBeNull();
    expect(audits.create).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          action: 'SAVE_DRAFT',
          reason: draft().reason,
        }),
      ],
      { session },
    );
  });

  it('rejects duplicate employees, fractional shares and total over 100%', async () => {
    for (const allocations of [
      [draft().allocations[0], draft().allocations[0]],
      [{ employeeId: employeeId.toString(), shareBps: 1.5 }],
      [{ employeeId: employeeId.toString(), shareBps: 10001 }],
    ]) {
      await expect(
        service.saveAttribution(
          AttributionSource.POS,
          sourceId,
          { ...draft(), allocations },
          admin,
        ),
      ).rejects.toThrow(BadRequestException);
    }
    expect(attributions.create).not.toHaveBeenCalled();
  });

  it('requires employment covering the sale date and a real source order', async () => {
    employees.countDocuments.mockReturnValue(query(0));
    await expect(
      service.saveAttribution(AttributionSource.POS, sourceId, draft(), admin),
    ).rejects.toThrow(BadRequestException);
    expect(employees.countDocuments).toHaveBeenCalledWith(
      expect.objectContaining({ joinedOn: { $lte: '2026-12-10' } }),
    );
    posOrders.findById.mockReturnValue(query(null));
    await expect(
      service.getAttribution(AttributionSource.POS, sourceId, admin),
    ).rejects.toThrow(NotFoundException);
  });

  it('rejects stale/replayed drafts and locked records without another audit event', async () => {
    attributions.findOne.mockReturnValue(query({ revision: 1 }));
    await expect(
      service.saveAttribution(AttributionSource.POS, sourceId, draft(), admin),
    ).rejects.toThrow(ConflictException);
    attributions.findOne.mockReturnValue(
      query({ revision: 1, lockedAt: new Date() }),
    );
    await expect(
      service.saveAttribution(
        AttributionSource.POS,
        sourceId,
        { ...draft(), expectedRevision: 1 },
        admin,
      ),
    ).rejects.toThrow(ConflictException);
    expect(audits.create).not.toHaveBeenCalled();
  });

  it('approval requires the expected draft revision and records policy/approver', async () => {
    const before = {
      _id: recordId,
      revision: 1,
      status: AttributionStatus.DRAFT,
      allocations: [{ employee: employeeId, shareBps: 6000 }],
    };
    attributions.findOne.mockReturnValue(query(before));
    attributions.findOneAndUpdate.mockReturnValue(
      query({ ...before, revision: 2, status: AttributionStatus.APPROVED }),
    );
    await service.approveAttribution(
      AttributionSource.POS,
      sourceId,
      {
        expectedRevision: 1,
        policyReference: 'POLICY-OWNER-2026-V1',
        reason: 'Duyệt theo chính sách chủ cửa hàng',
      },
      admin,
    );
    expect(attributions.findOneAndUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        revision: 1,
        status: AttributionStatus.DRAFT,
        lockedAt: null,
      }),
      expect.objectContaining({
        $set: expect.objectContaining({
          policyReference: 'POLICY-OWNER-2026-V1',
          approvedBy: new Types.ObjectId(admin._id),
        }),
      }),
      expect.objectContaining({ session }),
    );
    expect(audits.create).toHaveBeenCalledWith(
      [expect.objectContaining({ revision: 2, action: 'APPROVE', before })],
      { session },
    );
    attributions.findOneAndUpdate.mockReturnValue(query(null));
    await expect(
      service.approveAttribution(
        AttributionSource.POS,
        sourceId,
        {
          expectedRevision: 1,
          policyReference: 'POLICY-OWNER-2026-V1',
          reason: 'Retry approval',
        },
        admin,
      ),
    ).rejects.toThrow(ConflictException);
  });

  it('only approved shares reduce the unallocated balance', async () => {
    attributions.findOne.mockReturnValue(
      query({
        status: AttributionStatus.DRAFT,
        allocations: [{ employee: employeeId, shareBps: 6000 }],
      }),
    );
    expect(
      (await service.getAttribution(AttributionSource.POS, sourceId, admin))
        .unallocatedBps,
    ).toBe(10000);
    attributions.findOne.mockReturnValue(
      query({
        status: AttributionStatus.APPROVED,
        allocations: [{ employee: employeeId, shareBps: 6000 }],
      }),
    );
    expect(
      await service.getAttribution(AttributionSource.POS, sourceId, admin),
    ).toMatchObject({ allocationStatus: 'PARTIAL', unallocatedBps: 4000 });
  });

  it('validates nested API payloads instead of accepting malformed shares/dates', async () => {
    const valid = plainToInstance(CreateEmployeeDto, profile());
    expect(await validate(valid)).toHaveLength(0);
    const invalid = plainToInstance(CreateEmployeeDto, {
      ...profile(),
      joinedOn: '2026-02-30',
    });
    expect((await validate(invalid)).length).toBeGreaterThan(0);
    const invalidDraft = plainToInstance(SaveAttributionDto, {
      ...draft(),
      allocations: [{ employeeId: 'invalid', shareBps: -1 }],
    });
    expect((await validate(invalidDraft)).length).toBeGreaterThan(0);
  });
});
