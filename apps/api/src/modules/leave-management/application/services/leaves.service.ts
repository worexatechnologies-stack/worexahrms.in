import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import {
  ALLOWED_LEAVE_TYPE_INPUTS,
  DEFAULT_LEAVE_POLICY_QUOTAS,
  HALF_DAY_SESSIONS,
  LEAVE_TYPE_LABELS,
  QUOTA_LEAVE_TYPES,
  normalizeLeaveType,
  type CanonicalLeaveType,
} from '@hrms/shared';
import { countLeaveWorkingDays } from '@hrms/shared-utils';
import { PrismaService } from '../../../../infrastructure/database/prisma.service';
import { RedisService } from '../../../../infrastructure/cache/redis.service';
import { NotificationsService } from '../../../notifications/application/services/notifications.service';
import { AuditService } from '../../../../infrastructure/logging/audit.service';
import {
  AuthenticatedUser,
  isManagementRole,
} from '../../../../core/decorators/current-user.decorator';
import {
  formatDateIst,
  formatDateTimeIst,
  isUuid,
  todayIstString,
} from '../../../../shared/utils/response.util';
import { findOverlappingDateInterval } from '../../algorithms/leave-interval.algorithm';

export class CreateLeaveDto {
  @IsString()
  @IsIn([...ALLOWED_LEAVE_TYPE_INPUTS])
  leave_type!: string;

  @IsDateString()
  start_date!: string;

  @IsDateString()
  end_date!: string;

  @IsOptional()
  @IsBoolean()
  is_half_day?: boolean;

  @IsOptional()
  @IsIn([...HALF_DAY_SESSIONS])
  half_day_session?: 'first_half' | 'second_half';

  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  reason!: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  employee_id?: string;
}

export class DecideLeaveDto {
  @IsIn(['approved', 'rejected'])
  status!: 'approved' | 'rejected';
}

export class ListLeavesQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(16)
  page?: string;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  per_page?: string;

  @IsOptional()
  @IsIn(['pending', 'approved', 'rejected', 'cancelled'])
  status?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  employee_id?: string;
}

export class UpdateLeavePolicyDto {
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(365)
  casual?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(365)
  sick?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(365)
  earned?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(365)
  other?: number;
}

