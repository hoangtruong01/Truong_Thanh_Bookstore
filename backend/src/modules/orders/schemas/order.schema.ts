import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types, SchemaTypes } from 'mongoose';
import {
  OrderStatus,
  OrderSource,
  PaymentMethod,
  PaymentStatus,
  RefundStatus,
  CodReconciliationStatus,
} from '../../../common/enums';

@Schema()
export class OrderItem {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Product', required: false })
  product: Types.ObjectId;

  @Prop({ required: true })
  name: string;

  @Prop({ required: true })
  price: number;

  @Prop({ required: true })
  quantity: number;

  @Prop({ type: Number, default: 0 })
  costPrice?: number;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Category' })
  category?: Types.ObjectId;

  @Prop()
  categoryName?: string;

  @Prop()
  image: string;

  // Snapshot chính sách giá & biên lợi nhuận (PRC-01)
  @Prop({ type: Number, default: 0 })
  baseSellingPrice?: number;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'PricePolicy' })
  appliedPolicy?: Types.ObjectId;

  @Prop({ type: String })
  appliedPolicyName?: string;

  @Prop({ type: Number, default: 0 })
  grossMarginPercent?: number;

  @Prop({ type: Number, default: 0 })
  markupPercent?: number;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User' })
  approver?: Types.ObjectId;

  @Prop({ type: String })
  approvalReason?: string;

  @Prop({ default: 0, min: 0 })
  returnedQuantity?: number;
}

export const OrderItemSchema = SchemaFactory.createForClass(OrderItem);

@Schema({ _id: false })
export class OrderRefundRecord {
  @Prop({ required: true })
  refundId: string;

  @Prop({ required: true, min: 0 })
  amount: number;

  @Prop({ required: true })
  reason: string;

  @Prop()
  refundTransactionRef?: string;

  @Prop({ default: Date.now })
  refundedAt: Date;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User' })
  actor?: Types.ObjectId;

  @Prop()
  actorName?: string;

  @Prop()
  idempotencyKey?: string;

  @Prop()
  payloadHash?: string;
}

export const OrderRefundRecordSchema =
  SchemaFactory.createForClass(OrderRefundRecord);

@Schema()
export class OrderTimelineItem {
  @Prop({ type: String, enum: OrderStatus, required: true })
  status: OrderStatus | string;

  @Prop()
  note: string;

  @Prop({ default: Date.now })
  createdAt: Date;
}

export const OrderTimelineItemSchema =
  SchemaFactory.createForClass(OrderTimelineItem);

export type OrderDocument = Order & Document;

@Schema({ timestamps: true })
export class Order {
  @Prop({ required: true, unique: true })
  orderCode: string;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User' })
  customer: Types.ObjectId;

  /**
   * Hashes only: the raw guest/idempotency tokens are returned once to the
   * client and must never be persisted or serialized in API responses.
   */
  @Prop({ select: false })
  guestAccessTokenHash?: string;

  @Prop({ select: false })
  idempotencyKeyHash?: string;

  @Prop({ select: false })
  idempotencyPayloadHash?: string;

  @Prop({ select: false })
  guestPhoneKey?: string;

  @Prop({ type: Number, select: false })
  guestPendingSlot?: number;

  @Prop({ type: [OrderItemSchema], required: true })
  items: OrderItem[];

  @Prop({ required: true })
  shippingAddress: string;

  @Prop({ required: true })
  phone: string;

  @Prop()
  note: string;

  @Prop({ type: String, enum: PaymentMethod, default: PaymentMethod.COD })
  paymentMethod: PaymentMethod;

  @Prop({ type: String, enum: PaymentStatus, default: PaymentStatus.UNPAID })
  paymentStatus: PaymentStatus;

  @Prop()
  paymentTransactionId?: string;

  @Prop()
  paidAt?: Date;

  @Prop({ type: String, enum: OrderStatus, default: OrderStatus.PENDING })
  orderStatus: OrderStatus;

  @Prop({ required: true })
  subtotal: number;

  @Prop({ default: 0 })
  shippingFee: number;

  @Prop({ default: 0 })
  discount: number;

  @Prop({ required: true })
  total: number;

  @Prop()
  customerName: string;

  @Prop()
  customerEmail: string;

  @Prop()
  promotionCode: string;

