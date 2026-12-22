import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { EmailModule } from '../email/email.module';
import { OutboxModule } from '../outbox/outbox.module';
import {
  CustomerReceivable,
  CustomerReceivableSchema,
} from '../finance/schemas/customer-receivable.schema';
import { Order, OrderSchema } from '../orders/schemas/order.schema';
import { POSOrder, POSOrderSchema } from '../pos/schemas/pos-order.schema';
import {
  CustomerCRMProfile,
  CustomerCRMProfileSchema,
} from '../customers/schemas/customer-crm-profile.schema';
import { User, UserSchema } from '../users/schemas/user.schema';
import {
  DebtContact,
  DebtContactSchema,
  DebtReminderBatch,
  DebtReminderBatchSchema,
  DebtReminderTemplate,
  DebtReminderTemplateSchema,
  DebtReminderTemplateVersion,
  DebtReminderTemplateVersionSchema,
} from './schemas/debt-reminder.schema';
import {
  DebtReminderTemplateController,
  DebtRemindersController,
} from './debt-reminders.controller';
import { DebtRemindersService } from './debt-reminders.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: DebtReminderTemplate.name, schema: DebtReminderTemplateSchema },
      {
        name: DebtReminderTemplateVersion.name,
        schema: DebtReminderTemplateVersionSchema,
      },
      { name: DebtContact.name, schema: DebtContactSchema },
      { name: DebtReminderBatch.name, schema: DebtReminderBatchSchema },
      // Read-only use of other modules' collections.
      { name: CustomerReceivable.name, schema: CustomerReceivableSchema },
      { name: Order.name, schema: OrderSchema },
      { name: POSOrder.name, schema: POSOrderSchema },
      { name: CustomerCRMProfile.name, schema: CustomerCRMProfileSchema },
      { name: User.name, schema: UserSchema },
    ]),
    OutboxModule,
    EmailModule,
    ConfigModule,
  ],
  controllers: [DebtRemindersController, DebtReminderTemplateController],
  providers: [DebtRemindersService],
})
export class DebtRemindersModule {}
