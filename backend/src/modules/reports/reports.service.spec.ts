/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { Types } from 'mongoose';
import { ReportsService } from './reports.service';
import { OrdersService } from '../orders/orders.service';
import { ProductsService } from '../products/products.service';
import { InventoryService } from '../inventory/inventory.service';
import { CustomersService } from '../customers/customers.service';
import { OrderStatus } from '../../common/enums';
import { RevenueMetricsService } from './revenue/revenue-metrics.service';

describe('ReportsService', () => {
  let service: ReportsService;
  let mockOrdersService: any;
  let mockProductsService: any;
  let mockInventoryService: any;
  let mockCustomersService: any;
  let mockRevenueMetrics: {
    getDailyRows: jest.Mock;
    getCategoryRevenue: jest.Mock;
  };

  /** Fake Mongoose model: find(filter).select().lean().exec() → docs chosen by filter. */
  const fakeModel = (pick: (filter: Record<string, any>) => unknown[]) => ({
    find: jest.fn((filter: Record<string, any>) => ({
      select: jest.fn(() => ({
        lean: jest.fn(() => ({
          exec: jest.fn(() => Promise.resolve(pick(filter))),
        })),
      })),
    })),
  });
  const isRefundQuery = (filter: Record<string, any>) =>
    'refundHistory.refundedAt' in filter;

  beforeEach(async () => {
    mockRevenueMetrics = {
      getDailyRows: jest.fn().mockResolvedValue({
        includeShipping: true,
        rows: [{ _id: '2026-08-30', total: 1500000, count: 3 }],
      }),
      getCategoryRevenue: jest.fn().mockResolvedValue({
        includeShipping: true,
        definition: 'x',
        limitations: [],
        rows: [
          {
            category: 'Sách Kỹ Năng',
            revenue: 12750000,
            sales: 13000000,
            refund: 250000,
          },
        ],
      }),
    };
    mockOrdersService = {
      getTodayRevenue: jest.fn().mockResolvedValue(1500000),
      count: jest.fn().mockResolvedValue(120),
      getRecent: jest.fn().mockResolvedValue([
        {
          _id: 'order1',
          orderCode: 'TTB-001',
          total: 500000,
          customerName: 'Khách A',
          orderStatus: OrderStatus.PENDING,
          createdAt: new Date(),
        },
      ]),
      getRevenueByDateRange: jest
        .fn()
        .mockResolvedValue([
          { _id: '2026-08-30', totalRevenue: 1500000, orderCount: 3 },
        ]),
      getStatusDistribution: jest.fn().mockResolvedValue({
        [OrderStatus.PENDING]: 5,
        [OrderStatus.CONFIRMED]: 10,
        [OrderStatus.DELIVERED]: 80,
      }),
      getAov: jest.fn().mockResolvedValue(250000),
      getVoucherEffectiveness: jest.fn().mockResolvedValue({}),
      getCategoryRevenue: jest
        .fn()
        .mockResolvedValue([{ category: 'Sách Kỹ Năng', revenue: 12750000 }]),
      getGrowthStats: jest.fn().mockResolvedValue({
        currentRevenue: 25000000,
        previousRevenue: 20000000,
        revenueGrowthRate: 25.0,
        currentOrders: 150,
        previousOrders: 120,
        ordersGrowthRate: 25.0,
      }),
    };

    mockProductsService = {
      count: jest.fn().mockResolvedValue(450),
      getBestSelling: jest.fn().mockResolvedValue([
        {
          _id: 'prod1',
          name: 'Đắc Nhân Tâm',
          sold: 150,
          price: 85000,
          category: { name: 'Sách Kỹ Năng' },
        },
      ]),
    };

    mockInventoryService = {
      getLowStockCount: jest.fn().mockResolvedValue(4),
      getLowStock: jest.fn().mockResolvedValue([
        {
          _id: 'inv1',
          currentStock: 2,
          product: { name: 'Vở Kẻ Ngang', unit: 'quyển', _id: 'p2' },
          lastUpdated: new Date(),
        },
      ]),
    };

    mockCustomersService = {
      getNewCustomersCount: jest.fn().mockResolvedValue(25),
      getRecent: jest.fn().mockResolvedValue([
        {
          _id: 'c1',
          fullName: 'Nguyễn Thị C',
          email: 'c@gmail.com',
          createdAt: new Date(),
        },
      ]),
      getCustomerGrowth: jest
        .fn()
        .mockResolvedValue([{ _id: '2026-08-30', count: 5 }]),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ReportsService,
        { provide: OrdersService, useValue: mockOrdersService },
        { provide: ProductsService, useValue: mockProductsService },
        { provide: InventoryService, useValue: mockInventoryService },
        { provide: CustomersService, useValue: mockCustomersService },
        { provide: RevenueMetricsService, useValue: mockRevenueMetrics },
      ],
    }).compile();

    service = module.get<ReportsService>(ReportsService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('getDashboard', () => {
    it('should aggregate todayRevenue, totalOrders, totalProducts, lowStock and newCustomers', async () => {
      const result = await service.getDashboard();
      // DI-01: doanh thu hôm nay lấy từ nguồn chung, mọi kênh, từ 00:00 giờ VN
      expect(mockRevenueMetrics.getDailyRows).toHaveBeenCalledWith(
        expect.any(Date),
        expect.any(Date),
        'ALL',
      );
      const [start] = mockRevenueMetrics.getDailyRows.mock.calls[0];
      expect((start as Date).getUTCHours()).toBe(17);
      expect(mockOrdersService.getTodayRevenue).not.toHaveBeenCalled();
      expect(result.stats.todayRevenue).toBe(1500000);
      expect(result.stats.totalOrders).toBe(120);
      expect(result.stats.totalProducts).toBe(450);
      expect(result.stats.lowStockCount).toBe(4);
      expect(result.stats.newCustomers).toBe(25);
      expect(result.recentOrders.length).toBe(1);
      expect(result.bestSellingProducts.length).toBe(1);
    });
  });

  describe('getRevenue', () => {
    it('uses Vietnam day boundaries independent of server timezone', async () => {
      await service.getRevenue('2026-09-05', '2026-09-05');
      expect(mockRevenueMetrics.getDailyRows).toHaveBeenCalledWith(
        new Date('2026-09-04T17:00:00.000Z'),
        new Date('2026-09-05T16:59:59.999Z'),
        'ALL',
      );
    });

    it.each(['2026-02-30', 'bad-date', '2026-13-01'])(
      'rejects invalid date %s',
      async (date) => {
        await expect(service.getRevenue(date, '2026-09-05')).rejects.toThrow(
          'Ngày báo cáo',
        );
      },
    );

    it('rejects reversed ranges', async () => {
      await expect(
        service.getRevenue('2026-09-06', '2026-09-05'),
      ).rejects.toThrow('Ngày bắt đầu');
    });
    it('should query revenue within date range', async () => {
      const result = await service.getRevenue('2026-08-01', '2026-08-30');
      expect(result).toEqual([{ _id: '2026-08-30', total: 1500000, count: 3 }]);
      expect(mockRevenueMetrics.getDailyRows).toHaveBeenCalledTimes(1);
    });
  });

  describe('getSummary & getCategoryRevenue', () => {
    it('DI-01b: KPIs, category distribution and growth from RevenueMetricsService', async () => {
      // Kỳ trước (bắt đầu > 31 ngày trước) 1.2tr/120 đơn; kỳ này 1.5tr/150 đơn.
      const cutoff = Date.now() - 31 * 24 * 60 * 60 * 1000;
      mockRevenueMetrics.getDailyRows.mockImplementation((start: Date) =>
        Promise.resolve({
          includeShipping: true,
          rows:
            start.getTime() < cutoff
              ? [{ _id: 'p', total: 1200000, count: 120 }]
              : [{ _id: 'c', total: 1500000, count: 150 }],
        }),
      );
      const result = await service.getSummary('month');
      expect(result.kpis.todayRevenue).toBe(1500000);
      expect(result.kpis.totalOrders).toBe(120);
      expect(result.kpis.aov).toBe(250000);
      expect(result.kpis.revenueGrowthRate).toBe(25.0);
      expect(result.kpis.ordersGrowthRate).toBe(25.0);
      expect(result.kpis.revenueGrowthStatus).toBe('OK');
      expect(result.growth.ordersGrowthStatus).toBe('OK');
      expect(mockOrdersService.getGrowthStats).not.toHaveBeenCalled();
      expect(result.growth).toMatchObject({
        range: 'month',
        current: { revenue: 1500000, orders: 150 },
        previous: { revenue: 1200000, orders: 120 },
        includeShipping: true,
      });
      // So cùng kỳ: kỳ trước có cùng thời lượng và kết thúc trước kỳ này.
      const { current, previous } = result.growth;
      expect(previous.end.getTime() - previous.start.getTime()).toBe(
        current.end.getTime() - current.start.getTime(),
      );
      expect(previous.end.getTime()).toBeLessThan(current.start.getTime());
      // Mọi lời gọi đều lấy ALL (Online + POS + Sỉ).
      for (const call of mockRevenueMetrics.getDailyRows.mock.calls) {
        expect(call[2]).toBe('ALL');
      }
      expect(result.categoryRevenue.length).toBe(1);
      expect(result.categoryRevenue[0].category).toBe('Sách Kỹ Năng');
      expect(result.categoryRevenue[0].revenue).toBe(12750000);
    });

    it('DI-01b: getCategoryRevenue lấy từ RevenueMetricsService, không còn từ OrdersService', async () => {
      const result = await service.getCategoryRevenue();
      expect(mockOrdersService.getCategoryRevenue).not.toHaveBeenCalled();
      const [start, end, channel] =
        mockRevenueMetrics.getCategoryRevenue.mock.calls[0];
      expect((start as Date).getTime()).toBe(0);
      expect((end as Date).getTime()).toBeLessThanOrEqual(Date.now());
      expect(channel).toBe('ALL');
      expect(result.length).toBe(1);
      expect(result[0].category).toBe('Sách Kỹ Năng');
    });

    it('DI-01b: getCategoryRevenue dùng mốc ngày VN và kênh không hợp lệ quy về ALL', async () => {
      await service.getCategoryRevenue('2026-09-01', '2026-09-05', 'FOO');
      const [start, end, channel] =
        mockRevenueMetrics.getCategoryRevenue.mock.calls[0];
      expect((start as Date).toISOString()).toBe('2026-08-31T17:00:00.000Z');
      expect((end as Date).toISOString()).toBe('2026-09-05T16:59:59.999Z');
      expect(channel).toBe('ALL');

      await service.getCategoryRevenue(undefined, undefined, 'WHOLESALE');
      expect(mockRevenueMetrics.getCategoryRevenue.mock.calls[1][2]).toBe(
        'WHOLESALE',
      );
    });
  });

  describe('getNotifications', () => {
    it('should generate low stock, orders, and customer alerts', async () => {
      const result = await service.getNotifications();
      expect(result.length).toBeGreaterThanOrEqual(3);
      expect(result.some((n) => n.type === 'stock')).toBe(true);
      expect(result.some((n) => n.type === 'order')).toBe(true);
      expect(result.some((n) => n.type === 'customer')).toBe(true);
    });
  });

  describe('Sprint 3: NEW-013 & NEW-016 Omnichannel & Category Revenue', () => {
    it('NEW-013 / DI-01: omnichannel revenue = Online + POS, POS refund on its refund date, COGS reversal', async () => {
      const day = new Date('2026-09-05T03:00:00.000Z'); // 10:00 VN
      const posOrder = {
        createdAt: day,
        subtotal: 2200000,
        totalDiscountAmount: 200000,
        finalAmount: 2000000,
        totalRefundedAmount: 200000,
        items: [
          {
            product: 'p1',
            unit: 'cái',
            quantity: 2,
            baseQuantity: 2,
            conversionRatio: 1,
            costPrice: 500000,
          },
        ],
        refundHistory: [
          {
            refundId: 'RF-1',
            refundedAt: day,
            totalRefundAmount: 200000,
            items: [
              {
                product: 'p1',
                unit: 'cái',
                baseQuantity: 1,
                condition: 'GOOD',
              },
            ],
          },
        ],
      };
      const onlineOrder = {
        subtotal: 1000000,
        discount: 0,
        shippingFee: 0,
        total: 1000000,
        orderStatus: OrderStatus.DELIVERED,
        createdAt: day,
        revenueRecognizedAt: day,
        items: [{ costPrice: 400000, quantity: 1 }],
      };
      const customReportsService = new ReportsService(
        mockOrdersService,
        mockProductsService,
        mockInventoryService,
        mockCustomersService,
        fakeModel((f) => (isRefundQuery(f) ? [posOrder] : [posOrder])) as any,
        fakeModel((f) => (isRefundQuery(f) ? [] : [onlineOrder])) as any,
      );

      const result = await customReportsService.getRevenue(
        '2026-09-05',
        '2026-09-05',
        'ALL',
      );

      expect(result).toHaveLength(1);
      const row = result[0];
      // 1.000.000 (online) + 2.000.000 (POS) − 200.000 (hoàn cùng ngày)
      expect(row.total).toBe(2800000);
      expect(row.refund).toBe(200000);
      // Giá vốn: 400.000 + 2 × 500.000 − 1 × 500.000 hàng GOOD nhập lại
      expect(row.cogs).toBe(900000);
      expect(row.grossProfit).toBe(1900000);
      expect(row.count).toBe(2);
      // Không còn dùng luồng cũ
      expect(mockOrdersService.getRevenueByDateRange).not.toHaveBeenCalled();
    });

    describe('BUG-012: getRevenue lọc theo kênh (qua RevenueMetricsService)', () => {
      const day = new Date('2026-09-05T03:00:00.000Z');
      const webOrder = {
        subtotal: 700000,
        discount: 0,
        shippingFee: 0,
        total: 700000,
        orderStatus: OrderStatus.DELIVERED,
        createdAt: day,
        revenueRecognizedAt: day,
        items: [{ costPrice: 150000, quantity: 2 }],
      };
      const mobileOrder = {
        subtotal: 400000,
        discount: 50000,
        shippingFee: 0,
        total: 350000,
        orderStatus: OrderStatus.DELIVERED,
        createdAt: day,
        revenueRecognizedAt: day,
        items: [{ costPrice: 100000, quantity: 1 }],
      };
      const posOrder = {
        createdAt: day,
        subtotal: 500000,
        totalDiscountAmount: 0,
        finalAmount: 500000,
        totalRefundedAmount: 0,
        items: [],
        refundHistory: [],
      };

      let mockOrderModel: ReturnType<typeof fakeModel>;
      let mockPOSOrderModel: ReturnType<typeof fakeModel>;
      let channelService: ReportsService;

      const saleFilter = (): Record<string, any> => {
        const filter = mockOrderModel.find.mock.calls
          .map((c) => c[0])
          .find((f) => !isRefundQuery(f));
        if (!filter) throw new Error('sales query was not issued');
        return filter;
      };

      beforeEach(() => {
        mockOrderModel = fakeModel((f) => {
          if (isRefundQuery(f)) return [];
          const src = f.orderSource;
          if (src === 'MOBILE') return [mobileOrder];
          if (src && src.$in) return [webOrder];
          return [webOrder, mobileOrder];
        });
        mockPOSOrderModel = fakeModel((f) =>
          isRefundQuery(f) ? [] : [posOrder],
        );
        channelService = new ReportsService(
          mockOrdersService,
          mockProductsService,
          mockInventoryService,
          mockCustomersService,
          mockPOSOrderModel as any,
          mockOrderModel as any,
        );
      });

      it('WEB lọc orderSource WEB (gồm đơn cũ null), chỉ đơn đã ghi nhận doanh thu, không truy vấn POS', async () => {
        const result = await channelService.getRevenue(
          '2026-09-05',
          '2026-09-05',
          'WEB',
        );

        expect(mockOrdersService.getRevenueByDateRange).not.toHaveBeenCalled();
        expect(mockPOSOrderModel.find).not.toHaveBeenCalled();
        const match = saleFilter();
        expect(match.orderSource).toEqual({ $in: ['WEB', null] });
        const range = {
          $gte: new Date('2026-09-04T17:00:00.000Z'),
          $lte: new Date('2026-09-05T16:59:59.999Z'),
        };
        // Nhánh đơn đang hợp lệ: theo ngày ghi nhận, đơn cũ theo createdAt
        expect(match.$or[0].orderStatus).toEqual({
          $nin: [OrderStatus.CANCELLED, OrderStatus.RETURNED],
        });
        expect(match.$or[0].$and[1]).toEqual({
          $or: [
            { revenueRecognizedAt: range },
            { revenueRecognizedAt: { $exists: false }, createdAt: range },
          ],
        });
        // Nhánh đơn đã hủy/trả: chỉ khi từng được ghi nhận (tiền hoàn trừ ngày hoàn)
        expect(match.$or[1]).toEqual({
          orderStatus: { $in: [OrderStatus.CANCELLED, OrderStatus.RETURNED] },
          revenueRecognizedAt: range,
        });

        expect(result).toHaveLength(1);
        expect(result[0]).toMatchObject({
          _id: '2026-09-05',
          subtotal: 700000,
          discount: 0,
          refund: 0,
          total: 700000,
          cogs: 300000,
          grossProfit: 400000,
          count: 1,
        });
      });

      it('MOBILE lọc orderSource MOBILE và không truy vấn POS', async () => {
        await channelService.getRevenue('2026-09-05', '2026-09-05', 'MOBILE');
        expect(mockPOSOrderModel.find).not.toHaveBeenCalled();
        expect(saleFilter().orderSource).toBe('MOBILE');
      });

      it('WEB và MOBILE trả số liệu khác nhau (trước đây trùng nhau)', async () => {
        const web = await channelService.getRevenue(
          '2026-09-05',
          '2026-09-05',
          'WEB',
        );
        const mobile = await channelService.getRevenue(
          '2026-09-05',
          '2026-09-05',
          'MOBILE',
        );
        expect(web[0].total).toBe(700000);
        expect(mobile[0].total).toBe(350000);
        expect(mobile[0].discount).toBe(50000);
        expect(web).not.toEqual(mobile);
      });

      it('POS không truy vấn đơn online và loại khách sỉ; WHOLESALE chỉ lấy khách sỉ', async () => {
        await channelService.getRevenue('2026-09-05', '2026-09-05', 'POS');
        expect(mockOrderModel.find).not.toHaveBeenCalled();
        expect(mockPOSOrderModel.find.mock.calls[0][0].customerType).toEqual({
          $ne: 'WHOLESALE',
        });

        mockPOSOrderModel.find.mockClear();
        await channelService.getRevenue(
          '2026-09-05',
          '2026-09-05',
          'WHOLESALE',
        );
        expect(mockPOSOrderModel.find.mock.calls[0][0].customerType).toBe(
          'WHOLESALE',
        );
      });

      it('ALL gộp online (mọi nguồn) + POS', async () => {
        const result = await channelService.getRevenue(
          '2026-09-05',
          '2026-09-05',
          'ALL',
        );
        expect(saleFilter().orderSource).toBeUndefined();
        expect(mockPOSOrderModel.find).toHaveBeenCalled();
        expect(result[0].total).toBe(700000 + 350000 + 500000);
        expect(result[0].count).toBe(3);
      });

      it('không có channel vẫn dùng luồng ALL', async () => {
        await channelService.getRevenue('2026-09-05', '2026-09-05');
        expect(saleFilter().orderSource).toBeUndefined();
        expect(mockPOSOrderModel.find).toHaveBeenCalled();
      });

      it('trả mảng rỗng khi không có orderModel', async () => {
        const noModels = new ReportsService(
          mockOrdersService,
          mockProductsService,
          mockInventoryService,
          mockCustomersService,
        );
        const result = await noModels.getRevenue(
          '2026-09-05',
          '2026-09-05',
          'WEB',
        );
        expect(result).toEqual([]);
        expect(mockOrdersService.getRevenueByDateRange).not.toHaveBeenCalled();
      });
    });

    it('NEW-016 / DI-01b: category revenue aggregates Online and POS through RevenueMetricsService', async () => {
      const at = new Date('2026-09-03T03:00:00.000Z');
      const pBut = new Types.ObjectId();
      const pSach = new Types.ObjectId();
      const posModel = fakeModel((f) =>
        isRefundQuery(f)
          ? []
          : [
              {
                createdAt: at,
                finalAmount: 150000,
                items: [
                  {
                    product: pBut,
                    quantity: 3,
                    effectiveLineTotal: 150000,
                    netUnitPrice: 50000,
                  },
                ],
              },
            ],
      );
      const orderModel = fakeModel((f) =>
        isRefundQuery(f)
          ? []
          : [
              {
                total: 530000,
                shippingFee: 30000,
                orderStatus: OrderStatus.DELIVERED,
                revenueRecognizedAt: at,
                items: [{ product: pSach, price: 250000, quantity: 2 }],
              },
            ],
      );
      const productModel = {
        find: jest.fn(() => ({
          select: jest.fn(() => ({
            populate: jest.fn(() => ({
              lean: jest.fn(() => ({
                exec: jest.fn(() =>
                  Promise.resolve([
                    { _id: pBut, category: { name: 'Văn Phòng Phẩm' } },
                    { _id: pSach, category: { name: 'Sách Kỹ Năng' } },
                  ]),
                ),
              })),
            })),
          })),
        })),
      };

      const customReportsService = new ReportsService(
        mockOrdersService,
        mockProductsService,
        mockInventoryService,
        mockCustomersService,
        posModel as never,
        orderModel as never,
        undefined,
        undefined,
        productModel as never,
      );

      const result = await customReportsService.getCategoryRevenue(
        '2026-09-01',
        '2026-09-05',
        'ALL',
      );

      expect(mockOrdersService.getCategoryRevenue).not.toHaveBeenCalled();
      // Online: tổng 530k − ship 30k = 500k tiền hàng; POS: thực thu 150k.
      expect(result).toEqual([
        { category: 'Sách Kỹ Năng', revenue: 500000, sales: 500000, refund: 0 },
        {
          category: 'Văn Phòng Phẩm',
          revenue: 150000,
          sales: 150000,
          refund: 0,
        },
      ]);
    });
  });

  describe('Sprint 5: ERP-05 & ERP-06 Inventory Ledger, Gross Profit & Smart Reordering', () => {
    it('ERP-05: getInventoryLedgerAndProfit tính toán chính xác Tồn đầu, Nhập, Xuất, Điều chỉnh, Tồn cuối, COGS và Lãi gộp', async () => {
      const pId = new Types.ObjectId();
      const mockProduct = {
        _id: pId,
        sku: 'SKU-BUTBI',
        name: 'Bút Bi TL-027',
        category: { name: 'Văn Phòng Phẩm' },
        stock: 50,
        unit: 'cái',
      };

      const mockProductModel: any = {
        find: jest.fn().mockReturnValue({
          populate: jest.fn().mockReturnValue({
            lean: jest.fn().mockReturnValue({
              exec: jest.fn().mockResolvedValue([mockProduct]),
            }),
          }),
        }),
      };

      const mockInventoryDataModel: any = {
        find: jest.fn().mockReturnValue({
          lean: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue([
              {
                product: pId,
                currentStock: 50,
                costPrice: 4000,
              },
            ]),
          }),
        }),
      };

      const mockTransactionModel: any = {
        find: jest
          .fn()
          // 1st call for periodTx
          .mockReturnValueOnce({
            lean: jest.fn().mockReturnValue({
              exec: jest.fn().mockResolvedValue([
                { product: pId, type: 'IMPORT', change: 40 },
                { product: pId, type: 'SALE', change: -20 },
                { product: pId, type: 'ADJUSTMENT', change: -2 },
              ]),
            }),
          })
          // 2nd call for afterPeriodTx
          .mockReturnValueOnce({
            lean: jest.fn().mockReturnValue({
              exec: jest.fn().mockResolvedValue([]),
            }),
          }),
      };

      // DI-02b: doanh thu/giá vốn lấy từ hóa đơn theo DI-01 (giá vốn chụp trên dòng).
      const posQuery: any = {
        select: jest.fn(() => posQuery),
        lean: jest.fn(() => posQuery),
        exec: jest.fn().mockResolvedValue([
          {
            createdAt: new Date('2026-10-10T03:00:00Z'),
            finalAmount: 120000,
            items: [
              {
                product: pId,
                quantity: 20,
                baseQuantity: 20,
                netUnitPrice: 6000,
                effectiveLineTotal: 120000,
                costPrice: 4000,
                returnedQuantity: 0,
              },
            ],
          },
        ]),
      };
      const mockPosOrderModel: any = { find: jest.fn(() => posQuery) };

      const customService = new ReportsService(
        mockOrdersService,
        mockProductsService,
        mockInventoryService,
        mockCustomersService,
        mockPosOrderModel,
        undefined, // orderModel
        mockInventoryDataModel,
        mockTransactionModel,
        mockProductModel,
      );

      const res = await customService.getInventoryLedgerAndProfit({
        startDate: '2026-10-01',
        endDate: '2026-10-31',
      });

      expect(res.data.length).toBe(1);
      const row = res.data[0];
      expect(row.closingStock).toBe(50);
      // closingStock = opening + import - export + adjust => 50 = opening + 40 - 20 - 2 => opening = 32
      expect(row.openingStock).toBe(32);
      expect(row.importQty).toBe(40);
      expect(row.exportQty).toBe(20);
      expect(row.adjustQty).toBe(-2);
      expect(row.revenue).toBe(120000); // 20 * 6000
      expect(row.cogs).toBe(80000); // 20 * 4000
      expect(row.grossProfit).toBe(40000); // 120000 - 80000
      expect(row.grossMargin).toBeCloseTo(33.33, 1);
      expect(row.actualCogs).toBe(80000);
      expect(row.fallbackCogs).toBe(0);
      expect(row.costStatus).toBe('ACTUAL');
      expect(res.summary.missingCostLines).toBe(0);
    });

    it('DI-02b: tồn đầu kỳ tính cả hàng trả, bỏ chuyển kho/hao hụt vận chuyển; dòng thiếu giá vốn chụp tách fallback/missing', async () => {
      const pA = new Types.ObjectId();
      const pB = new Types.ObjectId();
      const q = (rows: any[]) => {
        const c: any = {
          populate: jest.fn(() => c),
          select: jest.fn(() => c),
          lean: jest.fn(() => c),
          exec: jest.fn().mockResolvedValue(rows),
        };
        return c;
      };
      const productModel: any = {
        find: jest.fn(() =>
          q([
            { _id: pA, sku: 'A', name: 'A', category: { name: 'X' } },
            { _id: pB, sku: 'B', name: 'B', category: { name: 'X' } },
          ]),
        ),
      };
      const inventoryModel: any = {
        find: jest.fn(() =>
          q([
            { product: pA, currentStock: 10, costPrice: 3000 },
            { product: pB, currentStock: 5, costPrice: 0 },
          ]),
        ),
      };
      const txModel: any = {
        find: jest
          .fn()
          .mockReturnValueOnce(
            q([
              { product: pA, type: 'SALE', change: -4 },
              { product: pA, type: 'RETURN', change: 1 },
              { product: pA, type: 'DAMAGE', change: 0 },
              {
                product: pA,
                type: 'TRANSFER_OUT',
                change: -3,
                reference: 'TR1',
              },
              {
                product: pA,
                type: 'TRANSFER_IN',
                change: 2,
                reference: 'TR1-IN',
              },
              { product: pA, type: 'DAMAGE', change: -1, reference: 'TR1-VAR' },
            ]),
          )
          .mockReturnValueOnce(
            q([
              {
                product: pA,
                type: 'TRANSFER_OUT',
                change: -7,
                reference: 'TR2',
              },
            ]),
          ),
      };
      const posModel: any = {
        find: jest.fn(() =>
          q([
            {
              createdAt: new Date('2026-10-10T03:00:00Z'),
              finalAmount: 50000,
              items: [
                // A: thiếu giá vốn chụp → ước tính theo giá vốn hiện tại 3000
                {
                  product: pA,
                  quantity: 4,
                  baseQuantity: 4,
                  effectiveLineTotal: 40000,
                },
                // B: thiếu cả giá vốn chụp lẫn hiện tại → MISSING
                {
                  product: pB,
                  quantity: 1,
                  baseQuantity: 1,
                  effectiveLineTotal: 10000,
                },
              ],
            },
          ]),
        ),
      };
      const svc = new ReportsService(
        mockOrdersService,
        mockProductsService,
        mockInventoryService,
        mockCustomersService,
        posModel,
        undefined,
        inventoryModel,
        txModel,
        productModel,
      );

      const res = await svc.getInventoryLedgerAndProfit({
        startDate: '2026-10-01',
        endDate: '2026-10-31',
      });
      const a = res.data.find((r: any) => r.sku === 'A')!;
      const b = res.data.find((r: any) => r.sku === 'B')!;
      // Chuyển kho sau kỳ không làm đổi tồn tổng → tồn cuối = 10.
      expect(a.closingStock).toBe(10);
      // Trong kỳ: −4 bán + 1 trả = −3 (chuyển kho, hao hụt vận chuyển, hỏng change 0 bỏ qua)
      expect(a.openingStock).toBe(13);
      expect(a.returnQty).toBe(1);
      expect(a.revenue).toBe(40000);
      expect(a.actualCogs).toBe(0);
      expect(a.fallbackCogs).toBe(12000);
      expect(a.cogs).toBe(12000);
      expect(a.costStatus).toBe('PARTIAL_FALLBACK');
      expect(a.reliable).toBe(false);
      expect(b.cogs).toBe(0);
      expect(b.costStatus).toBe('MISSING');
      expect(res.summary.fallbackCostLines).toBe(1);
      expect(res.summary.missingCostLines).toBe(1);
      expect(res.summary.unreliableProducts).toBe(2);
      expect((res.limitations ?? []).join(' ')).toContain('ƯỚC TÍNH');
    });

    it('ERP-06: getReorderSuggestions đề xuất lượng nhập chính xác theo TargetStock, PendingPO và DailyRunRate', async () => {
      const pId = new Types.ObjectId();
      const mockProduct = {
        _id: pId,
        sku: 'SKU-VO-KE-NGANG',
        name: 'Vở Kẻ Ngang 200 Trang',
        stock: 5, // Tồn thấp
        category: { name: 'Vở Viết' },
        unit: 'quyển',
      };

      const mockProductModel: any = {
        find: jest.fn().mockReturnValue({
          populate: jest.fn().mockReturnValue({
            lean: jest.fn().mockReturnValue({
              exec: jest.fn().mockResolvedValue([mockProduct]),
            }),
          }),
        }),
      };

      const mockInventoryDataModel: any = {
        find: jest.fn().mockReturnValue({
          lean: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue([
              {
                product: pId,
                currentStock: 5,
                minStock: 20, // min 20 => targetStock = 50
                costPrice: 10000,
              },
            ]),
          }),
        }),
      };

      // Đang có PO đặt 15 quyển chưa giao
      const mockPoModel: any = {
        find: jest.fn().mockReturnValue({
          lean: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue([
              {
                items: [
                  {
                    product: pId,
                    orderedQuantity: 20,
                    receivedQuantity: 5, // còn 15
                    conversionRatio: 1,
                  },
                ],
              },
            ]),
          }),
        }),
      };

      // Bán được 60 quyển trong 30 ngày => daily rate = 2 quyển/ngày
      const mockPosOrderModel: any = {
        find: jest.fn().mockReturnValue({
          lean: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue([
              {
                createdAt: new Date(),
                items: [
                  {
                    product: pId,
                    quantity: 60,
                    returnedQuantity: 0,
                  },
                ],
              },
            ]),
          }),
        }),
      };

      const customService = new ReportsService(
        mockOrdersService,
        mockProductsService,
        mockInventoryService,
        mockCustomersService,
        mockPosOrderModel,
        undefined, // orderModel
        mockInventoryDataModel,
        undefined, // transactionModel
        mockProductModel,
        mockPoModel,
      );

      const res = await customService.getReorderSuggestions({});
      expect(res.data.length).toBe(1);
      const sug = res.data[0];
      expect(sug.currentStock).toBe(5);
      expect(sug.minStock).toBe(20);
      expect(sug.targetStock).toBe(50);
      expect(sug.pendingPOQty).toBe(15);
      // SuggestedQty = targetStock (50) - (currentStock 5 + pendingPO 15) = 30
      expect(sug.suggestedQty).toBe(30);
      expect(sug.dailyRunRate).toBe(2);
      // Days until stockout = 5 / 2 = 2.5 => round 3 ngày => CRITICAL
      expect(sug.daysUntilStockout).toBe(3);
      expect(sug.urgency).toBe('CRITICAL');
    });
  });

  describe('DI-05 / DI-06: đề xuất nhập hàng', () => {
    const chain = (rows: any[]) => {
      const q: any = {
        populate: jest.fn(() => q),
        select: jest.fn(() => q),
        lean: jest.fn(() => q),
        exec: jest.fn().mockResolvedValue(rows),
      };
      return { find: jest.fn(() => q), q };
    };

    it('cộng đơn online đã ghi nhận + POS theo đơn vị cơ bản; PO nhận một phần không nhân ratio hai lần', async () => {
      const pId = new Types.ObjectId();
      const productModel = chain([
        {
          _id: pId,
          sku: 'B1',
          name: 'Bút',
          stock: 100,
          category: { name: 'Bút' },
        },
      ]);
      const inventoryModel = chain([
        { product: pId, currentStock: 100, minStock: 20, costPrice: 1000 },
      ]);
      // Đặt 10 thùng x24 = 240 cái, đã nhận 48 cái => còn 192 cái
      const poModel = chain([
        {
          items: [
            {
              product: pId,
              orderedQuantity: 10,
              conversionRatio: 24,
              baseQuantity: 240,
              receivedQuantity: 48,
            },
          ],
        },
      ]);
      // POS: 1 hộp x10 (=10 cái), trả 0
      const posModel = chain([
        {
          createdAt: new Date(),
          items: [
            {
              product: pId,
              quantity: 1,
              conversionRatio: 10,
              baseQuantity: 10,
              returnedQuantity: 0,
            },
          ],
        },
      ]);
      // Online: 20 cái, trả 5 => 15 cái
      const orderModel = chain([
        {
          createdAt: new Date(),
          items: [{ product: pId, quantity: 20, returnedQuantity: 5 }],
        },
      ]);

      const svc = new ReportsService(
        mockOrdersService,
        mockProductsService,
        mockInventoryService,
        mockCustomersService,
        posModel as any,
        orderModel as any,
        inventoryModel as any,
        undefined,
        productModel as any,
        poModel as any,
      );

      const res = await svc.getReorderSuggestions({});
      const sug = res.data[0];
      expect(sug.pendingPOQty).toBe(192);
      // 10 (POS) + 15 (online) = 25 cái / 30 ngày
      expect(sug.dailyRunRate).toBe(0.83);

      // Truy vấn online chỉ lấy đơn đã ghi nhận, không hủy/hoàn
      const onlineFilter = (orderModel.find as jest.Mock).mock.calls[0][0];
      expect(onlineFilter.orderStatus.$nin).toEqual(['CANCELLED', 'RETURNED']);
      expect(JSON.stringify(onlineFilter)).toContain('revenueRecognizedAt');
    });
  });

  describe('DI-05: hàng trả khác kỳ và dữ liệu cũ', () => {
    const chain = (rows: any[]) => {
      const q: any = {
        populate: jest.fn(() => q),
        select: jest.fn(() => q),
        lean: jest.fn(() => q),
        exec: jest.fn().mockResolvedValue(rows),
      };
      return { find: jest.fn(() => q) };
    };

    it('hàng trả được trừ vào ngày bán gốc: bán 40 ngày trước (trả 2) chỉ vào cửa sổ 90 ngày; PO cũ thiếu baseQuantity vẫn đúng', async () => {
      const pId = new Types.ObjectId();
      const day = 24 * 60 * 60 * 1000;
      const svc = new ReportsService(
        mockOrdersService,
        mockProductsService,
        mockInventoryService,
        mockCustomersService,
        chain([
          {
            createdAt: new Date(Date.now() - 40 * day),
            items: [{ product: pId, quantity: 5, returnedQuantity: 2 }],
          },
          {
            createdAt: new Date(Date.now() - 2 * day),
            items: [
              // POS đã trả toàn bộ: không còn nhu cầu
              { product: pId, quantity: 3, returnedQuantity: 3 },
            ],
          },
        ]) as any,
        chain([]) as any,
        chain([{ product: pId, currentStock: 10, minStock: 4 }]) as any,
        undefined,
        chain([{ _id: pId, sku: 'X', name: 'X', category: null }]) as any,
        chain([
          {
            items: [
              // PO cũ: không có baseQuantity, đặt 2 hộp x12, đã nhận 6 cái
              {
                product: pId,
                orderedQuantity: 2,
                conversionRatio: 12,
                receivedQuantity: 6,
              },
            ],
          },
        ]) as any,
      );

      const sug = (await svc.getReorderSuggestions({})).data[0];
      expect(sug.sales7d).toBe(0);
      expect(sug.sales30d).toBe(0);
      expect(sug.sales90d).toBe(3);
      expect(sug.pendingPOQty).toBe(18);
    });

    it('INV-FC-01: dự báo tham khảo dùng chuỗi ngày POS + online, applied=false, không đổi suggestedQty', async () => {
      const pId = new Types.ObjectId();
      const day = 24 * 60 * 60 * 1000;
      // 2 cái/ngày POS trong 90 ngày gần nhất + 1 đơn online 30 cái hôm qua
      const posOrders = Array.from({ length: 90 }, (_, i) => ({
        createdAt: new Date(Date.now() - i * day - 60_000),
        items: [{ product: pId, quantity: 2 }],
      }));
      const svc = new ReportsService(
        mockOrdersService,
        mockProductsService,
        mockInventoryService,
        mockCustomersService,
        chain(posOrders) as any,
        chain([]) as any,
        chain([{ product: pId, currentStock: 5, minStock: 4 }]) as any,
        undefined,
        chain([{ _id: pId, sku: 'F', name: 'F', category: null }]) as any,
        chain([]) as any,
      );
      (svc as any).orderModel = chain([
        {
          createdAt: new Date(Date.now() - day - 60_000),
          items: [{ product: pId, quantity: 30 }],
        },
      ]);

      const res = await svc.getReorderSuggestions({});
      const sug = res.data[0];
      // Công thức hiện hành giữ nguyên: targetStock = round(4 × 2.5) = 10
      expect(sug.suggestedQty).toBe(5);
      expect(sug.sales90d).toBe(210);
      expect(sug.forecast.applied).toBe(false);
      expect(sug.forecast.method).toBe('WMA_7_30_90');
      expect(sug.forecast.leadTimeUsedDays).toBe(3);
      expect(sug.forecast.avgDailyDemand).toBeGreaterThan(2);
      expect(sug.forecast.safetyStock).toBeGreaterThan(0);
      expect(sug.forecast.reorderPoint).toBeGreaterThan(5);
      expect(sug.forecast.belowReorderPoint).toBe(true);
      expect(sug.forecast.modelSuggestedQty).toBe(
        sug.forecast.orderUpToLevel - 5,
      );
      expect(sug.forecast.backtest.samples).toBeGreaterThan(0);
      expect(res.forecastPolicy.applied).toBe(false);
      expect(res.forecastPolicy.parameters.serviceLevelZ).toBe(1.65);
      expect(res.forecastPolicy.limitations.join(' ')).toMatch(/phê duyệt/);
    });
  });

  describe('PROC-01: lead time NCC trong đề xuất nhập', () => {
    const q = (rows: any[]) => {
      const c: any = {
        populate: jest.fn(() => c),
        select: jest.fn(() => c),
        lean: jest.fn(() => c),
        exec: jest.fn().mockResolvedValue(rows),
      };
      return { find: jest.fn(() => c) };
    };

    it('NCC có lịch sử → HISTORY; NCC thiếu lịch sử → mặc định, đánh dấu DEFAULT; suggestedQty không đổi', async () => {
      const pA = new Types.ObjectId();
      const pB = new Types.ObjectId();
      const s1 = new Types.ObjectId();
      const s2 = new Types.ObjectId();
      const leadTimes = {
        getLeadTimeMap: jest.fn().mockResolvedValue(
          new Map([
            [
              String(s1),
              {
                leadTimeDays: 6,
                source: 'HISTORY',
                sampleCount: 5,
                p90Days: 9.5,
                onTimeRate: 80,
              },
            ],
          ]),
        ),
      };
      const svc = new ReportsService(
        mockOrdersService,
        mockProductsService,
        mockInventoryService,
        mockCustomersService,
        q([]) as any,
        undefined,
        q([
          { product: pA, currentStock: 5, minStock: 10 },
          { product: pB, currentStock: 5, minStock: 10 },
        ]) as any,
        undefined,
        q([
          { _id: pA, sku: 'A', name: 'A' },
          { _id: pB, sku: 'B', name: 'B' },
        ]) as any,
        q([]) as any,
        q([
          { _id: s1, name: 'NCC 1', suppliedProducts: [{ product: pA }] },
          { _id: s2, name: 'NCC 2', suppliedProducts: [{ product: pB }] },
        ]) as any,
        undefined,
        undefined,
        leadTimes as any,
      );

      const rows = (await svc.getReorderSuggestions({})).data;
      const a = rows.find((r) => r.sku === 'A')!;
      const b = rows.find((r) => r.sku === 'B')!;
      expect(a.leadTimeDays).toBe(6);
      expect(a.leadTimeSource).toBe('HISTORY');
      expect(a.leadTimeP90Days).toBe(9.5);
      expect(a.supplierOnTimeRate).toBe(80);
      expect(b.leadTimeDays).toBe(3);
      expect(b.leadTimeSource).toBe('DEFAULT');
      expect(b.leadTimeP90Days).toBeNull();
      // Lead time chưa đưa vào công thức (INV-FC-01) → suggestedQty như cũ.
      expect(a.suggestedQty).toBe(b.suggestedQty);
    });
  });

  describe('BE-007 / ADMOPS-B7: Report Date Range Validation', () => {
    it('rejects startDate > endDate on getCategoryRevenue, getInventoryLedgerAndProfit, and getFinancialReconciliation', async () => {
      await expect(
        service.getCategoryRevenue('2026-12-10', '2026-12-01'),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.getInventoryLedgerAndProfit({
          startDate: '2026-12-10',
          endDate: '2026-12-01',
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.getFinancialReconciliation('2026-12-10', '2026-12-01'),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects invalid date format on getCategoryRevenue and getFinancialReconciliation', async () => {
      await expect(
        service.getCategoryRevenue('2026-02-30', '2026-03-01'),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.getFinancialReconciliation('invalid-date', '2026-03-01'),
      ).rejects.toThrow(BadRequestException);
    });
  });
});
