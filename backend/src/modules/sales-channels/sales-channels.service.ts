import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import * as crypto from 'crypto';
import { encryptSecret } from '../../common/security/secret-cipher';

const SALES_CHANNELS_DEV_SECRET = 'truongthanh_channel_secret_2026';
import {
  ChannelAccount,
  ChannelAccountDocument,
  ChannelStatus,
} from './schemas/channel-account.schema';
import {
  ChannelSkuMapping,
  ChannelSkuMappingDocument,
  MappingSyncStatus,
} from './schemas/channel-sku-mapping.schema';
import {
  ChannelWebhookInbox,
  ChannelWebhookInboxDocument,
  WebhookProcessingStatus,
} from './schemas/channel-webhook-inbox.schema';
import {
  ChannelException,
  ChannelExceptionDocument,
  ChannelExceptionType,
} from './schemas/channel-exception.schema';
import {
  ChannelSettlement,
  ChannelSettlementDocument,
  SettlementStatus,
} from './schemas/channel-settlement.schema';
import {
  ConnectChannelAccountDto,
  CreateSkuMappingDto,
  ProcessWebhookDto,
  RecordSettlementDto,
} from './dto/channel.dto';
import { ProductsService } from '../products/products.service';
import { Order, OrderDocument } from '../orders/schemas/order.schema';
import { OrderInventoryService } from '../orders/services/order-inventory.service';
import {
  isTransactionUnsupportedError,
  rethrowIfWriteConflict,
} from '../../common/utils/transaction.util';
import {
  OrderStatus,
  PaymentStatus,
  PaymentMethod,
  OrderSource,
} from '../../common/enums';
import { roundVnd } from '../../common/utils/money.util';

@Injectable()
export class SalesChannelsService {
  constructor(
    @InjectModel(ChannelAccount.name)
    private accountModel: Model<ChannelAccountDocument>,
    @InjectModel(ChannelSkuMapping.name)
    private mappingModel: Model<ChannelSkuMappingDocument>,
    @InjectModel(ChannelWebhookInbox.name)
    private inboxModel: Model<ChannelWebhookInboxDocument>,
    @InjectModel(ChannelException.name)
    private exceptionModel: Model<ChannelExceptionDocument>,
    @InjectModel(ChannelSettlement.name)
    private settlementModel: Model<ChannelSettlementDocument>,
    @InjectModel(Order.name)
    private orderModel: Model<OrderDocument>,
    private productsService: ProductsService,
    private readonly orderInventoryService: OrderInventoryService,
    @InjectConnection() private readonly connection: Connection,
  ) {}

  private readonly logger = new Logger(SalesChannelsService.name);

  /**
   * CHN-STK-01: đơn sàn + tồn kho phải ghi cùng nhau. Production bắt buộc transaction
   * (NEW-012, fail-closed); môi trường dev không có replica set chạy không session,
   * khi đó deductOrderStock tự bồi hoàn các dòng đã trừ nếu dòng sau lỗi.
   */
  private async withStockTransaction<T>(
    operation: string,
    work: (session?: ClientSession) => Promise<T>,
  ): Promise<T> {
    try {
      return await this.connection.transaction((session) => work(session));
    } catch (error) {
      if (isTransactionUnsupportedError(error)) {
        if (process.env.NODE_ENV === 'production') {
          throw new ServiceUnavailableException(
            `${operation} yêu cầu MongoDB replica set để bảo đảm toàn vẹn tồn kho`,
          );
        }
        this.logger.warn(
          `${operation}: MongoDB không hỗ trợ transaction, chạy không session (chỉ dev)`,
        );
        return work(undefined);
      }
      rethrowIfWriteConflict(error, operation);
      throw error;
    }
  }

  /**
   * SEC-CHN-01: AES-256-GCM, IV ngẫu nhiên (common/security/secret-cipher.ts).
   * Production bắt buộc ENCRYPTION_SECRET; secret dưới đây chỉ dùng ngoài production
   * và để giải mã token định dạng cũ đã lưu (decryptSecret với
   * `{ fallbackSecret: <hằng DEV_SECRET>, ivSeed: 'truongthanh_channel_iv_seed' }`).
   */
  private encryptToken(token?: string): string | undefined {
    return encryptSecret(token, SALES_CHANNELS_DEV_SECRET);
  }

