import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  ServiceUnavailableException,
  Logger,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import { createHash, timingSafeEqual } from 'crypto';
import { Order, OrderDocument } from '../schemas/order.schema';
import { UpdateOrderStatusDto, CancelOrderDto } from '../dto/order.dto';
import {
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  RefundStatus,
  StaffPermission,
  UserRole,
} from '../../../common/enums';
import { ProductsService } from '../../products/products.service';
import { PromotionsService } from '../../promotions/promotions.service';
import { OrderInventoryService } from './order-inventory.service';
import { OrderLoyaltyService } from './order-loyalty.service';
import { OrderNotificationService } from './order-notification.service';

type OrderStatusChange = UpdateOrderStatusDto & {
  returnReason?: string;
  /**
   * SEC-022: nội bộ — trạng thái đơn bắt buộc phải đang có khi chuyển (kiểm tra
   * lại bên trong transaction để tránh race với thao tác xác nhận của staff).
   */
  _expectedStatus?: OrderStatus;
};

@Injectable()
export class OrderLifecycleService {
  private readonly logger = new Logger(OrderLifecycleService.name);

  constructor(
    @InjectModel(Order.name) private readonly orderModel: Model<OrderDocument>,
    private readonly productsService: ProductsService,
    private readonly promotionsService: PromotionsService,
    private readonly orderInventoryService: OrderInventoryService,
    private readonly orderLoyaltyService: OrderLoyaltyService,
    private readonly orderNotificationService: OrderNotificationService,
  ) {}

  private isTransactionUnsupported(error: unknown): boolean {
    const message = error instanceof Error ? error.message : String(error);
    return /Transaction numbers are only allowed|replica set|mongos|retryable writes|retryWrites|standalone/i.test(
      message,
    );
  }

  private isTransientTransactionError(error: unknown): boolean {
    const message = error instanceof Error ? error.message : String(error);
    const hasLabel =
      typeof (error as { hasErrorLabel?: unknown })?.hasErrorLabel ===
        'function' &&
      Boolean(
        (error as { hasErrorLabel: (label: string) => boolean }).hasErrorLabel(
          'TransientTransactionError',
        ),
      );
    const code = (error as { code?: unknown })?.code;
    const codeName = (error as { codeName?: unknown })?.codeName;
    return (
      hasLabel ||
      /Unable to acquire|WriteConflict/i.test(message) ||
      code === 112 ||
      codeName === 'WriteConflict'
    );
  }

  async updateStatus(
    id: string,
    dto: OrderStatusChange,
    actor?: { _id: string; role?: string; permissions?: string[] },
  ): Promise<OrderDocument> {
    if (actor?.role && !(dto as any)._actorRole) {
      (dto as any)._actorRole = actor.role;
    }

    if (
      actor &&
      (dto.orderStatus === OrderStatus.CANCELLED ||
        dto.orderStatus === OrderStatus.RETURNED)
    ) {
      const actorRole = (actor.role || 'CUSTOMER').toUpperCase();
      const isAdmin =
        actorRole === (UserRole.SUPER_ADMIN as string) ||
        actorRole === (UserRole.ADMIN as string);
      const isStaff = actorRole === (UserRole.STAFF as string);
      const hasOrderPerm =
        actor.permissions &&
        actor.permissions.includes(StaffPermission.MANAGE_ORDERS);

      if (isStaff && !hasOrderPerm) {
        throw new ForbiddenException(
          'Bạn không có quyền cập nhật trạng thái đơn hàng này',
        );
      }

      if (!isAdmin && !isStaff) {
        const existingOrder = await this.orderModel.findById(id).exec();
        if (!existingOrder)
          throw new NotFoundException('Không tìm thấy đơn hàng');

        const isOwner =
          !!existingOrder.customer &&
          existingOrder.customer.toString() === actor._id.toString();
        if (!isOwner) {
          throw new ForbiddenException(
            'Bạn không có quyền thao tác trên đơn hàng này',
          );
        }

        if (existingOrder.orderStatus !== OrderStatus.PENDING) {
          throw new BadRequestException(
            'Chỉ có thể hủy đơn hàng khi đơn đang ở trạng thái Chờ xử lý',
          );
        }

        // SEC-022: kiểm tra lại PENDING bên trong transaction (không tin kết quả
        // đọc ngoài transaction ở trên).
        dto._expectedStatus = OrderStatus.PENDING;
      }
    }

    const database = (this.orderModel as any).db;
    const afterCommit: Array<() => Promise<void>> = [];

    if (!database?.startSession) {
      const updatedOrder = await this.updateStatusInternal(
        id,
        dto,
        undefined,
        afterCommit,
      );
      for (const fn of afterCommit) {
        await fn().catch((err) =>
          this.logger.error(
            `Failed to execute post-commit order action: ${err.message}`,
            err.stack,
          ),
        );
      }
      return updatedOrder;
    }

    const maxRetries = 3;
    let lastError: unknown;

    for (let attempt = 0; attempt < maxRetries; attempt++) {
      const session: ClientSession = await database.startSession();
      try {
        if (typeof session.startTransaction === 'function') {
          session.startTransaction();
        }
        const updatedOrder = await this.updateStatusInternal(
          id,
          dto,
          session,
          afterCommit,
        );
        if (typeof session.commitTransaction === 'function') {
          await session.commitTransaction();
        }
        for (const fn of afterCommit) {
          await fn().catch((err) =>
            this.logger.error(
              `Failed to execute post-commit order action: ${err.message}`,
              err.stack,
            ),
          );
        }
        return updatedOrder;
      } catch (error) {
        if (
          typeof (session as any).inTransaction === 'function' &&
          (session as any).inTransaction()
        ) {
          await (session as any).abortTransaction?.();
        } else if (typeof session.abortTransaction === 'function') {
          await session.abortTransaction();
        }

        lastError = error;

        if (this.isTransactionUnsupported(error)) {
          throw new ServiceUnavailableException(
            'Cập nhật trạng thái đơn hàng yêu cầu MongoDB replica set để bảo đảm toàn vẹn dữ liệu',
          );
        }

        if (
          this.isTransientTransactionError(error) &&
          attempt < maxRetries - 1
        ) {
          this.logger.warn(
            `Transient transaction error detected in order ${id} status update (attempt ${attempt + 1}/${maxRetries}): ${error instanceof Error ? error.message : String(error)}. Retrying...`,
          );
          afterCommit.length = 0;
          await new Promise((resolve) =>
            setTimeout(resolve, 50 * Math.pow(2, attempt)),
          );
          continue;
        }

        throw error;
      } finally {
        if (typeof session.endSession === 'function') {
          await session.endSession();
        }
      }
    }

    throw lastError;
  }

