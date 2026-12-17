import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { parseStrictBoolean } from '../../../../shared/utils/response.util';

export class LoginDto {
  @ApiProperty({ example: 'hr@worexatechnologies.com' })
  @IsEmail()
  email!: string;

  @ApiProperty({ example: 'secret123' })
  @IsString()
  @MinLength(1)
  password!: string;

  @ApiPropertyOptional({ example: 'worexa' })
  @IsOptional()
  @IsString()
  company_slug?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  session_id?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  lat?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  lng?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(1000000)
  accuracy?: number;
}

export class UpdatePreferencesDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(parseStrictBoolean)
  @IsBoolean()
  sound_enabled?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(parseStrictBoolean)
  @IsBoolean()
  voice_enabled?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(1)
  voice_volume?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(150)
  selected_voice?: string;
}

export class ChangePasswordDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  current_password!: string;

  @ApiProperty()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(8, { message: 'New password must be at least 8 non-space characters.' })
  new_password!: string;
}

export class ForgotPasswordRequestOtpDto {
  @ApiProperty({ example: 'user@worexa.com' })
  @IsEmail()
  email!: string;

  @ApiPropertyOptional({ example: 'worexa' })
  @IsOptional()
  @IsString()
  company_slug?: string;
}

export class VerifyPasswordResetOtpDto {
  @ApiProperty({ example: 'user@worexa.com' })
  @IsEmail()
  email!: string;

  @ApiProperty({ example: '482910' })
  @IsString()
  @Matches(/^\d{6}$/, { message: 'Verification code must be a 6-digit number.' })
  otp!: string;

  @ApiPropertyOptional({ example: 'worexa' })
  @IsOptional()
  @IsString()
  company_slug?: string;
}

export class ResetPasswordWithTokenDto {
  @ApiProperty({ example: 'user@worexa.com' })
  @IsEmail()
  email!: string;

  @ApiProperty()
  @IsString()
  @MinLength(16)
  reset_token!: string;

  @ApiProperty()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(8, { message: 'New password must be at least 8 non-space characters long.' })
  new_password!: string;

  @ApiPropertyOptional({ example: 'worexa' })
  @IsOptional()
  @IsString()
  company_slug?: string;
}

export class GoogleCallbackQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2048)
  code?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(512)
  state?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(256)
  error?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1024)
  error_description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(512)
  error_uri?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1024)
  scope?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(64)
  authuser?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(64)
  prompt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(256)
  hd?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(256)
  iss?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(256)
  session_state?: string;
}
