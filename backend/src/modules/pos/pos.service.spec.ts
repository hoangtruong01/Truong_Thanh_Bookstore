/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { PosService } from './pos.service';
import {
  POSOrder,
  POSOrderStatus,
  POSCustomerType,
  POSItemCondition,
} from './schemas/pos-order.schema';
import { Product } from '../products/schemas/product.schema';
import {
  Inventory,
  InventoryTransaction,
} from '../inventory/schemas/inventory.schema';
import { ProductsService } from '../products/products.service';
import { InventoryService } from '../inventory/inventory.service';
import { UsersService } from '../users/users.service';
import { Types } from 'mongoose';
import {
  PaymentMethod,
  PaymentStatus,
  ProductStatus,
  StaffPermission,
  UserRole,
} from '../../common/enums';
import {
  CustomerReceivable,
  CustomerReceivableStatus,
} from '../finance/schemas/customer-receivable.schema';
import { CustomerCreditService } from '../finance/services/customer-credit.service';
import {
  CashAccount,
  CashAccountType,
} from '../finance/schemas/cash-account.schema';
import {
  CashEntry,
  CashEntryDirection,
  CashEntryCategory,
  CashEntryStatus,
} from '../finance/schemas/cash-entry.schema';
import { FinanceService } from '../finance/finance.service';
import { POSShift } from './dto/pos.dto';
import * as bcrypt from 'bcrypt';

// SEC-006: mật khẩu Quản lý trong CSDL luôn là bcrypt hash
const ADMIN_PASSWORD_HASH = bcrypt.hashSync('adminPassword123', 4);

