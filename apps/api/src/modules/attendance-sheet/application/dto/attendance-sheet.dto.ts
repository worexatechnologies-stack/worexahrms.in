import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export const DAILY_WORK_TASK_STATUSES = [
  'pending',
  'in_progress',
  'partially_completed',
  'completed',
  'blocked',
] as const;

export type DailyWorkTaskStatus = (typeof DAILY_WORK_TASK_STATUSES)[number];

export class GetAttendanceSheetQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  employee_id?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}$/, { message: 'month must be YYYY-MM.' })
  month?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'from must be YYYY-MM-DD.' })
  from?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'to must be YYYY-MM-DD.' })
  to?: string;

  @IsOptional()
  @IsIn(['0', '1', 'true', 'false'])
  my?: string;

  @IsOptional()
  @IsIn(['0', '1', 'true', 'false'])
  download?: string;
}

export class UpdateTaskStatusDto {
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'date must be YYYY-MM-DD.' })
  date?: string;

  @IsIn(['pending', 'completed'], { message: "status must be 'pending' or 'completed'." })
  status!: 'pending' | 'completed';
}

export class GetDailyWorkTasksQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  employee_id?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  department_id?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}$/, { message: 'month must be YYYY-MM.' })
  month?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'from must be YYYY-MM-DD.' })
  from?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'to must be YYYY-MM-DD.' })
  to?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'date must be YYYY-MM-DD.' })
  date?: string;

  @IsOptional()
  @IsIn(DAILY_WORK_TASK_STATUSES)
  status?: string;

  @IsOptional()
  @IsIn(['0', '1', 'true', 'false'])
  my?: string;

  @IsOptional()
  @IsIn(['0', '1', 'true', 'false'])
  download?: string;
}

export class CreateDailyWorkTaskDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  employee_id?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'task_date must be YYYY-MM-DD.' })
  task_date?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  assigned_task!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  daily_target?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  completed_task?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  pending_task?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100)
  completion_percent?: number;

  @IsOptional()
  @IsIn(DAILY_WORK_TASK_STATUSES)
  status?: DailyWorkTaskStatus;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  remarks?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  team_leader_review?: string;
}

export class UpdateDailyWorkTaskDto {
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'task_date must be YYYY-MM-DD.' })
  task_date?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  assigned_task?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  daily_target?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  completed_task?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  pending_task?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100)
  completion_percent?: number;

  @IsOptional()
  @IsIn(DAILY_WORK_TASK_STATUSES)
  status?: DailyWorkTaskStatus;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  remarks?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  team_leader_review?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  serial_order?: number;
}
