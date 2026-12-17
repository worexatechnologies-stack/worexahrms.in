import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../infrastructure/database/prisma.service';
import {
  CreateHrLetterData,
  HrLetterListFilter,
  HrLetterRecord,
  IDocumentsRepository,
  UpdateHrLetterData,
} from '../../domain/interfaces/documents-repository.interface';

const EMPLOYEE_SELECT = {
  id: true,
  name: true,
  employeeCode: true,
  email: true,
  department: true,
  designation: true,
} as const;

function mapRow(row: any): HrLetterRecord {
  return {
    id: row.id,
    companyId: row.companyId,
    employeeId: row.employeeId,
    templateType: row.templateType,
    subject: row.subject,
    letterDate: row.letterDate ?? null,
    status: row.status,
    formValues:
      row.formValues && typeof row.formValues === 'object' && !Array.isArray(row.formValues)
        ? (row.formValues as Record<string, unknown>)
        : {},
    createdBy: row.createdBy ?? null,
    updatedBy: row.updatedBy ?? null,
    issuedAt: row.issuedAt ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    employee: row.employee
      ? {
          id: row.employee.id,
          name: row.employee.name,
          employeeCode: row.employee.employeeCode,
          email: row.employee.email,
          department: row.employee.department ?? null,
          designation: row.employee.designation ?? null,
        }
      : null,
  };
}

@Injectable()
export class PrismaDocumentsRepository implements IDocumentsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async employeeExistsInCompany(companyId: string, employeeId: string): Promise<boolean> {
    const emp = await this.prisma.employee.findFirst({
      where: { id: employeeId, companyId },
      select: { id: true },
    });
    return Boolean(emp);
  }

  async findManyAndCount(
    filter: HrLetterListFilter,
  ): Promise<{ items: HrLetterRecord[]; total: number }> {
    const where: Record<string, any> = {
      companyId: filter.companyId,
    };
    if (filter.templateType) where.templateType = filter.templateType;
    if (filter.employeeId) where.employeeId = filter.employeeId;
    if (filter.status) where.status = filter.status;
    if (filter.search) {
      where.OR = [
        { subject: { contains: filter.search, mode: 'insensitive' } },
        { employee: { name: { contains: filter.search, mode: 'insensitive' } } },
        { employee: { employeeCode: { contains: filter.search, mode: 'insensitive' } } },
      ];
    }

    const skip = Math.max(0, (filter.page - 1) * filter.perPage);
    const [rows, total] = await Promise.all([
      this.prisma.hrLetter.findMany({
        where,
        include: { employee: { select: EMPLOYEE_SELECT } },
        orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
        skip,
        take: filter.perPage,
      }),
      this.prisma.hrLetter.count({ where }),
    ]);

    return { items: rows.map(mapRow), total };
  }

  async findById(companyId: string, id: string): Promise<HrLetterRecord | null> {
    const row = await this.prisma.hrLetter.findFirst({
      where: { id, companyId },
      include: { employee: { select: EMPLOYEE_SELECT } },
    });
    return row ? mapRow(row) : null;
  }

  async create(data: CreateHrLetterData): Promise<HrLetterRecord> {
    const row = await this.prisma.hrLetter.create({
      data: {
        companyId: data.companyId,
        employeeId: data.employeeId,
        templateType: data.templateType,
        subject: data.subject,
        letterDate: data.letterDate,
        status: data.status,
        formValues: data.formValues as any,
        createdBy: data.createdBy,
        updatedBy: data.updatedBy,
        issuedAt: data.issuedAt,
      },
      include: { employee: { select: EMPLOYEE_SELECT } },
    });
    return mapRow(row);
  }

  async update(
    companyId: string,
    id: string,
    data: UpdateHrLetterData,
  ): Promise<HrLetterRecord> {
    const existing = await this.prisma.hrLetter.findFirst({
      where: { id, companyId },
      select: { id: true },
    });
    if (!existing) {
      throw new Error('HR letter record not found.');
    }
    const row = await this.prisma.hrLetter.update({
      where: { id: existing.id },
      data: {
        ...(data.templateType !== undefined ? { templateType: data.templateType } : {}),
        ...(data.subject !== undefined ? { subject: data.subject } : {}),
        ...(data.letterDate !== undefined ? { letterDate: data.letterDate } : {}),
        ...(data.status !== undefined ? { status: data.status } : {}),
        ...(data.formValues !== undefined ? { formValues: data.formValues as any } : {}),
        ...(data.issuedAt !== undefined ? { issuedAt: data.issuedAt } : {}),
        updatedBy: data.updatedBy,
      },
      include: { employee: { select: EMPLOYEE_SELECT } },
    });
    return mapRow(row);
  }

  async delete(companyId: string, id: string): Promise<void> {
    await this.prisma.hrLetter.deleteMany({
      where: { id, companyId },
    });
  }
}
