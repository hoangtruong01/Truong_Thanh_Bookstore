import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ReportsService } from './reports.service';
import { ReportsController } from './reports.controller';
import { OrdersModule } from '../orders/orders.module';
import { ProductsModule } from '../products/products.module';
import { InventoryModule } from '../inventory/inventory.module';
import { CustomersModule } from '../customers/customers.module';
import { POSOrder, POSOrderSchema } from '../pos/schemas/pos-order.schema';
import {
  Inventory,
  InventorySchema,
  InventoryTransaction,
  InventoryTransactionSchema,
} from '../inventory/schemas/inventory.schema';
import { Product, ProductSchema } from '../products/schemas/product.schema';
import {
  PurchaseOrder,
  PurchaseOrderSchema,
} from '../purchasing/schemas/purchase-order.schema';
import { Supplier, SupplierSchema } from '../suppliers/schemas/supplier.schema';
import {
  GoodsReceipt,
  GoodsReceiptSchema,
} from '../purchasing/schemas/goods-receipt.schema';
import { SupplierLeadTimeService } from './lead-time/supplier-lead-time.service';
import {
  CashEntry,
  CashEntrySchema,
} from '../finance/schemas/cash-entry.schema';
import { Order, OrderSchema } from '../orders/schemas/order.schema';
import {
  ReportSetting,
  ReportSettingSchema,
} from './schemas/report-setting.schema';
import { ReportSettingsService } from './report-settings.service';
import { RevenueMetricsService } from './revenue/revenue-metrics.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: POSOrder.name, schema: POSOrderSchema },
      { name: Inventory.name, schema: InventorySchema },
      { name: InventoryTransaction.name, schema: InventoryTransactionSchema },
      { name: Product.name, schema: ProductSchema },
      { name: PurchaseOrder.name, schema: PurchaseOrderSchema },
      { name: Supplier.name, schema: SupplierSchema },
      { name: GoodsReceipt.name, schema: GoodsReceiptSchema },
      { name: CashEntry.name, schema: CashEntrySchema },
      { name: Order.name, schema: OrderSchema },
      { name: ReportSetting.name, schema: ReportSettingSchema },
    ]),
    OrdersModule,
    ProductsModule,
    InventoryModule,
    CustomersModule,
  ],
  controllers: [ReportsController],
  providers: [
    ReportsService,
    ReportSettingsService,
    RevenueMetricsService,
    SupplierLeadTimeService,
  ],
  exports: [ReportsService, ReportSettingsService, RevenueMetricsService],
})
export class ReportsModule {}
