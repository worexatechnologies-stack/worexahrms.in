import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { NotificationsService } from '../../../notifications/application/services/notifications.service';
import { AuditService } from '../../../../infrastructure/logging/audit.service';
import { RedisService } from '../../../../infrastructure/cache/redis.service';
import { AuthenticatedUser, isManagementRole } from '../../../../core/decorators/current-user.decorator';
import {
  formatDateIst,
  formatDateTimeIst,
  isUuid,
  nowIstDate,
} from '../../../../shared/utils/response.util';
import { computeNetSalary, fromCents, toCents } from '../../algorithms/salary.calculator';
import {
  computeBengaluruSalary,
  computeProRatedAbsenceDeduction,
  daysInMonth,
  EpfCalculationMode,
} from '../../algorithms/deductions.calculator';
import { renderPayslipHtmlDocument } from '../../infrastructure/rendering/payslip-html.renderer';
import {
  IPayrollRepository,
  PAYROLL_REPOSITORY,
  PayrollRecordModel,
} from '../../domain/interfaces/payroll-repository.interface';
import {
  BulkGeneratePayrollDto,
  CreatePayrollDto,
  UpdatePayrollDto,
} from '../dto/payroll.dto';

const MONTHS = [
  '',
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

@Injectable()
export class PayrollService {
  constructor(
    @Inject(PAYROLL_REPOSITORY)
    private readonly repo: IPayrollRepository,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  private assertValidMonthYear(month: number, year: number): void {
    if (!Number.isInteger(month) || month < 1 || month > 12) {
      throw new BadRequestException('Invalid month.');
    }
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      throw new BadRequestException('Invalid year.');
    }
  }

  private async notifyPayslipReady(
    companyId: string,
    employeeId: string,
    month: number,
    year: number,
    netSalary: number,
    title: string,
    type: 'info' | 'success',
    metadata?: { eventId?: string; eventType?: string },
  ): Promise<void> {
    const monthName = MONTHS[month] || 'Unknown';
    const formatted = netSalary.toLocaleString('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    await this.notifications.notifyEmployee(
      companyId,
      employeeId,
      title,
      `Your payslip for ${monthName} ${year} is ready. Net salary: ₹${formatted}`,
      type,
      metadata,
    );
  }

  private mapPayrollRow(r: PayrollRecordModel, includeEmployeeMeta: boolean) {
    const comp =
      r.employee?.compensationDetails && typeof r.employee.compensationDetails === 'object'
        ? r.employee.compensationDetails
        : {};
    const empDet =
      r.employee?.employmentDetails && typeof r.employee.employmentDetails === 'object'
        ? r.employee.employmentDetails
        : {};
    return {
      id: r.id,
      employee_id: r.employeeId,
      month: r.month,
      year: r.year,
      basic_salary: Number(r.basicSalary),
      allowances: Number(r.allowances),
      epf_deduction: Number(r.epfDeduction ?? 0),
      pt_deduction: Number(r.ptDeduction ?? 0),
      esic_deduction: Number(r.esicDeduction ?? 0),
      lop_days: Number(r.lopDays ?? 0),
      lop_deduction: Number(r.lopDeduction ?? 0),
      other_deductions: Number(r.otherDeductions ?? 0),
      deductions: Number(r.deductions),
      net_salary: Number(r.netSalary),
      status: r.status || 'published',
      published_at: r.publishedAt ? formatDateTimeIst(r.publishedAt) : null,
      created_at: formatDateTimeIst(r.createdAt),
      ...(includeEmployeeMeta
        ? {
            employee_name: r.employee?.name ?? 'Unknown',
            employee_code: r.employee?.employeeCode ?? '',
            department: r.employee?.department ?? '',
            designation: r.employee?.designation ?? '',
            joining_date: r.employee?.joiningDate ? formatDateIst(r.employee.joiningDate) : null,
            branch: empDet.work_location || r.employee?.branch || '',
            employment_type: r.employee?.employmentType ?? null,
            bank_name: comp.bank_name ?? '',
            bank_account: comp.bank_account ?? '',
            pan_number: comp.pan_number ?? '',
            pf_no: comp.pf_no || comp.pf_number || '',
            pf_uan: comp.uan || comp.pf_uan || '',
            esi_number: comp.esi_number || comp.esic_number || '',
          }
        : {}),
    };
  }

  async checkMonthlyDue(
    user: AuthenticatedUser,
    query: { month?: string; year?: string },
  ) {
    const nowIst = nowIstDate();
    const currMonth = nowIst.getUTCMonth() + 1;
    const currYear = nowIst.getUTCFullYear();
    const prevDate = new Date(Date.UTC(currYear, currMonth - 2, 1));
    const prevMonth = prevDate.getUTCMonth() + 1;
    const prevYear = prevDate.getUTCFullYear();

    const activeEmps = await this.repo.findActiveEmployees(user.companyId);
    const activeCount = activeEmps.length;

    let targetMonth = currMonth;
    let targetYear = currYear;

    if (query.month !== undefined || query.year !== undefined) {
      if (query.month !== undefined) {
        const parsedM = Number(query.month);
        if (!Number.isInteger(parsedM) || parsedM < 1 || parsedM > 12) {
          throw new BadRequestException('Invalid month.');
        }
        targetMonth = parsedM;
      }
      if (query.year !== undefined) {
        const parsedY = Number(query.year);
        if (!Number.isInteger(parsedY) || parsedY < 2000 || parsedY > 2100) {
          throw new BadRequestException('Invalid year.');
        }
        targetYear = parsedY;
      }
    } else {
      const payrollsPrev = await this.repo.findByPeriod(
        user.companyId,
        prevMonth,
        prevYear,
      );
      const prevIds = new Set(payrollsPrev.map((p) => p.employeeId));
      if (activeEmps.some((e) => !prevIds.has(e.id))) {
        targetMonth = prevMonth;
        targetYear = prevYear;
      }
    }

    const payrollsForPeriod = await this.repo.findByPeriod(
      user.companyId,
      targetMonth,
      targetYear,
    );
    const generatedIds = new Set(payrollsForPeriod.map((p) => p.employeeId));

    let draftCount = 0;
    let publishedCount = 0;
    for (const p of payrollsForPeriod) {
      if (p.status === 'draft') draftCount++;
      else publishedCount++;
    }

    const missingCount = activeEmps.filter((e) => !generatedIds.has(e.id)).length;
    const isDue = missingCount > 0 && activeCount > 0;
    const targetMonthName = MONTHS[targetMonth] || 'Unknown';

    if (isDue) {
      const notifKey = `payroll_due_${targetYear}_${targetMonth}`;
      const exists = await this.repo.hasNotificationEvent(
        user.companyId,
        user.id,
        notifKey,
      );
      if (!exists) {
        await this.notifications.createNotification(
          user.companyId,
          user.id,
          'hr',
          `Monthly Payroll Due: ${targetMonthName} ${targetYear}`,
          `Payslips for ${missingCount} active employee(s) need to be generated for ${targetMonthName} ${targetYear}.`,
          'warning',
          { eventId: notifKey, eventType: 'payroll_due' },
        );
      }
    }

    return {
      due: isDue,
      target_month: targetMonth,
      target_month_name: targetMonthName,
      target_year: targetYear,
      active_employees: activeCount,
      generated_count: payrollsForPeriod.length,
      missing_count: missingCount,
      draft_count: draftCount,
      published_count: publishedCount,
    };
  }

  async list(
    user: AuthenticatedUser,
    query: {
      page?: string;
      per_page?: string;
      year?: string;
      month?: string;
      status?: string;
      employee_id?: string;
    },
  ) {
    const rawPage = Number(query.page);
    const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
    const rawPerPage = Number(query.per_page);
    const perPage = Number.isInteger(rawPerPage) ? Math.min(100, Math.max(10, rawPerPage)) : 50;
    const skip = (page - 1) * perPage;

    const isHr = isManagementRole(user.role);
    let parsedYear: number | undefined;
    if (isHr && query.year !== undefined && String(query.year).trim() !== '') {
      parsedYear = Number(query.year);
      if (!Number.isInteger(parsedYear) || parsedYear < 2000 || parsedYear > 2100) {
        throw new BadRequestException('Invalid payroll year filter.');
      }
    }
    let parsedMonth: number | undefined;
    if (isHr && query.month !== undefined && String(query.month).trim() !== '') {
      parsedMonth = Number(query.month);
      if (!Number.isInteger(parsedMonth) || parsedMonth < 1 || parsedMonth > 12) {
        throw new BadRequestException('Invalid payroll month filter.');
      }
    }
    let parsedStatus: string | undefined;
    if (isHr && query.status !== undefined && String(query.status).trim() !== '') {
      parsedStatus = String(query.status).trim();
      if (!['draft', 'published', 'all'].includes(parsedStatus)) {
        throw new BadRequestException('Invalid payroll status filter.');
      }
    }

    const { total, rows } = await this.repo.findManyAndCount({
      companyId: user.companyId,
      employeeId: isHr ? query.employee_id?.trim() : user.id,
      excludeDrafts: !isHr,
      year: parsedYear,
      month: parsedMonth,
      status: parsedStatus,
      includeEmployee: isHr,
      skip,
      take: perPage,
    });

    return {
      payroll: rows.map((r) => this.mapPayrollRow(r, isHr)),
      pagination: { page, total, per_page: perPage },
    };
  }

  async estimateStatutory(
    user: AuthenticatedUser,
    query: {
      employee_id?: string;
      month?: string;
      year?: string;
      epf_mode?: EpfCalculationMode;
    },
  ) {
    if (!query.employee_id) {
      throw new BadRequestException('employee_id is required.');
    }
    const month = Number(query.month || new Date().getMonth() + 1);
    const year = Number(query.year || new Date().getFullYear());
    this.assertValidMonthYear(month, year);

    const emp = await this.repo.findEmployeeByIdOrLegacy(
      user.companyId,
      query.employee_id,
      isUuid(query.employee_id),
    );
    if (!emp) throw new NotFoundException('Employee not found.');

    const lopMap = await this.repo.countMonthlyLopDaysByEmployee?.(
      user.companyId,
      month,
      year,
      [emp.id],
    );
    const lopDays = lopMap?.get(emp.id) ?? 0;
    const epfMode: EpfCalculationMode =
      query.epf_mode === 'capped_25k' ||
      query.epf_mode === 'actual_basic' ||
      query.epf_mode === 'exempt'
        ? query.epf_mode
        : 'capped_15k';

    const calc = computeBengaluruSalary({
      basicSalary: emp.basicSalary.toString(),
      allowances: 0,
      month,
      year,
      lopDays,
      epfMode,
    });

    return {
      employee_id: emp.id,
      month,
      year,
      basic_salary: calc.basic,
      allowances: calc.allowances,
      lop_days: calc.lopDays,
      lop_deduction: calc.lopDeduction,
      epf_deduction: calc.epfDeduction,
      pt_deduction: calc.ptDeduction,
      esic_deduction: calc.esicDeduction,
      other_deductions: calc.otherDeductions,
      deductions: calc.deductions,
      net_salary: calc.net,
    };
  }

  async bulkGenerate(
    user: AuthenticatedUser,
    body: BulkGeneratePayrollDto,
  ) {
    const month = Number(body.month);
    const year = Number(body.year);
    this.assertValidMonthYear(month, year);

    const autoStatutory = body.auto_statutory !== false;
    const epfMode: EpfCalculationMode = body.epf_mode ?? 'capped_15k';
    const applyPt = body.apply_pt !== false;
    const applyEsic = body.apply_esic !== false;

    const activeEmps = await this.repo.findActiveEmployees(user.companyId);
    const existingForPeriod = await this.repo.findByPeriod(
      user.companyId,
      month,
      year,
    );
    const existingEmpIds = new Set(existingForPeriod.map((p) => p.employeeId));
    const lopMap = autoStatutory
      ? await this.repo.countMonthlyLopDaysByEmployee?.(user.companyId, month, year)
      : undefined;

    const pendingInputs: Array<{
      companyId: string;
      employeeId: string;
      month: number;
      year: number;
      basicSalary: number;
      allowances: number;
      epfDeduction: number;
      ptDeduction: number;
      esicDeduction: number;
      lwfDeduction: number;
      tdsDeduction: number;
      lopDays: number;
      lopDeduction: number;
      otherDeductions: number;
      deductions: number;
      netSalary: number;
      status: string;
      publishedAt: Date | null;
    }> = [];
    let skippedCount = 0;

    for (const emp of activeEmps) {
      if (existingEmpIds.has(emp.id)) {
        skippedCount++;
        continue;
      }

      if (autoStatutory) {
        const lopDays = lopMap?.get(emp.id) ?? 0;
        const calc = computeBengaluruSalary({
          basicSalary: emp.basicSalary.toString(),
          allowances: 0,
          month,
          year,
          lopDays,
          epfMode,
          applyPt,
          applyEsic,
        });
        pendingInputs.push({
          companyId: user.companyId,
          employeeId: emp.id,
          month,
          year,
          basicSalary: calc.basic,
          allowances: calc.allowances,
          epfDeduction: calc.epfDeduction,
          ptDeduction: calc.ptDeduction,
          esicDeduction: calc.esicDeduction,
          lwfDeduction: 0,
          tdsDeduction: 0,
          lopDays: calc.lopDays,
          lopDeduction: calc.lopDeduction,
          otherDeductions: calc.otherDeductions,
          deductions: calc.deductions,
          netSalary: calc.net,
          status: 'draft',
          publishedAt: null,
        });
      } else {
        const calc = computeNetSalary(emp.basicSalary.toString(), 0, 0);
        pendingInputs.push({
          companyId: user.companyId,
          employeeId: emp.id,
          month,
          year,
          basicSalary: calc.basic,
          allowances: calc.allowances,
          epfDeduction: 0,
          ptDeduction: 0,
          esicDeduction: 0,
          lwfDeduction: 0,
          tdsDeduction: 0,
          lopDays: 0,
          lopDeduction: 0,
          otherDeductions: 0,
          deductions: calc.deductions,
          netSalary: calc.net,
          status: 'draft',
          publishedAt: null,
        });
      }
    }

    let generatedCount = 0;
    if (pendingInputs.length > 0) {
      if (typeof this.repo.createBulkWithPayslips === 'function') {
        const bulkRes = await this.repo.createBulkWithPayslips(pendingInputs);
        generatedCount = bulkRes.createdCount;
        skippedCount += bulkRes.skippedCount;
      } else {
        const CHUNK_SIZE = 20;
        for (let i = 0; i < pendingInputs.length; i += CHUNK_SIZE) {
          const chunk = pendingInputs.slice(i, i + CHUNK_SIZE);
          const outcomes = await Promise.all(
            chunk.map(async (input) => {
              try {
                await this.repo.createWithPayslip(input);
                return 'created' as const;
              } catch (err: any) {
                if (err?.code === 'P2002') return 'skipped' as const;
                throw err;
              }
            }),
          );
          for (const outcome of outcomes) {
            if (outcome === 'created') generatedCount++;
            else skippedCount++;
          }
        }
      }
    }

    await this.audit.log({
      companyId: user.companyId,
      actorId: user.id,
      actorRole: user.role,
      action: 'payroll.bulk_generate',
      entityType: 'payroll',
      details: {
        month,
        year,
        auto_statutory: autoStatutory,
        epf_mode: epfMode,
        generated_count: generatedCount,
        skipped_count: skippedCount,
      },
    });

    await this.redis?.invalidateCompanyDashboard(user.companyId);

    const monthName = MONTHS[month] || 'Selected month';
    return {
      data: {
        generated_count: generatedCount,
        skipped_count: skippedCount,
        month,
        year,
      },
      message: `Generated ${generatedCount} draft payslip(s) for ${monthName} ${year}.`,
    };
  }

  async createSingle(
    user: AuthenticatedUser,
    body: CreatePayrollDto,
  ) {
    const month = Number(body.month);
    const year = Number(body.year);
    this.assertValidMonthYear(month, year);

    const emp = await this.repo.findEmployeeByIdOrLegacy(
      user.companyId,
      body.employee_id,
      isUuid(body.employee_id),
    );
    if (!emp) throw new NotFoundException('Employee not found.');

    const dup = await this.repo.findExistingForEmployeePeriod(
      user.companyId,
      emp.id,
      month,
      year,
    );
    if (dup) throw new ConflictException('Payroll already generated for this period.');

    const hasItemizedFields =
      body.auto_statutory === true ||
      body.epf_deduction !== undefined ||
      body.pt_deduction !== undefined ||
      body.esic_deduction !== undefined ||
      body.lop_days !== undefined ||
      body.lop_deduction !== undefined ||
      body.other_deductions !== undefined;

    if (hasItemizedFields && body.deductions !== undefined) {
      throw new BadRequestException(
        'Provide either itemized deductions or total deductions, not both.',
      );
    }

    let payrollPayload: {
      basicSalary: number;
      allowances: number;
      epfDeduction: number;
      ptDeduction: number;
      esicDeduction: number;
      lwfDeduction: number;
      tdsDeduction: number;
      lopDays: number;
      lopDeduction: number;
      otherDeductions: number;
      deductions: number;
      netSalary: number;
    };

    if (hasItemizedFields) {
      const calc = computeBengaluruSalary({
        basicSalary: body.basic_salary,
        allowances: body.allowances ?? 0,
        month,
        year,
        lopDays: body.lop_days ?? 0,
        otherDeductions: body.other_deductions ?? 0,
        epfMode: body.epf_mode ?? 'capped_15k',
        overrides: {
          ...(body.epf_deduction !== undefined ? { epfDeduction: Number(body.epf_deduction) } : {}),
          ...(body.pt_deduction !== undefined ? { ptDeduction: Number(body.pt_deduction) } : {}),
          ...(body.esic_deduction !== undefined ? { esicDeduction: Number(body.esic_deduction) } : {}),
          ...(body.lop_deduction !== undefined ? { lopDeduction: Number(body.lop_deduction) } : {}),
        },
      });
      payrollPayload = {
        basicSalary: calc.basic,
        allowances: calc.allowances,
        epfDeduction: calc.epfDeduction,
        ptDeduction: calc.ptDeduction,
        esicDeduction: calc.esicDeduction,
        lwfDeduction: 0,
        tdsDeduction: 0,
        lopDays: calc.lopDays,
        lopDeduction: calc.lopDeduction,
        otherDeductions: calc.otherDeductions,
        deductions: calc.deductions,
        netSalary: calc.net,
      };
    } else {
      const calc = computeNetSalary(
        body.basic_salary,
        body.allowances ?? 0,
        body.deductions ?? 0,
      );
      payrollPayload = {
        basicSalary: calc.basic,
        allowances: calc.allowances,
        epfDeduction: 0,
        ptDeduction: 0,
        esicDeduction: 0,
        lwfDeduction: 0,
        tdsDeduction: 0,
        lopDays: 0,
        lopDeduction: 0,
        otherDeductions: calc.deductions,
        deductions: calc.deductions,
        netSalary: calc.net,
      };
    }

    if (payrollPayload.netSalary < 0) {
      throw new BadRequestException('Total deductions cannot exceed gross salary.');
    }

    const status = body.status || 'draft';

    const payroll = await this.repo.createWithPayslip({
      companyId: user.companyId,
      employeeId: emp.id,
      month,
      year,
      ...payrollPayload,
      status,
      publishedAt: status === 'published' ? new Date() : null,
    });

    if (status === 'published') {
      await this.notifyPayslipReady(
        user.companyId,
        emp.id,
        month,
        year,
        payrollPayload.netSalary,
        'Payslip Generated',
        'info',
      );
    }

    await this.audit.log({
      companyId: user.companyId,
      actorId: user.id,
      actorRole: user.role,
      action: 'payroll.create',
      entityType: 'payroll',
      entityId: payroll.id,
      details: { employee_id: emp.id, month, year, status },
    });

    await this.redis?.invalidateCompanyDashboard(user.companyId);
    return {
      id: payroll.id,
      deductions: payrollPayload.deductions,
      net_salary: payrollPayload.netSalary,
      status,
    };
  }

  async update(
    user: AuthenticatedUser,
    id: string,
    body: UpdatePayrollDto,
  ) {
    const existing = await this.repo.findByIdOrLegacy(
      user.companyId,
      id,
      isUuid(id),
    );
    if (!existing) throw new NotFoundException('Payroll record not found.');
    if (existing.status === 'published') {
      throw new ConflictException('Published payroll records are locked and cannot be modified.');
    }

    const hasAnyItemizedUpdate =
      body.epf_deduction !== undefined ||
      body.pt_deduction !== undefined ||
      body.esic_deduction !== undefined ||
      body.lop_days !== undefined ||
      body.lop_deduction !== undefined ||
      body.other_deductions !== undefined;

    const basicNum = Number(body.basic_salary ?? existing.basicSalary);
    const allowNum = Number(body.allowances ?? existing.allowances);

    let updateData: {
      basicSalary: number;
      allowances: number;
      epfDeduction?: number;
      ptDeduction?: number;
      esicDeduction?: number;
      lwfDeduction?: number;
      tdsDeduction?: number;
      lopDays?: number;
      lopDeduction?: number;
      otherDeductions?: number;
      deductions: number;
      netSalary: number;
      status?: string;
      publishedAt?: Date;
    };

    if (hasAnyItemizedUpdate) {
      const epfCents = toCents(body.epf_deduction ?? existing.epfDeduction ?? 0);
      const ptCents = toCents(body.pt_deduction ?? existing.ptDeduction ?? 0);
      const esicCents = toCents(body.esic_deduction ?? existing.esicDeduction ?? 0);
      const lwfCents = toCents(existing.lwfDeduction ?? 0);
      const tdsCents = toCents(existing.tdsDeduction ?? 0);
      const nextLopDays = Number(body.lop_days ?? existing.lopDays ?? 0);
      const lopVal =
        body.lop_deduction !== undefined
          ? body.lop_deduction
          : body.lop_days !== undefined
            ? computeProRatedAbsenceDeduction(
                basicNum + allowNum,
                daysInMonth(existing.month, existing.year),
                nextLopDays,
              )
            : (existing.lopDeduction ?? 0);
      const lopCents = toCents(lopVal);
      const otherCents = toCents(body.other_deductions ?? existing.otherDeductions ?? 0);
      const totalDedCents =
        epfCents + ptCents + esicCents + lwfCents + tdsCents + lopCents + otherCents;

      const calc = computeNetSalary(basicNum, allowNum, fromCents(totalDedCents));
      updateData = {
        basicSalary: calc.basic,
        allowances: calc.allowances,
        epfDeduction: fromCents(epfCents),
        ptDeduction: fromCents(ptCents),
        esicDeduction: fromCents(esicCents),
        lwfDeduction: fromCents(lwfCents),
        tdsDeduction: fromCents(tdsCents),
        lopDays: nextLopDays,
        lopDeduction: fromCents(lopCents),
        otherDeductions: fromCents(otherCents),
        deductions: calc.deductions,
        netSalary: calc.net,
      };
    } else {
      const calc = computeNetSalary(
        basicNum,
        allowNum,
        body.deductions ?? existing.deductions.toString(),
      );
      updateData = {
        basicSalary: calc.basic,
        allowances: calc.allowances,
        ...(body.deductions !== undefined
          ? {
              epfDeduction: 0,
              ptDeduction: 0,
              esicDeduction: 0,
              lwfDeduction: 0,
              tdsDeduction: 0,
              lopDays: 0,
              lopDeduction: 0,
              otherDeductions: calc.deductions,
            }
          : {}),
        deductions: calc.deductions,
        netSalary: calc.net,
      };
    }

    if (updateData.netSalary < 0) {
      throw new BadRequestException('Total deductions cannot exceed gross salary.');
    }

    const shouldPublish =
      (body.publish === true || body.publish === 1) && existing.status === 'draft';
    if (shouldPublish) {
      updateData.status = 'published';
      updateData.publishedAt = new Date();
    }

    if (this.repo.updateDraftById) {
      const updated = await this.repo.updateDraftById(existing.id, user.companyId, updateData);
      if (!updated) {
        throw new ConflictException('Published payroll records are locked and cannot be modified.');
      }
    } else {
      await this.repo.updateById(existing.id, updateData);
    }

    if (shouldPublish) {
      await this.notifyPayslipReady(
        user.companyId,
        existing.employeeId,
        existing.month,
        existing.year,
        updateData.netSalary,
        'Payslip Published',
        'success',
        { eventId: `payslip_${existing.id}`, eventType: 'payslip_published' },
      );
    }

    await this.audit.log({
      companyId: user.companyId,
      actorId: user.id,
      actorRole: user.role,
      action: 'payroll.update',
      entityType: 'payroll',
      entityId: existing.id,
      details: { publish: shouldPublish, net_salary: updateData.netSalary },
    });

    await this.redis?.invalidateCompanyDashboard(user.companyId);
    return {
      id: existing.id,
      deductions: updateData.deductions,
      net_salary: updateData.netSalary,
    };
  }

  async publish(user: AuthenticatedUser, id: string) {
    const existing = await this.repo.findByIdOrLegacy(
      user.companyId,
      id,
      isUuid(id),
    );
    if (!existing) throw new NotFoundException('Payroll record not found.');
    if (existing.status === 'published') {
      throw new ConflictException('Payslip has already been published.');
    }

    const now = new Date();
    if (this.repo.claimDraftForPublish) {
      const claimed = await this.repo.claimDraftForPublish(existing.id, user.companyId, now);
      if (!claimed) {
        throw new ConflictException('Payslip has already been published.');
      }
    } else {
      await this.repo.updateById(existing.id, {
        status: 'published',
        publishedAt: now,
      });
    }

    await this.notifyPayslipReady(
      user.companyId,
      existing.employeeId,
      existing.month,
      existing.year,
      Number(existing.netSalary),
      'Payslip Published',
      'success',
      { eventId: `payslip_${existing.id}`, eventType: 'payslip_published' },
    );

    await this.audit.log({
      companyId: user.companyId,
      actorId: user.id,
      actorRole: user.role,
      action: 'payroll.publish',
      entityType: 'payroll',
      entityId: existing.id,
    });

    await this.redis?.invalidateCompanyDashboard(user.companyId);
    return { id: existing.id };
  }

  async publishAll(
    user: AuthenticatedUser,
    body: { month?: number; year?: number },
  ) {
    const drafts = await this.repo.findDrafts(
      user.companyId,
      body.month ? Number(body.month) : undefined,
      body.year ? Number(body.year) : undefined,
    );
    const now = new Date();
    let publishedCount = 0;
    const CHUNK_SIZE = 20;

    for (let i = 0; i < drafts.length; i += CHUNK_SIZE) {
      const chunk = drafts.slice(i, i + CHUNK_SIZE);
      const results = await Promise.all(
        chunk.map(async (d) => {
          const claimed = this.repo.claimDraftForPublish
            ? await this.repo.claimDraftForPublish(d.id, user.companyId, now)
            : (await this.repo.updateById(d.id, { status: 'published', publishedAt: now }), true);
          if (!claimed) return false;
          await this.notifyPayslipReady(
            user.companyId,
            d.employeeId,
            d.month,
            d.year,
            Number(d.netSalary),
            'Payslip Published',
            'success',
            { eventId: `payslip_${d.id}`, eventType: 'payslip_published' },
          );
          return true;
        }),
      );
      for (const ok of results) {
        if (ok) publishedCount++;
      }
    }

    await this.audit.log({
      companyId: user.companyId,
      actorId: user.id,
      actorRole: user.role,
      action: 'payroll.publish_all',
      entityType: 'payroll',
      details: {
        published_count: publishedCount,
        month: body.month,
        year: body.year,
      },
    });

    await this.redis?.invalidateCompanyDashboard(user.companyId);
    return { published_count: publishedCount };
  }

  async remove(user: AuthenticatedUser, id: string) {
    const existing = await this.repo.findByIdOrLegacy(
      user.companyId,
      id,
      isUuid(id),
    );
    if (!existing) throw new NotFoundException('Payroll record not found.');
    if (existing.status === 'published') {
      throw new ConflictException('Published payroll records are locked and cannot be deleted.');
    }

    if (this.repo.deleteDraftById) {
      const deleted = await this.repo.deleteDraftById(existing.id, user.companyId);
      if (!deleted) {
        throw new ConflictException('Published payroll records are locked and cannot be deleted.');
      }
    } else {
      await this.repo.deleteById(existing.id);
    }
    await this.audit.log({
      companyId: user.companyId,
      actorId: user.id,
      actorRole: user.role,
      action: 'payroll.delete',
      entityType: 'payroll',
      entityId: existing.id,
    });
    await this.redis?.invalidateCompanyDashboard(user.companyId);
  }

  async renderPayslipHtml(user: AuthenticatedUser, id: string): Promise<string> {
    const payroll = await this.repo.findByIdOrLegacy(
      user.companyId,
      id,
      isUuid(id),
      true,
    );
    if (!payroll) throw new NotFoundException('Payroll record not found.');

    if (user.role === 'employee') {
      if (payroll.employeeId !== user.id) {
        throw new ForbiddenException('Access denied.');
      }
      if (payroll.status === 'draft') {
        throw new ForbiddenException(
          'This payslip is currently a draft and has not been published yet.',
        );
      }
    }

    const emp = payroll.employee;
    if (!emp || !emp.name) throw new NotFoundException('Employee not found.');

    return renderPayslipHtmlDocument({
      payroll: {
        month: payroll.month,
        year: payroll.year,
        basicSalary: Number(payroll.basicSalary),
        allowances: Number(payroll.allowances),
        epfDeduction: Number(payroll.epfDeduction ?? 0),
        ptDeduction: Number(payroll.ptDeduction ?? 0),
        esicDeduction: Number(payroll.esicDeduction ?? 0),
        lwfDeduction: Number(payroll.lwfDeduction ?? 0),
        tdsDeduction: Number(payroll.tdsDeduction ?? 0),
        lopDays: Number(payroll.lopDays ?? 0),
        lopDeduction: Number(payroll.lopDeduction ?? 0),
        otherDeductions: Number(payroll.otherDeductions ?? 0),
        deductions: Number(payroll.deductions),
        netSalary: Number(payroll.netSalary),
        status: payroll.status,
      },
      employee: {
        name: emp.name,
        employeeCode: emp.employeeCode ?? '',
        designation: emp.designation ?? '',
        department: emp.department ?? '',
        joiningDate: emp.joiningDate ?? null,
        branch: emp.branch ?? '',
        employmentType: emp.employmentType ?? 'Full-Time',
        compensationDetails: emp.compensationDetails ?? null,
        employmentDetails: emp.employmentDetails ?? null,
        personalProfile: emp.personalProfile ?? null,
      },
      companyName: user.companyName,
      companySlug: user.companySlug,
    });
  }
}
