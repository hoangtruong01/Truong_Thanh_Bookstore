import { CurrentUser } from '../../common/decorators/current-user.decorator';
import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiTags, ApiOperation } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { LandingPageService } from './landing-page.service';
import {
  CreateLandingPageDto,
  GenerateLandingPageDto,
  SubmitOrderDto,
} from './dto/landing-page.dto';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { StaffPermission } from '../../common/enums';

@ApiTags('landing-pages')
@Controller('landing-pages')
export class LandingPageController {
  constructor(private readonly landingPageService: LandingPageService) {}

  @Get()
  @UseGuards(AuthGuard('jwt'), PermissionsGuard)
  @Permissions(StaffPermission.MANAGE_LANDING_PAGES)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Lấy tất cả landing pages' })
  findAll() {
    return this.landingPageService.findAll();
  }

  // Public endpoint to load landing page by slug
  @Get('public/:slug')
  @ApiOperation({ summary: 'Lấy landing page công khai bằng slug' })
  findBySlug(@Param('slug') slug: string) {
    return this.landingPageService.findBySlug(slug);
  }

  @Get(':id')
  @UseGuards(AuthGuard('jwt'), PermissionsGuard)
  @Permissions(StaffPermission.MANAGE_LANDING_PAGES)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Lấy thông tin chi tiết một landing page' })
  findOne(@Param('id') id: string) {
    return this.landingPageService.findOne(id);
  }

  @Post()
  @UseGuards(AuthGuard('jwt'), PermissionsGuard)
  @Permissions(StaffPermission.MANAGE_LANDING_PAGES)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Tạo một landing page thủ công' })
  create(@Body() dto: CreateLandingPageDto) {
    return this.landingPageService.create(dto);
  }

  @Put(':id')
  @UseGuards(AuthGuard('jwt'), PermissionsGuard)
  @Permissions(StaffPermission.MANAGE_LANDING_PAGES)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Cập nhật landing page' })
  update(@Param('id') id: string, @Body() dto: CreateLandingPageDto) {
    return this.landingPageService.update(id, dto);
  }

  @Delete(':id')
  @UseGuards(AuthGuard('jwt'), PermissionsGuard)
  @Permissions(StaffPermission.MANAGE_LANDING_PAGES)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Xóa landing page' })
  remove(@Param('id') id: string) {
    return this.landingPageService.remove(id);
  }

  // Public endpoint for submitting checkout orders from landing pages
  // Giới hạn tần suất ngang POST /orders (guest): 10 request / 60 giây / IP.
  @Post('submit-order')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiOperation({ summary: 'Gửi đơn hàng từ landing page' })
  submitOrder(@Body() dto: SubmitOrderDto) {
    return this.landingPageService.submitOrder(dto);
  }

  @Post('generate')
  @UseGuards(AuthGuard('jwt'), PermissionsGuard)
  @Permissions(StaffPermission.MANAGE_LANDING_PAGES)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Tạo giao diện landing page bằng AI (qua AI Gateway)',
  })
  generate(
    @Body() dto: GenerateLandingPageDto,
    @CurrentUser('id') userId?: string,
  ) {
    return this.landingPageService.generateLandingPage(dto, userId);
  }
}
