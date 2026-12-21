/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/unbound-method */
import {
  NON_INTEGER_MONEY_DEFS,
  NON_INTEGER_MONEY_LIMITATIONS,
  MoneyCollectionDef,
  arrayNonIntegerExpr,
  buildCountPipeline,
  buildSamplePipeline,
  fieldKeys,
  nonIntegerExpr,
  summarizeCounts,
} from './non-integer-money-audit';
import { NonIntegerMoneyAuditService } from './non-integer-money-audit.service';
import { FinanceController } from '../finance.controller';
import { PERMISSIONS_KEY } from '../../../common/decorators/permissions.decorator';
import { StaffPermission } from '../../../common/enums';

const def: MoneyCollectionDef = {
  model: 'POSOrder',
  scalarFields: ['finalAmount'],
  arrayFields: [{ path: 'items', fields: ['lineTotal', 'discount'] }],
};

describe('DI-12-COMPAT non-integer money audit', () => {
  it('không kiểm tra giá vốn, netUnitPrice hay tỷ lệ %', () => {
    const all = NON_INTEGER_MONEY_DEFS.flatMap(fieldKeys).join(' ');
    expect(all).not.toMatch(/costPrice|netUnitPrice|Percent|quantity/i);
    expect(fieldKeys(def)).toEqual([
      'finalAmount',
      'items.lineTotal',
      'items.discount',
    ]);
  });

  it('biểu thức số lẻ: chỉ áp cho giá trị số, so với $trunc', () => {
    expect(nonIntegerExpr('$total')).toEqual({
      $let: {
        vars: { v: '$total' },
        in: {
          $and: [
            { $isNumber: '$$v' },
            { $ne: ['$$v', { $trunc: ['$$v', 0] }] },
          ],
        },
      },
    });
    const arr = arrayNonIntegerExpr('items', 'lineTotal') as any;
    expect(arr.$anyElementTrue[0].$map.input).toEqual({
      $ifNull: ['$items', []],
    });
    expect(arr.$anyElementTrue[0].$map.in.$let.vars.v).toBe('$$el.lineTotal');
  });

  it('pipeline đếm dùng khoá fN (không có dấu chấm) và chỉ có $group', () => {
    const [stage, ...rest] = buildCountPipeline(def) as any[];
    expect(rest).toHaveLength(0);
    expect(Object.keys(stage)).toEqual(['$group']);
    expect(Object.keys(stage.$group)).toEqual([
      '_id',
      'scanned',
      'f0',
      'f1',
      'f2',
      'any',
    ]);
    expect(stage.$group.f1.$sum.$cond[0]).toEqual(
      arrayNonIntegerExpr('items', 'lineTotal'),
    );
  });

  it('pipeline mẫu chỉ chiếu _id + nhãn, có giới hạn', () => {
    const stages = buildSamplePipeline(def, 5) as any[];
    expect(stages.map((s) => Object.keys(s)[0])).toEqual([
      '$match',
      '$limit',
      '$project',
    ]);
    expect(stages[1].$limit).toBe(5);
    expect(stages[2].$project).not.toHaveProperty('finalAmount');
    expect(stages[2].$project).not.toHaveProperty('customerName');
  });

  it('tóm tắt: ánh xạ fN về tên trường, bỏ trường 0, nhãn ưu tiên mã chứng từ', () => {
    const res = summarizeCounts(
      def,
      { scanned: 100, f0: 2, f1: 0, f2: 3, any: 4 },
      [{ _id: 'a1', invoiceCode: 'HD-1', name: 'x' }, { _id: 'a2' }],
    );
    expect(res).toEqual({
      model: 'POSOrder',
      available: true,
      scanned: 100,
      documentsWithNonInteger: 4,
      byField: { finalAmount: 2, 'items.discount': 3 },
      samples: [
        { id: 'a1', label: 'HD-1' },
        { id: 'a2', label: null },
      ],
    });
    expect(summarizeCounts(def, undefined, []).scanned).toBe(0);
  });

  it('service: chỉ gọi aggregate, bỏ qua mẫu khi sạch, báo model chưa đăng ký', async () => {
    const agg = (rows: unknown[]) =>
      jest.fn(() => ({ exec: jest.fn().mockResolvedValue(rows) }));
    const dirty = agg([]);
    dirty
      .mockImplementationOnce(() => ({
        exec: jest.fn().mockResolvedValue([{ scanned: 3, f0: 1, any: 1 }]),
      }))
      .mockImplementationOnce(() => ({
        exec: jest.fn().mockResolvedValue([{ _id: 'x', entryCode: 'PT-1' }]),
      }));
    const clean = agg([{ scanned: 9, any: 0 }]);
    const forbidden = {
      updateOne: jest.fn(),
      updateMany: jest.fn(),
      bulkWrite: jest.fn(),
      deleteMany: jest.fn(),
    };
    const connection = {
      models: {
        CashEntry: { aggregate: dirty, ...forbidden },
        Product: { aggregate: clean, ...forbidden },
      },
    };
    const svc = new NonIntegerMoneyAuditService(connection as any);
    const res = await svc.run();

    expect(res.readOnly).toBe(true);
    expect(res.totalDocumentsWithNonInteger).toBe(1);
    const cash = res.collections.find((c) => c.model === 'CashEntry')!;
    expect(cash.byField).toEqual({ amount: 1 });
    expect(cash.samples).toEqual([{ id: 'x', label: 'PT-1' }]);
    expect(clean).toHaveBeenCalledTimes(1); // không lấy mẫu khi sạch
    expect(res.collections.find((c) => c.model === 'Order')!.available).toBe(
      false,
    );
    for (const fn of Object.values(forbidden)) {
      expect(fn).not.toHaveBeenCalled();
    }
    expect(res.limitations).toBe(NON_INTEGER_MONEY_LIMITATIONS);
  });

  it('endpoint yêu cầu MANAGE_FINANCE', () => {
    const perms = Reflect.getMetadata(
      PERMISSIONS_KEY,
      FinanceController.prototype.auditNonIntegerMoney,
    );
    expect(perms).toEqual([StaffPermission.MANAGE_FINANCE]);
  });
});
