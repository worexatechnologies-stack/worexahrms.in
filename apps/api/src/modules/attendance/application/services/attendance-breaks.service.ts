import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ALLOWED_BREAK_MINUTES, DEFAULT_REQUIRED_WORK_SECONDS } from '@hrms/shared';
import { PrismaService } from '../../../../infrastructure/database/prisma.service';
import { RedisService } from '../../../../infrastructure/cache/redis.service';
import { NotificationsService } from '../../../notifications/application/services/notifications.service';
import { AuditService } from '../../../../infrastructure/logging/audit.service';
import { AuthenticatedUser } from '../../../../core/decorators/current-user.decorator';
import {
  formatDateIst,
  formatDateTimeIst,
  formatHmsFromSeconds,
  isUuid,
  padTimeToHms,
  parseIstDateTime,
  timeIstString,
  todayIstString,
} from '../../../../shared/utils/response.util';
import { AttendanceEngineService } from './attendance-engine.service';

@Injectable()
export class AttendanceBreaksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly engine: AttendanceEngineService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    @Optional() private readonly redis?: RedisService,
  ) {}
  async startMeeting(user: AuthenticatedUser) {
    const now = new Date();
    const today = todayIstString(now);
    const todayDate = new Date(`${today}T00:00:00.000Z`);

    const rec = await this.prisma.attendanceRecord.findFirst({
      where: { companyId: user.companyId, employeeId: user.id, date: todayDate },
    });
    if (!rec) throw new BadRequestException('No check-in record found for today.');
    if (rec.isCheckedOut || rec.checkOut) throw new BadRequestException('Already checked out.');
    if (rec.hrForceStopped) {
      throw new ForbiddenException('Your session was stopped by HR. Please contact HR.');
    }
    if ((rec.hrTimerPaused || rec.isPaused) && rec.pausedBy !== 'system') {
      throw new BadRequestException('Your attendance timer is paused by HR.');
    }

    const activeType = rec.activeActivityType || 'working';
    if (activeType !== 'working') {
      throw new BadRequestException(
        `Cannot start a meeting while in state: ${activeType}. Please end your break first.`,
      );
    }

    const trans = this.engine.transitionActivityFields(rec, 'meeting', now);
    const merged = { ...rec, ...trans };
    const live = this.engine.calcLiveDurations(merged, user.companySlug);

    const updated = await this.prisma.attendanceRecord.update({
      where: { id: rec.id },
      data: {
        ...trans,
        totalBreakSeconds: live.total_break_seconds,
        workingHours: live.working_hours,
        workedSeconds: live.worked_seconds,
      },
    });

    await this.notifications.notifyEmployee(
      user.companyId,
      user.id,
      'Meeting Started',
      'Your meeting has started.',
      'success',
      {
        eventId: `meeting_start:${user.id}:${today}:${Date.now()}`,
        eventType: 'meeting.started',
        speakText: 'Your meeting has started.',
      },
    );

    await this.redis?.invalidateCompanyDashboard(user.companyId);
    return this.engine.formatAttendanceRecord(updated, user.companySlug);
  }

  async endMeeting(user: AuthenticatedUser) {
    const now = new Date();
    const today = todayIstString(now);
    const todayDate = new Date(`${today}T00:00:00.000Z`);

    const rec = await this.prisma.attendanceRecord.findFirst({
      where: { companyId: user.companyId, employeeId: user.id, date: todayDate },
    });
    if (!rec) throw new BadRequestException('No check-in record found for today.');
    if (rec.isCheckedOut || rec.checkOut) throw new BadRequestException('Already checked out.');
    if (rec.activeActivityType !== 'meeting') {
      throw new BadRequestException('No active meeting session to end.');
    }

    const trans = this.engine.transitionActivityFields(rec, 'working', now);
    const merged = {
      ...rec,
      ...trans,
      activityPausedByMeeting: null,
      meetingStartDuringBreakAt: null,
    };
    const live = this.engine.calcLiveDurations(merged, user.companySlug);

    const updated = await this.prisma.attendanceRecord.update({
      where: { id: rec.id },
      data: {
        ...trans,
        activityPausedByMeeting: null,
        meetingStartDuringBreakAt: null,
        totalBreakSeconds: live.total_break_seconds,
        workingHours: live.working_hours,
        workedSeconds: live.worked_seconds,
      },
    });

    await this.notifications.notifyEmployee(
      user.companyId,
      user.id,
      'Meeting Ended',
      'Your meeting has ended.',
      'success',
    );

    await this.redis?.invalidateCompanyDashboard(user.companyId);
    return this.engine.formatAttendanceRecord(updated, user.companySlug);
  }

  async startBreak(user: AuthenticatedUser, breakTypeInput = 'lunch') {
    if (user.companySlug === 'viyana') {
      throw new BadRequestException('Breaks are not enabled for Viyana.');
    }
    const breakType = breakTypeInput.trim();
    if (!['lunch', 'evening'].includes(breakType)) {
      throw new BadRequestException('Invalid break type.');
    }

    const now = new Date();
    const today = todayIstString(now);
    const todayDate = new Date(`${today}T00:00:00.000Z`);

    const startTimeStr = breakType === 'lunch' ? '13:30:00' : '16:30:00';
    const windowStart = parseIstDateTime(today, startTimeStr);
    if (now < windowStart) {
      throw new BadRequestException(
        breakType === 'lunch'
          ? 'Lunch break cannot be started before 1:30 PM IST.'
          : 'Evening break cannot be started before 4:30 PM IST.',
      );
    }

    const durationMin = breakType === 'lunch' ? 60 : 30;
    const lateStartMinutes = now > windowStart ? Math.ceil((now.getTime() - windowStart.getTime()) / 60000) : 0;
    const expectedEndAt = new Date(now.getTime() + durationMin * 60 * 1000);

    const saved = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`att:${user.companyId}:${user.id}`}))`;
      const rec = await tx.attendanceRecord.findFirst({
        where: { companyId: user.companyId, employeeId: user.id, date: todayDate },
      });
      if (!rec) throw new BadRequestException('No check-in record found for today.');
      if (rec.isCheckedOut || rec.checkOut) {
        throw new BadRequestException('Already checked out. Cannot start break.');
      }
      if (rec.hrForceStopped) {
        throw new ForbiddenException('Your session was stopped by HR. Please contact HR.');
      }
      if (rec.isPaused || rec.hrTimerPaused) {
        throw new BadRequestException('Cannot start a break while your attendance timer is paused.');
      }
      if ((rec.activeActivityType || 'working') !== 'working') {
        throw new BadRequestException(`Cannot start a break while in state: ${rec.activeActivityType}.`);
      }

      const activeSess = await tx.breakSession.findFirst({
        where: {
          companyId: user.companyId,
          employeeId: user.id,
          attendanceId: rec.id,
          status: { in: ['active', 'extended'] },
        },
      });
      if (activeSess) throw new BadRequestException('Cannot start a break while another break is active.');

      const existingOfType = await tx.breakSession.findFirst({
        where: { companyId: user.companyId, employeeId: user.id, attendanceId: rec.id, breakType },
      });
      if (existingOfType) {
        throw new BadRequestException(`Cannot start ${breakType} break twice.`);
      }

      const createdSess = await tx.breakSession.create({
        data: {
          companyId: user.companyId,
          employeeId: user.id,
          attendanceId: rec.id,
          breakType,
          startedAt: now,
          expectedEndAt,
          lateStartMinutes,
          status: 'active',
        },
      });

      const trans = this.engine.transitionActivityFields(rec, breakType === 'lunch' ? 'lunch' : 'break', now);
      const merged = { ...rec, ...trans, breakStartTime: timeIstString(now) };
      const live = this.engine.calcLiveDurations(merged, user.companySlug);

      await tx.attendanceRecord.update({
        where: { id: rec.id },
        data: {
          ...trans,
          breakStartTime: timeIstString(now),
          totalBreakSeconds: live.total_break_seconds,
          workingHours: live.working_hours,
          workedSeconds: live.worked_seconds,
        },
      });

      return createdSess;
    });

    const [msg, speak] = await this.notifications.cleanHrEmployeeMessage(
      user.companyId,
      user.id,
      `started ${breakType} break`,
    );
    await this.notifications.notifyHr(
      user.companyId,
      `${breakType === 'lunch' ? 'Lunch' : 'Evening'} Break Started`,
      msg,
      'info',
      {
        eventId: `break_start:${user.id}:${today}:${breakType}:${Date.now()}`,
        eventType: 'break.started',
        sourceEmployeeId: user.id,
        sourceRequestId: saved.id,
        speakText: speak,
      },
    );

    await this.redis?.invalidateCompanyDashboard(user.companyId);
    return {
      session_id: saved.id,
      break_type: breakType,
      started_at: formatDateTimeIst(now),
      expected_end_at: formatDateTimeIst(expectedEndAt),
      late_start_minutes: lateStartMinutes,
    };
  }

  async endBreak(user: AuthenticatedUser) {
    const now = new Date();
    const today = todayIstString(now);
    const todayDate = new Date(`${today}T00:00:00.000Z`);
    const nowStr = timeIstString(now);

    const initialRec = await this.prisma.attendanceRecord.findFirst({
      where: { companyId: user.companyId, employeeId: user.id, date: todayDate },
    });
    if (!initialRec) throw new BadRequestException('No check-in record found for today.');

    if (initialRec.activeActivityType === 'meeting') {
      const data = await this.endMeeting(user);
      return { data, message: 'Meeting ended successfully.' };
    }

    const endTx = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`att:${user.companyId}:${user.id}`}))`;
      const rec = await tx.attendanceRecord.findFirst({
        where: { companyId: user.companyId, employeeId: user.id, date: todayDate },
      });
      if (!rec) throw new BadRequestException('No check-in record found for today.');
      if (rec.isCheckedOut || rec.checkOut) {
        throw new BadRequestException('Already checked out.');
      }

      const session = await tx.breakSession.findFirst({
        where: {
          companyId: user.companyId,
          employeeId: user.id,
          attendanceId: rec.id,
          status: { in: ['active', 'extended'] },
        },
      });
      const hasLegacyActiveBreak =
        rec.activeActivityType === 'lunch' ||
        rec.activeActivityType === 'break' ||
        (Boolean(rec.breakStartTime) && !rec.hrTimerPaused && !rec.isPaused);
      if (!session && !hasLegacyActiveBreak) {
        throw new BadRequestException('Not currently on a break.');
      }

      let extendedSecs = 0;
      let lateReturnMins = 0;
      let closedBreakType = rec.activeActivityType === 'lunch' ? 'lunch' : 'evening';

      if (session) {
        closedBreakType = session.breakType;
        const actualSecs = Math.max(0, Math.floor((now.getTime() - session.startedAt.getTime()) / 1000));
        const allowedSecs = session.expectedEndAt
          ? Math.max(0, Math.floor((session.expectedEndAt.getTime() - session.startedAt.getTime()) / 1000))
          : actualSecs;
        extendedSecs = Math.max(0, actualSecs - allowedSecs);
        lateReturnMins =
          session.expectedEndAt && now > session.expectedEndAt
            ? Math.ceil((now.getTime() - session.expectedEndAt.getTime()) / 60000)
            : 0;

        const claimedSession = await tx.breakSession.updateMany({
          where: {
            id: session.id,
            companyId: user.companyId,
            status: { in: ['active', 'extended'] },
          },
          data: {
            endedAt: now,
            lateReturnMinutes: lateReturnMins,
            status: lateReturnMins > 0 ? 'late_return' : 'completed',
          },
        });
        if (claimedSession.count === 0) {
          throw new ConflictException('Break session has already ended.');
        }
      } else if (typeof (tx.breakSession as any).create === 'function') {
        const startedAt = rec.breakStartTime
          ? parseIstDateTime(today, padTimeToHms(rec.breakStartTime))
          : rec.lastResumedAt
            ? new Date(rec.lastResumedAt)
            : now;
        await tx.breakSession.create({
          data: {
            companyId: user.companyId,
            employeeId: user.id,
            attendanceId: rec.id,
            breakType: closedBreakType,
            startedAt: startedAt > now ? now : startedAt,
            expectedEndAt: now,
            endedAt: now,
            status: 'completed',
            source: 'employee_end_break',
          },
        });
      }

      const trans = this.engine.transitionActivityFields(rec, 'working', now);
      const merged = {
        ...rec,
        ...trans,
        accumulatedExtendedBreakSeconds: (rec.accumulatedExtendedBreakSeconds || 0) + extendedSecs,
        breakStartTime: null,
      };
      const live = this.engine.calcLiveDurations(merged, user.companySlug);

      await tx.attendanceRecord.update({
        where: { id: rec.id },
        data: {
          ...trans,
          accumulatedExtendedBreakSeconds: merged.accumulatedExtendedBreakSeconds,
          breakStartTime: null,
          totalBreakSeconds: live.total_break_seconds,
          workingHours: live.working_hours,
          netWorkingHours: live.net_working_hours,
          workedSeconds: live.worked_seconds,
        },
      });

      let lateReq: { id: string } | null = null;
      if (lateReturnMins > 0) {
        lateReq = await tx.breakRequest.create({
          data: {
            companyId: user.companyId,
            employeeId: user.id,
            attendanceId: rec.id,
            date: todayDate,
            requestTime: nowStr,
            requestType: 'late_return',
            breakType: closedBreakType,
            requestedMinutes: lateReturnMins,
            lateReturnSeconds: extendedSecs > 0 ? extendedSecs : lateReturnMins * 60,
            reason: `Returned ${lateReturnMins} min late from break (approval required to credit working hours)`,
            status: 'pending',
          },
        });
      }

      return { merged, lateReturnMins, lateReq };
    });

    if (endTx.lateReturnMins > 0 && endTx.lateReq) {
      await this.notifications.notifyEmployee(
        user.companyId,
        user.id,
        'Late Return Request Sent',
        `You returned ${endTx.lateReturnMins} min late from break. HR approval is required.`,
        'warning',
        {
          eventId: `late_break_return_emp:${user.id}:${today}:${Date.now()}`,
          eventType: 'late_break_return_emp.created',
          sourceEmployeeId: user.id,
          sourceRequestId: endTx.lateReq.id,
          speakText: `Your late break return of ${endTx.lateReturnMins} minutes has been sent to HR for approval.`,
        },
      );

      const [msg, speak] = await this.notifications.cleanHrEmployeeMessage(
        user.companyId,
        user.id,
        `returned ${endTx.lateReturnMins} min late from break`,
      );
      await this.notifications.notifyHr(
        user.companyId,
        `Late Break Return (${endTx.lateReturnMins} min)`,
        msg,
        'warning',
        {
          eventId: `late_break_return:${user.id}:${today}:${Date.now()}`,
          eventType: 'late_break_return.created',
          sourceEmployeeId: user.id,
          sourceRequestId: endTx.lateReq.id,
          speakText: speak,
        },
      );

      await this.redis?.invalidateCompanyDashboard(user.companyId);
      return {
        data: { ...this.engine.formatAttendanceRecord(endTx.merged, user.companySlug), late_return_pending: true },
        message: 'You returned late from break. HR approval is required.',
      };
    }

    await this.notifications.notifyEmployee(
      user.companyId,
      user.id,
      'Break Ended',
      'Your break has ended.',
      'success',
    );

    await this.redis?.invalidateCompanyDashboard(user.companyId);
    return {
      data: this.engine.formatAttendanceRecord(endTx.merged, user.companySlug),
      message: 'Break ended successfully.',
    };
  }

  async requestBreak(
    user: AuthenticatedUser,
    body: { break_type?: string; requested_minutes?: number; reason?: string },
  ) {
    if (user.companySlug === 'viyana') {
      throw new BadRequestException('Breaks are not enabled for Viyana.');
    }
    const breakType = String(body.break_type || 'manual').trim();
    const requestedMinutes = Number(body.requested_minutes || 0);
    const reason = String(body.reason || '').trim();

    if (!['lunch', 'evening', 'manual'].includes(breakType)) {
      throw new BadRequestException('Invalid break type.');
    }
    if (!(ALLOWED_BREAK_MINUTES as readonly number[]).includes(requestedMinutes)) {
      throw new BadRequestException('Invalid requested duration.');
    }
    if (!reason) throw new BadRequestException('Break reason is required.');

    const now = new Date();
    const today = todayIstString(now);
    const todayDate = new Date(`${today}T00:00:00.000Z`);

    const rec = await this.engine.syncAutoBreaksForEmployee(
      user.companyId,
      user.companySlug,
      user.id,
    );
    if (!rec) throw new BadRequestException('No check-in record found for today.');
    if (rec.checkOut) throw new BadRequestException('Already checked out. Cannot request break.');

    const created = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`breq:${user.companyId}:${user.id}`}))`;
      const activeSess = await tx.breakSession.findFirst({
        where: {
          companyId: user.companyId,
          employeeId: user.id,
          attendanceId: rec.id,
          status: { in: ['active', 'extended'] },
        },
      });
      if (breakType === 'manual' && activeSess) {
        throw new BadRequestException('Manual break cannot be requested while another break is active.');
      }
      if (breakType !== 'manual' && (!activeSess || activeSess.breakType !== breakType)) {
        throw new BadRequestException('Extension request is only available during the active break.');
      }

      const existing = await tx.breakRequest.findFirst({
        where: {
          companyId: user.companyId,
          employeeId: user.id,
          date: todayDate,
          status: 'pending',
          breakType,
        },
      });
      if (existing) throw new BadRequestException('You already have a pending request for this break.');

      const requestType = breakType === 'manual' ? 'break' : `${breakType}_break`;
      return tx.breakRequest.create({
        data: {
          companyId: user.companyId,
          employeeId: user.id,
          attendanceId: rec.id,
          date: todayDate,
          requestTime: timeIstString(now),
          requestType,
          breakType,
          requestedMinutes,
          reason,
          status: 'pending',
        },
      });
    });

    const label =
      breakType === 'manual'
        ? 'Manual Break'
        : `${breakType.charAt(0).toUpperCase() + breakType.slice(1)} Break Extension`;
    const [msg, speak] = await this.notifications.cleanHrEmployeeMessage(
      user.companyId,
      user.id,
      'has requested a break',
    );
    await this.notifications.notifyHr(user.companyId, `${label} Request`, msg, 'warning', {
      eventId: `break_request:${created.id}:created`,
      eventType:
        breakType === 'manual'
          ? 'manual_break_request.created'
          : `${breakType}_extension_request.created`,
      sourceEmployeeId: user.id,
      sourceRequestId: created.id,
      speakText: speak,
      visual_reason: reason,
    });
    await this.redis?.invalidateCompanyDashboard(user.companyId);

    return { pending_approval: true, break_type: breakType, label };
  }

  async requestMeeting(user: AuthenticatedUser) {
    const now = new Date();
    const today = todayIstString(now);
    const todayDate = new Date(`${today}T00:00:00.000Z`);

    const rec = await this.prisma.attendanceRecord.findFirst({
      where: { companyId: user.companyId, employeeId: user.id, date: todayDate },
    });
    if (!rec) throw new BadRequestException('No check-in record found for today.');
    if (rec.checkOut) throw new BadRequestException('Already checked out. Cannot start break.');
    if (rec.breakStartTime) throw new BadRequestException('Already on break.');

    const created = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`breq:${user.companyId}:${user.id}`}))`;
      const existing = await tx.breakRequest.findFirst({
        where: {
          companyId: user.companyId,
          employeeId: user.id,
          date: todayDate,
          status: 'pending',
          requestType: 'meeting',
        },
      });
      if (existing) throw new BadRequestException('You already have a pending meeting request.');

      return tx.breakRequest.create({
        data: {
          companyId: user.companyId,
          employeeId: user.id,
          attendanceId: rec.id,
          date: todayDate,
          requestTime: timeIstString(now),
          requestType: 'meeting',
          status: 'pending',
        },
      });
    });

    await this.notifications.notifyHr(
      user.companyId,
      'Meeting Request',
      `${user.name} requested a meeting`,
      'info',
      {
        eventId: `meeting_request:${created.id}:created`,
        eventType: 'meeting_request.created',
        sourceEmployeeId: user.id,
        sourceRequestId: created.id,
        speakText: `${user.name} requested a meeting.`,
      },
    );
    await this.redis?.invalidateCompanyDashboard(user.companyId);
    return { pending_approval: true, request_type: 'meeting' };
  }

  async requestCheckoutUndo(user: AuthenticatedUser) {
    const now = new Date();
    const today = todayIstString(now);
    const todayDate = new Date(`${today}T00:00:00.000Z`);

    const rec = await this.prisma.attendanceRecord.findFirst({
      where: { companyId: user.companyId, employeeId: user.id, date: todayDate },
    });
    if (!rec) throw new BadRequestException('No attendance record found for today.');
    if (!rec.checkOut) throw new BadRequestException('You have not checked out yet.');
    if (rec.hrForceStopped) {
      throw new ForbiddenException('Your session was stopped by HR. Please contact HR before requesting a check-out undo.');
    }

    const req = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`breq:${user.companyId}:${user.id}`}))`;
      const existing = await tx.breakRequest.findFirst({
        where: {
          companyId: user.companyId,
          employeeId: user.id,
          date: todayDate,
          status: 'pending',
          requestType: 'checkout_undo',
        },
      });
      if (existing) throw new BadRequestException('You already have a pending check-out undo request.');

      return tx.breakRequest.create({
        data: {
          companyId: user.companyId,
          employeeId: user.id,
          attendanceId: rec.id,
          date: todayDate,
          requestTime: timeIstString(now),
          requestType: 'checkout_undo',
          status: 'pending',
        },
      });
    });

    const [msg, speak] = await this.notifications.cleanHrEmployeeMessage(
      user.companyId,
      user.id,
      'has requested to undo checkout',
    );
    await this.notifications.notifyHr(user.companyId, 'Check-Out Undo Request', msg, 'warning', {
      eventId: `checkout_undo_request:${req.id}:created`,
      eventType: 'checkout_undo_request.created',
      sourceEmployeeId: user.id,
      sourceRequestId: req.id,
      speakText: speak,
    });
    await this.redis?.invalidateCompanyDashboard(user.companyId);
  }

  async requestEarlyCheckout(user: AuthenticatedUser, body: { reason?: string }) {
    if (user.companySlug === 'viyana') {
      throw new BadRequestException('Early check-out approval is not required for Viyana.');
    }

    const reason = (body.reason || '').trim();
    if (reason.length < 3) {
      throw new BadRequestException('Please provide a reason for leaving early (at least 3 characters).');
    }

    const now = new Date();
    const today = todayIstString(now);
    const todayDate = new Date(`${today}T00:00:00.000Z`);

    const initialRec = await this.prisma.attendanceRecord.findFirst({
      where: { companyId: user.companyId, employeeId: user.id, date: todayDate },
    });
    if (!initialRec || !initialRec.checkIn) {
      throw new BadRequestException('No active check-in record found for today.');
    }
    if (initialRec.checkOut || initialRec.isCheckedOut) {
      throw new BadRequestException('You have already checked out today.');
    }
    if (initialRec.hrForceStopped) {
      throw new ForbiddenException('Your session was stopped by HR. Please contact HR.');
    }
    if (initialRec.hrTimerPaused && initialRec.pausedBy !== 'system') {
      throw new BadRequestException('Your attendance timer is paused by HR. Please contact HR.');
    }

    const syncedRec = await this.engine.syncAutoBreaksForEmployee(
      user.companyId,
      user.companySlug,
      user.id,
      initialRec,
    );
    const rec: any = syncedRec ?? initialRec;
    const live = this.engine.calcLiveDurations(rec, user.companySlug);
    const requiredSecs =
      Number(rec.requiredWorkSeconds) > 0
        ? Number(rec.requiredWorkSeconds)
        : DEFAULT_REQUIRED_WORK_SECONDS;

    if (live.live_productive_working_seconds >= requiredSecs) {
      throw new BadRequestException(
        'Your 8-hour working quota is already completed. You can Check Out directly.',
      );
    }

    const created = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`breq:${user.companyId}:${user.id}`}))`;
      const existing = await tx.breakRequest.findFirst({
        where: {
          companyId: user.companyId,
          employeeId: user.id,
          date: todayDate,
          status: 'pending',
          requestType: 'early_checkout',
        },
      });
      if (existing) {
        throw new BadRequestException('You already have a pending early check-out approval request.');
      }

      return tx.breakRequest.create({
        data: {
          companyId: user.companyId,
          employeeId: user.id,
          attendanceId: rec.id,
          date: todayDate,
          requestTime: timeIstString(now),
          requestType: 'early_checkout',
          breakType: 'early_checkout',
          requestedMinutes: Math.max(0, Math.round(live.live_productive_working_seconds / 60)),
          workingSecondsCredited: live.live_productive_working_seconds,
          reason,
          status: 'pending',
        },
      });
    });

    const [msg, speak] = await this.notifications.cleanHrEmployeeMessage(
      user.companyId,
      user.id,
      `requested early check-out (${live.working_hours} worked)`,
    );
    await this.notifications.notifyHr(user.companyId, 'Early Check-Out Approval', msg, 'warning', {
      eventId: `early_checkout_request:${created.id}:created`,
      eventType: 'early_checkout_request.created',
      sourceEmployeeId: user.id,
      sourceRequestId: created.id,
      speakText: speak,
      visual_reason: reason,
      worked_hours: live.working_hours,
    });
    await this.redis?.invalidateCompanyDashboard(user.companyId);

    return {
      pending_approval: true,
      request_id: created.id,
      worked_hours: live.working_hours,
    };
  }

  async extendBreak(
    user: AuthenticatedUser,
    body: { employee_id: string; extension_minutes: number; extension_reason?: string },
  ) {
    const extMins = Number(body.extension_minutes);
    if (!(ALLOWED_BREAK_MINUTES as readonly number[]).includes(extMins)) {
      throw new BadRequestException('Invalid extension duration.');
    }

    const session = await this.prisma.breakSession.findFirst({
      where: {
        companyId: user.companyId,
        employeeId: body.employee_id,
        status: { in: ['active', 'extended'] },
      },
    });
    if (!session) throw new NotFoundException('Active break session not found for this employee.');

    const baseEnd = session.expectedEndAt ?? new Date();
    const newEnd = new Date(baseEnd.getTime() + extMins * 60 * 1000);
    const newTotalExt = (session.extensionMinutes || 0) + extMins;

    await this.prisma.breakSession.update({
      where: { id: session.id },
      data: {
        expectedEndAt: newEnd,
        extensionMinutes: newTotalExt,
        extensionReason: body.extension_reason?.trim() || 'Extended by HR',
        extendedBy: user.id,
        extendedAt: new Date(),
        status: 'extended',
      },
    });

    const timeLabel = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(newEnd);

    await this.notifications.notifyEmployee(
      user.companyId,
      body.employee_id,
      'Break Extended',
      `HR extended your ${session.breakType} break by ${extMins} minutes. New expected return is ${timeLabel} IST.`,
      'success',
    );

    await this.redis?.invalidateCompanyDashboard(user.companyId);
    return {
      session_id: session.id,
      expected_end_at: formatDateTimeIst(newEnd),
      extension_minutes: newTotalExt,
    };
  }

  async decideLateCheckin(
    user: AuthenticatedUser,
    notificationId: string,
    approve: boolean,
  ) {
    const notif = await this.prisma.notification.findFirst({
      where: {
        id: notificationId,
        companyId: user.companyId,
        role: 'hr',
        title: 'Late Check-In Approval',
      },
    });
    if (!notif) throw new NotFoundException('Late check-in request not found.');

    if (approve && notif.message.includes(';decision=approved')) {
      throw new BadRequestException('Late check-in request is already approved.');
    }
    if (approve && notif.message.includes(';decision=rejected')) {
      throw new BadRequestException(
        'Rejected late check-ins cannot be approved. Update attendance manually if needed.',
      );
    }
    if (!approve && notif.message.includes(';decision=approved')) {
      throw new BadRequestException(
        'Approved late check-ins cannot be rejected. Update attendance manually if needed.',
      );
    }

    const empId = notif.sourceEmployeeId || '';
    const meta = (notif.metadata && typeof notif.metadata === 'object' ? notif.metadata : {}) as Record<
      string,
      any
    >;
    const dateStr = String(meta.check_in_date || '');
    const timeStr = String(meta.check_in_time || '');

    if (!empId) throw new BadRequestException('Late check-in request is invalid.');

    const baseMsg = notif.message.replace(/;decision=[^;]*/, '');

    if (!approve) {
      const claimedReject = await this.prisma.notification.updateMany({
        where: {
          id: notif.id,
          companyId: user.companyId,
          NOT: { message: { contains: ';decision=' } },
        },
        data: { message: `${baseMsg};decision=rejected`, type: 'error', isRead: true },
      });
      if (claimedReject.count === 0) {
        throw new ConflictException('Late check-in request has already been decided.');
      }
      if (dateStr) {
        await this.prisma.notification.updateMany({
          where: {
            companyId: user.companyId,
            role: 'hr',
            title: 'Late Check-In Approval',
            sourceEmployeeId: empId,
            id: { not: notif.id },
            NOT: { message: { contains: ';decision=' } },
            metadata: { path: ['check_in_date'], equals: dateStr },
          },
          data: { message: `${baseMsg};decision=rejected`, type: 'error', isRead: true },
        });
      }
      await Promise.all([
        this.notifications.notifyEmployee(
          user.companyId,
          empId,
          'Late Check-In Rejected',
          'Your request has been rejected.',
          'error',
          {
            eventId: `attendance_approval:${notif.id}:rejected:${empId}`,
            eventType: 'attendance_approval.rejected',
            sourceEmployeeId: empId,
            sourceRequestId: notif.id,
            speakText: 'Your request has been rejected.',
          },
        ),
        this.audit.log({
          companyId: user.companyId,
          actorId: user.id,
          actorRole: user.role,
          action: 'attendance.late_checkin_rejected',
          entityType: 'attendance',
          entityId: notif.id,
          details: { employee_id: empId, date: dateStr },
        }),
        this.redis?.delByPrefix(`notif:sum:${user.companyId}:hr:`),
        this.redis?.invalidateCompanyDashboard(user.companyId),
      ]);
      return null;
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr) || !/^\d{2}:\d{2}:\d{2}$/.test(timeStr)) {
      throw new BadRequestException('Late check-in request is invalid.');
    }

    const emp = await this.prisma.employee.findFirst({
      where: { id: empId, companyId: user.companyId, status: 'active' },
    });
    if (!emp) throw new NotFoundException('Employee not found or inactive.');

    const cfg = await this.engine.getAttendanceSettings(user.companyId);
    const approvalNow = new Date();
    const todayStr = todayIstString(approvalNow);
    const lateThreshold = parseIstDateTime(dateStr, `${cfg.late_after}:00`);
    const dateVal = new Date(`${dateStr}T00:00:00.000Z`);

    let effectiveCheckInTime = timeStr;

    await this.prisma.$transaction(async (tx) => {
      const claimedApprove = await tx.notification.updateMany({
        where: {
          id: notif.id,
          companyId: user.companyId,
          NOT: { message: { contains: ';decision=' } },
        },
        data: { message: `${baseMsg};decision=approved`, type: 'success', isRead: true },
      });
      if (claimedApprove.count === 0) {
        throw new ConflictException('Late check-in request has already been decided.');
      }
      await tx.notification.updateMany({
        where: {
          companyId: user.companyId,
          role: 'hr',
          title: 'Late Check-In Approval',
          sourceEmployeeId: empId,
          id: { not: notif.id },
          NOT: { message: { contains: ';decision=' } },
          metadata: { path: ['check_in_date'], equals: dateStr },
        },
        data: { message: `${baseMsg};decision=approved`, type: 'success', isRead: true },
      });

      const existingAtt = await tx.attendanceRecord.findFirst({
        where: { companyId: user.companyId, employeeId: empId, date: dateVal },
      });

      if (existingAtt?.checkIn) {
        const ciDt = parseIstDateTime(dateStr, existingAtt.checkIn);
        const lateMins = Math.max(1, Math.ceil((ciDt.getTime() - lateThreshold.getTime()) / 60000));
        effectiveCheckInTime = existingAtt.checkIn;
        await tx.attendanceRecord.update({
          where: { id: existingAtt.id },
          data: { status: 'late', lateMinutes: lateMins },
        });
      } else {
        // Start the employee's live clock-in timer at the exact approval moment for today's requests
        // so pre-approval wait time is never counted as worked hours.
        const isTodayRequest = dateStr === todayStr;
        const effectiveStartDt = isTodayRequest
          ? approvalNow
          : parseIstDateTime(dateStr, timeStr);
        effectiveCheckInTime = isTodayRequest ? timeIstString(approvalNow) : timeStr;
        const lateMins = Math.max(
          1,
          Math.ceil((effectiveStartDt.getTime() - lateThreshold.getTime()) / 60000),
        );

        const activeWfh = await tx.wfhRequest?.findFirst?.({
          where: {
            companyId: user.companyId,
            employeeId: empId,
            status: 'approved',
            startDate: { lte: dateVal },
            endDate: { gte: dateVal },
          },
        });
        const approvedMode = activeWfh ? 'wfh' : 'office';

        const metaLat = Number(meta.lat);
        const metaLng = Number(meta.lng);
        const hasValidCoords =
          meta.lat !== undefined &&
          meta.lat !== null &&
          meta.lat !== '' &&
          meta.lng !== undefined &&
          meta.lng !== null &&
          meta.lng !== '' &&
          Number.isFinite(metaLat) &&
          Number.isFinite(metaLng) &&
          !(metaLat === 0 && metaLng === 0);

        const sessionStartData = {
          checkIn: effectiveCheckInTime,
          checkOut: null,
          status: 'late',
          lateMinutes: lateMins,
          mode: approvedMode,
          workMode: approvedMode,
          wfhRequestId: activeWfh?.id ?? null,
          checkinLat: hasValidCoords ? metaLat : null,
          checkinLng: hasValidCoords ? metaLng : null,
          checkinAccuracy:
            meta.accuracy !== undefined && meta.accuracy !== null && String(meta.accuracy) !== ''
              ? String(meta.accuracy).slice(0, 50)
              : null,
          checkinDevice: meta.device ? String(meta.device).slice(0, 255) : null,
          checkinUserAgent: meta.user_agent ? String(meta.user_agent).slice(0, 500) : null,
          activeActivityType: 'working',
          clockInAt: effectiveStartDt,
          lastResumedAt: effectiveStartDt,
          checkoutAt: null,
          isCheckedIn: true,
          isCheckedOut: false,
          requiredWorkSeconds: existingAtt?.requiredWorkSeconds || 28800,
          accumulatedWorkSeconds: 0,
          accumulatedMeetingSeconds: 0,
          accumulatedLunchSeconds: 0,
          accumulatedBreakSeconds: 0,
          accumulatedExtendedBreakSeconds: 0,
          wfhWorkingSeconds: 0,
          officeWorkingSeconds: 0,
          presencePauseSeconds: 0,
          workedSeconds: 0,
          workingHours: null,
          netWorkingHours: null,
          totalBreakSeconds: 0,
          isPaused: false,
          hrTimerPaused: false,
          hrPauseStartedAt: null,
          hrPauseReason: null,
          hrPauseBy: null,
          hrPauseByName: null,
          pausedAt: null,
          pausedBy: null,
          pauseReason: null,
          hrForceStopped: false,
          hrForceStopReason: null,
          hrForceStopBy: null,
          hrForceStopAt: null,
        };

        await tx.attendanceRecord.upsert({
          where: {
            companyId_employeeId_date: { companyId: user.companyId, employeeId: empId, date: dateVal },
          },
          create: {
            companyId: user.companyId,
            employeeId: empId,
            date: dateVal,
            ...sessionStartData,
          },
          update: sessionStartData,
        });
        await tx.employee?.update?.({ where: { id: empId }, data: { status: 'active' } });
      }
    });

    await Promise.all([
      this.notifications.notifyEmployee(
        user.companyId,
        empId,
        'Late Check-In Approved',
        dateStr === todayStr
          ? `Your request has been approved. Your clock-in timer started at ${effectiveCheckInTime} IST.`
          : 'Your request has been approved.',
        'success',
        {
          eventId: `attendance_approval:${notif.id}:approved:${empId}`,
          eventType: 'attendance_approval.approved',
          sourceEmployeeId: empId,
          sourceRequestId: notif.id,
          speakText: 'Your late check-in request has been approved and your work timer has started.',
        },
      ),
      this.audit.log({
        companyId: user.companyId,
        actorId: user.id,
        actorRole: user.role,
        action: 'attendance.late_checkin_approved',
        entityType: 'attendance',
        entityId: notif.id,
        details: {
          employee_id: empId,
          date: dateStr,
          check_in: effectiveCheckInTime,
          requested_at: timeStr,
        },
      }),
      this.redis?.delByPrefix(`notif:sum:${user.companyId}:hr:`),
      this.redis?.invalidateCompanyDashboard(user.companyId),
    ]);

    return { employee_id: empId, date: dateStr, check_in: effectiveCheckInTime };
  }

  async approveBreak(user: AuthenticatedUser, body: { request_id: string; approved_minutes?: number; duration_minutes?: number }) {
    const req = await this.prisma.breakRequest.findFirst({
      where: { id: body.request_id, companyId: user.companyId, status: 'pending' },
    });
    if (!req) throw new NotFoundException('Pending break request not found.');

    const now = new Date();
    const att = await this.prisma.attendanceRecord.findFirst({
      where: { companyId: user.companyId, employeeId: req.employeeId, date: req.date },
    });

    if (req.requestType === 'checkout_undo') {
      const cfg = await this.engine.getAttendanceSettings(user.companyId);
      await this.prisma.$transaction(async (tx) => {
        const claimed = await tx.breakRequest.updateMany({
          where: { id: req.id, companyId: user.companyId, status: 'pending' },
          data: { status: 'approved', approvedBy: user.id, approvedAt: now },
        });
        if (claimed.count === 0) {
          throw new ConflictException('Break request has already been processed.');
        }
        if (att) {
          if (att.hrForceStopped) {
            throw new ForbiddenException(
              'Cannot approve check-out undo for an HR force-stopped session.',
            );
          }
          const dateStr = formatDateIst(req.date);
          const lateThreshold = parseIstDateTime(dateStr, `${cfg.late_after}:00`);
          const ciDt = att.checkIn ? parseIstDateTime(dateStr, att.checkIn) : now;
          const newStatus = ciDt > lateThreshold ? 'late' : 'present';
          const checkoutMs = att.checkoutAt
            ? new Date(att.checkoutAt).getTime()
            : att.checkOut
              ? parseIstDateTime(dateStr, att.checkOut).getTime()
              : now.getTime();
          const gapSecs = Math.max(0, Math.floor((now.getTime() - checkoutMs) / 1000));
          await tx.attendanceRecord.update({
            where: { id: att.id },
            data: {
              checkOut: null,
              workingHours: null,
              status: newStatus,
              isCheckedOut: false,
              checkoutAt: null,
              activeActivityType: 'working',
              lastResumedAt: now,
              accumulatedBreakSeconds: (att.accumulatedBreakSeconds || 0) + gapSecs,
              totalBreakSeconds: (att.totalBreakSeconds || 0) + gapSecs,
            },
          });
        }
      });
      await Promise.all([
        this.notifications.notifyEmployee(
          user.companyId,
          req.employeeId,
          'Check-Out Undo Approved',
          'Your request has been approved.',
          'success',
        ),
        this.audit.log({
          companyId: user.companyId,
          actorId: user.id,
          actorRole: user.role,
          action: 'attendance.checkout_undo_approved',
          entityType: 'break_request',
          entityId: req.id,
          details: { employee_id: req.employeeId },
        }),
        this.redis?.invalidateCompanyDashboard(user.companyId),
      ]);
      return 'Check-out undo approved.';
    }

    if (req.requestType === 'early_checkout') {
      const nowStr = timeIstString(now);
      let finalWorkedHours = '00:00:00';

      await this.prisma.$transaction(async (tx) => {
        const claimed = await tx.breakRequest.updateMany({
          where: { id: req.id, companyId: user.companyId, status: 'pending' },
          data: { status: 'approved', approvedBy: user.id, approvedAt: now },
        });
        if (claimed.count === 0) {
          throw new ConflictException('Early check-out request has already been processed.');
        }

        const latestAtt = await tx.attendanceRecord.findFirst({
          where: { companyId: user.companyId, employeeId: req.employeeId, date: req.date },
        });
        if (!latestAtt || !latestAtt.checkIn || latestAtt.checkOut || latestAtt.isCheckedOut) {
          throw new BadRequestException('Employee is not currently checked in.');
        }
        if (latestAtt.hrForceStopped) {
          throw new ForbiddenException(
            'Cannot approve early check-out for an HR force-stopped session.',
          );
        }

        let extraExtended = 0;
        if (
          typeof tx.breakSession?.findFirst === 'function' &&
          (latestAtt.activeActivityType === 'lunch' || latestAtt.activeActivityType === 'break')
        ) {
          const activeSess = await tx.breakSession.findFirst({
            where: {
              companyId: user.companyId,
              employeeId: req.employeeId,
              attendanceId: latestAtt.id,
              status: { in: ['active', 'extended'] },
            },
          });
          if (activeSess) {
            const actualSecs = Math.max(
              0,
              Math.floor((now.getTime() - activeSess.startedAt.getTime()) / 1000),
            );
            const allowedSecs = activeSess.expectedEndAt
              ? Math.max(
                  0,
                  Math.floor((activeSess.expectedEndAt.getTime() - activeSess.startedAt.getTime()) / 1000),
                )
              : actualSecs;
            extraExtended = Math.max(0, actualSecs - allowedSecs);
            const lateReturnMins =
              activeSess.expectedEndAt && now > activeSess.expectedEndAt
                ? Math.ceil((now.getTime() - activeSess.expectedEndAt.getTime()) / 60000)
                : 0;
            await tx.breakSession.update({
              where: { id: activeSess.id },
              data: {
                endedAt: now,
                lateReturnMinutes: lateReturnMins,
                status: lateReturnMins > 0 ? 'late_return' : 'completed',
              },
            });
          }
        }

        const trans = this.engine.transitionActivityFields(latestAtt, 'CHECKED_OUT', now);
        const merged = {
          ...latestAtt,
          ...trans,
          isCheckedOut: true,
          checkoutAt: now,
          checkOut: nowStr,
          accumulatedExtendedBreakSeconds:
            (latestAtt.accumulatedExtendedBreakSeconds || 0) + extraExtended,
        };
        const live = this.engine.calcLiveDurations(merged, user.companySlug);
        finalWorkedHours = live.working_hours;

        await tx.attendanceRecord.update({
          where: { id: latestAtt.id },
          data: {
            ...trans,
            isCheckedOut: true,
            checkoutAt: now,
            checkOut: nowStr,
            status: 'early_checkout',
            workedSeconds: live.worked_seconds,
            workingHours: live.working_hours,
            netWorkingHours: live.net_working_hours,
            totalBreakSeconds: live.total_break_seconds,
            overtimeSeconds: live.overtime_seconds,
            overtimeHours: live.overtime_hours,
            accumulatedExtendedBreakSeconds: merged.accumulatedExtendedBreakSeconds,
            isPaused: false,
            breakStartTime: null,
            hrTimerPaused: false,
          },
        });
      });

      await Promise.all([
        this.notifications.notifyEmployee(
          user.companyId,
          req.employeeId,
          'Early Check-Out Approved',
          `Your early check-out request has been approved. Shift ended at ${nowStr} IST (${finalWorkedHours} worked).`,
          'success',
          {
            eventId: `early_checkout_request:${req.id}:approved`,
            eventType: 'early_checkout_request.approved',
            sourceEmployeeId: req.employeeId,
            sourceRequestId: req.id,
            speakText: 'Your early check-out request has been approved.',
          },
        ),
        this.audit.log({
          companyId: user.companyId,
          actorId: user.id,
          actorRole: user.role,
          action: 'attendance.early_checkout_approved',
          entityType: 'break_request',
          entityId: req.id,
          details: {
            employee_id: req.employeeId,
            check_out: nowStr,
            working_hours: finalWorkedHours,
            reason: req.reason,
          },
        }),
        this.redis?.invalidateCompanyDashboard(user.companyId),
      ]);
      return 'Early check-out request approved.';
    }

    if (req.requestType === 'late_return') {
      const approvedSecs = req.lateReturnSeconds || (req.requestedMinutes || 0) * 60;
      const approvedMins = req.requestedMinutes || Math.ceil(approvedSecs / 60);

      await this.prisma.$transaction(async (tx) => {
        const claimed = await tx.breakRequest.updateMany({
          where: { id: req.id, companyId: user.companyId, status: 'pending' },
          data: {
            status: 'approved',
            approvedBy: user.id,
            approvedAt: now,
            workingSecondsCredited: approvedSecs,
            approvedMinutes: approvedMins,
          },
        });
        if (claimed.count === 0) {
          throw new ConflictException('Break request has already been processed.');
        }

        if (att && approvedSecs > 0) {
          const latestAtt = await tx.attendanceRecord.findUnique({ where: { id: att.id } });
          if (latestAtt) {
            const updateData: Record<string, any> = {
              accumulatedWorkSeconds: (latestAtt.accumulatedWorkSeconds || 0) + approvedSecs,
              wfhWorkingSeconds:
                latestAtt.workMode === 'wfh'
                  ? (latestAtt.wfhWorkingSeconds || 0) + approvedSecs
                  : latestAtt.wfhWorkingSeconds || 0,
              officeWorkingSeconds:
                latestAtt.workMode !== 'wfh'
                  ? (latestAtt.officeWorkingSeconds || 0) + approvedSecs
                  : latestAtt.officeWorkingSeconds || 0,
              accumulatedLunchSeconds:
                req.breakType === 'lunch'
                  ? Math.max(0, (latestAtt.accumulatedLunchSeconds || 0) - approvedSecs)
                  : latestAtt.accumulatedLunchSeconds || 0,
              accumulatedBreakSeconds:
                req.breakType !== 'lunch'
                  ? Math.max(0, (latestAtt.accumulatedBreakSeconds || 0) - approvedSecs)
                  : latestAtt.accumulatedBreakSeconds || 0,
              accumulatedExtendedBreakSeconds: Math.max(
                0,
                (latestAtt.accumulatedExtendedBreakSeconds || 0) - approvedSecs,
              ),
              approvedLateBreakSeconds: (latestAtt.approvedLateBreakSeconds || 0) + approvedSecs,
            };
            const live = this.engine.calcLiveDurations(
              { ...latestAtt, ...updateData },
              user.companySlug,
            );
            await tx.attendanceRecord.update({
              where: { id: latestAtt.id },
              data: {
                ...updateData,
                totalBreakSeconds: live.total_break_seconds,
                workingHours: live.working_hours,
                workedSeconds: live.worked_seconds,
              },
            });
          }
        }

        if (req.attendanceId && req.breakType) {
          await tx.breakSession.updateMany({
            where: {
              companyId: user.companyId,
              employeeId: req.employeeId,
              attendanceId: req.attendanceId,
              breakType: req.breakType,
              status: 'late_return',
            },
            data: { status: 'completed', lateReturnApproved: true },
          });
        }
      });

      await Promise.all([
        this.notifications.notifyEmployee(
          user.companyId,
          req.employeeId,
          'Late Break Return Approved',
          `Your late break return of ${approvedMins} min was approved by HR and added to your working hours.`,
          'success',
        ),
        this.audit.log({
          companyId: user.companyId,
          actorId: user.id,
          actorRole: user.role,
          action: 'attendance.late_return_approved',
          entityType: 'break_request',
          entityId: req.id,
          details: { employee_id: req.employeeId, approved_minutes: approvedMins },
        }),
        this.redis?.invalidateCompanyDashboard(user.companyId),
      ]);
      return `Late break return approved. ${approvedMins} min added to working hours.`;
    }

    if (req.requestType === 'meeting') {
      await this.prisma.$transaction(async (tx) => {
        const claimed = await tx.breakRequest.updateMany({
          where: { id: req.id, companyId: user.companyId, status: 'pending' },
          data: { status: 'approved', approvedBy: user.id, approvedAt: now },
        });
        if (claimed.count === 0) {
          throw new ConflictException('Break request has already been processed.');
        }
        if (att && !att.checkOut) {
          if (att.hrForceStopped) {
            throw new ForbiddenException('Cannot approve meeting for an HR force-stopped session.');
          }
          const trans = this.engine.transitionActivityFields(att, 'meeting', now);
          const live = this.engine.calcLiveDurations({ ...att, ...trans }, user.companySlug);
          await tx.attendanceRecord.update({
            where: { id: att.id },
            data: {
              ...trans,
              totalBreakSeconds: live.total_break_seconds,
              workingHours: live.working_hours,
              workedSeconds: live.worked_seconds,
            },
          });
        }
      });
      await Promise.all([
        this.notifications.notifyEmployee(
          user.companyId,
          req.employeeId,
          'Meeting Request Approved',
          'Your meeting request has been approved.',
          'success',
        ),
        this.audit.log({
          companyId: user.companyId,
          actorId: user.id,
          actorRole: user.role,
          action: 'attendance.meeting_approved',
          entityType: 'break_request',
          entityId: req.id,
          details: { employee_id: req.employeeId },
        }),
        this.redis?.invalidateCompanyDashboard(user.companyId),
      ]);
      return 'Meeting request approved.';
    }

    if (!att || att.checkOut) throw new BadRequestException('Employee is not currently checked in.');

    const breakType = req.breakType || (req.requestType === 'lunch_break' ? 'lunch' : req.requestType === 'evening_break' ? 'evening' : 'manual');
    const approvedMin = Number(body.approved_minutes ?? body.duration_minutes ?? req.requestedMinutes ?? 30);
    if (!(ALLOWED_BREAK_MINUTES as readonly number[]).includes(approvedMin)) {
      throw new BadRequestException('Invalid approved duration.');
    }

    if (breakType === 'manual') {
      const claimed = await this.prisma.breakRequest.updateMany({
        where: { id: req.id, companyId: user.companyId, status: 'pending' },
        data: {
          status: 'approved',
          approvedMinutes: approvedMin,
          durationMinutes: approvedMin,
          extendMinutes: 0,
          approvedBy: user.id,
          approvedAt: now,
        },
      });
      if (claimed.count === 0) {
        throw new ConflictException('Break request has already been processed.');
      }
      const sess = await this.engine.startBreakSessionForAttendance(
        user.companyId,
        user.companySlug,
        att,
        'manual',
        approvedMin,
        now,
      );
      if (!sess) {
        await this.prisma.breakRequest.update({
          where: { id: req.id },
          data: { status: 'pending', approvedBy: null, approvedAt: null },
        });
        throw new BadRequestException('Employee already has an active break.');
      }
    } else {
      await this.prisma.$transaction(async (tx) => {
        const claimed = await tx.breakRequest.updateMany({
          where: { id: req.id, companyId: user.companyId, status: 'pending' },
          data: {
            status: 'approved',
            approvedMinutes: approvedMin,
            durationMinutes: approvedMin,
            extendMinutes: approvedMin,
            approvedBy: user.id,
            approvedAt: now,
          },
        });
        if (claimed.count === 0) {
          throw new ConflictException('Break request has already been processed.');
        }
        const sess = await tx.breakSession.findFirst({
          where: {
            companyId: user.companyId,
            employeeId: req.employeeId,
            attendanceId: att.id,
            breakType,
            status: { in: ['active', 'extended'] },
          },
        });
        if (!sess) throw new NotFoundException('Active break session not found for this extension request.');
        const baseEnd = sess.expectedEndAt ?? now;
        await tx.breakSession.update({
          where: { id: sess.id },
          data: {
            expectedEndAt: new Date(baseEnd.getTime() + approvedMin * 60 * 1000),
            extensionMinutes: (sess.extensionMinutes || 0) + approvedMin,
            extensionReason: req.reason || 'Approved extension',
            extendedBy: user.id,
            extendedAt: now,
            status: 'extended',
          },
        });
      });
    }

    await Promise.all([
      this.notifications.notifyEmployee(
        user.companyId,
        req.employeeId,
        breakType === 'manual' ? 'Manual break Approved' : `${breakType} break extension Approved`,
        'Your break request has been approved.',
        'success',
      ),
      this.audit.log({
        companyId: user.companyId,
        actorId: user.id,
        actorRole: user.role,
        action: 'attendance.break_approved',
        entityType: 'break_request',
        entityId: req.id,
        details: { employee_id: req.employeeId, break_type: breakType, approved_minutes: approvedMin },
      }),
      this.redis?.invalidateCompanyDashboard(user.companyId),
    ]);
    return `${breakType === 'manual' ? 'Manual break' : `${breakType} break extension`} request approved.`;
  }

  async approveAllBreaks(user: AuthenticatedUser, approvedMinutes?: number) {
    if (
      approvedMinutes !== undefined &&
      !(ALLOWED_BREAK_MINUTES as readonly number[]).includes(approvedMinutes)
    ) {
      throw new BadRequestException('Invalid approved duration.');
    }
    const pending = await this.prisma.breakRequest.findMany({
      where: { companyId: user.companyId, status: 'pending' },
      orderBy: { createdAt: 'asc' },
    });

    let approved = 0;
    for (const req of pending) {
      if (['checkout_undo', 'meeting', 'early_checkout'].includes(req.requestType)) continue;
      try {
        await this.approveBreak(user, {
          request_id: req.id,
          approved_minutes: approvedMinutes,
        });
        approved++;
      } catch {
        // skip requests whose attendance session closed
      }
    }
    if (approved > 0) {
      await Promise.all([
        this.audit.log({
          companyId: user.companyId,
          actorId: user.id,
          actorRole: user.role,
          action: 'attendance.breaks_bulk_approved',
          entityType: 'break_request',
          details: { approved_count: approved, approved_minutes: approvedMinutes },
        }),
        this.redis?.invalidateCompanyDashboard(user.companyId),
      ]);
    }
    return { approved };
  }

  async rejectBreak(user: AuthenticatedUser, requestId: string) {
    const req = await this.prisma.breakRequest.findFirst({
      where: { id: requestId, companyId: user.companyId, status: 'pending' },
    });
    if (!req) throw new NotFoundException('Pending break request not found.');

    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.breakRequest.updateMany({
        where: { id: req.id, companyId: user.companyId, status: 'pending' },
        data: { status: 'rejected', rejectedBy: user.id, rejectedAt: now },
      });
      if (claimed.count === 0) {
        throw new ConflictException('Break request has already been processed.');
      }

      if (req.requestType === 'late_return') {
        const att = await tx.attendanceRecord.findFirst({
          where: { companyId: user.companyId, employeeId: req.employeeId, date: req.date },
        });
        if (att) {
          const lateMins = req.requestedMinutes || 0;
          const newStatus = att.status === 'present' ? 'late' : att.status;
          await tx.attendanceRecord.update({
            where: { id: att.id },
            data: {
              lateMinutes: (att.lateMinutes || 0) + lateMins,
              status: newStatus,
              lunchLateMinutes:
                req.breakType === 'lunch' ? (att.lunchLateMinutes || 0) + lateMins : att.lunchLateMinutes,
              eveningLateMinutes:
                req.breakType === 'evening'
                  ? (att.eveningLateMinutes || 0) + lateMins
                  : att.eveningLateMinutes,
            },
          });
        }
      }
    });

    const isUndo = req.requestType === 'checkout_undo';
    const isEarlyCheckout = req.requestType === 'early_checkout';
    await Promise.all([
      ...(isEarlyCheckout
        ? [
            this.notifications.notifyEmployee(
              user.companyId,
              req.employeeId,
              'Early Check-Out Rejected',
              'Your early check-out request was rejected. Please complete your 8-hour shift or contact HR.',
              'error',
              {
                eventId: `early_checkout_request:${req.id}:rejected`,
                eventType: 'early_checkout_request.rejected',
                sourceEmployeeId: req.employeeId,
                sourceRequestId: req.id,
                speakText: 'Your early check-out request has been rejected.',
              },
            ),
          ]
        : [
            this.notifications.notifyEmployee(
              user.companyId,
              req.employeeId,
              isUndo ? 'Check-out undo Rejected' : 'Break Rejected',
              isUndo ? 'Your request has been rejected.' : 'Your break request has been rejected.',
              'error',
            ),
          ]),
      this.audit.log({
        companyId: user.companyId,
        actorId: user.id,
        actorRole: user.role,
        action: isEarlyCheckout
          ? 'attendance.early_checkout_rejected'
          : isUndo
            ? 'attendance.checkout_undo_rejected'
            : 'attendance.break_rejected',
        entityType: 'break_request',
        entityId: req.id,
        details: { employee_id: req.employeeId, request_type: req.requestType },
      }),
      this.redis?.invalidateCompanyDashboard(user.companyId),
    ]);
  }

  async resetLateCheckinTokens(
    user: AuthenticatedUser,
    employeeId?: string,
  ): Promise<{ reset_count: number; scope: 'all' | 'employee'; employee_id: string | null }> {
    const trimmedEmployeeId = employeeId?.trim();
    let resolvedEmployeeId: string | null = null;

    if (trimmedEmployeeId) {
      const emp = await this.prisma.employee.findFirst({
        where: isUuid(trimmedEmployeeId)
          ? { id: trimmedEmployeeId, companyId: user.companyId }
          : { employeeCode: trimmedEmployeeId, companyId: user.companyId },
        select: { id: true },
      });
      if (!emp) {
        throw new NotFoundException('Employee not found.');
      }
      resolvedEmployeeId = emp.id;
    }

    const clockInApprovalEventTypes = [
      'attendance_approval.created',
      'late_checkin_approval',
      'attendance_approval.approved',
      'attendance_approval.rejected',
    ];

    const deleted = await this.prisma.notification.deleteMany({
      where: {
        companyId: user.companyId,
        eventType: { in: clockInApprovalEventTypes },
        ...(resolvedEmployeeId
          ? {
              OR: [
                { sourceEmployeeId: resolvedEmployeeId },
                { userId: resolvedEmployeeId },
                { recipientId: resolvedEmployeeId },
              ],
            }
          : {}),
      },
    });

    await Promise.all([
      this.audit.log({
        companyId: user.companyId,
        actorId: user.id,
        actorRole: user.role,
        action: 'attendance.late_checkin_tokens_reset',
        entityType: resolvedEmployeeId ? 'employee' : 'company',
        entityId: resolvedEmployeeId || user.companyId,
        details: {
          scope: resolvedEmployeeId ? 'employee' : 'all',
          employee_id: resolvedEmployeeId,
          deleted_notifications: deleted.count,
        },
      }),
      this.redis?.delByPrefix(`notif:sum:${user.companyId}:`),
      this.redis?.invalidateCompanyDashboard(user.companyId),
    ]);

    return {
      reset_count: deleted.count,
      scope: resolvedEmployeeId ? 'employee' : 'all',
      employee_id: resolvedEmployeeId,
    };
  }
}
