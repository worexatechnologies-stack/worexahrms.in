import { Transform } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { toOptionalNumber, trimString } from '../../../../shared/utils/dto-transforms.util';

export class NotificationSummaryQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(100)
  after?: string;
}

export class ListNotificationsQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(16)
  summary?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(100)
  after?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(toOptionalNumber)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;
}

export class PurgeNotificationsQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(toOptionalNumber)
  @IsInt({ message: 'days must be an integer between 1 and 3650.' })
  @Min(1, { message: 'days must be an integer between 1 and 3650.' })
  @Max(3650, { message: 'days must be an integer between 1 and 3650.' })
  days?: number;
}
