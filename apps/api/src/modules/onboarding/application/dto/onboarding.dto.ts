import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CompletePasswordSetupDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(256)
  token!: string;

  @ApiProperty()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(8, { message: 'Password must be at least 8 non-space characters long.' })
  @MaxLength(200)
  password!: string;
}

export class SendInviteEmailDto {
  @ApiProperty()
  @IsEmail()
  email!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(512)
  setup_url?: string;
}

export class SendOnboardingLinkEmailDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsEmail()
  email?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(512)
  setup_url?: string;
}

export class ResendWelcomeDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsEmail()
  email?: string;
}

export class GenerateInviteLinkDto {
  @IsOptional()
  @IsEmail()
  recipient_email?: string;

  @IsOptional()
  @IsObject()
  form_config?: Record<string, any>;
}

export class InitiateOnboardingDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  employee_id?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  applicant_id?: string;

  @IsOptional()
  @IsEmail()
  recipient_email?: string;

  @IsOptional()
  @IsObject()
  employee?: Record<string, any>;

  @IsOptional()
  @IsObject()
  job_assignment?: Record<string, any>;

  @IsOptional()
  @IsObject()
  form_config?: Record<string, any>;
}

export class RejectOnboardingDto {
  @IsOptional()
  @IsObject()
  section_reviews?: Record<string, any>;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  review_remarks?: string;
}

export class ApproveOnboardingDto {
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  review_remarks?: string;
}

export class EssOnboardingPayloadDto {
  @IsOptional()
  @IsObject()
  personal_info?: Record<string, any>;

  @IsOptional()
  @IsObject()
  bank_statutory?: Record<string, any>;

  @IsOptional()
  @IsObject()
  family_nomination?: Record<string, any>;

  @IsOptional()
  @IsObject()
  documents?: Record<string, any>;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  employment_type?: string;
}

export class ClaimInviteDto {
  @IsOptional()
  @IsString()
  @MaxLength(65536)
  payload?: string;

  @IsOptional()
  @IsString()
  @MaxLength(256)
  token?: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  name?: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  work_email?: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email?: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  personal_email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  phone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  department?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  designation?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  employment_type?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  joining_date?: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(200)
  password?: string;

  @IsOptional()
  @IsObject()
  personal_info?: Record<string, any>;

  @IsOptional()
  @IsObject()
  bank_statutory?: Record<string, any>;

  @IsOptional()
  @IsObject()
  family_nomination?: Record<string, any>;
}

export class OnboardingTokenQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(256)
  token?: string;
}

export class UploadEssDocumentDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(100)
  doc_type?: string;
}