  // --- 1. CHANNEL ACCOUNT DISCOVERY & CONNECTION (CHN-01) ---
  async connectAccount(dto: ConnectChannelAccountDto): Promise<ChannelAccount> {
    let account = await this.accountModel
      .findOne({ provider: dto.provider, shopId: dto.shopId })
      .exec();

    if (account) {
      account.shopName = dto.shopName;
      account.status = ChannelStatus.ACTIVE;
      account.lastSyncedAt = new Date();
      if (
        dto.authorizedWarehouseId &&
        Types.ObjectId.isValid(dto.authorizedWarehouseId)
      ) {
        account.authorizedWarehouseId = new Types.ObjectId(
          dto.authorizedWarehouseId,
        );
      }
      if (dto.appKey) account.appKey = dto.appKey;
      if (dto.appSecret) {
        account.encryptedAppSecret = this.encryptToken(dto.appSecret);
      }
      if (dto.accessToken) {
        account.encryptedAccessToken = this.encryptToken(dto.accessToken);
      }
      return account.save();
    }

    account = new this.accountModel({
      provider: dto.provider,
      shopId: dto.shopId,
      shopName: dto.shopName,
      status: ChannelStatus.ACTIVE,
      authorizedWarehouseId:
        dto.authorizedWarehouseId &&
        Types.ObjectId.isValid(dto.authorizedWarehouseId)
          ? new Types.ObjectId(dto.authorizedWarehouseId)
          : undefined,
      appKey: dto.appKey,
      encryptedAppSecret: this.encryptToken(dto.appSecret),
      encryptedAccessToken: this.encryptToken(dto.accessToken),
      lastSyncedAt: new Date(),
      isArchived: false,
    });

    return account.save();
  }

  async getAccounts(): Promise<ChannelAccount[]> {
    return this.accountModel
      .find({ isArchived: false })
      .sort({ createdAt: -1 })
      .exec();
  }

  async disconnectAccount(id: string): Promise<ChannelAccount> {
    const account = await this.accountModel.findById(id).exec();
    if (!account) {
      throw new NotFoundException('Không tìm thấy tài khoản kênh bán hàng');
    }
    account.status = ChannelStatus.DISCONNECTED;
    account.encryptedAccessToken = undefined;
    return account.save();
  }

  // --- 2. SKU MAPPING & INVENTORY CALCULATION (CHN-02) ---
  async createSkuMapping(dto: CreateSkuMappingDto): Promise<ChannelSkuMapping> {
    const product = await this.productsService.findById(dto.productId);
    if (!product) {
      throw new NotFoundException('Không tìm thấy sản phẩm nội bộ để ánh xạ');
    }

    const existing = await this.mappingModel
      .findOne({
        provider: dto.provider,
        shopId: dto.shopId,
        externalSkuId: dto.externalSkuId,
      })
      .exec();

    if (existing) {
      throw new ConflictException(
        `External SKU ID ${dto.externalSkuId} đã được ánh xạ với sản phẩm nội bộ khác`,
      );
    }

    const mapping = new this.mappingModel({
      provider: dto.provider,
      shopId: dto.shopId,
      externalSkuId: dto.externalSkuId,
      externalProductId: dto.externalProductId,
      externalSkuName: dto.externalSkuName,
      productId: new Types.ObjectId(dto.productId),
      sku: dto.sku || product.sku,
      packMultiplier: dto.packMultiplier || 1,
      syncStatus: MappingSyncStatus.SYNCED,
      lastStockPushed: Math.max(
        0,
        Math.floor((product.stock || 0) / (dto.packMultiplier || 1)),
      ),
      lastPushedAt: new Date(),
      isArchived: false,
    });

    return mapping.save();
  }

