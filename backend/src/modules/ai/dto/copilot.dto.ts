import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';

export class CopilotAskDto {
  @ApiProperty({ example: 'Doanh thu tháng này so với tháng trước thế nào?' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(2, { message: 'Câu hỏi quá ngắn' })
  @MaxLength(1000, { message: 'Câu hỏi tối đa 1000 ký tự' })
  question: string;
}

export class RunToolDto {
  @ApiPropertyOptional({
    example: { startDate: '2026-12-01', endDate: '2026-12-15' },
  })
  @IsOptional()
  @IsObject()
  args?: Record<string, unknown>;
}

export class AiUsageQueryDto {
  @ApiPropertyOptional({ default: 7 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(90)
  days?: number;
}
