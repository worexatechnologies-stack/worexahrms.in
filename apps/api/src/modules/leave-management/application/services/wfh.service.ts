import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { IsDateString, IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { countLeaveWorkingDays } from '@hrms/shared-utils';
import { PrismaService } from '../../../../infrastructure/database/prisma.service';
import { RedisService } from '../../../../infrastructure/cache/redis.service';
import { NotificationsService } from '../../../notifications/application/services/notifications.service';
import { AuditService } from '../../../../infrastructure/logging/audit.service';
import { AttendanceEngineService } from '../../../attendance/application/services/attendance-engine.service';
import { AuthenticatedUser, isManagementRole } from '../../../../core/decorators/current-user.decorator';
import {
  formatDateIst,
  formatDateTimeIst,
  isUuid,
  parseIstDateTime,
  timeIstString,
  todayIstString,
} from '../../../../shared/utils/response.util';
import { findOverlappingDateInterval } from '../../algorithms/leave-interval.algorithm';

export class CreateWfhDto {
  @IsDateString()
  start_date!: string;

  @IsDateString()
  end_date!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  reason!: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  employee_id?: string;
}

export class DecideWfhDto {
  @IsIn(['approved', 'rejected'])
  status!: 'approved' | 'rejected';
}

export class SubmitWfhStatusDto {
  @IsIn(['active', 'away', 'meeting', 'break', 'sleep', 'offline'])
  @MaxLength(40)
  status!: string;

  @IsString()
  @MaxLength(200)
  custom_status!: string;
}

export class ForceStopWfhDto {
  @IsString()
  @MinLength(1)
  employee_id!: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}

export class RequestSleepModeDto {
  @IsString()
  @MinLength(1)
  @MaxLength(300)
  reason!: string;
}

export class DecideSleepModeDto {
  @IsString()
  @MinLength(1)
  employee_id!: string;

  @IsIn(['approved', 'rejected'])
  status!: 'approved' | 'rejected';
}

export class ListWfhQueryDto {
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

@Injectable()
export class WfhService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    @Optional() private readonly redis?: RedisService,
    @Optional() private readonly engine?: AttendanceEngineService,
  ) {}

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

  async list(
    user: AuthenticatedUser,
    query: { page?: string; per_page?: string; status?: string; employee_id?: string },
  ) {
    const rawPage = Number(query.page);
    const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
    const rawPerPage = Number(query.per_page);
    const perPage = Number.isInteger(rawPerPage) ? Math.min(100, Math.max(10, rawPerPage)) : 50;
    const skip = (page - 1) * perPage;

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
            return { wfh_requests: [], pagination: { page, total: 0, per_page: perPage } };
          }
          where.employeeId = legacyEmp.id;
        }
      }
    } else {
      where.employeeId = user.id;
    }

    const [total, rows, holidaySet] = await Promise.all([
      this.prisma.wfhRequest.count({ where }),
      this.prisma.wfhRequest.findMany({
        where,
        include:
          isManagementRole(user.role)
            ? {
                employee: {
                  select: { name: true, employeeCode: true, branch: true },
                },
              }
            : undefined,
        orderBy: { createdAt: 'desc' },
        skip,
        take: perPage,
      }),
      this.getCompanyHolidaySet(user.companyId),
    ]);

    const bypassSaturdayRule = user.companySlug === 'viyana';
    const requests = rows.map((r: any) => {
      const startStr = formatDateIst(r.startDate);
      const endStr = formatDateIst(r.endDate);
      const { workingDays, calendarDays } = countLeaveWorkingDays(
        startStr,
        endStr,
        holidaySet,
        bypassSaturdayRule,
        false,
      );
      return {
        id: r.id,
        employee_id: r.employeeId,
        start_date: startStr,
        end_date: endStr,
        working_days: workingDays,
        calendar_days: calendarDays,
        reason: r.reason,
        status: r.status,
        created_at: formatDateTimeIst(r.createdAt),
        ...(isManagementRole(user.role)
          ? {
              employee_name: r.employee?.name ?? 'Unknown',
              employee_code: r.employee?.employeeCode ?? '',
              branch: r.employee?.branch ?? '',
            }
          : {}),
      };
    });

    return {
      wfh_requests: requests,
      holiday_dates: Array.from(holidaySet).sort(),
      bypass_saturday_rule: bypassSaturdayRule,
      pagination: { page, total, per_page: perPage },
    };
  }

  async create(user: AuthenticatedUser, dto: CreateWfhDto) {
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
    if (endDate < startDate) throw new BadRequestException('End date cannot be before start date.');
    if (endDate.getTime() - startDate.getTime() > 90 * 86400000) {
      throw new BadRequestException('WFH request duration cannot exceed 90 days.');
    }

    const holidaySet = await this.getCompanyHolidaySet(user.companyId);
    const { workingDays } = countLeaveWorkingDays(
      startStr,
      endStr,
      holidaySet,
      user.companySlug === 'viyana',
      false,
    );
    if (workingDays <= 0) {
      throw new BadRequestException(
        'Selected date range contains no working days (only weekends or company holidays).',
      );
    }

    const created = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`wfh:${user.companyId}:${empId}`}))`;
      const existingWfhs = await tx.wfhRequest.findMany({
        where: {
          companyId: user.companyId,
          employeeId: empId,
          status: { in: ['pending', 'approved'] },
        },
        select: { startDate: true, endDate: true, status: true },
      });
      const pendingCount = existingWfhs.filter((w) => w.status === 'pending').length;
      if (pendingCount >= 10) {
        throw new BadRequestException('You already have too many pending WFH requests.');
      }
      const conflict = findOverlappingDateInterval(
        { startDate: startStr, endDate: endStr },
        existingWfhs.map((w) => ({
          startDate: formatDateIst(w.startDate),
          endDate: formatDateIst(w.endDate),
        })),
      );
      if (conflict) {
        throw new BadRequestException(
          `WFH dates overlap with an existing request (${conflict.startDate} to ${conflict.endDate}).`,
        );
      }

      if (typeof (tx as any).leave?.findMany === 'function') {
        const overlappingLeaves = await tx.leave.findMany({
          where: {
            companyId: user.companyId,
            employeeId: empId,
            status: { in: ['pending', 'approved'] },
            startDate: { lte: endDate },
            endDate: { gte: startDate },
          },
          select: { startDate: true, endDate: true },
        });
        const leaveConflict = findOverlappingDateInterval(
          { startDate: startStr, endDate: endStr },
          overlappingLeaves.map((l) => ({
            startDate: formatDateIst(l.startDate),
            endDate: formatDateIst(l.endDate),
          })),
        );
        if (leaveConflict) {
          throw new BadRequestException(
            `WFH dates overlap with an existing leave request (${leaveConflict.startDate} to ${leaveConflict.endDate}).`,
          );
        }
      }

      return tx.wfhRequest.create({
        data: {
          companyId: user.companyId,
          employeeId: empId,
          startDate,
          endDate,
          reason: dto.reason.trim(),
          status: 'pending',
        },
      });
    });

    const [msg, speak] = await this.notifications.cleanHrEmployeeMessage(
      user.companyId,
      empId,
      'has requested work from home',
    );
    await this.notifications.notifyHr(user.companyId, 'WFH Request', msg, 'info', {
      eventId: `wfh_request:${created.id}:created`,
      eventType: 'wfh_request.created',
      sourceEmployeeId: empId,
      sourceRequestId: created.id,
      speakText: speak,
      visual_reason: dto.reason.trim(),
    });

    await this.redis?.invalidateCompanyDashboard(user.companyId);
    return { id: created.id };
  }

  async cancel(user: AuthenticatedUser, id: string) {
    const wfh = await this.prisma.wfhRequest.findFirst({
      where: isUuid(id)
        ? { id, companyId: user.companyId }
        : { companyId: user.companyId, legacyMongoId: id },
    });
    if (!wfh) throw new NotFoundException('Work from home request not found.');
    if (!isManagementRole(user.role) && wfh.employeeId !== user.id) {
      throw new ForbiddenException('You can only cancel your own WFH requests.');
    }
    if (wfh.status === 'cancelled') {
      return { already: true, status: 'cancelled' };
    }
    if (wfh.status !== 'pending') {
      throw new ConflictException(
        `Only pending WFH requests can be cancelled (current status: ${wfh.status}).`,
      );
    }

    const updated = await this.prisma.wfhRequest.updateMany({
      where: { id: wfh.id, companyId: user.companyId, status: 'pending' },
      data: {
        status: 'cancelled',
        decidedBy: user.id,
        decidedAt: new Date(),
      },
    });
    if (updated.count === 0) {
      throw new ConflictException('WFH request is no longer pending.');
    }

    await this.audit.log({
      companyId: user.companyId,
      actorId: user.id,
      actorRole: user.role,
      action: 'wfh.cancelled',
      entityType: 'wfh_request',
      entityId: wfh.id,
      details: {
        employee_id: wfh.employeeId,
        start_date: formatDateIst(wfh.startDate),
        end_date: formatDateIst(wfh.endDate),
      },
    });

    await this.redis?.invalidateCompanyDashboard(user.companyId);
    return { already: false, status: 'cancelled' };
  }

  async decide(user: AuthenticatedUser, id: string, dto: DecideWfhDto) {
    const wfh = await this.prisma.wfhRequest.findFirst({
      where: isUuid(id)
        ? { id, companyId: user.companyId }
        : { companyId: user.companyId, legacyMongoId: id },
    });
    if (!wfh) throw new NotFoundException('Work from home request not found.');
    if (wfh.status === dto.status) return { already: true, status: dto.status };
    if (wfh.status !== 'pending') {
      throw new ConflictException(
        `Only pending WFH requests can be decided (current status: ${wfh.status}).`,
      );
    }

    const decisionResult = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`wfh:${user.companyId}:${wfh.employeeId}`}))`;
      if (dto.status === 'approved') {
        const otherApproved = await tx.wfhRequest.findMany({
          where: {
            companyId: user.companyId,
            employeeId: wfh.employeeId,
            status: 'approved',
            id: { not: wfh.id },
          },
          select: { startDate: true, endDate: true },
        });
        const conflict = findOverlappingDateInterval(
          { startDate: formatDateIst(wfh.startDate), endDate: formatDateIst(wfh.endDate) },
          otherApproved.map((w) => ({
            startDate: formatDateIst(w.startDate),
            endDate: formatDateIst(w.endDate),
          })),
        );
        if (conflict) {
          throw new ConflictException(
            `Cannot approve: overlaps with existing approved WFH (${conflict.startDate} to ${conflict.endDate}).`,
          );
        }
        if (typeof (tx as any).leave?.findMany === 'function') {
          const approvedLeaves = await tx.leave.findMany({
            where: {
              companyId: user.companyId,
              employeeId: wfh.employeeId,
              status: 'approved',
              startDate: { lte: wfh.endDate },
              endDate: { gte: wfh.startDate },
            },
            select: { startDate: true, endDate: true },
          });
          const leaveConflict = findOverlappingDateInterval(
            { startDate: formatDateIst(wfh.startDate), endDate: formatDateIst(wfh.endDate) },
            approvedLeaves.map((l) => ({
              startDate: formatDateIst(l.startDate),
              endDate: formatDateIst(l.endDate),
            })),
          );
          if (leaveConflict) {
            throw new ConflictException(
              `Cannot approve: overlaps with approved leave (${leaveConflict.startDate} to ${leaveConflict.endDate}).`,
            );
          }
        }
      }
      return tx.wfhRequest.updateMany({
        where: { id: wfh.id, companyId: user.companyId, status: 'pending' },
        data: { status: dto.status, decidedBy: user.id, decidedAt: new Date() },
      });
    });
    if (decisionResult.count === 0) {
      throw new ConflictException('WFH request is no longer pending.');
    }

    if (dto.status === 'approved') {
      const today = todayIstString();
      const start = formatDateIst(wfh.startDate);
      const end = formatDateIst(wfh.endDate);
      if (today >= start && today <= end) {
        const todayDate = new Date(`${today}T00:00:00.000Z`);
        await this.prisma.attendanceRecord.updateMany({
          where: { companyId: user.companyId, employeeId: wfh.employeeId, date: todayDate },
          data: { workMode: 'wfh', mode: 'wfh', wfhRequestId: wfh.id },
        });
      }
    }

    const msg = `Your work from home request has been ${dto.status}.`;
    await this.notifications.notifyEmployee(
      user.companyId,
      wfh.employeeId,
      `WFH ${dto.status === 'approved' ? 'Approved' : 'Rejected'}`,
      msg,
      dto.status === 'approved' ? 'success' : 'error',
      {
        eventId: `wfh_request:${wfh.id}:${dto.status}:${wfh.employeeId}`,
        eventType: `wfh_request.${dto.status}`,
        sourceEmployeeId: wfh.employeeId,
        sourceRequestId: wfh.id,
        speakText: msg,
      },
    );

    await this.audit.log({
      companyId: user.companyId,
      actorId: user.id,
      actorRole: user.role,
      action: `wfh.${dto.status}`,
      entityType: 'wfh_request',
      entityId: wfh.id,
    });

    await this.redis?.invalidateCompanyDashboard(user.companyId);
    return { already: false, status: dto.status };
  }

  async submitStatus(user: AuthenticatedUser, dto: SubmitWfhStatusDto) {
    const today = todayIstString();
    const todayDate = new Date(`${today}T00:00:00.000Z`);
    const status = dto.status.trim();

    const [approvedWfh, todayAtt, todayUpdatesCount] = await Promise.all([
      this.prisma.wfhRequest.findFirst({
        where: {
          companyId: user.companyId,
          employeeId: user.id,
          status: 'approved',
          startDate: { lte: todayDate },
          endDate: { gte: todayDate },
        },
        select: { id: true },
      }),
      this.prisma.attendanceRecord.findFirst({
        where: { companyId: user.companyId, employeeId: user.id, date: todayDate },
      }),
      this.prisma.wfhStatusUpdate.count({
        where: { companyId: user.companyId, employeeId: user.id, date: todayDate },
      }),
    ]);

    if (!approvedWfh && (!todayAtt || todayAtt.workMode !== 'wfh')) {
      throw new BadRequestException('WFH status updates require an approved WFH session today.');
    }
    if (todayUpdatesCount >= 200) {
      throw new BadRequestException('Daily WFH status update limit reached.');
    }

    if (
      status === 'active' &&
      todayAtt &&
      todayAtt.isPaused &&
      !todayAtt.hrTimerPaused &&
      !todayAtt.pauseReason?.startsWith('Presence Paused:')
    ) {
      const now = new Date();
      const pauseStartMs = todayAtt.pausedAt ? new Date(todayAtt.pausedAt).getTime() : now.getTime();
      const pauseElapsed = Math.max(0, Math.floor((now.getTime() - pauseStartMs) / 1000));
      await this.prisma.attendanceRecord.updateMany({
        where: {
          id: todayAtt.id,
          companyId: user.companyId,
          isPaused: true,
          hrTimerPaused: false,
        },
        data: {
          isPaused: false,
          pauseReason: null,
          pausedAt: null,
          lastResumedAt: now,
          accumulatedBreakSeconds: (todayAtt.accumulatedBreakSeconds || 0) + pauseElapsed,
          totalBreakSeconds: (todayAtt.totalBreakSeconds || 0) + pauseElapsed,
        },
      });
    }

    const created = await this.prisma.wfhStatusUpdate.create({
      data: {
        companyId: user.companyId,
        employeeId: user.id,
        employeeName: user.name,
        status,
        customStatus: dto.custom_status.trim().slice(0, 200),
        date: todayDate,
      },
    });

    return { id: created.id, resumed: status === 'active' };
  }

  async myStatusToday(user: AuthenticatedUser) {
    const today = todayIstString();
    const todayDate = new Date(`${today}T00:00:00.000Z`);

    const [updates, att, sleepReq] = await Promise.all([
      this.prisma.wfhStatusUpdate.findMany({
        where: { companyId: user.companyId, employeeId: user.id, date: todayDate },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.attendanceRecord.findFirst({
        where: { companyId: user.companyId, employeeId: user.id, date: todayDate },
      }),
      typeof (this.prisma as any).wfhSleepRequest?.findFirst === 'function'
        ? (this.prisma as any).wfhSleepRequest.findFirst({
            where: { companyId: user.companyId, employeeId: user.id, date: todayDate },
            orderBy: { createdAt: 'desc' },
          })
        : Promise.resolve(null),
    ]);

    const timeline = updates.map((u) => ({
      id: u.id,
      employee_id: u.employeeId,
      employee_name: u.employeeName,
      status: u.status,
      custom_status: u.customStatus ?? '',
      date: today,
      created_at: timeIstString(u.createdAt),
    }));

    let latestStatus = timeline[0]?.status ?? 'active';
    let pauseReason: string | null = null;
    if (att?.isPaused) {
      latestStatus = att.pausedBy === 'sleep_request' ? 'sleep' : 'away';
      pauseReason = att.hrPauseReason ?? att.pauseReason ?? 'System Paused';
    }

    return {
      timeline,
      status: latestStatus,
      pause_reason: pauseReason,
      sleep_request: sleepReq
        ? {
            id: sleepReq.id,
            reason: sleepReq.reason,
            status: sleepReq.status,
            created_at: timeIstString(sleepReq.createdAt),
          }
        : null,
    };
  }

  async liveStatus(user: AuthenticatedUser) {
    const today = todayIstString();
    const todayDate = new Date(`${today}T00:00:00.000Z`);

    const activeWfhs = await this.prisma.wfhRequest.findMany({
      where: {
        companyId: user.companyId,
        status: 'approved',
        startDate: { lte: todayDate },
        endDate: { gte: todayDate },
      },
      include: { employee: true },
      take: 500,
    });

    const empIds = activeWfhs.map((w) => w.employeeId);
    const [allUpdates, allAtts, allSleepReqs] = empIds.length
      ? await Promise.all([
          this.prisma.wfhStatusUpdate.findMany({
            where: { companyId: user.companyId, employeeId: { in: empIds }, date: todayDate },
            orderBy: { createdAt: 'asc' },
            take: 5000,
          }),
          this.prisma.attendanceRecord.findMany({
            where: { companyId: user.companyId, employeeId: { in: empIds }, date: todayDate },
          }),
          this.prisma.wfhSleepRequest.findMany({
            where: { companyId: user.companyId, employeeId: { in: empIds }, date: todayDate },
            orderBy: { createdAt: 'desc' },
          }),
        ])
      : [[], [], []];

    const updatesByEmp = new Map<string, typeof allUpdates>();
    for (const u of allUpdates) {
      const arr = updatesByEmp.get(u.employeeId) || [];
      arr.push(u);
      updatesByEmp.set(u.employeeId, arr);
    }
    const attByEmp = new Map(allAtts.map((a) => [a.employeeId, a]));
    const sleepByEmp = new Map<string, (typeof allSleepReqs)[number]>();
    for (const sr of allSleepReqs) {
      if (!sleepByEmp.has(sr.employeeId)) sleepByEmp.set(sr.employeeId, sr);
    }

    const liveStatus: any[] = [];
    for (const wfh of activeWfhs) {
      if (!wfh.employee || String(wfh.employee.status || '').toLowerCase() !== 'active') continue;
      const emp = wfh.employee;
      const updates = (updatesByEmp.get(emp.id) || []).slice(-100);
      const att = attByEmp.get(emp.id) ?? null;
      const sleepReq = sleepByEmp.get(emp.id) ?? null;

      const timeline = updates.map((u) => ({
        id: u.id,
        status: u.status,
        custom_status: u.customStatus ?? '',
        created_at: timeIstString(u.createdAt),
      }));
      const latest = updates[updates.length - 1] ?? null;

      let latestStatus = latest ? latest.status : 'offline';
      let latestCustomStatus = latest ? latest.customStatus ?? '' : 'Not checked-in today';
      let pauseReason = att?.hrPauseReason ?? att?.pauseReason ?? null;

      if (att?.isPaused && (att.pauseReason || '').startsWith('Presence Paused:')) {
        latestStatus = 'away';
        latestCustomStatus = 'Paused · screen locked or HRMS tab inactive';
        pauseReason = att.pauseReason;
      }

      liveStatus.push({
        employee_id: emp.id,
        employee_name: emp.name,
        employee_code: emp.employeeCode,
        branch: emp.branch ?? '',
        wfh_request_id: wfh.id,
        start_date: formatDateIst(wfh.startDate),
        end_date: formatDateIst(wfh.endDate),
        latest_status: latestStatus,
        latest_custom_status: latestCustomStatus,
        last_updated: latest ? timeIstString(latest.createdAt) : null,
        timeline,
        is_checked_in: Boolean(att?.checkIn),
        is_checked_out: Boolean(att?.checkOut),
        timer_paused: Boolean(att?.hrTimerPaused || att?.isPaused),
        check_in_time: att?.checkIn ?? null,
        check_out_time: att?.checkOut ?? null,
        pause_reason: pauseReason,
        sleep_request: sleepReq
          ? {
              id: sleepReq.id,
              reason: sleepReq.reason,
              status: sleepReq.status,
              created_at: timeIstString(sleepReq.createdAt),
            }
          : null,
      });
    }

    return { live_status: liveStatus };
  }

  async forceStop(user: AuthenticatedUser, body: { employee_id: string; reason?: string }) {
    const today = todayIstString();
    const todayDate = new Date(`${today}T00:00:00.000Z`);
    const now = new Date();
    const nowStr = timeIstString(now);
    const reason = (body.reason || 'Stopped by HR').trim().slice(0, 200);

    const emp = await this.prisma.employee.findFirst({
      where: isUuid(body.employee_id)
        ? { id: body.employee_id, companyId: user.companyId }
        : { companyId: user.companyId, legacyMongoId: body.employee_id },
    });
    if (!emp) throw new NotFoundException('Employee not found.');

    let rec: any = await this.prisma.attendanceRecord.findFirst({
      where: { companyId: user.companyId, employeeId: emp.id, date: todayDate },
    });
    if (!rec) throw new NotFoundException('Employee has not checked in today.');
    if (rec.checkOut || rec.isCheckedOut) throw new BadRequestException('Employee already checked out.');

    if (this.engine) {
      rec =
        (await this.engine.syncAutoBreaksForEmployee(
          user.companyId,
          user.companySlug,
          emp.id,
          rec,
        )) ?? rec;
      if (rec.checkOut || rec.isCheckedOut) {
        throw new BadRequestException('Employee already checked out.');
      }
    }

    const activeBreakSess =
      typeof (this.prisma as any).breakSession?.findFirst === 'function'
        ? await (this.prisma as any).breakSession.findFirst({
            where: {
              companyId: user.companyId,
              employeeId: emp.id,
              attendanceId: rec.id,
              status: { in: ['active', 'extended'] },
            },
          })
        : null;

    let extraExtended = 0;
    let lateReturnMins = 0;
    if (activeBreakSess) {
      const startedMs = new Date(activeBreakSess.startedAt).getTime();
      const expectedEndMs = activeBreakSess.expectedEndAt
        ? new Date(activeBreakSess.expectedEndAt).getTime()
        : null;
      const actualSecs = Math.max(0, Math.floor((now.getTime() - startedMs) / 1000));
      const allowedSecs =
        expectedEndMs !== null ? Math.max(0, Math.floor((expectedEndMs - startedMs) / 1000)) : actualSecs;
      extraExtended = Math.max(0, actualSecs - allowedSecs);
      lateReturnMins =
        expectedEndMs !== null && now.getTime() > expectedEndMs
          ? Math.ceil((now.getTime() - expectedEndMs) / 60000)
          : 0;
    }

    let updateData: Record<string, any>;
    if (this.engine) {
      const finalTrans = this.engine.transitionActivityFields(rec, 'CHECKED_OUT', now);
      const finalMerged = {
        ...rec,
        ...finalTrans,
        isCheckedOut: true,
        checkoutAt: now,
        checkOut: nowStr,
        accumulatedExtendedBreakSeconds:
          (rec.accumulatedExtendedBreakSeconds || 0) + extraExtended,
      };
      const live = this.engine.calcLiveDurations(finalMerged, user.companySlug);
      updateData = {
        ...finalTrans,
        checkOut: nowStr,
        checkoutAt: now,
        isCheckedOut: true,
        workedSeconds: live.worked_seconds,
        workingHours: live.working_hours,
        netWorkingHours: live.net_working_hours,
        totalBreakSeconds: live.total_break_seconds,
        overtimeSeconds: live.overtime_seconds,
        overtimeHours: live.overtime_hours,
        accumulatedExtendedBreakSeconds: finalMerged.accumulatedExtendedBreakSeconds,
        breakStartTime: null,
        hrTimerPaused: false,
        isPaused: false,
        hrForceStopped: true,
        hrForceStopReason: reason,
        hrForceStopBy: user.id,
        hrForceStopAt: now,
      };
    } else {
      let totalBreakSecs = rec.totalBreakSeconds ?? 0;
      if (rec.breakStartTime) {
        const [h, m, s] = rec.breakStartTime.split(':').map(Number);
        const breakStart = new Date(
          `${today}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s || 0).padStart(2, '0')}+05:30`,
        );
        totalBreakSecs += Math.max(0, Math.floor((now.getTime() - breakStart.getTime()) / 1000));
      }
      const ciParts = (rec.checkIn || '09:00:00').split(':').map(Number);
      const checkInDt = new Date(
        `${today}T${String(ciParts[0]).padStart(2, '0')}:${String(ciParts[1]).padStart(2, '0')}:${String(ciParts[2] || 0).padStart(2, '0')}+05:30`,
      );
      const netSecs = Math.max(
        0,
        Math.floor((now.getTime() - checkInDt.getTime()) / 1000) - totalBreakSecs,
      );
      const hours = Math.floor(netSecs / 3600);
      const mins = Math.floor((netSecs % 3600) / 60);
      const secs = netSecs % 60;
      const hms = `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
      updateData = {
        checkOut: nowStr,
        checkoutAt: now,
        isCheckedOut: true,
        activeActivityType: 'CHECKED_OUT',
        workingHours: hms,
        netWorkingHours: hms,
        workedSeconds: netSecs,
        totalBreakSeconds: totalBreakSecs,
        breakStartTime: null,
        hrTimerPaused: false,
        isPaused: false,
        hrForceStopped: true,
        hrForceStopReason: reason,
        hrForceStopBy: user.id,
        hrForceStopAt: now,
      };
    }

    await this.prisma.$transaction(async (tx) => {
      if (activeBreakSess && typeof (tx as any).breakSession?.update === 'function') {
        await (tx as any).breakSession.update({
          where: { id: activeBreakSess.id },
          data: {
            endedAt: now,
            lateReturnMinutes: lateReturnMins,
            status: lateReturnMins > 0 ? 'late_return' : 'completed',
          },
        });
      }
      await tx.attendanceRecord.update({
        where: { id: rec.id },
        data: updateData,
      });
      await tx.employee.update({
        where: { id: emp.id },
        data: { isPaused: false },
      });
      await tx.wfhStatusUpdate.create({
        data: {
          companyId: user.companyId,
          employeeId: emp.id,
          employeeName: emp.name,
          status: 'away',
          customStatus: `🛑 WFH Force-Stopped by HR: ${reason}`,
          date: todayDate,
        },
      });
    });

    await this.redis?.invalidateCompanyDashboard(user.companyId);

    const stopId = `${rec.id}_stop_${Date.now()}`;
    await this.notifications.notifyEmployee(
      user.companyId,
      emp.id,
      'WFH Force-Stopped',
      `Your WFH session has been stopped by HR. Reason: ${reason}`,
      'error',
      {
        eventId: `wfh_force_stop_emp:${emp.id}:${stopId}`,
        eventType: 'wfh_force_stop.created',
        sourceEmployeeId: emp.id,
        speakText: 'Your WFH session has been stopped by HR.',
      },
    );

    await this.notifications.notifyHr(
      user.companyId,
      'WFH Force-Stopped',
      `${emp.name}'s WFH session was force-stopped. Reason: ${reason}`,
      'warning',
      {
        eventId: `wfh_force_stop:${emp.id}:${stopId}`,
        eventType: 'wfh_force_stop.created',
        sourceEmployeeId: emp.id,
        speakText: `${emp.name}'s WFH session was force-stopped.`,
      },
    );

    return { employee_name: emp.name };
  }

  async requestSleepMode(user: AuthenticatedUser, reasonInput: string) {
    const reason = (reasonInput || '').trim().slice(0, 300);
    if (!reason) throw new BadRequestException('Reason is required.');

    const today = todayIstString();
    const todayDate = new Date(`${today}T00:00:00.000Z`);
    const now = new Date();
    const nowStr = timeIstString(now);

    const sleepReq = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`sleep:${user.companyId}:${user.id}`}))`;
      const [rec, approvedWfh, existingPending] = await Promise.all([
        tx.attendanceRecord.findFirst({
          where: { companyId: user.companyId, employeeId: user.id, date: todayDate },
        }),
        tx.wfhRequest.findFirst({
          where: {
            companyId: user.companyId,
            employeeId: user.id,
            status: 'approved',
            startDate: { lte: todayDate },
            endDate: { gte: todayDate },
          },
          select: { id: true },
        }),
        tx.wfhSleepRequest.findFirst({
          where: {
            companyId: user.companyId,
            employeeId: user.id,
            date: todayDate,
            status: 'pending',
          },
          select: { id: true },
        }),
      ]);

      if (!rec) throw new BadRequestException('You must check in first before requesting Sleep Mode.');
      if (rec.checkOut || rec.isCheckedOut) {
        throw new BadRequestException('You are already checked out today.');
      }
      if (!approvedWfh && rec.workMode !== 'wfh') {
        throw new BadRequestException('Sleep Mode is only available during an active WFH session.');
      }
      if (existingPending) {
        throw new BadRequestException('You already have a pending Sleep Mode request.');
      }
      if (rec.isPaused || rec.hrTimerPaused || rec.breakStartTime) {
        throw new BadRequestException('Cannot request Sleep Mode while your timer is already paused or on a break.');
      }

      const startAnchor = rec.lastResumedAt
        ? new Date(rec.lastResumedAt).getTime()
        : rec.clockInAt
          ? new Date(rec.clockInAt).getTime()
          : rec.checkIn
            ? parseIstDateTime(today, rec.checkIn).getTime()
            : now.getTime();
      const priorDelta = Math.max(0, Math.floor((now.getTime() - startAnchor) / 1000));
      const priorType = rec.activeActivityType || 'working';
      let work = rec.accumulatedWorkSeconds || 0;
      let meeting = rec.accumulatedMeetingSeconds || 0;
      let wfh = rec.wfhWorkingSeconds || 0;
      let office = rec.officeWorkingSeconds || 0;
      if (priorType === 'working') {
        work += priorDelta;
        if ((rec.workMode || 'office') === 'wfh') wfh += priorDelta;
        else office += priorDelta;
      } else if (priorType === 'meeting') {
        meeting += priorDelta;
        if ((rec.workMode || 'office') === 'wfh') wfh += priorDelta;
        else office += priorDelta;
      }

      await tx.attendanceRecord.update({
        where: { id: rec.id },
        data: {
          accumulatedWorkSeconds: work,
          accumulatedMeetingSeconds: meeting,
          wfhWorkingSeconds: wfh,
          officeWorkingSeconds: office,
          activeActivityType: 'pause',
          lastResumedAt: now,
          breakStartTime: nowStr,
          hrTimerPaused: true,
          hrPauseStartedAt: now,
          hrPauseReason: `Sleep Mode Requested: ${reason}`,
          pausedBy: 'sleep_request',
          pausedAt: now,
          isPaused: true,
        },
      });
      const createdSleepReq = await tx.wfhSleepRequest.create({
        data: {
          companyId: user.companyId,
          employeeId: user.id,
          employeeName: user.name,
          date: todayDate,
          reason,
          status: 'pending',
        },
      });
      await tx.wfhStatusUpdate.create({
        data: {
          companyId: user.companyId,
          employeeId: user.id,
          employeeName: user.name,
          status: 'sleep',
          customStatus: `😴 Sleep Mode Requested: ${reason}`,
          date: todayDate,
        },
      });
      return createdSleepReq;
    });

    await this.notifications.notifyHr(
      user.companyId,
      'Sleep Mode Request',
      `${user.name} requested Sleep Mode: ${reason}`,
      'info',
      {
        eventId: `sleep_mode_req:${sleepReq.id}`,
        eventType: 'sleep_mode.requested',
        sourceEmployeeId: user.id,
        speakText: `${user.name} requested Sleep Mode.`,
      },
    );
    await this.redis?.invalidateCompanyDashboard(user.companyId);

    return { id: sleepReq.id };
  }

  async decideSleepMode(
    user: AuthenticatedUser,
    body: { employee_id: string; status: string },
  ) {
    const decision = String(body.status || '').trim().toLowerCase();
    if (decision !== 'approved' && decision !== 'rejected') {
      throw new BadRequestException('Invalid decision status.');
    }
    const today = todayIstString();
    const todayDate = new Date(`${today}T00:00:00.000Z`);

    const emp = await this.prisma.employee.findFirst({
      where: isUuid(body.employee_id)
        ? { id: body.employee_id, companyId: user.companyId }
        : { companyId: user.companyId, legacyMongoId: body.employee_id },
    });
    if (!emp) throw new NotFoundException('Employee not found.');

    const pending = await this.prisma.wfhSleepRequest.findFirst({
      where: { companyId: user.companyId, employeeId: emp.id, date: todayDate, status: 'pending' },
      orderBy: { createdAt: 'desc' },
    });
    if (!pending) {
      throw new NotFoundException('No pending Sleep Mode request found for this employee today.');
    }
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.wfhSleepRequest.updateMany({
        where: { id: pending.id, companyId: user.companyId, status: 'pending' },
        data: { status: decision, decidedBy: user.id, decidedAt: new Date() },
      });
      if (claimed.count === 0) {
        throw new ConflictException('Sleep mode request has already been decided.');
      }
    });

    if (decision === 'approved') {
      await this.prisma.wfhStatusUpdate.create({
        data: {
          companyId: user.companyId,
          employeeId: emp.id,
          employeeName: emp.name,
          status: 'sleep',
          customStatus: '✅ Sleep Mode Approved by HR',
          date: todayDate,
        },
      });
      await this.notifications.notifyEmployee(
        user.companyId,
        emp.id,
        'Sleep Mode Approved',
        'Your sleep mode request has been approved by HR.',
        'success',
        {
          eventId: `sleep_mode_decided:${pending.id}:approved`,
          eventType: 'sleep_mode.approved',
          sourceEmployeeId: emp.id,
          sourceRequestId: pending.id,
          speakText: 'Your sleep mode request has been approved by HR.',
        },
      );
      await this.redis?.invalidateCompanyDashboard(user.companyId);
      return { message: `Sleep mode approved for ${emp.name}.` };
    }

    const rec = await this.prisma.attendanceRecord.findFirst({
      where: { companyId: user.companyId, employeeId: emp.id, date: todayDate },
    });
    if (rec && rec.pausedBy === 'sleep_request' && !rec.hrPauseBy) {
      const now = new Date();
      const sleepStartMs = rec.pausedAt
        ? new Date(rec.pausedAt).getTime()
        : rec.hrPauseStartedAt
          ? new Date(rec.hrPauseStartedAt).getTime()
          : rec.breakStartTime
            ? parseIstDateTime(today, rec.breakStartTime).getTime()
            : now.getTime();
      const elapsed = Math.max(0, Math.floor((now.getTime() - sleepStartMs) / 1000));
      await this.prisma.attendanceRecord.update({
        where: { id: rec.id },
        data: {
          breakStartTime: null,
          activeActivityType: 'working',
          lastResumedAt: now,
          totalBreakSeconds: (rec.totalBreakSeconds ?? 0) + elapsed,
          accumulatedBreakSeconds: (rec.accumulatedBreakSeconds ?? 0) + elapsed,
          hrTimerPaused: false,
          hrPauseStartedAt: null,
          hrPauseReason: null,
          pausedBy: null,
          pausedAt: null,
          pauseReason: null,
          isPaused: false,
          resumedAt: now,
          resumedBy: user.id,
        },
      });
    }

    await this.prisma.wfhStatusUpdate.create({
      data: {
        companyId: user.companyId,
        employeeId: emp.id,
        employeeName: emp.name,
        status: 'active',
        customStatus: '❌ Sleep Mode Rejected by HR — Timer Resumed',
        date: todayDate,
      },
    });
    await this.notifications.notifyEmployee(
      user.companyId,
      emp.id,
      'Sleep Mode Rejected',
      'Your sleep mode request was rejected. Timer has been resumed.',
      'warning',
      {
        eventId: `sleep_mode_decided:${pending.id}:rejected`,
        eventType: 'sleep_mode.rejected',
        sourceEmployeeId: emp.id,
        sourceRequestId: pending.id,
        speakText: 'Your sleep mode request was rejected. Your timer has resumed.',
      },
    );
    await this.redis?.invalidateCompanyDashboard(user.companyId);
    return { message: `Sleep mode rejected for ${emp.name}. Timer resumed.` };
  }

  async resumeSleepMode(user: AuthenticatedUser) {
    const today = todayIstString();
    const todayDate = new Date(`${today}T00:00:00.000Z`);
    const now = new Date();

    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`sleep:${user.companyId}:${user.id}`}))`;
      const rec = await tx.attendanceRecord.findFirst({
        where: { companyId: user.companyId, employeeId: user.id, date: todayDate },
      });
      if (!rec) {
        throw new NotFoundException('No attendance record found for today.');
      }
      if (rec.checkOut || rec.isCheckedOut) {
        throw new BadRequestException('You have already checked out today.');
      }
      if (rec.hrForceStopped) {
        throw new ForbiddenException('Your WFH session was stopped by HR.');
      }
      if ((!rec.isPaused && !rec.hrTimerPaused) || rec.pausedBy !== 'sleep_request') {
        throw new BadRequestException('No active Sleep Mode pause found to resume.');
      }
      if (rec.hrPauseBy) {
        throw new ForbiddenException('Timer pause was overridden by HR. Please contact HR.');
      }

      const sleepStartMs = rec.pausedAt
        ? new Date(rec.pausedAt).getTime()
        : rec.hrPauseStartedAt
          ? new Date(rec.hrPauseStartedAt).getTime()
          : rec.breakStartTime
            ? parseIstDateTime(today, rec.breakStartTime).getTime()
            : now.getTime();
      const elapsed = Math.max(0, Math.floor((now.getTime() - sleepStartMs) / 1000));

      await tx.attendanceRecord.update({
        where: { id: rec.id },
        data: {
          breakStartTime: null,
          activeActivityType: 'working',
          lastResumedAt: now,
          totalBreakSeconds: (rec.totalBreakSeconds ?? 0) + elapsed,
          accumulatedBreakSeconds: (rec.accumulatedBreakSeconds ?? 0) + elapsed,
          hrTimerPaused: false,
          hrPauseStartedAt: null,
          hrPauseReason: null,
          pausedBy: null,
          pausedAt: null,
          pauseReason: null,
          isPaused: false,
          resumedAt: now,
          resumedBy: user.id,
        },
      });

      let cancelledPending = false;
      if (typeof (tx as any).wfhSleepRequest?.findFirst === 'function') {
        const pendingReq = await (tx as any).wfhSleepRequest.findFirst({
          where: {
            companyId: user.companyId,
            employeeId: user.id,
            date: todayDate,
            status: 'pending',
          },
          orderBy: { createdAt: 'desc' },
        });
        if (pendingReq && typeof (tx as any).wfhSleepRequest?.updateMany === 'function') {
          const cancelled = await (tx as any).wfhSleepRequest.updateMany({
            where: { id: pendingReq.id, companyId: user.companyId, status: 'pending' },
            data: { status: 'cancelled', decidedBy: user.id, decidedAt: now },
          });
          cancelledPending = cancelled.count > 0;
        }
      }

      await tx.wfhStatusUpdate.create({
        data: {
          companyId: user.companyId,
          employeeId: user.id,
          employeeName: user.name,
          status: 'active',
          customStatus: cancelledPending
            ? '🟢 Sleep Mode Cancelled by Employee — Timer Resumed'
            : '🟢 Resumed Work from Sleep Mode',
          date: todayDate,
        },
      });

      return { cancelledPending, elapsed };
    });

    await this.audit.log({
      companyId: user.companyId,
      actorId: user.id,
      actorRole: user.role,
      action: 'wfh.sleep_resumed',
      entityType: 'wfh_sleep_request',
      entityId: user.id,
      details: {
        cancelled_pending: result.cancelledPending,
        pause_seconds: result.elapsed,
      },
    });

    await this.notifications.notifyHr(
      user.companyId,
      'Sleep Mode Resumed',
      `${user.name} resumed work from Sleep Mode.`,
      'info',
      {
        eventId: `sleep_mode_resumed:${user.id}:${Date.now()}`,
        eventType: 'sleep_mode.resumed',
        sourceEmployeeId: user.id,
        speakText: `${user.name} resumed work from Sleep Mode.`,
      },
    );

    await this.redis?.invalidateCompanyDashboard(user.companyId);
    return {
      resumed: true,
      cancelled_pending: result.cancelledPending,
      message: result.cancelledPending
        ? 'Pending sleep request cancelled and work timer resumed.'
        : 'Welcome back! Work timer has resumed.',
    };
  }
}
