/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return */
import { Test, TestingModule } from '@nestjs/testing';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { BadRequestException } from '@nestjs/common';
import mongoose from 'mongoose';
import * as crypto from 'crypto';
import { SalesChannelsService } from './sales-channels.service';
import {
  ChannelAccount,
  ChannelProvider,
  ChannelStatus,
} from './schemas/channel-account.schema';
import {
  ChannelSkuMapping,
  MappingSyncStatus,
} from './schemas/channel-sku-mapping.schema';
import { ChannelWebhookInbox } from './schemas/channel-webhook-inbox.schema';
import { ChannelException } from './schemas/channel-exception.schema';
import {
  ChannelSettlement,
  SettlementStatus,
} from './schemas/channel-settlement.schema';
import { Order, OrderSchema } from '../orders/schemas/order.schema';
import { OrderInventoryService } from '../orders/services/order-inventory.service';
import { ProductsService } from '../products/products.service';
import { OrderStatus, PaymentMethod } from '../../common/enums';

describe('SalesChannelsService (Release R3 — Channel Pilot)', () => {
  let service: SalesChannelsService;
  let mockOrderInventory: any;
  let mockConnection: any;
  let createdOrders: any[];
  const fakeSession = { id: 'session-1' };
  let mockAccountModel: any;
  let mockMappingModel: any;
  let mockInboxModel: any;
  let mockExceptionModel: any;
  let mockSettlementModel: any;
  let mockOrderModel: any;
  let mockProductsService: any;

  beforeEach(async () => {
    mockAccountModel = function (dto: any) {
      return {
        ...dto,
        save: jest.fn().mockResolvedValue({ ...dto, _id: 'acc123' }),
      };
    };
    mockAccountModel.findOne = jest.fn();
    mockAccountModel.find = jest.fn();
    mockAccountModel.findById = jest.fn();

    mockMappingModel = function (dto: any) {
      return {
        ...dto,
        save: jest.fn().mockResolvedValue({ ...dto, _id: 'map123' }),
      };
    };
    mockMappingModel.findOne = jest.fn();
    mockMappingModel.find = jest.fn();

    mockInboxModel = function (dto: any) {
      return {
        ...dto,
        save: jest.fn().mockImplementation(function () {
          return Promise.resolve(this);
        }),
      };
    };
    mockInboxModel.findOne = jest.fn();

    mockExceptionModel = function (dto: any) {
      return {
        ...dto,
        save: jest.fn().mockResolvedValue({ ...dto, _id: 'exc123' }),
      };
    };
    mockExceptionModel.find = jest.fn();
    mockExceptionModel.findById = jest.fn();

    mockSettlementModel = function (dto: any) {
      return {
        ...dto,
        save: jest.fn().mockResolvedValue({ ...dto, _id: 'stmt123' }),
      };
    };
    mockSettlementModel.findOne = jest.fn();
    mockSettlementModel.find = jest.fn();

    createdOrders = [];
    mockOrderModel = function (dto: any) {
      const doc: any = {
        ...dto,
        save: jest
          .fn()
          .mockImplementation(() =>
            Promise.resolve({ ...doc, _id: 'order123' }),
          ),
      };
      createdOrders.push(doc);
      return doc;
    };
    mockOrderModel.findOneAndUpdate = jest.fn();
    mockOrderModel.updateOne = jest.fn();
    mockOrderModel.findOne = jest.fn();
    mockOrderModel.find = jest.fn();

    mockProductsService = {
      findById: jest.fn(),
    };
    mockOrderInventory = {
      deductOrderStock: jest.fn().mockResolvedValue([]),
      restoreOrderStock: jest.fn().mockResolvedValue(undefined),
    };
    mockConnection = {
      transaction: jest.fn((work: (s: any) => Promise<unknown>) =>
        work(fakeSession),
      ),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SalesChannelsService,
        {
          provide: getModelToken(ChannelAccount.name),
          useValue: mockAccountModel,
        },
        {
          provide: getModelToken(ChannelSkuMapping.name),
          useValue: mockMappingModel,
        },
        {
          provide: getModelToken(ChannelWebhookInbox.name),
          useValue: mockInboxModel,
        },
        {
          provide: getModelToken(ChannelException.name),
          useValue: mockExceptionModel,
        },
        {
          provide: getModelToken(ChannelSettlement.name),
          useValue: mockSettlementModel,
        },
        { provide: getModelToken(Order.name), useValue: mockOrderModel },
        { provide: ProductsService, useValue: mockProductsService },
        { provide: OrderInventoryService, useValue: mockOrderInventory },
        { provide: getConnectionToken(), useValue: mockConnection },
      ],
    }).compile();

    service = module.get<SalesChannelsService>(SalesChannelsService);
  });

  describe('1. Channel Account Connection & Discovery (CHN-01)', () => {
    it('should connect a TikTok Shop channel account and encrypt secret/tokens', async () => {
      mockAccountModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });

      const res = await service.connectAccount({
        provider: ChannelProvider.TIKTOK_SHOP,
        shopId: 'tts_shop_vn_01',
        shopName: 'Trường Thành TikTok Shop Official',
        appSecret: 'secret_app_key_123',
        accessToken: 'access_token_tts_abc',
      });

      expect(res.shopName).toBe('Trường Thành TikTok Shop Official');
      expect(res.status).toBe(ChannelStatus.ACTIVE);
      expect(res.encryptedAppSecret).toBeDefined();
      expect(res.encryptedAccessToken).toBeDefined();
    });
  });

  describe('2. SKU Mapping & Sellable Stock Calculation (CHN-02)', () => {
    it('should calculate sellable stock considering pack multiplier', async () => {
      mockProductsService.findById.mockResolvedValue({
        _id: 'prod123',
        stock: 55, // 55 individual pens
      });

      // 1 box = 10 pens
      const sellableBoxes = await service.calculateSellableStock('prod123', 10);
      expect(sellableBoxes).toBe(5); // Math.floor(55 / 10) = 5 boxes

      // 1 box = 1 pen
      const sellableSingles = await service.calculateSellableStock(
        'prod123',
        1,
      );
      expect(sellableSingles).toBe(55);
    });

    it('should create SKU mapping and push initial sellable stock', async () => {
      mockProductsService.findById.mockResolvedValue({
        _id: 'prod123',
        sku: 'TL-027',
        stock: 100,
      });
      mockMappingModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });

      const res = await service.createSkuMapping({
        provider: ChannelProvider.TIKTOK_SHOP,
        shopId: 'tts_shop_vn_01',
        externalSkuId: 'ext_sku_999',
        externalProductId: 'ext_prod_888',
        externalSkuName: 'Hộp 20 Bút Bi TL-027',
        productId: '6b05606010010e99466479f0',
        sku: 'TL-027',
        packMultiplier: 20,
      });

      expect(res.externalSkuId).toBe('ext_sku_999');
      expect(res.packMultiplier).toBe(20);
      expect(res.lastStockPushed).toBe(5); // 100 / 20 = 5 packs
      expect(res.syncStatus).toBe(MappingSyncStatus.SYNCED);
    });
  });

  describe('3. Webhook Inbox, Signature & External Order Import (CHN-03)', () => {
    it('should verify valid HMAC-SHA256 signature', () => {
      const rawBody = JSON.stringify({ event: 'test', timestamp: 12345 });
      const secret = 'my_test_secret';
      const validSignature = crypto
        .createHmac('sha256', secret)
        .update(rawBody)
        .digest('hex');

      const isOk = service.verifySignature(rawBody, validSignature, secret);
      expect(isOk).toBe(true);

      const isInvalid = service.verifySignature(rawBody, 'invalid_sig', secret);
      expect(isInvalid).toBe(false);
    });

    it('should handle webhook idempotency and reject duplicate eventId before ACK', async () => {
      mockInboxModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ eventId: 'evt_dup_123' }),
      });

      const res = await service.processWebhook({
        eventId: 'evt_dup_123',
        provider: ChannelProvider.TIKTOK_SHOP,
        shopId: 'tts_01',
        eventType: 'ORDER_CREATED',
        payload: { orderId: 'ord_123' },
      });

      expect(res.status).toBe('DUPLICATE');
    });

    it('should import external order and create internal Order with OrderSource.TIKTOK_SHOP', async () => {
      mockInboxModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });
      mockOrderModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });

      mockMappingModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          productId: 'prod123',
          packMultiplier: 1,
          sku: 'TL-027',
        }),
      });

      mockProductsService.findById.mockResolvedValue({
        _id: 'prod123',
        name: 'Bút Bi Thiên Long TL-027',
        sku: 'TL-027',
        stock: 50,
        price: 5000,
      });

      const res = await service.processWebhook({
        eventId: 'evt_order_1001',
        provider: ChannelProvider.TIKTOK_SHOP,
        shopId: 'tts_01',
        eventType: 'ORDER_CREATED',
        payload: {
          orderId: 'TTS_ORDER_9988',
          items: [
            {
              externalSkuId: 'ext_sku_01',
              quantity: 2,
              price: 5000,
            },
          ],
          subtotal: 10000,
          totalAmount: 10000,
          recipientName: 'Nguyễn Văn A',
        },
      });

      expect(res.status).toBe('PROCESSED');
      expect(res.orderId).toBeDefined();
    });

    it('should quarantine order into exception queue when SKU is unknown', async () => {
      mockInboxModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });
      mockOrderModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });

      // No mapping found
      mockMappingModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });

      const res = await service.processWebhook({
        eventId: 'evt_order_1002',
        provider: ChannelProvider.TIKTOK_SHOP,
        shopId: 'tts_01',
        eventType: 'ORDER_CREATED',
        payload: {
          orderId: 'TTS_ORDER_UNKNOWN_SKU',
          items: [{ externalSkuId: 'non_existent_sku', quantity: 1 }],
        },
      });

      expect(res.status).toBe('EXCEPTION_QUARANTINED');
      expect(res.message).toContain('chưa được ánh xạ');
    });
  });

  describe('4. Settlement Reconciliation & Discrepancy Detection (CHN-04)', () => {
    it('should reconcile settlement against matching internal channel orders', async () => {
      mockOrderModel.find.mockReturnValue({
        exec: jest
          .fn()
          .mockResolvedValue([{ total: 10000000 }, { total: 15000000 }]),
      });

      mockSettlementModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });

      const res = await service.reconcileSettlement({
        settlementId: 'stmt_tts_01',
        provider: ChannelProvider.TIKTOK_SHOP,
        shopId: 'tts_01',
        periodStart: '2026-11-01',
        periodEnd: '2026-11-15',
        grossSalesVnd: 26000000,
        platformFeesVnd: 1000000,
        netSettlementVnd: 25000000, // matches 10m + 15m = 25m
      });

      expect(res.settlementId).toBe('stmt_tts_01');
      expect(res.internalAttributedSalesVnd).toBe(25000000);
      expect(res.discrepancyVnd).toBe(0);
      expect(res.status).toBe(SettlementStatus.RECONCILED);
    });

    it('should flag status as DISCREPANCY if net settlement does not match orders', async () => {
      mockOrderModel.find.mockReturnValue({
        exec: jest.fn().mockResolvedValue([{ total: 20000000 }]),
      });

      mockSettlementModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });

      const res = await service.reconcileSettlement({
        settlementId: 'stmt_tts_02',
        provider: ChannelProvider.TIKTOK_SHOP,
        shopId: 'tts_01',
        periodStart: '2026-11-01',
        periodEnd: '2026-11-15',
        grossSalesVnd: 25000000,
        platformFeesVnd: 1000000,
        netSettlementVnd: 24000000, // 24m vs 20m internal orders -> 4m discrepancy
      });

      expect(res.discrepancyVnd).toBe(4000000);
      expect(res.status).toBe(SettlementStatus.DISCREPANCY);
    });
  });

  describe('CHN-STK-01: đơn sàn trừ/hoàn tồn trong transaction', () => {
    const created = (payload: Record<string, unknown> = {}) => ({
      eventId: `evt_${Math.random()}`,
      provider: ChannelProvider.TIKTOK_SHOP,
      shopId: 'tts_01',
      eventType: 'ORDER_CREATED',
      payload: {
        orderId: 'TTS_1',
        items: [{ externalSkuId: 'ext_1', quantity: 2, price: 9000 }],
        subtotal: 18000,
        totalAmount: 18000,
        recipientName: 'Nguyễn Văn A',
        ...payload,
      },
    });
    const productId = new mongoose.Types.ObjectId();

    beforeEach(() => {
      mockInboxModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });
      mockOrderModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });
      mockMappingModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          productId,
          packMultiplier: 3, // 1 gói sàn = 3 cái
          sku: 'TL-027',
        }),
      });
      mockProductsService.findById.mockResolvedValue({
        _id: productId,
        name: 'Bút Bi TL-027',
        sku: 'TL-027',
        stock: 50,
        price: 3500,
      });
    });

    it('dữ liệu đơn sàn hợp lệ theo OrderSchema thật (orderCode, item.name, phone, địa chỉ chuỗi)', async () => {
      const res = await service.processWebhook(created());
      expect(res.status).toBe('PROCESSED');
      const order = createdOrders[0];
      const { save: _save, ...data } = order;
      const Model = mongoose.model(
        `OrderValidation_${Date.now()}`,
        OrderSchema,
      );
      expect(new Model(data).validateSync()).toBeUndefined();
      expect(order.orderCode).toBe('TTS-TTS_1');
      expect(order.paymentMethod).toBe(PaymentMethod.EWALLET);
      expect(order.phone).toBe('KHÔNG CUNG CẤP');
      expect(order.items[0]).toEqual(
        expect.objectContaining({
          quantity: 6,
          price: 3000,
          name: 'Bút Bi TL-027',
        }),
      );
      expect(order.inventoryDeductedAt).toBeInstanceOf(Date);
    });

    it('trừ tồn đúng số lượng đơn vị nội bộ, cùng session với đơn', async () => {
      await service.processWebhook(created());
      expect(mockConnection.transaction).toHaveBeenCalledTimes(1);
      expect(createdOrders[0].save).toHaveBeenCalledWith({
        session: fakeSession,
      });
      expect(mockOrderInventory.deductOrderStock).toHaveBeenCalledWith(
        [{ product: String(productId), quantity: 6 }],
        fakeSession,
        'TTS-TTS_1',
      );
    });

    it('hết hàng lúc trừ (bán đồng thời) → cách ly, không báo PROCESSED', async () => {
      mockOrderInventory.deductOrderStock.mockRejectedValueOnce(
        new BadRequestException('Không đủ tồn'),
      );
      const res = await service.processWebhook(created());
      expect(res.status).toBe('EXCEPTION_QUARANTINED');
    });

    it('nhập trùng đồng thời (E11000 orderCode) → DUPLICATE', async () => {
      mockConnection.transaction.mockRejectedValueOnce(
        Object.assign(new Error('E11000 duplicate key'), { code: 11000 }),
      );
      const res = await service.processWebhook(created());
      expect(res.status).toBe('DUPLICATE');
    });

    it('production không có replica set → 503, không chạy không-transaction', async () => {
      const env = process.env.NODE_ENV;
      process.env.NODE_ENV = 'production';
      mockConnection.transaction.mockRejectedValueOnce(
        new Error(
          'Transaction numbers are only allowed on a replica set member or mongos',
        ),
      );
      try {
        await expect(service.processWebhook(created())).rejects.toThrow(
          /replica set/,
        );
        expect(mockOrderInventory.deductOrderStock).not.toHaveBeenCalled();
      } finally {
        process.env.NODE_ENV = env;
      }
    });

    const cancelEvent = {
      eventId: 'evt_cancel',
      provider: ChannelProvider.TIKTOK_SHOP,
      shopId: 'tts_01',
      eventType: 'ORDER_CANCELLED',
      payload: { orderId: 'TTS_1' },
    };
    const existing = (extra: Record<string, unknown>) => ({
      _id: 'o1',
      orderCode: 'TTS-TTS_1',
      orderStatus: OrderStatus.CONFIRMED,
      items: [{ product: productId, quantity: 6 }],
      ...extra,
    });

    it('hủy đơn đã trừ tồn → hoàn tồn GOOD một lần, cùng session', async () => {
      mockOrderModel.findOneAndUpdate.mockReturnValue({
        exec: jest
          .fn()
          .mockResolvedValue(existing({ inventoryDeductedAt: new Date() })),
      });
      mockOrderModel.updateOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
      });
      await service.processWebhook(cancelEvent);
      expect(mockOrderModel.findOneAndUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          orderStatus: { $ne: OrderStatus.CANCELLED },
        }),
        { $set: { orderStatus: OrderStatus.CANCELLED } },
        expect.objectContaining({ session: fakeSession }),
      );
      expect(mockOrderInventory.restoreOrderStock).toHaveBeenCalledWith(
        [{ product: productId, quantity: 6, condition: 'GOOD' }],
        'CANCEL:TTS-TTS_1',
        'o1',
        fakeSession,
      );
    });

    it('đơn sàn cũ chưa từng trừ tồn → hủy KHÔNG cộng tồn', async () => {
      mockOrderModel.findOneAndUpdate.mockReturnValue({
        exec: jest.fn().mockResolvedValue(existing({})),
      });
      await service.processWebhook(cancelEvent);
      expect(mockOrderModel.updateOne).not.toHaveBeenCalled();
      expect(mockOrderInventory.restoreOrderStock).not.toHaveBeenCalled();
    });

    it('đã hoàn tồn trước đó hoặc đã hủy → không hoàn lần 2', async () => {
      mockOrderModel.findOneAndUpdate.mockReturnValueOnce({
        exec: jest
          .fn()
          .mockResolvedValue(existing({ inventoryDeductedAt: new Date() })),
      });
      mockOrderModel.updateOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ modifiedCount: 0 }),
      });
      await service.processWebhook(cancelEvent);
      mockOrderModel.findOneAndUpdate.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(null),
      });
      await service.processWebhook({ ...cancelEvent, eventId: 'evt_cancel_2' });
      expect(mockOrderInventory.restoreOrderStock).not.toHaveBeenCalled();
    });
  });
});