  async getSkuMappings(query?: {
    provider?: string;
    shopId?: string;
  }): Promise<ChannelSkuMapping[]> {
    const filter: any = { isArchived: false };
    if (query?.provider) filter.provider = query.provider;
    if (query?.shopId) filter.shopId = query.shopId;
    return this.mappingModel
      .find(filter)
      .populate('productId', 'name sku price discountPrice stock images')
      .sort({ createdAt: -1 })
      .exec();
  }

  // Calculate Authoritative Sellable Stock (CHN-02)
  async calculateSellableStock(
    productId: string,
    packMultiplier = 1,
  ): Promise<number> {
    const product = await this.productsService.findById(productId);
    if (!product) return 0;
    const rawStock = product.stock || 0;
    const multiplier = packMultiplier > 0 ? packMultiplier : 1;
    return Math.max(0, Math.floor(rawStock / multiplier));
  }

  // Sync Inventory for All Mappings (Compare-and-set outbox push)
  async syncInventory(
    shopId?: string,
  ): Promise<{ syncedCount: number; timestamp: Date }> {
    const filter: any = { isArchived: false };
    if (shopId) filter.shopId = shopId;

    const mappings = await this.mappingModel.find(filter).exec();
    let syncedCount = 0;

    for (const m of mappings) {
      const sellable = await this.calculateSellableStock(
        String(m.productId),
        m.packMultiplier,
      );
      m.lastStockPushed = sellable;
      m.lastPushedAt = new Date();
      m.syncStatus = MappingSyncStatus.SYNCED;
      await m.save();
      syncedCount++;
    }

    return { syncedCount, timestamp: new Date() };
  }

  // --- 3. WEBHOOK INBOX & ORDER IMPORT (CHN-03) ---
  // SEC-02: secret bắt buộc truyền vào (từ SALES_CHANNEL_WEBHOOK_SECRET), không có giá trị mặc định
  verifySignature(
    rawBody: string,
    signature: string,
    secretKey: string,
  ): boolean {
    if (!rawBody || !signature || !secretKey) return false;
    const computed = crypto
      .createHmac('sha256', secretKey)
      .update(rawBody)
      .digest('hex');

    try {
      return crypto.timingSafeEqual(
        Buffer.from(signature, 'utf8'),
        Buffer.from(computed, 'utf8'),
      );
    } catch {
      return false;
    }
  }

