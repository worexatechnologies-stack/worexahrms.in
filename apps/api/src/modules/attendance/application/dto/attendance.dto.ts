import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { parseStrictBoolean } from '../../../../shared/utils/response.util';

export class CheckinDto {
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

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  device?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(20)
  work_mode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  user_agent?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  platform?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(64)
  language?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(64)
  screen?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  timezone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  session_id?: string;
}

export class UpdateDailyTaskDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  daily_task_update?: string;
}

export class StartBreakDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsIn(['lunch', 'evening'])
  break_type?: string;
}

export class RequestBreakDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsIn(['lunch', 'evening', 'manual'])
  break_type?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(180)
  requested_minutes?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class RequestEarlyCheckoutDto {
  @ApiProperty()
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}

export class ExtendBreakDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  employee_id!: string;

  @ApiProperty()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(180)
  extension_minutes!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  extension_reason?: string;
}

export class LateCheckinDecisionDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  notification_id!: string;
}

export class ResetLateCheckinTokensDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  employee_id?: string;
}

export class SetProductiveWorkTimeDto {
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  employee_ids?: string[];

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(150, { each: true })
  employee_names?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(24)
  productive_hours?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(86400)
  productive_seconds?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date?: string;
}

export class ApproveBreakDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  request_id!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(180)
  approved_minutes?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(180)
  duration_minutes?: number;
}

export class ApproveAllBreaksDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(180)
  approved_minutes?: number;
}

export class RejectBreakDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  request_id!: string;
}

export class HrPauseTimerDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  employee_id!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}

export class HrResumeTimerDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  employee_id!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(parseStrictBoolean)
  @IsBoolean()
  override_auto_pause?: boolean;
}

export class HrAutoPauseOverrideDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  employee_id!: string;

  @ApiProperty()
  @Transform(parseStrictBoolean)
  @IsBoolean()
  exempt!: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}

export class UpdateAttendanceSettingsDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  checkin_open?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  late_after?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  checkin_close?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  checkout_open?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  checkout_close?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  lunch_start?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  lunch_end?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  evening_start?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  evening_end?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  absence_mark_after?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  lunch_duration_min?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  evening_duration_min?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(parseStrictBoolean)
  @IsBoolean()
  auto_presence_pause_enabled?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  geofence_radius_meters?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  office_locations?: unknown[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  devices?: unknown[];
}

export class ManualBreakItemDto {
  @IsOptional()
  @IsIn(['lunch', 'evening', 'break', 'manual'])
  break_type?: string;

  @IsString()
  @Matches(/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/, {
    message: 'started_at must be HH:MM or HH:MM:SS.',
  })
  started_at!: string;

  @IsString()
  @Matches(/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/, {
    message: 'ended_at must be HH:MM or HH:MM:SS.',
  })
  ended_at!: string;
}

export class ManualAttendanceDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  employee_id?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(40)
  date?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(40)
  status?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(20)
  check_in?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(20)
  check_out?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(20)
  mode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(20)
  work_mode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  daily_task_update?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(20)
  working_hours?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => ManualBreakItemDto)
  breaks?: ManualBreakItemDto[];

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(1440)
  late_minutes?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  checkin_location?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => {
    if (value === undefined) return undefined;
    if (value === '' || value === null) return null;
    const num = Number(value);
    return Number.isNaN(num) ? value : num;
  })
  @IsNumber()
  @Min(-90)
  @Max(90)
  checkin_lat?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => {
    if (value === undefined) return undefined;
    if (value === '' || value === null) return null;
    const num = Number(value);
    return Number.isNaN(num) ? value : num;
  })
  @IsNumber()
  @Min(-180)
  @Max(180)
  checkin_lng?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  checkin_device?: string;
}

export class AttendanceListQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(16)
  page?: string;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  per_page?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  date?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  status?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  employee_id?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;
}

export class WeeklyOverviewQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(32)
  date?: string;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  page?: string;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  per_page?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  department?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  statuses?: string;
}

export class MonthlyExcelQueryDto {
  @IsOptional()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, {
    message: 'month must be in YYYY-MM format.',
  })
  month?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  date?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  department?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;
}
