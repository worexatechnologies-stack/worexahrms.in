import { Transform, Type } from 'class-transformer';
import {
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
} from 'class-validator';
import { parseStrictBoolean } from '../../../../shared/utils/response.util';

const MAX_MONETARY_AMOUNT = 100_000_000;

export class CheckMonthlyDueQueryDto {
  @IsOptional()
  @Matches(/^\d{1,2}$/, { message: 'month must be 1-12.' })
  month?: string;

  @IsOptional()
  @Matches(/^\d{4}$/, { message: 'year must be YYYY.' })
  year?: string;
}

export class EstimatePayrollQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  employee_id?: string;

  @IsOptional()
  @Matches(/^\d{1,2}$/, { message: 'month must be 1-12.' })
  month?: string;

  @IsOptional()
  @Matches(/^\d{4}$/, { message: 'year must be YYYY.' })
  year?: string;

  @IsOptional()
  @IsIn(['capped_15k', 'capped_25k', 'actual_basic', 'exempt'])
  epf_mode?: 'capped_15k' | 'capped_25k' | 'actual_basic' | 'exempt';
}

export class ListPayrollQueryDto {
  @IsOptional()
  @Matches(/^\d+$/)
  page?: string;

  @IsOptional()
  @Matches(/^\d+$/)
  per_page?: string;

  @IsOptional()
  @Matches(/^\d{4}$/)
  year?: string;

  @IsOptional()
  @Matches(/^\d{1,2}$/)
  month?: string;

  @IsOptional()
  @IsIn(['draft', 'published', 'all'])
  status?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  employee_id?: string;
}

export class BulkGeneratePayrollDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(12)
  month!: number;

  @Type(() => Number)
  @IsInt()
  @Min(2000)
  @Max(2100)
  year!: number;

  @IsOptional()
  @Transform(parseStrictBoolean)
  @IsBoolean()
  auto_statutory?: boolean;

  @IsOptional()
  @IsIn(['capped_15k', 'capped_25k', 'actual_basic', 'exempt'])
  epf_mode?: 'capped_15k' | 'capped_25k' | 'actual_basic' | 'exempt';

  @IsOptional()
  @Transform(parseStrictBoolean)
  @IsBoolean()
  apply_pt?: boolean;

  @IsOptional()
  @Transform(parseStrictBoolean)
  @IsBoolean()
  apply_esic?: boolean;
}

export class PublishAllPayrollDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(12)
  month?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(2000)
  @Max(2100)
  year?: number;
}

export class CreatePayrollDto {
  @IsString()
  employee_id!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(12)
  month!: number;

  @Type(() => Number)
  @IsInt()
  @Min(2000)
  @Max(2100)
  year!: number;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(MAX_MONETARY_AMOUNT)
  basic_salary!: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(MAX_MONETARY_AMOUNT)
  allowances?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(MAX_MONETARY_AMOUNT)
  deductions?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(MAX_MONETARY_AMOUNT)
  epf_deduction?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(MAX_MONETARY_AMOUNT)
  pt_deduction?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(MAX_MONETARY_AMOUNT)
  esic_deduction?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(31)
  lop_days?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(MAX_MONETARY_AMOUNT)
  lop_deduction?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(MAX_MONETARY_AMOUNT)
  other_deductions?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(MAX_MONETARY_AMOUNT)
  net_salary?: number;

  @IsOptional()
  @Transform(parseStrictBoolean)
  @IsBoolean()
  auto_statutory?: boolean;

  @IsOptional()
  @IsIn(['capped_15k', 'capped_25k', 'actual_basic', 'exempt'])
  epf_mode?: 'capped_15k' | 'capped_25k' | 'actual_basic' | 'exempt';

  @IsOptional()
  @IsIn(['draft', 'published'])
  status?: 'draft' | 'published';
}

export class UpdatePayrollDto {
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(MAX_MONETARY_AMOUNT)
  basic_salary?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(MAX_MONETARY_AMOUNT)
  allowances?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(MAX_MONETARY_AMOUNT)
  deductions?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(MAX_MONETARY_AMOUNT)
  epf_deduction?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(MAX_MONETARY_AMOUNT)
  pt_deduction?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(MAX_MONETARY_AMOUNT)
  esic_deduction?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(31)
  lop_days?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(MAX_MONETARY_AMOUNT)
  lop_deduction?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(MAX_MONETARY_AMOUNT)
  other_deductions?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(MAX_MONETARY_AMOUNT)
  net_salary?: number;

  @IsOptional()
  @Transform(parseStrictBoolean)
  @IsBoolean()
  publish?: boolean | number;
}
