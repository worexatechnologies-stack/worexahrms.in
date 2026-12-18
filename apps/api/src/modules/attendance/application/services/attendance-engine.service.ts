import { Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import {
  BullQueueService,
  HRMS_MAINTENANCE_QUEUE,
} from '../../../../infrastructure/queue/bull-queue.service';
import {
  DEFAULT_ATTENDANCE_SETTINGS,
  DEFAULT_GEOFENCE_RADIUS_METERS,
  DEFAULT_OFFICE_LOCATION,
  DEFAULT_REQUIRED_WORK_SECONDS,
} from '@hrms/shared';
import { PrismaService } from '../../../../infrastructure/database/prisma.service';
import { RedisService } from '../../../../infrastructure/cache/redis.service';
import { NotificationsService } from '../../../notifications/application/services/notifications.service';
import {
  formatDateIst,
  formatDateTimeIst,
  formatHmsFromSeconds,
  padTimeToHms,
  parseIstDateTime,
  timeIstString,
  todayIstString,
} from '../../../../shared/utils/response.util';
import { computeLiveWorkingDurations } from '../../algorithms/working-hours.calculator';

@Injectable()
export class AttendanceEngineService implements OnModuleInit {
  private readonly logger = new Logger(AttendanceEngineService.name);
  private maintenanceInFlight = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    @Optional() private readonly bullQueue?: BullQueueService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  onModuleInit(): void {
    this.bullQueue?.registerHandler(
      HRMS_MAINTENANCE_QUEUE,
      'attendance-engine-maintenance',
      async () => {
        await this.runScheduledMaintenance();
      },
    );
  }

  async getAttendanceSettings(companyId: string) {
    const saved = await this.prisma.companySetting.findUnique({
      where: { companyId_key: { companyId, key: 'attendance_settings' } },
    });
    const val = (saved?.value && typeof saved.value === 'object' ? saved.value : {}) as Record<
      string,
      any
    >;
    const savedLocations = Array.isArray(val.office_locations)
      ? val.office_locations
          .filter((l: any) => l && typeof l === 'object')
          .map((l: any) => ({
            name: String(l.name || 'Office').trim() || 'Office',
            lat: Number(l.lat),
            lng: Number(l.lng),
          }))
          .filter(
            (l: any) =>
              Number.isFinite(l.lat) &&
              Number.isFinite(l.lng) &&
              l.lat >= -90 &&
              l.lat <= 90 &&
              l.lng >= -180 &&
              l.lng <= 180 &&
              !(l.lat === 0 && l.lng === 0),
          )
      : [];
    const parsedRadius = Number(val.geofence_radius_meters);
    const geofenceRadius =
      Number.isFinite(parsedRadius) && parsedRadius > 0
        ? Math.round(parsedRadius)
        : DEFAULT_GEOFENCE_RADIUS_METERS;

    return {
      ...DEFAULT_ATTENDANCE_SETTINGS,
      ...val,
      auto_presence_pause_enabled: val.auto_presence_pause_enabled !== false,
      geofence_radius_meters: geofenceRadius,
      office_locations:
        savedLocations.length > 0 ? savedLocations : [{ ...DEFAULT_OFFICE_LOCATION }],
      devices: Array.isArray(val.devices) ? val.devices : [],
    };
  }

  async getAutoPauseOverridesForDate(
    companyId: string,
    dateStr = todayIstString(),
  ): Promise<Record<string, { date: string; by: string; by_name: string; reason: string; at: string }>> {
    if (typeof this.prisma.companySetting?.findUnique !== 'function') {
      return {};
    }
    const saved = await this.prisma.companySetting.findUnique({
      where: { companyId_key: { companyId, key: 'auto_pause_overrides' } },
    });
    const raw =
      saved?.value && typeof saved.value === 'object' && !Array.isArray(saved.value)
        ? (saved.value as Record<string, any>)
        : {};
    const active: Record<
      string,
      { date: string; by: string; by_name: string; reason: string; at: string }
    > = {};
    for (const [empId, entry] of Object.entries(raw)) {
      if (entry && typeof entry === 'object' && entry.date === dateStr) {
        active[empId] = {
          date: dateStr,
          by: String(entry.by || ''),
          by_name: String(entry.by_name || 'HR'),
          reason: String(entry.reason || ''),
          at: String(entry.at || ''),
        };
      }
    }
    return active;
  }

  async isAutoPauseOverridden(
    companyId: string,
    employeeId: string,
    dateStr = todayIstString(),
  ): Promise<boolean> {
    const overrides = await this.getAutoPauseOverridesForDate(companyId, dateStr);
    return Boolean(overrides[employeeId]);
  }

  async setAutoPauseOverride(
    companyId: string,
    employeeId: string,
    exempt: boolean,
    actor: { id: string; name?: string },
    reason?: string,
    dateStr = todayIstString(),
  ) {
    const current = await this.getAutoPauseOverridesForDate(companyId, dateStr);
    const next = { ...current };
    if (exempt) {
      next[employeeId] = {
        date: dateStr,
        by: actor.id,
        by_name: actor.name || 'HR',
        reason: (reason || 'Manual override by HR').trim().slice(0, 200),
        at: formatDateTimeIst(new Date()),
      };
    } else {
      delete next[employeeId];
    }

    if (typeof this.prisma.companySetting?.upsert === 'function') {
      await this.prisma.companySetting.upsert({
        where: { companyId_key: { companyId, key: 'auto_pause_overrides' } },
        create: {
          companyId,
          key: 'auto_pause_overrides',
          value: next,
          updatedBy: actor.id,
        },
        update: {
          value: next,
          updatedBy: actor.id,
        },
      });
    }

    return {
      employee_id: employeeId,
      exempt,
      date: dateStr,
      override: next[employeeId] ?? null,
    };
  }

  liveStartTimestamp(rec: any, nowMs: number): number {
    const dateStr = formatDateIst(rec.date);
    const sessionDt: Date | null = rec.lastResumedAt || rec.clockInAt || null;
    const sessionMs = sessionDt ? new Date(sessionDt).getTime() : 0;
    const checkInMs =
      dateStr && rec.checkIn ? parseIstDateTime(dateStr, rec.checkIn).getTime() : 0;

    const accumulated =
      (rec.accumulatedWorkSeconds || 0) +
      (rec.accumulatedMeetingSeconds || 0) +
      (rec.accumulatedLunchSeconds || 0) +
      (rec.accumulatedBreakSeconds || 0) +
      (rec.accumulatedExtendedBreakSeconds || 0);

    if (accumulated === 0 && checkInMs && (!sessionMs || sessionMs > checkInMs)) {
      return checkInMs;
    }
    return sessionMs || nowMs;
  }

  calcLiveDurations(rec: any, companySlug: string) {
    const dateStr = formatDateIst(rec.date);
    const breaksRaw = Array.isArray(rec.breaks) ? rec.breaks : [];
    const checkInIstMs =
      dateStr && rec.checkIn ? parseIstDateTime(dateStr, rec.checkIn).getTime() : null;
    const checkOutIstMs =
      dateStr && rec.checkOut ? parseIstDateTime(dateStr, rec.checkOut).getTime() : null;

    return computeLiveWorkingDurations({
      dateStr,
      checkIn: rec.checkIn,
      checkOut: rec.checkOut,
      isCheckedOut: rec.isCheckedOut,
      isPaused: rec.isPaused,
      pauseReason: rec.pauseReason,
      pausedAtMs: rec.pausedAt ? new Date(rec.pausedAt).getTime() : null,
      lastResumedAtMs: rec.lastResumedAt ? new Date(rec.lastResumedAt).getTime() : null,
      clockInAtMs: rec.clockInAt ? new Date(rec.clockInAt).getTime() : null,
      checkInIstMs,
      checkOutIstMs,
      activeActivityType: rec.activeActivityType,
      workMode: rec.workMode,
      accumulatedWorkSeconds: rec.accumulatedWorkSeconds,
      accumulatedMeetingSeconds: rec.accumulatedMeetingSeconds,
      accumulatedLunchSeconds: rec.accumulatedLunchSeconds,
      accumulatedBreakSeconds: rec.accumulatedBreakSeconds,
      accumulatedExtendedBreakSeconds: rec.accumulatedExtendedBreakSeconds,
      wfhWorkingSeconds: rec.wfhWorkingSeconds,
      officeWorkingSeconds: rec.officeWorkingSeconds,
      presencePauseSeconds: rec.presencePauseSeconds,
      requiredWorkSeconds: rec.requiredWorkSeconds,
      source: rec.source ?? null,
      breaks: breaksRaw,
      companySlug,
    });
  }

  transitionActivityFields(rec: any, newType: string, now: Date) {
    if (rec.isCheckedOut) return {};
    const nowMs = now.getTime();
    const lastResumedMs = this.liveStartTimestamp(rec, nowMs);
    const delta = Math.max(0, Math.floor((nowMs - lastResumedMs) / 1000));
    const activeType = rec.activeActivityType || 'working';

    let work = rec.accumulatedWorkSeconds || 0;
    let meeting = rec.accumulatedMeetingSeconds || 0;
    let lunch = rec.accumulatedLunchSeconds || 0;
    let brk = rec.accumulatedBreakSeconds || 0;
    let wfh = rec.wfhWorkingSeconds || 0;
    let office = rec.officeWorkingSeconds || 0;
    let presencePause = rec.presencePauseSeconds || 0;

    if (activeType === 'working') {
      work += delta;
      if ((rec.workMode || 'office') === 'wfh') wfh += delta;
      else office += delta;
    } else if (activeType === 'meeting') {
      meeting += delta;
      if ((rec.workMode || 'office') === 'wfh') wfh += delta;
      else office += delta;
    } else if (activeType === 'lunch') {
      lunch += delta;
    } else if (activeType === 'break') {
      brk += delta;
    } else if (activeType === 'pause') {
      brk += delta;
      if (rec.pausedBy === 'system') {
        presencePause += delta;
      }
    }

    return {
      accumulatedWorkSeconds: work,
      accumulatedMeetingSeconds: meeting,
      accumulatedLunchSeconds: lunch,
      accumulatedBreakSeconds: brk,
      wfhWorkingSeconds: wfh,
      officeWorkingSeconds: office,
      presencePauseSeconds: presencePause,
      activeActivityType: newType,
      lastResumedAt: now,
      isPaused: false,
      hrTimerPaused: false,
      hrPauseStartedAt: null,
      hrPauseReason: null,
      hrPauseBy: null,
      hrPauseByName: null,
      pausedAt: null,
      pausedBy: null,
      pauseReason: null,
      ...(newType === 'working' ? { breakStartTime: null } : {}),
    };
  }

  formatAttendanceRecord(
    rec: any,
    companySlug: string,
    attachedBreaks?: Array<{ break_type: string; started_at: string; ended_at: string; status: string }>,
    autoPauseOverridden = false,
  ) {
    const live = this.calcLiveDurations(rec, companySlug);
    const requiredWorkSeconds =
      Number(rec.requiredWorkSeconds) > 0
        ? Number(rec.requiredWorkSeconds)
        : DEFAULT_REQUIRED_WORK_SECONDS;
    const remainingWorkSeconds = Math.max(
      0,
      requiredWorkSeconds - live.live_productive_working_seconds,
    );
    const checkoutEligible =
      companySlug === 'viyana' ||
      Boolean(rec.isCheckedOut || rec.checkOut) ||
      live.live_productive_working_seconds >= requiredWorkSeconds;
    const isPaused =
      rec.isPaused && rec.pauseReason === 'Auto-Paused: System Sleep / Inactivity'
        ? false
        : Boolean(rec.isPaused);

    return {
      id: rec.id,
      _id: rec.id,
      employee_id: rec.employeeId,
      date: formatDateIst(rec.date),
      check_in: rec.checkIn ?? null,
      check_out: rec.checkOut ?? null,
      status: rec.status,
      late_minutes: rec.lateMinutes ?? 0,
      lunch_late_minutes: rec.lunchLateMinutes ?? 0,
      evening_late_minutes: rec.eveningLateMinutes ?? 0,
      break_start_time: rec.breakStartTime ?? null,
      mode: rec.mode ?? 'office',
      work_mode: rec.workMode ?? 'office',
      wfh_request_id: rec.wfhRequestId ?? null,
      daily_task_update: rec.dailyTaskUpdate ?? null,
      task_status: rec.taskStatus ?? null,
      source: rec.source ?? null,
      active_activity_type: rec.activeActivityType ?? 'working',
      clock_in_at: rec.clockInAt ? formatDateTimeIst(rec.clockInAt) : null,
      checkout_at: rec.checkoutAt ? formatDateTimeIst(rec.checkoutAt) : null,
      last_resumed_at: rec.lastResumedAt ? formatDateTimeIst(rec.lastResumedAt) : null,
      is_checked_in: Boolean(rec.isCheckedIn),
      is_checked_out: Boolean(rec.isCheckedOut || rec.checkOut),
      accumulated_work_seconds: rec.accumulatedWorkSeconds ?? 0,
      accumulated_meeting_seconds: rec.accumulatedMeetingSeconds ?? 0,
      accumulated_lunch_seconds: rec.accumulatedLunchSeconds ?? 0,
      accumulated_break_seconds: rec.accumulatedBreakSeconds ?? 0,
      accumulated_extended_break_seconds: rec.accumulatedExtendedBreakSeconds ?? 0,
      wfh_working_seconds: rec.wfhWorkingSeconds ?? 0,
      office_working_seconds: rec.officeWorkingSeconds ?? 0,
      presence_pause_seconds: rec.presencePauseSeconds ?? 0,
      required_work_seconds: requiredWorkSeconds,
      remaining_work_seconds: remainingWorkSeconds,
      checkout_eligible: checkoutEligible,
      is_paused: isPaused,
      hr_timer_paused: isPaused ? Boolean(rec.hrTimerPaused) : false,
      hr_pause_started_at: rec.hrPauseStartedAt ? formatDateTimeIst(rec.hrPauseStartedAt) : null,
      hr_pause_reason: isPaused ? rec.hrPauseReason ?? null : null,
      hr_pause_by: isPaused ? rec.hrPauseBy ?? null : null,
      hr_pause_by_name: isPaused ? rec.hrPauseByName ?? null : null,
      paused_at: isPaused && rec.pausedAt ? formatDateTimeIst(rec.pausedAt) : null,
      paused_by: isPaused ? rec.pausedBy ?? null : null,
      pause_reason: isPaused ? rec.pauseReason ?? null : null,
      auto_pause_overridden: autoPauseOverridden,
      checkin_lat: rec.checkinLat !== null ? Number(rec.checkinLat) : null,
      checkin_lng: rec.checkinLng !== null ? Number(rec.checkinLng) : null,
      checkin_accuracy: rec.checkinAccuracy ?? null,
      checkin_location: rec.checkinLocation ?? null,
      checkin_device: rec.checkinDevice ?? null,
      checkin_user_agent: rec.checkinUserAgent ?? null,
      breaks: attachedBreaks ?? (Array.isArray(rec.breaks) ? rec.breaks : []),
      created_at: formatDateTimeIst(rec.createdAt),
      ...live,
    };
  }

  async startBreakSessionForAttendance(
    companyId: string,
    companySlug: string,
    rec: any,
    breakType: string,
    durationMinutes: number,
    startDate: Date,
  ) {
    const active = await this.prisma.breakSession.findFirst({
      where: {
        companyId,
        employeeId: rec.employeeId,
        attendanceId: rec.id,
        status: { in: ['active', 'extended'] },
      },
    });
    if (active) return null;

    if (breakType !== 'manual') {
      const existing = await this.prisma.breakSession.findFirst({
        where: {
          companyId,
          employeeId: rec.employeeId,
          attendanceId: rec.id,
          breakType,
        },
      });
      if (existing) return null;
    }

    const expectedEndAt = new Date(startDate.getTime() + durationMinutes * 60 * 1000);
    const session = await this.prisma.breakSession.create({
      data: {
        companyId,
        employeeId: rec.employeeId,
        attendanceId: rec.id,
        breakType,
        startedAt: startDate,
        expectedEndAt,
        status: 'active',
      },
    });

    const trans = this.transitionActivityFields(
      rec,
      breakType === 'lunch' ? 'lunch' : 'break',
      startDate,
    );
    const merged = { ...rec, ...trans, breakStartTime: timeIstString(startDate) };
    const live = this.calcLiveDurations(merged, companySlug);

    await this.prisma.attendanceRecord.update({
      where: { id: rec.id },
      data: {
        ...trans,
        breakStartTime: timeIstString(startDate),
        totalBreakSeconds: live.total_break_seconds,
        workingHours: live.working_hours,
        workedSeconds: live.worked_seconds,
      },
    });

    await this.notifications.notifyEmployee(
      companyId,
      rec.employeeId,
      'Break Started',
      'Your break has started.',
      'info',
      {
        eventId: `break_start:${rec.employeeId}:${todayIstString()}:${breakType}:${Date.now()}`,
        eventType: 'break.started',
        speakText: 'Your break has started.',
      },
    );

    return session;
  }

  private resolveWindowDurationMinutes(
    startHm: string | undefined,
    endHm: string | undefined,
    configuredMin: unknown,
    fallbackMin: number,
  ): number {
    const startParts = String(startHm || '').split(':').map(Number);
    const endParts = String(endHm || '').split(':').map(Number);
    let windowSpan = 0;
    if (
      startParts.length >= 2 &&
      endParts.length >= 2 &&
      Number.isFinite(startParts[0]) &&
      Number.isFinite(startParts[1]) &&
      Number.isFinite(endParts[0]) &&
      Number.isFinite(endParts[1])
    ) {
      const startTotal = startParts[0] * 60 + startParts[1];
      const endTotal = endParts[0] * 60 + endParts[1];
      if (endTotal > startTotal) {
        windowSpan = endTotal - startTotal;
      }
    }
    if (configuredMin !== undefined && configuredMin !== null && String(configuredMin).trim() !== '') {
      const n = Number(configuredMin);
      if (Number.isFinite(n)) {
        if (n <= 0) return 0;
        return windowSpan > 0 ? Math.min(Math.trunc(n), windowSpan) : Math.trunc(n);
      }
    }
    return windowSpan > 0 ? windowSpan : fallbackMin;
  }

  private async completeExpiredBreakSession(
    companyId: string,
    companySlug: string,
    rec: any,
    session: any,
    endAt: Date,
  ): Promise<any> {
    if (typeof this.prisma.breakSession?.updateMany === 'function') {
      const claimed = await this.prisma.breakSession.updateMany({
        where: {
          id: session.id,
          companyId,
          status: { in: ['active', 'extended'] },
        },
        data: {
          endedAt: endAt,
          lateReturnMinutes: 0,
          status: 'completed',
        },
      });
      if (claimed.count === 0) {
        return this.prisma.attendanceRecord.findUnique({ where: { id: rec.id } }) ?? rec;
      }
    } else if (typeof this.prisma.breakSession?.update === 'function') {
      await this.prisma.breakSession.update({
        where: { id: session.id },
        data: {
          endedAt: endAt,
          lateReturnMinutes: 0,
          status: 'completed',
        },
      });
    }

    const activeType = rec.activeActivityType || 'working';
    let updatedRec = rec;
    if (activeType === 'lunch' || activeType === 'break') {
      const trans = this.transitionActivityFields(rec, 'working', endAt);
      const merged = { ...rec, ...trans, breakStartTime: null };
      const live = this.calcLiveDurations(merged, companySlug);
      updatedRec = await this.prisma.attendanceRecord.update({
        where: { id: rec.id },
        data: {
          ...trans,
          breakStartTime: null,
          totalBreakSeconds: live.total_break_seconds,
          workingHours: live.working_hours,
          workedSeconds: live.worked_seconds,
        },
      });
    } else if (rec.breakStartTime) {
      updatedRec = await this.prisma.attendanceRecord.update({
        where: { id: rec.id },
        data: { breakStartTime: null },
      });
    }

    const breakLabel =
      session.breakType === 'lunch'
        ? 'Lunch Break'
        : session.breakType === 'evening'
          ? 'Tea / Evening Break'
          : 'Break';

    await this.notifications
      .notifyEmployee(
        companyId,
        rec.employeeId,
        'Break Ended',
        `Your ${breakLabel.toLowerCase()} has ended. Your work timer resumed automatically.`,
        'success',
        {
          eventId: `break_auto_end:${session.id}`,
          eventType: 'break.ended',
          sourceEmployeeId: rec.employeeId,
          sourceRequestId: session.id,
          speakText: `Your ${breakLabel.toLowerCase()} has ended and your work timer has resumed.`,
        },
      )
      .catch(() => undefined);

    await this.redis?.invalidateCompanyDashboard(companyId).catch(() => undefined);
    return updatedRec;
  }

  async syncAutoBreaksForEmployee(
    companyId: string,
    companySlug: string,
    employeeId: string,
    existingRec?: any,
  ): Promise<any | null> {
    if (companySlug === 'viyana') return existingRec ?? null;

    const today = todayIstString();
    const todayDate = new Date(`${today}T00:00:00.000Z`);
    let rec =
      existingRec ??
      (await this.prisma.attendanceRecord.findFirst({
        where: { companyId, employeeId, date: todayDate },
      }));

    if (
      !rec ||
      !rec.checkIn ||
      rec.checkOut ||
      rec.isCheckedOut ||
      rec.hrForceStopped ||
      rec.hrTimerPaused ||
      (rec.isPaused && rec.pauseReason !== 'Auto-Paused: System Sleep / Inactivity')
    ) {
      return rec ?? null;
    }

    const cfg = await this.getAttendanceSettings(companyId);
    const now = new Date();
    const lunchStart = parseIstDateTime(today, `${cfg.lunch_start || '13:30'}:00`);
    const eveningStart = parseIstDateTime(today, `${cfg.evening_start || '16:30'}:00`);
    const earliestWindowStart = lunchStart < eveningStart ? lunchStart : eveningStart;
    const isOnBreak =
      Boolean(rec.breakStartTime) ||
      rec.activeActivityType === 'lunch' ||
      rec.activeActivityType === 'break';

    if (!isOnBreak && now < earliestWindowStart) return rec;

    const active = await this.prisma.breakSession.findFirst({
      where: {
        companyId,
        employeeId,
        attendanceId: rec.id,
        status: { in: ['active', 'extended'] },
      },
    });

    if (active) {
      if (active.expectedEndAt && now >= active.expectedEndAt) {
        rec = await this.completeExpiredBreakSession(
          companyId,
          companySlug,
          rec,
          active,
          active.expectedEndAt,
        );
      } else {
        const activeType = rec.activeActivityType || 'working';
        const breakState = active.breakType === 'lunch' ? 'lunch' : 'break';
        if (activeType !== 'meeting' && activeType !== breakState) {
          const startedAt = active.startedAt > now ? now : active.startedAt;
          const trans = this.transitionActivityFields(rec, breakState, startedAt);
          const merged = { ...rec, ...trans, breakStartTime: timeIstString(startedAt) };
          const live = this.calcLiveDurations(merged, companySlug);
          return this.prisma.attendanceRecord.update({
            where: { id: rec.id },
            data: {
              ...trans,
              breakStartTime: timeIstString(startedAt),
              totalBreakSeconds: live.total_break_seconds,
              workingHours: live.working_hours,
              workedSeconds: live.worked_seconds,
            },
          });
        }
        return rec;
      }
    }

    const windows = [
      {
        type: 'lunch',
        start: cfg.lunch_start || '13:30',
        duration: this.resolveWindowDurationMinutes(
          cfg.lunch_start,
          cfg.lunch_end,
          cfg.lunch_duration_min,
          60,
        ),
      },
      {
        type: 'evening',
        start: cfg.evening_start || '16:30',
        duration: this.resolveWindowDurationMinutes(
          cfg.evening_start,
          cfg.evening_end,
          cfg.evening_duration_min,
          30,
        ),
      },
    ];

    const checkInDt = parseIstDateTime(today, rec.checkIn);
    for (const w of windows) {
      if (w.duration <= 0) continue;
      const startDt = parseIstDateTime(today, `${w.start}:00`);
      const endDt = new Date(startDt.getTime() + w.duration * 60 * 1000);
      if (now < startDt) continue;
      if (startDt < checkInDt) continue;

      const existing = await this.prisma.breakSession.findFirst({
        where: { companyId, employeeId, attendanceId: rec.id, breakType: w.type },
      });
      if (existing) continue;

      const createdSession = await this.startBreakSessionForAttendance(
        companyId,
        companySlug,
        rec,
        w.type,
        w.duration,
        startDt,
      );
      const updatedRec =
        (await this.prisma.attendanceRecord.findUnique({ where: { id: rec.id } })) ?? rec;

      if (createdSession && now >= endDt) {
        rec = await this.completeExpiredBreakSession(
          companyId,
          companySlug,
          updatedRec,
          createdSession,
          endDt,
        );
        continue;
      }

      return updatedRec;
    }

    return rec;
  }

  async markMissedAttendanceAbsent(companyId: string, companySlug: string): Promise<void> {
    if (companySlug === 'viyana') return;

    const today = todayIstString();
    const todayDate = new Date(`${today}T00:00:00.000Z`);

    const lastCheck = await this.prisma.companySetting.findUnique({
      where: { companyId_key: { companyId, key: 'last_absence_check_date' } },
    });
    if (lastCheck?.value === today) return;

    const cfg = await this.getAttendanceSettings(companyId);
    const cutoffDt = parseIstDateTime(today, `${cfg.absence_mark_after || '13:00'}:00`);
    if (new Date() < cutoffDt) return;

    const dayIst = new Date(`${today}T12:00:00+05:30`);
    const dow = dayIst.getUTCDay(); // 0=Sun, 6=Sat
    if (dow === 0) return;
    if (dow === 6) {
      const dayOfMonth = Number(today.slice(8, 10));
      const satNum = Math.ceil(dayOfMonth / 7);
      if (satNum !== 3 && satNum !== 4) return;
    }

    const holiday = await this.prisma.holiday.findFirst({
      where: { companyId, date: todayDate },
    });
    if (holiday) return;

    const [onLeave, activeEmployees, existingToday] = await Promise.all([
      this.prisma.leave.findMany({
        where: {
          companyId,
          status: 'approved',
          startDate: { lte: todayDate },
          endDate: { gte: todayDate },
        },
        select: { employeeId: true },
      }),
      this.prisma.employee.findMany({
        where: { companyId, status: { equals: 'active', mode: 'insensitive' } },
        select: { id: true },
      }),
      this.prisma.attendanceRecord.findMany({
        where: { companyId, date: todayDate },
        select: { employeeId: true },
      }),
    ]);

    const leaveIds = new Set(onLeave.map((l) => l.employeeId));
    const existingIds = new Set(existingToday.map((a) => a.employeeId));

    const toInsert = activeEmployees
      .filter((e) => !leaveIds.has(e.id) && !existingIds.has(e.id))
      .map((e) => ({
        companyId,
        employeeId: e.id,
        date: todayDate,
        status: 'absent',
        lateMinutes: 0,
        source: 'automatic',
        isCheckedIn: false,
        isCheckedOut: false,
      }));

    if (toInsert.length > 0) {
      await this.prisma.attendanceRecord.createMany({
        data: toInsert,
        skipDuplicates: true,
      });
    }

    await this.prisma.companySetting.upsert({
      where: { companyId_key: { companyId, key: 'last_absence_check_date' } },
      create: { companyId, key: 'last_absence_check_date', value: today },
      update: { value: today },
    });
  }

  async closeAllOpenSessions(companyId: string, companySlug: string): Promise<void> {
    await this.markMissedAttendanceAbsent(companyId, companySlug).catch((err) => {
      this.logger.warn(`Auto-absent failed for ${companySlug}: ${(err as Error).message}`);
    });

    const today = todayIstString();
    const todayDate = new Date(`${today}T00:00:00.000Z`);
    const now = new Date();

    if (companySlug !== 'viyana') {
      const todayOpenRecs = await this.prisma.attendanceRecord.findMany({
        where: {
          companyId,
          date: todayDate,
          checkIn: { not: null },
          checkOut: null,
          isCheckedOut: false,
        },
        take: 500,
      });
      const BREAK_SYNC_CHUNK = 10;
      for (let i = 0; i < todayOpenRecs.length; i += BREAK_SYNC_CHUNK) {
        const chunk = todayOpenRecs.slice(i, i + BREAK_SYNC_CHUNK);
        await Promise.allSettled(
          chunk.map((r) => this.syncAutoBreaksForEmployee(companyId, companySlug, r.employeeId, r)),
        );
      }
    }

    const cutoffToday = parseIstDateTime(today, '21:30:00');
    const dateFilter = now >= cutoffToday ? { lte: todayDate } : { lt: todayDate };

    const openRecs = await this.prisma.attendanceRecord.findMany({
      where: {
        companyId,
        checkIn: { not: null },
        checkOut: null,
        isCheckedOut: false,
        date: dateFilter,
      },
      include: { breakSessions: true },
      orderBy: { date: 'asc' },
      take: 500,
    });

    const CHUNK_SIZE = 10;
    for (let i = 0; i < openRecs.length; i += CHUNK_SIZE) {
      const chunk = openRecs.slice(i, i + CHUNK_SIZE);
      await Promise.allSettled(chunk.map((rec) => this.closeSingleOpenSession(companyId, rec)));
    }
  }

  private async closeSingleOpenSession(companyId: string, rec: any): Promise<void> {
    const recDateStr = formatDateIst(rec.date);
    const cutoffForRec = parseIstDateTime(recDateStr, '21:30:00');
    let totalBreakSecs = 0;
    let lunchBreakSecs = 0;
    const openBreakIds: string[] = [];

    for (const b of rec.breakSessions) {
      const dur = b.endedAt
        ? Math.max(0, Math.floor((b.endedAt.getTime() - b.startedAt.getTime()) / 1000))
        : Math.max(0, Math.floor((cutoffForRec.getTime() - b.startedAt.getTime()) / 1000));
      totalBreakSecs += dur;
      if (String(b.breakType || '').toLowerCase() === 'lunch') {
        lunchBreakSecs += dur;
      }
      if (!b.endedAt) {
        openBreakIds.push(b.id);
      }
    }

    if (openBreakIds.length > 0) {
      if (typeof this.prisma.breakSession?.updateMany === 'function') {
        await this.prisma.breakSession.updateMany({
          where: { id: { in: openBreakIds } },
          data: { endedAt: cutoffForRec, status: 'completed' },
        });
      } else {
        for (const id of openBreakIds) {
          await this.prisma.breakSession.update({
            where: { id },
            data: { endedAt: cutoffForRec, status: 'completed' },
          });
        }
      }
    }

    const checkInDt = parseIstDateTime(recDateStr, rec.checkIn || '09:00:00');
    let effectivePresencePauseSecs = rec.presencePauseSeconds || 0;
    let openOtherPauseSecs = 0;
    if (
      rec.isPaused &&
      rec.pausedAt &&
      rec.pauseReason !== 'Auto-Paused: System Sleep / Inactivity'
    ) {
      const openPauseDelta = Math.max(
        0,
        Math.floor((cutoffForRec.getTime() - new Date(rec.pausedAt).getTime()) / 1000),
      );
      if (rec.pauseReason === 'Presence Paused: HRMS tab closed or screen locked') {
        effectivePresencePauseSecs += openPauseDelta;
      } else {
        openOtherPauseSecs += openPauseDelta;
      }
    }
    const effectiveLunchSecs = Math.max(lunchBreakSecs, rec.accumulatedLunchSeconds || 0);
    const nonWorkingPauseSecs = effectiveLunchSecs + effectivePresencePauseSecs + openOtherPauseSecs;
    const netSecs = Math.max(
      0,
      Math.floor((cutoffForRec.getTime() - checkInDt.getTime()) / 1000) - nonWorkingPauseSecs,
    );
    const workingHours = `${String(Math.floor(netSecs / 3600)).padStart(2, '0')}:${String(
      Math.floor((netSecs % 3600) / 60),
    ).padStart(2, '0')}`;

    await this.prisma.attendanceRecord.update({
      where: { id: rec.id },
      data: {
        checkOut: '21:30:00',
        checkoutAt: cutoffForRec,
        isCheckedOut: true,
        activeActivityType: 'CHECKED_OUT',
        workingHours,
        workedSeconds: netSecs,
        status: 'requires_review',
        breakStartTime: null,
        totalBreakSeconds: totalBreakSecs,
        presencePauseSeconds: effectivePresencePauseSecs,
        isPaused: false,
        hrTimerPaused: false,
        pausedAt: null,
        pausedBy: null,
        pauseReason: null,
      },
    });

    const existingNotif = await this.prisma.notification.findFirst({
      where: {
        companyId,
        role: 'hr',
        sourceEmployeeId: rec.employeeId,
        eventType: 'open_attendance_auto_closed',
        metadata: { path: ['closed_date'], equals: recDateStr },
      },
    });

    if (!existingNotif) {
      const [msg, speak] = await this.notifications.cleanHrEmployeeMessage(
        companyId,
        rec.employeeId,
        'attendance was automatically closed for review',
      );
      await this.notifications.notifyHr(
        companyId,
        'Attendance Technical Issue',
        msg,
        'warning',
        {
          eventId: `auto_close:${rec.employeeId}:${recDateStr}:created`,
          eventType: 'open_attendance_auto_closed',
          sourceEmployeeId: rec.employeeId,
          speakText: speak,
          closed_date: recDateStr,
        },
      );
      await this.notifications.notifyEmployee(
        companyId,
        rec.employeeId,
        'Attendance Technical Issue',
        `Technical issue, no need to worry. Your attendance for ${recDateStr} was closed at 9:30 PM for review.`,
        'warning',
        {
          eventId: `auto_close_emp:${rec.employeeId}:${recDateStr}:created`,
          eventType: 'open_attendance_auto_closed_emp',
          speakText:
            'Technical issue, no need to worry. Your attendance was closed at 9:30 PM for review.',
        },
      );
    }
  }

  @Cron('*/5 * * * *')
  async scheduledMaintenance(): Promise<void> {
    if (
      process.env.NODE_ENV === 'test' ||
      String(process.env.ENABLE_CRON || '').toLowerCase() === 'false'
    ) {
      return;
    }

    if (this.bullQueue) {
      await this.bullQueue.enqueue(
        HRMS_MAINTENANCE_QUEUE,
        'attendance-engine-maintenance',
        { triggeredAt: new Date().toISOString() },
        {
          jobId: `maintenance_${Math.floor(Date.now() / 60000)}`,
          removeOnComplete: true,
          removeOnFail: 25,
        },
      );
      return;
    }

    await this.runScheduledMaintenance();
  }

  private async executeMaintenanceSweep(): Promise<void> {
    const companies = await this.prisma.company.findMany({ where: { active: true } });
    const COMPANY_CHUNK_SIZE = 10;
    for (let i = 0; i < companies.length; i += COMPANY_CHUNK_SIZE) {
      const chunk = companies.slice(i, i + COMPANY_CHUNK_SIZE);
      await Promise.allSettled(
        chunk.map((c) =>
          this.closeAllOpenSessions(c.id, c.slug).catch((err) => {
            this.logger.warn(`Cron failed for ${c.slug}: ${(err as Error).message}`);
          }),
        ),
      );
    }
  }

  async runScheduledMaintenance(): Promise<void> {
    if (this.maintenanceInFlight) {
      return;
    }
    this.maintenanceInFlight = true;
    try {
      const redisLockKey = 'lock:attendance:maintenance';
      if (typeof this.redis?.acquireDistributedLock === 'function') {
        const lockToken = await this.redis.acquireDistributedLock(redisLockKey, 240_000);
        if (lockToken === null) {
          return;
        }
        if (typeof lockToken === 'string') {
          try {
            await this.executeMaintenanceSweep();
          } finally {
            await this.redis.releaseDistributedLock(redisLockKey, lockToken);
          }
          return;
        }
      }

      if (typeof this.prisma?.$transaction === 'function') {
        await this.prisma.$transaction(async (tx: any) => {
          if (typeof tx?.$queryRaw === 'function') {
            const rows = await tx.$queryRaw<Array<{ acquired: boolean }>>`
              SELECT pg_try_advisory_xact_lock(hashtext('hrms:attendance:maintenance')) AS acquired
            `;
            if (!rows?.[0]?.acquired) {
              return;
            }
          }
          await this.executeMaintenanceSweep();
        });
        return;
      }

      await this.executeMaintenanceSweep();
    } finally {
      this.maintenanceInFlight = false;
    }
  }

  async attachBreakSessionsMap(companyId: string, attendanceIds: string[]) {
    const map = new Map<
      string,
      Array<{ break_type: string; started_at: string; ended_at: string; status: string }>
    >();
    if (attendanceIds.length === 0) return map;

    const sessions = await this.prisma.breakSession.findMany({
      where: { companyId, attendanceId: { in: attendanceIds } },
      orderBy: { startedAt: 'asc' },
    });

    for (const bs of sessions) {
      const sTime = timeIstString(bs.startedAt).slice(0, 5);
      const eTime = bs.endedAt ? timeIstString(bs.endedAt).slice(0, 5) : '';
      const arr = map.get(bs.attendanceId) ?? [];
      arr.push({
        break_type: bs.breakType || 'break',
        started_at: sTime,
        ended_at: eTime,
        status: bs.status || 'completed',
      });
      map.set(bs.attendanceId, arr);
    }
    return map;
  }

  padTime(t: string): string {
    return padTimeToHms(t);
  }
}
