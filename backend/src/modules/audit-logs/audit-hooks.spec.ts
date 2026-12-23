/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return */
import { Mongoose, Types } from 'mongoose';
import { InventoryTransactionType, StaffPermission } from '../../common/enums';
import { CustomersService } from '../customers/customers.service';
import {
  InventoryService,
  stockAuditAction,
} from '../inventory/inventory.service';
import { StockAuditsService } from '../stock-audits/stock-audits.service';
import { UsersService } from '../users/users.service';
import { WarehousesService } from '../warehouses/warehouses.service';
import { AuditAction, AuditEntityType } from './audit-log.types';
import {
  AUDIT_LOG_IMMUTABLE_MESSAGE,
  AuditLogSchema,
} from './schemas/audit-log.schema';

const q = (value: any) => {
  const c: any = {
    session: jest.fn(() => c),
    select: jest.fn(() => c),
    populate: jest.fn(() => c),
    lean: jest.fn(() => c),
    exec: jest.fn().mockResolvedValue(value),
  };
  return c;
};

describe('AuditLog schema chỉ thêm vào', () => {
  const mongoose = new Mongoose();
  mongoose.set('bufferCommands', false);
  const Model = mongoose.model('AuditLogTest', AuditLogSchema);

  it.each([
    ['updateOne', () => Model.updateOne({}, { action: 'X' }).exec()],
    ['updateMany', () => Model.updateMany({}, { action: 'X' }).exec()],
    ['findOneAndUpdate', () => Model.findOneAndUpdate({}, {}).exec()],
    ['replaceOne', () => Model.replaceOne({}, {}).exec()],
    ['deleteOne', () => Model.deleteOne({}).exec()],
    ['deleteMany', () => Model.deleteMany({}).exec()],
    ['findOneAndDelete', () => Model.findOneAndDelete({}).exec()],
  ])('chặn %s', async (_name, run) => {
    await expect(run()).rejects.toThrow(AUDIT_LOG_IMMUTABLE_MESSAGE);
  });

  it('chặn lưu lại một bản ghi đã có', async () => {
    const doc = new Model({
      entityType: AuditEntityType.USER,
      entityId: 'x',
      action: AuditAction.USER_LOCK,
    });
    doc.isNew = false;
    await expect(doc.save()).rejects.toThrow(AUDIT_LOG_IMMUTABLE_MESSAGE);
    await expect(doc.deleteOne()).rejects.toThrow(AUDIT_LOG_IMMUTABLE_MESSAGE);
  });
});