describe('PosService (POS-01 to POS-12 & SPRINT 1 NEW-001 -> NEW-006)', () => {
  let service: PosService;
  let mockPOSOrderModel: any;
  let mockProductModel: any;
  let mockInventoryModel: any;
  let mockTransactionModel: any;
  let mockConnection: any;
  let mockSession: any;
  let mockProductsService: any;
  let mockInventoryService: any;
  let mockUsersService: any;
  let mockCountersCollection: any;
  let mockReceivableModel: any;
  let mockCustomerCreditService: any;
  let mockCashAccountModel: any;
  let mockCashEntryModel: any;
  let mockFinanceService: any;

  const cashierUser = {
    _id: '507f1f77bcf86cd799439011',
    fullName: 'Nguyễn Thu Ngân',
    role: UserRole.STAFF,
    permissions: [StaffPermission.POS_ACCESS],
  };

  const cashierWithOverridePerm = {
    _id: '507f1f77bcf86cd799439012',
    fullName: 'Lê Giám Sát Ca',
    role: UserRole.STAFF,
    permissions: [
      StaffPermission.POS_ACCESS,
      StaffPermission.POS_OVERRIDE_DISCOUNT,
    ],
  };

  const adminUser = {
    _id: '507f1f77bcf86cd799439099',
    fullName: 'Trần Quản Lý',
    role: UserRole.ADMIN,
    permissions: [],
  };

  const sampleProduct = {
    _id: new Types.ObjectId('507f1f77bcf86cd799439022'),
    name: 'Bút bi Thiên Long TL-027',
    sku: 'SP000001',
    barcode: '8935001234567',
    price: 5000,
    discountPrice: 0,
    wholesalePrice: 4000,
    wholesaleMinQuantity: 20,
    stock: 50,
    unit: 'cây',
    status: ProductStatus.ACTIVE,
    isDeleted: false,
    unitConversions: [
      { unit: 'hộp', ratio: 20, price: 90000, barcode: '8935001234568' },
    ],
  };

  const sampleProduct2 = {
    _id: new Types.ObjectId('507f1f77bcf86cd799439033'),
    name: 'Vở Campus B5 200 trang',
    sku: 'SP000002',
    barcode: '8935001234599',
    price: 25000,
    discountPrice: 0,
    wholesalePrice: 20000,
    wholesaleMinQuantity: 5,
    stock: 40,
    unit: 'cuốn',
    status: ProductStatus.ACTIVE,
    isDeleted: false,
    unitConversions: [],
  };

  const sampleInventory = {
    _id: new Types.ObjectId(),
    product: sampleProduct._id,
    currentStock: 50,
    costPrice: 3000,
  };

  beforeEach(async () => {
    mockCountersCollection = {
      findOneAndUpdate: jest.fn().mockResolvedValue({ seq: 1 }),
      findOne: jest.fn().mockResolvedValue({ seq: 1 }),
      updateOne: jest.fn().mockResolvedValue({}),
    };

    mockPOSOrderModel = {
      create: jest
        .fn()
        .mockImplementation((docs) =>
          Promise.resolve(
            docs.map((d: any) => ({ ...d, _id: new Types.ObjectId() })),
          ),
        ),
      findOne: jest.fn().mockReturnValue({
        session: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue(null),
      }),
      findById: jest.fn().mockReturnValue({
        session: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue(null),
      }),
      find: jest.fn(),
      countDocuments: jest.fn().mockReturnValue({
        session: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue(0),
      }),
      db: {
        collection: jest.fn().mockReturnValue(mockCountersCollection),
      },
    };

    mockProductModel = {
      findById: jest.fn().mockImplementation((id: any) => {
        const idStr = id?.toString();
        let prod = sampleProduct;
        if (idStr === sampleProduct2._id.toString()) {
          prod = sampleProduct2;
        }
        return {
          exec: jest.fn().mockResolvedValue({ ...prod }),
        };
      }),
      find: jest.fn().mockReturnValue({
        select: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        lean: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue([{ ...sampleProduct }]),
      }),
    };

    mockInventoryModel = {
      findOne: jest.fn().mockReturnValue({
        session: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue({ ...sampleInventory }),
      }),
    };

    mockTransactionModel = {
      create: jest.fn().mockResolvedValue([]),
    };

    mockSession = {
      startTransaction: jest.fn(),
      commitTransaction: jest.fn(),
      abortTransaction: jest.fn(),
      endSession: jest.fn(),
    };

    mockConnection = {
      startSession: jest.fn().mockResolvedValue(mockSession),
    };

    mockProductsService = {
      deductStock: jest.fn().mockResolvedValue(undefined),
      incrementSold: jest.fn().mockResolvedValue(undefined),
      updateStock: jest.fn().mockResolvedValue(undefined),
    };

    mockInventoryService = {
      recordExternalMovement: jest.fn().mockResolvedValue(undefined),
    };

    mockUsersService = {
      findById: jest.fn().mockImplementation((id: string) => {
        if (id === adminUser._id) {
          return Promise.resolve({
            _id: new Types.ObjectId(adminUser._id),
            fullName: adminUser.fullName,
            role: adminUser.role,
            status: true,
            permissions: [],
          });
        }
        return Promise.resolve(null);
      }),
      findByIdWithPassword: jest.fn().mockImplementation((id: string) => {
        if (id === adminUser._id) {
          return Promise.resolve({
            _id: new Types.ObjectId(adminUser._id),
            fullName: adminUser.fullName,
            role: adminUser.role,
            status: true,
            permissions: [],
            password: ADMIN_PASSWORD_HASH,
          });
        }
        if (id === '507f1f77bcf86cd799439011') {
          return Promise.resolve({
            _id: new Types.ObjectId('507f1f77bcf86cd799439011'),
            fullName: 'Locked Admin',
            role: UserRole.ADMIN,
            status: false,
            permissions: [],
            password: ADMIN_PASSWORD_HASH,
          });
        }
        return Promise.resolve(null);
      }),
    };

    mockReceivableModel = {
      create: jest.fn().mockImplementation((docs) =>
        Promise.resolve(
          docs.map((d: any) => ({
            _id: new Types.ObjectId(),
            ...d,
            save: jest.fn().mockResolvedValue(d),
          })),
        ),
      ),
      findById: jest.fn(),
      updateOne: jest.fn().mockReturnValue({
        session: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
      }),
    };

    mockCustomerCreditService = {
      checkCreditEligibility: jest.fn().mockResolvedValue({
        eligible: true,
        profile: {
          creditLimit: 50000000,
          currentExposure: 0,
          paymentTermDays: 30,
        },
        dueDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      }),
      reserveCreditExposureAtomic: jest.fn().mockResolvedValue({}),
      releaseCreditExposureAtomic: jest.fn().mockResolvedValue(undefined),
      getProfile: jest.fn().mockResolvedValue({ paymentTermDays: 30 }),
    };

    mockCashAccountModel = {
      findOne: jest.fn().mockReturnValue({
        session: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue({
          _id: new Types.ObjectId(),
          code: 'TIEN_MAT',
          name: 'Quỹ tiền mặt quầy',
          type: CashAccountType.CASH_DRAWER,
          currentBalance: 5000000,
        }),
      }),
      findById: jest.fn(),
    };

    mockCashEntryModel = {
      create: jest.fn(),
      find: jest.fn().mockReturnValue({
        sort: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue([]),
      }),
      findOne: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      }),
    };

    mockFinanceService = {
      createEntry: jest.fn().mockResolvedValue({
        _id: new Types.ObjectId(),
        entryCode: 'PT261101-0001',
        amount: 500000,
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PosService,
        { provide: getModelToken(POSOrder.name), useValue: mockPOSOrderModel },
        { provide: getModelToken(Product.name), useValue: mockProductModel },
        {
          provide: getModelToken(Inventory.name),
          useValue: mockInventoryModel,
        },
        {
          provide: getModelToken(InventoryTransaction.name),
          useValue: mockTransactionModel,
        },
        { provide: 'DatabaseConnection', useValue: mockConnection },
        { provide: ProductsService, useValue: mockProductsService },
        { provide: InventoryService, useValue: mockInventoryService },
        { provide: UsersService, useValue: mockUsersService },
        {
          provide: getModelToken(CustomerReceivable.name),
          useValue: mockReceivableModel,
        },
        {
          provide: CustomerCreditService,
          useValue: mockCustomerCreditService,
        },
        {
          provide: getModelToken(CashAccount.name),
          useValue: mockCashAccountModel,
        },
        {
          provide: getModelToken(CashEntry.name),
          useValue: mockCashEntryModel,
        },
        {
          provide: FinanceService,
          useValue: mockFinanceService,
        },
      ],
    }).compile();

    service = module.get<PosService>(PosService);
  });

  describe('createPOSOrder (POS-01, POS-03, TT-021)', () => {
    it('should successfully create POS order and deduct stock atomically', async () => {
      const dto = {
        items: [
          {
            productId: sampleProduct._id.toString(),
            quantity: 3,
            unit: 'cây',
          },
        ],
        customerName: 'Khách mua tại quầy',
        paymentMethod: PaymentMethod.CASH,
        cashGiven: 20000,
      };

      const result = await service.createPOSOrder(dto, cashierUser);

      expect(result).toBeDefined();
      expect(result.invoiceCode).toMatch(/^HD\d{6}-\d{4}$/);
      expect(result.subtotal).toBe(15000); // 3 * 5000
      expect(result.finalAmount).toBe(15000);
      expect(result.changeGiven).toBe(5000); // 20000 - 15000
      expect(mockProductsService.deductStock).toHaveBeenCalledWith(
        sampleProduct._id.toString(),
        3,
        expect.anything(),
      );
      expect(mockProductsService.incrementSold).toHaveBeenCalledWith(
        sampleProduct._id.toString(),
        3,
        expect.anything(),
      );
      expect(mockTransactionModel.create).toHaveBeenCalled();
      // DI-02b: phiếu xuất bán POS chụp giá vốn lúc bán (đơn vị cơ bản).
      const saleDoc = mockTransactionModel.create.mock.calls
        .flatMap((c: any[]) => (Array.isArray(c[0]) ? c[0] : [c[0]]))
        .find((d: any) => d.type === 'SALE');
      expect(saleDoc.costPrice).toBe(3000);
    });

    it('should throw BadRequestException when requested quantity exceeds available stock (POS-03)', async () => {
      mockInventoryModel.findOne.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({ currentStock: 2 }),
      });

      const dto = {
        items: [
          {
            productId: sampleProduct._id.toString(),
            quantity: 5,
          },
        ],
      };

      await expect(
        service.createPOSOrder(dto as any, cashierUser),
      ).rejects.toThrow(BadRequestException);
      expect(mockProductsService.deductStock).not.toHaveBeenCalled();
    });

    it('should handle unit conversion and deduct base quantity (POS-05)', async () => {
      const dto = {
        items: [
          {
            productId: sampleProduct._id.toString(),
            quantity: 2,
            unit: 'hộp',
          },
        ],
      };

      const result = await service.createPOSOrder(dto, cashierUser);

      expect(result).toBeDefined();
      expect(result.items[0].conversionRatio).toBe(20);
      expect(result.items[0].baseQuantity).toBe(40);
      expect(result.items[0].unitPrice).toBe(90000); // Custom box price
      expect(result.subtotal).toBe(180000); // 2 * 90000
      expect(mockProductsService.deductStock).toHaveBeenCalledWith(
        sampleProduct._id.toString(),
        40,
        expect.anything(),
      );
    });

    it('should automatically apply wholesale price when customerType is WHOLESALE (POS-06)', async () => {
      const dto = {
        customerType: POSCustomerType.WHOLESALE,
        items: [
          {
            productId: sampleProduct._id.toString(),
            quantity: 5,
            unit: 'cây',
          },
        ],
      };

      const result = await service.createPOSOrder(dto, cashierUser);

      expect(result).toBeDefined();
      expect(result.items[0].unitPrice).toBe(4000); // wholesale price applied
      expect(result.subtotal).toBe(20000); // 5 * 4000
    });
  });

  describe('NEW-001 — Khóa quyền giảm giá tại quầy [P0]', () => {
    it('should block staff applying > 20% discount even if reason is entered, when manager has not approved', async () => {
      const dto = {
        items: [
          {
            productId: sampleProduct._id.toString(),
            quantity: 10,
            unit: 'cây',
          },
        ],
        discountAmount: 15000, // 15k out of 50k = 30% discount (> 20%)
        discountReason: 'Khách quen mua nhiều lần trong tuần',
      };

      await expect(
        service.createPOSOrder(dto as any, cashierUser),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should account for line item discounts + order discount when calculating total discount rate', async () => {
      // 10 cây * 5000 = 50,000đ
      // Line discount: 7,500đ (15%) -> lineTotal = 42,500đ
      // Order discount: 5,000đ (10% of 50,000)
      // Total discount: 12,500đ / 50,000đ = 25% (> 20%)
      const dto = {
        items: [
          {
            productId: sampleProduct._id.toString(),
            quantity: 10,
            unit: 'cây',
            discount: 7500,
          },
        ],
        discountAmount: 5000,
        discountReason: 'Giảm giá phối hợp',
      };

      await expect(
        service.createPOSOrder(dto as any, cashierUser),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should allow staff to apply > 20% discount when valid approvedById from manager is provided', async () => {
      const dto = {
        items: [
          {
            productId: sampleProduct._id.toString(),
            quantity: 10,
            unit: 'cây',
          },
        ],
        discountAmount: 15000, // 30%
        discountReason: 'Quản lý duyệt xả hàng',
        approvedById: adminUser._id,
        managerPassword: 'adminPassword123',
      };

      const result = await service.createPOSOrder(dto, cashierUser);
      expect(result).toBeDefined();
      expect(result.approvedBy?.toString()).toBe(adminUser._id);
      expect(result.approvedByName).toBe(adminUser.fullName);
      expect(result.totalDiscountPercent).toBe(30);
    });

    it('FIX-06-TC01: should block staff if approvedById is sent without managerPassword or approvalToken', async () => {
      const dto = {
        items: [
          {
            productId: sampleProduct._id.toString(),
            quantity: 10,
            unit: 'cây',
          },
        ],
        discountAmount: 15000, // 30%
        discountReason: 'Quản lý duyệt xả hàng',
        approvedById: adminUser._id,
      };

      await expect(
        service.createPOSOrder(dto as any, cashierUser),
      ).rejects.toThrow(ForbiddenException);
    });

    it('FIX-06-TC02: should block staff if managerPassword is incorrect', async () => {
      const dto = {
        items: [
          {
            productId: sampleProduct._id.toString(),
            quantity: 10,
            unit: 'cây',
          },
        ],
        discountAmount: 15000, // 30%
        discountReason: 'Quản lý duyệt xả hàng',
        approvedById: adminUser._id,
        managerPassword: 'wrongPassword',
      };

      await expect(
        service.createPOSOrder(dto as any, cashierUser),
      ).rejects.toThrow(ForbiddenException);
    });

    it('FIX-06-TC05: should block approval if manager account is disabled', async () => {
      const dto = {
        items: [
          {
            productId: sampleProduct._id.toString(),
            quantity: 10,
            unit: 'cây',
          },
        ],
        discountAmount: 15000, // 30%
        discountReason: 'Quản lý duyệt xả hàng',
        approvedById: '507f1f77bcf86cd799439011',
        managerPassword: 'adminPassword123',
      };

      await expect(
        service.createPOSOrder(dto as any, cashierUser),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should allow manager (ADMIN) to apply > 20% discount directly', async () => {
      const dto = {
        items: [
          {
            productId: sampleProduct._id.toString(),
            quantity: 10,
            unit: 'cây',
          },
        ],
        discountAmount: 25000, // 50% discount
        discountReason: 'Thanh lý hàng trưng bày',
      };

      const result = await service.createPOSOrder(dto, adminUser);
      expect(result).toBeDefined();
      expect(result.finalAmount).toBe(25000);
      expect(result.totalDiscountPercent).toBe(50);
    });

    it('should allow staff with POS_OVERRIDE_DISCOUNT permission to apply > 20% discount directly', async () => {
      const dto = {
        items: [
          {
            productId: sampleProduct._id.toString(),
            quantity: 10,
            unit: 'cây',
          },
        ],
        discountAmount: 15000, // 30%
        discountReason: 'Giám sát ca đồng ý',
      };

      const result = await service.createPOSOrder(dto, cashierWithOverridePerm);
      expect(result).toBeDefined();
      expect(result.finalAmount).toBe(35000);
    });

    it('should reject line item discount exceeding item gross amount', async () => {
      const dto = {
        items: [
          {
            productId: sampleProduct._id.toString(),
            quantity: 2, // 2 * 5000 = 10,000đ
            unit: 'cây',
            discount: 15000, // Exceeds 10,000đ
          },
        ],
      };

      await expect(
        service.createPOSOrder(dto as any, cashierUser),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject negative, NaN or Infinity discounts', async () => {
      const dtoNegative = {
        items: [
          {
            productId: sampleProduct._id.toString(),
            quantity: 2,
            discount: -5000,
          },
        ],
      };
      await expect(
        service.createPOSOrder(dtoNegative as any, cashierUser),
      ).rejects.toThrow(BadRequestException);

      const dtoNaN = {
        items: [{ productId: sampleProduct._id.toString(), quantity: 2 }],
        discountAmount: NaN,
      };
      await expect(
        service.createPOSOrder(dtoNaN as any, cashierUser),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('NEW-002 — Không tin tỷ lệ quy đổi đơn vị do client gửi [P0]', () => {
    it('should reject client forged conversion ratio that differs from DB configuration', async () => {
      // Product box ratio is 20 in DB, but client submits conversionRatio = 1
      const dto = {
        items: [
          {
            productId: sampleProduct._id.toString(),
            quantity: 2,
            unit: 'hộp',
            conversionRatio: 1, // Fraudulent ratio
          },
        ],
      };

      await expect(
        service.createPOSOrder(dto as any, cashierUser),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject unconfigured unit submitted by client', async () => {
      const dto = {
        items: [
          {
            productId: sampleProduct._id.toString(),
            quantity: 2,
            unit: 'thùng_chưa_cấu_hình',
          },
        ],
      };

      await expect(
        service.createPOSOrder(dto as any, cashierUser),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject non-integer quantities for discrete countable units', async () => {
      const dto = {
        items: [
          {
            productId: sampleProduct._id.toString(),
            quantity: 1.5, // 1.5 cây bút is invalid
            unit: 'cây',
          },
        ],
      };

      await expect(
        service.createPOSOrder(dto as any, cashierUser),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject multi-line order with same product when total requested quantity exceeds stock', async () => {
      // sampleProduct stock is 100. Let's request 60 + 50 = 110 cây
      const dto = {
        items: [
          {
            productId: sampleProduct._id.toString(),
            quantity: 60,
            unit: 'cây',
          },
          {
            productId: sampleProduct._id.toString(),
            quantity: 50,
            unit: 'cây',
          },
        ],
      };

      await expect(
        service.createPOSOrder(dto as any, cashierUser),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('NEW-004 — Phân bổ giảm giá và tính giá trị hàng trả [P0]', () => {
    it('should proportionally allocate order discount to items so sum of effective totals matches finalAmount exactly', async () => {
      // Item 1: 10 cây * 5000 = 50,000đ
      // Item 2: 2 cuốn * 25000 = 50,000đ
      // Subtotal = 100,000đ, Order discount = 20,000đ -> Final = 80,000đ
      const dto = {
        items: [
          {
            productId: sampleProduct._id.toString(),
            quantity: 10,
            unit: 'cây',
          },
          {
            productId: sampleProduct2._id.toString(),
            quantity: 2,
            unit: 'cuốn',
          },
        ],
        discountAmount: 20000,
        discountReason: 'Khuyến mãi thành viên',
      };

      const result = await service.createPOSOrder(dto, adminUser);
      expect(result).toBeDefined();
      expect(result.subtotal).toBe(100000);
      expect(result.finalAmount).toBe(80000);

      const item1 = result.items[0];
      const item2 = result.items[1];

      // Each line had 50k/100k (50%), so each receives 10k allocated discount
      expect(item1.allocatedOrderDiscount).toBe(10000);
      expect(item1.effectiveLineTotal).toBe(40000);
      expect(item1.netUnitPrice).toBe(4000); // 40,000 / 10

      expect(item2.allocatedOrderDiscount).toBe(10000);
      expect(item2.effectiveLineTotal).toBe(40000);
      expect(item2.netUnitPrice).toBe(20000); // 40,000 / 2

      expect(item1.effectiveLineTotal + item2.effectiveLineTotal).toBe(
        result.finalAmount,
      );
    });

    it('DI-12-RND: chiết khấu dòng và chiết khấu đơn lẻ được làm tròn về số nguyên VND', async () => {
      const dto = {
        items: [
          {
            productId: sampleProduct._id.toString(),
            quantity: 10,
            unit: 'cây',
            discount: 1000.6,
          },
          {
            productId: sampleProduct2._id.toString(),
            quantity: 2,
            unit: 'cuốn',
          },
        ],
        discountAmount: 2000.4,
        discountReason: 'Khuyến mãi thành viên',
      };

      const result = await service.createPOSOrder(dto, adminUser);
      expect(result.items[0].discount).toBe(1001);
      expect(result.items[0].lineTotal).toBe(48999);
      expect(result.subtotal).toBe(98999);
      expect(result.discountAmount).toBe(2000);
      expect(result.finalAmount).toBe(96999);
      for (const it of result.items) {
        expect(Number.isInteger(it.lineTotal)).toBe(true);
        expect(Number.isInteger(it.allocatedOrderDiscount)).toBe(true);
        expect(Number.isInteger(it.effectiveLineTotal)).toBe(true);
      }
      expect(
        result.items.reduce(
          (s: number, it: { effectiveLineTotal: number }) =>
            s + it.effectiveLineTotal,
          0,
        ),
      ).toBe(result.finalAmount);
    });

    it('should refund based on net discounted price rather than undiscounted gross price', async () => {
      // Two items: Subtotal 200,000đ, Discount 50,000đ, Final 150,000đ
      const order = {
        _id: new Types.ObjectId(),
        invoiceCode: 'HD261030-0088',
        status: POSOrderStatus.COMPLETED,
        subtotal: 200000,
        discountAmount: 50000,
        finalAmount: 150000,
        totalRefundedAmount: 0,
        items: [
          {
            product: sampleProduct._id,
            sku: sampleProduct.sku,
            name: sampleProduct.name,
            unit: 'cây',
            conversionRatio: 1,
            quantity: 20, // 20 * 5k = 100k
            unitPrice: 5000,
            lineTotal: 100000,
            allocatedOrderDiscount: 25000,
            effectiveLineTotal: 75000,
            netUnitPrice: 3750, // 75,000 / 20 = 3,750đ
            returnedQuantity: 0,
          },
          {
            product: sampleProduct2._id,
            sku: sampleProduct2.sku,
            name: sampleProduct2.name,
            unit: 'cuốn',
            conversionRatio: 1,
            quantity: 4, // 4 * 25k = 100k
            unitPrice: 25000,
            lineTotal: 100000,
            allocatedOrderDiscount: 25000,
            effectiveLineTotal: 75000,
            netUnitPrice: 18750, // 75,000 / 4 = 18,750đ
            returnedQuantity: 0,
          },
        ],
        refundHistory: [] as any[],
        save: jest.fn().mockResolvedValue(true),
      };

      mockPOSOrderModel.findById.mockReturnValue({
        session: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue(order),
      });

      // Customer returns 10 pens (out of 20)
      const refundDto1 = {
        items: [
          {
            productId: sampleProduct._id.toString(),
            quantity: 10,
            condition: POSItemCondition.GOOD,
          },
        ],
        reason: 'Khách đổi ý trả nửa số bút',
      };

      const res1 = await service.refundPOSOrder(
        order._id.toString(),
        refundDto1,
        adminUser,
      );
      // 10 * 3,750đ = 37,500đ (NOT 10 * 5,000đ = 50,000đ!)
      expect(res1.refundHistory[0].totalRefundAmount).toBe(37500);
      expect(res1.totalRefundedAmount).toBe(37500);

      // Now customer returns remaining 10 pens and all 4 notebooks
      const refundDto2 = {
        items: [
          {
            productId: sampleProduct._id.toString(),
            quantity: 10,
            condition: POSItemCondition.GOOD,
          },
          {
            productId: sampleProduct2._id.toString(),
            quantity: 4,
            condition: POSItemCondition.GOOD,
          },
        ],
        reason: 'Trả hết các món còn lại',
      };

      const res2 = await service.refundPOSOrder(
        order._id.toString(),
        refundDto2,
        adminUser,
      );
      // Pen remaining: 75,000 - 37,500 = 37,500đ
      // Notebook: 75,000đ
      // Second refund: 37,500 + 75,000 = 112,500đ
      // Total refunded across both: 37,500 + 112,500 = 150,000đ (matches finalAmount exactly!)
      expect(res2.totalRefundedAmount).toBe(150000);
      expect(res2.status).toBe(POSOrderStatus.RETURNED);
    });
  });

  describe('NEW-003 & NEW-005 — Chống hoàn trả trùng và tranh chấp đồng thời [P0]', () => {
    it('should reject returning more than sold quantity', async () => {
      const order = {
        _id: new Types.ObjectId(),
        invoiceCode: 'HD261030-0010',
        status: POSOrderStatus.COMPLETED,
        finalAmount: 50000,
        totalRefundedAmount: 0,
        items: [
          {
            product: sampleProduct._id,
            sku: sampleProduct.sku,
            name: sampleProduct.name,
            unit: 'cây',
            quantity: 10,
            lineTotal: 50000,
            effectiveLineTotal: 50000,
            netUnitPrice: 5000,
            returnedQuantity: 7, // Already returned 7
          },
        ],
        refundHistory: [] as any[],
        save: jest.fn().mockResolvedValue(true),
      };

      mockPOSOrderModel.findById.mockReturnValue({
        session: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue(order),
      });

      // Requesting 4 more when only 3 remain (10 - 7 = 3)
      const refundDto = {
        items: [
          {
            productId: sampleProduct._id.toString(),
            quantity: 4,
            condition: POSItemCondition.GOOD,
          },
        ],
        reason: 'Khách muốn trả thêm',
      };

      await expect(
        service.refundPOSOrder(order._id.toString(), refundDto, adminUser),
      ).rejects.toThrow(BadRequestException);
    });

    it('should perform safe idempotent replay on identical refund key without restocking twice', async () => {
      const existingRefundHash = service['computeRefundPayloadHash']({
        items: [
          {
            productId: sampleProduct._id.toString(),
            quantity: 2,
            condition: POSItemCondition.GOOD,
          },
        ],
        reason: 'Khách đổi trả hàng',
      });

      const order = {
        _id: new Types.ObjectId(),
        invoiceCode: 'HD261030-0011',
        status: POSOrderStatus.PARTIALLY_RETURNED,
        finalAmount: 50000,
        totalRefundedAmount: 10000,
        items: [
          {
            product: sampleProduct._id,
            sku: sampleProduct.sku,
            name: sampleProduct.name,
            unit: 'cây',
            quantity: 10,
            lineTotal: 50000,
            effectiveLineTotal: 50000,
            netUnitPrice: 5000,
            returnedQuantity: 2,
          },
        ],
        refundHistory: [
          {
            refundId: 'RF-001',
            idempotencyKey: 'refund-key-abc',
            payloadHash: existingRefundHash,
            totalRefundAmount: 10000,
            items: [],
          },
        ],
        save: jest.fn().mockResolvedValue(true),
      };

      mockPOSOrderModel.findById.mockReturnValue({
        session: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue(order),
      });

      const replayDto = {
        idempotencyKey: 'refund-key-abc',
        items: [
          {
            productId: sampleProduct._id.toString(),
            quantity: 2,
            condition: POSItemCondition.GOOD,
          },
        ],
        reason: 'Khách đổi trả hàng',
      };

      const res = await service.refundPOSOrder(
        order._id.toString(),
        replayDto,
        adminUser,
      );

      expect(res).toBe(order);
      // No stock update on replay
      expect(mockProductsService.updateStock).not.toHaveBeenCalled();
    });

    it('should throw ConflictException (409) when same refund key is sent with different payload', async () => {
      const order = {
        _id: new Types.ObjectId(),
        invoiceCode: 'HD261030-0012',
        status: POSOrderStatus.PARTIALLY_RETURNED,
        finalAmount: 50000,
        totalRefundedAmount: 10000,
        items: [
          {
            product: sampleProduct._id,
            quantity: 10,
            lineTotal: 50000,
            effectiveLineTotal: 50000,
            netUnitPrice: 5000,
            returnedQuantity: 2,
          },
        ],
        refundHistory: [
          {
            refundId: 'RF-001',
            idempotencyKey: 'refund-key-conflict',
            payloadHash: 'hash-original-refund',
            totalRefundAmount: 10000,
          },
        ],
        save: jest.fn().mockResolvedValue(true),
      };

      mockPOSOrderModel.findById.mockReturnValue({
        session: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue(order),
      });

      const conflictingDto = {
        idempotencyKey: 'refund-key-conflict',
        items: [
          {
            productId: sampleProduct._id.toString(),
            quantity: 5,
            condition: POSItemCondition.GOOD,
          },
        ],
        reason: 'Nội dung khác',
      };

      await expect(
        service.refundPOSOrder(order._id.toString(), conflictingDto, adminUser),
      ).rejects.toThrow(ConflictException);
    });

    it('should NOT restock sellable stock when item condition is DAMAGED', async () => {
      const order = {
        _id: new Types.ObjectId(),
        invoiceCode: 'HD261030-0013',
        status: POSOrderStatus.COMPLETED,
        finalAmount: 10000,
        totalRefundedAmount: 0,
        items: [
          {
            product: sampleProduct._id,
            sku: sampleProduct.sku,
            name: sampleProduct.name,
            unit: 'cây',
            conversionRatio: 1,
            quantity: 2,
            unitPrice: 5000,
            lineTotal: 10000,
            effectiveLineTotal: 10000,
            netUnitPrice: 5000,
            returnedQuantity: 0,
          },
        ],
        refundHistory: [] as any[],
        save: jest.fn().mockResolvedValue(true),
      };

      mockPOSOrderModel.findById.mockReturnValue({
        session: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue(order),
      });

      const refundDto = {
        items: [
          {
            productId: sampleProduct._id.toString(),
            quantity: 2,
            condition: POSItemCondition.DAMAGED,
          },
        ],
        reason: 'Bút bị hỏng mực do khách',
      };

      const res = await service.refundPOSOrder(
        order._id.toString(),
        refundDto,
        adminUser,
      );

      expect(res.status).toBe(POSOrderStatus.RETURNED);
      expect(mockProductsService.updateStock).not.toHaveBeenCalled();
      expect(mockTransactionModel.create).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({
            type: 'DAMAGE',
            change: 0,
          }),
        ]),
        expect.anything(),
      );
    });

    it('should accurately target matching unit when refunding order having multiple units of same product', async () => {
      const order = {
        _id: new Types.ObjectId(),
        invoiceCode: 'HD261030-0088',
        finalAmount: 185000,
        totalRefundedAmount: 0,
        status: POSOrderStatus.COMPLETED,
        items: [
          {
            product: sampleProduct._id,
            sku: 'TL-027',
            name: 'Bút bi Thiên Long TL-027',
            unit: 'cây',
            conversionRatio: 1,
            quantity: 5,
            lineTotal: 25000,
            effectiveLineTotal: 25000,
            netUnitPrice: 5000,
            returnedQuantity: 0,
          },
          {
            product: sampleProduct._id,
            sku: 'TL-027-BOX',
            name: 'Bút bi Thiên Long TL-027 (Hộp)',
            unit: 'hộp',
            conversionRatio: 20,
            quantity: 2,
            lineTotal: 160000,
            effectiveLineTotal: 160000,
            netUnitPrice: 80000,
            returnedQuantity: 0,
          },
        ],
        refundHistory: [] as any[],
        save: jest.fn().mockResolvedValue(true),
      };

      mockPOSOrderModel.findById.mockReturnValue({
        session: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue(order),
      });

      // Refund 1 hộp (not cây)
      const refundDto = {
        items: [
          {
            productId: sampleProduct._id.toString(),
            quantity: 1,
            unit: 'hộp',
            condition: POSItemCondition.GOOD,
          },
        ],
        reason: 'Khách thừa 1 hộp',
      };

      const res = await service.refundPOSOrder(
        order._id.toString(),
        refundDto,
        adminUser,
      );

      // Verify the hộp item was refunded (1 * 80000 = 80000)
      const boxItem = res.items.find((it: any) => it.unit === 'hộp');
      const penItem = res.items.find((it: any) => it.unit === 'cây');
      expect(boxItem?.returnedQuantity).toBe(1);
      expect(penItem?.returnedQuantity).toBe(0);
      expect(res.totalRefundedAmount).toBe(80000);
      expect(res.status).toBe(POSOrderStatus.PARTIALLY_RETURNED);
    });

    it('DI-03: multi-unit lines and a second refund round never reuse a ledger (reference, product, type) key', async () => {
      const order = {
        _id: new Types.ObjectId(),
        invoiceCode: 'HD261215-0001',
        finalAmount: 185000,
        totalRefundedAmount: 0,
        status: POSOrderStatus.COMPLETED,
        items: [
          {
            product: sampleProduct._id,
            sku: 'TL-027',
            name: 'Bút bi Thiên Long TL-027',
            unit: 'cây',
            conversionRatio: 1,
            quantity: 5,
            lineTotal: 25000,
            effectiveLineTotal: 25000,
            netUnitPrice: 5000,
            returnedQuantity: 0,
          },
          {
            product: sampleProduct._id,
            sku: 'TL-027-BOX',
            name: 'Bút bi Thiên Long TL-027 (Hộp)',
            unit: 'hộp',
            conversionRatio: 20,
            quantity: 2,
            lineTotal: 160000,
            effectiveLineTotal: 160000,
            netUnitPrice: 80000,
            returnedQuantity: 0,
          },
        ],
        refundHistory: [] as any[],
        save: jest.fn().mockResolvedValue(true),
      };
      mockPOSOrderModel.findById.mockReturnValue({
        session: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue(order),
      });
      mockTransactionModel.create.mockClear();

      // Đợt 1: trả cùng sản phẩm ở hai đơn vị tính trong một yêu cầu.
      await service.refundPOSOrder(
        order._id.toString(),
        {
          items: [
            {
              productId: sampleProduct._id.toString(),
              quantity: 1,
              unit: 'hộp',
              condition: POSItemCondition.GOOD,
            },
            {
              productId: sampleProduct._id.toString(),
              quantity: 2,
              unit: 'cây',
              condition: POSItemCondition.GOOD,
            },
          ],
          reason: 'Khách trả bớt',
        },
        adminUser,
      );
      // Đợt 2: trả tiếp cùng sản phẩm. Trước DI-03, dòng này trùng khóa với đợt 1.
      await service.refundPOSOrder(
        order._id.toString(),
        {
          items: [
            {
              productId: sampleProduct._id.toString(),
              quantity: 1,
              unit: 'cây',
              condition: POSItemCondition.GOOD,
            },
          ],
          reason: 'Khách trả thêm',
        },
        adminUser,
      );

      const ledgerDocs = mockTransactionModel.create.mock.calls.flatMap(
        (call: any[]) => (Array.isArray(call[0]) ? call[0] : [call[0]]),
      );
      const keys = ledgerDocs.map(
        (d: any) => `${d.reference}|${d.product?.toString()}|${d.type}`,
      );
      expect(ledgerDocs).toHaveLength(3);
      expect(new Set(keys).size).toBe(keys.length);
      for (const d of ledgerDocs) {
        expect(d.reference.startsWith('HD261215-0001-RF-')).toBe(true);
      }
      expect(order.refundHistory).toHaveLength(2);
    });
  });

  describe('NEW-005 — Khóa idempotency của phiếu POS theo nội dung request [P1]', () => {
    it('should return existing order on exact idempotent replay (same key, same payload)', async () => {
      const dto = {
        items: [{ productId: sampleProduct._id.toString(), quantity: 3 }],
        idempotencyKey: 'pos-idemp-001',
      };

      const expectedHash = service['computeOrderPayloadHash'](dto);

      const existingOrder = {
        _id: new Types.ObjectId(),
        invoiceCode: 'HD261030-0001',
        idempotencyKey: 'pos-idemp-001',
        payloadHash: expectedHash,
        finalAmount: 15000,
      };

      mockPOSOrderModel.findOne.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(existingOrder),
      });

      const result = await service.createPOSOrder(dto, cashierUser);
      expect(result).toEqual(existingOrder);
      expect(mockProductsService.deductStock).not.toHaveBeenCalled();
    });

    it('should throw ConflictException (409) if same idempotencyKey is used with different payload', async () => {
      const existingOrder = {
        _id: new Types.ObjectId(),
        invoiceCode: 'HD261030-0001',
        idempotencyKey: 'pos-idemp-002',
        payloadHash: 'hash-for-3-items',
        finalAmount: 15000,
      };

      mockPOSOrderModel.findOne.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(existingOrder),
      });

      // Different quantity (5 instead of 3)
      const alteredDto = {
        items: [{ productId: sampleProduct._id.toString(), quantity: 5 }],
        idempotencyKey: 'pos-idemp-002',
      };

      await expect(
        service.createPOSOrder(alteredDto, cashierUser),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('NEW-006 — Sửa mã hóa đơn POS bị tranh chấp [P1]', () => {
    it('should generate invoice code atomically from counters collection', async () => {
      mockCountersCollection.findOneAndUpdate.mockResolvedValueOnce({
        seq: 42,
      });

      const dto = {
        items: [{ productId: sampleProduct._id.toString(), quantity: 1 }],
      };

      const res = await service.createPOSOrder(dto, cashierUser);
      expect(res.invoiceCode).toMatch(/^HD\d{6}-0042$/);
      expect(mockCountersCollection.findOneAndUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          _id: expect.stringMatching(/^pos_invoice_HD\d{6}$/),
        }),
        { $inc: { seq: 1 } },
        expect.objectContaining({ upsert: true, returnDocument: 'after' }),
      );
    });
  });

  describe('NEW-007 — Quét mã vạch hộp/thùng nhận diện đúng đơn vị [P1]', () => {
    it('should correctly identify SKU match when keyword equals sku', async () => {
      const productWithConv = {
        _id: new Types.ObjectId(),
        name: 'Bút bi Thiên Long TL-027',
        sku: 'TL-027',
        barcode: '8935001234567',
        price: 5000,
        discountPrice: 0,
        unit: 'cây',
        unitConversions: [
          {
            unit: 'hộp',
            ratio: 20,
            price: 80000,
            barcode: '8935001234599',
          },
        ],
      };

      mockProductModel.find.mockReturnValueOnce({
        select: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        lean: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue([productWithConv]),
      } as any);

      const results = await service.searchProductsForPOS('TL-027');
      expect(results).toHaveLength(1);
      expect(results[0].matchType).toBe('SKU');
      expect(results[0].matchedUnit).toBe('cây');
      expect(results[0].matchedConversionRatio).toBe(1);
      expect(results[0].matchedPrice).toBe(5000);
    });

    it('should correctly identify UNIT_CONVERSION match when keyword equals box barcode', async () => {
      const productWithConv = {
        _id: new Types.ObjectId(),
        name: 'Bút bi Thiên Long TL-027',
        sku: 'TL-027',
        barcode: '8935001234567',
        price: 5000,
        discountPrice: 0,
        unit: 'cây',
        unitConversions: [
          {
            unit: 'hộp',
            ratio: 20,
            price: 80000,
            barcode: '8935001234599',
          },
        ],
      };

      mockProductModel.find.mockReturnValueOnce({
        select: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        lean: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue([productWithConv]),
      } as any);

      // Search with the box barcode '8935001234599'
      const results = await service.searchProductsForPOS('8935001234599');
      expect(results).toHaveLength(1);
      expect(results[0].matchType).toBe('UNIT_CONVERSION');
      expect(results[0].matchedUnit).toBe('hộp');
      expect(results[0].matchedConversionRatio).toBe(20);
      expect(results[0].matchedPrice).toBe(80000);
      expect(results[0].matchedBarcode).toBe('8935001234599');
    });
  });

  describe('NEW-008 & NEW-009 — Phân quyền POS và chống rò rỉ dữ liệu khách hàng (IDOR) [P1]', () => {
    it('should restrict cashier without POS_VIEW_ORDERS to only view their own orders in findAll', async () => {
      const findMock = jest.fn().mockReturnValue({
        sort: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue([]),
      });
      mockPOSOrderModel.find = findMock as any;
      mockPOSOrderModel.countDocuments.mockReturnValue({
        exec: jest.fn().mockResolvedValue(0),
      } as any);

      // Cashier has only POS_ACCESS
      await service.findAll({}, cashierUser);

      expect(findMock).toHaveBeenCalledWith(
        expect.objectContaining({
          cashier: new Types.ObjectId(cashierUser._id),
        }),
      );
    });

    it('should mask customer phone for staff without MANAGE_CUSTOMERS permission', async () => {
      const orderDoc = {
        toObject: () => ({
          _id: new Types.ObjectId(),
          invoiceCode: 'HD261030-0010',
          customerName: 'Nguyễn Văn A',
          customerPhone: '0901234567',
          items: [{ name: 'Bút', unitPrice: 5000, costPrice: 3000 }],
        }),
      };

      mockPOSOrderModel.find.mockReturnValueOnce({
        sort: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue([orderDoc]),
      } as any);
      mockPOSOrderModel.countDocuments.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(1),
      } as any);

      const res = await service.findAll({}, cashierUser);
      expect(res.data[0].customerPhone).toBe('090****567');
      expect(res.data[0].items[0].costPrice).toBeUndefined();
    });

    it('should throw ForbiddenException when cashier accesses another cashier order by ID (IDOR Protection)', async () => {
      const otherCashierId = new Types.ObjectId();
      const foreignOrder = {
        _id: new Types.ObjectId(),
        invoiceCode: 'HD261030-0999',
        cashier: otherCashierId,
        toObject: () => ({
          _id: new Types.ObjectId(),
          cashier: otherCashierId,
        }),
      };

      mockPOSOrderModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(foreignOrder),
      } as any);

      await expect(
        service.findById(foreignOrder._id.toString(), cashierUser),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should allow manager (ADMIN) to access any cashier order by ID', async () => {
      const otherCashierId = new Types.ObjectId();
      const foreignOrder = {
        _id: new Types.ObjectId(),
        invoiceCode: 'HD261030-0999',
        cashier: otherCashierId,
        toObject: () => ({
          _id: new Types.ObjectId(),
          cashier: otherCashierId,
          items: [{ name: 'Bút', costPrice: 3000 }],
          customerPhone: '0901234567',
        }),
      };

      mockPOSOrderModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(foreignOrder),
      } as any);

      const res = await service.findById(
        foreignOrder._id.toString(),
        adminUser,
      );
      expect(res.customerPhone).toBe('0901234567'); // Admin sees full phone
      expect(res.items[0].costPrice).toBe(3000); // Admin sees costPrice
    });
  });

  describe('getSessionReport (POS-10)', () => {
    it('should aggregate revenue, cash, transfer and refund totals correctly', async () => {
      const todayOrders = [
        {
          status: POSOrderStatus.COMPLETED,
          finalAmount: 100000,
          totalRefundedAmount: 0,
          paymentMethod: PaymentMethod.CASH,
          items: [{ quantity: 5, returnedQuantity: 0 }],
        },
        {
          status: POSOrderStatus.COMPLETED,
          finalAmount: 200000,
          totalRefundedAmount: 50000,
          paymentMethod: PaymentMethod.BANK_TRANSFER,
          items: [{ quantity: 10, returnedQuantity: 2 }],
        },
      ];

      mockPOSOrderModel.find.mockReturnValue({
        exec: jest.fn().mockResolvedValue(todayOrders),
      });

      const report = await service.getSessionReport({});

      expect(report.totalOrders).toBe(2);
      expect(report.totalRevenue).toBe(250000); // (100k - 0) + (200k - 50k)
      expect(report.cashTotal).toBe(100000);
      expect(report.transferTotal).toBe(150000);
      expect(report.totalRefundedAmount).toBe(50000);
      expect(report.refundedOrdersCount).toBe(1);
      expect(report.itemsSoldCount).toBe(13); // 5 + (10 - 2)
    });

    it('NEW-014: counts refunds executed during today shift even if original order was created on previous date', async () => {
      // Order created yesterday, but refunded today at 09:00 VN
      const yesterdayOrderRefundedToday = {
        invoiceCode: 'HD261029-0001',
        createdAt: new Date('2026-10-29T10:00:00.000Z'), // Yesterday
        status: POSOrderStatus.PARTIALLY_RETURNED,
        finalAmount: 500000,
        paymentMethod: PaymentMethod.CASH,
        refundHistory: [
          {
            refundId: 'REF-01',
            refundedAt: new Date('2026-10-30T02:30:00.000Z'), // 09:30 AM VN on 2026-10-30
            totalRefundAmount: 120000,
            actorName: 'Thu ngân A',
            items: [{ quantity: 1 }],
          },
        ],
      };

      // Today's new order sold at 08:00 VN
      const todayOrder = {
        invoiceCode: 'HD261030-0001',
        createdAt: new Date('2026-10-30T01:00:00.000Z'), // 08:00 AM VN
        status: POSOrderStatus.COMPLETED,
        finalAmount: 300000,
        paymentMethod: PaymentMethod.CASH,
        items: [{ quantity: 3, returnedQuantity: 0 }],
        refundHistory: [],
      };

      let findCallCount = 0;
      mockPOSOrderModel.find.mockImplementation((filter: any) => {
        findCallCount++;
        // Call 1 is salesFilter (finds todayOrder created in window)
        // Call 2 is refundFilter (finds yesterdayOrderRefundedToday having refund in window)
        if (filter.createdAt) {
          return { exec: jest.fn().mockResolvedValue([todayOrder]) } as any;
        }
        return {
          exec: jest.fn().mockResolvedValue([yesterdayOrderRefundedToday]),
        } as any;
      });

      const report = await service.getSessionReport({
        date: '2026-10-30',
        shift: POSShift.MORNING,
      });

      expect(report.shift).toBe('MORNING');
      expect(report.totalOrders).toBe(1); // 1 new order today
      expect(report.totalRefundedAmount).toBe(120000); // 120k refunded during today morning
      expect(report.totalRevenue).toBe(180000); // 300k - 120k = 180k
      expect(report.cashTotal).toBe(180000);
    });
  });

  describe('AR-01: Bán chịu công nợ tại quầy POS (Credit Sale & Receivables)', () => {
    it('AR-T01: Chặn bán chịu khi không cung cấp customerId', async () => {
      const dto = {
        paymentMethod: PaymentMethod.CREDIT,
        items: [{ productId: sampleProduct._id.toString(), quantity: 1 }],
      };

      await expect(
        service.createPOSOrder(dto as any, cashierUser),
      ).rejects.toThrow(BadRequestException);
    });

    it('AR-T01 & AR-T02: Gọi checkCreditEligibility & reserveCreditExposureAtomic khi bán chịu', async () => {
      const customerId = new Types.ObjectId().toString();
      const dto = {
        paymentMethod: PaymentMethod.CREDIT,
        customerId,
        items: [{ productId: sampleProduct._id.toString(), quantity: 2 }],
      };

      const order = await service.createPOSOrder(dto, cashierUser);
      expect(order).toBeDefined();
      expect(
        mockCustomerCreditService.checkCreditEligibility,
      ).toHaveBeenCalledWith(customerId, order.finalAmount);
      expect(
        mockCustomerCreditService.reserveCreditExposureAtomic,
      ).toHaveBeenCalledWith(customerId, order.finalAmount, expect.anything());
      expect(order.paymentStatus).toBe(PaymentStatus.UNPAID);
    });

    it('AR-T10: paymentStatus là PARTIALLY_PAID khi trả trước một phần', async () => {
      const customerId = new Types.ObjectId().toString();
      const dto = {
        paymentMethod: PaymentMethod.CREDIT,
        customerId,
        paidAmount: 20000,
        items: [{ productId: sampleProduct._id.toString(), quantity: 10 }],
      };

      const order = await service.createPOSOrder(dto, cashierUser);
      expect(order.paymentStatus).toBe(PaymentStatus.PARTIALLY_PAID);
      expect(order.paidAmount).toBe(20000);
      expect(order.remainingDebt).toBe(order.finalAmount - 20000);
    });

    it('AR-T09: Hoàn trả đơn hàng bán chịu giải phóng nợ và release exposure', async () => {
      const customerId = new Types.ObjectId();
      const receivableId = new Types.ObjectId();
      const creditOrder = {
        _id: new Types.ObjectId(),
        invoiceCode: 'HD-CREDIT-REFUND',
        finalAmount: 100000,
        paidAmount: 0,
        remainingDebt: 100000,
        customer: customerId,
        customerReceivable: receivableId,
        paymentMethod: PaymentMethod.CREDIT,
        items: [
          {
            product: sampleProduct._id,
            sku: sampleProduct.sku,
            name: sampleProduct.name,
            unit: 'cái',
            conversionRatio: 1,
            quantity: 10,
            effectiveLineTotal: 100000,
            netUnitPrice: 10000,
            returnedQuantity: 0,
          },
        ],
        refundHistory: [],
        totalRefundedAmount: 0,
        save: jest.fn().mockImplementation(function () {
          return Promise.resolve(this);
        }),
      };

      mockPOSOrderModel.findById.mockReturnValue({
        session: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue(creditOrder),
      });

      const mockReceivableDoc = {
        _id: receivableId,
        remainingAmount: 100000,
        status: CustomerReceivableStatus.UNPAID,
        save: jest.fn().mockImplementation(function () {
          return Promise.resolve(this);
        }),
      };

      mockReceivableModel.findById.mockReturnValue({
        session: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue(mockReceivableDoc),
      });

      const refundDto = {
        items: [
          {
            productId: sampleProduct._id.toString(),
            quantity: 5,
            condition: POSItemCondition.GOOD,
          },
        ],
        reason: 'Khách đổi ý trả bớt 5 cái',
      };

      const refundedOrder = await service.refundPOSOrder(
        creditOrder._id.toString(),
        refundDto,
        adminUser,
      );

      expect(refundedOrder).toBeDefined();
      expect(mockReceivableDoc.remainingAmount).toBe(50000);
      // DI-08: toàn bộ 50k trừ vào công nợ, không chi tiền
      const record: any = creditOrder.refundHistory[0];
      expect(record.debtReliefAmount).toBe(50000);
      expect(record.cashRefundAmount).toBe(0);
      expect(record.refundAccountType).toBeUndefined();
      expect(
        mockCustomerCreditService.releaseCreditExposureAtomic,
      ).toHaveBeenCalledWith(customerId.toString(), 50000, expect.anything());
    });
  });

  describe('TASK POS-CASH-01: Đồng bộ POS với sổ quỹ Cashbook và đối soát ca', () => {
    it('POS-CASH-T01: POS bán tiền mặt -> POSOrder + CashEntry IN + CashAccount tăng', async () => {
      const dto = {
        paymentMethod: PaymentMethod.CASH,
        items: [{ productId: sampleProduct._id.toString(), quantity: 1 }],
      };

      const order = await service.createPOSOrder(dto, cashierUser);
      expect(order).toBeDefined();
      expect(mockFinanceService.createEntry).toHaveBeenCalledWith(
        expect.objectContaining({
          direction: CashEntryDirection.IN,
          category: CashEntryCategory.POS_REVENUE,
          amount: order.finalAmount,
          referenceType: 'POS_ORDER',
          referenceId: order.invoiceCode,
        }),
        expect.anything(),
        expect.anything(),
      );
      expect(order.paymentMovements.length).toBe(1);
      expect(order.paymentMovements[0].method).toBe(PaymentMethod.CASH);
    });

    it('POS-CASH-T02: Khách chuyển khoản ngân hàng -> Tăng đúng bank account, không cộng quỹ tiền mặt', async () => {
      const mockBankAcc = {
        _id: new Types.ObjectId(),
        name: 'Tài khoản Vietcombank',
        type: CashAccountType.BANK_ACCOUNT,
        currentBalance: 10000000,
      };

      mockCashAccountModel.findOne.mockReturnValue({
        session: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue(mockBankAcc),
      });

      const dto = {
        paymentMethod: PaymentMethod.BANK_TRANSFER,
        items: [{ productId: sampleProduct._id.toString(), quantity: 1 }],
      };

      const order = await service.createPOSOrder(dto, cashierUser);
      expect(order).toBeDefined();
      expect(mockFinanceService.createEntry).toHaveBeenCalledWith(
        expect.objectContaining({
          account: mockBankAcc._id.toString(),
          direction: CashEntryDirection.IN,
          category: CashEntryCategory.POS_REVENUE,
        }),
        expect.anything(),
        expect.anything(),
      );
      expect(order.paymentMovements[0].method).toBe(
        PaymentMethod.BANK_TRANSFER,
      );
      expect(order.paymentMovements[0].account).toBe(mockBankAcc._id);
    });

    it('POS-CASH-T03: Bán chịu nợ (CREDIT) không trả trước -> Không tạo CashEntry, không tăng CashAccount', async () => {
      mockFinanceService.createEntry.mockClear();
      const customerId = new Types.ObjectId().toString();
      const dto = {
        paymentMethod: PaymentMethod.CREDIT,
        customerId,
        paidAmount: 0,
        items: [{ productId: sampleProduct._id.toString(), quantity: 2 }],
      };

      const order = await service.createPOSOrder(dto, cashierUser);
      expect(order).toBeDefined();
      expect(order.remainingDebt).toBe(order.finalAmount);
      // Không tạo bất kỳ CashEntry nào khi chưa thực thu
      expect(mockFinanceService.createEntry).not.toHaveBeenCalled();
      expect(order.paymentMovements.length).toBe(0);
    });

    it('POS-CASH-T04: Split payment (200k cash + 300k bank) -> Tạo 2 payment movements đúng account', async () => {
      const cashAccId = new Types.ObjectId();
      const bankAccId = new Types.ObjectId();

      mockCashAccountModel.findOne.mockImplementation((filter: any) => ({
        session: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue({
          _id:
            filter._id ||
            (filter.type === CashAccountType.BANK_ACCOUNT
              ? bankAccId
              : cashAccId),
          name:
            filter.type === CashAccountType.BANK_ACCOUNT
              ? 'Ngân hàng VCB'
              : 'Quỹ tiền mặt quầy',
          type: filter.type || CashAccountType.CASH_DRAWER,
        }),
      }));

      // sampleProduct wholesalePrice = 4,000đ -> qty 50 = 200,000đ
      const dto = {
        items: [{ productId: sampleProduct._id.toString(), quantity: 50 }],
        splitPayments: [
          {
            method: PaymentMethod.CASH,
            amount: 80000,
            accountId: cashAccId.toString(),
          },
          {
            method: PaymentMethod.BANK_TRANSFER,
            amount: 120000,
            accountId: bankAccId.toString(),
          },
        ],
      };

      const order = await service.createPOSOrder(dto, cashierUser);
      expect(order).toBeDefined();
      expect(order.paymentMovements.length).toBe(2);
      expect(order.paymentMovements[0].method).toBe(PaymentMethod.CASH);
      expect(order.paymentMovements[0].amount).toBe(80000);
      expect(order.paymentMovements[1].method).toBe(
        PaymentMethod.BANK_TRANSFER,
      );
      expect(order.paymentMovements[1].amount).toBe(120000);
    });

    it('POS-CASH-T05: Split payment không khớp finalAmount -> Bị từ chối BadRequestException', async () => {
      const dto = {
        items: [{ productId: sampleProduct._id.toString(), quantity: 10 }],
        splitPayments: [
          { method: PaymentMethod.CASH, amount: 40000 },
          { method: PaymentMethod.BANK_TRANSFER, amount: 50000 },
        ],
      };

      await expect(
        service.createPOSOrder(dto as any, cashierUser),
      ).rejects.toThrow(BadRequestException);
    });

    it('POS-CASH-T06: Lỗi ghi CashEntry sau khi trừ kho -> Transaction abort rollback toàn bộ', async () => {
      mockFinanceService.createEntry.mockRejectedValueOnce(
        new BadRequestException('Lỗi khóa số dư sổ quỹ'),
      );

      const dto = {
        paymentMethod: PaymentMethod.CASH,
        items: [{ productId: sampleProduct._id.toString(), quantity: 1 }],
      };

      await expect(
        service.createPOSOrder(dto as any, cashierUser),
      ).rejects.toThrow(BadRequestException);
      expect(mockSession.abortTransaction).toHaveBeenCalled();
    });

    it('POS-CASH-T07 & POS-CASH-T08: Hoàn tiền đơn hàng tạo CashEntry OUT từ sổ quỹ tương ứng', async () => {
      const mockDrawerAcc = {
        _id: new Types.ObjectId(),
        name: 'Quỹ tiền mặt quầy',
        type: CashAccountType.CASH_DRAWER,
        currentBalance: 5000000,
      };

      mockCashAccountModel.findOne.mockReturnValue({
        session: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue(mockDrawerAcc),
      });

      const cashOrder = {
        _id: new Types.ObjectId(),
        invoiceCode: 'HD-CASH-REFUND-01',
        finalAmount: 100000,
        paidAmount: 100000,
        remainingDebt: 0,
        paymentMethod: PaymentMethod.CASH,
        customerName: 'Khách lẻ',
        paymentMovements: [
          {
            method: PaymentMethod.CASH,
            amount: 100000,
            account: mockDrawerAcc._id,
          },
        ],
        items: [
          {
            product: sampleProduct._id,
            sku: sampleProduct.sku,
            name: sampleProduct.name,
            unit: 'cái',
            conversionRatio: 1,
            quantity: 10,
            effectiveLineTotal: 100000,
            netUnitPrice: 10000,
            returnedQuantity: 0,
          },
        ],
        refundHistory: [],
        totalRefundedAmount: 0,
        save: jest.fn().mockImplementation(function () {
          return Promise.resolve(this);
        }),
      };

      mockPOSOrderModel.findById.mockReturnValue({
        session: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue(cashOrder),
      });

      const refundDto = {
        items: [
          {
            productId: sampleProduct._id.toString(),
            quantity: 4,
            condition: POSItemCondition.GOOD,
          },
        ],
        reason: 'Khách trả bớt 4 cái',
      };

      const refunded = await service.refundPOSOrder(
        cashOrder._id.toString(),
        refundDto,
        adminUser,
      );
      expect(refunded).toBeDefined();
      // DI-08: bản ghi hoàn lưu phần chi tiền và loại sổ quỹ đã chi
      expect(cashOrder.refundHistory[0]).toEqual(
        expect.objectContaining({
          totalRefundAmount: 40000,
          debtReliefAmount: 0,
          cashRefundAmount: 40000,
          refundAccountType: CashAccountType.CASH_DRAWER,
        }),
      );
      expect(mockFinanceService.createEntry).toHaveBeenCalledWith(
        expect.objectContaining({
          direction: CashEntryDirection.OUT,
          category: CashEntryCategory.REFUND,
          amount: 40000,
          referenceType: 'POS_ORDER',
          referenceId: cashOrder.invoiceCode,
        }),
        expect.anything(),
        expect.anything(),
      );
    });

    it('POS-CASH-T10: Nhân viên không có quyền POS_REFUND -> Bị từ chối 403 ForbiddenException', async () => {
      const unauthorizedStaff = {
        _id: '507f1f77bcf86cd799439011',
        role: UserRole.STAFF,
        permissions: [StaffPermission.POS_ACCESS],
      };

      const refundDto = {
        items: [
          {
            productId: sampleProduct._id.toString(),
            quantity: 1,
            condition: POSItemCondition.GOOD,
          },
        ],
        reason: 'Khách muốn trả hàng',
      };

      await expect(
        service.refundPOSOrder(
          new Types.ObjectId().toString(),
          refundDto,
          unauthorizedStaff,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('POS-CASH-T09: Đóng ca POS -> Expected cash khớp chuẩn xác (opening + cashSales - cashRefunded)', async () => {
      const todayOrder = {
        invoiceCode: 'HD-TODAY-01',
        createdAt: new Date('2026-10-30T01:00:00.000Z'),
        status: POSOrderStatus.COMPLETED,
        finalAmount: 400000,
        paymentMethod: PaymentMethod.CASH,
        items: [{ quantity: 4, returnedQuantity: 0 }],
        refundHistory: [],
      };

      mockPOSOrderModel.find.mockReturnValue({
        exec: jest.fn().mockResolvedValue([todayOrder]),
      });

      const report = await service.getSessionReport({
        date: '2026-10-30',
        shift: POSShift.MORNING,
        openingCash: 500000,
        actualCash: 900000,
      });

      expect(report.openingCash).toBe(500000);
      expect(report.cashTotal).toBe(400000);
      expect(report.expectedCash).toBe(900000);
      expect(report.actualCash).toBe(900000);
      expect(report.variance).toBe(0);
    });

    it('POS-CASH-T11: Đối soát POSOrder với Cashbook -> Nhận diện chính xác cân đối và sai lệch', async () => {
      const order1 = {
        _id: new Types.ObjectId(),
        invoiceCode: 'HD-BALANCED-01',
        createdAt: new Date(),
        status: POSOrderStatus.COMPLETED,
        finalAmount: 200000,
        paymentMethod: PaymentMethod.CASH,
      };

      const order2Discrepant = {
        _id: new Types.ObjectId(),
        invoiceCode: 'HD-DISCREPANT-02',
        createdAt: new Date(),
        status: POSOrderStatus.COMPLETED,
        finalAmount: 300000,
        paymentMethod: PaymentMethod.CASH,
      };

      mockPOSOrderModel.find.mockReturnValue({
        sort: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([order1, order2Discrepant]),
        }),
      });

      mockCashEntryModel.find.mockReturnValue({
        exec: jest.fn().mockResolvedValue([
          {
            referenceType: 'POS_ORDER',
            referenceId: 'HD-BALANCED-01',
            direction: CashEntryDirection.IN,
            amount: 200000,
          },
        ]),
      });

      const result = await service.reconcilePOSWithCashbook({});
      expect(result.totalOrdersChecked).toBe(2);
      expect(result.matchedCount).toBe(1);
      expect(result.discrepancyCount).toBe(1);
      expect(result.isBalanced).toBe(false);
      expect(result.discrepancies[0].invoiceCode).toBe('HD-DISCREPANT-02');
      expect(result.discrepancies[0].difference).toBe(300000);
    });
  });
});
