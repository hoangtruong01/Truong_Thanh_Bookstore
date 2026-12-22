import { Transform } from 'class-transformer';
import {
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
import {
  HalfDay,
  OvertimeTiming,
  RequestStatus,
} from '../schemas/leave.schema';
import { WorkforcePageDto } from './workforce.dto';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const upper = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

class ReasonDto {
  @IsString()
  @Transform(trim)
  @Matches(/\S/)
  @MinLength(3)
  @MaxLength(500)
  reason: string;
}

/** WF-TIME-01c. `employeeId` is only honoured for admins (checked in the service). */
export class CreateLeaveRequestDto extends ReasonDto {
  @IsOptional()
  @IsMongoId()
  employeeId?: string;

  // Validated against the configured list in the service (WF_LEAVE_TYPES).
  @IsString()
  @Transform(upper)
  @Matches(/^[A-Z0-9_]{1,20}$/)
  type: string;

  @Matches(DAY)
  @IsDateString({ strict: true })
  fromDate: string;

  @Matches(DAY)
  @IsDateString({ strict: true })
  toDate: string;

  @IsOptional()
  @IsIn(Object.values(HalfDay))
  halfDay?: HalfDay;
}

export class CreateOvertimeRequestDto extends ReasonDto {
  @IsOptional()
  @IsMongoId()
  employeeId?: string;

  @Matches(DAY)
  @IsDateString({ strict: true })
  workDate: string;

  @IsInt()
  @Min(1)
  @Max(720)
  minutes: number;

  /** Optional; derived from workDate vs today when omitted. */
  @IsOptional()
  @IsIn(Object.values(OvertimeTiming))
  timing?: OvertimeTiming;

  /** Optional link to an attendance record of the same employee and day (POST only). */
  @IsOptional()
  @IsMongoId()
  attendanceRecordId?: string;
}

export class ReviewRequestDto extends ReasonDto {
  @IsIn([RequestStatus.APPROVED, RequestStatus.REJECTED])
  decision: RequestStatus.APPROVED | RequestStatus.REJECTED;

  /** Request revision (CAS). */
  @IsInt()
  @Min(1)
  expectedRevision: number;
}

export class CancelRequestDto extends ReasonDto {
  /** Request revision (CAS). */
  @IsInt()
  @Min(1)
  expectedRevision: number;
}

export class RequestQueryDto extends WorkforcePageDto {
  @IsOptional()
  @IsIn(Object.values(RequestStatus))
  status?: RequestStatus;

  @IsOptional()
  @IsMongoId()
  employeeId?: string;

  @IsOptional()
  @Matches(DAY)
  @IsDateString({ strict: true })
  from?: string;

  @IsOptional()
  @Matches(DAY)
  @IsDateString({ strict: true })
  to?: string;
}

export class MyRequestQueryDto extends WorkforcePageDto {
  @IsOptional()
  @IsIn(Object.values(RequestStatus))
  status?: RequestStatus;
}

export class LeaveSummaryQueryDto {
  @IsMongoId()
  employeeId: string;

  @Matches(DAY)
  @IsDateString({ strict: true })
  from: string;

  @Matches(DAY)
  @IsDateString({ strict: true })
  to: string;
}

export class MyLeaveSummaryQueryDto {
  @Matches(DAY)
  @IsDateString({ strict: true })
  from: string;

  @Matches(DAY)
  @IsDateString({ strict: true })
  to: string;
}
