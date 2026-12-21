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
  AttendanceNoteDto,
  AttendanceQueryDto,
  CreateManualAttendanceDto,
  MyAttendanceQueryDto,
  ReviewAttendanceDto,
} from './dto/attendance.dto';
import { WorkforcePageDto } from './dto/workforce.dto';
import { AttendanceService } from './attendance.service';
import type { WorkforceActor } from './workforce.service';

@ApiTags('workforce')
@ApiBearerAuth()
@Controller('workforce/attendance')
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)
export class AttendanceController {
  constructor(private readonly attendance: AttendanceService) {}

  // Self-service routes are declared before ':id' routes.
  @Post('me/clock-in')
  @Roles(UserRole.STAFF, UserRole.ADMIN, UserRole.SUPER_ADMIN)
  clockIn(
    @Body() dto: AttendanceNoteDto,
    @CurrentUser() actor: WorkforceActor,
  ) {
    return this.attendance.clockIn(actor, dto.note);
  }

  @Post('me/clock-out')
  @Roles(UserRole.STAFF, UserRole.ADMIN, UserRole.SUPER_ADMIN)
  clockOut(
    @Body() dto: AttendanceNoteDto,
    @CurrentUser() actor: WorkforceActor,
  ) {
    return this.attendance.clockOut(actor, dto.note);
  }

  @Get('me')
  @Roles(UserRole.STAFF, UserRole.ADMIN, UserRole.SUPER_ADMIN)
  mine(
    @Query() query: MyAttendanceQueryDto,
    @CurrentUser() actor: WorkforceActor,
  ) {
    return this.attendance.myRecords(actor, query);
  }

  @Get()
  list(
    @Query() query: AttendanceQueryDto,
    @CurrentUser() actor: WorkforceActor,
  ) {
    return this.attendance.list(query, actor);
  }

  @Post()
  createManual(
    @Body() dto: CreateManualAttendanceDto,
    @CurrentUser() actor: WorkforceActor,
  ) {
    return this.attendance.createManual(dto, actor);
  }

  @Post(':id/review')
  review(
    @Param('id') id: string,
    @Body() dto: ReviewAttendanceDto,
    @CurrentUser() actor: WorkforceActor,
  ) {
    return this.attendance.review(id, dto, actor);
  }

  @Get(':id/history')
  history(
    @Param('id') id: string,
    @Query() query: WorkforcePageDto,
    @CurrentUser() actor: WorkforceActor,
  ) {
    return this.attendance.history(id, query, actor);
  }
}
