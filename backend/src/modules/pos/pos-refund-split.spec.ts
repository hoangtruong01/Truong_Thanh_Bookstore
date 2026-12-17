/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
import { Types } from 'mongoose';
import { splitPosRefundForSession } from './pos-refund-split';
import { PosService } from './pos.service';
import { PaymentMethod } from '../../common/enums';
import { POSOrderStatus } from './schemas/pos-order.schema';
import { CashAccountType } from '../finance/schemas/cash-account.schema';
import { POSShift } from './dto/pos.dto';

describe('DI-08: splitPosRefundForSession', () => {
  it('bản ghi cũ, đơn tiền mặt -> toàn bộ trừ tiền két (giữ cách tính trước đây)', () => {
    expect(
      splitPosRefundForSession(PaymentMethod.CASH, {
        totalRefundAmount: 30000,
      }),
    ).toEqual({ cash: 30000, transfer: 0, debtRelief: 0 });
  });

  it('bản ghi cũ, đơn chuyển khoản/bán nợ -> toàn bộ tính chuyển khoản', () => {
    expect(
      splitPosRefundForSession(PaymentMethod.CREDIT, {
        totalRefundAmount: 30000,
      }),
    ).toEqual({ cash: 0, transfer: 30000, debtRelief: 0 });
  });

  it('bản ghi mới, chi từ két -> trừ tiền két, phần trừ nợ tách riêng', () => {
    expect(
      splitPosRefundForSession(PaymentMethod.CREDIT, {
        totalRefundAmount: 200000,
        debtReliefAmount: 150000,
        cashRefundAmount: 50000,
        refundAccountType: CashAccountType.CASH_DRAWER,
      }),
    ).toEqual({ cash: 50000, transfer: 0, debtRelief: 150000 });
  });

  it('bản ghi mới, chi từ tài khoản ngân hàng dù đơn trả tiền mặt -> không trừ tiền két', () => {
    expect(
      splitPosRefundForSession(PaymentMethod.CASH, {
        totalRefundAmount: 100000,
        debtReliefAmount: 0,
        cashRefundAmount: 100000,
        refundAccountType: CashAccountType.BANK_ACCOUNT,
      }),
    ).toEqual({ cash: 0, transfer: 100000, debtRelief: 0 });
  });

  it('bản ghi mới, toàn bộ trừ vào công nợ -> không chi tiền', () => {
    expect(
      splitPosRefundForSession(PaymentMethod.CREDIT, {
        totalRefundAmount: 80000,
        debtReliefAmount: 80000,
        cashRefundAmount: 0,
      }),
    ).toEqual({ cash: 0, transfer: 0, debtRelief: 80000 });
  });

  it('bản ghi mới nhưng không có sổ quỹ -> phần tiền phân loại theo phương thức đơn', () => {
    expect(
      splitPosRefundForSession(PaymentMethod.CASH, {
        totalRefundAmount: 60000,
        debtReliefAmount: 0,
        cashRefundAmount: 60000,
      }),
    ).toEqual({ cash: 60000, transfer: 0, debtRelief: 0 });
  });
});

