import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';
import { UserRole } from '../../common/enums';
import {
  AdjustmentQueryDto,
  AssignmentQueryDto,
  AssignShiftDto,
  CreateShiftDto,
  DirectAdjustmentDto,
  MyTimesheetQueryDto,
  PeriodActionDto,
  PeriodParamDto,
  RequestAdjustmentDto,
  ReviewAdjustmentDto,
  ShiftQueryDto,
  TimesheetQueryDto,
  UpdateShiftDto,
} from './dto/shift.dto';
import { AttendanceTimeOpsService } from './attendance-time-ops.service';
import type { WorkforceActor } from './workforce.service';

/** WF-TIME-01b: shift definitions and per-day assignment (admin only). */
@ApiTags('workforce')
@ApiBearerAuth()
@Controller('workforce/shifts')
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)
export class ShiftController {
  constructor(private readonly ops: AttendanceTimeOpsService) {}

  @Get('assignments')
  assignments(
    @Query() query: AssignmentQueryDto,
    @CurrentUser() actor: WorkforceActor,
  ) {
    return this.ops.listAssignments(query, actor);
  }

  @Put('assignments')
  assign(@Body() dto: AssignShiftDto, @CurrentUser() actor: WorkforceActor) {
    return this.ops.assignShift(dto, actor);
  }

  @Get()
  list(@Query() query: ShiftQueryDto, @CurrentUser() actor: WorkforceActor) {
    return this.ops.listShifts(query, actor);
  }

  @Post()
  create(@Body() dto: CreateShiftDto, @CurrentUser() actor: WorkforceActor) {
    return this.ops.createShift(dto, actor);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() dto: UpdateShiftDto,
    @CurrentUser() actor: WorkforceActor,
  ) {
    return this.ops.updateShift(id, dto, actor);
  }
}

/** WF-TIME-01b: timesheet, adjustment requests and month locks. */
@ApiTags('workforce')
@ApiBearerAuth()
@Controller('workforce/attendance')
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)
export class AttendanceTimeOpsController {
  constructor(private readonly ops: AttendanceTimeOpsService) {}

  @Get('me/timesheet')
  @Roles(UserRole.STAFF, UserRole.ADMIN, UserRole.SUPER_ADMIN)
  myTimesheet(
    @Query() query: MyTimesheetQueryDto,
    @CurrentUser() actor: WorkforceActor,
  ) {
    return this.ops.myTimesheet(query.from, query.to, actor);
  }

  @Get('timesheet')
  timesheet(
    @Query() query: TimesheetQueryDto,
    @CurrentUser() actor: WorkforceActor,
  ) {
    return this.ops.timesheet(query.employeeId, query.from, query.to, actor);
  }

  @Get('adjustments')
  adjustments(
    @Query() query: AdjustmentQueryDto,
    @CurrentUser() actor: WorkforceActor,
  ) {
    return this.ops.listAdjustments(query, actor);
  }

  @Post('adjustments/:adjustmentId/review')
  reviewAdjustment(
    @Param('adjustmentId') adjustmentId: string,
    @Body() dto: ReviewAdjustmentDto,
    @CurrentUser() actor: WorkforceActor,
  ) {
    return this.ops.reviewAdjustment(adjustmentId, dto, actor);
  }

  @Get('periods')
  periods(@CurrentUser() actor: WorkforceActor) {
    return this.ops.listPeriods(actor);
  }

  @Post('periods/:period/lock')
  lock(
    @Param() params: PeriodParamDto,
    @Body() dto: PeriodActionDto,
    @CurrentUser() actor: WorkforceActor,
  ) {
    return this.ops.lockPeriod(params.period, dto.reason, actor);
  }

  @Post('periods/:period/unlock')
  @Roles(UserRole.SUPER_ADMIN)
  unlock(
    @Param() params: PeriodParamDto,
    @Body() dto: PeriodActionDto,
    @CurrentUser() actor: WorkforceActor,
  ) {
    return this.ops.unlockPeriod(params.period, dto.reason, actor);
  }

  // Owner decision: SUPER_ADMIN may correct a record directly, with a reason.
  @Post(':id/adjust')
  @Roles(UserRole.SUPER_ADMIN)
  directAdjust(
    @Param('id') id: string,
    @Body() dto: DirectAdjustmentDto,
    @CurrentUser() actor: WorkforceActor,
  ) {
    return this.ops.directAdjust(id, dto, actor);
  }

  // Staff may request a correction of their own record (checked in the service).
  @Post(':id/adjustments')
  @Roles(UserRole.STAFF, UserRole.ADMIN, UserRole.SUPER_ADMIN)
  requestAdjustment(
    @Param('id') id: string,
    @Body() dto: RequestAdjustmentDto,
    @CurrentUser() actor: WorkforceActor,
  ) {
    return this.ops.requestAdjustment(id, dto, actor);
  }
}
