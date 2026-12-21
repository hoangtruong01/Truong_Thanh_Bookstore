import { Type } from 'class-transformer';
import { IsInt, IsMongoId, IsOptional, Max, Min } from 'class-validator';

export class SupplierLeadTimeQueryDto {
  /** Cửa sổ quan sát (ngày), mặc định 365. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(30)
  @Max(1095)
  lookbackDays?: number;

  @IsOptional()
  @IsMongoId()
  supplierId?: string;
}
