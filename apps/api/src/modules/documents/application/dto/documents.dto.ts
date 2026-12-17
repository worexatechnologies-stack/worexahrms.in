import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  HR_LETTER_STATUSES,
  HR_LETTER_TEMPLATE_IDS,
} from '../../domain/interfaces/documents-repository.interface';

export class ListHrLettersQueryDto {
  @IsOptional()
  @IsIn(HR_LETTER_TEMPLATE_IDS)
  template_type?: string;

  @IsOptional()
  @IsUUID()
  employee_id?: string;

  @IsOptional()
  @IsIn(HR_LETTER_STATUSES)
  status?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  per_page?: number;
}

export class CreateHrLetterDto {
  @IsUUID()
  employee_id!: string;

  @IsIn(HR_LETTER_TEMPLATE_IDS)
  template_type!: string;

  @IsOptional()
  @IsString()
  @MaxLength(220)
  subject?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  letter_date?: string;

  @IsOptional()
  @IsIn(HR_LETTER_STATUSES)
  status?: string;

  @IsObject()
  form_values!: Record<string, unknown>;
}

export class UpdateHrLetterDto {
  @IsOptional()
  @IsUUID()
  employee_id?: string;

  @IsOptional()
  @IsIn(HR_LETTER_TEMPLATE_IDS)
  template_type?: string;

  @IsOptional()
  @IsString()
  @MaxLength(220)
  subject?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  letter_date?: string;

  @IsOptional()
  @IsIn(HR_LETTER_STATUSES)
  status?: string;

  @IsOptional()
  @IsObject()
  form_values?: Record<string, unknown>;
}
