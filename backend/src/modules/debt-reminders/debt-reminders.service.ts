import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { randomBytes } from 'crypto';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import { UserRole } from '../../common/enums';
import { escapeRegex } from '../../common/security/security.sanitizer';
import {
  rethrowIfTransactionUnsupported,
  rethrowIfWriteConflict,
} from '../../common/utils/transaction.util';
import { EmailService } from '../email/email.service';
import {
  CustomerReceivable,
  CustomerReceivableStatus,
} from '../finance/schemas/customer-receivable.schema';
import { Order } from '../orders/schemas/order.schema';
import { OutboxService } from '../outbox/outbox.service';
import {
  OutboxEventType,
  OutboxStatus,
  OutboxEvent,
} from '../outbox/schemas/outbox-event.schema';
import { POSOrder } from '../pos/schemas/pos-order.schema';
import { CustomerCRMProfile } from '../customers/schemas/customer-crm-profile.schema';
import { User } from '../users/schemas/user.schema';
import {
  amountInWords,
  cleanSubject,
  DebtLine,
  debtFingerprint,
  formatVnd,
  formatVnDate,
  MAX_TEMPLATE_HTML,
  overdueDays,
  renderDebtTable,
  renderVariables,
  sanitizeTemplateHtml,
  TEMPLATE_VARIABLES,
  TemplateVariable,
  unknownVariables,
  vnDateKey,
} from './debt-render';
import { DEFAULT_TEMPLATE, VARIABLE_LABELS } from './default-template';
import {
  BatchQueryDto,
  DebtorQueryDto,
  PreviewTemplateDto,
  SaveTemplateDto,
  SendRemindersDto,
  UpsertDebtContactDto,
} from './dto/debt-reminder.dto';
import {
  DebtContact,
  DebtReminderBatch,
  DebtReminderItem,
  DebtReminderTemplate,
  DebtReminderTemplateVersion,
  ReminderItemStatus,
} from './schemas/debt-reminder.schema';

export const TEMPLATE_KEY = 'DEBT_REMINDER';
/** Open receivable definition, same as the aging report (customer-credit.service). */
export const OPEN_RECEIVABLE = {
  status: {
    $in: [
      CustomerReceivableStatus.UNPAID,
      CustomerReceivableStatus.PARTIALLY_PAID,
    ],
  },
  remainingAmount: { $gt: 0 },
  isDeleted: false,
};
const DAY_MS = 86_400_000;
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const MAX_DEBTORS = 5000;

export interface DebtActor {
  _id?: string;
  id?: string;
  role: string;
  fullName?: string;
  status?: boolean;
}

type BlockReason = 'NO_EMAIL' | 'COOLDOWN' | 'PAID' | null;
type Lean<T> = T & { _id: Types.ObjectId };

interface TemplateShape {
  subject: string;
  bodyHtml: string;
  payBeforeDays: number;
  cooldownDays: number;
  internalCc: string[];
  version: number;
}

interface CustomerDebt {
  customerId: Types.ObjectId;
  customerName: string;
  email: string | null;
  cc: string[];
  contactName: string;
  address: string;
  phone: string;
  receivables: Lean<CustomerReceivable>[];
  lines: DebtLine[];
  totalRemaining: number;
  totalOverdue: number;
}

/**
 * Debt reminders for wholesale customers: one template, per-customer contact,
 * preview → confirm → send through the outbox. Amounts always come from open
 * receivables at preview/send time; the client never supplies money values.
 */
@Injectable()
export class DebtRemindersService implements OnModuleInit {
  private readonly logger = new Logger(DebtRemindersService.name);

  constructor(
    @InjectConnection() private readonly connection: Connection,
    @InjectModel(DebtReminderTemplate.name)
    private readonly templates: Model<DebtReminderTemplate>,
    @InjectModel(DebtReminderTemplateVersion.name)
    private readonly templateVersions: Model<DebtReminderTemplateVersion>,
    @InjectModel(DebtContact.name)
    private readonly contacts: Model<DebtContact>,
    @InjectModel(DebtReminderBatch.name)
    private readonly batches: Model<DebtReminderBatch>,
    @InjectModel(CustomerReceivable.name)
    private readonly receivables: Model<CustomerReceivable>,
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(Order.name) private readonly orders: Model<Order>,
    @InjectModel(POSOrder.name) private readonly posOrders: Model<POSOrder>,
    @InjectModel(CustomerCRMProfile.name)
    private readonly crmProfiles: Model<CustomerCRMProfile>,
    @InjectModel(OutboxEvent.name)
    private readonly outboxEvents: Model<OutboxEvent>,
    private readonly outbox: OutboxService,
    private readonly email: EmailService,
    private readonly config: ConfigService,
  ) {}

  onModuleInit() {
    this.outbox.registerHandler(OutboxEventType.DEBT_REMINDER_EMAIL, (p) =>
      this.deliver(p),
    );
  }

  protected now(): Date {
    return new Date();
  }

  // ---------------------------------------------------------------- helpers

  private actorId(actor: DebtActor): Types.ObjectId {
    const raw = actor._id ?? actor.id;
    if (!raw || !Types.ObjectId.isValid(raw))
      throw new ForbiddenException('Không xác định được người thao tác');
    return new Types.ObjectId(raw);
  }

  private assertAdmin(actor: DebtActor) {
    if (
      actor.status === false ||
      ![UserRole.ADMIN, UserRole.SUPER_ADMIN].includes(actor.role as UserRole)
    )
      throw new ForbiddenException('Chỉ quản trị viên được sửa mẫu nhắc nợ');
  }