describe('DI-08: báo cáo ca và biên bản chốt ca lưu đúng tiền hoàn', () => {
  const cashierId = new Types.ObjectId();
  const refundedAt = new Date('2026-12-17T02:00:00.000Z'); // 09:00 giờ VN
  const createdInShift = new Date('2026-12-17T01:00:00.000Z'); // 08:00 giờ VN
  const createdYesterday = new Date('2026-12-16T03:00:00.000Z');

  const refund = (fields: Record<string, any>) => ({
    refundId: `REF-${Math.random()}`,
    refundedAt,
    actor: cashierId,
    actorName: 'Thu ngân A',
    items: [],
    reason: 'Khách trả hàng',
    ...fields,
  });

  // A: bán tiền mặt 500k trong ca
  const orderA = {
    createdAt: createdInShift,
    status: POSOrderStatus.COMPLETED,
    finalAmount: 500000,
    paymentMethod: PaymentMethod.CASH,
    paymentMovements: [{ method: PaymentMethod.CASH, amount: 500000 }],
    items: [{ quantity: 5, returnedQuantity: 0 }],
    refundHistory: [],
  };
  // B: bán chuyển khoản 300k trong ca
  const orderB = {
    createdAt: createdInShift,
    status: POSOrderStatus.COMPLETED,
    finalAmount: 300000,
    paymentMethod: PaymentMethod.BANK_TRANSFER,
    paymentMovements: [{ method: PaymentMethod.BANK_TRANSFER, amount: 300000 }],
    items: [{ quantity: 3, returnedQuantity: 0 }],
    refundHistory: [],
  };
  // C: đơn bán nợ hôm qua, hoàn 200k trong ca: 150k trừ nợ, 50k chi từ két
  const orderC = {
    createdAt: createdYesterday,
    status: POSOrderStatus.PARTIALLY_RETURNED,
    finalAmount: 400000,
    paymentMethod: PaymentMethod.CREDIT,
    items: [],
    refundHistory: [
      refund({
        totalRefundAmount: 200000,
        debtReliefAmount: 150000,
        cashRefundAmount: 50000,
        refundAccountType: CashAccountType.CASH_DRAWER,
      }),
    ],
  };
  // D: bán chuyển khoản 100k trong ca rồi hoàn ngay qua tài khoản ngân hàng
  const orderD = {
    createdAt: createdInShift,
    status: POSOrderStatus.RETURNED,
    finalAmount: 100000,
    paymentMethod: PaymentMethod.BANK_TRANSFER,
    paymentMovements: [{ method: PaymentMethod.BANK_TRANSFER, amount: 100000 }],
    items: [{ quantity: 1, returnedQuantity: 1 }],
    refundHistory: [
      refund({
        totalRefundAmount: 100000,
        debtReliefAmount: 0,
        cashRefundAmount: 100000,
        refundAccountType: CashAccountType.BANK_ACCOUNT,
      }),
    ],
  };
  // E: đơn tiền mặt hôm qua, bản ghi hoàn định dạng cũ 30k
  const orderE = {
    createdAt: createdYesterday,
    status: POSOrderStatus.PARTIALLY_RETURNED,
    finalAmount: 90000,
    paymentMethod: PaymentMethod.CASH,
    items: [],
    refundHistory: [refund({ totalRefundAmount: 30000 })],
  };

  let service: PosService;
  let savedClosing: any;

  beforeEach(() => {
    const posOrderModel: any = {
      find: jest.fn((filter: Record<string, any>) => ({
        exec: jest
          .fn()
          .mockResolvedValue(
            filter.createdAt
              ? [orderA, orderB, orderD]
              : [orderC, orderD, orderE],
          ),
      })),
    };
    const shiftClosingModel: any = jest.fn().mockImplementation((data) => ({
      ...data,
      save: jest.fn().mockImplementation(() => {
        savedClosing = data;
        return Promise.resolve(data);
      }),
    }));
    shiftClosingModel.db = {
      collection: jest.fn().mockReturnValue({
        findOneAndUpdate: jest.fn().mockResolvedValue({ seq: 1 }),
      }),
    };
    service = new PosService(
      posOrderModel,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      shiftClosingModel,
    );
    savedClosing = undefined;
  });

  it('tách hoàn tiền theo két / ngân hàng / trừ nợ; tiền két dự kiến không trừ phần trừ nợ', async () => {
    const report = await service.getSessionReport({
      date: '2026-12-17',
      shift: POSShift.MORNING,
      cashierId: cashierId.toString(),
      openingCash: 1000000,
    });

    expect(report.grossCashSales).toBe(500000);
    expect(report.grossTransferSales).toBe(400000);
    expect(report.cashRefunded).toBe(80000); // 50k (C) + 30k (E, cũ)
    expect(report.transferRefunded).toBe(100000); // D
    expect(report.debtReliefRefunded).toBe(150000); // C
    expect(report.totalRefundedAmount).toBe(330000);
    // Các trường UI đang dùng giữ nguyên ý nghĩa (ròng)
    expect(report.cashTotal).toBe(420000);
    expect(report.transferTotal).toBe(300000);
    // Trước DI-08 phần 50k chi từ két của đơn bán nợ bị tính là chuyển khoản
    expect(report.expectedCash).toBe(1420000);
  });

  it('closeShift lưu doanh số gộp, tiền hoàn tách đúng và chênh lệch 0 khi đếm đúng', async () => {
    const result = await service.closeShift(
      {
        date: '2026-12-17',
        shift: POSShift.MORNING,
        openingCash: 1000000,
        actualCash: 1420000,
      },
      { _id: cashierId.toString(), fullName: 'Thu ngân A' },
    );

    expect(savedClosing).toBeDefined();
    expect(result).toEqual(
      expect.objectContaining({
        cashSales: 500000,
        transferSales: 400000,
        cashRefunded: 80000,
        transferRefunded: 100000,
        debtReliefRefunded: 150000,
        totalRefundedAmount: 330000,
        expectedCash: 1420000,
        actualCash: 1420000,
        variance: 0,
      }),
    );
    // Bất biến của biên bản: tiền két dự kiến = mở ca + bán tiền mặt − hoàn từ két
    expect(result.expectedCash).toBe(
      result.openingCash + result.cashSales - result.cashRefunded,
    );
  });
});
