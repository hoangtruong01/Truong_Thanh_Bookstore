import {
  Body,
  Controller,
  Get,
  Patch,
  Query,
  UseGuards,
  Res,
} from '@nestjs/common';
import { Response } from 'express';
import { AuthGuard } from '@nestjs/passport';
import {
  ApiBearerAuth,
  ApiTags,
  ApiOperation,
  ApiQuery,
} from '@nestjs/swagger';
import { ReportsService } from './reports.service';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { StaffPermission, UserRole } from '../../common/enums';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { ReportSettingsService } from './report-settings.service';
import { UpdateReportSettingsDto } from './dto/report-settings.dto';
import {
  InventoryLedgerQueryDto,
  ReorderSuggestionQueryDto,
} from './dto/inventory-ledger.dto';
import { SupplierLeadTimeService } from './lead-time/supplier-lead-time.service';
import { SupplierLeadTimeQueryDto } from './lead-time/supplier-lead-time.dto';

@ApiTags('reports')
@Controller('reports')
@UseGuards(AuthGuard('jwt'), PermissionsGuard)
@Permissions(StaffPermission.VIEW_REPORTS)
@ApiBearerAuth()
export class ReportsController {
  constructor(
    private reportsService: ReportsService,
    private reportSettingsService: ReportSettingsService,
    private supplierLeadTimeService: SupplierLeadTimeService,
  ) {}

  /**
   * DI-01: Cấu hình định nghĩa chỉ tiêu (vd. doanh thu có gồm phí ship).
   * Người có quyền xem báo cáo được đọc để hiểu số liệu; chỉ ADMIN được sửa.
   */
  @Get('settings')
  @ApiOperation({ summary: 'Xem cấu hình định nghĩa chỉ tiêu báo cáo' })
  getSettings() {
    return this.reportSettingsService.get();
  }

