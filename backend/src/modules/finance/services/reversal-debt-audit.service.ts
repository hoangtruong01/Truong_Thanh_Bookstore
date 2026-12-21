import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  CashEntry,
  CashEntryCategory,
  CashEntryDocument,
  CashEntryStatus,
} from '../schemas/cash-entry.schema';
import {
  SupplierPayable,
  SupplierPayableDocument,
} from '../schemas/supplier-payable.schema';
import {
  CustomerReceivable,
  CustomerReceivableDocument,
} from '../schemas/customer-receivable.schema';
import {
  AuditCashEntry,
  AuditDebtDoc,
  AuditReversalEntry,
  auditReversalDebts,
  ReversalDebtAuditResult,
} from './reversal-debt-audit';

/**
 * DI-11-DATA: audit CHỈ ĐỌC + dry-run. Không có phương thức ghi.
 * Sửa dữ liệu là S3: cần chủ cửa hàng duyệt danh sách và backup trước
 * (xem DEPLOYMENT_AND_RECONCILIATION_RUNBOOK.md, mục DI-11-DATA).
 */
@Injectable()
export class ReversalDebtAuditService {
  constructor(
    @InjectModel(CashEntry.name)
    private readonly entryModel: Model<CashEntryDocument>,
    @InjectModel(SupplierPayable.name)
    private readonly payableModel: Model<SupplierPayableDocument>,
    @InjectModel(CustomerReceivable.name)
    private readonly receivableModel: Model<CustomerReceivableDocument>,
  ) {}

  async run(): Promise<ReversalDebtAuditResult> {
    const categories = [
      CashEntryCategory.SUPPLIER_PAYMENT,
      CashEntryCategory.WHOLESALE_COLLECTION,
    ];
    const reversedEntries = await this.entryModel
      .find({
        status: CashEntryStatus.REVERSED,
        category: { $in: categories },
        isDeleted: false,
        reversalOf: { $exists: false },
      })
      .select(
        'entryCode category amount status postedAt reversedBy partnerName',
      )
      .lean<AuditCashEntry[]>()
      .exec();
    if (reversedEntries.length === 0) {
      return auditReversalDebts({
        reversedEntries: [],
        reversals: [],
        payables: [],
        receivables: [],
      });
    }
    const ids = reversedEntries.map((e) => e._id);

    const [reversals, payables, receivables] = await Promise.all([
      this.entryModel
        .find({ reversalOf: { $in: ids } })
        .select('entryCode reversalOf postedAt')
        .lean<AuditReversalEntry[]>()
        .exec(),
      // Gồm cả công nợ đã xóa mềm để báo DEBT_DELETED thay vì NO_DEBT_LINK.
      this.payableModel
        .find({ 'paymentHistory.cashEntry': { $in: ids } })
        .select(
          'invoiceCode status isDeleted paidAmount remainingAmount totalAmount paymentHistory.cashEntry paymentHistory.amount paymentHistory.reversedAt',
        )
        .lean<AuditDebtDoc[]>()
        .exec(),
      this.receivableModel
        .find({ 'collectionHistory.cashEntry': { $in: ids } })
        .select(
          'invoiceCode status isDeleted paidAmount remainingAmount totalAmount customer collectionHistory.cashEntry collectionHistory.amount collectionHistory.reversedAt',
        )
        .lean<AuditDebtDoc[]>()
        .exec(),
    ]);

    return auditReversalDebts({
      reversedEntries,
      reversals,
      payables,
      receivables,
    });
  }
}
