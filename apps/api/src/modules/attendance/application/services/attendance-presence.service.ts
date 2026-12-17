import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../../../../infrastructure/database/prisma.service';
import { RedisService } from '../../../../infrastructure/cache/redis.service';
import { NotificationsService } from '../../../notifications/application/services/notifications.service';
import { AuditService } from '../../../../infrastructure/logging/audit.service';
import { AuthenticatedUser } from '../../../../core/decorators/current-user.decorator';
import {
  formatDateTimeIst,
  parseIstDateTime,
  timeIstString,
  todayIstString,
} from '../../../../shared/utils/response.util';
import { AttendanceEngineService } from './attendance-engine.service';

const PRESENCE_PAUSE_REASON = 'Presence Paused: HRMS tab closed or screen locked';

@Injectable()
export class AttendancePresenceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly engine: AttendanceEngineService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  private resolvePauseSeconds(rec: any, today: string, now: Date): number {
    const startDt =
      rec.pausedAt ||
      rec.hrPauseStartedAt ||
      (rec.breakStartTime ? parseIstDateTime(today, rec.breakStartTime) : now);
    return Math.max(0, Math.floor((now.getTime() - new Date(startDt).getTime()) / 1000));
  }

  async hrPauseTimer(user: AuthenticatedUser, employeeId: string, reasonInput?: string) {
    const now = new Date();
    const today = todayIstString(now);
    const todayDate = new Date(`${today}T00:00:00.000Z`);
    const reason = (reasonInput || 'Paused by HR').trim().slice(0, 200);

    const emp = await this.prisma.employee.findFirst({
      where: { id: employeeId, companyId: user.companyId, status: 'active' },
    });
    if (!emp) throw new NotFoundException('Employee not found or inactive.');

    const rec = await this.prisma.attendanceRecord.findFirst({
      where: { companyId: user.companyId, employeeId: emp.id, date: todayDate },
    });
    if (!rec) throw new NotFoundException('Employee has not checked in today.');
    if (rec.checkOut || rec.isCheckedOut) throw new BadRequestException('Employee already checked out.');
    if (rec.isPaused || rec.hrTimerPaused || rec.breakStartTime) {
      throw new BadRequestException('Employee timer is already paused.');
    }

    const trans = this.engine.transitionActivityFields(rec, 'pause', now);

    const [, updated] = await this.prisma.$transaction([
      this.prisma.employee.update({ where: { id: emp.id }, data: { isPaused: true } }),
      this.prisma.attendanceRecord.update({
        where: { id: rec.id },
        data: {
          ...trans,
          breakStartTime: timeIstString(now),
          hrTimerPaused: true,
          hrPauseStartedAt: now,
          hrPauseReason: reason,
          hrPauseBy: user.id,
          hrPauseByName: user.name || 'HR',
          isPaused: true,
          pausedAt: now,
          pausedBy: user.id,
          pauseReason: reason,
          resumedAt: null,
          resumedBy: null,
        },
      }),
    ]);

    await Promise.all([
      this.notifications.notifyEmployee(
        user.companyId,
        emp.id,
        'Timer Paused by HR',
        `Your timer has been paused by HR (${reason}).`,
        'info',
      ),
      this.audit.log({
        companyId: user.companyId,
        actorId: user.id,
        actorRole: user.role,
        action: 'attendance.hr_pause_timer',
        entityType: 'attendance',
        entityId: rec.id,
        details: { employee_id: emp.id, reason },
      }),
      this.redis?.invalidateCompanyDashboard(user.companyId),
    ]);

    const overrideActive = await this.engine.isAutoPauseOverridden(user.companyId, emp.id, today);
    return this.engine.formatAttendanceRecord(updated, user.companySlug, undefined, overrideActive);
  }

  async hrResumeTimer(
    user: AuthenticatedUser,
    employeeId: string,
    overrideAutoPause = false,
  ) {
    const now = new Date();
    const today = todayIstString(now);
    const todayDate = new Date(`${today}T00:00:00.000Z`);

    const emp = await this.prisma.employee.findFirst({
      where: { id: employeeId, companyId: user.companyId },
    });
    if (!emp) throw new NotFoundException('Employee not found.');

    const rec = await this.prisma.attendanceRecord.findFirst({
      where: { companyId: user.companyId, employeeId: emp.id, date: todayDate },
    });
    if (!rec) throw new NotFoundException('Attendance record not found.');
    if (!rec.isPaused && !rec.hrTimerPaused) {
      throw new BadRequestException('Employee timer is not paused.');
    }

    const elapsedSecs = this.resolvePauseSeconds(rec, today, now);
    const isPresence =
      rec.pauseReason === PRESENCE_PAUSE_REASON || rec.pausedBy === 'system';
    const resumeType = ['working', 'meeting'].includes(rec.presenceResumeActivityType || '')
      ? rec.presenceResumeActivityType!
      : 'working';

    const updated = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.attendanceRecord.updateMany({
        where: {
          id: rec.id,
          OR: [{ isPaused: true }, { hrTimerPaused: true }],
        },
        data: {
          breakStartTime: null,
          totalBreakSeconds: (rec.totalBreakSeconds || 0) + elapsedSecs,
          accumulatedBreakSeconds: (rec.accumulatedBreakSeconds || 0) + elapsedSecs,
          hrTimerPaused: false,
          hrPauseStartedAt: null,
          hrPauseReason: null,
          hrPauseBy: null,
          hrPauseByName: null,
          isPaused: false,
          pausedAt: null,
          pausedBy: null,
          pauseReason: null,
          presenceResumeActivityType: null,
          activeActivityType: resumeType,
          lastResumedAt: now,
          resumedAt: now,
          resumedBy: user.id,
          ...(isPresence
            ? {
                presencePauseSeconds: (rec.presencePauseSeconds || 0) + elapsedSecs,
              }
            : {}),
        },
      });
      if (claimed.count === 0) {
        throw new ConflictException('Employee timer has already been resumed.');
      }
      await tx.employee.update({ where: { id: emp.id }, data: { isPaused: false } });
      return tx.attendanceRecord.findUnique({ where: { id: rec.id } });
    });

    if (overrideAutoPause) {
      await this.engine.setAutoPauseOverride(
        user.companyId,
        emp.id,
        true,
        { id: user.id, name: user.name },
        'Resumed and exempted from automatic pause by HR',
        today,
      );
    }

    await Promise.all([
      this.notifications.notifyEmployee(
        user.companyId,
        emp.id,
        'Timer Resumed by HR',
        overrideAutoPause
          ? 'Your work timer has been resumed by HR, and automatic pausing is disabled for you today.'
          : 'Your work timer has been resumed by HR.',
        'success',
      ),
      this.audit.log({
        companyId: user.companyId,
        actorId: user.id,
        actorRole: user.role,
        action: 'attendance.hr_resume_timer',
        entityType: 'attendance',
        entityId: rec.id,
        details: { employee_id: emp.id, override_auto_pause: overrideAutoPause, paused_seconds: elapsedSecs },
      }),
      this.redis?.invalidateCompanyDashboard(user.companyId),
    ]);

    const overrideActive =
      overrideAutoPause ||
      (await this.engine.isAutoPauseOverridden(user.companyId, emp.id, today));
    return this.engine.formatAttendanceRecord(updated, user.companySlug, undefined, overrideActive);
  }

  async hrSetAutoPauseOverride(
    user: AuthenticatedUser,
    employeeId: string,
    exempt: boolean,
    reasonInput?: string,
  ) {
    const now = new Date();
    const today = todayIstString(now);
    const todayDate = new Date(`${today}T00:00:00.000Z`);
    const reason = (reasonInput || (exempt ? 'Manual override by HR' : 'Auto-pause restored by HR'))
      .trim()
      .slice(0, 200);

    const emp = await this.prisma.employee.findFirst({
      where: { id: employeeId, companyId: user.companyId, status: { not: 'inactive' } },
      select: { id: true, name: true },
    });
    if (!emp) throw new NotFoundException('Employee not found.');

    const result = await this.engine.setAutoPauseOverride(
      user.companyId,
      emp.id,
      exempt,
      { id: user.id, name: user.name },
      reason,
      today,
    );

    let autoResumed = false;
    if (exempt) {
      const rec = await this.prisma.attendanceRecord.findFirst({
        where: { companyId: user.companyId, employeeId: emp.id, date: todayDate },
      });
      if (
        rec &&
        !rec.checkOut &&
        !rec.isCheckedOut &&
        rec.isPaused &&
        rec.pausedBy === 'system'
      ) {
        const elapsedSecs = this.resolvePauseSeconds(rec, today, now);
        const resumeType = ['working', 'meeting'].includes(rec.presenceResumeActivityType || '')
          ? rec.presenceResumeActivityType!
          : 'working';
        await this.prisma.$transaction(async (tx) => {
          const claimed = await tx.attendanceRecord.updateMany({
            where: {
              id: rec.id,
              isPaused: true,
              pausedBy: 'system',
            },
            data: {
              breakStartTime: null,
              totalBreakSeconds: (rec.totalBreakSeconds || 0) + elapsedSecs,
              accumulatedBreakSeconds: (rec.accumulatedBreakSeconds || 0) + elapsedSecs,
              presencePauseSeconds: (rec.presencePauseSeconds || 0) + elapsedSecs,
              hrTimerPaused: false,
              hrPauseStartedAt: null,
              hrPauseReason: null,
              hrPauseBy: null,
              hrPauseByName: null,
              isPaused: false,
              pausedAt: null,
              pausedBy: null,
              pauseReason: null,
              presenceResumeActivityType: null,
              activeActivityType: resumeType,
              lastResumedAt: now,
              resumedAt: now,
              resumedBy: user.id,
            },
          });
          if (claimed.count > 0) {
            autoResumed = true;
            await tx.employee.update({ where: { id: emp.id }, data: { isPaused: false } });
          }
        });
      }
    }

    await Promise.all([
      this.notifications.notifyEmployee(
        user.companyId,
        emp.id,
        exempt ? 'Auto-Pause Overridden by HR' : 'Auto-Pause Restored by HR',
        exempt
          ? autoResumed
            ? 'HR overrode automatic timer pausing for today and resumed your timer.'
            : 'HR overrode automatic timer pausing for your account today.'
          : 'HR restored automatic presence timer pausing for your account.',
        exempt ? 'success' : 'info',
      ),
      this.audit.log({
        companyId: user.companyId,
        actorId: user.id,
        actorRole: user.role,
        action: 'attendance.hr_auto_pause_override',
        entityType: 'attendance',
        entityId: emp.id,
        details: { employee_id: emp.id, exempt, auto_resumed: autoResumed, reason },
      }),
      this.redis?.invalidateCompanyDashboard(user.companyId),
    ]);

    return {
      ...result,
      auto_resumed: autoResumed,
    };
  }

  async presencePause(user: AuthenticatedUser) {
    if (user.companySlug === 'viyana') {
      throw new ConflictException('Automatic presence pause is not enabled for this company.');
    }
    const now = new Date();
    const today = todayIstString(now);
    const todayDate = new Date(`${today}T00:00:00.000Z`);

    const [settings, isOverridden] = await Promise.all([
      this.engine.getAttendanceSettings(user.companyId),
      this.engine.isAutoPauseOverridden(user.companyId, user.id, today),
    ]);
    if (settings.auto_presence_pause_enabled === false) {
      return {
        data: { is_paused: false, skipped: true, reason: 'disabled_by_policy' },
        message: 'Automatic presence pause is disabled by HR.',
      };
    }
    if (isOverridden) {
      return {
        data: { is_paused: false, skipped: true, auto_pause_overridden: true },
        message: 'Automatic presence pause is overridden by HR for today.',
      };
    }

    const rec = await this.prisma.attendanceRecord.findFirst({
      where: { companyId: user.companyId, employeeId: user.id, date: todayDate },
    });
    if (!rec || rec.checkOut || rec.isCheckedOut) {
      throw new ConflictException('No active work session.');
    }
    if (rec.isPaused || rec.hrTimerPaused) {
      return { data: rec, message: 'Timer is already paused.' };
    }
    if (['break', 'lunch'].includes(rec.activeActivityType)) {
      return { data: rec, message: 'An existing break is already pausing the timer.' };
    }

    const trans = this.engine.transitionActivityFields(rec, 'pause', now);
    const resumeAct = ['working', 'meeting'].includes(rec.activeActivityType)
      ? rec.activeActivityType
      : 'working';

    const claimed = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.attendanceRecord.updateMany({
        where: {
          id: rec.id,
          isPaused: false,
          hrTimerPaused: false,
          isCheckedOut: false,
          activeActivityType: { notIn: ['break', 'lunch'] },
        },
        data: {
          ...trans,
          isPaused: true,
          hrTimerPaused: true,
          hrPauseStartedAt: now,
          hrPauseReason: PRESENCE_PAUSE_REASON,
          hrPauseBy: 'system',
          hrPauseByName: 'Presence monitor',
          breakStartTime: timeIstString(now),
          pausedAt: now,
          pausedBy: 'system',
          pauseReason: PRESENCE_PAUSE_REASON,
          presenceResumeActivityType: resumeAct,
        },
      });
      if (updated.count > 0) {
        await tx.employee.update({ where: { id: user.id }, data: { isPaused: true } });
      }
      return updated.count;
    });

    if (claimed === 0) {
      return { data: rec, message: 'Timer is already paused.' };
    }

    const [hrMsg, hrSpeak] = await this.notifications.cleanHrEmployeeMessage(
      user.companyId,
      user.id,
      'work timer was auto-paused (HRMS tab inactive or screen locked)',
    );

    await Promise.all([
      this.notifications.notifyHr(
        user.companyId,
        'Work Timer Auto-Paused',
        hrMsg,
        'warning',
        {
          eventId: `presence_pause:${user.id}:${today}:${now.getTime()}`,
          eventType: 'presence_timer_paused',
          sourceEmployeeId: user.id,
          speakText: hrSpeak,
        },
      ),
      this.audit.log({
        companyId: user.companyId,
        actorId: user.id,
        actorRole: user.role,
        action: 'attendance.presence_pause',
        entityType: 'attendance',
        entityId: rec.id,
        details: { reason: PRESENCE_PAUSE_REASON },
      }),
      this.redis?.invalidateCompanyDashboard(user.companyId),
    ]);

    return {
      data: {
        is_paused: true,
        pause_reason: PRESENCE_PAUSE_REASON,
        paused_at: formatDateTimeIst(now),
      },
      message: 'Work timer paused while the screen or HRMS tab is inactive.',
    };
  }

  async presenceResume(user: AuthenticatedUser) {
    if (user.companySlug === 'viyana') {
      throw new ConflictException('Automatic presence pause is not enabled for this company.');
    }
    const now = new Date();
    const today = todayIstString(now);
    const todayDate = new Date(`${today}T00:00:00.000Z`);

    const rec = await this.prisma.attendanceRecord.findFirst({
      where: { companyId: user.companyId, employeeId: user.id, date: todayDate },
    });
    if (!rec || rec.checkOut || rec.isCheckedOut) {
      throw new ConflictException('No active work session.');
    }
    if (
      !rec.isPaused ||
      rec.pauseReason !== PRESENCE_PAUSE_REASON ||
      rec.pausedBy !== 'system'
    ) {
      throw new ConflictException('Timer is not paused by the presence monitor.');
    }

    const pauseSeconds = this.resolvePauseSeconds(rec, today, now);
    const resumeType = ['working', 'meeting'].includes(rec.presenceResumeActivityType || '')
      ? rec.presenceResumeActivityType!
      : 'working';

    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.attendanceRecord.updateMany({
        where: {
          id: rec.id,
          isPaused: true,
          pausedBy: 'system',
          pauseReason: PRESENCE_PAUSE_REASON,
        },
        data: {
          activeActivityType: resumeType,
          isPaused: false,
          hrTimerPaused: false,
          hrPauseStartedAt: null,
          hrPauseReason: null,
          hrPauseBy: null,
          hrPauseByName: null,
          breakStartTime: null,
          pausedAt: null,
          pausedBy: null,
          pauseReason: null,
          lastResumedAt: now,
          resumedAt: now,
          resumedBy: user.id,
          totalBreakSeconds: (rec.totalBreakSeconds || 0) + pauseSeconds,
          accumulatedBreakSeconds: (rec.accumulatedBreakSeconds || 0) + pauseSeconds,
          presencePauseSeconds: (rec.presencePauseSeconds || 0) + pauseSeconds,
          presenceResumeActivityType: null,
        },
      });
      if (claimed.count === 0) {
        throw new ConflictException('Timer has already been resumed.');
      }
      await tx.employee.update({ where: { id: user.id }, data: { isPaused: false } });
    });

    const [hrMsg, hrSpeak] = await this.notifications.cleanHrEmployeeMessage(
      user.companyId,
      user.id,
      `work timer resumed after ${Math.max(1, Math.round(pauseSeconds / 60))}m auto-pause`,
    );

    await Promise.all([
      this.notifications.notifyHr(
        user.companyId,
        'Work Timer Auto-Resumed',
        hrMsg,
        'info',
        {
          eventId: `presence_resume:${user.id}:${today}:${now.getTime()}`,
          eventType: 'presence_timer_resumed',
          sourceEmployeeId: user.id,
          speakText: hrSpeak,
        },
      ),
      this.audit.log({
        companyId: user.companyId,
        actorId: user.id,
        actorRole: user.role,
        action: 'attendance.presence_resume',
        entityType: 'attendance',
        entityId: rec.id,
        details: { pause_seconds: pauseSeconds },
      }),
      this.redis?.invalidateCompanyDashboard(user.companyId),
    ]);

    return {
      is_paused: false,
      presence_pause_seconds: pauseSeconds,
      resumed_at: formatDateTimeIst(now),
    };
  }
}
