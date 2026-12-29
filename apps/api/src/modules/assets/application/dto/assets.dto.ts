import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  ASSET_HANDOVER_STATUSES,
  ASSET_ITEM_HANDOVER_MODES,
} from '../../domain/interfaces/assets-repository.interface';

export class AssetHandoverItemDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  serial_no?: string;

  @IsString()
  @MaxLength(220)
  item_description!: string;

  @IsOptional()
  @IsString()
  @MaxLength(140)
  model?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(9999)
  quantity?: number;

  @IsIn(ASSET_ITEM_HANDOVER_MODES)
  handover_status!: 'permanent' | 'temporary';

  @IsOptional()
  @IsString()
  @MaxLength(300)
  remark?: string;
}

export class ListAssetHandoversQueryDto {
  @IsOptional()
  @IsUUID()
  employee_id?: string;

  @IsOptional()
  @IsIn(ASSET_HANDOVER_STATUSES)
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
  @Max(500)
  per_page?: number;
}

export class CreateAssetHandoverDto {
  @IsUUID()
  employee_id!: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  contact_number?: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  department_branch?: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  handed_over_by?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  handover_date?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  return_date?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => AssetHandoverItemDto)
  items!: AssetHandoverItemDto[];

  @IsOptional()
  @IsIn(ASSET_HANDOVER_STATUSES)
  status?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  requester_signature?: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  requester_name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  requester_ack_date?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  issuing_authority_signature?: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  issuing_authority_name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  return_requester_signature?: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  return_requester_name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  return_requester_date?: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  asset_received_by?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  return_remarks?: string;
}

export class UpdateAssetHandoverDto {
  @IsOptional()
  @IsUUID()
  employee_id?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  contact_number?: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  department_branch?: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  handed_over_by?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  handover_date?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  return_date?: string;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => AssetHandoverItemDto)
  items?: AssetHandoverItemDto[];

  @IsOptional()
  @IsIn(ASSET_HANDOVER_STATUSES)
  status?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  requester_signature?: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  requester_name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  requester_ack_date?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  issuing_authority_signature?: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  issuing_authority_name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  return_requester_signature?: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  return_requester_name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  return_requester_date?: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  asset_received_by?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  return_remarks?: string;
}
