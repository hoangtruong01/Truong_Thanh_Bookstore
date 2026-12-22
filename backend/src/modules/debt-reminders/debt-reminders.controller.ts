import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { StaffPermission, UserRole } from '../../common/enums';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import {
  BatchQueryDto,
  DebtorQueryDto,
  PreviewRemindersDto,
  PreviewTemplateDto,
  RetryItemParamDto,
  SaveTemplateDto,
  SendRemindersDto,
  UpsertDebtContactDto,
} from './dto/debt-reminder.dto';
import { DebtActor, DebtRemindersService } from './debt-reminders.service';

type Req = { user: DebtActor };

/** Debt reminders for wholesale customers (MANAGE_FINANCE; ADMIN bypasses). */
@ApiTags('debt-reminders')
@ApiBearerAuth()
@Controller('debt-reminders')
@UseGuards(AuthGuard('jwt'), PermissionsGuard)
export class DebtRemindersController {
  constructor(private readonly service: DebtRemindersService) {}

  @Get('template')
  @Permissions(StaffPermission.MANAGE_FINANCE)
  getTemplate() {
    return this.service.getTemplate();
  }

  @Get('debtors')
  @Permissions(StaffPermission.MANAGE_FINANCE)
  listDebtors(@Query() query: DebtorQueryDto) {
    return this.service.listDebtors(query);
  }

  @Get('debtors/:customerId')
  @Permissions(StaffPermission.MANAGE_FINANCE)
  debtorDetail(@Param('customerId') customerId: string) {
    return this.service.debtorDetail(customerId);
  }

  @Put('contacts/:customerId')
  @Permissions(StaffPermission.MANAGE_FINANCE)
  upsertContact(
    @Param('customerId') customerId: string,
    @Body() dto: UpsertDebtContactDto,
    @Request() req: Req,
  ) {
    return this.service.upsertContact(customerId, dto, req.user);
  }

  @Post('preview')
  @HttpCode(200)
  @Permissions(StaffPermission.MANAGE_FINANCE)
  preview(@Body() dto: PreviewRemindersDto, @Request() req: Req) {
    return this.service.previewReminders(dto.customerIds, req.user);
  }

  @Post('send')
  @Permissions(StaffPermission.MANAGE_FINANCE)
  send(@Body() dto: SendRemindersDto, @Request() req: Req) {
    return this.service.sendReminders(dto, req.user);
  }

  @Get('batches')
  @Permissions(StaffPermission.MANAGE_FINANCE)
  listBatches(@Query() query: BatchQueryDto) {
    return this.service.listBatches(query);
  }

  @Get('batches/:id')
  @Permissions(StaffPermission.MANAGE_FINANCE)
  getBatch(@Param('id') id: string) {
    return this.service.getBatch(id);
  }

  @Post('batches/:batchId/items/:itemId/retry')
  @HttpCode(200)
  @Permissions(StaffPermission.MANAGE_FINANCE)
  retry(@Param() params: RetryItemParamDto) {
    return this.service.retryItem(params.batchId, params.itemId);
  }
}

/** Template editing: ADMIN / SUPER_ADMIN only (also enforced in the service). */
@ApiTags('debt-reminders')
@ApiBearerAuth()
@Controller('debt-reminders')
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)
export class DebtReminderTemplateController {
  constructor(private readonly service: DebtRemindersService) {}

  @Put('template')
  saveTemplate(@Body() dto: SaveTemplateDto, @Request() req: Req) {
    return this.service.saveTemplate(dto, req.user);
  }

  @Post('template/preview')
  @HttpCode(200)
  previewTemplate(@Body() dto: PreviewTemplateDto, @Request() req: Req) {
    return this.service.previewTemplate(dto, req.user);
  }
}