  private oid(id: string): Types.ObjectId {
    if (!Types.ObjectId.isValid(id))
      throw new BadRequestException('ID không hợp lệ');
    return new Types.ObjectId(id);
  }

  private decodeBody(b64: string): string {
    const html = Buffer.from(b64, 'base64').toString('utf8');
    if (html.length > MAX_TEMPLATE_HTML)
      throw new BadRequestException('Nội dung mẫu quá dài');
    return html;
  }

  private async transaction<T>(
    work: (session: ClientSession) => Promise<T>,
  ): Promise<T> {
    try {
      return await this.connection.transaction(work);
    } catch (error: unknown) {
      rethrowIfTransactionUnsupported(error, 'Nhắc nợ');
      rethrowIfWriteConflict(error, 'Nhắc nợ');
      throw error;
    }
  }

  private async activeTemplate(): Promise<TemplateShape> {
    const t = await this.templates.findOne({ key: TEMPLATE_KEY }).lean().exec();
    return t ?? { ...DEFAULT_TEMPLATE, version: 0 };
  }

  private async senderName(actor: DebtActor): Promise<string> {
    if (actor.fullName) return actor.fullName;
    const u = await this.users
      .findById(this.actorId(actor))
      .select('fullName email')
      .lean()
      .exec();
    // createdByName is required on the batch: never let an empty profile name fail a send.
    return u?.fullName?.trim() || u?.email || 'Nhân viên';
  }

  // --------------------------------------------------------------- template

  async getTemplate() {
    const t = await this.templates.findOne({ key: TEMPLATE_KEY }).lean().exec();
    return {
      template: t
        ? {
            subject: t.subject,
            bodyHtml: t.bodyHtml,
            payBeforeDays: t.payBeforeDays,
            cooldownDays: t.cooldownDays,
            internalCc: t.internalCc,
            version: t.version,
            updatedAt: (t as { updatedAt?: Date }).updatedAt ?? null,
          }
        : null,
      defaultTemplate: DEFAULT_TEMPLATE,
      variables: TEMPLATE_VARIABLES.map((name) => ({
        name,
        ...VARIABLE_LABELS[name],
      })),
      emailConfigured: this.email.isConfigured(),
    };
  }

  async saveTemplate(dto: SaveTemplateDto, actor: DebtActor) {
    this.assertAdmin(actor);
    const actorId = this.actorId(actor);
    const subject = cleanSubject(dto.subject);
    const bodyHtml = sanitizeTemplateHtml(this.decodeBody(dto.bodyHtmlBase64));
    if (!subject) throw new BadRequestException('Tiêu đề không được trống');
    if (!bodyHtml) throw new BadRequestException('Nội dung không được trống');
    const unknown = unknownVariables(`${subject}\n${bodyHtml}`);
    if (unknown.length)
      throw new BadRequestException({
        message: `Biến không hợp lệ: ${unknown.map((v) => `{:${v}:}`).join(', ')}`,
        details: { unknownVariables: unknown },
      });
    const values = {
      subject,
      bodyHtml,
      payBeforeDays: dto.payBeforeDays,
      cooldownDays: dto.cooldownDays,
      internalCc: [...new Set(dto.internalCc)],
    };
    return this.transaction(async (session) => {
      const current = await this.templates
        .findOne({ key: TEMPLATE_KEY })
        .session(session)
        .lean()
        .exec();
      let saved: Lean<DebtReminderTemplate> | null;
      if (!current) {
        if (dto.expectedVersion !== undefined)
          throw new ConflictException('Mẫu đã thay đổi; tải lại dữ liệu');
        const [doc] = await this.templates.create(
          [{ key: TEMPLATE_KEY, ...values, version: 1, updatedBy: actorId }],
          { session },
        );
        saved = doc.toObject();
      } else {
        if (dto.expectedVersion !== current.version)
          throw new ConflictException(
            'Mẫu đã được người khác sửa; tải lại trước khi lưu',
          );
        saved = await this.templates
          .findOneAndUpdate(
            { _id: current._id, version: current.version },
            { $set: { ...values, updatedBy: actorId }, $inc: { version: 1 } },
            { new: true, session },
          )
          .lean()
          .exec();
        if (!saved)
          throw new ConflictException('Mẫu đã thay đổi; tải lại dữ liệu');
      }
      await this.templateVersions.create(
        [
          {
            key: TEMPLATE_KEY,
            version: saved.version,
            ...values,
            createdBy: actorId,
          },
        ],
        { session },
      );
      return saved;
    });
  }

  async previewTemplate(dto: PreviewTemplateDto, actor: DebtActor) {
    this.assertAdmin(actor);
    const template: TemplateShape = {
      subject: cleanSubject(dto.subject),
      bodyHtml: sanitizeTemplateHtml(this.decodeBody(dto.bodyHtmlBase64)),
      payBeforeDays: dto.payBeforeDays,
      cooldownDays: 0,
      internalCc: [],
      version: 0,
    };
    const now = this.now();
    let debt: CustomerDebt;
    if (dto.customerId) {
      const [found] = await this.loadDebts([this.oid(dto.customerId)]);
      if (!found)
        throw new NotFoundException('Khách hàng không còn khoản nợ nào');
      debt = found;
    } else debt = this.sampleDebt(now);
    return this.render(template, debt, await this.senderName(actor), now);
  }

