import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { AttendanceStatus } from '../schemas/attendance.schema';
import { WorkforcePageDto } from './workforce.dto';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

// Instants must carry an explicit offset so they never depend on server local time.
const INSTANT = /T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class AttendanceNoteDto {
  @IsOptional()
  @IsString()
  @Transform(trim)
  @MaxLength(500)
  note?: string;
}

export class MyAttendanceQueryDto extends WorkforcePageDto {
  @IsOptional()
  @Matches(DAY)
  @IsDateString({ strict: true })
  from?: string;

  @IsOptional()
  @Matches(DAY)
  @IsDateString({ strict: true })
  to?: string;
}

export class AttendanceQueryDto extends MyAttendanceQueryDto {
  @IsOptional()
  @IsMongoId()
  employeeId?: string;

  @IsOptional()
  @IsEnum(AttendanceStatus)
  status?: AttendanceStatus;
}

export class CreateManualAttendanceDto {
  @IsMongoId()
  employeeId: string;

  @IsDateString({ strict: true })
  @Matches(INSTANT)
  clockInAt: string;

  @IsDateString({ strict: true })
  @Matches(INSTANT)
  clockOutAt: string;

  @IsOptional()
  @IsString()
  @Transform(trim)
  @MaxLength(500)
  note?: string;

  @IsString()
  @Transform(trim)
  @Matches(/\S/)
  @MinLength(3)
  @MaxLength(500)
  reason: string;
}

export class ReviewAttendanceDto {
  @IsIn([AttendanceStatus.APPROVED, AttendanceStatus.REJECTED])
  decision: AttendanceStatus.APPROVED | AttendanceStatus.REJECTED;

  @IsString()
  @Transform(trim)
  @Matches(/\S/)
  @MinLength(3)
  @MaxLength(500)
  reason: string;

  @IsInt()
  @Min(1)
  expectedRevision: number;
}
