import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsDateString,
  IsEnum,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { EmploymentStatus } from '../schemas/workforce.schema';

export class EmployeeProfileDto {
  @IsString()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @Matches(/^[A-Z0-9][A-Z0-9_-]{1,39}$/)
  employeeCode: string;

  @IsString()
  @Matches(/\S/)
  @MaxLength(120)
  department: string;

  @IsString()
  @Matches(/\S/)
  @MaxLength(120)
  position: string;

  @IsArray()
  @ArrayMaxSize(20)
  @ArrayUnique()
  @IsString({ each: true })
  @Matches(/^[A-Z0-9][A-Z0-9_-]{0,39}$/, { each: true })
  storeCodes: string[];

  @IsEnum(EmploymentStatus)
  status: EmploymentStatus;

  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsDateString({ strict: true })
  joinedOn: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsDateString({ strict: true })
  endedOn?: string | null;

  @IsString()
  @Matches(/\S/)
  @MinLength(3)
  @MaxLength(500)
  reason: string;
}
export class CreateEmployeeDto extends EmployeeProfileDto {
  @IsMongoId()
  userId: string;
}
export class UpdateEmployeeDto extends EmployeeProfileDto {
  @IsInt()
  @Min(1)
  expectedRevision: number;
}
export class WorkforcePageDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 25;
}
export class EmployeeQueryDto extends WorkforcePageDto {
  @IsOptional()
  @IsEnum(EmploymentStatus)
  status?: EmploymentStatus;
}
export class SalesAllocationDto {
  @IsMongoId()
  employeeId: string;

  @IsInt()
  @Min(1)
  @Max(10000)
  shareBps: number;
}
export class SaveAttributionDto {
  // 0 creates a draft; subsequent changes compare the persisted revision.
  @IsInt()
  @Min(0)
  expectedRevision: number;

  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => SalesAllocationDto)
  allocations: SalesAllocationDto[];

  @IsOptional()
  @IsMongoId()
  accountManagerId?: string | null;

  @IsString()
  @Matches(/\S/)
  @MinLength(3)
  @MaxLength(500)
  reason: string;
}
export class ApproveAttributionDto {
  @IsInt()
  @Min(1)
  expectedRevision: number;

  // Reference to the owner's approved policy/version, never a default rate.
  @IsString()
  @Matches(/\S/)
  @MinLength(3)
  @MaxLength(200)
  policyReference: string;

  @IsString()
  @Matches(/\S/)
  @MinLength(3)
  @MaxLength(500)
  reason: string;
}
