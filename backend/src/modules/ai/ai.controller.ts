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
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { StaffPermission } from '../../common/enums';
import { AiGatewayService } from './ai-gateway.service';
import { CopilotService } from './copilot/copilot.service';
import { AiUsageQueryDto, CopilotAskDto, RunToolDto } from './dto/copilot.dto';
import { AiActor } from './tools/business-tool.interface';

/**
 * Trường Thành AI Engine — API cho Admin.
 * Toàn bộ endpoint yêu cầu đăng nhập và quyền VIEW_REPORTS (ADMIN luôn qua).
 * Từng công cụ dữ liệu còn kiểm tra quyền riêng trong BusinessToolRegistry.
 */
@ApiTags('ai')
@ApiBearerAuth()
@Controller('ai')
@UseGuards(AuthGuard('jwt'), PermissionsGuard)
@Permissions(StaffPermission.VIEW_REPORTS)
export class AiController {
  constructor(
    private readonly gateway: AiGatewayService,
    private readonly copilot: CopilotService,
  ) {}

  @Get('status')
  @ApiOperation({
    summary: 'Trạng thái AI Engine (bật/tắt, provider, model, hạn mức)',
  })
  getStatus() {
    return this.gateway.getStatus();
  }

  @Get('usage')
  @ApiOperation({ summary: 'Thống kê lượt gọi và token AI theo tính năng' })
  getUsage(@Query() query: AiUsageQueryDto) {
    return this.gateway.getUsageSummary(query.days ?? 7);
  }

  @Get('copilot/tools')
  @ApiOperation({
    summary: 'Danh sách công cụ dữ liệu người dùng hiện tại được phép dùng',
  })
  listTools(@CurrentUser() user: AiActor) {
    return this.copilot.listTools(user);
  }

  @Post('copilot/tools/:name/run')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @ApiOperation({
    summary: 'Chạy trực tiếp một công cụ dữ liệu (không qua LLM)',
  })
  runTool(
    @Param('name') name: string,
    @Body() dto: RunToolDto,
    @CurrentUser() user: AiActor,
  ) {
    return this.copilot.runTool(name, dto.args ?? {}, user);
  }

  @Post('copilot/ask')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiOperation({
    summary: 'Hỏi Trợ lý Kinh doanh AI (chỉ đọc, có nguồn số liệu)',
  })
  ask(@Body() dto: CopilotAskDto, @CurrentUser() user: AiActor) {
    return this.copilot.ask(dto.question, user);
  }
}