  @Prop({
    type: String,
    enum: Object.values(OrderSource),
    default: OrderSource.WEB,
  })
  orderSource?: OrderSource;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'LandingPage' })
  landingPageId?: Types.ObjectId;

  @Prop({
    type: {
      source: { type: String, trim: true },
      medium: { type: String, trim: true },
      campaignCode: { type: String, trim: true },
      creativeCode: { type: String, trim: true },
      landingPage: { type: String, trim: true },
      referrer: { type: String, trim: true },
      capturedAt: { type: Date },
    },
    _id: false,
  })
  attribution?: {
    source?: string;
    medium?: string;
    campaignCode?: string;
    creativeCode?: string;
    landingPage?: string;
    referrer?: string;
    capturedAt?: Date;
  };

  @Prop({ trim: true, index: true })
  externalOrderId?: string;

  @Prop({ trim: true, index: true })
  externalChannel?: string;

  @Prop({
    type: String,
    enum: Object.values(RefundStatus),
    default: RefundStatus.NONE,
    index: true,
  })
  refundStatus: RefundStatus;

  @Prop({ type: Number, min: 0 })
  refundAmount?: number;

  @Prop()
  refundReason?: string;

  @Prop()
  refundedAt?: Date;

  @Prop()
  refundTransactionRef?: string;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User' })
  refundActor?: Types.ObjectId;

  @Prop()
  refundActorName?: string;

  @Prop({ type: Number, default: 0, min: 0 })
  totalRefundedAmount: number;

  @Prop({ type: [OrderRefundRecordSchema], default: [] })
  refundHistory: OrderRefundRecord[];

  @Prop()
  returnReason?: string;

  @Prop({ default: false })
  isDefectiveReturn?: boolean;

  @Prop()
  returnRequestedAt?: Date;

  @Prop()
  returnApprovedAt?: Date;

  @Prop()
  deliveredAt?: Date;

  @Prop({ type: [OrderTimelineItemSchema], default: [] })
  timeline: OrderTimelineItem[];

  @Prop()
  inventoryRestoredAt?: Date;

  /**
   * CHN-STK-01: thời điểm đã trừ tồn cho đơn sàn (TikTok...). Đơn sàn tạo trước bản sửa
   * không có trường này vì chưa từng trừ tồn → hủy/hoàn KHÔNG được cộng tồn lại.
   * Đơn Web/Mobile luôn trừ tồn lúc checkout nên không dùng trường này.
   */
  @Prop()
  inventoryDeductedAt?: Date;

  @Prop()
  promotionUsageReleasedAt?: Date;

  @Prop({ type: Boolean, default: false })
  loyaltyAwarded: boolean;

  @Prop({ type: Number, default: 0, min: 0 })
  loyaltyPointsAwarded: number;

  @Prop({ type: Number, default: 0, min: 0 })
  loyaltyPointsUsed: number;

  @Prop({ type: Number, default: 0, min: 0 })
  loyaltyDiscount: number;

  @Prop({ type: Boolean, default: false })
  loyaltyPointsRefunded: boolean;

  @Prop()
  revenueRecognizedAt?: Date;

  @Prop()
  autoCancelWarningSentAt?: Date;

  @Prop({ enum: ['GHN'] })
  shippingProvider?: 'GHN';

  @Prop({ index: true })
  trackingCode?: string;

  @Prop()
  shippingStatus?: string;

  @Prop()
  shippingSyncedAt?: Date;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'CustomerReceivable' })
  customerReceivable?: Types.ObjectId;

  @Prop({
    type: String,
    enum: Object.values(CodReconciliationStatus),
    default: CodReconciliationStatus.PENDING_RECONCILIATION,
    index: true,
  })
  codStatus?: CodReconciliationStatus;

  @Prop()
  codReconciledAt?: Date;

  @Prop()
  codReconciledBatch?: string;

  @Prop()
  codDiscrepancyReason?: string;

  createdAt: Date;
  updatedAt: Date;
}

export const OrderSchema = SchemaFactory.createForClass(Order);

// BE-08 & FIX-2.4: Indexes for order queries
OrderSchema.index({ customer: 1, createdAt: -1 });
OrderSchema.index({ orderStatus: 1 });
OrderSchema.index({ createdAt: -1 });
OrderSchema.index({ revenueRecognizedAt: -1 });
OrderSchema.index({ promotionCode: 1 });
// BE-06: Specialized Compound Indexes for auto-cancelling expired orders and 2h warnings (IXSCAN)
OrderSchema.index({ orderStatus: 1, paymentMethod: 1, createdAt: 1 });
OrderSchema.index({ orderStatus: 1, autoCancelWarningSentAt: 1, createdAt: 1 });
// BE-10: each phone can occupy only a bounded set of pending guest slots.
// The slot is released automatically when orderStatus leaves PENDING because
// the document no longer participates in this partial unique index.
OrderSchema.index(
  { guestPhoneKey: 1, guestPendingSlot: 1 },
  {
    unique: true,
    partialFilterExpression: {
      guestPhoneKey: { $type: 'string' },
      guestPendingSlot: { $type: 'number' },
      orderStatus: OrderStatus.PENDING,
    },
  },
);
OrderSchema.index(
  { customer: 1, idempotencyKeyHash: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKeyHash: { $type: 'string' } },
  },
);
