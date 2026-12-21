import type { Types } from 'mongoose';
import { debtStatusAfterChange } from '../finance.service';

type Id = string | Types.ObjectId;

/**
 * DI-11-DATA: phát hiện phiếu trả NCC / thu nợ khách sỉ đã bị ĐẢO nhưng công nợ
 * chưa được khôi phục (dữ liệu trước khi có DI-11, 17/12/2026).
 *
 * CHỈ ĐỌC. Kết quả là đề xuất (dry-run) để chủ cửa hàng duyệt từng dòng trước khi
 * sửa dữ liệu; không có hàm nào ở đây ghi vào database.
 */

export type DebtKind = 'SUPPLIER_PAYABLE' | 'CUSTOMER_RECEIVABLE';

export type AuditStatus =
  /** Đã khôi phục (DI-11 đã đánh dấu reversedAt). */
  | 'ALREADY_RESTORED'
  /** Đủ điều kiện khôi phục tự động sau khi được duyệt. */
  | 'NEEDS_RESTORE'
  /** Cần người xem xét, không đề xuất sửa tự động. */
  | 'NEEDS_REVIEW';

export type ReviewReason =
  | 'NO_DEBT_LINK'
  | 'AMOUNT_MISMATCH'
  | 'DEBT_CANCELLED'
  | 'DEBT_DELETED'
  | 'INSUFFICIENT_PAID';

export interface AuditCashEntry {
  _id: Id;
  entryCode: string;
  category: string;
  amount: number;
  status: string;
  postedAt?: Date | string | null;
  reversedBy?: Id;
  partnerName?: string;
}

export interface AuditReversalEntry {
  _id: Id;
  entryCode: string;
  reversalOf?: Id;
  postedAt?: Date | string | null;
}

interface HistoryRecord {
  cashEntry?: Id;
  amount?: number;
  reversedAt?: Date | string | null;
}

export interface AuditDebtDoc {
  _id: Id;
  invoiceCode: string;
  status: string;
  isDeleted?: boolean;
  paidAmount: number;
  remainingAmount: number;
  totalAmount?: number;
  customer?: Id;
  paymentHistory?: HistoryRecord[];
  collectionHistory?: HistoryRecord[];
}

export interface DebtProjection {
  paidAmount: number;
  remainingAmount: number;
  status: string;
}

export interface ReversalDebtAuditItem {
  entryId: string;
  entryCode: string;
  amount: number;
  partnerName?: string;
  reversalEntryCode: string | null;
  reversedAt: string | null;
  kind: DebtKind;
  debtId: string | null;
  invoiceCode: string | null;
  status: AuditStatus;
  reasons: ReviewReason[];
  /** Trạng thái công nợ hiện tại và sau khi áp đề xuất (cộng dồn theo thứ tự đảo). */
  before: DebtProjection | null;
  after: DebtProjection | null;
  /** Khách sỉ: dư nợ tín dụng cần cộng lại. */
  exposureIncrease: number;
}

export interface ReversalDebtAuditResult {
  generatedAt: string;
  dryRun: true;
  summary: {
    reversedEntries: number;
    alreadyRestored: number;
    needsRestore: number;
    needsReview: number;
    amountToRestore: number;
    exposureToRestore: number;
    affectedDebts: number;
  };
  items: ReversalDebtAuditItem[];
}

const kindOf = (category: string): DebtKind | null =>
  category === 'SUPPLIER_PAYMENT'
    ? 'SUPPLIER_PAYABLE'
    : category === 'WHOLESALE_COLLECTION'
      ? 'CUSTOMER_RECEIVABLE'
      : null;

const iso = (d: unknown): string | null => {
  if (!d) return null;
  const t = new Date(d as string);
  return Number.isFinite(t.getTime()) ? t.toISOString() : null;
};

const sid = (v: Id | undefined | null) => (v ? String(v) : '');

