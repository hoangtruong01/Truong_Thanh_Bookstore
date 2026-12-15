/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call */
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';
import { ConfigService } from '@nestjs/config';
import { LandingPageService } from './landing-page.service';
import { LandingPageController } from './landing-page.controller';
import { LandingPage } from './schemas/landing-page.schema';
import { Order } from '../orders/schemas/order.schema';
import { OrdersService } from '../orders/orders.service';
import { ProductsService } from '../products/products.service';
import { PaymentMethod } from '../../common/enums';

describe('LandingPageService (BE-03)', () => {
  let service: LandingPageService;
  let mockLandingPageModel: any;
  let mockOrderModel: any;
  let mockOrdersService: any;
  let mockProductsService: any;
  let mockConfigService: any;

  const mockLandingPageId = new Types.ObjectId().toString();
  const mockProductId = new Types.ObjectId().toString();

  const mockProduct = {
    _id: new Types.ObjectId(mockProductId),
    name: 'Sách Đắc Nhân Tâm',
    price: 100000,
    discountPrice: 80000,
    stock: 50,
    sold: 10,
    images: ['https://example.com/dac-nhan-tam.jpg'],
    isDeleted: false,
  };

  const mockLandingPage = {
    _id: new Types.ObjectId(mockLandingPageId),
    title: 'Landing Page Sách Hay',
    slug: 'sach-hay-giam-gia',
    status: true,
    price: 80000,
    originalPrice: 100000,
    productId: new Types.ObjectId(mockProductId),
    images: ['https://example.com/landing.jpg'],
    packages: [
      {
        name: 'Combo Tiết Kiệm',
        price: 75000,
        originalPrice: 100000,
        productId: new Types.ObjectId(mockProductId),
        isBestSeller: true,
      },
    ],
  };

  beforeEach(async () => {
    mockLandingPageModel = {
      find: jest.fn(),
      findOne: jest.fn(),
      findById: jest.fn(),
      create: jest.fn(),
      findByIdAndUpdate: jest.fn(),
      findByIdAndDelete: jest.fn(),
    };

    mockOrderModel = jest.fn();

    mockOrdersService = {
      create: jest.fn(),
      syncToGoogleSheet: jest.fn().mockResolvedValue(true),
    };

    mockProductsService = {
      findById: jest.fn(),
      findBySlug: jest.fn(),
      findAll: jest.fn(),
    };

    mockConfigService = {
      get: jest.fn().mockReturnValue('test-gemini-key'),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LandingPageService,
        {
          provide: getModelToken(LandingPage.name),
          useValue: mockLandingPageModel,
        },
        {
          provide: getModelToken(Order.name),
          useValue: mockOrderModel,
        },
        {
          provide: OrdersService,
          useValue: mockOrdersService,
        },
        {
          provide: ProductsService,
          useValue: mockProductsService,
        },
        {
          provide: ConfigService,
          useValue: mockConfigService,
        },
      ],
    }).compile();

    service = module.get<LandingPageService>(LandingPageService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('submitOrder (BE-03 Pipeline Integration)', () => {
    it('should route order through OrdersService.create with orderSource LANDING_PAGE and real productId', async () => {
      mockLandingPageModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(mockLandingPage),
      });
      mockProductsService.findById.mockResolvedValue(mockProduct);

      const createdMockOrder = {
        _id: new Types.ObjectId().toString(),
        orderCode: 'TT123456',
        total: 75000,
        orderSource: 'LANDING_PAGE',
      };
      mockOrdersService.create.mockResolvedValue(createdMockOrder);

      const dto = {
        landingPageId: mockLandingPageId,
        fullName: 'Nguyễn Văn A',
        phone: '0901234567',
        address: '123 Lê Lợi, Q.1, TP.HCM',
        packageName: 'Combo Tiết Kiệm',
        note: 'Giao giờ hành chính',
        idempotencyKey: 'idemp-key-landing-12345678',
      };

      const result = await service.submitOrder(dto);

      expect(mockLandingPageModel.findById).toHaveBeenCalledWith(
        mockLandingPageId,
      );
      expect(mockProductsService.findById).toHaveBeenCalledWith(mockProductId);
      expect(mockOrdersService.create).toHaveBeenCalledWith(
        expect.objectContaining({
          items: [
            expect.objectContaining({
              product: mockProductId,
              price: 75000,
              quantity: 1,
            }),
          ],
          shippingAddress: '123 Lê Lợi, Q.1, TP.HCM',
          phone: '0901234567',
          customerName: 'Nguyễn Văn A',
          paymentMethod: PaymentMethod.COD,
          orderSource: 'LANDING_PAGE',
          landingPageId: mockLandingPageId,
          idempotencyKey: 'idemp-key-landing-12345678',
        }),
      );
      expect(
        mockOrdersService.create.mock.calls[0][0].customerEmail,
      ).toBeUndefined();
      expect(mockOrdersService.syncToGoogleSheet).toHaveBeenCalledWith(
        createdMockOrder,
      );
      expect(result).toEqual(createdMockOrder);
    });

    it('should throw BadRequestException if landingPageId is invalid', async () => {
      await expect(
        service.submitOrder({
          landingPageId: 'invalid-id',
          fullName: 'Test',
          phone: '0901234567',
          address: 'Hà Nội',
          packageName: 'Gói 1',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw NotFoundException if landing page is not found', async () => {
      mockLandingPageModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });

      await expect(
        service.submitOrder({
          landingPageId: mockLandingPageId,
          fullName: 'Test',
          phone: '0901234567',
          address: 'Hà Nội',
          packageName: 'Gói 1',
        }),
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw BadRequestException if product is deleted or not found', async () => {
      mockLandingPageModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(mockLandingPage),
      });
      mockProductsService.findById.mockResolvedValue({
        ...mockProduct,
        isDeleted: true,
      });

      await expect(
        service.submitOrder({
          landingPageId: mockLandingPageId,
          fullName: 'Test',
          phone: '0901234567',
          address: 'Hà Nội',
          packageName: 'Combo Tiết Kiệm',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject an active landing package without a configured productId', async () => {
      mockLandingPageModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          ...mockLandingPage,
          productId: undefined,
          packages: [{ name: 'Unbound package', price: 75000 }],
        }),
      });

      await expect(
        service.submitOrder({
          landingPageId: mockLandingPageId,
          fullName: 'Test User',
          phone: '0901234567',
          address: 'Ha Noi',
          packageName: 'Unbound package',
        }),
      ).rejects.toThrow(BadRequestException);
      expect(mockProductsService.findById).not.toHaveBeenCalled();
      expect(mockProductsService.findBySlug).not.toHaveBeenCalled();
      expect(mockProductsService.findAll).not.toHaveBeenCalled();
    });

    it('SEC-021: should reject orders for an inactive (unpublished) landing page', async () => {
      mockLandingPageModel.findById.mockReturnValue({
        exec: jest
          .fn()
          .mockResolvedValue({ ...mockLandingPage, status: false }),
      });

      await expect(
        service.submitOrder({
          landingPageId: mockLandingPageId,
          fullName: 'Test User',
          phone: '0901234567',
          address: 'Ha Noi',
          packageName: 'Combo Tiết Kiệm',
        }),
      ).rejects.toThrow(NotFoundException);
      expect(mockProductsService.findById).not.toHaveBeenCalled();
      expect(mockOrdersService.create).not.toHaveBeenCalled();
    });

    it('SEC-021: should use the server-side configured package price, not client data', async () => {
      mockLandingPageModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(mockLandingPage),
      });
      mockProductsService.findById.mockResolvedValue(mockProduct);
      mockOrdersService.create.mockResolvedValue({ _id: 'o1' });

      await service.submitOrder({
        landingPageId: mockLandingPageId,
        fullName: 'Test User',
        phone: '0901234567',
        address: 'Ha Noi',
        packageName: 'Combo Tiết Kiệm',
        price: 1,
      } as any);

      expect(mockOrdersService.create.mock.calls[0][0].items[0].price).toBe(
        75000,
      );
    });

    it('SEC-021: submit-order endpoint should be throttled to 10 req / 60s', () => {
      // eslint-disable-next-line @typescript-eslint/unbound-method
      const handler = LandingPageController.prototype.submitOrder;
      expect(Reflect.getMetadata('THROTTLER:LIMITdefault', handler)).toBe(10);
      expect(Reflect.getMetadata('THROTTLER:TTLdefault', handler)).toBe(60000);
    });

    it('should reject a package name that is not configured on the page', async () => {
      mockLandingPageModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(mockLandingPage),
      });

      await expect(
        service.submitOrder({
          landingPageId: mockLandingPageId,
          fullName: 'Test User',
          phone: '0901234567',
          address: 'Ha Noi',
          packageName: 'Forged package',
        }),
      ).rejects.toThrow(BadRequestException);
      expect(mockOrdersService.create).not.toHaveBeenCalled();
    });
  });

  describe('generateSlug', () => {
    it('should convert Vietnamese text to clean slug', () => {
      const slug = service.generateSlug('Sách Đắc Nhân Tâm Giảm Giá 50%');
      expect(slug).toBe('sach-dac-nhan-tam-giam-gia-50');
    });
  });

  describe('generateLandingPage (AI-01 qua AI Gateway, BE-08 schema, MKT-AI-01)', () => {
    let mockGateway: {
      isAvailable: jest.Mock;
      assertCanStart: jest.Mock;
      generate: jest.Mock;
    };

    const aiText = (payload: unknown) => ({
      provider: 'gemini',
      model: 'test-model',
      text: JSON.stringify(payload),
      functionCalls: [],
      parts: [{ text: JSON.stringify(payload) }],
      usage: { inputTokens: 10, outputTokens: 20 },
    });

    beforeEach(() => {
      mockGateway = {
        isAvailable: jest.fn().mockReturnValue(true),
        assertCanStart: jest.fn().mockResolvedValue(undefined),
        generate: jest.fn(),
      };
      (service as any).aiGateway = mockGateway;
    });

    it('routes the call through AiGatewayService with feature + user context', async () => {
      mockGateway.generate.mockResolvedValue(
        aiText({
          description: 'Mô tả',
          packages: [{ name: 'Gói 1', price: 90000 }],
        }),
      );

      const result = await service.generateLandingPage(
        { title: 'Sách Hay', price: 90000, images: [] },
        '507f1f77bcf86cd799439011',
      );

      expect(result.description).toBe('Mô tả');
      expect(mockGateway.generate).toHaveBeenCalledWith(
        expect.objectContaining({ responseMimeType: 'application/json' }),
        {
          feature: 'landing-page.generate',
          userId: '507f1f77bcf86cd799439011',
        },
      );
    });

    it('strips AI-invented testimonials and unconfirmed original prices', async () => {
      mockGateway.generate.mockResolvedValue(
        aiText({
          description: 'Mô tả sách chuẩn SEO',
          packages: [
            {
              name: 'Gói 1',
              price: 90000,
              originalPrice: 200000,
              isBestSeller: true,
            },
          ],
          testimonials: [
            { authorName: 'Độc giả', content: 'Sách rất hay', rating: 5 },
          ],
        }),
      );

      const result = await service.generateLandingPage({
        title: 'Sách Hay',
        price: 90000,
        images: [],
      });

      expect(result.testimonials).toEqual([]);
      expect(result.packages[0]).not.toHaveProperty('originalPrice');
      expect(result.packages[0].name).toBe('Gói 1');
    });

    it('keeps an original price only when the store confirmed one above the selling price', async () => {
      mockGateway.generate.mockResolvedValue(
        aiText({
          packages: [{ name: 'Gói 1', price: 90000, originalPrice: 120000 }],
        }),
      );

      const result = await service.generateLandingPage({
        title: 'Sách Hay',
        price: 90000,
        originalPrice: 120000,
        images: [],
      });

      expect(result.packages[0].originalPrice).toBe(120000);
    });

    it('falls back to the template if AI output violates the schema', async () => {
      mockGateway.generate.mockResolvedValue(
        aiText({ description: 12345, packages: 'not-an-array' }),
      );

      const result = await service.generateLandingPage({
        title: 'Sách Fallback',
        price: 100000,
        images: [],
      });

      expect(result.isFallback).toBe(true);
      expect(result.fallbackReason).toBe('INVALID_OUTPUT');
      expect(Array.isArray(result.packages)).toBe(true);
      expect(result.packages.length).toBeGreaterThan(0);
    });

    it('falls back without calling the model when AI is not configured', async () => {
      mockGateway.isAvailable.mockReturnValue(false);

      const result = await service.generateLandingPage({
        title: 'Sách',
        price: 100000,
        images: [],
      });

      expect(mockGateway.generate).not.toHaveBeenCalled();
      expect(result.fallbackReason).toBe('NOT_CONFIGURED');
    });

    it('falls back when the daily AI limit is reached', async () => {
      mockGateway.assertCanStart.mockRejectedValue(new Error('limit'));

      const result = await service.generateLandingPage({
        title: 'Sách',
        price: 100000,
        images: [],
      });

      expect(mockGateway.generate).not.toHaveBeenCalled();
      expect(result.fallbackReason).toBe('LIMIT');
    });

    it('fallback template never fabricates reviews, original prices or discount claims', async () => {
      mockGateway.isAvailable.mockReturnValue(false);

      const result = await service.generateLandingPage({
        title: 'Vở học sinh',
        price: 100000,
        images: [],
      });

      expect(result.testimonials).toEqual([]);
      for (const pkg of result.packages) {
        expect(pkg.originalPrice).toBeUndefined();
      }
      expect(result.badgeText).not.toMatch(/%/);
    });
  });
});