  async updateStatusInternal(
    id: string,
    dto: OrderStatusChange,
    session?: ClientSession,
    afterCommit?: Array<() => Promise<void>>,
  ): Promise<OrderDocument> {
    const orderQuery = this.orderModel.findById(id);
    if (session) orderQuery.session(session);
    const order = await orderQuery.exec();
    if (!order) throw new NotFoundException('Order not found');

    const oldStatus = order.orderStatus;
    if (dto._expectedStatus && oldStatus !== dto._expectedStatus) {
      throw new BadRequestException(
        'Chỉ có thể hủy đơn hàng khi đơn đang ở trạng thái Chờ xử lý',
      );
    }
    const allowedTransitions: Record<string, OrderStatus[]> = {
      [OrderStatus.PENDING]: [OrderStatus.CONFIRMED, OrderStatus.CANCELLED],
      [OrderStatus.CONFIRMED]: [OrderStatus.PROCESSING, OrderStatus.CANCELLED],
      [OrderStatus.PROCESSING]: [OrderStatus.SHIPPING, OrderStatus.CANCELLED],
      [OrderStatus.SHIPPING]: [OrderStatus.DELIVERED, OrderStatus.RETURNED],
      [OrderStatus.DELIVERED]: [
        OrderStatus.COMPLETED,
        OrderStatus.RETURN_REQUESTED,
        OrderStatus.RETURNED,
      ],
      [OrderStatus.RETURN_REQUESTED]: [
        OrderStatus.RETURN_APPROVED,
        OrderStatus.DELIVERED,
      ],
      [OrderStatus.RETURN_APPROVED]: [OrderStatus.RETURNED],
      [OrderStatus.COMPLETED]: [
        OrderStatus.RETURN_REQUESTED,
        OrderStatus.RETURNED,
      ],
      [OrderStatus.RETURNED]: [],
      [OrderStatus.CANCELLED]: [],
    };

    if (!allowedTransitions[oldStatus]?.includes(dto.orderStatus)) {
      throw new BadRequestException(
        `Không thể chuyển trạng thái từ ${oldStatus} sang ${dto.orderStatus}`,
      );
    }

    // SHIP-01: When order has GHN tracking, block manual status transitions
    // for SHIPPING, DELIVERED, RETURNED — GHN API is source of truth.
    // Only SUPER_ADMIN can override with explicit audit note.
    if (
      order.shippingProvider === 'GHN' &&
      order.trackingCode &&
      [
        OrderStatus.SHIPPING,
        OrderStatus.DELIVERED,
        OrderStatus.RETURNED,
      ].includes(dto.orderStatus) &&
      !(dto as any)._ghnSync
    ) {
      const actorRole = ((dto as any)._actorRole || '').toUpperCase();
      if (actorRole !== 'SUPER_ADMIN') {
        throw new BadRequestException(
          `Đơn hàng có mã vận đơn GHN ${order.trackingCode}. Trạng thái vận chuyển phải được đồng bộ từ GHN. Chỉ SUPER_ADMIN có thể thao tác thủ công.`,
        );
      }
    }

    if (
      (dto.orderStatus === OrderStatus.DELIVERED ||
        dto.orderStatus === OrderStatus.COMPLETED) &&
      (order.paymentMethod || PaymentMethod.COD) !== PaymentMethod.COD &&
      order.paymentStatus !== PaymentStatus.PAID
    ) {
      throw new BadRequestException(
        'Đơn hàng thanh toán trực tuyến/chuyển khoản phải được xác nhận đã thanh toán trước khi giao thành công',
      );
    }

    if (
      (dto.orderStatus === OrderStatus.DELIVERED ||
        dto.orderStatus === OrderStatus.COMPLETED) &&
      (order.paymentMethod || PaymentMethod.COD) === PaymentMethod.COD
    ) {
      order.paymentStatus = PaymentStatus.PAID;
    }

    order.orderStatus = dto.orderStatus;
    if (dto.orderStatus === OrderStatus.RETURN_REQUESTED) {
      order.returnReason = dto.returnReason || dto.note;
      order.returnRequestedAt = new Date();
    }
    if (dto.orderStatus === OrderStatus.RETURN_APPROVED) {
      order.returnApprovedAt = new Date();
    }
    if (dto.orderStatus === OrderStatus.DELIVERED) {
      order.deliveredAt ||= new Date();
    }

    if (!order.timeline) {
      order.timeline = [];
    }

    let timelineNote = dto.note || `Trạng thái đơn hàng: ${dto.orderStatus}`;
    if (!dto.note) {
      switch (dto.orderStatus) {
        case OrderStatus.PENDING:
          timelineNote = 'Đơn hàng đang chờ xử lý.';
          break;
        case OrderStatus.CONFIRMED:
          timelineNote = 'Cửa hàng đã xác nhận đơn hàng của bạn.';
          break;
        case OrderStatus.PROCESSING:
          timelineNote = 'Đơn hàng đang được đóng gói và chuẩn bị bàn giao.';
          break;
        case OrderStatus.SHIPPING:
          timelineNote = 'Đơn hàng đang được vận chuyển đến địa chỉ nhận.';
          break;
        case OrderStatus.DELIVERED:
        case OrderStatus.COMPLETED:
          timelineNote = 'Giao hàng thành công. Đơn hàng hoàn tất.';
          break;
        case OrderStatus.RETURN_REQUESTED:
          timelineNote =
            'Khách hàng đã gửi yêu cầu trả hàng, đang chờ cửa hàng xem xét phê duyệt.';
          break;
        case OrderStatus.RETURN_APPROVED:
          timelineNote =
            'Cửa hàng đã duyệt yêu cầu trả hàng. Vui lòng gửi hàng lại để hoàn tất.';
          break;
        case OrderStatus.RETURNED:
          timelineNote = 'Đơn hàng đã được tiếp nhận hoàn trả và hoàn kho.';
          break;
        case OrderStatus.CANCELLED:
          timelineNote = 'Đơn hàng đã bị hủy bỏ.';
          break;
      }
    }

    if (dto.isDefective !== undefined) {
      order.isDefectiveReturn = dto.isDefective;
    }
    if (dto.returnReason) {
      order.returnReason = dto.returnReason;
    }

    order.timeline.push({
      status: dto.orderStatus,
      note: timelineNote,
      createdAt: new Date(),
    });

    // BE-01 Invariance Rule: When cancelled or returned, if payment was PAID, automatically set refundStatus
    if (
      (dto.orderStatus === OrderStatus.CANCELLED ||
        dto.orderStatus === OrderStatus.RETURNED) &&
      order.paymentStatus === PaymentStatus.PAID &&
      (order.refundStatus === RefundStatus.NONE || !order.refundStatus)
    ) {
      order.refundStatus = RefundStatus.REQUESTED;
      order.refundAmount = order.total;
      order.refundReason ||=
        dto.note ||
        `Tự động khởi tạo yêu cầu hoàn tiền cho đơn hàng ${dto.orderStatus === OrderStatus.CANCELLED ? 'đã hủy' : 'hoàn trả'}`;
    }

    // CHN-STK-01: đơn sàn tạo trước bản sửa chưa từng trừ tồn → không cộng tồn lại
    const neverDeductedChannelOrder = Boolean(
      order.externalChannel && !order.inventoryDeductedAt,
    );
    if (
      neverDeductedChannelOrder &&
      (dto.orderStatus === OrderStatus.CANCELLED ||
        dto.orderStatus === OrderStatus.RETURNED) &&
      !order.inventoryRestoredAt
    ) {
      this.logger.warn(
        `Bỏ qua hoàn tồn cho đơn sàn ${order.orderCode || order._id.toString()}: đơn chưa từng trừ tồn (tạo trước CHN-STK-01)`,
      );
    }

    // Restore stock if cancelled or returned
    if (
      (dto.orderStatus === OrderStatus.CANCELLED ||
        dto.orderStatus === OrderStatus.RETURNED) &&
      !order.inventoryRestoredAt &&
      !neverDeductedChannelOrder
    ) {
      // T03 Invariant: Hàng lỗi/chờ kiểm không góp vào tồn bán
      const isDefective = Boolean(
        dto.isDefective ||
        (order as any).isDefectiveReturn ||
        (order.returnReason &&
          /lỗi|hỏng|rách|hư|bể|vỡ|móp|mép/i.test(order.returnReason)),
      );

      const itemsToRestore = (order.items || []).map((it: any) => ({
        product: it.product,
        quantity: it.quantity,
        isDefective:
          it.isDefective !== undefined ? it.isDefective : isDefective,
        condition: it.condition || (isDefective ? 'DAMAGED' : 'GOOD'),
      }));

      await this.orderInventoryService.restoreOrderStock(
        itemsToRestore,
        order.orderCode || `${dto.orderStatus}:${order._id.toString()}`,
        order._id.toString(),
        session,
      );
      order.inventoryRestoredAt = new Date();
    }

    // Refund loyalty points if used
    if (
      (dto.orderStatus === OrderStatus.CANCELLED ||
        dto.orderStatus === OrderStatus.RETURNED) &&
      order.loyaltyPointsUsed > 0 &&
      order.customer &&
      !order.loyaltyPointsRefunded
    ) {
      await this.orderLoyaltyService.refundLoyaltyPoints(
        order.customer.toString(),
        order.loyaltyPointsUsed,
        session,
      );
      order.loyaltyPointsRefunded = true;
    }

    // Deduct loyalty points if order previously awarded points and is now RETURNED
    if (
      dto.orderStatus === OrderStatus.RETURNED &&
      order.customer &&
      order.loyaltyAwarded
    ) {
      const points =
        order.loyaltyPointsAwarded ||
        Math.floor((order.subtotal ?? order.total) / 1000);
      if (points > 0) {
        try {
          await this.orderLoyaltyService.deductAwardedPoints(
            order.customer.toString(),
            points,
            session,
          );
          order.loyaltyAwarded = false;
        } catch (error) {
          if (session) throw error;
          this.logger.error(
            `Failed to deduct loyalty points for user ${String(order.customer)}`,
            error,
          );
        }
      }
    }

    // Award loyalty points upon completion
    if (
      (dto.orderStatus === OrderStatus.DELIVERED ||
        dto.orderStatus === OrderStatus.COMPLETED) &&
      order.customer &&
      !order.loyaltyAwarded
    ) {
      await this.orderLoyaltyService.awardOrderLoyalty(
        order,
        session,
        afterCommit,
      );
    }

    // Release promo code usage on cancel
    if (
      dto.orderStatus === OrderStatus.CANCELLED &&
      order.promotionCode &&
      !order.promotionUsageReleasedAt
    ) {
      await this.promotionsService.releaseUsage(
        order.promotionCode,
        order.customer?.toString(),
        order.customerEmail,
        order.phone,
        session,
      );
      order.promotionUsageReleasedAt = new Date();
    }

    if (
      dto.orderStatus === OrderStatus.DELIVERED ||
      dto.orderStatus === OrderStatus.COMPLETED
    ) {
      order.revenueRecognizedAt ||= new Date();
    }

    const savedOrder = await order.save(session ? { session } : undefined);

    const notifyStatus = async () => {
      savedOrder.$session?.(null);
      if (
        typeof (this.orderNotificationService as any)?.syncToGoogleSheet ===
        'function'
      ) {
        this.orderNotificationService
          .syncToGoogleSheet(savedOrder)
          .catch((err) => this.logger.error('Sheet sync failed', err));
      }
      await this.orderNotificationService.notifyStatusChanged(
        savedOrder,
        oldStatus,
        dto.orderStatus,
      );
    };

    if (afterCommit) afterCommit.push(notifyStatus);
    else await notifyStatus();

    return savedOrder;
  }

