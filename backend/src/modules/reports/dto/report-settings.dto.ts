import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional } from 'class-validator';

export class UpdateReportSettingsDto {
  @ApiPropertyOptional({
    description: 'Doanh thu báo cáo có gồm phí vận chuyển thu của khách không',
  })
  @IsOptional()
  @IsBoolean()
  revenueIncludesShipping?: boolean;
}
