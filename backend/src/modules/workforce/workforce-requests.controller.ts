import {
  Body,
  Controller,
  Get,
  Param,
  Post,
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
  CancelRequestDto,
  CreateLeaveRequestDto,
  CreateOvertimeRequestDto,
  LeaveSummaryQueryDto,
  MyLeaveSummaryQueryDto,
  MyRequestQueryDto,
  RequestQueryDto,
  ReviewRequestDto,
} from './dto/request.dto';
import { WorkforceRequestsService } from './workforce-requests.service';
import type { WorkforceActor } from './workforce.service';

const STAFF_UP = [UserRole.STAFF, UserRole.ADMIN, UserRole.SUPER_ADMIN];

/**
 * WF-TIME-01c: leave and overtime requests. Admin-only by default; the
 * staff-facing routes re-declare roles and are scoped to the caller in the service.
 */
@ApiTags('workforce')
@ApiBearerAuth()
@Controller('workforce/requests')
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)
export class WorkforceRequestsController {
  constructor(private readonly requests: WorkforceRequestsService) {}

  // ----------------------------------------------------------------- leave

  @Post('leave')
  @Roles(...STAFF_UP)
  createLeave(
    @Body() dto: CreateLeaveRequestDto,
    @CurrentUser() actor: WorkforceActor,
  ) {
    return this.requests.createLeave(dto, actor);
  }

  @Get('leave/me')
  @Roles(...STAFF_UP)
  myLeave(
    @Query() query: MyRequestQueryDto,
    @CurrentUser() actor: WorkforceActor,
  ) {
    return this.requests.myLeave(query, actor);
  }

  @Get('leave/me/summary')
  @Roles(...STAFF_UP)
  myLeaveSummary(
    @Query() query: MyLeaveSummaryQueryDto,
    @CurrentUser() actor: WorkforceActor,
  ) {
    return this.requests.myLeaveSummary(query, actor);
  }

  @Get('leave/summary')
  leaveSummary(
    @Query() query: LeaveSummaryQueryDto,
    @CurrentUser() actor: WorkforceActor,
  ) {
    return this.requests.leaveSummary(query, actor);
  }

  @Get('leave')
  listLeave(
    @Query() query: RequestQueryDto,
    @CurrentUser() actor: WorkforceActor,
  ) {
    return this.requests.listLeave(query, actor);
  }

  @Post('leave/:id/review')
  reviewLeave(
    @Param('id') id: string,
    @Body() dto: ReviewRequestDto,
    @CurrentUser() actor: WorkforceActor,
  ) {
    return this.requests.reviewLeave(id, dto, actor);
  }

  @Post('leave/:id/cancel')
  @Roles(...STAFF_UP)
  cancelLeave(
    @Param('id') id: string,
    @Body() dto: CancelRequestDto,
    @CurrentUser() actor: WorkforceActor,
  ) {
    return this.requests.cancelLeave(id, dto, actor);
  }

  // -------------------------------------------------------------- overtime

  @Post('overtime')
  @Roles(...STAFF_UP)
  createOvertime(
    @Body() dto: CreateOvertimeRequestDto,
    @CurrentUser() actor: WorkforceActor,
  ) {
    return this.requests.createOvertime(dto, actor);
  }

  @Get('overtime/me')
  @Roles(...STAFF_UP)
  myOvertime(
    @Query() query: MyRequestQueryDto,
    @CurrentUser() actor: WorkforceActor,
  ) {
    return this.requests.myOvertime(query, actor);
  }

  @Get('overtime')
  listOvertime(
    @Query() query: RequestQueryDto,
    @CurrentUser() actor: WorkforceActor,
  ) {
    return this.requests.listOvertime(query, actor);
  }

  @Post('overtime/:id/review')
  reviewOvertime(
    @Param('id') id: string,
    @Body() dto: ReviewRequestDto,
    @CurrentUser() actor: WorkforceActor,
  ) {
    return this.requests.reviewOvertime(id, dto, actor);
  }

  @Post('overtime/:id/cancel')
  @Roles(...STAFF_UP)
  cancelOvertime(
    @Param('id') id: string,
    @Body() dto: CancelRequestDto,
    @CurrentUser() actor: WorkforceActor,
  ) {
    return this.requests.cancelOvertime(id, dto, actor);
  }
}