@Injectable()
export class LeavesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  async getLeavePolicy(companyId: string) {
    const saved =
      typeof (this.prisma as any).companySetting?.findUnique === 'function'
        ? await (this.prisma as any).companySetting.findUnique({
            where: { companyId_key: { companyId, key: 'leave_policy' } },
          })
        : null;
    const raw =
      saved?.value && typeof saved.value === 'object'
        ? (saved.value as Record<string, any>)
        : {};
    const clampQuota = (v: unknown, fallback: number) => {
      const n = Number(v);
      return Number.isFinite(n) && n >= 0 && n <= 365 ? Math.trunc(n) : fallback;
    };
    return {
      casual: clampQuota(raw.casual, DEFAULT_LEAVE_POLICY_QUOTAS.casual),
      sick: clampQuota(raw.sick, DEFAULT_LEAVE_POLICY_QUOTAS.sick),
      earned: clampQuota(raw.earned, DEFAULT_LEAVE_POLICY_QUOTAS.earned),
      other: clampQuota(raw.other, DEFAULT_LEAVE_POLICY_QUOTAS.other),
    };
  }

  async updateLeavePolicy(user: AuthenticatedUser, dto: UpdateLeavePolicyDto) {
    const current = await this.getLeavePolicy(user.companyId);
    const next = {
      casual: dto.casual !== undefined ? Math.trunc(dto.casual) : current.casual,
      sick: dto.sick !== undefined ? Math.trunc(dto.sick) : current.sick,
      earned: dto.earned !== undefined ? Math.trunc(dto.earned) : current.earned,
      other: dto.other !== undefined ? Math.trunc(dto.other) : current.other,
      updated_at: new Date().toISOString(),
    };

    await this.prisma.companySetting.upsert({
      where: { companyId_key: { companyId: user.companyId, key: 'leave_policy' } },
      create: {
        companyId: user.companyId,
        key: 'leave_policy',
        value: next,
        updatedBy: user.id,
      },
      update: {
        value: next,
        updatedBy: user.id,
      },
    });

    await this.audit.log({
      companyId: user.companyId,
      actorId: user.id,
      actorRole: user.role,
      action: 'leave.policy_update',
      entityType: 'company_settings',
      details: next,
    });

    await this.redis?.invalidateCompanyDashboard(user.companyId);
    return next;
  }

  private async getCompanyHolidaySet(companyId: string): Promise<Set<string>> {
    if (typeof (this.prisma as any).holiday?.findMany !== 'function') {
      return new Set<string>();
    }
    const holidays = await this.prisma.holiday.findMany({
      where: { companyId },
      select: { date: true },
    });
    return new Set(holidays.map((h) => formatDateIst(h.date)));
  }

  private resolveRecordDays(
    l: { startDate: Date; endDate: Date; isHalfDay?: boolean | null; totalDays?: unknown },
    holidaySet: ReadonlySet<string>,
    bypassSaturdayRule: boolean,
  ): { workingDays: number; calendarDays: number } {
    const startStr = formatDateIst(l.startDate);
    const endStr = formatDateIst(l.endDate);
    const { workingDays, calendarDays } = countLeaveWorkingDays(
      startStr,
      endStr,
      holidaySet,
      bypassSaturdayRule,
      Boolean(l.isHalfDay),
    );
    const stored = Number(l.totalDays);
    if (l.totalDays !== undefined && l.totalDays !== null && Number.isFinite(stored) && stored > 0) {
      // Preserve half-day 0.5 or multi-day stored value; fallback for legacy 1-day defaults on multi-day ranges
      if (Boolean(l.isHalfDay) || calendarDays <= 1 || stored !== 1) {
        return { workingDays: stored, calendarDays };
      }
    }
    return { workingDays, calendarDays };
  }

  async getSummary(user: AuthenticatedUser, yearParam?: string) {
    const currentYear = Number(todayIstString().slice(0, 4));
    const parsedYear = Number(yearParam);
    const year =
      Number.isInteger(parsedYear) && parsedYear >= 2020 && parsedYear <= 2100
        ? parsedYear
        : currentYear;
    const yearStart = new Date(`${year}-01-01T00:00:00.000Z`);
    const yearEnd = new Date(`${year}-12-31T00:00:00.000Z`);
    const bypassSaturdayRule = user.companySlug === 'viyana';

    const [policy, holidaySet, yearLeaves] = await Promise.all([
      this.getLeavePolicy(user.companyId),
      this.getCompanyHolidaySet(user.companyId),
      this.prisma.leave.findMany({
        where: {
          companyId: user.companyId,
          employeeId: user.id,
          status: { in: ['approved', 'pending'] },
          startDate: { lte: yearEnd },
          endDate: { gte: yearStart },
        },
        select: {
          leaveType: true,
          startDate: true,
          endDate: true,
          isHalfDay: true,
          totalDays: true,
          status: true,
        },
      }),
    ]);

    const usage: Record<CanonicalLeaveType, { used: number; pending: number }> = {
      casual: { used: 0, pending: 0 },
      sick: { used: 0, pending: 0 },
      earned: { used: 0, pending: 0 },
      unpaid: { used: 0, pending: 0 },
      other: { used: 0, pending: 0 },
    };

    for (const lv of yearLeaves) {
      const canonical = normalizeLeaveType(lv.leaveType) ?? 'other';
      const { workingDays } = this.resolveRecordDays(lv, holidaySet, bypassSaturdayRule);
      if (lv.status === 'approved') {
        usage[canonical].used = Number((usage[canonical].used + workingDays).toFixed(1));
      } else if (lv.status === 'pending') {
        usage[canonical].pending = Number((usage[canonical].pending + workingDays).toFixed(1));
      }
    }

    const balances = [
      ...QUOTA_LEAVE_TYPES.map((type) => {
        const quota = policy[type];
        const used = usage[type].used;
        const pending = usage[type].pending;
        return {
          leave_type: type,
          label: LEAVE_TYPE_LABELS[type],
          quota,
          used,
          pending,
          remaining: Math.max(0, Number((quota - used - pending).toFixed(1))),
          unlimited: false,
        };
      }),
      {
        leave_type: 'unpaid' as const,
        label: LEAVE_TYPE_LABELS.unpaid,
        quota: null,
        used: usage.unpaid.used,
        pending: usage.unpaid.pending,
        remaining: null,
        unlimited: true,
      },
    ];

    return {
      year,
      policy,
      balances,
      holiday_dates: Array.from(holidaySet).sort(),
      bypass_saturday_rule: bypassSaturdayRule,
    };
  }

  async list(
    user: AuthenticatedUser,
    query: { page?: string; per_page?: string; status?: string; employee_id?: string },
  ) {
    const rawPage = Number(query.page);
    const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
    const rawPerPage = Number(query.per_page);
    const perPage = Number.isInteger(rawPerPage) ? Math.min(100, Math.max(10, rawPerPage)) : 50;
    const skip = (page - 1) * perPage;
    const bypassSaturdayRule = user.companySlug === 'viyana';

    const where: any = { companyId: user.companyId };
    if (isManagementRole(user.role)) {
      if (query.status) where.status = query.status;
      if (query.employee_id?.trim()) {
        const eid = query.employee_id.trim();
        if (isUuid(eid)) {
          where.employeeId = eid;
        } else {
          const legacyEmp = await this.prisma.employee.findFirst({
            where: { companyId: user.companyId, legacyMongoId: eid },
            select: { id: true },
          });
          if (!legacyEmp) {
            return { leaves: [], pagination: { page, total: 0, per_page: perPage } };
          }
          where.employeeId = legacyEmp.id;
        }
      }
    } else {
      where.employeeId = user.id;
    }

    const [total, rows, holidaySet] = await Promise.all([
      this.prisma.leave.count({ where }),
      this.prisma.leave.findMany({
        where,
        include: isManagementRole(user.role)
          ? {
              employee: {
                select: {
                  name: true,
                  employeeCode: true,
                  branch: true,
                  department: true,
                  profileImage: true,
                },
              },
            }
          : undefined,
        orderBy: { createdAt: 'desc' },
        skip,
        take: perPage,
      }),
      this.getCompanyHolidaySet(user.companyId),
    ]);

    const leaves = rows.map((l: any) => {
      const canonical = normalizeLeaveType(l.leaveType) ?? l.leaveType;
      const { workingDays, calendarDays } = this.resolveRecordDays(
        l,
        holidaySet,
        bypassSaturdayRule,
      );
      return {
        id: l.id,
        employee_id: l.employeeId,
        leave_type: canonical,
        leave_type_label:
          LEAVE_TYPE_LABELS[canonical as CanonicalLeaveType] || l.leaveType,
        start_date: formatDateIst(l.startDate),
        end_date: formatDateIst(l.endDate),
        is_half_day: Boolean(l.isHalfDay),
        half_day_session: l.halfDaySession ?? null,
        working_days: workingDays,
        calendar_days: calendarDays,
        reason: l.reason,
        status: l.status,
        decided_at: l.decidedAt ? formatDateTimeIst(l.decidedAt) : null,
        created_at: formatDateTimeIst(l.createdAt),
        ...(isManagementRole(user.role)
          ? {
              employee_name: l.employee?.name ?? 'Unknown',
              employee_code: l.employee?.employeeCode ?? '',
              branch: l.employee?.branch ?? '',
              department: l.employee?.department ?? '',
              profile_image: l.employee?.profileImage
                ? `employees/${l.employeeId}/avatar`
                : null,
            }
          : {}),
      };
    });

    return {
      leaves,
      pagination: { page, total, per_page: perPage },
    };
  }

  async create(user: AuthenticatedUser, dto: CreateLeaveDto) {
    const canonicalType = normalizeLeaveType(dto.leave_type);
    if (!canonicalType) {
      throw new BadRequestException(
        'Invalid leave_type. Allowed: casual, sick, earned, unpaid (lop), other.',
      );
    }

    let empId = user.id;
    if (isManagementRole(user.role) && dto.employee_id) {
      const target = await this.prisma.employee.findFirst({
        where: isUuid(dto.employee_id)
          ? { id: dto.employee_id, companyId: user.companyId }
          : { companyId: user.companyId, legacyMongoId: dto.employee_id },
        select: { id: true },
      });
      if (!target) throw new NotFoundException('Employee not found.');
      empId = target.id;
    }

    const startStr = dto.start_date.slice(0, 10);
    const endStr = dto.end_date.slice(0, 10);
    const startDate = new Date(`${startStr}T00:00:00.000Z`);
    const endDate = new Date(`${endStr}T00:00:00.000Z`);
    if (
      Number.isNaN(startDate.getTime()) ||
      Number.isNaN(endDate.getTime()) ||
      startDate.toISOString().slice(0, 10) !== startStr ||
      endDate.toISOString().slice(0, 10) !== endStr
    ) {
      throw new BadRequestException('Invalid calendar date.');
    }
    if (endDate < startDate) {
      throw new BadRequestException('End date cannot be before start date.');
    }
    if (endDate.getTime() - startDate.getTime() > 90 * 86400000) {
      throw new BadRequestException('Leave request duration cannot exceed 90 days.');
    }

    const isHalfDay = Boolean(dto.is_half_day);
    if (isHalfDay && startStr !== endStr) {
      throw new BadRequestException(
        'Half-day leave must start and end on the same date.',
      );
    }
    const halfDaySession = isHalfDay ? dto.half_day_session || 'first_half' : null;
    const bypassSaturdayRule = user.companySlug === 'viyana';

    const [holidaySet, policy] = await Promise.all([
      this.getCompanyHolidaySet(user.companyId),
      this.getLeavePolicy(user.companyId),
    ]);

    const { workingDays } = countLeaveWorkingDays(
      startStr,
      endStr,
      holidaySet,
      bypassSaturdayRule,
      isHalfDay,
    );
    if (workingDays <= 0) {
      throw new BadRequestException(
        'Selected date range contains no working days (only weekends or company holidays).',
      );
    }

    const reqYear = Number(startStr.slice(0, 4));
    const yearStart = new Date(`${reqYear}-01-01T00:00:00.000Z`);
    const yearEnd = new Date(`${reqYear}-12-31T00:00:00.000Z`);

    const created = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`leave:${user.companyId}:${empId}`}))`;

      const [existingLeaves, overlappingWfh, existingAttendance] = await Promise.all([
        tx.leave.findMany({
          where: {
            companyId: user.companyId,
            employeeId: empId,
            status: { in: ['pending', 'approved'] },
          },
          select: {
            leaveType: true,
            startDate: true,
            endDate: true,
            isHalfDay: true,
            totalDays: true,
            status: true,
          },
        }),
        tx.wfhRequest.findMany({
          where: {
            companyId: user.companyId,
            employeeId: empId,
            status: { in: ['pending', 'approved'] },
            startDate: { lte: endDate },
            endDate: { gte: startDate },
          },
          select: { startDate: true, endDate: true, status: true },
        }),
        !isHalfDay
          ? tx.attendanceRecord.findFirst({
              where: {
                companyId: user.companyId,
                employeeId: empId,
                date: { gte: startDate, lte: endDate },
                checkIn: { not: null },
                status: { not: 'absent' },
              },
              select: { date: true, checkIn: true },
            })
          : Promise.resolve(null),
      ]);

      const pendingCount = existingLeaves.filter((l) => l.status === 'pending').length;
      if (pendingCount >= 10) {
        throw new BadRequestException('You already have too many pending leave requests.');
      }

      const leaveConflict = findOverlappingDateInterval(
        { startDate: startStr, endDate: endStr },
        existingLeaves.map((l) => ({
          startDate: formatDateIst(l.startDate),
          endDate: formatDateIst(l.endDate),
        })),
      );
      if (leaveConflict) {
        throw new BadRequestException(
          `Leave dates overlap with an existing request (${leaveConflict.startDate} to ${leaveConflict.endDate}).`,
        );
      }

      const wfhConflict = findOverlappingDateInterval(
        { startDate: startStr, endDate: endStr },
        overlappingWfh.map((w) => ({
          startDate: formatDateIst(w.startDate),
          endDate: formatDateIst(w.endDate),
        })),
      );
      if (wfhConflict) {
        throw new BadRequestException(
          `Leave dates overlap with an existing WFH request (${wfhConflict.startDate} to ${wfhConflict.endDate}). Cancel or avoid overlapping WFH dates.`,
        );
      }

      if (existingAttendance) {
        throw new BadRequestException(
          `Attendance check-in is already recorded on ${formatDateIst(existingAttendance.date)}. Contact HR if you need an attendance adjustment instead.`,
        );
      }

      if (canonicalType !== 'unpaid') {
        const quota = policy[canonicalType];
        let usedOrPending = 0;
        for (const lv of existingLeaves) {
          if ((normalizeLeaveType(lv.leaveType) ?? 'other') !== canonicalType) continue;
          if (lv.startDate > yearEnd || lv.endDate < yearStart) continue;
          usedOrPending += this.resolveRecordDays(lv, holidaySet, bypassSaturdayRule).workingDays;
        }
        const remaining = Math.max(0, Number((quota - usedOrPending).toFixed(1)));
        if (workingDays > remaining) {
          throw new BadRequestException(
            `Insufficient ${LEAVE_TYPE_LABELS[canonicalType]} balance (${remaining} day${remaining === 1 ? '' : 's'} remaining, ${workingDays} requested). Choose Unpaid / LOP or reduce your dates.`,
          );
        }
      }

      return tx.leave.create({
        data: {
          companyId: user.companyId,
          employeeId: empId,
          leaveType: canonicalType,
          startDate,
          endDate,
          isHalfDay,
          halfDaySession,
          totalDays: workingDays,
          reason: dto.reason.trim(),
          status: 'pending',
        },
      });
    });

    const [msg, speak] = await this.notifications.cleanHrEmployeeMessage(
      user.companyId,
      empId,
      'has requested leave',
    );
    const leaveLabel = LEAVE_TYPE_LABELS[canonicalType];
    const range = startStr === endStr ? startStr : `${startStr} to ${endStr}`;
    const halfTag = isHalfDay
      ? `, Half Day (${halfDaySession === 'second_half' ? '2nd Half' : '1st Half'})`
      : '';

    await this.notifications.notifyHr(
      user.companyId,
      'New Leave Request',
      `${msg} (${leaveLabel}, ${range}${halfTag}).`,
      'info',
      {
        eventId: `leave_request:${created.id}:created`,
        eventType: 'leave_request.created',
        sourceEmployeeId: empId,
        sourceRequestId: created.id,
        speakText: speak,
        visual_reason: dto.reason.trim(),
        leave_type: canonicalType,
        leave_start: startStr,
        leave_end: endStr,
        is_half_day: isHalfDay,
        working_days: workingDays,
      },
    );

    await this.redis?.invalidateCompanyDashboard(user.companyId);
    return {
      id: created.id,
      leave_type: canonicalType,
      is_half_day: isHalfDay,
      half_day_session: halfDaySession,
      working_days: workingDays,
    };
  }

  async cancel(user: AuthenticatedUser, id: string) {
    const leave = await this.prisma.leave.findFirst({
      where: isUuid(id)
        ? { id, companyId: user.companyId }
        : { companyId: user.companyId, legacyMongoId: id },
    });
    if (!leave) {
      throw new NotFoundException('Leave request not found.');
    }
    if (!isManagementRole(user.role) && leave.employeeId !== user.id) {
      throw new ForbiddenException('You can only cancel your own leave requests.');
    }
    if (leave.status === 'cancelled') {
      return { already: true, status: 'cancelled' };
    }
    if (leave.status !== 'pending') {
      throw new ConflictException(
        `Only pending leave requests can be cancelled (current status: ${leave.status}).`,
      );
    }

    const updated = await this.prisma.leave.updateMany({
      where: { id: leave.id, companyId: user.companyId, status: 'pending' },
      data: {
        status: 'cancelled',
        decidedBy: user.id,
        decidedAt: new Date(),
      },
    });
    if (updated.count === 0) {
      throw new ConflictException('Leave request is no longer pending.');
    }

    const startStr = formatDateIst(leave.startDate);
    const endStr = formatDateIst(leave.endDate);
    await this.audit.log({
      companyId: user.companyId,
      actorId: user.id,
      actorRole: user.role,
      action: 'leave.cancelled',
      entityType: 'leave',
      entityId: leave.id,
      details: { employee_id: leave.employeeId, start_date: startStr, end_date: endStr },
    });

    await this.redis?.invalidateCompanyDashboard(user.companyId);
    return { already: false, status: 'cancelled' };
  }

  async decide(user: AuthenticatedUser, id: string, dto: DecideLeaveDto) {
    const leave = await this.prisma.leave.findFirst({
      where: isUuid(id)
        ? { id, companyId: user.companyId }
        : { companyId: user.companyId, legacyMongoId: id },
    });
    if (!leave) throw new NotFoundException('Leave request not found.');
    if (leave.status === dto.status) {
      return { already: true, status: dto.status };
    }
    if (leave.status !== 'pending') {
      throw new ConflictException(
        `Only pending leave requests can be decided (current status: ${leave.status}).`,
      );
    }

    const startStr = formatDateIst(leave.startDate);
    const endStr = formatDateIst(leave.endDate);

    const claimed = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`leave:${user.companyId}:${leave.employeeId}`}))`;
      if (dto.status === 'approved') {
        const [otherApproved, approvedWfhs] = await Promise.all([
          tx.leave.findMany({
            where: {
              companyId: user.companyId,
              employeeId: leave.employeeId,
              status: 'approved',
              id: { not: leave.id },
            },
            select: { startDate: true, endDate: true },
          }),
          tx.wfhRequest.findMany({
            where: {
              companyId: user.companyId,
              employeeId: leave.employeeId,
              status: 'approved',
              startDate: { lte: leave.endDate },
              endDate: { gte: leave.startDate },
            },
            select: { startDate: true, endDate: true },
          }),
        ]);

        const conflict = findOverlappingDateInterval(
          { startDate: startStr, endDate: endStr },
          otherApproved.map((l) => ({
            startDate: formatDateIst(l.startDate),
            endDate: formatDateIst(l.endDate),
          })),
        );
        if (conflict) {
          throw new ConflictException(
            `Cannot approve: overlaps with existing approved leave (${conflict.startDate} to ${conflict.endDate}).`,
          );
        }

        const wfhConflict = findOverlappingDateInterval(
          { startDate: startStr, endDate: endStr },
          approvedWfhs.map((w) => ({
            startDate: formatDateIst(w.startDate),
            endDate: formatDateIst(w.endDate),
          })),
        );
        if (wfhConflict) {
          throw new ConflictException(
            `Cannot approve: overlaps with approved WFH (${wfhConflict.startDate} to ${wfhConflict.endDate}).`,
          );
        }
      }

      return tx.leave.updateMany({
        where: { id: leave.id, companyId: user.companyId, status: 'pending' },
        data: { status: dto.status, decidedBy: user.id, decidedAt: new Date() },
      });
    });

    if (claimed.count === 0) {
      throw new ConflictException('Leave request is no longer pending.');
    }

    const range = startStr === endStr ? startStr : `${startStr} to ${endStr}`;
    const verb = dto.status === 'approved' ? 'approved' : 'rejected';
    const canonical = normalizeLeaveType(leave.leaveType) ?? leave.leaveType;
    const leaveLabel =
      LEAVE_TYPE_LABELS[canonical as CanonicalLeaveType] ||
      leave.leaveType.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

    await this.notifications.notifyEmployee(
      user.companyId,
      leave.employeeId,
      `Leave ${verb.charAt(0).toUpperCase() + verb.slice(1)}`,
      `Your ${leaveLabel} request for ${range} has been ${verb}.`,
      dto.status === 'approved' ? 'success' : 'error',
      {
        eventId: `leave_request:${leave.id}:${dto.status}:${leave.employeeId}`,
        eventType: `leave_request.${dto.status}`,
        sourceEmployeeId: leave.employeeId,
        sourceRequestId: leave.id,
        speakText: `Your ${leave.leaveType} leave request for ${range} has been ${verb}.`,
        leave_type: canonical,
        leave_start: startStr,
        leave_end: endStr,
      },
    );

    await this.audit.log({
      companyId: user.companyId,
      actorId: user.id,
      actorRole: user.role,
      action: `leave.${dto.status}`,
      entityType: 'leave',
      entityId: leave.id,
      details: { employee_id: leave.employeeId, start_date: startStr, end_date: endStr },
    });

    await this.redis?.invalidateCompanyDashboard(user.companyId);
    return { already: false, status: dto.status };
  }
}
