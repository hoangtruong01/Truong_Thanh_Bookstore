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
import {
  AttendanceRecord,
  AttendanceRecordSchema,
} from './schemas/attendance.schema';
import {
  AttendanceAdjustment,
  AttendanceAdjustmentSchema,
  AttendancePeriodLock,
  AttendancePeriodLockSchema,
  ShiftAssignment,
  ShiftAssignmentSchema,
  ShiftDefinition,
  ShiftDefinitionSchema,
} from './schemas/shift.schema';
import {
  LeaveRequest,
  LeaveRequestSchema,
  OvertimeRequest,
  OvertimeRequestSchema,
} from './schemas/leave.schema';
import { WorkforceController } from './workforce.controller';
import { WorkforceService } from './workforce.service';
import { AttendanceController } from './attendance.controller';
import { AttendanceService } from './attendance.service';
import {
  AttendanceTimeOpsController,
  ShiftController,
} from './attendance-time-ops.controller';
import { AttendanceTimeOpsService } from './attendance-time-ops.service';
import { WorkforceRequestsController } from './workforce-requests.controller';
import { WorkforceRequestsService } from './workforce-requests.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Employee.name, schema: EmployeeSchema },
      { name: AttendanceRecord.name, schema: AttendanceRecordSchema },
      { name: ShiftDefinition.name, schema: ShiftDefinitionSchema },
      { name: ShiftAssignment.name, schema: ShiftAssignmentSchema },
      { name: AttendanceAdjustment.name, schema: AttendanceAdjustmentSchema },
      { name: AttendancePeriodLock.name, schema: AttendancePeriodLockSchema },
      { name: LeaveRequest.name, schema: LeaveRequestSchema },
      { name: OvertimeRequest.name, schema: OvertimeRequestSchema },
      { name: SalesAttribution.name, schema: SalesAttributionSchema },
      { name: WorkforceAudit.name, schema: WorkforceAuditSchema },
      { name: User.name, schema: UserSchema },
      { name: Order.name, schema: OrderSchema },
      { name: POSOrder.name, schema: POSOrderSchema },
    ]),
  ],
  controllers: [
    WorkforceController,
    AttendanceController,
    AttendanceTimeOpsController,
    ShiftController,
    WorkforceRequestsController,
  ],
  providers: [
    WorkforceService,
    AttendanceService,
    AttendanceTimeOpsService,
    WorkforceRequestsService,
  ],
  exports: [WorkforceService],
})
export class WorkforceModule {}
