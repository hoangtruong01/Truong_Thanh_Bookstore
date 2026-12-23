import { Module, Logger, NestModule, MiddlewareConsumer } from '@nestjs/common';
import * as os from 'os';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import type { Connection } from 'mongoose';
import configuration from './config/configuration';
import { validateEnv } from './config/env.validation';
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { ProductsModule } from './modules/products/products.module';
import { CategoriesModule } from './modules/categories/categories.module';
import { OrdersModule } from './modules/orders/orders.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { CustomersModule } from './modules/customers/customers.module';
import { PromotionsModule } from './modules/promotions/promotions.module';
import { ReportsModule } from './modules/reports/reports.module';
import { SeedModule } from './seeds/seed.module';
import { LandingPagesModule } from './modules/landing-pages/landing-pages.module';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { ScheduleModule } from '@nestjs/schedule';
import { RedisModule } from './common/redis/redis.module';
import { RedisThrottlerStorageService } from './common/redis/redis-throttler-storage.service';
import { APP_GUARD } from '@nestjs/core';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { BannersModule } from './modules/banners/banners.module';
import { MarketingModule } from './modules/marketing/marketing.module';
import { SalesChannelsModule } from './modules/sales-channels/sales-channels.module';
import { AppController } from './app.controller';
import { AddressesModule } from './modules/users/addresses.module';
import { EmailModule } from './modules/email/email.module';
import { CartModule } from './modules/cart/cart.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { ReviewsModule } from './modules/reviews/reviews.module';
import { SecuritySanitizerMiddleware } from './common/middleware/security-sanitizer.middleware';
import { CommonModule } from './common/common.module';
import { ShippingModule } from './modules/shipping/shipping.module';
import { OutboxModule } from './modules/outbox/outbox.module';
import { PosModule } from './modules/pos/pos.module';
import { SuppliersModule } from './modules/suppliers/suppliers.module';
import { PurchasingModule } from './modules/purchasing/purchasing.module';
import { StockAuditsModule } from './modules/stock-audits/stock-audits.module';
import { PricingModule } from './modules/pricing/pricing.module';
import { FinanceModule } from './modules/finance/finance.module';
import { DebtRemindersModule } from './modules/debt-reminders/debt-reminders.module';
import { AuditLogsModule } from './modules/audit-logs/audit-logs.module';
import { DataExchangeModule } from './modules/data-exchange/data-exchange.module';
import { WarehousesModule } from './modules/warehouses/warehouses.module';
import { SeoModule } from './modules/seo/seo.module';
import { DocumentsModule } from './modules/documents/documents.module';
import { AiModule } from './modules/ai/ai.module';
import { WorkforceModule } from './modules/workforce/workforce.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
      validate: validateEnv,
      envFilePath: ['.env.local', '.env'],
      // Tests must use explicit test credentials/database and must not load
      // developer SMTP, Google Sheets or production database configuration.
      ignoreEnvFile: process.env.NODE_ENV === 'test',
    }),
    CommonModule,
    ScheduleModule.forRoot(),
    RedisModule,
    MongooseModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) => ({
        uri: configService.get<string>('MONGODB_URI'),
        runtimeAdapters: { os },
        connectionFactory: (connection: Connection): Connection => {
          const logger = new Logger('Database');
          connection.on('error', (err: unknown) => {
            if (!(err instanceof Error)) return;
            logger.error(`❌ Mongoose connection error: ${err.message || err}`);
          });
          connection.on('connected', () => {
            logger.log('✅ Mongoose connected successfully');
          });
          return connection;
        },
      }),
      inject: [ConfigService],
    }),
    ThrottlerModule.forRootAsync({
      imports: [RedisModule],
      inject: [RedisThrottlerStorageService],
      useFactory: (redisStorage: RedisThrottlerStorageService) => ({
        throttlers: [
          {
            name: 'default',
            ttl: 60000,
            limit: 100, // 100 requests per minute
          },
        ],
        storage: redisStorage,
      }),
    }),
    AuthModule,
    UsersModule,
    ProductsModule,
    CategoriesModule,
    CartModule,
    OrdersModule,
    PaymentsModule,
    ShippingModule,
    InventoryModule,
    ReviewsModule,
    CustomersModule,
    PromotionsModule,
    ReportsModule,
    SeedModule,
    LandingPagesModule,
    NotificationsModule,
    BannersModule,
    MarketingModule,
    SalesChannelsModule,
    AddressesModule,
    EmailModule,
    OutboxModule,
    PosModule,
    SuppliersModule,
    PurchasingModule,
    StockAuditsModule,
    PricingModule,
    FinanceModule,
    DebtRemindersModule,
    AuditLogsModule,
    DataExchangeModule,
    WarehousesModule,
    SeoModule,
    DocumentsModule,
    AiModule,
    WorkforceModule,
  ],
  controllers: [AppController],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(SecuritySanitizerMiddleware).forRoutes('*');
  }
}
