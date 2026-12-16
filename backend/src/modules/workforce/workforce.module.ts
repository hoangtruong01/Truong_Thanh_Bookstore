import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { User, UserSchema } from '../users/schemas/user.schema';
import { Order, OrderSchema } from '../orders/schemas/order.schema';
import { POSOrder, POSOrderSchema } from '../pos/schemas/pos-order.schema';
import {
  Employee,
  EmployeeSchema,
  SalesAttribution,
  SalesAttributionSchema,
  WorkforceAudit,
  WorkforceAuditSchema,
} from './schemas/workforce.schema';
import { WorkforceController } from './workforce.controller';
import { WorkforceService } from './workforce.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Employee.name, schema: EmployeeSchema },
      { name: SalesAttribution.name, schema: SalesAttributionSchema },
      { name: WorkforceAudit.name, schema: WorkforceAuditSchema },
      { name: User.name, schema: UserSchema },
      { name: Order.name, schema: OrderSchema },
      { name: POSOrder.name, schema: POSOrderSchema },
    ]),
  ],
  controllers: [WorkforceController],
  providers: [WorkforceService],
  exports: [WorkforceService],
})
export class WorkforceModule {}
