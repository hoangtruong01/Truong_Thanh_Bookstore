/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
/**
 * DI-11: Hoàn đảo phiếu chi trả NCC / phiếu thu nợ khách sỉ phải khôi phục công nợ
 * trong cùng transaction, idempotent và không làm lệch công nợ khi retry/đồng thời.
 *
 * Dùng bộ giả lập Mongo trong bộ nhớ (lọc có điều kiện, $elemMatch, positional $,
 * unique index, rollback khi abort) để chạy luồng thật paySupplier/collect → reverseEntry.
 * Không thay thế integration test trên replica set thật.
 */
import { Test, TestingModule } from '@nestjs/testing';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import {
  BadRequestException,
  ConflictException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { FinanceService } from './finance.service';
import { CashAccount, CashAccountStatus } from './schemas/cash-account.schema';
import {
  CashEntry,
  CashEntryCategory,
  CashEntryDirection,
  CashEntryStatus,
} from './schemas/cash-entry.schema';
import {
  SupplierPayable,
  SupplierPayableStatus,
} from './schemas/supplier-payable.schema';
import {
  CustomerReceivable,
  CustomerReceivableStatus,
} from './schemas/customer-receivable.schema';
import { CustomerCreditProfile } from './schemas/customer-credit-profile.schema';

type Doc = Record<string, any>;

function clone<T>(v: T): T {
  if (v instanceof Types.ObjectId || v instanceof Date) return v;
  if (Array.isArray(v)) return v.map((x) => clone(x)) as T;
  if (v && typeof v === 'object') {
    const out: Doc = {};
    for (const [k, val] of Object.entries(v as Doc)) {
      if (typeof val !== 'function') out[k] = clone(val);
    }
    return out as T;
  }
  return v;
}

const same = (a: any, b: any) =>
  a instanceof Types.ObjectId || b instanceof Types.ObjectId
    ? String(a) === String(b)
    : a === b;

const isOperatorObject = (cond: any) =>
  cond &&
  typeof cond === 'object' &&
  !(cond instanceof Types.ObjectId) &&
  !(cond instanceof Date) &&
  Object.keys(cond).some((k) => k.startsWith('$'));

function matchValue(value: any, cond: any): boolean {
  if (!isOperatorObject(cond)) return same(value, cond);
  return Object.entries(cond).every(([op, arg]: [string, any]) => {
    switch (op) {
      case '$ne':
        return !same(value, arg);
      case '$gte':
        return value >= arg;
      case '$exists':
        return arg ? value !== undefined : value === undefined;
      case '$in':
        return (arg as any[]).some((x) => same(value, x));
      default:
        throw new Error(`Fake Mongo: operator ${op} chưa hỗ trợ`);
    }
  });
}

function matchDoc(doc: Doc, filter: Doc): { ok: boolean; positional?: number } {
  let positional: number | undefined;
  for (const [key, cond] of Object.entries(filter)) {
    if (key.includes('.')) {
      const [arrKey, sub] = key.split('.');
      const idx = (doc[arrKey] || []).findIndex((el: Doc) =>
        matchValue(el[sub], cond),
      );
      if (idx < 0) return { ok: false };
      positional = idx;
      continue;
    }
    if (cond && typeof cond === 'object' && '$elemMatch' in cond) {
      const idx = (doc[key] || []).findIndex((el: Doc) =>
        Object.entries(cond.$elemMatch).every(([k, c]) => matchValue(el[k], c)),
      );
      if (idx < 0) return { ok: false };
      positional = idx;
      continue;
    }
    if (!matchValue(doc[key], cond)) return { ok: false };
  }
  return { ok: true, positional };
}

function applyUpdate(doc: Doc, update: Doc, positional?: number) {
  for (const [k, v] of Object.entries(update.$inc || {})) {
    doc[k] = (doc[k] || 0) + (v as number);
  }
  for (const [k, v] of Object.entries(update.$set || {})) {
    if (k.includes('.$.')) {
      const [arrKey, field] = k.split('.$.');
      if (positional === undefined) {
        throw new Error('Fake Mongo: positional $ không có phần tử khớp');
      }
      doc[arrKey][positional][field] = v;
    } else {
      doc[k] = v;
    }
  }
  for (const [k, v] of Object.entries(update.$push || {})) {
    doc[k] = doc[k] || [];
    doc[k].push(clone(v));
  }
}

function makeQuery(resolve: () => any) {
  const q: any = {};
  q.session = jest.fn(() => q);
  q.populate = jest.fn(() => q);
  q.exec = jest.fn(async () => resolve());
  return q;
}

/** Model giả lập: lưu document trong mảng `store`, hỗ trợ unique theo `uniqueKeys`. */
function makeFakeModel(store: Doc[], uniqueKeys: string[] = []) {
  const model: any = jest.fn().mockImplementation((data: Doc) => {
    const instance: Doc = { ...data };
    instance.save = jest.fn(async () => {
      const toSave: Doc = clone({ _id: new Types.ObjectId(), ...data });
      for (const key of uniqueKeys) {
        const value = toSave[key];
        if (value === undefined || value === null || value === '') continue;
        if (store.some((d) => same(d[key], value))) {
          const err: any = new Error(`E11000 duplicate key ${key}`);
          err.code = 11000;
          err.keyPattern = { [key]: 1 };
          throw err;
        }
      }
      store.push(toSave);
      return clone(toSave);
    });
    return instance;
  });
  model.findOne = jest.fn((filter: Doc) =>
    makeQuery(() => {
      const found = store.find((d) => matchDoc(d, filter).ok);
      return found ? clone(found) : null;
    }),
  );
  model.findById = jest.fn((id: any) =>
    makeQuery(() => {
      const found = store.find((d) => same(d._id, id));
      return found ? clone(found) : null;
    }),
  );
  model.findOneAndUpdate = jest.fn((filter: Doc, update: Doc) =>
    makeQuery(() => {
      for (const d of store) {
        const m = matchDoc(d, filter);
        if (m.ok) {
          applyUpdate(d, update, m.positional);
          return clone(d);
        }
      }
      return null;
    }),
  );
  model.updateOne = jest.fn((filter: Doc, update: Doc) =>
    makeQuery(() => {
      for (const d of store) {
        const m = matchDoc(d, filter);
        if (m.ok) {
          applyUpdate(d, update, m.positional);
          return { matchedCount: 1, modifiedCount: 1 };
        }
      }
      return { matchedCount: 0, modifiedCount: 0 };
    }),
  );
  return model;
}

describe('DI-11: Hoàn đảo phiếu khôi phục công nợ NCC / khách sỉ', () => {
  let service: FinanceService;
  let stores: {
    accounts: Doc[];
    entries: Doc[];
    payables: Doc[];
    receivables: Doc[];
    profiles: Doc[];
  };
  let models: Record<keyof typeof stores, any>;
  let counter: number;
  let sessions: any[];
  let transactionsEnabled: boolean;

  const userId = new Types.ObjectId().toString();
  const accountId = new Types.ObjectId();
  const customerId = new Types.ObjectId();
  const payableId = new Types.ObjectId();
  const receivableId = new Types.ObjectId();

  function replaceStores(snapshot: typeof stores) {
    for (const key of Object.keys(stores) as Array<keyof typeof stores>) {
      stores[key].splice(0, stores[key].length, ...clone(snapshot[key]));
    }
  }

  beforeEach(async () => {
    counter = 0;
    sessions = [];
    transactionsEnabled = true;
    stores = {
      accounts: [
        {
          _id: accountId,
          code: 'CASH',
          name: 'Quỹ tiền mặt',
          status: CashAccountStatus.ACTIVE,
          currentBalance: 50_000_000,
          isDeleted: false,
        },
      ],
      entries: [],
      payables: [
        {
          _id: payableId,
          supplier: new Types.ObjectId(),
          invoiceCode: 'GRN-001',
          totalAmount: 10_000_000,
          paidAmount: 0,
          remainingAmount: 10_000_000,
          status: SupplierPayableStatus.UNPAID,
          paymentHistory: [],
          dueDate: new Date('2027-01-31'),
          isDeleted: false,
        },
      ],
      receivables: [
        {
          _id: receivableId,
          customer: customerId,
          customerName: 'Nhà sách A',
          invoiceCode: 'HD-001',
          totalAmount: 5_000_000,
          paidAmount: 0,
          remainingAmount: 5_000_000,
          status: CustomerReceivableStatus.UNPAID,
          collectionHistory: [],
          dueDate: new Date('2027-01-31'),
          isDeleted: false,
        },
      ],
      profiles: [
        {
          _id: new Types.ObjectId(),
          customer: customerId,
          currentExposure: 5_000_000,
        },
      ],
    };

    models = {
      accounts: makeFakeModel(stores.accounts),
      entries: makeFakeModel(stores.entries, [
        'entryCode',
        'idempotencyKey',
        'reversalOf',
      ]),
      payables: makeFakeModel(stores.payables),
      receivables: makeFakeModel(stores.receivables),
      profiles: makeFakeModel(stores.profiles),
    };
    models.entries.db = {
      collection: jest.fn(() => ({
        findOneAndUpdate: jest.fn(async () => ({ seq: ++counter })),
      })),
    };

    const connection = {
      startSession: jest.fn(async () => {
        if (!transactionsEnabled) throw new Error('No replica set');
        let snapshot: typeof stores | null = null;
        const session = {
          startTransaction: jest.fn(() => {
            snapshot = clone(stores);
          }),
          commitTransaction: jest.fn(async () => {
            snapshot = null;
          }),
          abortTransaction: jest.fn(async () => {
            if (snapshot) replaceStores(snapshot);
            snapshot = null;
          }),
          endSession: jest.fn(async () => undefined),
        };
        sessions.push(session);
        return session;
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FinanceService,
        { provide: getModelToken(CashAccount.name), useValue: models.accounts },
        { provide: getModelToken(CashEntry.name), useValue: models.entries },
        {
          provide: getModelToken(SupplierPayable.name),
          useValue: models.payables,
        },
        {
          provide: getModelToken(CustomerReceivable.name),
          useValue: models.receivables,
        },
        {
          provide: getModelToken(CustomerCreditProfile.name),
          useValue: models.profiles,
        },
        { provide: getConnectionToken(), useValue: connection },
      ],
    }).compile();

    service = module.get(FinanceService);
  });

  const payable = () => stores.payables[0];
  const receivable = () => stores.receivables[0];
  const account = () => stores.accounts[0];
  const profile = () => stores.profiles[0];

  async function paySupplier(amount: number) {
    const res = await service.paySupplier(
      payableId.toString(),
      { accountId: accountId.toString(), amount },
      userId,
    );
    return res.cashEntry;
  }

  async function collect(amount: number) {
    const res = await service.collectCustomerPayment(
      receivableId.toString(),
      { accountId: accountId.toString(), amount },
      userId,
    );
    return res.cashEntry;
  }

  const reverse = (entryId: any, idempotencyKey?: string) =>
    service.reverseEntry(
      String(entryId),
      { reason: 'Chi nhầm', idempotencyKey },
      userId,
    );

  it('DI-11-T01: đảo phiếu chi trả NCC một phần -> công nợ quay về chưa trả, quỹ hoàn lại', async () => {
    const entry = await paySupplier(4_000_000);
    expect(payable().status).toBe(SupplierPayableStatus.PARTIALLY_PAID);
    expect(account().currentBalance).toBe(46_000_000);

    const res = await reverse(entry._id);

    expect(payable().paidAmount).toBe(0);
    expect(payable().remainingAmount).toBe(10_000_000);
    expect(payable().status).toBe(SupplierPayableStatus.UNPAID);
    expect(account().currentBalance).toBe(50_000_000);
    expect(res.debtAdjustment).toEqual({
      kind: 'SUPPLIER_PAYABLE',
      debtId: payableId.toString(),
      invoiceCode: 'GRN-001',
      restoredAmount: 4_000_000,
      paidAmount: 0,
      remainingAmount: 10_000_000,
      status: SupplierPayableStatus.UNPAID,
    });
    // Giữ vết: bản ghi thanh toán vẫn còn, được đánh dấu đã đảo
    const record = payable().paymentHistory[0];
    expect(record.amount).toBe(4_000_000);
    expect(record.reversedAt).toBeInstanceOf(Date);
    expect(String(record.reversalEntry)).toBe(String(res.reversal._id));
    expect(record.reversalEntryCode).toBe(res.reversal.entryCode);
    // Cùng một transaction và đã commit
    const reverseSession = sessions[sessions.length - 1];
    expect(reverseSession.commitTransaction).toHaveBeenCalled();
    expect(reverseSession.abortTransaction).not.toHaveBeenCalled();
    expect(
      models.payables.findOneAndUpdate.mock.results.at(-2).value.session,
    ).toHaveBeenCalledWith(reverseSession);
  });

  it('DI-11-T02: công nợ đã trả đủ qua 2 lần, đảo lần thứ hai -> PARTIALLY_PAID, lần đầu giữ nguyên', async () => {
    const first = await paySupplier(6_000_000);
    const second = await paySupplier(4_000_000);
    expect(payable().status).toBe(SupplierPayableStatus.PAID);

    await reverse(second._id);

    expect(payable().paidAmount).toBe(6_000_000);
    expect(payable().remainingAmount).toBe(4_000_000);
    expect(payable().status).toBe(SupplierPayableStatus.PARTIALLY_PAID);
    const [r1, r2] = payable().paymentHistory;
    expect(String(r1.cashEntry)).toBe(String(first._id));
    expect(r1.reversedAt).toBeUndefined();
    expect(r2.reversedAt).toBeInstanceOf(Date);
    // Sau khi đảo, vẫn thanh toán lại được phần còn nợ
    await paySupplier(4_000_000);
    expect(payable().status).toBe(SupplierPayableStatus.PAID);
    expect(payable().paidAmount + payable().remainingAmount).toBe(
      payable().totalAmount,
    );
  });

  it('DI-11-T03: đảo phiếu thu nợ khách sỉ -> công nợ và dư nợ tín dụng được khôi phục', async () => {
    const entry = await collect(2_000_000);
    expect(receivable().remainingAmount).toBe(3_000_000);
    expect(profile().currentExposure).toBe(3_000_000);
    expect(account().currentBalance).toBe(52_000_000);

    const res = await reverse(entry._id);

    expect(receivable().paidAmount).toBe(0);
    expect(receivable().remainingAmount).toBe(5_000_000);
    expect(receivable().status).toBe(CustomerReceivableStatus.UNPAID);
    expect(receivable().collectionHistory[0].reversedAt).toBeInstanceOf(Date);
    expect(profile().currentExposure).toBe(5_000_000);
    expect(account().currentBalance).toBe(50_000_000);
    expect(res.reversal.direction).toBe(CashEntryDirection.OUT);
    expect(res.debtAdjustment?.kind).toBe('CUSTOMER_RECEIVABLE');
  });

  it('DI-11-T04: đảo lần 2 cùng phiếu (không key) bị từ chối, công nợ chỉ khôi phục một lần', async () => {
    const entry = await paySupplier(4_000_000);
    await reverse(entry._id);

    await expect(reverse(entry._id)).rejects.toThrow(BadRequestException);
    expect(payable().paidAmount).toBe(0);
    expect(payable().remainingAmount).toBe(10_000_000);
    expect(account().currentBalance).toBe(50_000_000);
  });

  it('DI-11-T05: retry cùng idempotency key -> trả phiếu đảo cũ, không cộng công nợ lần nữa', async () => {
    const entry = await paySupplier(4_000_000);
    const first = await reverse(entry._id, 'rev-di11-001');
    const retry = await reverse(entry._id, 'rev-di11-001');

    expect(String(retry.reversal._id)).toBe(String(first.reversal._id));
    expect(payable().remainingAmount).toBe(10_000_000);
    expect(account().currentBalance).toBe(50_000_000);
    expect(
      stores.entries.filter((e) => e.reversalOf !== undefined),
    ).toHaveLength(1);
  });

  it('DI-11-T06: 5 yêu cầu đảo đồng thời (không transaction) -> chỉ 1 thành công, công nợ không bị cộng trùng', async () => {
    const entry = await paySupplier(4_000_000);
    transactionsEnabled = false;

    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () => reverse(entry._id)),
    );

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(payable().paidAmount).toBe(0);
    expect(payable().remainingAmount).toBe(10_000_000);
    expect(account().currentBalance).toBe(50_000_000);
  });

  it('DI-11-T07: lỗi khi cập nhật dư nợ tín dụng -> rollback toàn bộ (phiếu, quỹ, công nợ)', async () => {
    const entry = await collect(2_000_000);
    const before = clone(stores);
    models.profiles.updateOne.mockImplementationOnce(() => {
      throw new Error('Mất kết nối khi cập nhật hồ sơ tín dụng');
    });

    await expect(reverse(entry._id)).rejects.toThrow(
      'Mất kết nối khi cập nhật hồ sơ tín dụng',
    );

    expect(sessions[sessions.length - 1].abortTransaction).toHaveBeenCalled();
    expect(stores.receivables).toEqual(before.receivables);
    expect(stores.accounts).toEqual(before.accounts);
    expect(stores.profiles).toEqual(before.profiles);
    expect(stores.entries).toEqual(before.entries);
    expect(stores.entries[0].status).toBe(CashEntryStatus.POSTED);
  });

  it('DI-11-T08: lần thanh toán đã bị đánh dấu đảo trên công nợ (lệch dữ liệu) -> 409 và không đổi gì', async () => {
    const entry = await paySupplier(4_000_000);
    payable().paymentHistory[0].reversedAt = new Date();
    const before = clone(stores);

    await expect(reverse(entry._id)).rejects.toThrow(ConflictException);
    expect(stores).toEqual(before);
  });

  it('DI-11-T09: số tiền phiếu khác lịch sử công nợ -> 409, không đảo', async () => {
    const entry = await paySupplier(4_000_000);
    payable().paymentHistory[0].amount = 3_000_000;
    const before = clone(stores);

    await expect(reverse(entry._id)).rejects.toThrow(ConflictException);
    expect(stores).toEqual(before);
  });

  it('DI-11-T10: công nợ đã hủy -> từ chối đảo tự động (chưa có quy tắc nghiệp vụ)', async () => {
    const entry = await collect(2_000_000);
    receivable().status = CustomerReceivableStatus.CANCELLED;
    const before = clone(stores);

    await expect(reverse(entry._id)).rejects.toThrow(/đã hủy/);
    expect(stores).toEqual(before);
  });

  it('DI-11-T11: phiếu chi NCC lập tay (không gắn công nợ) -> đảo bình thường, công nợ không đổi', async () => {
    const manual = await service.createEntry(
      {
        account: accountId.toString(),
        direction: CashEntryDirection.OUT,
        category: CashEntryCategory.SUPPLIER_PAYMENT,
        amount: 1_000_000,
        referenceType: 'SUPPLIER_PAYABLE',
        referenceId: 'GRN-001',
      },
      userId,
    );

    const res = await reverse(manual._id);

    expect(res.debtAdjustment).toBeNull();
    expect(payable().paidAmount).toBe(0);
    expect(payable().remainingAmount).toBe(10_000_000);
    expect(account().currentBalance).toBe(50_000_000);
  });

  it('DI-11-T12: không cho đảo "phiếu đảo" của lần trả nợ NCC', async () => {
    const entry = await paySupplier(4_000_000);
    const { reversal } = await reverse(entry._id);
    const before = clone(stores);

    await expect(reverse(reversal._id)).rejects.toThrow(/phiếu đảo/);
    expect(stores).toEqual(before);
  });

  it('DI-11-T13: phiếu ngoài nhóm công nợ (chi phí khác) -> không truy vấn công nợ', async () => {
    const expense = await service.createEntry(
      {
        account: accountId.toString(),
        direction: CashEntryDirection.OUT,
        category: CashEntryCategory.OTHER_EXPENSE,
        amount: 500_000,
      },
      userId,
    );
    models.payables.findOne.mockClear();
    models.receivables.findOne.mockClear();

    const res = await reverse(expense._id);

    expect(res.debtAdjustment).toBeNull();
    expect(models.payables.findOne).not.toHaveBeenCalled();
    expect(models.receivables.findOne).not.toHaveBeenCalled();
  });
  describe('Audit 21/12: DI-11b, DI-11c, DI-11d, DI-11e', () => {
    const originalEnv = process.env.NODE_ENV;
    afterEach(() => {
      process.env.NODE_ENV = originalEnv;
    });

    it('DI-11b: production không mở được transaction -> 503, không ghi gì (đảo phiếu, trả NCC, thu nợ, hủy công nợ)', async () => {
      const entry = await paySupplier(4_000_000);
      const before = clone(stores);
      process.env.NODE_ENV = 'production';
      transactionsEnabled = false;

      await expect(reverse(entry._id)).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );
      await expect(paySupplier(1_000_000)).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );
      await expect(collect(1_000_000)).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );
      await expect(
        service.cancelReceivable(receivableId.toString(), 'Hủy'),
      ).rejects.toBeInstanceOf(ServiceUnavailableException);
      expect(stores).toEqual(before);
    });

    it('DI-11c: sổ quỹ bị khóa giữa chừng khi đảo phiếu chi (phiếu đảo chiều IN) -> lỗi và rollback, không cộng lại công nợ', async () => {
      const entry = await paySupplier(4_000_000);
      const before = clone(stores);
      models.accounts.findOneAndUpdate.mockImplementationOnce(() =>
        makeQuery(() => null),
      );

      await expect(reverse(entry._id)).rejects.toThrow(/khóa|ngừng hoạt động/);
      expect(stores).toEqual(before);
      expect(payable().paidAmount).toBe(4_000_000);
    });

    it('DI-11e: E11000 do idempotency key vừa được phiếu khác dùng -> 409, không trả nhầm phiếu khác', async () => {
      const entry = await paySupplier(4_000_000);
      const other = await service.createEntry(
        {
          account: accountId.toString(),
          direction: CashEntryDirection.OUT,
          category: CashEntryCategory.OTHER_EXPENSE,
          amount: 100_000,
          idempotencyKey: 'shared-key',
        },
        userId,
      );
      // Mô phỏng phiếu khác được ghi SAU bước kiểm tra key ban đầu.
      models.entries.findOne.mockImplementationOnce(() =>
        makeQuery(() => null),
      );

      await expect(reverse(entry._id, 'shared-key')).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(other.idempotencyKey).toBe('shared-key');
      expect(
        stores.entries.find((e) => String(e._id) === String(entry._id))!.status,
      ).toBe(CashEntryStatus.POSTED);
      expect(payable().paidAmount).toBe(4_000_000);
    });

    it('DI-11d: hủy công nợ sau khi thu + đảo phiếu thu -> giải phóng đúng dư nợ còn lại', async () => {
      const entry = await collect(2_000_000);
      await reverse(entry._id);
      expect(receivable().remainingAmount).toBe(5_000_000);
      const exposureBefore = profile().currentExposure;

      await service.cancelReceivable(receivableId.toString(), 'Hủy đơn');

      expect(receivable().status).toBe(CustomerReceivableStatus.CANCELLED);
      expect(receivable().remainingAmount).toBe(0);
      expect(profile().currentExposure).toBe(exposureBefore - 5_000_000);
    });

    it('DI-11d: đảo phiếu thu chen vào giữa lúc hủy (đọc cũ) -> 409, không ghi đè và không lệch dư nợ', async () => {
      const entry = await collect(2_000_000);
      const stale = clone(receivable()); // remainingAmount 3.000.000
      await reverse(entry._id); // remainingAmount quay về 5.000.000
      const before = clone(stores);
      models.receivables.findOne.mockImplementationOnce(() =>
        makeQuery(() => stale),
      );

      await expect(
        service.cancelReceivable(receivableId.toString(), 'Hủy'),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(stores).toEqual(before);
    });
  });
});
