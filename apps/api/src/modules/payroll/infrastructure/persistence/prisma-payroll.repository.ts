import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../infrastructure/database/prisma.service';
import {
  CreatePayrollInput,
  IPayrollRepository,
  PayrollEmployeeSummary,
  PayrollListFilter,
  PayrollRecordModel,
} from '../../domain/interfaces/payroll-repository.interface';

const UNPAID_LEAVE_TYPES = new Set(['unpaid', 'lop', 'loss_of_pay', 'loss of pay']);

function mapDecimalStrings(r: any): PayrollRecordModel {
  return {
    ...r,
    basicSalary: r.basicSalary.toString(),
    allowances: r.allowances.toString(),
    epfDeduction: (r.epfDeduction ?? 0).toString(),
    ptDeduction: (r.ptDeduction ?? 0).toString(),
    esicDeduction: (r.esicDeduction ?? 0).toString(),
    lwfDeduction: (r.lwfDeduction ?? 0).toString(),
    tdsDeduction: (r.tdsDeduction ?? 0).toString(),
    lopDays: (r.lopDays ?? 0).toString(),
    lopDeduction: (r.lopDeduction ?? 0).toString(),
    otherDeductions: (r.otherDeductions ?? 0).toString(),
    deductions: r.deductions.toString(),
    netSalary: r.netSalary.toString(),
  };
}