  async cancel(
    id: string,
    reasonOrDto?: string | CancelOrderDto,
  ): Promise<OrderDocument> {
    const reason =
      typeof reasonOrDto === 'string'
        ? reasonOrDto
        : reasonOrDto?.reason || 'Đơn hàng bị hủy bởi hệ thống';
    return this.updateStatus(id, {
      orderStatus: OrderStatus.CANCELLED,
      note: reason,
    });
  }

  async cancelForActor(
    id: string,
    actor: { _id: string; role?: string; permissions?: string[] },
    reasonOrDto?: string | CancelOrderDto,
  ): Promise<OrderDocument> {
    const reason =
      typeof reasonOrDto === 'string'
        ? reasonOrDto
        : reasonOrDto?.reason || 'Khách hàng yêu cầu hủy đơn';
    return this.updateStatus(
      id,
      {
        orderStatus: OrderStatus.CANCELLED,
        note: reason,
      },
      actor,
    );
  }

  async cancelGuest(
    id: string,
    guestAccessToken?: string,
    reasonOrDto?: string | CancelOrderDto,
  ): Promise<OrderDocument> {
    if (!guestAccessToken) {
      throw new ForbiddenException('Thiếu mã truy cập đơn hàng');
    }

    const reason =
      typeof reasonOrDto === 'string'
        ? reasonOrDto
        : reasonOrDto?.reason || 'Khách vãng lai hủy đơn hàng';

    const order = await this.orderModel
      .findById(id)
      .select('+guestAccessTokenHash')
      .exec();
    if (!order || order.customer || !order.guestAccessTokenHash) {
      throw new NotFoundException('Không tìm thấy đơn hàng');
    }

    const expected = Buffer.from(order.guestAccessTokenHash, 'hex');
    const actual = Buffer.from(
      createHash('sha256').update(guestAccessToken).digest('hex'),
      'hex',
    );
    if (
      expected.length !== actual.length ||
      !timingSafeEqual(expected, actual)
    ) {
      throw new ForbiddenException('Mã truy cập đơn hàng không hợp lệ');
    }

    if (order.orderStatus !== OrderStatus.PENDING) {
      throw new BadRequestException(
        'Chỉ có thể hủy đơn hàng khi đơn đang ở trạng thái Chờ xử lý',
      );
    }

    return this.updateStatus(id, {
      orderStatus: OrderStatus.CANCELLED,
      note: reason,
      _expectedStatus: OrderStatus.PENDING,
    });
  }

