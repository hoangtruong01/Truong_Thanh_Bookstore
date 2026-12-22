import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { AdjustmentStatus } from '../schemas/shift.schema';
import { MyAttendanceQueryDto } from './attendance.dto';
import { WorkforcePageDto } from './workforce.dto';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;
// Instants must carry an explicit offset so they never depend on server local time.
const INSTANT = /T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

class ReasonDto {
  @IsString()
  @Transform(trim)
  @Matches(/\S/)
  @MinLength(3)
  @MaxLength(500)
  reason: string;
}

export class CreateShiftDto {
  @IsString()
  @Transform(trim)
  @Matches(/^[A-Za-z0-9_-]{1,20}$/)
  code: string;

  @IsString()
  @Transform(trim)
  @MinLength(1)
  @MaxLength(100)
  name: string;

  @Matches(HM)
  startTime: string;

  @Matches(HM)
  endTime: string;

  @IsBoolean()
  overnight: boolean;

  @IsInt()
  @Min(0)
  @Max(720)
  breakMinutes: number;
}

export class UpdateShiftDto {
  @IsOptional()
  @IsString()
  @Transform(trim)
  @MinLength(1)
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @Matches(HM)
  startTime?: string;

  @IsOptional()
  @Matches(HM)
  endTime?: string;

  @IsOptional()
  @IsBoolean()
  overnight?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(720)
  breakMinutes?: number;

  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @IsInt()
  @Min(1)
  expectedRevision: number;

  @IsString()
  @Transform(trim)
  @Matches(/\S/)
  @MinLength(3)
  @MaxLength(500)
  reason: string;
}

export class ShiftQueryDto extends WorkforcePageDto {
  @IsOptional()
  @Transform(({ value }) =>
    value === 'true' ? true : value === 'false' ? false : value,
  )
  @IsBoolean()
  active?: boolean;
}

export class AssignShiftDto {
  @IsMongoId()
  employeeId: string;

  @Matches(DAY)
  @IsDateString({ strict: true })
  workDate: string;

  @IsMongoId()
  shiftId: string;

  /** Omit to create; required to change an existing assignment (CAS). */
  @IsOptional()
  @IsInt()
  @Min(1)
  expectedRevision?: number;

  @IsString()
  @Transform(trim)
  @Matches(/\S/)
  @MinLength(3)
  @MaxLength(500)
  reason: string;
}

export class AssignmentQueryDto extends MyAttendanceQueryDto {
  @IsOptional()
  @IsMongoId()
  employeeId?: string;
}

export class TimesheetQueryDto {
  @IsMongoId()
  employeeId: string;

  @Matches(DAY)
  @IsDateString({ strict: true })
  from: string;

  @Matches(DAY)
  @IsDateString({ strict: true })
  to: string;
}

export class MyTimesheetQueryDto {
  @Matches(DAY)
  @IsDateString({ strict: true })
  from: string;

  @Matches(DAY)
  @IsDateString({ strict: true })
  to: string;
}

export class RequestAdjustmentDto extends ReasonDto {
  @IsDateString({ strict: true })
  @Matches(INSTANT)
  clockInAt: string;

  @IsDateString({ strict: true })
  @Matches(INSTANT)
  clockOutAt: string;

  /** Record revision the request is based on (CAS). */
  @IsInt()
  @Min(1)
  expectedRevision: number;
}

/** SUPER_ADMIN direct correction; reason = the employee's legitimate reason. */
export class DirectAdjustmentDto extends RequestAdjustmentDto {}

export class ReviewAdjustmentDto extends ReasonDto {
  @IsIn([AdjustmentStatus.APPROVED, AdjustmentStatus.REJECTED])
  decision: AdjustmentStatus.APPROVED | AdjustmentStatus.REJECTED;

  /** Adjustment revision (CAS). */
  @IsInt()
  @Min(1)
  expectedRevision: number;
}

export class AdjustmentQueryDto extends WorkforcePageDto {
  @IsOptional()
  @IsIn(Object.values(AdjustmentStatus))
  status?: AdjustmentStatus;

  @IsOptional()
  @IsMongoId()
  employeeId?: string;
}

export class PeriodParamDto {
  @Matches(PERIOD)
  period: string;
}

export class PeriodActionDto extends ReasonDto {}