  @Patch('settings')
  @UseGuards(RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary:
      'Cập nhật cấu hình báo cáo (chỉ ADMIN): doanh thu gồm/không gồm phí ship',
  })
  updateSettings(
    @Body() dto: UpdateReportSettingsDto,
    @CurrentUser() user: { id?: string; fullName?: string; email?: string },
  ) {
    return this.reportSettingsService.update(dto, user);
  }

  @Get('dashboard')
  @ApiOperation({ summary: 'Get dashboard statistics' })
  getDashboard() {
    return this.reportsService.getDashboard();
  }

  @Get('revenue')
  @ApiOperation({
    summary: 'Get revenue by date range and sales channel (NEW-013)',
  })
  @ApiQuery({ name: 'startDate', required: false })
  @ApiQuery({ name: 'endDate', required: false })
  @ApiQuery({
    name: 'channel',
    required: false,
    enum: ['ALL', 'POS', 'WEB', 'MOBILE', 'WHOLESALE'],
  })
  getRevenue(
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
    @Query('channel') channel?: string,
  ) {
    return this.reportsService.getRevenue(startDate, endDate, channel);
  }

  @Get('financial-reconciliation')
  @ApiOperation({
    summary:
      'T08: Báo cáo đối soát tài chính giữa Doanh thu theo đơn và Dòng tiền thực tế theo ngày (Cash vs Accrual)',
  })
  @ApiQuery({ name: 'startDate', required: false, example: '2026-11-10' })
  @ApiQuery({ name: 'endDate', required: false, example: '2026-11-12' })
  getFinancialReconciliation(
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.reportsService.getFinancialReconciliation(startDate, endDate);
  }

  @Get('best-selling-products')
  @ApiOperation({ summary: 'Get best selling products' })
  @ApiQuery({ name: 'limit', required: false })
  getBestSellingProducts(@Query('limit') limit?: number) {
    return this.reportsService.getBestSellingProducts(limit);
  }

  @Get('low-stock-products')
  @ApiOperation({ summary: 'Get low stock products' })
  getLowStockProducts() {
    return this.reportsService.getLowStockProducts();
  }

  @Get('notifications')
  @ApiOperation({ summary: 'Get admin system notifications' })
  getNotifications() {
    return this.reportsService.getNotifications();
  }

  @Get('dashboard/advanced')
  @ApiOperation({ summary: 'Get advanced dashboard reports' })
  getAdvancedDashboard() {
    return this.reportsService.getAdvancedDashboard();
  }

  @Get('summary')
  @ApiOperation({ summary: 'Lấy báo cáo tổng hợp KPI và biểu đồ dashboard' })
  @ApiQuery({
    name: 'range',
    required: false,
    enum: ['day', 'week', 'month', 'year'],
  })
  getSummary(@Query('range') range?: 'day' | 'week' | 'month' | 'year') {
    return this.reportsService.getSummary(range);
  }

  @Get('order-status-stats')
  @ApiOperation({ summary: 'Lấy phân bổ tỷ lệ các trạng thái đơn hàng' })
  getOrderStatusStats() {
    return this.reportsService.getOrderStatusStats();
  }

  @Get('category-revenue')
  @ApiOperation({
    summary: 'Lấy cơ cấu doanh thu theo danh mục sản phẩm (NEW-016)',
  })
  @ApiQuery({ name: 'startDate', required: false })
  @ApiQuery({ name: 'endDate', required: false })
  @ApiQuery({
    name: 'channel',
    required: false,
    enum: ['ALL', 'POS', 'WEB', 'MOBILE', 'WHOLESALE'],
  })
  getCategoryRevenue(
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
    @Query('channel') channel?: string,
  ) {
    return this.reportsService.getCategoryRevenue(startDate, endDate, channel);
  }

  /**
   * ERP-05 / REP-02 & REP-04: Báo cáo Nhập Xuất Tồn và Lãi Gộp
   */
  @Get('inventory-ledger-profit')
  @ApiOperation({
    summary: 'Báo cáo Nhập Xuất Tồn và Lãi Gộp theo sản phẩm và kỳ (ERP-05)',
  })
  getInventoryLedgerProfit(@Query() query: InventoryLedgerQueryDto) {
    return this.reportsService.getInventoryLedgerAndProfit(query);
  }

  /**
   * DOC-04: Xuất Excel Báo cáo Nhập Xuất Tồn và Lãi Gộp
   */
  @Get('export/inventory-ledger-profit')
  @ApiOperation({
    summary: 'Xuất file Excel Báo cáo Nhập Xuất Tồn và Lãi Gộp (ERP-05)',
  })
  async exportInventoryLedgerProfit(
    @Query() query: InventoryLedgerQueryDto,
    @Res() res: Response,
  ) {
    const buffer =
      await this.reportsService.exportInventoryLedgerProfitToExcel(query);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader(
      'Content-Disposition',
      'attachment; filename=nhap-xuat-ton-lai-gop.xlsx',
    );
    res.send(buffer);
  }

  /**
   * ERP-06: Đề xuất nhập hàng thông minh (Smart Reordering Suggestions)
   */
  @Get('reorder-suggestions')
  @ApiOperation({
    summary: 'Gợi ý và đề xuất số lượng đặt mua hàng thông minh (ERP-06)',
  })
  getReorderSuggestions(@Query() query: ReorderSuggestionQueryDto) {
    return this.reportsService.getReorderSuggestions(query);
  }

  /**
   * PROC-01: Lead time và tỷ lệ giao đúng hạn của NCC từ PO ↔ phiếu nhập thực tế.
   */
  @Get('supplier-lead-times')
  @ApiOperation({
    summary: 'Lead time và tỷ lệ giao đúng hạn của nhà cung cấp (PROC-01)',
  })
  getSupplierLeadTimes(@Query() query: SupplierLeadTimeQueryDto) {
    return this.supplierLeadTimeService.getLeadTimes({
      lookbackDays: query.lookbackDays,
      supplierId: query.supplierId,
    });
  }
}