  async requestReturn(
    id: string,
    actor: { _id: string; role?: string; permissions?: string[] },
    dto: { reason: string; overrideToken?: string; isDefective?: boolean },
  ): Promise<OrderDocument> {
    const order = await this.orderModel.findById(id).exec();
    if (!order) throw new NotFoundException('Không tìm thấy đơn hàng');

    const actorRole = (actor.role || 'CUSTOMER').toUpperCase();
    const isAdmin = actorRole === 'SUPER_ADMIN' || actorRole === 'ADMIN';
    const isOwner =
      !!order.customer && order.customer.toString() === actor._id.toString();
    if (!isAdmin && !isOwner) {
      throw new ForbiddenException(
        'Bạn không có quyền yêu cầu trả đơn hàng này',
      );
    }

    if (
      order.orderStatus !== OrderStatus.DELIVERED &&
      order.orderStatus !== OrderStatus.COMPLETED
    ) {
      throw new BadRequestException(
        'Chỉ có thể yêu cầu trả hàng đối với đơn đã giao thành công',
      );
    }

    const deliveredTime = order.deliveredAt
      ? order.deliveredAt.getTime()
      : order.updatedAt
        ? order.updatedAt.getTime()
        : Date.now();
    const sevenDaysInMs = 7 * 24 * 60 * 60 * 1000;
    // SEC-008: chỉ ADMIN/SUPER_ADMIN hoặc STAFF có quyền MANAGE_ORDERS mới được
    // đặc cách quá hạn; với khách hàng overrideToken bị bỏ qua hoàn toàn.
    const canOverrideWindow =
      isAdmin ||
      (actorRole === (UserRole.STAFF as string) &&
        !!actor.permissions?.includes(StaffPermission.MANAGE_ORDERS));
    let overrideApplied = false;
    if (Date.now() - deliveredTime > sevenDaysInMs) {
      const isOverrideValid =
        canOverrideWindow &&
        !!dto.overrideToken &&
        dto.overrideToken.trim().length >= 6;
      if (!isOverrideValid) {
        throw new BadRequestException(
          'Đã quá thời hạn 7 ngày kể từ khi nhận hàng. Không thể yêu cầu đổi trả.',
        );
      }
      overrideApplied = true;
    }

    const isDefective = Boolean(
      dto.isDefective ||
      (dto.reason && /lỗi|hỏng|rách|hư|bể|vỡ|móp|mép/i.test(dto.reason)),
    );

    return this.updateStatus(id, {
      orderStatus: OrderStatus.RETURN_REQUESTED,
      returnReason: dto.reason,
      isDefective,
      note: `Khách yêu cầu trả hàng: ${dto.reason}${overrideApplied ? ' (Đặc cách phê duyệt quá hạn)' : ''}`,
    });
  }

