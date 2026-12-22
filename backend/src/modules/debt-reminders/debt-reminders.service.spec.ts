/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/unbound-method, @typescript-eslint/no-unsafe-call */
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { ConfigService } from '@nestjs/config';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { DebtRemindersService, TEMPLATE_KEY } from './debt-reminders.service';
import {
  DebtReminderTemplateController,
  DebtRemindersController,
} from './debt-reminders.controller';
import { ROLES_KEY } from '../../common/decorators/roles.decorator';
import {
  DebtContact,
  DebtReminderBatch,
  DebtReminderTemplate,
  DebtReminderTemplateVersion,
  ReminderItemStatus,
} from './schemas/debt-reminder.schema';
import {
  CustomerReceivable,
  CustomerReceivableStatus,
} from '../finance/schemas/customer-receivable.schema';
import { Order } from '../orders/schemas/order.schema';
import { POSOrder } from '../pos/schemas/pos-order.schema';
import { CustomerCRMProfile } from '../customers/schemas/customer-crm-profile.schema';
import { User } from '../users/schemas/user.schema';
import {
  OutboxEvent,
  OutboxEventType,
  OutboxStatus,
} from '../outbox/schemas/outbox-event.schema';
import { OutboxService } from '../outbox/outbox.service';
import { EmailService } from '../email/email.service';
import { StaffPermission, UserRole } from '../../common/enums';
import { PERMISSIONS_KEY } from '../../common/decorators/permissions.decorator';
import { debtFingerprint } from './debt-render';

const query = (value: unknown) => ({
  select: jest.fn().mockReturnThis(),
  session: jest.fn().mockReturnThis(),
  lean: jest.fn().mockReturnThis(),
  sort: jest.fn().mockReturnThis(),
  skip: jest.fn().mockReturnThis(),
  limit: jest.fn().mockReturnThis(),
  exec: jest.fn().mockResolvedValue(value),
});
const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');

// 2026-12-22 09:00 Vietnam time.
const NOW = new Date('2026-12-22T02:00:00.000Z');
class TestService extends DebtRemindersService {
  protected now() {
    return NOW;
  }
}

