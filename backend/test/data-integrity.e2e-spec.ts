/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Integration test trên MongoDB replica set thật (CI: job backend-ci dựng mongo:7 rs0).
 * Bằng chứng cho các bản sửa đã TESTED bằng unit/mock:
 *  - DI-11 / DI-11b..e: đảo phiếu trả NCC/thu nợ khôi phục công nợ trong transaction thật,
 *    đảo đồng thời chỉ 1 lần thành công, retry idempotent, hủy công nợ dùng CAS.
 *  - DI-05 / DI-06: truy vấn đơn online "đã ghi nhận" trong đề xuất nhập chạy đúng trên Mongo.
 *  - PROC-01: lead time NCC từ PO ↔ phiếu nhập.
 *  - DI-12-COMPAT: biểu thức audit số tiền lẻ chạy đúng trên Mongo thật.
 *  - WF-TIME-01a: index duy nhất lượt chấm công OPEN và tuần tự hóa nhập tay trùng giờ.
 *  - WF-TIME-01b: 1 yêu cầu điều chỉnh chờ duyệt/lượt (partial unique), duyệt giữ giá trị gốc,
 *    khóa kỳ chặn ghi (409).
 *  - DEBT-REM-01: gửi nhắc nợ idempotent theo mã gửi; 2 người gửi cùng lúc cho 1 khách chỉ 1 email.
 *  - CHN-STK-01: đơn sàn TikTok lưu đúng schema, trừ tồn đúng 1 lần (kể cả đồng thời),
 *    hủy hoàn tồn đúng 1 lần, hết hàng thì cách ly không tạo đơn.
 *
 * Mỗi lần chạy dùng database riêng (hậu tố thời gian) và chỉ xóa database do chính test tạo.
 */
import { Connection, createConnection, Model, Types } from 'mongoose';
import { FinanceService } from '../src/modules/finance/finance.service';
import {
  CashAccount,
  CashAccountSchema,
  CashAccountStatus,
} from '../src/modules/finance/schemas/cash-account.schema';
import {
  CashEntry,
  CashEntrySchema,
  CashEntryStatus,
} from '../src/modules/finance/schemas/cash-entry.schema';
import {
  SupplierPayable,
  SupplierPayableSchema,
  SupplierPayableStatus,
} from '../src/modules/finance/schemas/supplier-payable.schema';
import {
  CustomerReceivable,
  CustomerReceivableSchema,
  CustomerReceivableStatus,
} from '../src/modules/finance/schemas/customer-receivable.schema';
import {
  CustomerCreditProfile,
  CustomerCreditProfileSchema,
} from '../src/modules/finance/schemas/customer-credit-profile.schema';
import {
  Supplier,
  SupplierSchema,
} from '../src/modules/suppliers/schemas/supplier.schema';
import {
  PurchaseOrder,
  PurchaseOrderSchema,
} from '../src/modules/purchasing/schemas/purchase-order.schema';
import {
  GoodsReceipt,
  GoodsReceiptSchema,
} from '../src/modules/purchasing/schemas/goods-receipt.schema';
import {
  Inventory,
  InventorySchema,
  InventoryTransaction,
  InventoryTransactionSchema,
} from '../src/modules/inventory/schemas/inventory.schema';
import {
  StockAlert,
  StockAlertSchema,
} from '../src/modules/products/schemas/stock-alert.schema';
import { ProductsService } from '../src/modules/products/products.service';
import { InventoryService } from '../src/modules/inventory/inventory.service';
import { OrderInventoryService } from '../src/modules/orders/services/order-inventory.service';
import { SalesChannelsService } from '../src/modules/sales-channels/sales-channels.service';
import {
  ChannelAccount,
  ChannelAccountSchema,
  ChannelProvider,
} from '../src/modules/sales-channels/schemas/channel-account.schema';
import {
  ChannelSkuMapping,
  ChannelSkuMappingSchema,
} from '../src/modules/sales-channels/schemas/channel-sku-mapping.schema';
import {
  ChannelWebhookInbox,
  ChannelWebhookInboxSchema,
} from '../src/modules/sales-channels/schemas/channel-webhook-inbox.schema';
import {
  ChannelException,
  ChannelExceptionSchema,
} from '../src/modules/sales-channels/schemas/channel-exception.schema';
import {
  ChannelSettlement,
  ChannelSettlementSchema,
} from '../src/modules/sales-channels/schemas/channel-settlement.schema';
import {
  Product,
  ProductSchema,
} from '../src/modules/products/schemas/product.schema';
import { Order, OrderSchema } from '../src/modules/orders/schemas/order.schema';
import {
  Category,
  CategorySchema,
} from '../src/modules/categories/schemas/category.schema';
import {
  POSOrder,
  POSOrderSchema,
} from '../src/modules/pos/schemas/pos-order.schema';
import { ReportsService } from '../src/modules/reports/reports.service';
import { SupplierLeadTimeService } from '../src/modules/reports/lead-time/supplier-lead-time.service';
import { NonIntegerMoneyAuditService } from '../src/modules/finance/services/non-integer-money-audit.service';
import { AttendanceService } from '../src/modules/workforce/attendance.service';
import { AttendanceTimeOpsService } from '../src/modules/workforce/attendance-time-ops.service';
import {
  AttendanceAdjustment,
  AttendanceAdjustmentSchema,
  AttendancePeriodLock,
  AttendancePeriodLockSchema,
  ShiftAssignment,
  ShiftAssignmentSchema,
  ShiftDefinition,
  ShiftDefinitionSchema,
} from '../src/modules/workforce/schemas/shift.schema';
import {
  LeaveRequest,
  LeaveRequestSchema,
  OvertimeRequest,
  OvertimeRequestSchema,
} from '../src/modules/workforce/schemas/leave.schema';
import { DebtRemindersService } from '../src/modules/debt-reminders/debt-reminders.service';
import {
  DebtContact,
  DebtContactSchema,
  DebtReminderBatch,
  DebtReminderBatchSchema,
  DebtReminderTemplate,
  DebtReminderTemplateSchema,
  DebtReminderTemplateVersion,
  DebtReminderTemplateVersionSchema,
} from '../src/modules/debt-reminders/schemas/debt-reminder.schema';
import { User, UserSchema } from '../src/modules/users/schemas/user.schema';
import {
  CustomerCRMProfile,
  CustomerCRMProfileSchema,
} from '../src/modules/customers/schemas/customer-crm-profile.schema';
import {
  OutboxEvent,
  OutboxEventSchema,
} from '../src/modules/outbox/schemas/outbox-event.schema';
import {
  AttendanceRecord,
  AttendanceRecordSchema,
} from '../src/modules/workforce/schemas/attendance.schema';
import {
  Employee,
  EmployeeSchema,
  EmploymentStatus,
  WorkforceAudit,
  WorkforceAuditSchema,
} from '../src/modules/workforce/schemas/workforce.schema';