  async approveReturn(
    id: string,
    _actor: { _id: string; role?: string; permissions?: string[] },
    note?: string,
  ): Promise<OrderDocument> {
    const order = await this.orderModel.findById(id).exec();
    if (!order) throw new NotFoundException('Không tìm thấy đơn hàng');

    if (order.orderStatus !== OrderStatus.RETURN_REQUESTED) {
      throw new BadRequestException(
        'Chỉ có thể duyệt hoàn trả đơn hàng ở trạng thái Yêu cầu trả hàng',
      );
    }

    const approveNote =
      note || 'Cửa hàng đã duyệt yêu cầu hoàn trả. Chờ khách gửi hàng lại.';
    return this.updateStatus(id, {
      orderStatus: OrderStatus.RETURN_APPROVED,
      note: approveNote,
    });
  }

  /**
   * BA-RETURN-01: Xác nhận đã nhận lại hàng trả — chỉ ở bước này mới restore inventory.
   */
  async confirmReturnReceived(
    id: string,
    _actor: { _id: string; role?: string; permissions?: string[] },
    note?: string,
  ): Promise<OrderDocument> {
    const order = await this.orderModel.findById(id).exec();
    if (!order) throw new NotFoundException('Không tìm thấy đơn hàng');

    if (order.orderStatus !== OrderStatus.RETURN_APPROVED) {
      throw new BadRequestException(
        'Chỉ có thể xác nhận nhận hàng trả khi đơn đang ở trạng thái Đã duyệt trả hàng',
      );
    }

    const receiveNote =
      note || 'Cửa hàng đã nhận lại hàng trả và tiến hành hoàn kho.';
    return this.updateStatus(id, {
      orderStatus: OrderStatus.RETURNED,
      note: receiveNote,
    });
  }

