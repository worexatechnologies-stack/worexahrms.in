import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuthenticatedUser } from '../../../../core/decorators/current-user.decorator';
import { AuditService } from '../../../../infrastructure/logging/audit.service';
import {
  formatDateIst,
  formatDateTimeIst,
  isUuid,
} from '../../../../shared/utils/response.util';
import {
  ASSETS_REPOSITORY,
  AssetHandoverItem,
  AssetHandoverRecord,
  IAssetsRepository,
} from '../../domain/interfaces/assets-repository.interface';
import {
  AssetHandoverItemDto,
  CreateAssetHandoverDto,
  ListAssetHandoversQueryDto,
  UpdateAssetHandoverDto,
} from '../dto/assets.dto';

function cleanText(val?: string | null, maxLen = 200): string | null {
  if (val === undefined || val === null) return null;
  const trimmed = String(val).trim();
  return trimmed ? trimmed.slice(0, maxLen) : null;
}

function parseDateOnly(raw: string | null | undefined, fieldLabel: string): Date | null {
  if (!raw || !String(raw).trim()) return null;
  const trimmed = String(raw).trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    throw new BadRequestException(`Invalid ${fieldLabel} format (expected YYYY-MM-DD).`);
  }
  const parsed = new Date(`${trimmed}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) {
    throw new BadRequestException(`Invalid ${fieldLabel} value.`);
  }
  return parsed;
}

function sanitizeItems(raw: AssetHandoverItemDto[]): AssetHandoverItem[] {
  const cleaned = raw
    .map((item) => ({
      serial_no: String(item.serial_no ?? '').trim().slice(0, 100),
      item_description: String(item.item_description ?? '').trim().slice(0, 220),
      model: String(item.model ?? '').trim().slice(0, 140),
      quantity: Math.min(9999, Math.max(1, Math.floor(Number(item.quantity ?? 1) || 1))),
      handover_status: (item.handover_status === 'temporary' ? 'temporary' : 'permanent') as
        | 'permanent'
        | 'temporary',
      remark: String(item.remark ?? '').trim().slice(0, 300),
    }))
    .filter((it) => it.item_description.length > 0);

  if (cleaned.length === 0) {
    throw new BadRequestException('At least one asset item with a description is required.');
  }
  return cleaned;
}

function mapHandoverResponse(record: AssetHandoverRecord) {
  const totalQuantity = record.items.reduce((sum, it) => sum + (Number(it.quantity) || 0), 0);
  return {
    id: record.id,
    employee_id: record.employeeId,
    employee_name: record.employee?.name ?? 'Unknown',
    employee_code: record.employee?.employeeCode ?? '',
    employee_email: record.employee?.email ?? '',
    employee_phone: record.employee?.phone ?? '',
    department: record.employee?.department ?? '',
    branch: record.employee?.branch ?? '',
    designation: record.employee?.designation ?? '',
    contact_number: record.contactNumber ?? record.employee?.phone ?? '',
    department_branch:
      record.departmentBranch ??
      [record.employee?.department, record.employee?.branch].filter(Boolean).join(' / '),
    handed_over_by: record.handedOverBy ?? '',
    handover_date: record.handoverDate ? formatDateIst(record.handoverDate) : null,
    return_date: record.returnDate ? formatDateIst(record.returnDate) : null,
    items: record.items,
    item_count: record.items.length,
    total_quantity: totalQuantity,
    status: record.status,
    requester_signature: record.requesterSignature ?? '',
    requester_name: record.requesterName ?? '',
    requester_ack_date: record.requesterAckDate ? formatDateIst(record.requesterAckDate) : null,
    issuing_authority_signature: record.issuingAuthoritySignature ?? '',
    issuing_authority_name: record.issuingAuthorityName ?? '',
    return_requester_signature: record.returnRequesterSignature ?? '',
    return_requester_name: record.returnRequesterName ?? '',
    return_requester_date: record.returnRequesterDate
      ? formatDateIst(record.returnRequesterDate)
      : null,
    asset_received_by: record.assetReceivedBy ?? '',
    return_remarks: record.returnRemarks ?? '',
    created_by: record.createdBy,
    updated_by: record.updatedBy,
    created_at: formatDateTimeIst(record.createdAt),
    updated_at: formatDateTimeIst(record.updatedAt),
  };
}

@Injectable()
export class AssetsService {
  constructor(
    @Inject(ASSETS_REPOSITORY) private readonly repo: IAssetsRepository,
    private readonly auditService: AuditService,
  ) {}

  async listHandovers(user: AuthenticatedUser, query: ListAssetHandoversQueryDto) {
    const page = Math.max(1, Number(query.page || 1));
    const perPage = Math.min(500, Math.max(1, Number(query.per_page || 200)));
    const { items, total } = await this.repo.findManyAndCount({
      companyId: user.companyId,
      employeeId: query.employee_id,
      status: query.status,
      search: query.search?.trim() || undefined,
      page,
      perPage,
    });

    return {
      handovers: items.map(mapHandoverResponse),
      pagination: {
        page,
        per_page: perPage,
        total,
        total_pages: Math.max(1, Math.ceil(total / perPage)),
      },
    };
  }

  async listMyHandovers(user: AuthenticatedUser) {
    const { items } = await this.repo.findManyAndCount({
      companyId: user.companyId,
      employeeId: user.id,
      page: 1,
      perPage: 200,
    });
    const visible = items.filter((item) => item.status !== 'draft');
    return {
      handovers: visible.map(mapHandoverResponse),
      pagination: {
        page: 1,
        per_page: 200,
        total: visible.length,
        total_pages: 1,
      },
    };
  }

  async getMyHandover(user: AuthenticatedUser, id: string) {
    if (!isUuid(id)) {
      throw new BadRequestException('Invalid asset handover ID.');
    }
    const record = await this.repo.findById(user.companyId, id);
    if (!record || record.employeeId !== user.id || record.status === 'draft') {
      throw new NotFoundException('Asset handover record not found.');
    }
    return mapHandoverResponse(record);
  }

  async getHandover(user: AuthenticatedUser, id: string) {
    if (!isUuid(id)) {
      throw new BadRequestException('Invalid asset handover ID.');
    }
    const record = await this.repo.findById(user.companyId, id);
    if (!record) {
      throw new NotFoundException('Asset handover record not found.');
    }
    return mapHandoverResponse(record);
  }

  async createHandover(user: AuthenticatedUser, dto: CreateAssetHandoverDto) {
    if (!isUuid(dto.employee_id)) {
      throw new BadRequestException('Invalid employee ID.');
    }
    const employee = await this.repo.findEmployeeInCompany(user.companyId, dto.employee_id);
    if (!employee) {
      throw new NotFoundException('Employee not found.');
    }

    const items = sanitizeItems(dto.items);
    const defaultDeptBranch = [employee.department, employee.branch].filter(Boolean).join(' / ');
    const actor = user.name || user.email || user.id;

    const created = await this.repo.create({
      companyId: user.companyId,
      employeeId: dto.employee_id,
      contactNumber: cleanText(dto.contact_number, 50) ?? employee.phone ?? null,
      departmentBranch: cleanText(dto.department_branch, 150) ?? (defaultDeptBranch || null),
      handedOverBy: cleanText(dto.handed_over_by, 150) ?? actor,
      handoverDate: parseDateOnly(dto.handover_date, 'handover_date'),
      returnDate: parseDateOnly(dto.return_date, 'return_date'),
      items,
      status: dto.status ?? 'handed_over',
      requesterSignature: cleanText(dto.requester_signature, 200),
      requesterName: cleanText(dto.requester_name, 150) ?? employee.name,
      requesterAckDate: parseDateOnly(dto.requester_ack_date, 'requester_ack_date'),
      issuingAuthoritySignature: cleanText(dto.issuing_authority_signature, 200),
      issuingAuthorityName: cleanText(dto.issuing_authority_name, 150) ?? actor,
      returnRequesterSignature: cleanText(dto.return_requester_signature, 200),
      returnRequesterName: cleanText(dto.return_requester_name, 150),
      returnRequesterDate: parseDateOnly(dto.return_requester_date, 'return_requester_date'),
      assetReceivedBy: cleanText(dto.asset_received_by, 150),
      returnRemarks: cleanText(dto.return_remarks, 1000),
      createdBy: actor,
      updatedBy: actor,
    });

    await this.auditService.log({
      companyId: user.companyId,
      actorId: user.id,
      actorRole: user.role,
      action: 'asset_handover.created',
      entityType: 'asset_handover',
      entityId: created.id,
      details: {
        employee_id: created.employeeId,
        status: created.status,
        item_count: created.items.length,
      },
    });

    return mapHandoverResponse(created);
  }

  async updateHandover(user: AuthenticatedUser, id: string, dto: UpdateAssetHandoverDto) {
    if (!isUuid(id)) {
      throw new BadRequestException('Invalid asset handover ID.');
    }
    const existing = await this.repo.findById(user.companyId, id);
    if (!existing) {
      throw new NotFoundException('Asset handover record not found.');
    }

    if (dto.employee_id !== undefined && dto.employee_id !== existing.employeeId) {
      if (!isUuid(dto.employee_id)) {
        throw new BadRequestException('Invalid employee ID.');
      }
      const employee = await this.repo.findEmployeeInCompany(user.companyId, dto.employee_id);
      if (!employee) {
        throw new NotFoundException('Employee not found.');
      }
    }

    const actor = user.name || user.email || user.id;
    const updated = await this.repo.update(user.companyId, id, {
      employeeId: dto.employee_id,
      contactNumber:
        dto.contact_number !== undefined ? cleanText(dto.contact_number, 50) : undefined,
      departmentBranch:
        dto.department_branch !== undefined ? cleanText(dto.department_branch, 150) : undefined,
      handedOverBy:
        dto.handed_over_by !== undefined ? cleanText(dto.handed_over_by, 150) : undefined,
      handoverDate:
        dto.handover_date !== undefined
          ? parseDateOnly(dto.handover_date, 'handover_date')
          : undefined,
      returnDate:
        dto.return_date !== undefined ? parseDateOnly(dto.return_date, 'return_date') : undefined,
      items: dto.items !== undefined ? sanitizeItems(dto.items) : undefined,
      status: dto.status,
      requesterSignature:
        dto.requester_signature !== undefined
          ? cleanText(dto.requester_signature, 200)
          : undefined,
      requesterName:
        dto.requester_name !== undefined ? cleanText(dto.requester_name, 150) : undefined,
      requesterAckDate:
        dto.requester_ack_date !== undefined
          ? parseDateOnly(dto.requester_ack_date, 'requester_ack_date')
          : undefined,
      issuingAuthoritySignature:
        dto.issuing_authority_signature !== undefined
          ? cleanText(dto.issuing_authority_signature, 200)
          : undefined,
      issuingAuthorityName:
        dto.issuing_authority_name !== undefined
          ? cleanText(dto.issuing_authority_name, 150)
          : undefined,
      returnRequesterSignature:
        dto.return_requester_signature !== undefined
          ? cleanText(dto.return_requester_signature, 200)
          : undefined,
      returnRequesterName:
        dto.return_requester_name !== undefined
          ? cleanText(dto.return_requester_name, 150)
          : undefined,
      returnRequesterDate:
        dto.return_requester_date !== undefined
          ? parseDateOnly(dto.return_requester_date, 'return_requester_date')
          : undefined,
      assetReceivedBy:
        dto.asset_received_by !== undefined ? cleanText(dto.asset_received_by, 150) : undefined,
      returnRemarks:
        dto.return_remarks !== undefined ? cleanText(dto.return_remarks, 1000) : undefined,
      updatedBy: actor,
    });

    await this.auditService.log({
      companyId: user.companyId,
      actorId: user.id,
      actorRole: user.role,
      action: 'asset_handover.updated',
      entityType: 'asset_handover',
      entityId: updated.id,
      details: {
        employee_id: updated.employeeId,
        status: updated.status,
        item_count: updated.items.length,
      },
    });

    return mapHandoverResponse(updated);
  }

  async deleteHandover(user: AuthenticatedUser, id: string) {
    if (!isUuid(id)) {
      throw new BadRequestException('Invalid asset handover ID.');
    }
    const existing = await this.repo.findById(user.companyId, id);
    if (!existing) {
      throw new NotFoundException('Asset handover record not found.');
    }

    await this.repo.delete(user.companyId, id);

    await this.auditService.log({
      companyId: user.companyId,
      actorId: user.id,
      actorRole: user.role,
      action: 'asset_handover.deleted',
      entityType: 'asset_handover',
      entityId: existing.id,
      details: { employee_id: existing.employeeId },
    });

    return { deleted: true, id: existing.id };
  }
}