describe('DebtRemindersService', () => {
  let service: TestService;
  const admin = {
    _id: new Types.ObjectId().toString(),
    role: UserRole.ADMIN,
    fullName: 'Lan',
  };
  const staff = {
    _id: new Types.ObjectId().toString(),
    role: UserRole.STAFF,
    fullName: 'Hoa',
  };
  const custA = new Types.ObjectId();
  const custB = new Types.ObjectId();
  const recA1 = {
    _id: new Types.ObjectId(),
    customer: custA,
    customerName: 'Trường A',
    invoiceCode: 'HD-1',
    totalAmount: 30_000_000,
    paidAmount: 0,
    remainingAmount: 30_000_000,
    dueDate: new Date('2026-11-17T00:00:00Z'),
    status: CustomerReceivableStatus.UNPAID,
    collectionHistory: [],
    createdAt: new Date('2026-10-18T00:00:00Z'),
  };
  const recA2 = {
    ...recA1,
    _id: new Types.ObjectId(),
    invoiceCode: 'HD-2',
    totalAmount: 15_000_000,
    paidAmount: 5_000_000,
    remainingAmount: 10_000_000,
    dueDate: new Date('2026-12-31T00:00:00Z'),
    status: CustomerReceivableStatus.PARTIALLY_PAID,
  };
  const recB = {
    ...recA1,
    _id: new Types.ObjectId(),
    customer: custB,
    customerName: 'Công ty B',
    invoiceCode: 'HD-3',
    remainingAmount: 5_000_000,
    totalAmount: 5_000_000,
  };
  const contactA = {
    customer: custA,
    billingName: 'Trường THCS A',
    email: 'ketoan@a.edu.vn',
    cc: ['ht@a.edu.vn'],
    contactName: 'Cô Hạnh',
    address: 'Q1',
    revision: 2,
  };
  const template = {
    key: TEMPLATE_KEY,
    subject: 'Công nợ {:CUSTOMER_NAME:}',
    bodyHtml: '<p>{:CUSTOMER_NAME:} nợ {:TOTAL_REMAINING:}</p>{:DEBT_TABLE:}',
    payBeforeDays: 7,
    cooldownDays: 3,
    internalCc: ['kt@store.vn'],
    version: 4,
  };

  const session = { marker: 'tx' };
  const connection = { transaction: jest.fn() };
  const model = () => ({
    find: jest.fn(),
    findOne: jest.fn(),
    findById: jest.fn(),
    findOneAndUpdate: jest.fn(),
    updateOne: jest.fn(),
    updateMany: jest.fn(),
    countDocuments: jest.fn(),
    create: jest.fn(),
    aggregate: jest.fn(),
    exists: jest.fn(),
  });
  let templates: ReturnType<typeof model>;
  let versions: ReturnType<typeof model>;
  let contacts: ReturnType<typeof model>;
  let batches: ReturnType<typeof model>;
  let receivables: ReturnType<typeof model>;
  let users: ReturnType<typeof model>;
  let orders: ReturnType<typeof model>;
  let posOrders: ReturnType<typeof model>;
  let crm: ReturnType<typeof model>;
  let outboxEvents: ReturnType<typeof model>;
  const outbox = {
    registerHandler: jest.fn(),
    recordEvent: jest.fn(),
    dispatchImmediately: jest.fn(),
  };
  const email = { sendMail: jest.fn(), isConfigured: jest.fn() };
  const config = { get: jest.fn() };

  const fp = (
    version: number,
    recs: { _id: Types.ObjectId; remainingAmount: number }[],
  ) =>
    debtFingerprint(
      version,
      recs.map((r) => ({
        id: r._id.toString(),
        remainingAmount: r.remainingAmount,
      })),
    );

  beforeEach(async () => {
    jest.clearAllMocks();
    templates = model();
    versions = model();
    contacts = model();
    batches = model();
    receivables = model();
    users = model();
    orders = model();
    posOrders = model();
    crm = model();
    outboxEvents = model();
    connection.transaction.mockImplementation((work: (s: unknown) => unknown) =>
      work(session),
    );
    templates.findOne.mockReturnValue(query(template));
    contacts.find.mockReturnValue(query([contactA]));
    contacts.findOne.mockReturnValue(query(contactA));
    contacts.updateMany.mockReturnValue(query({ modifiedCount: 1 }));
    receivables.find.mockImplementation((f: any) =>
      query(
        [recA1, recA2, recB].filter((r) =>
          f.customer.$in.some((id: Types.ObjectId) => id.equals(r.customer)),
        ),
      ),
    );
    users.find.mockReturnValue(query([]));
    users.findById.mockReturnValue(query({ fullName: 'Lan' }));
    orders.find.mockReturnValue(query([]));
    posOrders.find.mockReturnValue(query([]));
    crm.find.mockReturnValue(query([]));
    batches.aggregate.mockReturnValue(query([]));
    batches.findOne.mockReturnValue(query(null));
    batches.create.mockImplementation(([doc]: any[]) => [
      { toObject: () => ({ ...doc, createdAt: NOW }) },
    ]);
    batches.updateOne.mockReturnValue(query({ modifiedCount: 1 }));
    outbox.recordEvent.mockImplementation(() =>
      Promise.resolve({ _id: new Types.ObjectId() }),
    );
    config.get.mockImplementation((k: string) =>
      k === 'BANK_NAME'
        ? 'VCB'
        : k === 'BANK_ACCOUNT_NUMBER'
          ? '123'
          : undefined,
    );

    const module = await Test.createTestingModule({
      providers: [
        { provide: DebtRemindersService, useClass: TestService },
        { provide: getConnectionToken(), useValue: connection },
        {
          provide: getModelToken(DebtReminderTemplate.name),
          useValue: templates,
        },
        {
          provide: getModelToken(DebtReminderTemplateVersion.name),
          useValue: versions,
        },
        { provide: getModelToken(DebtContact.name), useValue: contacts },
        { provide: getModelToken(DebtReminderBatch.name), useValue: batches },
        {
          provide: getModelToken(CustomerReceivable.name),
          useValue: receivables,
        },
        { provide: getModelToken(User.name), useValue: users },
        { provide: getModelToken(Order.name), useValue: orders },
        { provide: getModelToken(POSOrder.name), useValue: posOrders },
        { provide: getModelToken(CustomerCRMProfile.name), useValue: crm },
        { provide: getModelToken(OutboxEvent.name), useValue: outboxEvents },
        { provide: OutboxService, useValue: outbox },
        { provide: EmailService, useValue: email },
        { provide: ConfigService, useValue: config },
      ],
    }).compile();
    service = module.get(DebtRemindersService);
  });

  describe('permissions', () => {
    it('template save/preview are admin-only in the service', async () => {
      const dto = {
        subject: 'x {:CUSTOMER_NAME:}',
        bodyHtmlBase64: b64('<p>x</p>'),
        payBeforeDays: 7,
        cooldownDays: 3,
        internalCc: [],
        expectedVersion: 4,
      };
      await expect(service.saveTemplate(dto, staff)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      await expect(
        service.previewTemplate({ ...dto }, staff),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        service.saveTemplate(dto, { ...admin, status: false }),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(templates.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('routes: template write is ADMIN/SUPER_ADMIN via RolesGuard; the rest require MANAGE_FINANCE', () => {
      const p = DebtRemindersController.prototype;
      const perms = (fn: object) => Reflect.getMetadata(PERMISSIONS_KEY, fn);
      expect(
        Reflect.getMetadata(ROLES_KEY, DebtReminderTemplateController),
      ).toEqual([UserRole.ADMIN, UserRole.SUPER_ADMIN]);
      const t = DebtReminderTemplateController.prototype;
      expect(typeof t.saveTemplate).toBe('function');
      expect(typeof t.previewTemplate).toBe('function');
      expect('saveTemplate' in p).toBe(false);
      for (const fn of [
        p.getTemplate,
        p.listDebtors,
        p.debtorDetail,
        p.upsertContact,
        p.preview,
        p.send,
        p.listBatches,
        p.getBatch,
        p.retry,
      ])
        expect(perms(fn)).toEqual([StaffPermission.MANAGE_FINANCE]);
    });
  });

  describe('template', () => {
    it('saves sanitised HTML with CAS and a version snapshot', async () => {
      templates.findOneAndUpdate.mockImplementation((_f: any, u: any) =>
        query({ ...template, ...u.$set, version: 5 }),
      );
      const res: any = await service.saveTemplate(
        {
          subject: 'Công nợ {:CUSTOMER_NAME:}\r\n',
          bodyHtmlBase64: b64(
            '<table style="border:1px solid #000"><tr><td>Tiếng Việt {:TOTAL_REMAINING:}</td></tr></table><script>x</script>',
          ),
          payBeforeDays: 10,
          cooldownDays: 2,
          internalCc: ['kt@store.vn', 'kt@store.vn'],
          expectedVersion: 4,
        },
        admin,
      );
      expect(templates.findOneAndUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ version: 4 }),
        expect.objectContaining({ $inc: { version: 1 } }),
        expect.objectContaining({ session }),
      );
      expect(res.bodyHtml).toContain('Tiếng Việt');
      expect(res.bodyHtml).toContain('<table style="border:1px solid #000">');
      expect(res.bodyHtml).not.toContain('script');
      expect(res.subject).toBe('Công nợ {:CUSTOMER_NAME:}');
      expect(res.internalCc).toEqual(['kt@store.vn']);
      expect(versions.create).toHaveBeenCalledWith(
        [expect.objectContaining({ version: 5 })],
        { session },
      );
    });

    it('stale version -> 409; unknown variable -> 400', async () => {
      await expect(
        service.saveTemplate(
          {
            subject: 's',
            bodyHtmlBase64: b64('<p>x</p>'),
            payBeforeDays: 7,
            cooldownDays: 3,
            internalCc: [],
            expectedVersion: 3,
          },
          admin,
        ),
      ).rejects.toBeInstanceOf(ConflictException);
      await expect(
        service.saveTemplate(
          {
            subject: 's {:TOTAL_DEBT:}',
            bodyHtmlBase64: b64('<p>x</p>'),
            payBeforeDays: 7,
            cooldownDays: 3,
            internalCc: [],
            expectedVersion: 4,
          },
          admin,
        ),
      ).rejects.toThrow('{:TOTAL_DEBT:}');
      const err: any = await service
        .saveTemplate(
          {
            subject: 's {:TOTAL_DEBT:}',
            bodyHtmlBase64: b64('<p>x</p>'),
            payBeforeDays: 7,
            cooldownDays: 3,
            internalCc: [],
            expectedVersion: 4,
          },
          admin,
        )
        .catch((e: unknown) => e);
      expect(err.getResponse().details.unknownVariables).toEqual([
        'TOTAL_DEBT',
      ]);
      expect(templates.findOneAndUpdate).not.toHaveBeenCalled();
    });
  });

  describe('preview', () => {
    it('renders from receivables, escapes names, flags NO_EMAIL and PAID', async () => {
      contacts.find.mockReturnValue(
        query([{ ...contactA, billingName: 'Trường <b>A</b>' }]),
      );
      const res: any = await service.previewReminders(
        [custA.toString(), custB.toString(), new Types.ObjectId().toString()],
        admin,
      );
      const [a, b, gone] = res.items;
      expect(a).toMatchObject({
        canSend: true,
        blockReason: null,
        totalRemaining: 40_000_000,
        totalOverdue: 30_000_000,
        invoiceCount: 2,
        subject: 'Công nợ Trường <b>A</b>',
        fingerprint: fp(4, [recA1, recA2]),
      });
      expect(a.html).toContain('Trường &lt;b&gt;A&lt;/b&gt; nợ 40.000.000');
      expect(a.html).toContain('HD-1');
      expect(b).toMatchObject({ canSend: false, blockReason: 'NO_EMAIL' });
      expect(gone).toMatchObject({ canSend: false, blockReason: 'PAID' });
      expect(receivables.find).toHaveBeenCalledWith(
        expect.objectContaining({
          isDeleted: false,
          remainingAmount: { $gt: 0 },
        }),
      );
    });

    it('cooldown after a recent reminder; failed reminders do not count', async () => {
      batches.aggregate.mockReturnValue(
        query([
          {
            _id: custA,
            status: ReminderItemStatus.SENT,
            createdAt: new Date('2026-12-21T02:00:00Z'),
          },
        ]),
      );
      let res: any = await service.previewReminders([custA.toString()], admin);
      expect(res.items[0].blockReason).toBe('COOLDOWN');
      batches.aggregate.mockReturnValue(
        query([
          {
            _id: custA,
            status: ReminderItemStatus.FAILED,
            createdAt: new Date('2026-12-21T02:00:00Z'),
          },
        ]),
      );
      res = await service.previewReminders([custA.toString()], admin);
      expect(res.items[0].blockReason).toBeNull();
    });

    it('requires a saved template', async () => {
      templates.findOne.mockReturnValue(query(null));
      await expect(
        service.previewReminders([custA.toString()], admin),
      ).rejects.toThrow('Chưa thiết lập mẫu');
    });
  });

  describe('send', () => {
    const dto = (over: object = {}) => ({
      customerIds: [custA.toString()],
      fingerprints: { [custA.toString()]: fp(4, [recA1, recA2]) },
      idempotencyKey: 'key-0123456789abcdef',
      confirmed: true as const,
      ...over,
    });

    it('creates one batch with an outbox event per customer in one transaction, then dispatches', async () => {
      const res: any = await service.sendReminders(dto(), admin);
      expect(connection.transaction).toHaveBeenCalledTimes(1);
      expect(outbox.recordEvent).toHaveBeenCalledWith(
        OutboxEventType.DEBT_REMINDER_EMAIL,
        expect.objectContaining({ sendToken: expect.any(String) }),
        session,
      );
      // Outbox payload carries no PII or body.
      const payload = outbox.recordEvent.mock.calls[0][1];
      expect(Object.keys(payload).sort()).toEqual([
        'batchId',
        'itemId',
        'sendToken',
      ]);
      const created = batches.create.mock.calls[0][0][0];
      expect(created.items[0]).toMatchObject({
        email: 'ketoan@a.edu.vn',
        cc: ['ht@a.edu.vn', 'kt@store.vn'],
        totalRemaining: 40_000_000,
        status: ReminderItemStatus.QUEUED,
      });
      expect(created.items[0].html).toContain('40.000.000');
      expect(outbox.dispatchImmediately).toHaveBeenCalledTimes(1);
      expect(res.items).toHaveLength(1);
    });

    it('debt changed since preview -> 409 with the changed customers, nothing written', async () => {
      const err: any = await service
        .sendReminders(
          dto({ fingerprints: { [custA.toString()]: fp(4, [recA1]) } }),
          admin,
        )
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(ConflictException);
      expect(err.getResponse().changed).toEqual([custA.toString()]);
      // The global HttpExceptionFilter forwards only `details`.
      expect(err.getResponse().details.changed).toEqual([custA.toString()]);
      // Template changed (version) also invalidates the preview.
      await expect(
        service.sendReminders(
          dto({ fingerprints: { [custA.toString()]: fp(3, [recA1, recA2]) } }),
          admin,
        ),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(batches.create).not.toHaveBeenCalled();
      expect(outbox.recordEvent).not.toHaveBeenCalled();
    });

    it('same idempotency key returns the existing batch without sending again', async () => {
      batches.findOne.mockReturnValue(
        query({
          _id: new Types.ObjectId(),
          code: 'NN-1',
          createdBy: new Types.ObjectId(admin._id),
          items: [],
        }),
      );
      const res: any = await service.sendReminders(dto(), admin);
      expect(res.code).toBe('NN-1');
      expect(batches.create).not.toHaveBeenCalled();
      // Another user's key is rejected.
      await expect(service.sendReminders(dto(), staff)).rejects.toBeInstanceOf(
        ConflictException,
      );
    });

    it('skips customers without email / in cooldown / fully paid; 400 when nobody is left', async () => {
      const paid = new Types.ObjectId();
      const res: any = await service.sendReminders(
        dto({
          customerIds: [custA.toString(), custB.toString(), paid.toString()],
          fingerprints: {
            [custA.toString()]: fp(4, [recA1, recA2]),
            [custB.toString()]: fp(4, [recB]),
          },
        }),
        admin,
      );
      expect(res.items).toHaveLength(1);
      expect(res.skipped.map((s: any) => s.reason).sort()).toEqual([
        'NO_EMAIL',
        'PAID',
      ]);
      batches.create.mockClear();
      await expect(
        service.sendReminders(
          dto({
            customerIds: [custB.toString()],
            fingerprints: { [custB.toString()]: fp(4, [recB]) },
            idempotencyKey: 'key-other-123456789',
          }),
          admin,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(batches.create).not.toHaveBeenCalled();
    });

    it('serialises per customer: touches contacts and re-checks cooldown inside the transaction', async () => {
      // Outside the txn nothing is recent; a concurrent send committed meanwhile.
      batches.aggregate.mockReturnValueOnce(query([])).mockReturnValue(
        query([
          {
            _id: custA,
            status: ReminderItemStatus.QUEUED,
            createdAt: NOW,
          },
        ]),
      );
      const err: any = await service
        .sendReminders(dto(), admin)
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(BadRequestException);
      expect(JSON.parse(JSON.stringify(err.getResponse().skipped))).toEqual([
        { customerId: custA.toString(), reason: 'COOLDOWN' },
      ]);
      expect(
        JSON.parse(JSON.stringify(err.getResponse().details.skipped)),
      ).toEqual([{ customerId: custA.toString(), reason: 'COOLDOWN' }]);
      expect(contacts.updateMany).toHaveBeenCalledWith(
        { customer: { $in: [custA] } },
        { $currentDate: { updatedAt: true } },
        { session },
      );
      expect(batches.create).not.toHaveBeenCalled();
      expect(outbox.recordEvent).not.toHaveBeenCalled();
    });

    it('same key committed by a concurrent request is returned from inside the transaction', async () => {
      const existing = {
        _id: new Types.ObjectId(),
        code: 'NN-2',
        createdBy: new Types.ObjectId(admin._id),
        items: [],
      };
      batches.findOne
        .mockReturnValueOnce(query(null))
        .mockReturnValue(query(existing));
      const res: any = await service.sendReminders(dto(), admin);
      expect(res.code).toBe('NN-2');
      expect(batches.create).not.toHaveBeenCalled();
      expect(outbox.dispatchImmediately).not.toHaveBeenCalled();
    });
  });

  describe('deliver (outbox handler)', () => {
    const batchId = new Types.ObjectId();
    const itemId = new Types.ObjectId();
    const item = {
      _id: itemId,
      email: 'ketoan@a.edu.vn',
      cc: ['ht@a.edu.vn'],
      subject: 'S',
      html: '<p>H</p>',
      status: ReminderItemStatus.QUEUED,
      sendToken: 'tok',
    };
    const payload = {
      batchId: batchId.toString(),
      itemId: itemId.toString(),
      sendToken: 'tok',
    };

    it('registers itself with the outbox', () => {
      service.onModuleInit();
      expect(outbox.registerHandler).toHaveBeenCalledWith(
        OutboxEventType.DEBT_REMINDER_EMAIL,
        expect.any(Function),
      );
    });

    it('sends with CC and redacted logging, then marks SENT for that token only', async () => {
      batches.findOne.mockReturnValue(query({ items: [item] }));
      email.sendMail.mockResolvedValue(true);
      await service.deliver(payload);
      expect(email.sendMail).toHaveBeenCalledWith(
        'ketoan@a.edu.vn',
        'S',
        '<p>H</p>',
        {
          cc: ['ht@a.edu.vn'],
          redactLog: true,
        },
      );
      const [, update, opts] = batches.updateOne.mock.calls[0];
      expect(update.$set['items.$[it].status']).toBe(ReminderItemStatus.SENT);
      expect(opts.arrayFilters[0]).toMatchObject({
        'it.sendToken': 'tok',
        'it.status': { $ne: ReminderItemStatus.SENT },
      });
    });

    it('already SENT or stale token -> no email (retries never resend)', async () => {
      batches.findOne.mockReturnValue(
        query({ items: [{ ...item, status: ReminderItemStatus.SENT }] }),
      );
      await service.deliver(payload);
      batches.findOne.mockReturnValue(
        query({ items: [{ ...item, sendToken: 'new' }] }),
      );
      await service.deliver(payload);
      expect(email.sendMail).not.toHaveBeenCalled();
    });

    it('SMTP failure marks FAILED and throws so the outbox retries; error has no PII', async () => {
      batches.findOne.mockReturnValue(query({ items: [item] }));
      email.sendMail.mockResolvedValue(false);
      const err: any = await service.deliver(payload).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(Error);
      expect(err.message).not.toContain('ketoan');
      expect(
        batches.updateOne.mock.calls[0][1].$set['items.$[it].status'],
      ).toBe(ReminderItemStatus.FAILED);
    });
  });

  describe('retry', () => {
    const batchId = new Types.ObjectId();
    const itemId = new Types.ObjectId();
    const failed = {
      _id: itemId,
      customer: custA,
      status: ReminderItemStatus.FAILED,
      sendToken: 'old',
      outboxEvent: new Types.ObjectId(),
      receivables: [recA1._id, recA2._id],
      totalRemaining: 40_000_000,
    };

    it('only after the outbox gave up and only if the debt is unchanged', async () => {
      batches.findOne.mockReturnValue(query({ _id: batchId, items: [failed] }));
      outboxEvents.findById.mockReturnValue(
        query({ status: OutboxStatus.FAILED, retryCount: 2, maxRetries: 5 }),
      );
      await expect(
        service.retryItem(batchId.toString(), itemId.toString()),
      ).rejects.toThrow('đang tự thử');

      outboxEvents.findById.mockReturnValue(
        query({ status: OutboxStatus.FAILED, retryCount: 5, maxRetries: 5 }),
      );
      batches.findOne.mockReturnValue(
        query({ _id: batchId, items: [{ ...failed, totalRemaining: 1 }] }),
      );
      await expect(
        service.retryItem(batchId.toString(), itemId.toString()),
      ).rejects.toThrow('Công nợ đã thay đổi');

      batches.findOne.mockReturnValue(query({ _id: batchId, items: [failed] }));
      const res: any = await service.retryItem(
        batchId.toString(),
        itemId.toString(),
      );
      expect(res.status).toBe(ReminderItemStatus.QUEUED);
      const [, update, opts] = batches.updateOne.mock.calls[0];
      expect(update.$set['items.$[it].sendToken']).not.toBe('old');
      expect(opts.arrayFilters[0]).toMatchObject({
        'it.status': ReminderItemStatus.FAILED,
        'it.sendToken': 'old',
      });
      expect(outbox.dispatchImmediately).toHaveBeenCalledTimes(1);
    });

    it('not FAILED -> 409', async () => {
      batches.findOne.mockReturnValue(
        query({
          _id: batchId,
          items: [{ ...failed, status: ReminderItemStatus.SENT }],
        }),
      );
      await expect(
        service.retryItem(batchId.toString(), itemId.toString()),
      ).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('debtors list', () => {
    it('groups open receivables, applies scope/type/search filters and summary', async () => {
      receivables.aggregate.mockReturnValue(
        query([
          {
            _id: custA,
            customerName: 'Trường A',
            invoiceCount: 2,
            totalRemaining: 40_000_000,
            totalOverdue: 30_000_000,
            dueIn7Days: 0,
            earliestDueDate: recA1.dueDate,
          },
          {
            _id: custB,
            customerName: 'Công ty B',
            invoiceCount: 1,
            totalRemaining: 5_000_000,
            totalOverdue: 0,
            dueIn7Days: 5_000_000,
            earliestDueDate: new Date('2026-12-25T00:00:00Z'),
          },
        ]),
      );
      crm.find.mockReturnValue(
        query([{ customer: custB, customerType: 'CORPORATE' }]),
      );
      let res: any = await service.listDebtors({ page: 1, limit: 10 });
      expect(res.summary).toEqual({
        customerCount: 2,
        totalRemaining: 45_000_000,
        totalOverdue: 30_000_000,
        dueIn7Days: 5_000_000,
      });
      expect(res.data[0]).toMatchObject({
        customerName: 'Trường THCS A',
        canSend: true,
        maxOverdueDays: 35,
      });
      expect(res.data[1]).toMatchObject({
        canSend: false,
        blockReason: 'NO_EMAIL',
      });
      expect(receivables.aggregate.mock.calls[0][0][0].$match).toMatchObject({
        isDeleted: false,
        remainingAmount: { $gt: 0 },
      });
      res = await service.listDebtors({ page: 1, limit: 10, scope: 'overdue' });
      expect(res.data.map((r: any) => r.customerId)).toEqual([custA]);
      res = await service.listDebtors({
        page: 1,
        limit: 10,
        customerType: 'CORPORATE' as any,
      });
      expect(res.data.map((r: any) => r.customerId)).toEqual([custB]);
      res = await service.listDebtors({ page: 1, limit: 10, search: 'a.edu' });
      expect(res.data.map((r: any) => r.customerId)).toEqual([custA]);
      res = await service.listDebtors({ page: 1, limit: 10, search: '(.*' });
      expect(res.data).toEqual([]);
    });
  });

  describe('contacts', () => {
    it('upsert uses CAS on revision', async () => {
      users.exists = jest.fn().mockResolvedValue(true);
      contacts.findOne.mockReturnValue(
        query({ ...contactA, _id: new Types.ObjectId() }),
      );
      const body = {
        billingName: 'Trường A',
        email: 'kt@a.vn',
        cc: ['kt@a.vn', 'ht@a.vn'],
        contactName: '',
        address: '',
      };
      await expect(
        service.upsertContact(
          custA.toString(),
          { ...body, expectedRevision: 1 },
          admin,
        ),
      ).rejects.toBeInstanceOf(ConflictException);
      contacts.findOneAndUpdate.mockReturnValue(
        query({ ...contactA, revision: 3 }),
      );
      await service.upsertContact(
        custA.toString(),
        { ...body, expectedRevision: 2 },
        admin,
      );
      const [filter, update] = contacts.findOneAndUpdate.mock.calls[0];
      expect(filter.revision).toBe(2);
      expect(update.$set.cc).toEqual(['ht@a.vn']); // primary email removed from CC
    });
  });
});
