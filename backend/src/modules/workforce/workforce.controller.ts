import {
  Body,
  Controller,
  Get,
  Param,
  ParseEnumPipe,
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
  ApproveAttributionDto,
  CreateEmployeeDto,
  EmployeeQueryDto,
  SaveAttributionDto,
  UpdateEmployeeDto,
  WorkforcePageDto,
} from './dto/workforce.dto';
import { AttributionSource } from './schemas/workforce.schema';
import { WorkforceActor, WorkforceService } from './workforce.service';

@ApiTags('workforce')
@ApiBearerAuth()
@Controller('workforce')
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)
export class WorkforceController {
  constructor(private readonly workforce: WorkforceService) {}

  @Get('employees/me')
  @Roles(UserRole.STAFF, UserRole.ADMIN, UserRole.SUPER_ADMIN)
  me(@CurrentUser() actor: WorkforceActor) {
    return this.workforce.getMyProfile(actor);
  }

  @Get('employees')
  list(@Query() query: EmployeeQueryDto, @CurrentUser() actor: WorkforceActor) {
    return this.workforce.listEmployees(query, actor);
  }

  @Post('employees')
  create(@Body() dto: CreateEmployeeDto, @CurrentUser() actor: WorkforceActor) {
    return this.workforce.createEmployee(dto, actor);
  }

  @Get('employees/:id')
  get(@Param('id') id: string, @CurrentUser() actor: WorkforceActor) {
    return this.workforce.getEmployee(id, actor);
  }

  @Put('employees/:id')
  update(
    @Param('id') id: string,
    @Body() dto: UpdateEmployeeDto,
    @CurrentUser() actor: WorkforceActor,
  ) {
    return this.workforce.updateEmployee(id, dto, actor);
  }

  @Get('employees/:id/history')
  employeeHistory(
    @Param('id') id: string,
    @Query() query: WorkforcePageDto,
    @CurrentUser() actor: WorkforceActor,
  ) {
    return this.workforce.history('EMPLOYEE', id, query, actor);
  }

  @Get('attributions/:sourceType/:sourceId')
  attribution(
    @Param('sourceType', new ParseEnumPipe(AttributionSource))
    sourceType: AttributionSource,
    @Param('sourceId') id: string,
    @CurrentUser() actor: WorkforceActor,
  ) {
    return this.workforce.getAttribution(sourceType, id, actor);
  }

  @Put('attributions/:sourceType/:sourceId')
  save(
    @Param('sourceType', new ParseEnumPipe(AttributionSource))
    sourceType: AttributionSource,
    @Param('sourceId') id: string,
    @Body() dto: SaveAttributionDto,
    @CurrentUser() actor: WorkforceActor,
  ) {
    return this.workforce.saveAttribution(sourceType, id, dto, actor);
  }

  @Post('attributions/:sourceType/:sourceId/approve')
  approve(
    @Param('sourceType', new ParseEnumPipe(AttributionSource))
    sourceType: AttributionSource,
    @Param('sourceId') id: string,
    @Body() dto: ApproveAttributionDto,
    @CurrentUser() actor: WorkforceActor,
  ) {
    return this.workforce.approveAttribution(sourceType, id, dto, actor);
  }

  @Get('attribution-history/:id')
  attributionHistory(
    @Param('id') id: string,
    @Query() query: WorkforcePageDto,
    @CurrentUser() actor: WorkforceActor,
  ) {
    return this.workforce.history('ATTRIBUTION', id, query, actor);
  }
}
