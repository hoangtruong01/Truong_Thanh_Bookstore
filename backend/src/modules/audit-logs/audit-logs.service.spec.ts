/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument */
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Types } from 'mongoose';
import { lastValueFrom, Observable } from 'rxjs';
import { StaffPermission } from '../../common/enums';
import {
  AuditContextInterceptor,
  buildAuditContext,
  getAuditContext,
  runWithAuditContext,
} from './audit-context';
import {
  AuditAction,
  AuditEntityType,
  viewableEntityTypes,
} from './audit-log.types';
import {
  auditValuesEqual,
  diffFields,
  sanitizeAuditValue,
  sanitizeChanges,
  sanitizeMeta,
} from './audit-log.sanitize';
import { AuditLogsService } from './audit-logs.service';

const ADMIN = { role: 'ADMIN' };
const SUPER = { role: 'SUPER_ADMIN' };
const staff = (...permissions: string[]) => ({ role: 'STAFF', permissions });
const CUSTOMER = {
  role: 'CUSTOMER',
  permissions: [StaffPermission.MANAGE_INVENTORY],
};

describe('audit-log.sanitize', () => {
  it('bỏ khóa bí mật ở mọi cấp, cắt chuỗi dài, ObjectId/Date thành chuỗi', () => {
    const id = new Types.ObjectId();
    const out = sanitizeAuditValue({
      password: 'x',
      refreshTokenHash: 'y',
      nested: { resetOtp: '1', apiKey: 'k', keep: 'ok' },
      id,
      at: new Date('2026-12-23T00:00:00Z'),
      long: 'a'.repeat(300),
      fn: () => 1,
    }) as Record<string, any>;
    expect(out).not.toHaveProperty('password');
    expect(out).not.toHaveProperty('refreshTokenHash');
    expect(out.nested).toEqual({ keep: 'ok' });
    expect(out.id).toBe(id.toHexString());
    expect(out.at).toBe('2026-12-23T00:00:00.000Z');
    expect(out.long).toHaveLength(201);
    expect(out).not.toHaveProperty('fn');
  });

  it('sanitizeChanges loại thay đổi trên trường bí mật', () => {
    const out = sanitizeChanges([
      { field: 'password', before: 'a', after: 'b' },
      { field: 'role', label: 'Vai trò', before: 'CUSTOMER', after: 'STAFF' },
    ]);
    expect(out).toEqual([
      { field: 'role', label: 'Vai trò', before: 'CUSTOMER', after: 'STAFF' },
    ]);
  });

  it('sanitizeMeta bỏ giá trị rỗng; trả undefined khi không còn gì', () => {
    expect(sanitizeMeta({ a: undefined, b: null })).toBeUndefined();
    expect(sanitizeMeta({ a: 1, token: 'x' })).toEqual({ a: 1 });
  });

  it('khoá chỉ chứa "hash" cũng bị bỏ', () => {
    expect(sanitizeMeta({ resetCodeHash: 'h', keep: 1 })).toEqual({ keep: 1 });
  });

  it('mảng giá trị đơn so như tập hợp; diffFields chỉ trả trường đổi', () => {
    expect(auditValuesEqual(['A', 'B'], ['B', 'A'])).toBe(true);
    expect(auditValuesEqual(['A'], ['A', 'B'])).toBe(false);
    expect(
      diffFields(
        { tier: 'GOLD', perms: ['A', 'B'], password: 'x' },
        { tier: 'VIP', perms: ['B', 'A'], password: 'y' },
        [
          { key: 'tier', label: 'Hạng' },
          { key: 'perms', label: 'Quyền' },
          { key: 'password', label: 'Mật khẩu' },
        ],
      ),
    ).toEqual([{ field: 'tier', label: 'Hạng', before: 'GOLD', after: 'VIP' }]);
  });
});

