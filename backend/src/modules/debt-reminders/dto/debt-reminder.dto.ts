import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  Equals,
  IsArray,
  IsBase64,
  IsEmail,
  IsIn,
  IsInt,
  IsMongoId,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { PaginationDto } from '../../../common/dto/pagination.dto';
import { CustomerType } from '../../../common/enums';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const lowerList = ({ value }: { value: unknown }) =>
  Array.isArray(value)
    ? value.map((v) => (typeof v === 'string' ? v.trim().toLowerCase() : v))
    : value;

/** Max customers per reminder batch (Gmail daily limits, reviewable preview). */
export const MAX_BATCH_CUSTOMERS = 50;

export class SaveTemplateDto {
  @IsString()
  @Transform(trim)
  @MinLength(3)
  @MaxLength(300)
  subject: string;

  /**
   * Body HTML as base64 (UTF-8). The global request sanitizer strips tables
   * and styles, so the body bypasses it encoded and is sanitised by the
   * service with the email allowlist instead.
   */
  @IsString()
  @IsBase64()
  @MaxLength(400_000)
  bodyHtmlBase64: string;

  @IsInt()
  @Min(1)
  @Max(90)
  payBeforeDays: number;

  @IsInt()
  @Min(0)
  @Max(30)
  cooldownDays: number;

  @IsArray()
  @ArrayMaxSize(5)
  @Transform(lowerList)
  @IsEmail({}, { each: true })
  internalCc: string[];

  /** Version the edit was based on (CAS); omit only for the first save. */
  @IsOptional()
  @IsInt()
  @Min(1)
  expectedVersion?: number;
}

export class PreviewTemplateDto {
  @IsString()
  @Transform(trim)
  @MaxLength(300)
  subject: string;

  @IsString()
  @IsBase64()
  @MaxLength(400_000)
  bodyHtmlBase64: string;

  @IsInt()
  @Min(1)
  @Max(90)
  payBeforeDays: number;

  /** Render with this customer's real debt; sample data when omitted. */
  @IsOptional()
  @IsMongoId()
  customerId?: string;
}

export class DebtorQueryDto extends PaginationDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsIn(Object.values(CustomerType))
  customerType?: CustomerType;

  @IsOptional()
  @IsIn(['all', 'overdue', 'due7'])
  scope?: 'all' | 'overdue' | 'due7';
}

export class UpsertDebtContactDto {
  @IsString()
  @Transform(trim)
  @MaxLength(200)
  billingName: string;

  @IsEmail()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @MaxLength(254)
  email: string;

  @IsArray()
  @ArrayMaxSize(5)
  @Transform(lowerList)
  @IsEmail({}, { each: true })
  cc: string[];

  @IsString()
  @Transform(trim)
  @MaxLength(120)
  contactName: string;

  @IsString()
  @Transform(trim)
  @MaxLength(300)
  address: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  expectedRevision?: number;
}

export class PreviewRemindersDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_BATCH_CUSTOMERS)
  @ArrayUnique()
  @IsMongoId({ each: true })
  customerIds: string[];
}

export class SendRemindersDto extends PreviewRemindersDto {
  /** customerId → fingerprint returned by preview (what the user looked at). */
  @IsObject()
  fingerprints: Record<string, string>;

  @IsString()
  @Matches(/^[A-Za-z0-9_-]{16,64}$/)
  idempotencyKey: string;

  /** Explicit confirmation from the confirm dialog. */
  @Equals(true)
  confirmed: boolean;
}

export class BatchQueryDto extends PaginationDto {
  @IsOptional()
  @IsMongoId()
  customerId?: string;
}

export class RetryItemParamDto {
  @IsMongoId()
  batchId: string;

  @IsMongoId()
  itemId: string;
}