  async rejectReturn(
    id: string,
    _actor: { _id: string; role?: string; permissions?: string[] },
    dto: { reason: string },
  ): Promise<OrderDocument> {
    const order = await this.orderModel.findById(id).exec();
    if (!order) throw new NotFoundException('Không tìm thấy đơn hàng');

    if (order.orderStatus !== OrderStatus.RETURN_REQUESTED) {
      throw new BadRequestException(
        'Chỉ có thể từ chối yêu cầu trả hàng khi đơn đang ở trạng thái Chờ duyệt trả hàng',
      );
    }

    return this.updateStatus(id, {
      orderStatus: OrderStatus.DELIVERED,
      note: `Từ chối trả hàng: ${dto.reason}`,
    });
  }

  async processRefund(
    id: string,
    actor: {
      _id: string;
      role?: string;
      permissions?: string[];
      name?: string;
      fullName?: string;
    },
    dto?: {
      reason?: string;
      amount?: number;
      refundTransactionRef?: string;
      idempotencyKey?: string;
    },
  ): Promise<OrderDocument> {
    if (
      actor.role !== UserRole.ADMIN &&
      actor.role !== UserRole.SUPER_ADMIN &&
      !(
        actor.role === UserRole.STAFF &&
        actor.permissions?.includes(StaffPermission.MANAGE_ORDERS)
      )
    ) {
      throw new ForbiddenException('Bạn không có quyền xử lý hoàn tiền');
    }
    const order = await this.orderModel.findById(id).exec();
    if (!order) throw new NotFoundException('Không tìm thấy đơn hàng');

    if (
      order.orderStatus !== OrderStatus.CANCELLED &&
      order.orderStatus !== OrderStatus.RETURNED
    ) {
      throw new BadRequestException(
        'Chỉ có thể hoàn tiền cho đơn hàng đã hủy hoặc đã hoàn trả',
      );
    }

    if (order.refundStatus === RefundStatus.REFUNDED) {
      throw new ConflictException('Đơn hàng này đã được hoàn tiền trước đó');
    }

    if (
      order.paymentStatus !== PaymentStatus.PAID &&
      order.paymentStatus !== PaymentStatus.PARTIALLY_PAID
    ) {
      throw new BadRequestException(
        'Chỉ có thể hoàn tiền cho đơn đã thanh toán',
      );
    }

    // T04: Idempotency Replay Protection for Refunds
    if (dto?.idempotencyKey && dto.idempotencyKey.trim()) {
      const existingRefund = (order.refundHistory || []).find(
        (r) => r.idempotencyKey === dto.idempotencyKey!.trim(),
      );
      if (existingRefund) {
        if (dto.amount !== undefined && existingRefund.amount !== dto.amount) {
          throw new ConflictException(
            `Idempotency key hoàn tiền "${dto.idempotencyKey}" đã được sử dụng với số tiền khác (${existingRefund.amount}đ vs ${dto.amount}đ).`,
          );
        }
        this.logger.log(
          `Idempotent refund replay for order ${order.orderCode || id}, key: ${dto.idempotencyKey}`,
        );
        return order;
      }
    }

    // T04: Partial Refund Calculation & Bounds Checking
    const currentTotalRefunded = order.totalRefundedAmount || 0;
    const remainingRefundable = Math.max(0, order.total - currentTotalRefunded);
    const refundAmount =
      dto?.amount ?? order.refundAmount ?? remainingRefundable;

    if (
      !Number.isFinite(refundAmount) ||
      refundAmount <= 0 ||
      refundAmount > order.total
    ) {
      throw new BadRequestException(
        'Số tiền hoàn phải lớn hơn 0 và không vượt quá số tiền đã thanh toán',
      );
    }

    if (refundAmount > remainingRefundable) {
      throw new BadRequestException(
        `Số tiền hoàn vượt quá số tiền còn lại có thể hoàn (Còn lại: ${remainingRefundable.toLocaleString('vi-VN')}đ)`,
      );
    }

    const actorName =
      actor.name ||
      actor.fullName ||
      (actor.role === UserRole.SUPER_ADMIN ? 'Super Admin' : 'Admin/Staff');

    // T04: If refundTransactionRef is provided, finalize and record the disbursement
    if (dto?.refundTransactionRef && dto.refundTransactionRef.trim()) {
      const newTotalRefunded = currentTotalRefunded + refundAmount;
      const isFullRefund = newTotalRefunded >= order.total;
      const targetRefundStatus = isFullRefund
        ? RefundStatus.REFUNDED
        : RefundStatus.PARTIAL;

      const refundRecord = {
        refundId: `REF-${order.orderCode || id.slice(-6)}-${(order.refundHistory?.length || 0) + 1}`,
        amount: refundAmount,
        reason: dto?.reason || order.refundReason || 'Hoàn tiền cho khách',
        refundTransactionRef: dto.refundTransactionRef.trim(),
        refundedAt: new Date(),
        actor: new Types.ObjectId(actor._id),
        actorName,
        idempotencyKey: dto?.idempotencyKey?.trim(),
      };

      const lockedOrder = await this.orderModel
        .findOneAndUpdate(
          {
            _id: new Types.ObjectId(id),
            orderStatus: order.orderStatus,
            refundStatus: {
              $in: [
                RefundStatus.NONE,
                RefundStatus.REQUESTED,
                RefundStatus.MANUAL_REQUIRED,
                RefundStatus.PARTIAL,
                RefundStatus.FAILED,
              ],
            },
          },
          {
            $set: {
              refundStatus: targetRefundStatus,
              totalRefundedAmount: newTotalRefunded,
              refundAmount: newTotalRefunded,
              refundReason:
                dto?.reason || order.refundReason || 'Hoàn tiền thành công',
              refundTransactionRef: dto.refundTransactionRef.trim(),
              refundActor: new Types.ObjectId(actor._id),
              refundActorName: actorName,
              refundedAt: new Date(),
              ...(isFullRefund
                ? { paymentStatus: PaymentStatus.REFUNDED }
                : {}),
            },
            $push: {
              refundHistory: refundRecord,
              timeline: {
                status: order.orderStatus,
                note: `[HOÀN TIỀN THÀNH CÔNG] Đã hoàn ${refundAmount.toLocaleString('vi-VN')}đ (Lũy kế: ${newTotalRefunded.toLocaleString('vi-VN')}đ/${order.total.toLocaleString('vi-VN')}đ). Mã GD chi: ${dto.refundTransactionRef.trim()}. Người duyệt: ${actorName}.`,
                createdAt: new Date(),
              },
            },
          },
          { returnDocument: 'after' },
        )
        .exec();

      if (!lockedOrder) {
        throw new ConflictException(
          'Giao dịch hoàn tiền đang được xử lý bởi tiến trình khác hoặc đã hoàn tất',
        );
      }

      return lockedOrder;
    }

    if (order.refundStatus === RefundStatus.MANUAL_REQUIRED) {
      if (refundAmount !== order.refundAmount) {
        throw new ConflictException(
          'Yêu cầu hoàn tiền đang chờ đối soát thủ công',
        );
      }
      return order;
    }

    // No provider refund API or verified manual settlement exists yet. Record
    // the request atomically without claiming money has been transferred.
    const lockedOrder = await this.orderModel
      .findOneAndUpdate(
        {
          _id: new Types.ObjectId(id),
          orderStatus: order.orderStatus,
          paymentStatus: PaymentStatus.PAID,
          total: order.total,
          refundStatus: {
            $in: [
              RefundStatus.NONE,
              RefundStatus.REQUESTED,
              RefundStatus.FAILED,
            ],
          },
        },
        {
          $set: {
            refundStatus: RefundStatus.MANUAL_REQUIRED,
            refundAmount,
            refundReason:
              dto?.reason ||
              order.refundReason ||
              'Chờ đối soát và hoàn tiền thủ công',
            refundActor: new Types.ObjectId(actor._id),
          },
          $push: {
            timeline: {
              status: order.orderStatus,
              note: `Yêu cầu hoàn tiền ${refundAmount.toLocaleString('vi-VN')}đ đang chờ xử lý thủ công; chưa xác nhận chuyển tiền.`,
              createdAt: new Date(),
            },
          },
        },
        { returnDocument: 'after' },
      )
      .exec();

    if (!lockedOrder) {
      throw new ConflictException(
        'Giao dịch hoàn tiền đang được xử lý bởi tiến trình khác hoặc đã hoàn tất',
      );
    }

    return lockedOrder;
  }

