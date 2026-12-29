import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../infrastructure/database/prisma.service';
import {
  AssetHandoverEmployeeSummary,
  AssetHandoverItem,
  AssetHandoverListFilter,
  AssetHandoverRecord,
  CreateAssetHandoverData,
  IAssetsRepository,
  UpdateAssetHandoverData,
} from '../../domain/interfaces/assets-repository.interface';

const EMPLOYEE_SELECT = {
  id: true,
  name: true,
  employeeCode: true,
  email: true,
  phone: true,
  department: true,
  branch: true,
  designation: true,
} as const;

function normalizeItems(raw: unknown): AssetHandoverItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((entry) => entry && typeof entry === 'object')
    .map((entry: any) => ({
      serial_no: String(entry.serial_no ?? '').trim(),
      item_description: String(entry.item_description ?? '').trim(),
      model: String(entry.model ?? '').trim(),
      quantity: Math.max(1, Number.isFinite(Number(entry.quantity)) ? Math.floor(Number(entry.quantity)) : 1),
      handover_status: entry.handover_status === 'temporary' ? 'temporary' : 'permanent',
      remark: String(entry.remark ?? '').trim(),
    }));
}

function mapRow(row: any): AssetHandoverRecord {
  return {
    id: row.id,
    companyId: row.companyId,
    employeeId: row.employeeId,
    contactNumber: row.contactNumber ?? null,
    departmentBranch: row.departmentBranch ?? null,
    handedOverBy: row.handedOverBy ?? null,
    handoverDate: row.handoverDate ?? null,
    returnDate: row.returnDate ?? null,
    items: normalizeItems(row.items),
    status: row.status,
    requesterSignature: row.requesterSignature ?? null,
    requesterName: row.requesterName ?? null,
    requesterAckDate: row.requesterAckDate ?? null,
    issuingAuthoritySignature: row.issuingAuthoritySignature ?? null,
    issuingAuthorityName: row.issuingAuthorityName ?? null,
    returnRequesterSignature: row.returnRequesterSignature ?? null,
    returnRequesterName: row.returnRequesterName ?? null,
    returnRequesterDate: row.returnRequesterDate ?? null,
    assetReceivedBy: row.assetReceivedBy ?? null,
    returnRemarks: row.returnRemarks ?? null,
    createdBy: row.createdBy ?? null,
    updatedBy: row.updatedBy ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    employee: row.employee
      ? {
          id: row.employee.id,
          name: row.employee.name,
          employeeCode: row.employee.employeeCode,
          email: row.employee.email,
          phone: row.employee.phone ?? null,
          department: row.employee.department ?? null,
          branch: row.employee.branch ?? null,
          designation: row.employee.designation ?? null,
        }
      : null,
  };
}