  async processWebhook(dto: ProcessWebhookDto): Promise<{
    status: string;
    orderId?: string;
    exceptionId?: string;
    message?: string;
  }> {
    // Deduplication check before acknowledging (Idempotency invariant)
    const existingInbox = await this.inboxModel
      .findOne({ provider: dto.provider, eventId: dto.eventId })
      .exec();

    if (existingInbox) {
      return {
        status: 'DUPLICATE',
        message: 'Sự kiện webhook đã được tiếp nhận và xử lý trước đó',
      };
    }

    const inbox = new this.inboxModel({
      eventId: dto.eventId,
      provider: dto.provider,
      shopId: dto.shopId,
      eventType: dto.eventType,
      payload: dto.payload,
      signature: dto.signature || 'verified',
      status: WebhookProcessingStatus.PENDING,
    });
    await inbox.save();

    // ORDER_CREATED Processing
    if (dto.eventType === 'ORDER_CREATED') {
      const externalOrderId = dto.payload.orderId || dto.payload.id;
      if (!externalOrderId) {
        throw new BadRequestException('Webhook ORDER_CREATED thiếu orderId');
      }

      // Check duplicate order import
      const existingOrder = await this.orderModel
        .findOne({ externalOrderId, externalChannel: dto.provider })
        .exec();

      if (existingOrder) {
        inbox.status = WebhookProcessingStatus.DUPLICATE;
        await inbox.save();
        return {
          status: 'DUPLICATE',
          orderId: String(existingOrder._id),
          message: 'Đơn hàng sàn đã được tạo trước đó',
        };
      }

      const items = dto.payload.items || [];
      const orderItems: Array<{
        product: Types.ObjectId;
        name: string;
        price: number;
        quantity: number;
      }> = [];

      for (const item of items) {
        const externalSkuId = item.externalSkuId || item.skuId;
        const mapping = await this.mappingModel
          .findOne({
            provider: dto.provider,
            shopId: dto.shopId,
            externalSkuId,
          })
          .exec();

        if (!mapping) {
          // Unknown SKU -> Quarantine into Exception Queue (CHN-02, CHN-03)
          const exception = new this.exceptionModel({
            provider: dto.provider,
            shopId: dto.shopId,
            externalOrderId,
            externalSkuId,
            exceptionType: ChannelExceptionType.UNKNOWN_SKU,
            message: `External SKU ${externalSkuId} chưa được ánh xạ trong kho nội bộ`,
            payload: item,
            resolved: false,
          });
          await exception.save();

          inbox.status = WebhookProcessingStatus.FAILED;
          inbox.errorMessage = `Unknown SKU: ${externalSkuId}`;
          await inbox.save();

          return {
            status: 'EXCEPTION_QUARANTINED',
            exceptionId: String(exception._id),
            message: `Đơn hàng bị cách ly: SKU sàn ${externalSkuId} chưa được ánh xạ`,
          };
        }

        const product = await this.productsService.findById(
          String(mapping.productId),
        );
        const requiredQuantity =
          (item.quantity || 1) * (mapping.packMultiplier || 1);

        if (!product || (product.stock || 0) < requiredQuantity) {
          const exception = new this.exceptionModel({
            provider: dto.provider,
            shopId: dto.shopId,
            externalOrderId,
            externalSkuId,
            exceptionType: ChannelExceptionType.INSUFFICIENT_STOCK,
            message: `Không đủ tồn kho nội bộ cho sản phẩm ${product?.name || mapping.sku}. Yêu cầu: ${requiredQuantity}, Còn lại: ${product?.stock || 0}`,
            payload: {
              item,
              currentStock: product?.stock || 0,
              requiredQuantity,
            },
            resolved: false,
          });
          await exception.save();

          inbox.status = WebhookProcessingStatus.FAILED;
          inbox.errorMessage = 'Insufficient stock';
          await inbox.save();

          return {
            status: 'EXCEPTION_QUARANTINED',
            exceptionId: String(exception._id),
            message: `Đơn hàng bị cách ly: Tồn kho nội bộ không đủ đáp ứng`,
          };
        }

        // CHN-STK-01: khớp schema OrderItem (name/price/quantity bắt buộc). quantity theo
        // đơn vị nội bộ (đã nhân packMultiplier) nên đơn giá cũng quy về đơn vị nội bộ.
        const packMultiplier = mapping.packMultiplier || 1;
        orderItems.push({
          product: mapping.productId,
          name: product.name,
          price: item.price
            ? roundVnd(Number(item.price) / packMultiplier)
            : product.price,
          quantity: requiredQuantity,
        });
      }

      // Create Internal Core Order
      // CHN-STK-01: orderCode là trường bắt buộc + unique của Order (trước đây ghi nhầm
      // `orderNumber` → mọi đơn sàn bị từ chối khi lưu). Unique orderCode cũng chặn
      // nhập trùng đồng thời cùng một đơn sàn.
      const orderCode = `TTS-${externalOrderId}`;
      const newOrder = new this.orderModel({
        orderCode,
        orderSource: OrderSource.TIKTOK_SHOP,
        externalOrderId,
        externalChannel: dto.provider,
        items: orderItems,
        subtotal: dto.payload.subtotal || dto.payload.totalAmount || 0,
        shippingFee: dto.payload.shippingFee || 0,
        discount: dto.payload.platformDiscount || 0,
        total: dto.payload.totalAmount || dto.payload.subtotal || 0,
        orderStatus: OrderStatus.CONFIRMED,
        paymentStatus: PaymentStatus.PAID,
        // Khách đã trả qua sàn; KHÔNG để mặc định COD (đối soát COD sẽ chờ tiền từ hãng vận chuyển)
        paymentMethod: PaymentMethod.EWALLET,
        paidAt: new Date(),
        customerName: dto.payload.recipientName || 'Khách hàng TikTok Shop',
        // Không bịa số điện thoại: sàn che SĐT người nhận thì ghi rõ không cung cấp
        phone: dto.payload.recipientPhone || 'KHÔNG CUNG CẤP',
        shippingAddress:
          dto.payload.shippingAddress || 'Giao qua TikTok Shop Logistics',
      });

      // CHN-STK-01: tạo đơn và trừ tồn (kèm sổ kho SALE) trong cùng transaction.
      // Kiểm tra tồn ở trên chỉ để cách ly sớm; deductStock là chốt chặn nguyên tử.
      let savedOrder: OrderDocument;
      try {
        savedOrder = await this.withStockTransaction(
          'Đồng bộ đơn sàn',
          async (session) => {
            newOrder.inventoryDeductedAt = new Date();
            const created = await newOrder.save({ session });
            await this.orderInventoryService.deductOrderStock(
              orderItems.map((it) => ({
                product: String(it.product),
                quantity: it.quantity,
              })),
              session,
              orderCode,
            );
            return created;
          },
        );
      } catch (error) {
        if ((error as { code?: number })?.code === 11000) {
          // Cùng đơn sàn được nhập đồng thời bởi sự kiện khác: transaction đã hủy, không trừ tồn lần 2
          inbox.status = WebhookProcessingStatus.DUPLICATE;
          await inbox.save();
          return {
            status: 'DUPLICATE',
            message: 'Đơn hàng sàn đã được tạo trước đó',
          };
        }
        if (!(error instanceof BadRequestException)) throw error;
        // Hết hàng do bán đồng thời: transaction đã hủy, không có đơn/không trừ tồn
        const exception = new this.exceptionModel({
          provider: dto.provider,
          shopId: dto.shopId,
          externalOrderId,
          exceptionType: ChannelExceptionType.INSUFFICIENT_STOCK,
          message: `Không trừ được tồn kho khi tạo đơn sàn: ${error.message}`,
          payload: { items: dto.payload.items || [] },
          resolved: false,
        });
        await exception.save();
        inbox.status = WebhookProcessingStatus.FAILED;
        inbox.errorMessage = 'Insufficient stock';
        await inbox.save();
        return {
          status: 'EXCEPTION_QUARANTINED',
          exceptionId: String(exception._id),
          message: `Đơn hàng bị cách ly: Tồn kho nội bộ không đủ đáp ứng`,
        };
      }

      inbox.status = WebhookProcessingStatus.PROCESSED;
      inbox.processedAt = new Date();
      await inbox.save();

      return {
        status: 'PROCESSED',
        orderId: String(savedOrder._id),
        message:
          'Đơn hàng sàn TikTok Shop đã được đồng bộ vào hệ thống thành công',
      };
    }

    // ORDER_CANCELLED Processing
    if (dto.eventType === 'ORDER_CANCELLED') {
      const externalOrderId = dto.payload.orderId || dto.payload.id;
      // CHN-STK-01: hủy + hoàn tồn trong cùng transaction; chỉ hoàn khi đơn đã thật sự
      // trừ tồn (inventoryDeductedAt) và chưa hoàn (inventoryRestoredAt) → idempotent.
      await this.withStockTransaction('Hủy đơn sàn', async (session) => {
        const before = await this.orderModel
          .findOneAndUpdate(
            {
              externalOrderId,
              externalChannel: dto.provider,
              orderStatus: { $ne: OrderStatus.CANCELLED },
            },
            { $set: { orderStatus: OrderStatus.CANCELLED } },
            { new: false, session },
          )
          .exec();
        if (!before) return;
        if (!before.inventoryDeductedAt) {
          this.logger.warn(
            `Đơn sàn ${before.orderCode} chưa từng trừ tồn (tạo trước CHN-STK-01): không hoàn tồn khi hủy`,
          );
          return;
        }
        const marked = await this.orderModel
          .updateOne(
            { _id: before._id, inventoryRestoredAt: { $exists: false } },
            { $set: { inventoryRestoredAt: new Date() } },
            { session },
          )
          .exec();
        if (marked.modifiedCount !== 1) return;
        // Hủy từ sàn trước khi giao: hàng chưa rời kho → hoàn tồn bán (GOOD)
        await this.orderInventoryService.restoreOrderStock(
          (before.items || []).map((it) => ({
            product: it.product,
            quantity: it.quantity,
            condition: 'GOOD',
          })),
          `CANCEL:${before.orderCode}`,
          String(before._id),
          session,
        );
      });

      inbox.status = WebhookProcessingStatus.PROCESSED;
      inbox.processedAt = new Date();
      await inbox.save();

      return {
        status: 'PROCESSED',
        message: 'Đã hủy đơn hàng sàn và bảo toàn số liệu',
      };
    }

    inbox.status = WebhookProcessingStatus.PROCESSED;
    inbox.processedAt = new Date();
    await inbox.save();

    return { status: 'PROCESSED', message: 'Sự kiện webhook được ghi nhận' };
  }

