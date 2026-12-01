import { ConflictException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Types } from 'mongoose';
import { createHash } from 'crypto';
import { PaymentMethod } from '../../common/enums';
import { CheckoutService } from './services/checkout.service';
import { CreateOrderDto } from './dto/order.dto';

describe('BE-03: Guest Checkout Idempotency & Replay Verification Suite', () => {
  let checkoutService: CheckoutService;
  let orderModel: any;
  let productsService: any;
  let configService: ConfigService;

  beforeEach(() => {
    configService = new ConfigService({
      JWT_SECRET: 'test-jwt-secret-key-at-least-32-chars',
      ENABLED_PAYMENT_METHODS: 'COD',
    });

    orderModel = {
      findOne: jest.fn(),
    };

    productsService = {
      findByIds: jest.fn(),
    };

    checkoutService = new CheckoutService(
      orderModel,
      productsService,
      configService,
      {} as any, // promotionsService
      {} as any, // usersService
      {} as any, // orderInventoryService
      {} as any, // orderLoyaltyService
      {} as any, // orderNotificationService
    );
  });

  it('BE-03.1: Replaying identical intent returns guestAccessToken matching stored hash', async () => {
    const idempotencyKey = '550e8400-e29b-41d4-a716-446655440000';
    const derivedToken = checkoutService.deriveGuestAccessToken(idempotencyKey);
    const storedHash = createHash('sha256').update(derivedToken).digest('hex');

    const dto: CreateOrderDto = {
      items: [
        {
          product: '507f1f77bcf86cd799439011',
          name: 'Book A',
          price: 50000,
          quantity: 2,
        },
      ],
      shippingAddress: '123 Le Loi, District 1, HCMC',
      phone: '0901234567',
      paymentMethod: PaymentMethod.COD,
      idempotencyKey,
    };

    const payloadHash = checkoutService.computeOrderPayloadHash(dto);

    const existingOrder = {
      _id: new Types.ObjectId(),
      orderCode: 'TT260901ABCD',
      items: [
        {
          product: new Types.ObjectId('507f1f77bcf86cd799439011'),
          quantity: 2,
        },
      ],
      phone: '0901234567',
      shippingAddress: '123 Le Loi, District 1, HCMC',
      guestAccessTokenHash: storedHash,
      idempotencyPayloadHash: payloadHash,
      toObject: () => ({ orderCode: 'TT260901ABCD' }),
    };

    orderModel.findOne.mockReturnValue({
      select: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue(existingOrder),
      }),
    });

    const result = await checkoutService.create(dto);

    expect(result.replayed).toBe(true);
    expect(result.guestAccessToken).toBe(derivedToken);
    // Verify that hashing result.guestAccessToken matches storedHash
    const checkHash = createHash('sha256')
      .update(result.guestAccessToken)
      .digest('hex');
    expect(checkHash).toBe(storedHash);
  });

  it('BE-03.2: Reusing idempotency key with different payload throws ConflictException', async () => {
    const idempotencyKey = '550e8400-e29b-41d4-a716-446655440000';
    const originalDto: CreateOrderDto = {
      items: [
        {
          product: '507f1f77bcf86cd799439011',
          name: 'Book A',
          price: 50000,
          quantity: 2,
        },
      ],
      shippingAddress: '123 Le Loi, District 1, HCMC',
      phone: '0901234567',
      paymentMethod: PaymentMethod.COD,
      idempotencyKey,
    };
    const originalPayloadHash =
      checkoutService.computeOrderPayloadHash(originalDto);

    const differentDto: CreateOrderDto = {
      items: [
        {
          product: '507f1f77bcf86cd799439012',
          name: 'Book B',
          price: 100000,
          quantity: 5,
        },
      ], // Different product & qty!
      shippingAddress: '456 Nguyen Hue, District 1, HCMC', // Different address!
      phone: '0901234567',
      paymentMethod: PaymentMethod.COD,
      idempotencyKey,
    };

    const existingOrder = {
      _id: new Types.ObjectId(),
      orderCode: 'TT260901ABCD',
      items: [
        {
          product: new Types.ObjectId('507f1f77bcf86cd799439011'),
          quantity: 2,
        },
      ],
      phone: '0901234567',
      shippingAddress: '123 Le Loi, District 1, HCMC',
      idempotencyPayloadHash: originalPayloadHash,
      toObject: () => ({ orderCode: 'TT260901ABCD' }),
    };

    orderModel.findOne.mockReturnValue({
      select: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue(existingOrder),
      }),
    });

    await expect(checkoutService.create(differentDto)).rejects.toThrow(
      ConflictException,
    );
  });

  it('BE-006 / E2E-B3: Concurrent duplicate idempotency key hitting Mongo 11000 returns created order instead of 409', async () => {
    const idempotencyKey = '550e8400-e29b-41d4-a716-446655440099';
    const derivedToken = checkoutService.deriveGuestAccessToken(idempotencyKey);
    const storedHash = createHash('sha256').update(derivedToken).digest('hex');

    const dto: CreateOrderDto = {
      items: [
        {
          product: '507f1f77bcf86cd799439011',
          name: 'Book A',
          price: 50000,
          quantity: 2,
        },
      ],
      shippingAddress: '123 Le Loi, District 1, HCMC',
      phone: '0901234567',
      paymentMethod: PaymentMethod.COD,
      idempotencyKey,
    };

    const payloadHash = checkoutService.computeOrderPayloadHash(dto);
    const createdByWinner = {
      _id: new Types.ObjectId(),
      orderCode: 'TT260901RACE',
      items: [
        {
          product: new Types.ObjectId('507f1f77bcf86cd799439011'),
          quantity: 2,
        },
      ],
      phone: '0901234567',
      shippingAddress: '123 Le Loi, District 1, HCMC',
      guestAccessTokenHash: storedHash,
      idempotencyPayloadHash: payloadHash,
      toObject: () => ({ orderCode: 'TT260901RACE' }),
    };

    const raceOrderModel = Object.assign(
      jest.fn().mockImplementation((doc: Record<string, unknown>) => ({
        ...doc,
        save: jest.fn().mockRejectedValue(
          Object.assign(new Error('E11000 duplicate key error'), {
            code: 11000,
            keyPattern: { customer: 1, idempotencyKeyHash: 1 },
          }),
        ),
      })),
      {
        findOne: jest
          .fn()
          .mockReturnValueOnce({
            select: jest.fn().mockReturnValue({
              exec: jest.fn().mockResolvedValue(null),
            }),
          })
          .mockReturnValueOnce({
            select: jest.fn().mockReturnValue({
              exec: jest.fn().mockResolvedValue(createdByWinner),
            }),
          }),
        countDocuments: jest
          .fn()
          .mockReturnValue({ exec: jest.fn().mockResolvedValue(0) }),
        distinct: jest
          .fn()
          .mockReturnValue({ exec: jest.fn().mockResolvedValue([]) }),
      },
    );

    const raceProductsService = {
      findByIds: jest.fn().mockResolvedValue([
        {
          _id: new Types.ObjectId('507f1f77bcf86cd799439011'),
          name: 'Book A',
          price: 50000,
          discountPrice: 0,
          stock: 10,
          status: 'ACTIVE',
          isDeleted: false,
          images: [],
        },
      ]),
    };

    const raceService = new CheckoutService(
      raceOrderModel as unknown as ConstructorParameters<
        typeof CheckoutService
      >[0],
      raceProductsService as unknown as ConstructorParameters<
        typeof CheckoutService
      >[1],
      new ConfigService({
        JWT_SECRET: 'test-jwt-secret-key-at-least-32-chars',
        ENABLED_PAYMENT_METHODS: 'COD',
      }),
      {
        apply: jest.fn(),
        releaseUsage: jest.fn(),
      } as unknown as ConstructorParameters<typeof CheckoutService>[3],
      { findById: jest.fn() } as unknown as ConstructorParameters<
        typeof CheckoutService
      >[4],
      {
        deductOrderStock: jest.fn().mockResolvedValue([]),
        rollbackStock: jest.fn(),
      } as unknown as ConstructorParameters<typeof CheckoutService>[5],
      {
        validateAndSpendPoints: jest.fn(),
        refundLoyaltyPoints: jest.fn(),
      } as unknown as ConstructorParameters<typeof CheckoutService>[6],
      {
        notifyOrderCreated: jest.fn().mockResolvedValue(undefined),
        syncToGoogleSheet: jest.fn().mockResolvedValue(undefined),
      } as unknown as ConstructorParameters<typeof CheckoutService>[7],
    );

    const result = (await raceService.create(dto)) as {
      replayed?: boolean;
      orderCode?: string;
      guestAccessToken?: string;
    };
    expect(result.replayed).toBe(true);
    expect(result.orderCode).toBe('TT260901RACE');
    expect(result.guestAccessToken).toBe(derivedToken);
  });
});