describe('viewableEntityTypes', () => {
  it('ADMIN và SUPER_ADMIN xem mọi loại', () => {
    expect(viewableEntityTypes(ADMIN)).toEqual(Object.values(AuditEntityType));
    expect(viewableEntityTypes(SUPER)).toEqual(Object.values(AuditEntityType));
  });

  it('STAFF quyền kho chỉ xem kho/chuyển kho/kiểm kê, không xem tài khoản', () => {
    expect(
      viewableEntityTypes(staff(StaffPermission.MANAGE_INVENTORY)),
    ).toEqual([
      AuditEntityType.INVENTORY,
      AuditEntityType.WAREHOUSE,
      AuditEntityType.STOCK_TRANSFER,
      AuditEntityType.STOCK_AUDIT,
    ]);
  });

  it('STAFF quyền khách hàng chỉ xem khách hàng', () => {
    expect(
      viewableEntityTypes(staff(StaffPermission.MANAGE_CUSTOMERS)),
    ).toEqual([AuditEntityType.CUSTOMER]);
  });

  it('STAFF không có quyền liên quan và CUSTOMER không xem được gì', () => {
    expect(viewableEntityTypes(staff(StaffPermission.MANAGE_ORDERS))).toEqual(
      [],
    );
    expect(viewableEntityTypes(CUSTOMER)).toEqual([]);
    expect(viewableEntityTypes({})).toEqual([]);
  });
});

describe('audit-context', () => {
  it('buildAuditContext lấy người thao tác, IP, mã yêu cầu và route mẫu', () => {
    const ctx = buildAuditContext({
      user: { _id: 'u1', fullName: 'Lê Thu Hà', role: 'STAFF' },
      ip: '10.0.0.1',
      method: 'PATCH',
      baseUrl: '/api/users',
      route: { path: '/:id/permissions' },
      path: '/api/users/abc/permissions',
      get: (h: string) => (h === 'x-request-id' ? 'req-9' : undefined),
    });
    expect(ctx).toEqual({
      actor: { id: 'u1', name: 'Lê Thu Hà', role: 'STAFF' },
      ip: '10.0.0.1',
      correlationId: 'req-9',
      route: 'PATCH /api/users/:id/permissions',
    });
  });

  it('interceptor giữ ngữ cảnh cho code bất đồng bộ trong handler', async () => {
    const interceptor = new AuditContextInterceptor();
    const http = {
      getType: () => 'http',
      switchToHttp: () => ({
        getRequest: () => ({
          user: { _id: 'u2', fullName: 'An', role: 'ADMIN' },
          method: 'POST',
          path: '/x',
        }),
      }),
    } as any;
    const handler = {
      handle: () =>
        new Observable((sub) => {
          void (async () => {
            await new Promise((r) => setTimeout(r, 1));
            sub.next(getAuditContext()?.actor?.name);
            sub.complete();
          })();
        }),
    };
    await expect(
      lastValueFrom(interceptor.intercept(http, handler)),
    ).resolves.toBe('An');
    expect(getAuditContext()).toBeUndefined();
  });
});

