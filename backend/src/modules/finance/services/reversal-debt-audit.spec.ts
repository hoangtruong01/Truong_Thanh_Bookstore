import { auditReversalDebts } from './reversal-debt-audit';

const e = (
  id: string,
  code: string,
  amount: number,
  category = 'SUPPLIER_PAYMENT',
) => ({
  _id: id,
  entryCode: code,
  category,
  amount,
  status: 'REVERSED',
});
const rev = (id: string, of: string, postedAt: string) => ({
  _id: id,
  entryCode: `R-${of}`,
  reversalOf: of,
  postedAt,
});

describe('DI-11-DATA: audit đảo phiếu chưa khôi phục công nợ (dry-run)', () => {
  it('phân loại ALREADY_RESTORED / NEEDS_RESTORE / NEEDS_REVIEW và cộng dồn trên cùng công nợ', () => {
    const res = auditReversalDebts({
      reversedEntries: [
        e('e1', 'PC-1', 4_000_000),
        e('e2', 'PC-2', 3_000_000),
        e('e3', 'PC-3', 1_000_000), // đã khôi phục bởi DI-11
        e('e4', 'PC-4', 500_000), // không có công nợ liên kết (phiếu tay)
        e('e5', 'PT-5', 2_000_000, 'WHOLESALE_COLLECTION'),
        e('e6', 'PT-6', 9_000_000, 'OTHER_INCOME'), // ngoài phạm vi
      ],
      reversals: [
        rev('r1', 'e1', '2026-11-01T00:00:00Z'),
        rev('r2', 'e2', '2026-11-02T00:00:00Z'),
        rev('r3', 'e3', '2026-12-18T00:00:00Z'),
        rev('r5', 'e5', '2026-11-05T00:00:00Z'),
      ],
      payables: [
        {
          _id: 'p1',
          invoiceCode: 'GRN-1',
          status: 'PAID',
          paidAmount: 10_000_000,
          remainingAmount: 0,
          paymentHistory: [
            { cashEntry: 'e1', amount: 4_000_000 },
            { cashEntry: 'e2', amount: 3_000_000 },
            { cashEntry: 'eX', amount: 3_000_000 },
          ],
        },
        {
          _id: 'p2',
          invoiceCode: 'GRN-2',
          status: 'UNPAID',
          paidAmount: 0,
          remainingAmount: 1_000_000,
          paymentHistory: [
            { cashEntry: 'e3', amount: 1_000_000, reversedAt: '2026-12-18' },
          ],
        },
      ],
      receivables: [
        {
          _id: 'c1',
          invoiceCode: 'HD-1',
          status: 'PARTIALLY_PAID',
          paidAmount: 2_000_000,
          remainingAmount: 3_000_000,
          customer: 'cust',
          collectionHistory: [{ cashEntry: 'e5', amount: 2_000_000 }],
        },
      ],
      now: new Date('2026-12-21T00:00:00Z'),
    });

    expect(res.dryRun).toBe(true);
    const by = (code: string) => res.items.find((i) => i.entryCode === code)!;
    expect(by('PC-1').status).toBe('NEEDS_RESTORE');
    expect(by('PC-1').after).toEqual({
      paidAmount: 6_000_000,
      remainingAmount: 4_000_000,
      status: 'PARTIALLY_PAID',
    });
    // Cộng dồn: PC-2 tính trên kết quả sau PC-1
    expect(by('PC-2').before!.paidAmount).toBe(6_000_000);
    expect(by('PC-2').after!.paidAmount).toBe(3_000_000);
    expect(by('PC-3').status).toBe('ALREADY_RESTORED');
    expect(by('PC-4')).toMatchObject({
      status: 'NEEDS_REVIEW',
      reasons: ['NO_DEBT_LINK'],
    });
    expect(by('PT-5')).toMatchObject({
      status: 'NEEDS_RESTORE',
      kind: 'CUSTOMER_RECEIVABLE',
      exposureIncrease: 2_000_000,
    });
    expect(by('PT-5').after!.status).toBe('UNPAID');
    expect(res.items.find((i) => i.entryCode === 'PT-6')).toBeUndefined();
    expect(res.summary).toEqual({
      reversedEntries: 5,
      alreadyRestored: 1,
      needsRestore: 3,
      needsReview: 1,
      amountToRestore: 9_000_000,
      exposureToRestore: 2_000_000,
      affectedDebts: 2,
    });
  });

  it('NEEDS_REVIEW khi lệch số tiền, công nợ đã hủy/đã xóa, hoặc số đã trả không đủ', () => {
    const res = auditReversalDebts({
      reversedEntries: [
        e('a', 'A', 1_000),
        e('b', 'B', 1_000),
        e('c', 'C', 1_000),
        e('d', 'D', 5_000),
      ],
      reversals: [],
      payables: [
        {
          _id: 'pa',
          invoiceCode: 'PA',
          status: 'PAID',
          paidAmount: 5_000,
          remainingAmount: 0,
          paymentHistory: [{ cashEntry: 'a', amount: 999 }],
        },
        {
          _id: 'pb',
          invoiceCode: 'PB',
          status: 'CANCELLED',
          paidAmount: 5_000,
          remainingAmount: 0,
          paymentHistory: [{ cashEntry: 'b', amount: 1_000 }],
        },
        {
          _id: 'pc',
          invoiceCode: 'PC',
          status: 'PAID',
          isDeleted: true,
          paidAmount: 5_000,
          remainingAmount: 0,
          paymentHistory: [{ cashEntry: 'c', amount: 1_000 }],
        },
        {
          _id: 'pd',
          invoiceCode: 'PD',
          status: 'PARTIALLY_PAID',
          paidAmount: 4_000,
          remainingAmount: 1_000,
          paymentHistory: [{ cashEntry: 'd', amount: 5_000 }],
        },
      ],
      receivables: [],
    });
    const reasons = Object.fromEntries(
      res.items.map((i) => [i.entryCode, i.reasons]),
    );
    expect(reasons).toEqual({
      A: ['AMOUNT_MISMATCH'],
      B: ['DEBT_CANCELLED'],
      C: ['DEBT_DELETED'],
      D: ['INSUFFICIENT_PAID'],
    });
    expect(res.items.every((i) => i.after === null)).toBe(true);
    expect(res.summary.needsRestore).toBe(0);
  });
});
