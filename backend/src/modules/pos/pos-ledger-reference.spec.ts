import {
  PosLedgerReferenceAllocator,
  posRefundLedgerBase,
} from './pos-ledger-reference';

describe('PosLedgerReferenceAllocator (DI-03)', () => {
  it('keeps the plain invoice code for the first line of each product/type (backward compatible)', () => {
    const refs = new PosLedgerReferenceAllocator('HD261215-0001');
    expect(refs.next('p1', 'SALE')).toBe('HD261215-0001');
    expect(refs.next('p2', 'SALE')).toBe('HD261215-0001');
  });

  it('suffixes repeated lines of the same product and type so the unique ledger index is never violated', () => {
    const refs = new PosLedgerReferenceAllocator('HD261215-0001');
    const keys = ['p1', 'p1', 'p1'].map(
      (p) => `${refs.next(p, 'SALE')}|${p}|SALE`,
    );
    expect(keys).toEqual([
      'HD261215-0001|p1|SALE',
      'HD261215-0001-L2|p1|SALE',
      'HD261215-0001-L3|p1|SALE',
    ]);
  });

  it('counts each ledger type separately', () => {
    const refs = new PosLedgerReferenceAllocator('B');
    expect(refs.next('p1', 'RETURN')).toBe('B');
    expect(refs.next('p1', 'DAMAGE')).toBe('B');
    expect(refs.next('p1', 'RETURN')).toBe('B-L2');
  });

  it('is deterministic so a retried document still collides with itself (replay protection kept)', () => {
    const a = new PosLedgerReferenceAllocator('X');
    const b = new PosLedgerReferenceAllocator('X');
    expect([a.next('p', 'SALE'), a.next('p', 'SALE')]).toEqual([
      b.next('p', 'SALE'),
      b.next('p', 'SALE'),
    ]);
  });

  it('gives every refund round its own reference namespace', () => {
    expect(posRefundLedgerBase('HD1', 'RF-1')).not.toBe(
      posRefundLedgerBase('HD1', 'RF-2'),
    );
  });
});