@Injectable()
export class PrismaAssetsRepository implements IAssetsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findEmployeeInCompany(
    companyId: string,
    employeeId: string,
  ): Promise<AssetHandoverEmployeeSummary | null> {
    const emp = await this.prisma.employee.findFirst({
      where: { id: employeeId, companyId },
      select: EMPLOYEE_SELECT,
    });
    if (!emp) return null;
    return {
      id: emp.id,
      name: emp.name,
      employeeCode: emp.employeeCode,
      email: emp.email,
      phone: emp.phone ?? null,
      department: emp.department ?? null,
      branch: emp.branch ?? null,
      designation: emp.designation ?? null,
    };
  }

  async findManyAndCount(
    filter: AssetHandoverListFilter,
  ): Promise<{ items: AssetHandoverRecord[]; total: number }> {
    const where: Record<string, any> = {
      companyId: filter.companyId,
    };
    if (filter.employeeId) where.employeeId = filter.employeeId;
    if (filter.status) where.status = filter.status;

    const rows = await this.prisma.assetHandover.findMany({
      where,
      include: { employee: { select: EMPLOYEE_SELECT } },
      orderBy: [{ handoverDate: 'desc' }, { updatedAt: 'desc' }, { createdAt: 'desc' }],
    });

    const mapped = rows.map(mapRow);
    const search = filter.search?.trim().toLowerCase();
    const filtered = search
      ? mapped.filter((rec) => {
          const hay = [
            rec.employee?.name ?? '',
            rec.employee?.employeeCode ?? '',
            rec.employee?.department ?? '',
            rec.departmentBranch ?? '',
            rec.handedOverBy ?? '',
            rec.contactNumber ?? '',
            rec.assetReceivedBy ?? '',
            rec.returnRemarks ?? '',
            ...rec.items.flatMap((it) => [
              it.serial_no,
              it.item_description,
              it.model,
              it.remark,
            ]),
          ]
            .join(' ')
            .toLowerCase();
          return hay.includes(search);
        })
      : mapped;

    const total = filtered.length;
    const skip = Math.max(0, (filter.page - 1) * filter.perPage);
    return {
      items: filtered.slice(skip, skip + filter.perPage),
      total,
    };
  }

  async findById(companyId: string, id: string): Promise<AssetHandoverRecord | null> {
    const row = await this.prisma.assetHandover.findFirst({
      where: { id, companyId },
      include: { employee: { select: EMPLOYEE_SELECT } },
    });
    return row ? mapRow(row) : null;
  }

  async create(data: CreateAssetHandoverData): Promise<AssetHandoverRecord> {
    const row = await this.prisma.assetHandover.create({
      data: {
        companyId: data.companyId,
        employeeId: data.employeeId,
        contactNumber: data.contactNumber,
        departmentBranch: data.departmentBranch,
        handedOverBy: data.handedOverBy,
        handoverDate: data.handoverDate,
        returnDate: data.returnDate,
        items: data.items as any,
        status: data.status,
        requesterSignature: data.requesterSignature,
        requesterName: data.requesterName,
        requesterAckDate: data.requesterAckDate,
        issuingAuthoritySignature: data.issuingAuthoritySignature,
        issuingAuthorityName: data.issuingAuthorityName,
        returnRequesterSignature: data.returnRequesterSignature,
        returnRequesterName: data.returnRequesterName,
        returnRequesterDate: data.returnRequesterDate,
        assetReceivedBy: data.assetReceivedBy,
        returnRemarks: data.returnRemarks,
        createdBy: data.createdBy,
        updatedBy: data.updatedBy,
      },
      include: { employee: { select: EMPLOYEE_SELECT } },
    });
    return mapRow(row);
  }

  async update(
    companyId: string,
    id: string,
    data: UpdateAssetHandoverData,
  ): Promise<AssetHandoverRecord> {
    const existing = await this.prisma.assetHandover.findFirst({
      where: { id, companyId },
      select: { id: true },
    });
    if (!existing) {
      throw new Error('Asset handover record not found.');
    }

    const row = await this.prisma.assetHandover.update({
      where: { id: existing.id },
      data: {
        ...(data.employeeId !== undefined ? { employeeId: data.employeeId } : {}),
        ...(data.contactNumber !== undefined ? { contactNumber: data.contactNumber } : {}),
        ...(data.departmentBranch !== undefined ? { departmentBranch: data.departmentBranch } : {}),
        ...(data.handedOverBy !== undefined ? { handedOverBy: data.handedOverBy } : {}),
        ...(data.handoverDate !== undefined ? { handoverDate: data.handoverDate } : {}),
        ...(data.returnDate !== undefined ? { returnDate: data.returnDate } : {}),
        ...(data.items !== undefined ? { items: data.items as any } : {}),
        ...(data.status !== undefined ? { status: data.status } : {}),
        ...(data.requesterSignature !== undefined
          ? { requesterSignature: data.requesterSignature }
          : {}),
        ...(data.requesterName !== undefined ? { requesterName: data.requesterName } : {}),
        ...(data.requesterAckDate !== undefined ? { requesterAckDate: data.requesterAckDate } : {}),
        ...(data.issuingAuthoritySignature !== undefined
          ? { issuingAuthoritySignature: data.issuingAuthoritySignature }
          : {}),
        ...(data.issuingAuthorityName !== undefined
          ? { issuingAuthorityName: data.issuingAuthorityName }
          : {}),
        ...(data.returnRequesterSignature !== undefined
          ? { returnRequesterSignature: data.returnRequesterSignature }
          : {}),
        ...(data.returnRequesterName !== undefined
          ? { returnRequesterName: data.returnRequesterName }
          : {}),
        ...(data.returnRequesterDate !== undefined
          ? { returnRequesterDate: data.returnRequesterDate }
          : {}),
        ...(data.assetReceivedBy !== undefined ? { assetReceivedBy: data.assetReceivedBy } : {}),
        ...(data.returnRemarks !== undefined ? { returnRemarks: data.returnRemarks } : {}),
        updatedBy: data.updatedBy,
      },
      include: { employee: { select: EMPLOYEE_SELECT } },
    });
    return mapRow(row);
  }

  async delete(companyId: string, id: string): Promise<void> {
    await this.prisma.assetHandover.deleteMany({
      where: { id, companyId },
    });
  }
}