@Injectable()
export class PrismaPayrollRepository implements IPayrollRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findActiveEmployees(
    companyId: string,
  ): Promise<PayrollEmployeeSummary[]> {
    const rows = await this.prisma.employee.findMany({
      where: { companyId, status: 'active', role: 'employee' },
      select: { id: true, name: true, basicSalary: true },
    });
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      basicSalary: r.basicSalary.toString(),
    }));
  }

  async findEmployeeByIdOrLegacy(
    companyId: string,
    id: string,
    isUuidId: boolean,
  ): Promise<PayrollEmployeeSummary | null> {
    const emp = await this.prisma.employee.findFirst({
      where: isUuidId ? { id, companyId } : { companyId, legacyMongoId: id },
    });
    if (!emp) return null;
    return {
      id: emp.id,
      name: emp.name,
      basicSalary: emp.basicSalary.toString(),
      employeeCode: emp.employeeCode,
      department: emp.department,
      designation: emp.designation,
      joiningDate: emp.joiningDate,
      branch: emp.branch,
      employmentType: emp.employmentType,
      compensationDetails:
        emp.compensationDetails && typeof emp.compensationDetails === 'object'
          ? (emp.compensationDetails as Record<string, any>)
          : null,
      employmentDetails:
        emp.employmentDetails && typeof emp.employmentDetails === 'object'
          ? (emp.employmentDetails as Record<string, any>)
          : null,
      personalProfile:
        emp.personalProfile && typeof emp.personalProfile === 'object'
          ? (emp.personalProfile as Record<string, any>)
          : null,
    };
  }

  async findByPeriod(
    companyId: string,
    month: number,
    year: number,
  ): Promise<Array<{ employeeId: string; status: string }>> {
    return this.prisma.payroll.findMany({
      where: { companyId, month, year },
      select: { employeeId: true, status: true },
    });
  }

  async findExistingForEmployeePeriod(
    companyId: string,
    employeeId: string,
    month: number,
    year: number,
  ): Promise<{ id: string } | null> {
    return this.prisma.payroll.findFirst({
      where: { companyId, employeeId, month, year },
      select: { id: true },
    });
  }

  async findManyAndCount(
    filter: PayrollListFilter,
  ): Promise<{ total: number; rows: PayrollRecordModel[] }> {
    const where: Record<string, any> = { companyId: filter.companyId };
    if (filter.employeeId) where.employeeId = filter.employeeId;
    if (filter.excludeDrafts) where.status = { not: 'draft' };
    else if (filter.status && filter.status !== 'all') where.status = filter.status;
    if (filter.year !== undefined) where.year = filter.year;
    if (filter.month !== undefined) where.month = filter.month;

    const [total, rows] = await Promise.all([
      this.prisma.payroll.count({ where }),
      this.prisma.payroll.findMany({
        where,
        include: filter.includeEmployee
          ? {
              employee: {
                select: {
                  name: true,
                  employeeCode: true,
                  department: true,
                  designation: true,
                  joiningDate: true,
                  branch: true,
                  employmentType: true,
                  compensationDetails: true,
                  employmentDetails: true,
                },
              },
            }
          : undefined,
        orderBy: [{ year: 'desc' }, { month: 'desc' }, { createdAt: 'desc' }],
        skip: filter.skip,
        take: filter.take,
      }),
    ]);

    return {
      total,
      rows: rows.map(mapDecimalStrings),
    };
  }

  async findDrafts(
    companyId: string,
    month?: number,
    year?: number,
  ): Promise<PayrollRecordModel[]> {
    const where: Record<string, any> = { companyId, status: 'draft' };
    if (month) where.month = month;
    if (year) where.year = year;
    const rows = await this.prisma.payroll.findMany({ where });
    return rows.map(mapDecimalStrings);
  }

  async findByIdOrLegacy(
    companyId: string,
    id: string,
    isUuidId: boolean,
    includeEmployee = false,
  ): Promise<PayrollRecordModel | null> {
    const row = await this.prisma.payroll.findFirst({
      where: isUuidId ? { id, companyId } : { companyId, legacyMongoId: id },
      include: includeEmployee ? { employee: true } : undefined,
    });
    if (!row) return null;
    return mapDecimalStrings(row);
  }

  async countMonthlyLopDaysByEmployee(
    companyId: string,
    month: number,
    year: number,
    employeeIds?: string[],
  ): Promise<Map<string, number>> {
    const monthStart = new Date(Date.UTC(year, month - 1, 1));
    const monthEnd = new Date(Date.UTC(year, month, 0));

    const empFilter = employeeIds?.length ? { in: employeeIds } : undefined;

    const [absences, unpaidLeaves] = await Promise.all([
      this.prisma.attendanceRecord.findMany({
        where: {
          companyId,
          ...(empFilter ? { employeeId: empFilter } : {}),
          date: { gte: monthStart, lte: monthEnd },
          status: { in: ['absent', 'half_day'] },
        },
        select: { employeeId: true, date: true, status: true },
      }),
      this.prisma.leave.findMany({
        where: {
          companyId,
          ...(empFilter ? { employeeId: empFilter } : {}),
          status: 'approved',
          startDate: { lte: monthEnd },
          endDate: { gte: monthStart },
        },
        select: {
          employeeId: true,
          leaveType: true,
          startDate: true,
          endDate: true,
          isHalfDay: true,
        },
      }),
    ]);

    const fullDayDatesByEmp = new Map<string, Set<string>>();
    const halfDayDatesByEmp = new Map<string, Set<string>>();

    for (const rec of absences) {
      const iso = rec.date.toISOString().slice(0, 10);
      if (rec.status === 'absent') {
        const set = fullDayDatesByEmp.get(rec.employeeId) ?? new Set<string>();
        set.add(iso);
        fullDayDatesByEmp.set(rec.employeeId, set);
      } else if (rec.status === 'half_day') {
        const set = halfDayDatesByEmp.get(rec.employeeId) ?? new Set<string>();
        set.add(iso);
        halfDayDatesByEmp.set(rec.employeeId, set);
      }
    }

    for (const lv of unpaidLeaves) {
      if (!UNPAID_LEAVE_TYPES.has(String(lv.leaveType || '').trim().toLowerCase())) {
        continue;
      }
      const startMs = Math.max(lv.startDate.getTime(), monthStart.getTime());
      const endMs = Math.min(lv.endDate.getTime(), monthEnd.getTime());
      const targetMap = lv.isHalfDay ? halfDayDatesByEmp : fullDayDatesByEmp;
      const set = targetMap.get(lv.employeeId) ?? new Set<string>();
      for (let t = startMs; t <= endMs; t += 86_400_000) {
        set.add(new Date(t).toISOString().slice(0, 10));
      }
      targetMap.set(lv.employeeId, set);
    }

    const result = new Map<string, number>();
    const allIds = new Set<string>([
      ...fullDayDatesByEmp.keys(),
      ...halfDayDatesByEmp.keys(),
    ]);
    for (const empId of allIds) {
      const fullSet = fullDayDatesByEmp.get(empId) ?? new Set<string>();
      const halfSet = halfDayDatesByEmp.get(empId) ?? new Set<string>();
      let halfOnly = 0;
      for (const iso of halfSet) {
        if (!fullSet.has(iso)) halfOnly += 1;
      }
      result.set(empId, fullSet.size + halfOnly * 0.5);
    }

    return result;
  }

  async createWithPayslip(input: CreatePayrollInput): Promise<{ id: string }> {
    return this.prisma.$transaction(async (tx) => {
      const payroll = await tx.payroll.create({
        data: {
          companyId: input.companyId,
          employeeId: input.employeeId,
          month: input.month,
          year: input.year,
          basicSalary: input.basicSalary,
          allowances: input.allowances,
          epfDeduction: input.epfDeduction ?? 0,
          ptDeduction: input.ptDeduction ?? 0,
          esicDeduction: input.esicDeduction ?? 0,
          lwfDeduction: input.lwfDeduction ?? 0,
          tdsDeduction: input.tdsDeduction ?? 0,
          lopDays: input.lopDays ?? 0,
          lopDeduction: input.lopDeduction ?? 0,
          otherDeductions: input.otherDeductions ?? 0,
          deductions: input.deductions,
          netSalary: input.netSalary,
          status: input.status,
          publishedAt: input.publishedAt,
        },
      });
      await tx.payslip.create({
        data: { companyId: input.companyId, payrollId: payroll.id },
      });
      return { id: payroll.id };
    });
  }

  async createBulkWithPayslips(
    inputs: CreatePayrollInput[],
  ): Promise<{ createdCount: number; skippedCount: number }> {
    if (inputs.length === 0) return { createdCount: 0, skippedCount: 0 };
    const CHUNK_SIZE = 250;
    let createdCount = 0;
    let skippedCount = 0;

    for (let i = 0; i < inputs.length; i += CHUNK_SIZE) {
      const chunk = inputs.slice(i, i + CHUNK_SIZE);
      const { companyId, month, year } = chunk[0];
      const chunkCreated = await this.prisma.$transaction(async (tx) => {
        const res = await tx.payroll.createMany({
          data: chunk.map((input) => ({
            companyId: input.companyId,
            employeeId: input.employeeId,
            month: input.month,
            year: input.year,
            basicSalary: input.basicSalary,
            allowances: input.allowances,
            epfDeduction: input.epfDeduction ?? 0,
            ptDeduction: input.ptDeduction ?? 0,
            esicDeduction: input.esicDeduction ?? 0,
            lwfDeduction: input.lwfDeduction ?? 0,
            tdsDeduction: input.tdsDeduction ?? 0,
            lopDays: input.lopDays ?? 0,
            lopDeduction: input.lopDeduction ?? 0,
            otherDeductions: input.otherDeductions ?? 0,
            deductions: input.deductions,
            netSalary: input.netSalary,
            status: input.status,
            publishedAt: input.publishedAt,
          })),
          skipDuplicates: true,
        });

        const payrollsWithoutPayslip = await tx.payroll.findMany({
          where: {
            companyId,
            month,
            year,
            employeeId: { in: chunk.map((c) => c.employeeId) },
            payslip: { is: null },
          },
          select: { id: true, companyId: true },
        });
        if (payrollsWithoutPayslip.length > 0) {
          await tx.payslip.createMany({
            data: payrollsWithoutPayslip.map((p) => ({
              companyId: p.companyId,
              payrollId: p.id,
            })),
            skipDuplicates: true,
          });
        }

        return res.count;
      });
      createdCount += chunkCreated;
      skippedCount += chunk.length - chunkCreated;
    }

    return { createdCount, skippedCount };
  }

  async updateById(
    id: string,
    data: {
      basicSalary?: number;
      allowances?: number;
      epfDeduction?: number;
      ptDeduction?: number;
      esicDeduction?: number;
      lwfDeduction?: number;
      tdsDeduction?: number;
      lopDays?: number;
      lopDeduction?: number;
      otherDeductions?: number;
      deductions?: number;
      netSalary?: number;
      status?: string;
      publishedAt?: Date;
    },
  ): Promise<void> {
    await this.prisma.payroll.update({
      where: { id },
      data,
    });
  }

  async claimDraftForPublish(
    id: string,
    companyId: string,
    publishedAt: Date,
  ): Promise<boolean> {
    const res = await this.prisma.payroll.updateMany({
      where: { id, companyId, status: 'draft' },
      data: { status: 'published', publishedAt },
    });
    return res.count > 0;
  }

  async updateDraftById(
    id: string,
    companyId: string,
    data: {
      basicSalary?: number;
      allowances?: number;
      epfDeduction?: number;
      ptDeduction?: number;
      esicDeduction?: number;
      lwfDeduction?: number;
      tdsDeduction?: number;
      lopDays?: number;
      lopDeduction?: number;
      otherDeductions?: number;
      deductions?: number;
      netSalary?: number;
      status?: string;
      publishedAt?: Date;
    },
  ): Promise<boolean> {
    const res = await this.prisma.payroll.updateMany({
      where: { id, companyId, status: 'draft' },
      data,
    });
    return res.count > 0;
  }

  async deleteDraftById(id: string, companyId: string): Promise<boolean> {
    const res = await this.prisma.payroll.deleteMany({
      where: { id, companyId, status: 'draft' },
    });
    return res.count > 0;
  }

  async deleteById(id: string): Promise<void> {
    await this.prisma.payroll.delete({ where: { id } });
  }

  async hasNotificationEvent(
    companyId: string,
    userId: string,
    eventId: string,
  ): Promise<boolean> {
    const exists = await this.prisma.notification.findFirst({
      where: { companyId, userId, eventId },
      select: { id: true },
    });
    return Boolean(exists);
  }
}