  // --- 4. RECONCILIATION & SETTLEMENTS (CHN-04) ---
  async reconcileSettlement(
    dto: RecordSettlementDto,
  ): Promise<ChannelSettlement> {
    const periodStart = new Date(dto.periodStart);
    const periodEnd = new Date(dto.periodEnd);
    periodEnd.setUTCHours(23, 59, 59, 999);

    // Sum matching internal channel orders
    const orders = await this.orderModel
      .find({
        externalChannel: dto.provider,
        createdAt: { $gte: periodStart, $lte: periodEnd },
        orderStatus: { $nin: [OrderStatus.CANCELLED] },
      })
      .exec();

    const internalAttributedSalesVnd = orders.reduce(
      (sum, o) => sum + (o.total || 0),
      0,
    );

    const discrepancyVnd = Math.abs(
      dto.netSettlementVnd - internalAttributedSalesVnd,
    );
    const status =
      discrepancyVnd === 0
        ? SettlementStatus.RECONCILED
        : SettlementStatus.DISCREPANCY;

    let settlement = await this.settlementModel
      .findOne({ settlementId: dto.settlementId })
      .exec();

    if (settlement) {
      settlement.grossSalesVnd = dto.grossSalesVnd;
      settlement.platformFeesVnd = dto.platformFeesVnd;
      settlement.commissionFeesVnd = dto.commissionFeesVnd || 0;
      settlement.shippingFeesVnd = dto.shippingFeesVnd || 0;
      settlement.netSettlementVnd = dto.netSettlementVnd;
      settlement.internalAttributedSalesVnd = internalAttributedSalesVnd;
      settlement.discrepancyVnd = discrepancyVnd;
      settlement.status = status;
      settlement.reconciledAt = new Date();
      return settlement.save();
    }

    settlement = new this.settlementModel({
      settlementId: dto.settlementId,
      provider: dto.provider,
      shopId: dto.shopId,
      periodStart,
      periodEnd,
      grossSalesVnd: dto.grossSalesVnd,
      platformFeesVnd: dto.platformFeesVnd,
      commissionFeesVnd: dto.commissionFeesVnd || 0,
      shippingFeesVnd: dto.shippingFeesVnd || 0,
      netSettlementVnd: dto.netSettlementVnd,
      internalAttributedSalesVnd,
      discrepancyVnd,
      status,
      reconciledAt: new Date(),
    });

    return settlement.save();
  }

  async getSettlements(): Promise<ChannelSettlement[]> {
    return this.settlementModel.find().sort({ periodEnd: -1 }).exec();
  }

  // --- 5. EXCEPTION HANDLING QUEUE ---
  async getExceptions(resolved = false): Promise<ChannelException[]> {
    return this.exceptionModel
      .find({ resolved })
      .sort({ createdAt: -1 })
      .exec();
  }

  async resolveException(
    id: string,
    notes?: string,
    userId?: string,
  ): Promise<ChannelException> {
    const exc = await this.exceptionModel.findById(id).exec();
    if (!exc) {
      throw new NotFoundException('Không tìm thấy ngoại lệ cần giải quyết');
    }
    exc.resolved = true;
    exc.resolutionNotes = notes;
    exc.resolvedAt = new Date();
    if (userId && Types.ObjectId.isValid(userId)) {
      exc.resolvedBy = new Types.ObjectId(userId);
    }
    return exc.save();
  }
}