  private sampleDebt(now: Date): CustomerDebt {
    const day = (n: number) => new Date(now.getTime() + n * DAY_MS);
    const lines: DebtLine[] = [
      {
        invoiceCode: 'HD-MAU-0001',
        purchasedAt: day(-65),
        dueDate: day(-35),
        totalAmount: 30_100_000,
        paidAmount: 0,
        remainingAmount: 30_100_000,
      },
      {
        invoiceCode: 'HD-MAU-0002',
        purchasedAt: day(-20),
        dueDate: day(10),
        totalAmount: 15_000_000,
        paidAmount: 5_000_000,
        remainingAmount: 10_000_000,
      },
    ];
    return {
      customerId: new Types.ObjectId('000000000000000000abc123'),
      customerName: 'Trường THCS (dữ liệu mẫu)',
      email: 'ketoan@vidu.edu.vn',
      cc: [],
      contactName: 'Phòng Kế toán',
      address: 'Địa chỉ mẫu',
      phone: '0900000000',
      receivables: [],
      lines,
      totalRemaining: 40_100_000,
      totalOverdue: 30_100_000,
    };
  }

  // ------------------------------------------------------------------ render

  private render(
    template: TemplateShape,
    debt: CustomerDebt,
    sender: string,
    now: Date,
  ) {
    const earliest = debt.lines.reduce<Date | null>(
      (m, l) => (!m || l.dueDate < m ? l.dueDate : m),
      null,
    );
    const values: Record<TemplateVariable, string> = {
      CUSTOMER_NAME: debt.customerName,
      CUSTOMER_REF: debt.customerId.toString().slice(-6).toUpperCase(),
      CUSTOMER_ADDRESS: debt.address,
      CUSTOMER_PHONE: debt.phone,
      CONTACT_NAME: debt.contactName,
      DEBT_TABLE: renderDebtTable(debt.lines, now),
      INVOICE_COUNT: String(debt.lines.length),
      TOTAL_REMAINING: formatVnd(debt.totalRemaining),
      TOTAL_OVERDUE: formatVnd(debt.totalOverdue),
      TOTAL_REMAINING_IN_WORDS: amountInWords(debt.totalRemaining),
      EARLIEST_DUE_DATE: earliest ? formatVnDate(earliest) : '',
      PAY_BEFORE_DATE: formatVnDate(
        new Date(now.getTime() + template.payBeforeDays * DAY_MS),
      ),
      BANK_NAME: this.config.get<string>('BANK_NAME') ?? '',
      BANK_ACCOUNT_NUMBER: this.config.get<string>('BANK_ACCOUNT_NUMBER') ?? '',
      REPORT_DATE: formatVnDate(now),
      SENDER_NAME: sender,
    };
    return {
      subject: renderVariables(template.subject, values, 'text'),
      html: renderVariables(template.bodyHtml, values, 'html'),
    };
  }

  // ------------------------------------------------------------------- data

  /** Start of today (Vietnam) as an instant; due before this = overdue. */
  private todayStart(now: Date): Date {
    return new Date(Date.parse(`${vnDateKey(now)}T00:00:00Z`) - VN_OFFSET_MS);
  }

  /** Open receivables + contact for the given customers (only those with debt). */
  private async loadDebts(
    customerIds: Types.ObjectId[],
  ): Promise<CustomerDebt[]> {
    const now = this.now();
    const todayStart = this.todayStart(now);
    const [rows, contacts, users] = await Promise.all([
      this.receivables
        .find({ ...OPEN_RECEIVABLE, customer: { $in: customerIds } })
        .sort({ dueDate: 1 })
        .lean()
        .exec(),
      this.contacts
        .find({ customer: { $in: customerIds } })
        .lean()
        .exec(),
      this.users
        .find({ _id: { $in: customerIds } })
        .select('fullName phone email')
        .lean()
        .exec(),
    ]);
    const purchased = await this.purchaseDates(rows);
    const out: CustomerDebt[] = [];
    for (const id of customerIds) {
      const recs = rows.filter((r) => r.customer.equals(id));
      if (!recs.length) continue;
      const contact = contacts.find((c) => c.customer.equals(id));
      const user = users.find((u) => u._id.equals(id));
      const lines = recs.map((r) => ({
        invoiceCode: r.invoiceCode,
        purchasedAt: purchased.get(r._id.toString()) ?? null,
        dueDate: new Date(r.dueDate),
        totalAmount: r.totalAmount,
        paidAmount: r.paidAmount,
        remainingAmount: r.remainingAmount,
      }));
      out.push({
        customerId: id,
        customerName:
          contact?.billingName ||
          recs[recs.length - 1].customerName ||
          user?.fullName ||
          '',
        email: contact?.email ?? null,
        cc: contact?.cc ?? [],
        contactName: contact?.contactName ?? '',
        address: contact?.address ?? '',
        phone: user?.phone || recs[0].customerPhone || '',
        receivables: recs,
        lines,
        totalRemaining: lines.reduce((s, l) => s + l.remainingAmount, 0),
        totalOverdue: lines
          .filter((l) => l.dueDate < todayStart)
          .reduce((s, l) => s + l.remainingAmount, 0),
      });
    }
    return out;
  }

