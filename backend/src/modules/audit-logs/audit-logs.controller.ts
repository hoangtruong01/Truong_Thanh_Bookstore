import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { StaffPermission } from '../../common/enums';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { AuditViewer } from './audit-log.types';
import { AuditLogsService } from './audit-logs.service';
import { AuditLogQueryDto } from './dto/audit-log-query.dto';

/**
 * AUDIT-LOG-01: chỉ có API đọc. Không có route sửa/xoá nhật ký.
 * Guard cho STAFF có ít nhất một quyền module được ghi nhật ký; service lọc tiếp
 * theo từng loại đối tượng (lịch sử tài khoản chỉ ADMIN/SUPER_ADMIN).
 */
@ApiTags('Audit Logs')
@ApiBearerAuth()
@Controller('audit-logs')
@UseGuards(AuthGuard('jwt'), PermissionsGuard)
@Permissions(StaffPermission.MANAGE_INVENTORY, StaffPermission.MANAGE_CUSTOMERS)
export class AuditLogsController {
  constructor(private readonly auditLogs: AuditLogsService) {}

  @Get()
  @ApiOperation({ summary: 'Nhật ký thao tác (lọc theo quyền người xem)' })
  list(@Query() query: AuditLogQueryDto, @CurrentUser() user: AuditViewer) {
    return this.auditLogs.list(query, user);
  }

  @Get('actors')
  @ApiOperation({ summary: 'Danh sách người đã thao tác (cho bộ lọc)' })
  actors(@CurrentUser() user: AuditViewer) {
    return this.auditLogs.actors(user);
  }
}