  async confirmRefund(
    id: string,
    actor: {
      _id: string;
      role?: string;
      permissions?: string[];
      name?: string;
      fullName?: string;
    },
    dto: {
      refundTransactionRef: string;
      amount?: number;
      reason?: string;
      idempotencyKey?: string;
    },
  ): Promise<OrderDocument> {
    if (!dto?.refundTransactionRef || !dto.refundTransactionRef.trim()) {
      throw new BadRequestException(
        'Mã giao dịch chi hoàn (refundTransactionRef) là bắt buộc',
      );
    }
    return this.processRefund(id, actor, dto);
  }

  /**
   * BE-06: Tối ưu truy vấn & đánh index tự động hủy đơn hàng quá hạn (Auto-Cancel Query)
   * Lọc trực tiếp tại tầng Database qua $or và timestamps (IXSCAN).
   * Xử lý theo cơ chế Batch Processing để tránh nghẽn luồng.
   * Hỗ trợ callback updateStatusFn để tương thích với facade & test spies.
   */
  async handleAutoCancelOrders(
    updateStatusFn?: (id: string, dto: UpdateOrderStatusDto) => Promise<any>,
  ): Promise<number> {
    const nowMs = Date.now();
    const codTimeoutMs = 48 * 60 * 60 * 1000;
    const onlineTimeoutMs = 24 * 60 * 60 * 1000;

    const codThreshold = new Date(nowMs - codTimeoutMs);
    const onlineThreshold = new Date(nowMs - onlineTimeoutMs);

    const filter = {
      orderStatus: OrderStatus.PENDING,
      $or: [
        { paymentMethod: PaymentMethod.COD, createdAt: { $lte: codThreshold } },
        {
          paymentMethod: { $ne: PaymentMethod.COD },
          createdAt: { $lte: onlineThreshold },
        },
      ],
    };

    const BATCH_SIZE = 50;
    let cancelledCount = 0;
    let hasMore = true;

    while (hasMore) {
      let query = this.orderModel.find(filter);
      if (typeof (query as any)?.limit === 'function') {
        query = (query as any).limit(BATCH_SIZE);
      }
      const pendingBatch = await query.exec();

      if (!pendingBatch || pendingBatch.length === 0) {
        hasMore = false;
        break;
      }

      for (const order of pendingBatch) {
        const createdAtMs = new Date(order.createdAt).getTime();
        const isCod = order.paymentMethod === PaymentMethod.COD;
        const timeoutMs = isCod ? codTimeoutMs : onlineTimeoutMs;

        // Double check in case of mock data or boundary
        if (nowMs - createdAtMs >= timeoutMs) {
          try {
            const cancelDto: UpdateOrderStatusDto = {
              orderStatus: OrderStatus.CANCELLED,
              note: 'Đơn hàng tự động hủy do quá hạn thanh toán/xác nhận',
            };
            if (updateStatusFn) {
              await updateStatusFn(order._id.toString(), cancelDto);
            } else {
              await this.updateStatus(order._id.toString(), cancelDto);
            }
            cancelledCount++;
            this.logger.log(
              `Đã tự động hủy đơn hàng #${order.orderCode} do quá hạn (${isCod ? '48h COD' : '24h Online'})`,
            );
          } catch (error: any) {
            this.logger.error(
              `Lỗi khi tự động hủy đơn hàng #${order.orderCode}: ${error.message || error}`,
            );
          }
        }
      }

      if (pendingBatch.length < BATCH_SIZE) {
        hasMore = false;
      }
    }

    return cancelledCount;
  }

