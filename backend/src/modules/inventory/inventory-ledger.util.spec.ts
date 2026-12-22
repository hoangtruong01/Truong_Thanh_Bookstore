/* eslint-disable @typescript-eslint/no-unsafe-member-access */
import { InventoryTransactionType as T } from '../../common/enums';
import {
  WAREHOUSE_ONLY_LEDGER_NOR,
  affectsTotalStock,
} from './inventory-ledger.util';

/** Đánh giá tối giản một điều kiện $nor (đủ cho các toán tử đang dùng: $in, $regex, bằng). */
function matchesNor(tx: { type: string; reference?: string }): boolean {
  const matchClause = (clause: Record<string, any>) =>
    Object.entries(clause).every(([field, cond]) => {
      const value = (tx as Record<string, unknown>)[field];
      if (cond && typeof cond === 'object' && '$in' in cond)
        return (cond.$in as unknown[]).includes(value);
      if (cond && typeof cond === 'object' && '$regex' in cond)
        return typeof value === 'string' && (cond.$regex as RegExp).test(value);
      return value === cond;
    });
  return !WAREHOUSE_ONLY_LEDGER_NOR.some(matchClause);
}

describe('DI-04 inventory-ledger.util', () => {
  const cases: Array<[{ type: string; reference?: string }, boolean]> = [
    [{ type: T.SALE, reference: 'HD-1' }, true],
    [{ type: T.IMPORT, reference: 'GR-1' }, true],
    [{ type: T.RETURN, reference: 'HD-1' }, true],
    [{ type: T.ADJUSTMENT, reference: 'AUDIT-1' }, true],
    // ADJUSTMENT kết thúc -CANCEL nhưng không phải phiếu chuyển kho → vẫn tính tồn tổng
    [{ type: T.ADJUSTMENT, reference: 'PO-9-CANCEL' }, true],
    [{ type: T.DAMAGE, reference: 'HD-1:QUARANTINE' }, true],
    [{ type: T.TRANSFER_OUT, reference: 'TRF-20261221-AB' }, false],
    [{ type: T.TRANSFER_IN, reference: 'TRF-20261221-AB-IN' }, false],
    [{ type: T.DAMAGE, reference: 'TRF-20261221-AB-VAR' }, false],
    [{ type: T.ADJUSTMENT, reference: 'TRF-20261221-AB-CANCEL' }, false],
  ];

  it.each(cases)('affectsTotalStock(%o) = %p', (tx, expected) => {
    expect(affectsTotalStock(tx)).toBe(expected);
  });

  it.each(cases)('bộ lọc Mongo $nor khớp predicate cho %o', (tx, expected) => {
    expect(matchesNor(tx)).toBe(expected);
  });
});