jest.setTimeout(60000);

const DAY = 24 * 60 * 60 * 1000;

describe('Data integrity on real MongoDB (DI-05/06, DI-11, PROC-01)', () => {
  let connection: Connection;
  const databaseName = `data_integrity_${Date.now()}`;
  const m: Record<string, Model<any>> = {};

  beforeAll(async () => {
    connection = await createConnection(
      process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/?replicaSet=rs0',
      { dbName: databaseName, serverSelectionTimeoutMS: 10000 },
    ).asPromise();
    const defs: Array<[string, any]> = [
      [CashAccount.name, CashAccountSchema],
      [CashEntry.name, CashEntrySchema],
      [SupplierPayable.name, SupplierPayableSchema],
      [CustomerReceivable.name, CustomerReceivableSchema],
      [CustomerCreditProfile.name, CustomerCreditProfileSchema],
      [Supplier.name, SupplierSchema],
      [PurchaseOrder.name, PurchaseOrderSchema],
      [GoodsReceipt.name, GoodsReceiptSchema],
      [Inventory.name, InventorySchema],
      [Product.name, ProductSchema],
      [Order.name, OrderSchema],
      [POSOrder.name, POSOrderSchema],
      // Đăng ký để populate('category') không lỗi MissingSchemaError.
      [Category.name, CategorySchema],
      [Employee.name, EmployeeSchema],
      [AttendanceRecord.name, AttendanceRecordSchema],
      [WorkforceAudit.name, WorkforceAuditSchema],
      [ShiftDefinition.name, ShiftDefinitionSchema],
      [ShiftAssignment.name, ShiftAssignmentSchema],
      [AttendanceAdjustment.name, AttendanceAdjustmentSchema],
      [AttendancePeriodLock.name, AttendancePeriodLockSchema],
      [LeaveRequest.name, LeaveRequestSchema],
      [OvertimeRequest.name, OvertimeRequestSchema],
      [DebtReminderTemplate.name, DebtReminderTemplateSchema],
      [DebtReminderTemplateVersion.name, DebtReminderTemplateVersionSchema],
      [DebtContact.name, DebtContactSchema],
      [DebtReminderBatch.name, DebtReminderBatchSchema],
      [User.name, UserSchema],
      [CustomerCRMProfile.name, CustomerCRMProfileSchema],
      [OutboxEvent.name, OutboxEventSchema],
      [InventoryTransaction.name, InventoryTransactionSchema],
      [StockAlert.name, StockAlertSchema],
      [ChannelAccount.name, ChannelAccountSchema],
      [ChannelSkuMapping.name, ChannelSkuMappingSchema],
      [ChannelWebhookInbox.name, ChannelWebhookInboxSchema],
      [ChannelException.name, ChannelExceptionSchema],
      [ChannelSettlement.name, ChannelSettlementSchema],
    ];
    for (const [name, schema] of defs) {
      m[name] = connection.model(name, schema) as unknown as Model<any>;
    }
    // Tạo đủ index (unique reversalOf/idempotencyKey...) trước khi chạy.
    await Promise.all(Object.values(m).map((model) => model.init()));
  });

  afterAll(async () => {
    if (connection?.db && connection.name === databaseName) {
      await connection.dropDatabase();
    }
    await connection?.close();
  });

  describe('DI-11: đảo phiếu khôi phục công nợ (transaction thật)', () => {
    let finance: FinanceService;
    const userId = new Types.ObjectId().toString();
    const accountId = new Types.ObjectId();
    const supplierId = new Types.ObjectId();
    const payableId = new Types.ObjectId();
    const customerId = new Types.ObjectId();
    const receivableId = new Types.ObjectId();

    beforeEach(async () => {
      await Promise.all(
        [
          CashAccount.name,
          CashEntry.name,
          SupplierPayable.name,
          CustomerReceivable.name,
          CustomerCreditProfile.name,
          Supplier.name,
        ].map((n) => m[n].deleteMany({})),
      );
      await connection.db!.collection('counters').deleteMany({});
      await m[Supplier.name].collection.insertOne({
        _id: supplierId,
        name: 'NCC Integration',
        code: 'NCC-INT',
        isDeleted: false,
      });
      await m[CashAccount.name].collection.insertOne({
        _id: accountId,
        code: 'CASH-INT',
        name: 'Quỹ tích hợp',
        type: 'CASH',
        status: CashAccountStatus.ACTIVE,
        currentBalance: 50_000_000,
        openingBalance: 50_000_000,
        isDeleted: false,
      });
      await m[SupplierPayable.name].collection.insertOne({
        _id: payableId,
        supplier: supplierId,
        invoiceCode: 'GRN-INT-1',
        totalAmount: 10_000_000,
        paidAmount: 0,
        remainingAmount: 10_000_000,
        status: SupplierPayableStatus.UNPAID,
        paymentHistory: [],
        dueDate: new Date(Date.now() + 30 * DAY),
        isDeleted: false,
      });
      await m[CustomerReceivable.name].collection.insertOne({
        _id: receivableId,
        customer: customerId,
        customerName: 'Nhà sách tích hợp',
        invoiceCode: 'HD-INT-1',
        totalAmount: 5_000_000,
        paidAmount: 0,
        remainingAmount: 5_000_000,
        status: CustomerReceivableStatus.UNPAID,
        collectionHistory: [],
        dueDate: new Date(Date.now() + 30 * DAY),
        isDeleted: false,
      });
      await m[CustomerCreditProfile.name].collection.insertOne({
        customer: customerId,
        creditLimit: 100_000_000,
        currentExposure: 5_000_000,
      });
      finance = new FinanceService(
        m[CashAccount.name],
        m[CashEntry.name],
        m[SupplierPayable.name],
        m[CustomerReceivable.name],
        connection,
        m[CustomerCreditProfile.name],
      );
    });

    const payable = () =>
      m[SupplierPayable.name].findById(payableId).lean<any>().exec();
    const receivable = () =>
      m[CustomerReceivable.name].findById(receivableId).lean<any>().exec();
    const account = () =>
      m[CashAccount.name].findById(accountId).lean<any>().exec();
    const exposure = async () =>
      (
        await m[CustomerCreditProfile.name]
          .findOne({ customer: customerId })
          .lean<any>()
          .exec()
      ).currentExposure;

    it('trả NCC rồi đảo → công nợ, quỹ về như cũ; retry cùng key trả lại cùng phiếu đảo', async () => {
      const { cashEntry } = await finance.paySupplier(
        payableId.toString(),
        { accountId: accountId.toString(), amount: 4_000_000 },
        userId,
      );
      expect((await payable()).remainingAmount).toBe(6_000_000);

      const first = await finance.reverseEntry(
        String(cashEntry._id),
        { reason: 'Chi nhầm', idempotencyKey: 'int-rev-1' },
        userId,
      );
      const retry = await finance.reverseEntry(
        String(cashEntry._id),
        { reason: 'Chi nhầm', idempotencyKey: 'int-rev-1' },
        userId,
      );

      expect(String(retry.reversal._id)).toBe(String(first.reversal._id));
      const p = await payable();
      expect(p.paidAmount).toBe(0);
      expect(p.remainingAmount).toBe(10_000_000);
      expect(p.status).toBe(SupplierPayableStatus.UNPAID);
      expect(p.paymentHistory[0].reversedAt).toBeTruthy();
      expect((await account()).currentBalance).toBe(50_000_000);
      expect(
        await m[CashEntry.name].countDocuments({ reversalOf: cashEntry._id }),
      ).toBe(1);
    });

    it('5 yêu cầu đảo đồng thời → đúng 1 thành công, công nợ không bị cộng trùng', async () => {
      const { cashEntry } = await finance.paySupplier(
        payableId.toString(),
        { accountId: accountId.toString(), amount: 3_000_000 },
        userId,
      );
      const results = await Promise.allSettled(
        Array.from({ length: 5 }, (_, i) =>
          finance.reverseEntry(
            String(cashEntry._id),
            { reason: 'Đồng thời', idempotencyKey: `int-conc-${i}` },
            userId,
          ),
        ),
      );
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const p = await payable();
      expect(p.paidAmount).toBe(0);
      expect(p.remainingAmount).toBe(10_000_000);
      expect((await account()).currentBalance).toBe(50_000_000);
      expect(
        (await m[CashEntry.name].findById(cashEntry._id).lean<any>().exec())
          .status,
      ).toBe(CashEntryStatus.REVERSED);
    });

    it('thu nợ, đảo phiếu thu, rồi hủy công nợ → dư nợ tín dụng giải phóng đúng số còn nợ', async () => {
      const { cashEntry } = await finance.collectCustomerPayment(
        receivableId.toString(),
        { accountId: accountId.toString(), amount: 2_000_000 },
        userId,
      );
      expect(await exposure()).toBe(3_000_000);
      await finance.reverseEntry(
        String(cashEntry._id),
        { reason: 'Thu nhầm' },
        userId,
      );
      expect(await exposure()).toBe(5_000_000);
      expect((await receivable()).remainingAmount).toBe(5_000_000);

      await finance.cancelReceivable(receivableId.toString(), 'Hủy đơn sỉ');

      const r = await receivable();
      expect(r.status).toBe(CustomerReceivableStatus.CANCELLED);
      expect(r.remainingAmount).toBe(0);
      expect(await exposure()).toBe(0);
    });
  });

  describe('DI-05/06 + PROC-01: đề xuất nhập hàng trên Mongo thật', () => {
    it('cộng đơn online đã ghi nhận, bỏ đơn chưa ghi nhận/hủy; hàng đang về theo đơn vị cơ bản; lead time từ PO ↔ phiếu nhập', async () => {
      const now = Date.now();
      const productId = new Types.ObjectId();
      const supplierId = new Types.ObjectId();
      await Promise.all(
        [
          Product.name,
          Inventory.name,
          Order.name,
          POSOrder.name,
          PurchaseOrder.name,
          GoodsReceipt.name,
          Supplier.name,
        ].map((n) => m[n].deleteMany({})),
      );
      await m[Product.name].collection.insertOne({
        _id: productId,
        sku: 'INT-BUT',
        slug: 'int-but',
        name: 'Bút tích hợp',
        isDeleted: false,
      });
      await m[Inventory.name].collection.insertOne({
        product: productId,
        currentStock: 100,
        minStock: 20,
        costPrice: 1000,
      });
      await m[Supplier.name].collection.insertOne({
        _id: supplierId,
        name: 'NCC Lead',
        isDeleted: false,
        suppliedProducts: [{ product: productId, lastPurchasePrice: 900 }],
      });
      const item = (q: number, returned = 0) => ({
        product: productId,
        name: 'Bút',
        price: 5000,
        quantity: q,
        returnedQuantity: returned,
      });
      await m[Order.name].collection.insertMany([
        // Đã thanh toán, ghi nhận 2 ngày trước: 10 − 2 trả = 8
        {
          orderCode: 'INT-DI05-1',
          orderStatus: 'SHIPPING',
          paymentStatus: 'PAID',
          revenueRecognizedAt: new Date(now - 2 * DAY),
          createdAt: new Date(now - 3 * DAY),
          items: [item(10, 2)],
        },
        // Đơn cũ không có revenueRecognizedAt, đã giao: 5
        {
          orderCode: 'INT-DI05-2',
          orderStatus: 'DELIVERED',
          paymentStatus: 'PENDING',
          createdAt: new Date(now - 5 * DAY),
          items: [item(5)],
        },
        // COD chưa thanh toán, đang giao: KHÔNG tính
        {
          orderCode: 'INT-DI05-3',
          orderStatus: 'SHIPPING',
          paymentStatus: 'PENDING',
          createdAt: new Date(now - 1 * DAY),
          items: [item(100)],
        },
        // Đã hủy: KHÔNG tính
        {
          orderCode: 'INT-DI05-4',
          orderStatus: 'CANCELLED',
          paymentStatus: 'PAID',
          revenueRecognizedAt: new Date(now - 1 * DAY),
          createdAt: new Date(now - 1 * DAY),
          items: [item(100)],
        },
      ]);
      await m[POSOrder.name].collection.insertOne({
        status: 'COMPLETED',
        createdAt: new Date(now - 1 * DAY),
        items: [
          {
            product: productId,
            quantity: 1,
            unit: 'hộp',
            conversionRatio: 12,
            baseQuantity: 12,
            returnedQuantity: 0,
          },
        ],
      });
      const poIds = [0, 1, 2].map(() => new Types.ObjectId());
      await m[PurchaseOrder.name].collection.insertMany(
        poIds.map((id, i) => ({
          _id: id,
          poCode: `PO-INT-${i}`,
          supplier: supplierId,
          status: i === 2 ? 'PARTIALLY_RECEIVED' : 'FULLY_RECEIVED',
          isDeleted: false,
          history: [{ status: 'SENT', timestamp: new Date(now - 40 * DAY) }],
          items: [
            {
              product: productId,
              orderedQuantity: 10,
              conversionRatio: 24,
              baseQuantity: 240,
              receivedQuantity: i === 2 ? 48 : 240,
            },
          ],
          createdAt: new Date(now - 41 * DAY),
          updatedAt: new Date(now - 30 * DAY),
        })),
      );
      await m[GoodsReceipt.name].collection.insertMany(
        poIds.map((id, i) => ({
          purchaseOrder: id,
          receiptCode: `GR-INT-${i}`,
          supplier: supplierId,
          receivedAt: new Date(now - (40 - (4 + i)) * DAY), // 4, 5, 6 ngày
          isDeleted: false,
          items: [],
        })),
      );

      const leadTimes = new SupplierLeadTimeService(
        m[PurchaseOrder.name],
        m[GoodsReceipt.name],
        m[Supplier.name],
      );
      const reports = new ReportsService(
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        m[POSOrder.name],
        m[Order.name],
        m[Inventory.name],
        undefined,
        m[Product.name],
        m[PurchaseOrder.name],
        m[Supplier.name],
        undefined,
        undefined,
        leadTimes,
      );

      const sug = (await reports.getReorderSuggestions({})).data[0];
      // Online 8 + 5, POS 12 cái
      expect(sug.sales7d).toBe(25);
      // PO nhận dở: 240 − 48 = 192 cái
      expect(sug.pendingPOQty).toBe(192);
      // 2 PO hoàn tất (4, 5 ngày) < 3 mẫu mặc định → DEFAULT
      expect(sug.leadTimeSource).toBe('DEFAULT');
      expect(sug.leadTimeSamples).toBe(2);

      const report = await leadTimes.getLeadTimes({
        supplierId: String(supplierId),
      });
      expect(report.data[0].sampleCount).toBe(2);
      expect(report.data[0].medianDays).toBe(4.5);
      expect(report.data[0].firstReceiptSampleCount).toBe(3);
    });
  });

  describe('DI-12-COMPAT: audit số tiền lẻ (biểu thức $isNumber/$trunc/$anyElementTrue trên Mongo thật)', () => {
    it('đếm đúng theo trường, bỏ qua giá vốn/netUnitPrice/null, chỉ đọc', async () => {
      const audit = new NonIntegerMoneyAuditService(connection);
      const byModel = async () => {
        const res = await audit.run();
        return Object.fromEntries(res.collections.map((c) => [c.model, c]));
      };
      const before = await byModel();

      const pos = m[POSOrder.name].collection;
      await pos.insertMany([
        {
          invoiceCode: 'COMPAT-1',
          finalAmount: 1000.5, // lẻ
          items: [
            { lineTotal: 500, discount: 0.25, netUnitPrice: 33.33 }, // discount lẻ
            { lineTotal: 500, costPrice: 1234.567 }, // costPrice không tính
          ],
        },
        {
          invoiceCode: 'COMPAT-2',
          finalAmount: 2000,
          items: [{ lineTotal: 2000, netUnitPrice: 666.6667 }], // sạch
        },
        { invoiceCode: 'COMPAT-3', finalAmount: null, items: null }, // null/thiếu
      ]);
      const cash = m[CashEntry.name].collection;
      await cash.insertOne({ entryCode: 'COMPAT-PT', amount: 10.1 });

      const after = await byModel();
      const posBefore = before[POSOrder.name];
      const posAfter = after[POSOrder.name];
      expect(posAfter.available).toBe(true);
      expect(posAfter.scanned - posBefore.scanned).toBe(3);
      expect(
        posAfter.documentsWithNonInteger - posBefore.documentsWithNonInteger,
      ).toBe(1);
      expect(
        (posAfter.byField.finalAmount || 0) -
          (posBefore.byField.finalAmount || 0),
      ).toBe(1);
      expect(
        (posAfter.byField['items.discount'] || 0) -
          (posBefore.byField['items.discount'] || 0),
      ).toBe(1);
      expect(
        (posAfter.byField['items.lineTotal'] || 0) -
          (posBefore.byField['items.lineTotal'] || 0),
      ).toBe(0);
      expect(posAfter.samples.map((s) => s.label)).toContain('COMPAT-1');
      expect(
        after[CashEntry.name].documentsWithNonInteger -
          before[CashEntry.name].documentsWithNonInteger,
      ).toBe(1);

      // Chỉ đọc: dữ liệu giữ nguyên
      const doc = await pos.findOne({ invoiceCode: 'COMPAT-1' });
      expect(doc?.finalAmount).toBe(1000.5);
    });
  });

  describe('WF-TIME-01a: chấm công trên Mongo thật', () => {
    it('chỉ 1 lượt OPEN/nhân viên (partial unique index) và nhập tay đồng thời trùng giờ chỉ 1 thành công', async () => {
      const userId = new Types.ObjectId();
      const adminId = new Types.ObjectId();
      const emp = await m[Employee.name].create({
        user: userId,
        employeeCode: `NV-${Date.now()}`,
        department: 'Bán lẻ',
        position: 'Thu ngân',
        storeCodes: [],
        status: EmploymentStatus.ACTIVE,
        joinedOn: '2020-01-01',
        revision: 1,
      });
      const svc = new AttendanceService(
        connection,
        m[Employee.name],
        m[AttendanceRecord.name],
        m[WorkforceAudit.name],
      );
      const staff = { _id: String(userId), role: 'STAFF' };
      await svc.clockIn(staff);
      await expect(svc.clockIn(staff)).rejects.toThrow(
        'Bạn đang có một lượt chấm công chưa kết thúc',
      );
      await svc.clockOut(staff);

      const admin = { _id: String(adminId), role: 'ADMIN' };
      const dto = {
        employeeId: String(emp._id),
        clockInAt: '2026-12-01T08:00:00+07:00',
        clockOutAt: '2026-12-01T17:00:00+07:00',
        reason: 'Nhập bù chấm công',
      };
      const results = await Promise.allSettled(
        Array.from({ length: 5 }, () => svc.createManual(dto, admin)),
      );
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const manualCount = await m[AttendanceRecord.name].countDocuments({
        employee: emp._id,
        source: 'MANUAL',
      });
      expect(manualCount).toBe(1);
      const audits = await m[WorkforceAudit.name].countDocuments({
        entityType: 'ATTENDANCE',
      });
      // CLOCK_IN + CLOCK_OUT + 1 MANUAL_CREATE; lượt thất bại không để lại audit
      expect(audits).toBe(3);
    });
  });

  describe('WF-TIME-01b: điều chỉnh chấm công và khóa kỳ trên Mongo thật', () => {
    it('chỉ 1 yêu cầu điều chỉnh chờ duyệt/lượt; duyệt giữ giá trị gốc; khóa kỳ chặn ghi', async () => {
      const staffUser = new Types.ObjectId();
      const adminA = { _id: String(new Types.ObjectId()), role: 'ADMIN' };
      const adminB = { _id: String(new Types.ObjectId()), role: 'ADMIN' };
      const staff = { _id: String(staffUser), role: 'STAFF' };
      const emp = await m[Employee.name].create({
        user: staffUser,
        employeeCode: `NV-ADJ-${Date.now()}`,
        department: 'Bán lẻ',
        position: 'Thu ngân',
        storeCodes: [],
        status: EmploymentStatus.ACTIVE,
        joinedOn: '2020-01-01',
        revision: 1,
      });
      const attendance = new AttendanceService(
        connection,
        m[Employee.name],
        m[AttendanceRecord.name],
        m[WorkforceAudit.name],
        m[AttendancePeriodLock.name],
      );
      const ops = new AttendanceTimeOpsService(
        connection,
        m[Employee.name],
        m[AttendanceRecord.name],
        m[WorkforceAudit.name],
        m[ShiftDefinition.name],
        m[ShiftAssignment.name],
        m[AttendanceAdjustment.name],
        m[AttendancePeriodLock.name],
        m[LeaveRequest.name],
        m[OvertimeRequest.name],
      );

      const manual = await attendance.createManual(
        {
          employeeId: String(emp._id),
          clockInAt: '2026-11-10T08:00:00+07:00',
          clockOutAt: '2026-11-10T17:00:00+07:00',
          reason: 'Nhập bù',
        },
        adminA,
      );
      const record = await m[AttendanceRecord.name].findById(manual._id).lean();
      await attendance.review(
        String(record._id),
        {
          decision: 'APPROVED',
          reason: 'Đúng giờ',
          expectedRevision: record.revision,
        } as never,
        adminB,
      );
      const approved = await m[AttendanceRecord.name]
        .findById(record._id)
        .lean();

      const request = {
        clockInAt: '2026-11-10T08:30:00+07:00',
        clockOutAt: '2026-11-10T17:30:00+07:00',
        reason: 'Quên chấm đúng giờ',
        expectedRevision: approved.revision,
      };
      const results = await Promise.allSettled(
        Array.from({ length: 4 }, () =>
          ops.requestAdjustment(String(record._id), request as never, staff),
        ),
      );
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(
        await m[AttendanceAdjustment.name].countDocuments({
          record: record._id,
          status: 'REQUESTED',
        }),
      ).toBe(1);

      const adj = await m[AttendanceAdjustment.name]
        .findOne({ record: record._id, status: 'REQUESTED' })
        .lean();
      // Nhân viên không tự duyệt được yêu cầu của mình
      await expect(
        ops.reviewAdjustment(
          String(adj._id),
          {
            decision: 'APPROVED',
            reason: 'tự duyệt',
            expectedRevision: adj.revision,
          } as never,
          staff,
        ),
      ).rejects.toThrow();
      await ops.reviewAdjustment(
        String(adj._id),
        {
          decision: 'APPROVED',
          reason: 'Đã xác minh camera',
          expectedRevision: adj.revision,
        } as never,
        adminA,
      );
      const adjusted = await m[AttendanceRecord.name]
        .findById(record._id)
        .lean();
      expect(adjusted.status).toBe('ADJUSTED');
      expect(new Date(adjusted.clockInAt).toISOString()).toBe(
        '2026-11-10T01:30:00.000Z',
      );
      expect(new Date(adjusted.original.clockInAt).toISOString()).toBe(
        '2026-11-10T01:00:00.000Z',
      );

      // Quyết định 22/12: SUPER_ADMIN điều chỉnh trực tiếp (có lý do), giữ giá trị gốc ban đầu
      const owner = { _id: String(new Types.ObjectId()), role: 'SUPER_ADMIN' };
      await ops.directAdjust(
        String(record._id),
        {
          clockInAt: '2026-11-10T07:45:00+07:00',
          clockOutAt: '2026-11-10T17:00:00+07:00',
          reason: 'Nhân viên đến sớm hỗ trợ kiểm kho, có xác nhận',
          expectedRevision: adjusted.revision,
        },
        owner,
      );
      const direct = await m[AttendanceRecord.name].findById(record._id).lean();
      expect(new Date(direct.clockInAt).toISOString()).toBe(
        '2026-11-10T00:45:00.000Z',
      );
      expect(new Date(direct.original.clockInAt).toISOString()).toBe(
        '2026-11-10T01:00:00.000Z',
      );
      await expect(
        ops.directAdjust(
          String(record._id),
          {
            clockInAt: '2026-11-10T07:00:00+07:00',
            clockOutAt: '2026-11-10T17:00:00+07:00',
            reason: 'ADMIN thử điều chỉnh trực tiếp',
            expectedRevision: direct.revision,
          },
          adminA,
        ),
      ).rejects.toThrow();

      await ops.lockPeriod('2026-11', 'Chốt công tháng 11', adminA);
      await expect(
        attendance.createManual(
          {
            employeeId: String(emp._id),
            clockInAt: '2026-11-12T08:00:00+07:00',
            clockOutAt: '2026-11-12T17:00:00+07:00',
            reason: 'Nhập sau khi khóa',
          },
          adminA,
        ),
      ).rejects.toThrow('đã khóa');
      expect(
        await m[AttendanceRecord.name].countDocuments({
          employee: emp._id,
          workDate: '2026-11-12',
        }),
      ).toBe(0);
    });
  });

  describe('DEBT-REM-01: gửi nhắc nợ trên Mongo thật', () => {
    it('cùng mã gửi → 1 đợt; 2 người gửi cùng lúc cho 1 khách (khác mã) → chỉ 1 email', async () => {
      const admin = {
        _id: String(new Types.ObjectId()),
        role: 'ADMIN',
        fullName: 'Kế toán A',
      };
      const admin2 = {
        _id: String(new Types.ObjectId()),
        role: 'ADMIN',
        fullName: 'Kế toán B',
      };
      const outbox = {
        recordEvent: (
          eventType: string,
          payload: Record<string, unknown>,
          session: unknown,
        ) =>
          m[OutboxEvent.name]
            .create(
              [
                {
                  eventType,
                  payload,
                  status: 'PENDING',
                  retryCount: 0,
                  maxRetries: 5,
                },
              ],
              { session },
            )
            .then(([d]) => d),
        dispatchImmediately: () => undefined,
        registerHandler: () => undefined,
      };
      const svc = new DebtRemindersService(
        connection,
        m[DebtReminderTemplate.name],
        m[DebtReminderTemplateVersion.name],
        m[DebtContact.name],
        m[DebtReminderBatch.name],
        m[CustomerReceivable.name],
        m[User.name],
        m[Order.name],
        m[POSOrder.name],
        m[CustomerCRMProfile.name],
        m[OutboxEvent.name],
        outbox as never,
        {
          isConfigured: () => true,
          sendMail: () => Promise.resolve(true),
        } as never,
        { get: () => undefined } as never,
      );

      const tpl = await svc.getTemplate();
      const def = tpl.defaultTemplate;
      const bytes = new TextEncoder().encode(def.bodyHtml);
      await svc.saveTemplate(
        {
          subject: def.subject,
          bodyHtmlBase64: Buffer.from(bytes).toString('base64'),
          payBeforeDays: 7,
          cooldownDays: 3,
          internalCc: [],
        },
        admin,
      );

      const customers = [new Types.ObjectId(), new Types.ObjectId()];
      for (const [i, id] of customers.entries()) {
        await m[User.name].collection.insertOne({
          _id: id,
          email: `drm-${i}-${Date.now()}@example.test`,
          fullName: `Trường Mẫu ${i}`,
        });
        await m[CustomerReceivable.name].collection.insertOne({
          customer: id,
          customerName: `Trường Mẫu ${i}`,
          invoiceCode: `HD-DRM-${i}`,
          totalAmount: 1000000,
          paidAmount: 0,
          remainingAmount: 1000000,
          dueDate: new Date(Date.now() - 5 * DAY),
          status: 'UNPAID',
          isDeleted: false,
          createdAt: new Date(Date.now() - 30 * DAY),
        });
        await svc.upsertContact(
          String(id),
          {
            billingName: `Trường Mẫu ${i}`,
            email: `ketoan-${i}@example.test`,
            cc: [],
            contactName: 'Kế toán',
            address: 'Địa chỉ mẫu',
          },
          admin,
        );
      }

      const preview = await svc.previewReminders(customers.map(String), admin);
      const fp = (id: Types.ObjectId) =>
        preview.items.find((x) => String(x.customerId) === String(id))!
          .fingerprint;

      // (1) Cùng mã gửi, bấm 3 lần đồng thời → đúng 1 đợt
      const sameKey = `idem-${Date.now()}-aaaaaaaa`;
      const dto0 = {
        customerIds: [String(customers[0])],
        fingerprints: { [String(customers[0])]: fp(customers[0]) },
        idempotencyKey: sameKey,
        confirmed: true,
      };
      const r1 = await Promise.allSettled(
        [1, 2, 3].map(() => svc.sendReminders(dto0 as never, admin)),
      );
      expect(r1.filter((r) => r.status === 'fulfilled').length).toBe(3);
      expect(
        await m[DebtReminderBatch.name].countDocuments({
          idempotencyKey: sameKey,
        }),
      ).toBe(1);

      // (2) Hai người gửi cùng lúc cho cùng khách, khác mã → khách chỉ nhận 1 email
      const dto1 = (key: string) => ({
        customerIds: [String(customers[1])],
        fingerprints: { [String(customers[1])]: fp(customers[1]) },
        idempotencyKey: key,
        confirmed: true,
      });
      await Promise.allSettled([
        svc.sendReminders(dto1(`idem-${Date.now()}-bbbbbbbb`) as never, admin),
        svc.sendReminders(dto1(`idem-${Date.now()}-cccccccc`) as never, admin2),
      ]);
      const itemsForC1 = await m[DebtReminderBatch.name].countDocuments({
        'items.customer': customers[1],
      });
      expect(itemsForC1).toBe(1);
    });
  });

  describe('CHN-STK-01: đơn sàn TikTok trên Mongo thật', () => {
    function buildChannelService(): SalesChannelsService {
      const products = new ProductsService(
        m[Product.name],
        m[Category.name],
        m[Inventory.name],
        m[StockAlert.name],
        {} as never,
        { sendMail: () => Promise.resolve() } as never,
        { get: () => undefined } as never,
        m[InventoryTransaction.name],
      );
      const inventory = new InventoryService(
        m[Inventory.name],
        m[InventoryTransaction.name],
        products,
      );
      const orderInventory = new OrderInventoryService(products, inventory);
      return new SalesChannelsService(
        m[ChannelAccount.name],
        m[ChannelSkuMapping.name],
        m[ChannelWebhookInbox.name],
        m[ChannelException.name],
        m[ChannelSettlement.name],
        m[Order.name],
        products,
        orderInventory,
        connection,
      );
    }

    const shopId = 'shop-e2e';
    const productId = new Types.ObjectId();

    beforeAll(async () => {
      await m[Product.name].collection.insertOne({
        _id: productId,
        sku: 'INT-SACH',
        slug: 'int-sach',
        name: 'Sách tích hợp sàn',
        price: 50000,
        stock: 10,
        sold: 0,
        isDeleted: false,
      });
      await m[Inventory.name].collection.insertOne({
        product: productId,
        currentStock: 10,
        minStock: 2,
      });
      await m[ChannelSkuMapping.name].create({
        provider: ChannelProvider.TIKTOK_SHOP,
        shopId,
        externalSkuId: 'TT-SKU-1',
        externalProductId: 'TT-P-1',
        externalSkuName: 'Sách sàn',
        productId,
        sku: 'INT-SACH',
        packMultiplier: 1,
      });
    });

    const created = (eventId: string, orderId: string, quantity: number) => ({
      provider: ChannelProvider.TIKTOK_SHOP,
      shopId,
      eventId,
      eventType: 'ORDER_CREATED',
      payload: {
        orderId,
        items: [{ externalSkuId: 'TT-SKU-1', quantity, price: 48000 }],
        subtotal: 48000 * quantity,
        totalAmount: 48000 * quantity,
      },
    });

    const stockOf = async () =>
      (await m[Product.name].findById(productId).lean<{ stock: number }>())!
        .stock;

    it('tạo đơn: lưu đúng schema, trừ tồn + ghi sổ SALE; sự kiện lặp và đồng thời không trừ lần 2', async () => {
      const svc = buildChannelService();
      const res = await svc.processWebhook(created('ev-1', 'TT-1001', 2));
      expect(res.status).toBe('PROCESSED');
      expect(await stockOf()).toBe(8);

      const order = await m[Order.name]
        .findOne({ orderCode: 'TTS-TT-1001' })
        .lean<Record<string, unknown>>();
      expect(order).toBeTruthy();
      expect(order!.inventoryDeductedAt).toBeInstanceOf(Date);
      expect(order!.paymentMethod).toBe('EWALLET');
      const saleRows = await m[InventoryTransaction.name].countDocuments({
        product: productId,
        type: 'SALE',
        reference: 'TTS-TT-1001',
      });
      expect(saleRows).toBe(1);

      // Sự kiện khác nhưng cùng đơn sàn → DUPLICATE, không trừ thêm
      const dup = await svc.processWebhook(created('ev-2', 'TT-1001', 2));
      expect(dup.status).toBe('DUPLICATE');
      expect(await stockOf()).toBe(8);

      // 4 sự kiện đồng thời cho cùng một đơn mới → chỉ 1 đơn, trừ đúng 1 lần
      const results = await Promise.allSettled(
        ['ev-3', 'ev-4', 'ev-5', 'ev-6'].map((e) =>
          svc.processWebhook(created(e, 'TT-1002', 3) as never),
        ),
      );
      const processed = results.filter(
        (r) => r.status === 'fulfilled' && r.value.status === 'PROCESSED',
      );
      expect(processed).toHaveLength(1);
      expect(
        await m[Order.name].countDocuments({ orderCode: 'TTS-TT-1002' }),
      ).toBe(1);
      expect(await stockOf()).toBe(5);
    });

    it('hủy đơn: hoàn tồn đúng 1 lần dù nhận sự kiện hủy lặp', async () => {
      const svc = buildChannelService();
      const cancel = (eventId: string) => ({
        provider: ChannelProvider.TIKTOK_SHOP,
        shopId,
        eventId,
        eventType: 'ORDER_CANCELLED',
        payload: { orderId: 'TT-1001' },
      });
      const before = await stockOf();
      await Promise.allSettled(
        ['c-1', 'c-2', 'c-3'].map((e) =>
          svc.processWebhook(cancel(e) as never),
        ),
      );
      await svc.processWebhook(cancel('c-4'));
      expect(await stockOf()).toBe(before + 2);
      const order = await m[Order.name]
        .findOne({ orderCode: 'TTS-TT-1001' })
        .lean<Record<string, unknown>>();
      expect(order!.orderStatus).toBe('CANCELLED');
      expect(order!.inventoryRestoredAt).toBeInstanceOf(Date);
    });

    it('hết hàng: cách ly, không tạo đơn, không đổi tồn', async () => {
      const svc = buildChannelService();
      const before = await stockOf();
      const res = await svc.processWebhook(
        created('ev-big', 'TT-1003', before + 1),
      );
      expect(res.status).toBe('EXCEPTION_QUARANTINED');
      expect(
        await m[Order.name].countDocuments({ orderCode: 'TTS-TT-1003' }),
      ).toBe(0);
      expect(await stockOf()).toBe(before);
    });
  });
});