describe('AuditLogsService', () => {
  const chain = (rows: any[]) => {
    const q: any = {
      sort: jest.fn(() => q),
      skip: jest.fn(() => q),
      limit: jest.fn(() => q),
      select: jest.fn(() => q),
      lean: jest.fn(() => q),
      exec: jest.fn().mockResolvedValue(rows),
    };
    return q;
  };
  let model: any;
  let service: AuditLogsService;

  beforeEach(() => {
    model = {
      create: jest.fn().mockResolvedValue({}),
      find: jest.fn(() => chain([])),
      countDocuments: jest.fn(() => ({ exec: jest.fn().mockResolvedValue(0) })),
      aggregate: jest.fn(() => ({ exec: jest.fn().mockResolvedValue([]) })),
    };
    service = new AuditLogsService(model);
  });

  const input = {
    entityType: AuditEntityType.USER,
    entityId: 'target',
    action: AuditAction.USER_LOCK,
    changes: [{ field: 'status', before: true, after: false }],
  };

  it('lấy người thao tác từ ngữ cảnh request', async () => {
    const actorId = new Types.ObjectId().toHexString();
    await runWithAuditContext(
      {
        actor: { id: actorId, name: 'An', role: 'ADMIN' },
        ip: '1.2.3.4',
        correlationId: 'c1',
        route: 'PATCH /users/:id/status',
      },
      () => service.record(input),
    );
    const doc = model.create.mock.calls[0][0];
    expect(String(doc.actorId)).toBe(actorId);
    expect(doc).toMatchObject({
      actorName: 'An',
      actorRole: 'ADMIN',
      ip: '1.2.3.4',
      correlationId: 'c1',
      route: 'PATCH /users/:id/status',
      entityType: 'USER',
      entityId: 'target',
      action: 'USER_LOCK',
    });
  });

  it('trong request: id người thao tác lấy từ ngữ cảnh, khớp với tên (không lấy actorId truyền vào)', async () => {
    const ctxId = new Types.ObjectId().toHexString();
    const passedId = new Types.ObjectId().toHexString();
    await runWithAuditContext(
      { actor: { id: ctxId, name: 'An', role: 'ADMIN' } },
      () => service.record({ ...input, actorId: passedId }),
    );
    const doc = model.create.mock.calls[0][0];
    expect(String(doc.actorId)).toBe(ctxId);
    expect(doc.actorName).toBe('An');
  });

  it('refs được khử trùng lặp', async () => {
    await service.record({ ...input, refs: ['p1', 'p2', 'p1'] });
    expect(model.create.mock.calls[0][0].refs).toEqual(['p1', 'p2']);
  });

  it('ngoài request dùng actorId truyền vào; id không hợp lệ thành null', async () => {
    const id = new Types.ObjectId().toHexString();
    await service.record({ ...input, actorId: id });
    expect(String(model.create.mock.calls[0][0].actorId)).toBe(id);
    await service.record({ ...input, actorId: 'not-an-id' });
    expect(model.create.mock.calls[1][0].actorId).toBeNull();
  });

  it('có session: ghi cùng session và để lỗi nổi lên (transaction rollback)', async () => {
    const session = {} as any;
    model.create.mockRejectedValueOnce(new Error('db down'));
    await expect(service.record(input, session)).rejects.toThrow('db down');
    expect(model.create).toHaveBeenCalledWith([expect.any(Object)], {
      session,
    });
  });

  it('không session: lỗi ghi nhật ký không làm hỏng thao tác chính', async () => {
    model.create.mockRejectedValueOnce(new Error('db down'));
    const spy = jest
      .spyOn((service as any).logger, 'error')
      .mockImplementation(() => undefined);
    await expect(service.record(input)).resolves.toBeUndefined();
    expect(spy.mock.calls[0][0]).toContain('USER/USER_LOCK');
    spy.mockRestore();
  });

  describe('buildFilter / phân quyền đọc', () => {
    it('ADMIN không lọc loại → mọi loại', () => {
      const f = service.buildFilter({}, ADMIN);
      expect(f.entityType).toEqual({ $in: Object.values(AuditEntityType) });
    });

    it('STAFF kho không xem được lịch sử tài khoản', () => {
      expect(() =>
        service.buildFilter(
          { entityType: AuditEntityType.USER },
          staff(StaffPermission.MANAGE_INVENTORY),
        ),
      ).toThrow(ForbiddenException);
    });

    it('STAFF không quyền liên quan và CUSTOMER bị chặn', () => {
      expect(() =>
        service.buildFilter({}, staff(StaffPermission.MANAGE_ORDERS)),
      ).toThrow(ForbiddenException);
      expect(() => service.buildFilter({}, CUSTOMER)).toThrow(
        ForbiddenException,
      );
    });

    it('entityId bắt buộc kèm entityType', () => {
      expect(() => service.buildFilter({ entityId: 'x' }, ADMIN)).toThrow(
        BadRequestException,
      );
    });

    it('includeRelated: gồm bản ghi có refs, vẫn giới hạn trong loại được xem', () => {
      const f = service.buildFilter(
        {
          entityType: AuditEntityType.INVENTORY,
          entityId: 'p1',
          includeRelated: true,
        },
        staff(StaffPermission.MANAGE_INVENTORY),
      );
      expect(f.$or).toEqual([
        { entityType: AuditEntityType.INVENTORY, entityId: 'p1' },
        {
          refs: 'p1',
          entityType: {
            $in: [
              AuditEntityType.INVENTORY,
              AuditEntityType.WAREHOUSE,
              AuditEntityType.STOCK_TRANSFER,
              AuditEntityType.STOCK_AUDIT,
            ],
          },
        },
      ]);
      const own = service.buildFilter(
        { entityType: AuditEntityType.INVENTORY, entityId: 'p1' },
        ADMIN,
      );
      expect(own.$or).toEqual([
        { entityType: AuditEntityType.INVENTORY, entityId: 'p1' },
      ]);
    });

    it('khoảng ngày theo giờ VN, từ chối ngày ngược', () => {
      const f: any = service.buildFilter(
        { from: '2026-12-01', to: '2026-12-23' },
        ADMIN,
      );
      expect(f.createdAt.$gte.toISOString()).toBe('2026-11-30T17:00:00.000Z');
      expect(f.createdAt.$lte.toISOString()).toBe('2026-12-23T16:59:59.999Z');
      expect(() =>
        service.buildFilter({ from: '2026-12-23', to: '2026-12-01' }, ADMIN),
      ).toThrow(BadRequestException);
    });
  });

  it('list: phân trang, kẹp limit, điền nhãn sản phẩm/khách còn thiếu', async () => {
    const pid = new Types.ObjectId();
    const cid = new Types.ObjectId();
    model.find = jest.fn(() =>
      chain([
        { entityType: 'INVENTORY', entityId: String(pid) },
        { entityType: 'CUSTOMER', entityId: String(cid) },
        { entityType: 'USER', entityId: 'u', entityLabel: 'Hà' },
      ]),
    );
    model.countDocuments = jest.fn(() => ({
      exec: jest.fn().mockResolvedValue(3),
    }));
    const productModel: any = {
      find: jest.fn(() => chain([{ _id: pid, sku: 'VO-96', name: 'Vở' }])),
    };
    const userModel: any = {
      find: jest.fn(() => chain([{ _id: cid, fullName: 'THCS Lê Lợi' }])),
    };
    service = new AuditLogsService(model, productModel, userModel);
    const res = await service.list({ page: 2, limit: 500 }, ADMIN);
    expect(res.page).toBe(2);
    expect(res.limit).toBe(100);
    expect(res.data.map((r) => r.entityLabel)).toEqual([
      'VO-96 · Vở',
      'THCS Lê Lợi',
      'Hà',
    ]);
    const q = model.find.mock.results[0].value;
    expect(q.skip).toHaveBeenCalledWith(100);
    expect(q.sort).toHaveBeenCalledWith({ createdAt: -1, _id: -1 });
  });

  it('actors: chỉ gom trên loại được xem', async () => {
    model.aggregate = jest.fn(() => ({
      exec: jest
        .fn()
        .mockResolvedValue([{ _id: new Types.ObjectId(), name: 'An' }]),
    }));
    const res = await service.actors(staff(StaffPermission.MANAGE_CUSTOMERS));
    expect(res[0].name).toBe('An');
    const match = model.aggregate.mock.calls[0][0][0].$match;
    expect(match.entityType).toEqual({ $in: [AuditEntityType.CUSTOMER] });
  });
});