  /**
   * BE-06: Gửi thông báo cảnh báo 2 giờ trước khi tự động hủy đơn
   * Truy vấn DB-level với compound index và batch processing.
   */
  async handleAutoCancelWarnings(): Promise<number> {
    const nowMs = Date.now();
    const codTimeoutMs = 48 * 60 * 60 * 1000;
    const onlineTimeoutMs = 24 * 60 * 60 * 1000;
    const warningWindowMs = 2 * 60 * 60 * 1000;

    const codThreshold = new Date(nowMs - codTimeoutMs);
    const codWarningStart = new Date(codThreshold.getTime());
    const codWarningEnd = new Date(nowMs - (codTimeoutMs - warningWindowMs));

    const onlineThreshold = new Date(nowMs - onlineTimeoutMs);
    const onlineWarningStart = new Date(onlineThreshold.getTime());
    const onlineWarningEnd = new Date(
      nowMs - (onlineTimeoutMs - warningWindowMs),
    );

    const filter = {
      orderStatus: OrderStatus.PENDING,
      autoCancelWarningSentAt: { $exists: false },
      $or: [
        {
          paymentMethod: PaymentMethod.COD,
          createdAt: { $gte: codWarningStart, $lte: codWarningEnd },
        },
        {
          paymentMethod: { $ne: PaymentMethod.COD },
          createdAt: { $gte: onlineWarningStart, $lte: onlineWarningEnd },
        },
      ],
    };

    const BATCH_SIZE = 50;
    let warningsCount = 0;
    let hasMore = true;

    while (hasMore) {
      let query = this.orderModel.find(filter);
      if (typeof (query as any)?.limit === 'function') {
        query = (query as any).limit(BATCH_SIZE);
      }
      const warningBatch = await query.exec();

      if (!warningBatch || warningBatch.length === 0) {
        hasMore = false;
        break;
      }

      for (const order of warningBatch) {
        const createdAtMs = new Date(order.createdAt).getTime();
        const isCod = order.paymentMethod === PaymentMethod.COD;
        const timeoutMs = isCod ? codTimeoutMs : onlineTimeoutMs;
        const warningThresholdMs = timeoutMs - warningWindowMs;
        const elapsedMs = nowMs - createdAtMs;

        if (elapsedMs >= warningThresholdMs && elapsedMs < timeoutMs) {
          try {
            await this.orderNotificationService.notifyAutoCancelWarning(order);
            order.autoCancelWarningSentAt = new Date();
            if (typeof order.save === 'function') {
              await order.save();
            }
            warningsCount++;
            this.logger.log(
              `Đã gửi cảnh báo tự động hủy 2h cho đơn hàng #${order.orderCode}`,
            );
          } catch (error: any) {
            this.logger.error(
              `Lỗi gửi cảnh báo 2h cho đơn hàng #${order.orderCode}: ${error.message || error}`,
            );
          }
        }
      }

      if (warningBatch.length < BATCH_SIZE) {
        hasMore = false;
      }
    }

    return warningsCount;
  }
}