  /** Purchase date per receivable: linked order / POS order, else receivable creation. */
  private async purchaseDates(
    rows: Lean<CustomerReceivable>[],
  ): Promise<Map<string, Date>> {
    const orderIds = rows.filter((r) => r.order).map((r) => r.order!);
    const posIds = rows.filter((r) => r.posOrder).map((r) => r.posOrder!);
    const [orders, pos] = await Promise.all([
      orderIds.length
        ? this.orders
            .find({ _id: { $in: orderIds } })
            .select('createdAt')
            .lean()
            .exec()
        : [],
      posIds.length
        ? this.posOrders
            .find({ _id: { $in: posIds } })
            .select('createdAt')
            .lean()
            .exec()
        : [],
    ]);
    const at = new Map<string, Date>();
    for (const o of [...orders, ...pos] as {
      _id: Types.ObjectId;
      createdAt?: Date;
    }[])
      if (o.createdAt) at.set(o._id.toString(), new Date(o.createdAt));
    const map = new Map<string, Date>();
    for (const r of rows) {
      const linked = r.order ?? r.posOrder;
      const d =
        (linked && at.get(linked.toString())) ||
        (r as { createdAt?: Date }).createdAt;
      if (d) map.set(r._id.toString(), new Date(d));
    }
    return map;
  }

  /** Last reminder per customer (most recent batch item). */
  private async lastReminders(
    customerIds: Types.ObjectId[],
    session?: ClientSession,
  ) {
    const rows = await this.batches
      .aggregate<{
        _id: Types.ObjectId;
        batchId: Types.ObjectId;
        status: ReminderItemStatus;
        sentAt: Date | null;
        createdAt: Date;
        createdByName: string;
      }>([
        { $match: { 'items.customer': { $in: customerIds } } },
        { $unwind: '$items' },
        { $match: { 'items.customer': { $in: customerIds } } },
        { $sort: { createdAt: -1 } },
        {
          $group: {
            _id: '$items.customer',
            batchId: { $first: '$_id' },
            status: { $first: '$items.status' },
            sentAt: { $first: '$items.sentAt' },
            createdAt: { $first: '$createdAt' },
            createdByName: { $first: '$createdByName' },
          },
        },
      ])
      .session(session ?? null)
      .exec();
    return new Map(rows.map((r) => [r._id.toString(), r]));
  }

  private cooldownUntil(
    last: { createdAt: Date; status: ReminderItemStatus } | undefined,
    cooldownDays: number,
  ): Date | null {
    // A failed reminder never reached the customer: no cooldown.
    if (!last || cooldownDays <= 0 || last.status === ReminderItemStatus.FAILED)
      return null;
    return new Date(new Date(last.createdAt).getTime() + cooldownDays * DAY_MS);
  }

  private blockReason(
    email: string | null,
    cooldown: Date | null,
    now: Date,
  ): BlockReason {
    if (!email) return 'NO_EMAIL';
    if (cooldown && cooldown > now) return 'COOLDOWN';
    return null;
  }

  // ---------------------------------------------------------------- debtors