export function auditReversalDebts(input: {
  reversedEntries: AuditCashEntry[];
  reversals: AuditReversalEntry[];
  payables: AuditDebtDoc[];
  receivables: AuditDebtDoc[];
  now?: Date;
}): ReversalDebtAuditResult {
  const reversalByOriginal = new Map<string, AuditReversalEntry>();
  for (const r of input.reversals) {
    if (r.reversalOf) reversalByOriginal.set(sid(r.reversalOf), r);
  }

  const index = (docs: AuditDebtDoc[], field: keyof AuditDebtDoc) => {
    const map = new Map<string, { doc: AuditDebtDoc; record: HistoryRecord }>();
    for (const doc of docs) {
      for (const rec of (doc[field] as HistoryRecord[] | undefined) || []) {
        if (rec.cashEntry) map.set(sid(rec.cashEntry), { doc, record: rec });
      }
    }
    return map;
  };
  const byKind: Record<DebtKind, ReturnType<typeof index>> = {
    SUPPLIER_PAYABLE: index(input.payables, 'paymentHistory'),
    CUSTOMER_RECEIVABLE: index(input.receivables, 'collectionHistory'),
  };

  // Áp đề xuất cộng dồn theo thứ tự thời gian đảo để phát hiện vượt số đã trả.
  const entries = input.reversedEntries
    .map((e) => ({
      e,
      kind: kindOf(e.category),
      rev: reversalByOriginal.get(sid(e._id)),
    }))
    .filter((x): x is typeof x & { kind: DebtKind } => x.kind !== null)
    .sort(
      (a, b) =>
        (new Date((a.rev?.postedAt as string) || 0).getTime() || 0) -
          (new Date((b.rev?.postedAt as string) || 0).getTime() || 0) ||
        a.e.entryCode.localeCompare(b.e.entryCode),
    );

  const projected = new Map<string, DebtProjection>();
  const items: ReversalDebtAuditItem[] = [];

  for (const { e, kind, rev } of entries) {
    const base = {
      entryId: sid(e._id),
      entryCode: e.entryCode,
      amount: Number(e.amount) || 0,
      partnerName: e.partnerName,
      reversalEntryCode: rev?.entryCode ?? null,
      reversedAt: iso(rev?.postedAt),
      kind,
    };
    const link = byKind[kind].get(sid(e._id));
    if (!link) {
      items.push({
        ...base,
        debtId: null,
        invoiceCode: null,
        status: 'NEEDS_REVIEW',
        reasons: ['NO_DEBT_LINK'],
        before: null,
        after: null,
        exposureIncrease: 0,
      });
      continue;
    }
    const { doc, record } = link;
    const debtId = sid(doc._id);
    const current: DebtProjection = projected.get(debtId) ?? {
      paidAmount: Number(doc.paidAmount) || 0,
      remainingAmount: Number(doc.remainingAmount) || 0,
      status: String(doc.status),
    };
    const common = { ...base, debtId, invoiceCode: doc.invoiceCode };

    if (record.reversedAt) {
      items.push({
        ...common,
        status: 'ALREADY_RESTORED',
        reasons: [],
        before: current,
        after: current,
        exposureIncrease: 0,
      });
      continue;
    }

    const reasons: ReviewReason[] = [];
    if (doc.isDeleted) reasons.push('DEBT_DELETED');
    if (String(doc.status) === 'CANCELLED') reasons.push('DEBT_CANCELLED');
    if (Number(record.amount) !== base.amount) reasons.push('AMOUNT_MISMATCH');
    if (current.paidAmount < base.amount) reasons.push('INSUFFICIENT_PAID');

    if (reasons.length) {
      items.push({
        ...common,
        status: 'NEEDS_REVIEW',
        reasons,
        before: current,
        after: null,
        exposureIncrease: 0,
      });
      continue;
    }

    const paid = current.paidAmount - base.amount;
    const remaining = current.remainingAmount + base.amount;
    const after: DebtProjection = {
      paidAmount: paid,
      remainingAmount: remaining,
      status: debtStatusAfterChange(paid, remaining),
    };
    projected.set(debtId, after);
    items.push({
      ...common,
      status: 'NEEDS_RESTORE',
      reasons: [],
      before: current,
      after,
      exposureIncrease: kind === 'CUSTOMER_RECEIVABLE' ? base.amount : 0,
    });
  }

  const restore = items.filter((i) => i.status === 'NEEDS_RESTORE');
  return {
    generatedAt: (input.now ?? new Date()).toISOString(),
    dryRun: true,
    summary: {
      reversedEntries: items.length,
      alreadyRestored: items.filter((i) => i.status === 'ALREADY_RESTORED')
        .length,
      needsRestore: restore.length,
      needsReview: items.filter((i) => i.status === 'NEEDS_REVIEW').length,
      amountToRestore: restore.reduce((s, i) => s + i.amount, 0),
      exposureToRestore: restore.reduce((s, i) => s + i.exposureIncrease, 0),
      affectedDebts: new Set(restore.map((i) => i.debtId)).size,
    },
    items,
  };
}
