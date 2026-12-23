/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument */
/**
 * AUDIT-LOG-01 trên MongoDB thật (cần replica set để có transaction).
 * MONGODB_URI=mongodb://127.0.0.1:27019/?replicaSet=rs0 npx jest --config test/jest-e2e.json audit-log
 */
import {
  ClientSession,
  Connection,
  createConnection,
  Model,
  Types,
} from 'mongoose';
import { InventoryService } from '../src/modules/inventory/inventory.service';
import {
  Inventory,
  InventorySchema,
  InventoryTransaction,
  InventoryTransactionSchema,
} from '../src/modules/inventory/schemas/inventory.schema';
import {
  Product,
  ProductSchema,
} from '../src/modules/products/schemas/product.schema';
import { User, UserSchema } from '../src/modules/users/schemas/user.schema';
import { AuditLogsService } from '../src/modules/audit-logs/audit-logs.service';
import { runWithAuditContext } from '../src/modules/audit-logs/audit-context';
import {
  AuditAction,
  AuditEntityType,
} from '../src/modules/audit-logs/audit-log.types';
import {
  AUDIT_LOG_IMMUTABLE_MESSAGE,
  AuditLog,
  AuditLogSchema,
} from '../src/modules/audit-logs/schemas/audit-log.schema';
import { StaffPermission } from '../src/common/enums';

jest.setTimeout(60000);