  async listDebtors(query: DebtorQueryDto) {
    const now = this.now();
    const todayStart = this.todayStart(now);
    const in7 = new Date(todayStart.getTime() + 8 * DAY_MS);
    const groups = await this.receivables
      .aggregate<{
        _id: Types.ObjectId;
        customerName: string;
        invoiceCount: number;
        totalRemaining: number;
        totalOverdue: number;
        dueIn7Days: number;
        earliestDueDate: Date;
      }>([
        { $match: OPEN_RECEIVABLE },
        { $sort: { createdAt: 1 } },
        {
          $group: {
            _id: '$customer',
            customerName: { $last: '$customerName' },
            invoiceCount: { $sum: 1 },
            totalRemaining: { $sum: '$remainingAmount' },
            totalOverdue: {
              $sum: {
                $cond: [
                  { $lt: ['$dueDate', todayStart] },
                  '$remainingAmount',
                  0,
                ],
              },
            },
            dueIn7Days: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $gte: ['$dueDate', todayStart] },
                      { $lt: ['$dueDate', in7] },
                    ],
                  },
                  '$remainingAmount',
                  0,
                ],
              },
            },
            earliestDueDate: { $min: '$dueDate' },
          },
        },
        { $sort: { totalOverdue: -1, totalRemaining: -1 } },
        { $limit: MAX_DEBTORS },
      ])
      .exec();
    const ids = groups.map((g) => g._id);
    const [contacts, profiles, last, template] = await Promise.all([
      this.contacts
        .find({ customer: { $in: ids } })
        .lean()
        .exec(),
      this.crmProfiles
        .find({ customer: { $in: ids } })
        .select('customer customerType')
        .lean()
        .exec(),
      this.lastReminders(ids),
      this.activeTemplate(),
    ]);
    const term = query.search?.trim()
      ? new RegExp(escapeRegex(query.search.trim()), 'i')
      : null;
    const rows = groups
      .map((g) => {
        const key = g._id.toString();
        const contact = contacts.find((c) => c.customer.equals(g._id));
        const profile = profiles.find((p) => p.customer.equals(g._id));
        const lr = last.get(key);
        const cooldown = this.cooldownUntil(lr, template.cooldownDays);
        const email = contact?.email ?? null;
        const reason = this.blockReason(email, cooldown, now);
        return {
          customerId: g._id,
          customerName: contact?.billingName || g.customerName,
          customerType: profile?.customerType ?? null,
          email,
          cc: contact?.cc ?? [],
          contactName: contact?.contactName ?? '',
          invoiceCount: g.invoiceCount,
          totalRemaining: g.totalRemaining,
          totalOverdue: g.totalOverdue,
          dueIn7Days: g.dueIn7Days,
          earliestDueDate: g.earliestDueDate,
          maxOverdueDays: overdueDays(new Date(g.earliestDueDate), now),
          lastReminder: lr
            ? {
                batchId: lr.batchId,
                status: lr.status,
                sentAt: lr.sentAt,
                createdAt: lr.createdAt,
                createdByName: lr.createdByName,
              }
            : null,
          cooldownUntil: reason === 'COOLDOWN' ? cooldown : null,
          canSend: reason === null,
          blockReason: reason,
        };
      })
      .filter(
        (r) =>
          (!query.customerType || r.customerType === query.customerType) &&
          (!term ||
            term.test(r.customerName) ||
            (r.email !== null && term.test(r.email))) &&
          (query.scope !== 'overdue' || r.totalOverdue > 0) &&
          (query.scope !== 'due7' || r.dueIn7Days > 0),
      );
    const page = query.page ?? 1;
    const limit = query.limit ?? 10;
    const summary = {
      customerCount: rows.length,
      totalRemaining: rows.reduce((s, r) => s + r.totalRemaining, 0),
      totalOverdue: rows.reduce((s, r) => s + r.totalOverdue, 0),
      dueIn7Days: rows.reduce((s, r) => s + r.dueIn7Days, 0),
    };
    return {
      data: rows
        .slice((page - 1) * limit, page * limit)
        .map(({ dueIn7Days: _d, ...r }) => r),
      total: rows.length,
      page,
      limit,
      summary,
    };
  }

  async debtorDetail(customerId: string) {
    const id = this.oid(customerId);
    const now = this.now();
    const todayStart = this.todayStart(now);
    const [user, contact, profile, recs, batches] = await Promise.all([
      this.users.findById(id).select('fullName email phone').lean().exec(),
      this.contacts.findOne({ customer: id }).lean().exec(),
      this.crmProfiles
        .findOne({ customer: id })
        .select('customerType')
        .lean()
        .exec(),
      this.receivables
        .find({ ...OPEN_RECEIVABLE, customer: id })
        .sort({ dueDate: 1 })
        .lean()
        .exec(),
      this.batches
        .find({ 'items.customer': id })
        .sort({ createdAt: -1 })
        .limit(20)
        .lean()
        .exec(),
    ]);
    if (!user && !recs.length)
      throw new NotFoundException('Không tìm thấy khách hàng');
    const purchased = await this.purchaseDates(recs);
    const items = await this.invoiceItems(recs);
    const invoices = recs.map((r) => ({
      _id: r._id,
      invoiceCode: r.invoiceCode,
      purchasedAt: purchased.get(r._id.toString()) ?? null,
      dueDate: r.dueDate,
      totalAmount: r.totalAmount,
      paidAmount: r.paidAmount,
      remainingAmount: r.remainingAmount,
      overdueDays: overdueDays(new Date(r.dueDate), now),
      status: r.status,
      items: items.get(r._id.toString()) ?? null,
      payments: (r.collectionHistory ?? []).map((p) => ({
        entryCode: p.entryCode,
        amount: p.amount,
        collectedAt: p.collectedAt,
        reversed: !!p.reversedAt,
      })),
    }));
    return {
      customer: {
        customerId: id,
        customerName:
          contact?.billingName ||
          recs[recs.length - 1]?.customerName ||
          user?.fullName ||
          '',
        customerType: profile?.customerType ?? null,
        contact: contact
          ? {
              billingName: contact.billingName,
              email: contact.email,
              cc: contact.cc,
              contactName: contact.contactName,
              address: contact.address,
              revision: contact.revision,
            }
          : null,
        accountEmail: user?.email ?? null,
        phone: user?.phone || recs[0]?.customerPhone || '',
      },
      totals: {
        totalRemaining: recs.reduce((s, r) => s + r.remainingAmount, 0),
        totalOverdue: recs
          .filter((r) => new Date(r.dueDate) < todayStart)
          .reduce((s, r) => s + r.remainingAmount, 0),
        invoiceCount: recs.length,
      },
      invoices,
      reminders: batches.flatMap((b) =>
        b.items
          .filter((i) => i.customer.equals(id))
          .map((i) => ({
            batchId: b._id,
            batchCode: b.code,
            itemId: i._id,
            status: i.status,
            totalRemaining: i.totalRemaining,
            sentAt: i.sentAt,
            createdByName: b.createdByName,
            createdAt: b.createdAt,
          })),
      ),
    };
  }

  /** Item lines of linked online / POS orders (informational). */
  private async invoiceItems(rows: Lean<CustomerReceivable>[]) {
    const orderIds = rows.filter((r) => r.order).map((r) => r.order!);
    const posIds = rows.filter((r) => r.posOrder).map((r) => r.posOrder!);
    const [orders, pos] = await Promise.all([
      orderIds.length
        ? this.orders
            .find({ _id: { $in: orderIds } })
            .select('items')
            .lean()
            .exec()
        : [],
      posIds.length
        ? this.posOrders
            .find({ _id: { $in: posIds } })
            .select('items')
            .lean()
            .exec()
        : [],
    ]);
    type Line = {
      name: string;
      quantity: number;
      unitPrice: number;
      lineTotal: number;
    };
    const byOrder = new Map<string, Line[]>();
    for (const o of orders)
      byOrder.set(
        o._id.toString(),
        (o.items ?? []).map((i) => ({
          name: i.name,
          quantity: i.quantity,
          unitPrice: i.price,
          lineTotal: i.price * i.quantity,
        })),
      );
    for (const o of pos)
      byOrder.set(
        o._id.toString(),
        (o.items ?? []).map((i) => ({
          name: i.name,
          quantity: i.quantity,
          unitPrice: i.unitPrice,
          lineTotal: i.lineTotal,
        })),
      );
    const out = new Map<string, Line[]>();
    for (const r of rows) {
      const linked = r.order ?? r.posOrder;
      const lines = linked && byOrder.get(linked.toString());
      if (lines) out.set(r._id.toString(), lines);
    }
    return out;
  }

  // --------------------------------------------------------------- contacts

  async upsertContact(
    customerId: string,
    dto: UpsertDebtContactDto,
    actor: DebtActor,
  ) {
    const id = this.oid(customerId);
    const actorId = this.actorId(actor);
    const exists = await this.users.exists({ _id: id });
    if (!exists) throw new NotFoundException('Không tìm thấy khách hàng');
    const values = {
      billingName: dto.billingName,
      email: dto.email,
      cc: [...new Set(dto.cc)].filter((c) => c !== dto.email),
      contactName: dto.contactName,
      address: dto.address,
      updatedBy: actorId,
    };
    const current = await this.contacts.findOne({ customer: id }).lean().exec();
    if (!current) {
      if (dto.expectedRevision !== undefined)
        throw new ConflictException('Liên hệ đã thay đổi; tải lại dữ liệu');
      try {
        const doc = await this.contacts.create({
          customer: id,
          ...values,
          revision: 1,
        });
        return doc.toObject();
      } catch (e: unknown) {
        if ((e as { code?: number }).code === 11000)
          throw new ConflictException('Liên hệ đã được tạo; tải lại dữ liệu');
        throw e;
      }
    }
    if (dto.expectedRevision !== current.revision)
      throw new ConflictException('Liên hệ đã được người khác sửa; tải lại');
    const updated = await this.contacts
      .findOneAndUpdate(
        { _id: current._id, revision: current.revision },
        { $set: values, $inc: { revision: 1 } },
        { new: true },
      )
      .lean()
      .exec();
    if (!updated) throw new ConflictException('Liên hệ đã thay đổi; tải lại');
    return updated;
  }

  // ------------------------------------------------------- preview and send

  async previewReminders(customerIds: string[], actor: DebtActor) {
    const ids = customerIds.map((c) => this.oid(c));
    const now = this.now();
    const [template, debts, last, sender] = await Promise.all([
      this.activeTemplate(),
      this.loadDebts(ids),
      this.lastReminders(ids),
      this.senderName(actor),
    ]);
    if (template.version === 0)
      throw new ConflictException(
        'Chưa thiết lập mẫu nhắc nợ; cần lưu mẫu trước',
      );
    const items = ids.map((id) => {
      const debt = debts.find((d) => d.customerId.equals(id));
      if (!debt)
        return {
          customerId: id,
          customerName: '',
          email: null,
          cc: [],
          subject: '',
          html: '',
          invoiceCount: 0,
          totalRemaining: 0,
          totalOverdue: 0,
          fingerprint: '',
          canSend: false,
          blockReason: 'PAID',
        };
      const reason = this.blockReason(
        debt.email,
        this.cooldownUntil(last.get(id.toString()), template.cooldownDays),
        now,
      );
      const { subject, html } = this.render(template, debt, sender, now);
      return {
        customerId: id,
        customerName: debt.customerName,
        email: debt.email,
        cc: debt.cc,
        subject,
        html,
        invoiceCount: debt.lines.length,
        totalRemaining: debt.totalRemaining,
        totalOverdue: debt.totalOverdue,
        fingerprint: this.fingerprint(template.version, debt),
        canSend: reason === null,
        blockReason: reason,
      };
    });
    return { templateVersion: template.version, generatedAt: now, items };
  }

  private fingerprint(version: number, debt: CustomerDebt): string {
    return debtFingerprint(
      version,
      debt.receivables.map((r) => ({
        id: r._id.toString(),
        remainingAmount: r.remainingAmount,
      })),
    );
  }

  async sendReminders(dto: SendRemindersDto, actor: DebtActor) {
    const actorId = this.actorId(actor);
    // Idempotent re-submit: same key returns the same batch.
    const existing = await this.batches
      .findOne({ idempotencyKey: dto.idempotencyKey })
      .lean()
      .exec();
    if (existing) {
      if (!existing.createdBy.equals(actorId))
        throw new ConflictException('Mã gửi đã được dùng');
      return this.batchResult(existing, []);
    }

    const ids = dto.customerIds.map((c) => this.oid(c));
    const now = this.now();
    const [template, debts, last, sender] = await Promise.all([
      this.activeTemplate(),
      this.loadDebts(ids),
      this.lastReminders(ids),
      this.senderName(actor),
    ]);
    if (template.version === 0)
      throw new ConflictException('Chưa thiết lập mẫu nhắc nợ');

    const skipped: { customerId: Types.ObjectId; reason: BlockReason }[] = [];
    const changed: string[] = [];
    const toSend: CustomerDebt[] = [];
    for (const id of ids) {
      const debt = debts.find((d) => d.customerId.equals(id));
      if (!debt) {
        skipped.push({ customerId: id, reason: 'PAID' });
        continue;
      }
      // Amounts/template must match what the user previewed.
      if (
        dto.fingerprints[id.toString()] !==
        this.fingerprint(template.version, debt)
      ) {
        changed.push(id.toString());
        continue;
      }
      const reason = this.blockReason(
        debt.email,
        this.cooldownUntil(last.get(id.toString()), template.cooldownDays),
        now,
      );
      if (reason) skipped.push({ customerId: id, reason });
      else toSend.push(debt);
    }
    if (changed.length)
      throw new ConflictException({
        message:
          'Công nợ hoặc mẫu đã thay đổi sau khi xem trước; vui lòng xem trước lại',
        changed,
        // HttpExceptionFilter only forwards `details` to the client.
        details: { changed },
      });
    if (!toSend.length)
      throw new BadRequestException({
        message: 'Không có khách nào gửi được',
        skipped,
        details: { skipped },
      });

    const batchId = new Types.ObjectId();
    const code = `NN-${vnDateKey(now).replace(/-/g, '').slice(2)}-${randomBytes(3).toString('hex').toUpperCase()}`;
    const eventIds: Types.ObjectId[] = [];
    const skippedInTxn: { customerId: Types.ObjectId; reason: BlockReason }[] =
      [];
    let batch: Lean<DebtReminderBatch>;
    try {
      batch = await this.transaction(async (session) => {
        // The callback may be retried on a WriteConflict: start clean each attempt.
        eventIds.length = 0;
        skippedInTxn.length = 0;
        // A concurrent submit with the same key may have committed while this
        // attempt waited on the conflict: return that batch (idempotent).
        const sameKey = await this.batches
          .findOne({ idempotencyKey: dto.idempotencyKey })
          .session(session)
          .lean()
          .exec();
        if (sameKey) return sameKey;
        // Serialise per customer: two concurrent sends (different idempotency keys)
        // both write these contact documents, so one gets a WriteConflict and is
        // retried after the other committed; the cooldown re-check below then sees
        // the committed batch and skips the customer (no duplicate email).
        await this.contacts
          .updateMany(
            { customer: { $in: toSend.map((d) => d.customerId) } },
            { $currentDate: { updatedAt: true } },
            { session },
          )
          .exec();
        const lastInTxn = await this.lastReminders(
          toSend.map((d) => d.customerId),
          session,
        );
        const sendable = toSend.filter((debt) => {
          const reason = this.blockReason(
            debt.email,
            this.cooldownUntil(
              lastInTxn.get(debt.customerId.toString()),
              template.cooldownDays,
            ),
            now,
          );
          if (reason)
            skippedInTxn.push({ customerId: debt.customerId, reason });
          return !reason;
        });
        if (!sendable.length)
          throw new BadRequestException({
            message: 'Không có khách nào gửi được',
            skipped: [...skipped, ...skippedInTxn],
            details: { skipped: [...skipped, ...skippedInTxn] },
          });
        const items: DebtReminderItem[] = [];
        for (const debt of sendable) {
          const itemId = new Types.ObjectId();
          const sendToken = randomBytes(12).toString('hex');
          const { subject, html } = this.render(template, debt, sender, now);
          const event = await this.outbox.recordEvent(
            OutboxEventType.DEBT_REMINDER_EMAIL,
            {
              batchId: batchId.toString(),
              itemId: itemId.toString(),
              sendToken,
            },
            session,
          );
          eventIds.push(event._id);
          items.push({
            _id: itemId,
            customer: debt.customerId,
            customerName: debt.customerName,
            email: debt.email!,
            cc: [...new Set([...debt.cc, ...template.internalCc])].filter(
              (c) => c !== debt.email,
            ),
            receivables: debt.receivables.map((r) => r._id),
            totalRemaining: debt.totalRemaining,
            totalOverdue: debt.totalOverdue,
            subject,
            html,
            status: ReminderItemStatus.QUEUED,
            sendToken,
            outboxEvent: event._id,
            attempts: 0,
            lastError: null,
            sentAt: null,
          });
        }
        const [doc] = await this.batches.create(
          [
            {
              _id: batchId,
              code,
              idempotencyKey: dto.idempotencyKey,
              createdBy: actorId,
              createdByName: sender,
              templateVersion: template.version,
              items,
            },
          ],
          { session },
        );
        return doc.toObject();
      });
    } catch (e: unknown) {
      // Concurrent submit with the same key: return the winner.
      if ((e as { code?: number }).code === 11000) {
        const winner = await this.batches
          .findOne({ idempotencyKey: dto.idempotencyKey })
          .lean()
          .exec();
        if (winner && winner.createdBy.equals(actorId))
          return this.batchResult(winner, skipped);
        throw new ConflictException('Mã gửi đã được dùng');
      }
      throw e;
    }
    if (!batch.createdBy.equals(actorId))
      throw new ConflictException('Mã gửi đã được dùng');
    for (const id of eventIds) this.outbox.dispatchImmediately(id);
    return this.batchResult(batch, [...skipped, ...skippedInTxn]);
  }

  private batchResult(
    batch: Lean<DebtReminderBatch>,
    skipped: { customerId: Types.ObjectId; reason: BlockReason }[],
  ) {
    return {
      batchId: batch._id,
      code: batch.code,
      items: batch.items.map((i) => ({
        itemId: i._id,
        customerId: i.customer,
        customerName: i.customerName,
        status: i.status,
        totalRemaining: i.totalRemaining,
      })),
      skipped,
    };
  }

  /**
   * Outbox handler. At-least-once: a crash between SMTP accept and the status
   * update can resend once; a stale sendToken (after manual retry) or an item
   * already SENT is ignored, so outbox retries never send twice otherwise.
   */
  async deliver(payload: Record<string, unknown>): Promise<void> {
    const { batchId, itemId, sendToken } = payload as {
      batchId?: string;
      itemId?: string;
      sendToken?: string;
    };
    if (
      !batchId ||
      !itemId ||
      !sendToken ||
      !Types.ObjectId.isValid(batchId) ||
      !Types.ObjectId.isValid(itemId)
    )
      return;
    const batch = await this.batches
      .findOne({ _id: batchId, 'items._id': itemId })
      .select({ items: { $elemMatch: { _id: new Types.ObjectId(itemId) } } })
      .lean()
      .exec();
    const item = batch?.items?.[0];
    if (
      !item ||
      item.sendToken !== sendToken ||
      item.status === ReminderItemStatus.SENT
    )
      return;
    const ok = await this.email.sendMail(item.email, item.subject, item.html, {
      cc: item.cc,
      redactLog: true,
    });
    const filter = { _id: new Types.ObjectId(batchId) };
    const arrayFilters = [
      {
        'it._id': new Types.ObjectId(itemId),
        'it.sendToken': sendToken,
        'it.status': { $ne: ReminderItemStatus.SENT },
      },
    ];
    if (ok) {
      await this.batches
        .updateOne(
          filter,
          {
            $set: {
              'items.$[it].status': ReminderItemStatus.SENT,
              'items.$[it].sentAt': this.now(),
              'items.$[it].lastError': null,
            },
            $inc: { 'items.$[it].attempts': 1 },
          },
          { arrayFilters },
        )
        .exec();
      return;
    }
    await this.batches
      .updateOne(
        filter,
        {
          $set: {
            'items.$[it].status': ReminderItemStatus.FAILED,
            'items.$[it].lastError': 'Máy chủ email từ chối hoặc chưa cấu hình',
          },
          $inc: { 'items.$[it].attempts': 1 },
        },
        { arrayFilters },
      )
      .exec();
    // No PII in the message: it is stored on the outbox event.
    throw new Error(`Debt reminder email not accepted (item ${itemId})`);
  }

  // ---------------------------------------------------------------- batches

  async listBatches(query: BatchQueryDto) {
    const filter: Record<string, unknown> = {};
    if (query.customerId) filter['items.customer'] = this.oid(query.customerId);
    const page = query.page ?? 1;
    const limit = query.limit ?? 10;
    const [rows, total] = await Promise.all([
      this.batches
        .find(filter)
        .select('code createdByName createdAt templateVersion items.status')
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean()
        .exec(),
      this.batches.countDocuments(filter).exec(),
    ]);
    return {
      data: rows.map((b) => {
        const counts = { QUEUED: 0, SENT: 0, FAILED: 0 };
        for (const i of b.items) counts[i.status] += 1;
        return {
          _id: b._id,
          code: b.code,
          createdByName: b.createdByName,
          createdAt: b.createdAt,
          templateVersion: b.templateVersion,
          counts,
        };
      }),
      total,
      page,
      limit,
    };
  }

  async getBatch(id: string) {
    const b = await this.batches.findById(this.oid(id)).lean().exec();
    if (!b) throw new NotFoundException('Không tìm thấy đợt nhắc nợ');
    return {
      _id: b._id,
      code: b.code,
      createdByName: b.createdByName,
      createdAt: b.createdAt,
      templateVersion: b.templateVersion,
      items: b.items.map((i) => ({
        _id: i._id,
        customerId: i.customer,
        customerName: i.customerName,
        email: i.email,
        cc: i.cc,
        status: i.status,
        attempts: i.attempts,
        lastError: i.lastError,
        sentAt: i.sentAt,
        totalRemaining: i.totalRemaining,
        subject: i.subject,
        html: i.html,
      })),
    };
  }

  /**
   * Manual retry of a FAILED item once the outbox has given up. The debt must
   * be unchanged since the batch (otherwise a new reminder must be previewed).
   */
  async retryItem(batchId: string, itemId: string) {
    const bid = this.oid(batchId);
    const iid = this.oid(itemId);
    const batch = await this.batches.findOne({ _id: bid }).lean().exec();
    const item = batch?.items.find((i) => i._id.equals(iid));
    if (!batch || !item)
      throw new NotFoundException('Không tìm thấy khách trong đợt nhắc nợ');
    if (item.status !== ReminderItemStatus.FAILED)
      throw new ConflictException('Chỉ gửi lại thư đang ở trạng thái lỗi');
    if (item.outboxEvent) {
      const ev = await this.outboxEvents
        .findById(item.outboxEvent)
        .lean()
        .exec();
      if (
        ev &&
        (ev.status !== OutboxStatus.FAILED ||
          (ev.retryCount ?? 0) < (ev.maxRetries ?? 5))
      )
        throw new ConflictException('Hệ thống vẫn đang tự thử gửi lại thư này');
    }
    const [debt] = await this.loadDebts([item.customer]);
    const same =
      !!debt &&
      debt.receivables.length === item.receivables.length &&
      debt.receivables.every((r) =>
        item.receivables.some((x) => x.equals(r._id)),
      ) &&
      debt.totalRemaining === item.totalRemaining;
    if (!same)
      throw new ConflictException(
        'Công nợ đã thay đổi từ lần gửi trước; hãy tạo lần nhắc nợ mới',
      );
    const sendToken = randomBytes(12).toString('hex');
    const event = await this.outbox.recordEvent(
      OutboxEventType.DEBT_REMINDER_EMAIL,
      { batchId: bid.toString(), itemId: iid.toString(), sendToken },
    );
    const res = await this.batches
      .updateOne(
        { _id: bid },
        {
          $set: {
            'items.$[it].status': ReminderItemStatus.QUEUED,
            'items.$[it].sendToken': sendToken,
            'items.$[it].outboxEvent': event._id,
            'items.$[it].lastError': null,
          },
        },
        {
          arrayFilters: [
            {
              'it._id': iid,
              'it.status': ReminderItemStatus.FAILED,
              'it.sendToken': item.sendToken,
            },
          ],
        },
      )
      .exec();
    if (!res.modifiedCount) {
      // Lost the race: neutralise the event we created (its token is not stored).
      throw new ConflictException('Thư đang được gửi lại bởi thao tác khác');
    }
    this.outbox.dispatchImmediately(event._id);
    return { itemId: iid, status: ReminderItemStatus.QUEUED };
  }
}