describe('Điểm ghi nhật ký trong module nghiệp vụ', () => {
  let audit: { record: jest.Mock };
  beforeEach(() => {
    audit = { record: jest.fn().mockResolvedValue(undefined) };
  });

  describe('Tồn kho', () => {
    const PID = '507f1f77bcf86cd799439011';
    function inventory(opts: {
      session?: any;
      before?: number;
      after: number;
    }) {
      let n = 0;
      const inventoryModel: any = {
        findOne: jest.fn(() => {
          n++;
          return q({
            product: PID,
            currentStock:
              n === 1 && opts.before !== undefined ? opts.before : opts.after,
            costPrice: 1000,
            save: jest.fn(),
          });
        }),
        db: opts.session
          ? { startSession: jest.fn().mockResolvedValue(opts.session) }
          : {},
      };
      const transactionModel: any = {
        findOne: jest.fn(() => q(null)),
        create: jest.fn().mockResolvedValue({}),
      };
      const products: any = {
        updateStock: jest.fn(),
        deductStock: jest.fn(),
      };
      return {
        service: new InventoryService(
          inventoryModel,
          transactionModel,
          products,
          audit as any,
        ),
        transactionModel,
      };
    }

    it('ánh xạ loại biến động → hành động', () => {
      expect(stockAuditAction(InventoryTransactionType.IMPORT)).toBe(
        AuditAction.STOCK_IMPORT,
      );
      expect(stockAuditAction(InventoryTransactionType.SALE)).toBe(
        AuditAction.STOCK_EXPORT,
      );
      expect(stockAuditAction(InventoryTransactionType.RETURN)).toBe(
        AuditAction.STOCK_RETURN,
      );
      expect(stockAuditAction(InventoryTransactionType.DAMAGE)).toBe(
        AuditAction.STOCK_DAMAGE,
      );
      expect(stockAuditAction(InventoryTransactionType.ADJUSTMENT)).toBe(
        AuditAction.STOCK_ADJUST,
      );
      expect(stockAuditAction(InventoryTransactionType.TRANSFER_IN)).toBe(
        AuditAction.STOCK_OTHER,
      );
    });

    it('nhập kho ghi tồn trước/sau, người tạo, chứng từ, cùng session transaction', async () => {
      const session = {
        withTransaction: jest.fn(async (fn: () => Promise<void>) => fn()),
        endSession: jest.fn(),
      };
      const { service } = inventory({ session, after: 15 });
      const uid = new Types.ObjectId().toHexString();
      await service.importStock(
        {
          product: PID,
          quantity: 5,
          reference: 'NK-01',
          note: 'Nhập NCC',
          costPrice: 1200,
        },
        uid,
      );
      expect(audit.record).toHaveBeenCalledTimes(1);
      const [entry, usedSession] = audit.record.mock.calls[0];
      expect(usedSession).toBe(session);
      expect(entry).toMatchObject({
        entityType: AuditEntityType.INVENTORY,
        entityId: PID,
        action: AuditAction.STOCK_IMPORT,
        actorId: uid,
        changes: [{ field: 'currentStock', before: 10, after: 15 }],
        meta: {
          movementType: 'IMPORT',
          change: 5,
          reference: 'NK-01',
          note: 'Nhập NCC',
          importCostPrice: 1200,
        },
        refs: [PID],
      });
    });

    it('lỗi ghi nhật ký trong transaction làm thao tác kho thất bại (không có dòng "ma")', async () => {
      const session = {
        withTransaction: jest.fn(async (fn: () => Promise<void>) => fn()),
        endSession: jest.fn(),
      };
      audit.record.mockRejectedValueOnce(new Error('audit insert failed'));
      const { service } = inventory({ session, after: 7 });
      await expect(
        service.exportStock({ product: PID, quantity: 3 }, 'u'),
      ).rejects.toThrow('audit insert failed');
    });

    it('điều chỉnh về đúng số tồn hiện tại (không biến động) thì không ghi', async () => {
      const { service } = inventory({ after: 10 });
      await service.adjustStock({ product: PID, newStock: 10 });
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('phát lại cùng mã tham chiếu (idempotent) thì không ghi lần hai', async () => {
      const { service, transactionModel } = inventory({ after: 15 });
      transactionModel.findOne = jest.fn(() =>
        q({ product: PID, type: 'IMPORT', change: 5 }),
      );
      await service.importStock({ product: PID, quantity: 5, reference: 'R' });
      expect(audit.record).not.toHaveBeenCalled();
    });
  });

  describe('Tài khoản nhân viên', () => {
    function users(target: any) {
      const doc = {
        ...target,
        save: jest.fn(function (this: any) {
          return Promise.resolve(this);
        }),
      };
      const userModel: any = { findById: jest.fn(() => q(doc)) };
      return new UsersService(
        userModel,
        undefined,
        undefined,
        undefined,
        audit as any,
      );
    }
    const TID = new Types.ObjectId().toHexString();

    it('đổi quyền ghi danh sách quyền trước/sau, không có mật khẩu', async () => {
      const svc = users({
        _id: TID,
        fullName: 'Lê Thu Hà',
        role: 'STAFF',
        permissions: [
          StaffPermission.VIEW_REPORTS,
          StaffPermission.MANAGE_FINANCE,
        ],
        password: 'hash',
      });
      await svc.updatePermissions(
        TID,
        [StaffPermission.VIEW_REPORTS, StaffPermission.MANAGE_INVENTORY],
        { role: 'ADMIN', _id: 'admin1' },
      );
      const [entry] = audit.record.mock.calls[0];
      expect(entry).toMatchObject({
        entityType: AuditEntityType.USER,
        entityId: TID,
        entityLabel: 'Lê Thu Hà',
        action: AuditAction.USER_PERMISSIONS_CHANGE,
        actorId: 'admin1',
        changes: [
          {
            field: 'permissions',
            before: ['VIEW_REPORTS', 'MANAGE_FINANCE'],
            after: ['VIEW_REPORTS', 'MANAGE_INVENTORY'],
          },
        ],
      });
      expect(JSON.stringify(entry)).not.toContain('hash');
    });

    it('đổi vai trò ghi vai trò cũ và quyền bị thu khi rời STAFF', async () => {
      const svc = users({
        _id: TID,
        fullName: 'Hà',
        role: 'STAFF',
        permissions: ['MANAGE_INVENTORY'],
      });
      await svc.updateRole(TID, 'CUSTOMER' as any, {
        role: 'ADMIN',
        _id: 'a',
      });
      expect(audit.record.mock.calls[0][0]).toMatchObject({
        action: AuditAction.USER_ROLE_CHANGE,
        changes: [
          { field: 'role', before: 'STAFF', after: 'CUSTOMER' },
          { field: 'permissions', before: ['MANAGE_INVENTORY'], after: [] },
        ],
      });
    });

    it('khoá / mở khoá dùng đúng hành động và trạng thái cũ', async () => {
      await users({
        _id: TID,
        fullName: 'Minh',
        role: 'STAFF',
        status: true,
      }).updateStatus(TID, false, { role: 'ADMIN', _id: 'a' });
      expect(audit.record.mock.calls[0][0]).toMatchObject({
        action: AuditAction.USER_LOCK,
        changes: [{ field: 'status', before: true, after: false }],
      });
      await users({
        _id: TID,
        fullName: 'Minh',
        role: 'STAFF',
        status: false,
      }).updateStatus(TID, true, { role: 'ADMIN', _id: 'a' });
      expect(audit.record.mock.calls[1][0].action).toBe(
        AuditAction.USER_UNLOCK,
      );
    });

    it('thao tác bị từ chối (tự khoá chính mình) không ghi nhật ký', async () => {
      await expect(
        users({ _id: TID, role: 'STAFF' }).updateStatus(TID, false, {
          role: 'ADMIN',
          _id: TID,
        }),
      ).rejects.toThrow();
      expect(audit.record).not.toHaveBeenCalled();
    });
  });

  describe('Khách hàng (CRM)', () => {
    function customers(profile: any) {
      const doc = {
        tierAuditLog: [],
        ...profile,
        save: jest.fn(function (this: any) {
          return Promise.resolve(this);
        }),
      };
      const userModel: any = { findOne: jest.fn(() => q({ _id: 'c' })) };
      const crmModel: any = { findOne: jest.fn(() => q(doc)) };
      return new CustomersService(userModel, {} as any, crmModel, audit as any);
    }
    const CID = new Types.ObjectId().toHexString();

    it('ghi hạng/khoá tín dụng trước-sau; ghi chú chỉ đánh dấu đã sửa, không lưu nội dung', async () => {
      await customers({
        tier: 'GOLD',
        customerType: 'WHOLESALE',
        carePriority: 'LOW',
        creditBlocked: false,
        notes: 'cũ',
      }).updateCRMProfile(CID, {
        tier: 'VIP' as any,
        creditBlocked: true,
        notes: 'SĐT riêng 0900000000',
        reason: 'Doanh số tốt',
      });
      const [entry] = audit.record.mock.calls[0];
      expect(entry).toMatchObject({
        entityType: AuditEntityType.CUSTOMER,
        entityId: CID,
        action: AuditAction.CUSTOMER_CRM_UPDATE,
        meta: { notesChanged: true, reason: 'Doanh số tốt' },
      });
      expect(
        entry.changes.map((c: any) => [c.field, c.before, c.after]),
      ).toEqual([
        ['tier', 'GOLD', 'VIP'],
        ['creditBlocked', false, true],
      ]);
      expect(JSON.stringify(entry)).not.toContain('0900000000');
    });

    it('lưu mà không đổi gì thì không ghi', async () => {
      await customers({ tier: 'GOLD', notes: 'x' }).updateCRMProfile(CID, {
        tier: 'GOLD' as any,
      });
      expect(audit.record).not.toHaveBeenCalled();
    });
  });

  describe('Kho và chuyển kho', () => {
    it('sửa thông tin kho chỉ ghi trường thay đổi', async () => {
      const wh: any = {
        _id: 'w1',
        code: 'KHO-TONG',
        name: 'Kho Tổng',
        address: 'A',
        isActive: true,
        isDefault: true,
        save: jest.fn(function (this: any) {
          return Promise.resolve(this);
        }),
      };
      const warehouseModel: any = { findById: jest.fn(() => q(wh)) };
      const svc = new WarehousesService(
        warehouseModel,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        undefined,
        audit as any,
      );
      await svc.update('w1', { address: 'B' });
      expect(audit.record.mock.calls[0][0]).toMatchObject({
        entityType: AuditEntityType.WAREHOUSE,
        entityLabel: 'KHO-TONG · Kho Tổng',
        action: AuditAction.WAREHOUSE_UPDATE,
        changes: [{ field: 'address', before: 'A', after: 'B' }],
      });

      // Lưu lại đúng giá trị hiện có → không có gì để ghi.
      audit.record.mockClear();
      await svc.update('w1', { address: 'B' });
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('huỷ phiếu đang vận chuyển ghi trong cùng session, có refs sản phẩm', async () => {
      const transfer: any = {
        _id: 't1',
        transferCode: 'TRF-1',
        status: 'IN_TRANSIT',
        fromWarehouse: 'w1',
        items: [{ product: 'p1', shippedQty: 0, costPrice: 1 }],
        save: jest.fn(function (this: any) {
          return Promise.resolve(this);
        }),
      };
      const session = {};
      const svc = new WarehousesService(
        {} as any,
        {} as any,
        { findById: jest.fn(() => q(transfer)) } as any,
        {} as any,
        {} as any,
        {} as any,
        undefined,
        audit as any,
      );
      await svc.cancelTransfer('t1', new Types.ObjectId(), session as any);
      const [entry, usedSession] = audit.record.mock.calls[0];
      expect(usedSession).toBe(session);
      expect(entry).toMatchObject({
        entityType: AuditEntityType.STOCK_TRANSFER,
        entityLabel: 'TRF-1',
        action: AuditAction.TRANSFER_CANCEL,
        refs: ['p1'],
        changes: [
          { field: 'status', before: 'IN_TRANSIT', after: 'CANCELLED' },
        ],
      });
    });
  });

  describe('Kiểm kê', () => {
    it('từ chối ghi lý do và trạng thái', async () => {
      const auditDoc: any = {
        _id: 'a1',
        auditCode: 'AUD261223-0001',
        title: 'Kiểm kê cuối năm',
        status: 'PENDING_APPROVAL',
        items: [{ product: 'p1' }, { product: 'p2' }],
        save: jest.fn(function (this: any) {
          return Promise.resolve(this);
        }),
      };
      const svc = new StockAuditsService(
        { findOne: jest.fn(() => q(auditDoc)) } as any,
        {} as any,
        {} as any,
        {} as any,
        audit as any,
      );
      jest.spyOn(svc, 'findById').mockResolvedValue(auditDoc);
      await svc.reject('a1', new Types.ObjectId().toHexString(), {
        reason: 'Đếm thiếu kệ B',
      });
      expect(audit.record.mock.calls[0][0]).toMatchObject({
        entityType: AuditEntityType.STOCK_AUDIT,
        entityLabel: 'AUD261223-0001 · Kiểm kê cuối năm',
        action: AuditAction.STOCK_AUDIT_REJECT,
        refs: ['p1', 'p2'],
        meta: { reason: 'Đếm thiếu kệ B' },
      });
    });
  });
});