describe('AUDIT-LOG-01 trên MongoDB thật', () => {
  let connection: Connection;
  const databaseName = `audit_log_${Date.now()}`;
  let auditModel: Model<any>;
  let productModel: Model<any>;
  let inventoryModel: Model<any>;
  let txModel: Model<any>;
  let userModel: Model<any>;
  let audits: AuditLogsService;
  const adminId = new Types.ObjectId();
  const ctx = {
    actor: { id: adminId.toHexString(), name: 'Nguyễn Văn An', role: 'ADMIN' },
    ip: '10.0.1.24',
    correlationId: 'cid_e2e',
    route: 'POST /inventory/import',
  };

  beforeAll(async () => {
    connection = await createConnection(
      process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/?replicaSet=rs0',
      { dbName: databaseName, serverSelectionTimeoutMS: 10000 },
    ).asPromise();
    auditModel = connection.model(AuditLog.name, AuditLogSchema);
    productModel = connection.model(Product.name, ProductSchema);
    inventoryModel = connection.model(Inventory.name, InventorySchema);
    txModel = connection.model(
      InventoryTransaction.name,
      InventoryTransactionSchema,
    );
    userModel = connection.model(User.name, UserSchema);
    await Promise.all(
      [auditModel, productModel, inventoryModel, txModel, userModel].map((m) =>
        m.init(),
      ),
    );
    audits = new AuditLogsService(auditModel, productModel, userModel);
  });

  afterAll(async () => {
    if (connection?.db && connection.name === databaseName) {
      await connection.dropDatabase();
    }
    await connection?.close();
  });

  /** ProductsService tối giản: cập nhật Product.stock + Inventory.currentStock trong session. */
  function productsStub() {
    const apply = async (
      id: string,
      delta: number,
      session?: ClientSession,
    ) => {
      await productModel.updateOne(
        { _id: id },
        { $inc: { stock: delta } },
        { session },
      );
      await inventoryModel.updateOne(
        { product: id },
        { $inc: { currentStock: delta } },
        { session },
      );
    };
    return {
      updateStock: (id: string, q: number, s?: ClientSession) =>
        apply(id, q, s),
      deductStock: (id: string, q: number, s?: ClientSession) =>
        apply(id, -q, s),
    };
  }

  async function seedProduct(stock: number) {
    const product = await productModel.create({
      name: 'Vở 96 trang kẻ ngang',
      sku: `VO-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      slug: `vo-${new Types.ObjectId().toHexString()}`,
      price: 12000,
      stock,
    });
    await inventoryModel.create({
      product: product._id,
      currentStock: stock,
      minStock: 10,
      maxStock: 1000,
    });
    return String(product._id);
  }

  it('chặn sửa/xoá trên DB thật; bản ghi vẫn nguyên', async () => {
    const doc = await auditModel.create({
      entityType: AuditEntityType.USER,
      entityId: 'u1',
      action: AuditAction.USER_LOCK,
    });
    await expect(
      auditModel.updateOne({ _id: doc._id }, { action: 'USER_UNLOCK' }),
    ).rejects.toThrow(AUDIT_LOG_IMMUTABLE_MESSAGE);
    await expect(auditModel.deleteMany({})).rejects.toThrow(
      AUDIT_LOG_IMMUTABLE_MESSAGE,
    );
    await expect(auditModel.findOneAndDelete({ _id: doc._id })).rejects.toThrow(
      AUDIT_LOG_IMMUTABLE_MESSAGE,
    );
    const again = await auditModel.findById(doc._id).lean();
    expect(again.action).toBe('USER_LOCK');
  });

  it('nhập kho trong transaction thật: sổ kho + nhật ký cùng ghi, đúng người thao tác', async () => {
    const pid = await seedProduct(10);
    const service = new InventoryService(
      inventoryModel as any,
      txModel as any,
      productsStub() as any,
      audits,
    );
    await runWithAuditContext(ctx, () =>
      service.importStock(
        { product: pid, quantity: 5, reference: `NK-${pid}`, note: 'Nhập NCC' },
        adminId.toHexString(),
      ),
    );
    const rows = await auditModel.find({ entityId: pid }).lean();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      entityType: 'INVENTORY',
      action: 'STOCK_IMPORT',
      actorName: 'Nguyễn Văn An',
      actorRole: 'ADMIN',
      ip: '10.0.1.24',
      correlationId: 'cid_e2e',
      route: 'POST /inventory/import',
      changes: [{ field: 'currentStock', label: 'Tồn', before: 10, after: 15 }],
      refs: [pid],
    });
    expect(String(rows[0].actorId)).toBe(adminId.toHexString());
    expect(await txModel.countDocuments({ product: pid })).toBe(1);
  });

  it('nhật ký lỗi → transaction rollback: không có dòng sổ kho, tồn không đổi, không có nhật ký', async () => {
    const pid = await seedProduct(10);
    const failing = {
      record: async (input: any, session?: ClientSession) => {
        await audits.record(input, session);
        throw new Error('audit failure after insert');
      },
    };
    const service = new InventoryService(
      inventoryModel as any,
      txModel as any,
      productsStub() as any,
      failing as any,
    );
    await expect(
      runWithAuditContext(ctx, () =>
        service.exportStock(
          { product: pid, quantity: 3 },
          adminId.toHexString(),
        ),
      ),
    ).rejects.toThrow('audit failure after insert');
    expect(await txModel.countDocuments({ product: pid })).toBe(0);
    expect(await auditModel.countDocuments({ entityId: pid })).toBe(0);
    const inv = await inventoryModel.findOne({ product: pid }).lean();
    expect(inv.currentStock).toBe(10);
  });

  it('đọc: STAFF kho lọc theo sản phẩm kèm thao tác liên quan; không thấy lịch sử tài khoản', async () => {
    const pid = await seedProduct(4);
    await runWithAuditContext(ctx, async () => {
      await audits.record({
        entityType: AuditEntityType.STOCK_TRANSFER,
        entityId: 't-1',
        entityLabel: 'TRF-1',
        action: AuditAction.TRANSFER_SHIP,
        refs: [pid],
      });
      await audits.record({
        entityType: AuditEntityType.INVENTORY,
        entityId: pid,
        action: AuditAction.STOCK_ADJUST,
      });
      await audits.record({
        entityType: AuditEntityType.USER,
        entityId: 'someone',
        action: AuditAction.USER_PERMISSIONS_CHANGE,
        refs: [pid],
      });
    });
    const staff = {
      role: 'STAFF',
      permissions: [StaffPermission.MANAGE_INVENTORY],
    };
    const res = await audits.list(
      {
        entityType: AuditEntityType.INVENTORY,
        entityId: pid,
        includeRelated: true,
      },
      staff,
    );
    expect(res.data.map((r) => r.action).sort()).toEqual([
      'STOCK_ADJUST',
      'TRANSFER_SHIP',
    ]);
    const own = res.data.find((r) => r.action === 'STOCK_ADJUST');
    expect(own?.entityLabel).toMatch(/^VO-.* · Vở 96 trang kẻ ngang$/);

    const actors = await audits.actors(staff);
    expect(actors).toEqual([
      { id: adminId.toHexString(), name: 'Nguyễn Văn An', role: 'ADMIN' },
    ]);
  });
});
