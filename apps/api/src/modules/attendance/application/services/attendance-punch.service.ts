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
import * as crypto from 'crypto';
import {
  ALLOWED_ATTENDANCE_STATUSES,
  ALLOWED_BREAK_MINUTES,
  DEFAULT_REQUIRED_WORK_SECONDS,
} from '@hrms/shared';
import {
  buildMonthlyAttendanceMatrixWorkbookBuffer,
  MonthlyAttendanceCode,
  MonthlyAttendanceDayHeader,
  MonthlyAttendanceEmployeeRow,
} from '../../infrastructure/excel/monthly-attendance-excel.exporter';
import { PrismaService } from '../../../../infrastructure/database/prisma.service';
import { RedisService } from '../../../../infrastructure/cache/redis.service';
import { NotificationsService } from '../../../notifications/application/services/notifications.service';
import { AuditService } from '../../../../infrastructure/logging/audit.service';
import { AuthenticatedUser, isManagementRole } from '../../../../core/decorators/current-user.decorator';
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
import { getMonthlyLateCheckinQuota } from '../../../../shared/utils/late-checkin-quota.util';
import { AttendanceEngineService } from './attendance-engine.service';

@Injectable()
export class AttendancePunchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly engine: AttendanceEngineService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  private deviceSummary(body: Record<string, any>, ua = ''): string {
    const src = String(body.device || ua || 'Unknown').slice(0, 255);
    for (const kw of ['Android', 'iPhone', 'iPad', 'Windows', 'Mac', 'Linux']) {
      if (src.toLowerCase().includes(kw.toLowerCase())) return `${kw} device`;
    }
    return src || 'Unknown device';
  }

  private parseManualBreaks(breaksRaw: unknown): Array<{
    break_type: string;
    started_at: string;
    ended_at: string;
  }> {
    if (!Array.isArray(breaksRaw)) return [];
    if (breaksRaw.length > 20) {
      throw new BadRequestException('Maximum 20 break entries allowed.');
    }
    const timeRegex = /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/;
    const out: Array<{ break_type: string; started_at: string; ended_at: string }> = [];
    for (const b of breaksRaw) {
      if (!b || typeof b !== 'object') continue;
      let type = String((b as any).break_type || 'break');
      if (!['lunch', 'evening', 'break', 'manual'].includes(type)) type = 'break';
      const s = String((b as any).started_at || '').trim();
      const e = String((b as any).ended_at || '').trim();
      if (!s || !e) continue;
      if (!timeRegex.test(s) || !timeRegex.test(e)) {
        throw new BadRequestException('Invalid break time format. Expected HH:MM or HH:MM:SS.');
      }
      out.push({
        break_type: type,
        started_at: padTimeToHms(s),
        ended_at: padTimeToHms(e),
      });
    }
    return out;
  }

  private manualBreakSeconds(
    breaks: Array<{ break_type?: string; started_at: string; ended_at: string }>,
    onlyLunch = false,
  ): number {
    let total = 0;
    const baseDate = '2026-01-01';
    for (const b of breaks) {
      if (onlyLunch && String(b.break_type || '').toLowerCase() !== 'lunch') {
        continue;
      }
      const sMs = parseIstDateTime(baseDate, b.started_at).getTime();
      const eMs = parseIstDateTime(baseDate, b.ended_at).getTime();
      let d = Math.floor((eMs - sMs) / 1000);
      if (d < 0) d += 86400;
      if (d > 0) total += d;
    }
    return total;
  }

  private manualNetHours(
    checkIn: string,
    checkOut: string,
    lunchBreakSecs: number,
  ): { hours: string; workedSecs: number } {
    const baseDate = '2026-01-01';
    const sMs = parseIstDateTime(baseDate, checkIn).getTime();
    const eMs = parseIstDateTime(baseDate, checkOut).getTime();
    let gross = Math.floor((eMs - sMs) / 1000);
    if (gross < 0) gross += 86400;
    const workedSecs = Math.max(0, gross - Math.max(0, lunchBreakSecs || 0));
    return { hours: formatHmsFromSeconds(workedSecs), workedSecs };
  }

  private async syncManualBreakSessions(
    companyId: string,
    employeeId: string,
    attendanceId: string,
    dateStr: string,
    breaks: Array<{ break_type: string; started_at: string; ended_at: string }>,
  ) {
    await this.prisma.breakSession.deleteMany({
      where: { companyId, attendanceId, source: 'manual' },
    });
    for (const b of breaks) {
      await this.prisma.breakSession.create({
        data: {
          companyId,
          employeeId,
          attendanceId,
          breakType: b.break_type,
          startedAt: parseIstDateTime(dateStr, b.started_at),
          expectedEndAt: parseIstDateTime(dateStr, b.ended_at),
          endedAt: parseIstDateTime(dateStr, b.ended_at),
          status: 'completed',
          source: 'manual',
        },
      });
    }
  }

  async getTodayForEmployee(user: AuthenticatedUser) {
    const today = todayIstString();
    const todayDate = new Date(`${today}T00:00:00.000Z`);
    const rec = await this.engine.syncAutoBreaksForEmployee(
      user.companyId,
      user.companySlug,
      user.id,
    );
    if (!rec) return null;

    const breaksMap = await this.engine.attachBreakSessionsMap(user.companyId, [rec.id]);
    const manualBreaks = Array.isArray(rec.breaks) && rec.breaks.length > 0 ? rec.breaks : undefined;
    return this.engine.formatAttendanceRecord(
      rec,
      user.companySlug,
      manualBreaks ?? breaksMap.get(rec.id) ?? [],
    );
  }

  async list(
    user: AuthenticatedUser,
    query: {
      page?: string;
      per_page?: string;
      date?: string;
      status?: string;
      employee_id?: string;
      search?: string;
    },
  ) {
    const rawPage = Number(query.page);
    const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
    const rawPerPage = Number(query.per_page);
    const perPage = Number.isInteger(rawPerPage) ? Math.min(200, Math.max(10, rawPerPage)) : 50;
    const skip = (page - 1) * perPage;

    const where: any = { companyId: user.companyId };
    if (query.date?.trim()) {
      const dateStr = query.date.trim().slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
        throw new BadRequestException('Invalid date format. Expected YYYY-MM-DD.');
      }
      const parsedDate = new Date(`${dateStr}T00:00:00.000Z`);
      if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== dateStr) {
        throw new BadRequestException('Invalid calendar date.');
      }
      where.date = parsedDate;
    }

    if (isManagementRole(user.role)) {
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
            return { records: [], pagination: { page, total: 0, per_page: perPage } };
          }
          where.employeeId = legacyEmp.id;
        }
      }
      if (query.status?.trim()) {
        where.status =
          query.status.trim() === 'present'
            ? { not: 'absent' }
            : query.status.trim();
      }
      if (query.search?.trim()) {
        const s = query.search.trim();
        where.employee = {
          OR: [
            { name: { contains: s, mode: 'insensitive' } },
            { employeeCode: { contains: s, mode: 'insensitive' } },
            { department: { contains: s, mode: 'insensitive' } },
          ],
        };
      }

      const [total, rows] = await Promise.all([
        this.prisma.attendanceRecord.count({ where }),
        this.prisma.attendanceRecord.findMany({
          where,
          include: {
            employee: {
              select: {
                name: true,
                employeeCode: true,
                department: true,
                designation: true,
                profileImage: true,
              },
            },
          },
          orderBy: [{ date: 'desc' }, { checkIn: 'desc' }],
          skip,
          take: perPage,
        }),
      ]);

      const today = todayIstString();
      const syncedRows: any[] = new Array(rows.length);
      const SYNC_CHUNK_SIZE = 10;
      for (let i = 0; i < rows.length; i += SYNC_CHUNK_SIZE) {
        const chunk = rows.slice(i, i + SYNC_CHUNK_SIZE);
        const syncedChunk = await Promise.all(
          chunk.map(async (r) => {
            if (formatDateIst(r.date) === today && !r.checkOut) {
              const updated = await this.engine.syncAutoBreaksForEmployee(
                user.companyId,
                user.companySlug,
                r.employeeId,
                r,
              );
              return { ...(updated || r), employee: r.employee };
            }
            return r;
          }),
        );
        for (let j = 0; j < syncedChunk.length; j++) {
          syncedRows[i + j] = syncedChunk[j];
        }
      }

      const [breaksMap, overridesToday] = await Promise.all([
        this.engine.attachBreakSessionsMap(
          user.companyId,
          syncedRows.map((r) => r.id),
        ),
        this.engine.getAutoPauseOverridesForDate(user.companyId, today),
      ]);

      const records = syncedRows.map((r) => {
        const manualBreaks =
          Array.isArray(r.breaks) && r.breaks.length > 0 ? r.breaks : undefined;
        const formatted = this.engine.formatAttendanceRecord(
          r,
          user.companySlug,
          manualBreaks ?? breaksMap.get(r.id) ?? [],
          Boolean(formatDateIst(r.date) === today && overridesToday[r.employeeId]),
        );
        return {
          ...formatted,
          employee_name: r.employee?.name ?? 'Unknown',
          employee_code: r.employee?.employeeCode ?? '',
          department: r.employee?.department ?? '',
          designation: r.employee?.designation ?? '',
          profile_image: r.employee?.profileImage ? `employees/${r.employeeId}/avatar` : null,
        };
      });

      return { records, pagination: { page, total, per_page: perPage } };
    }

    await this.engine.syncAutoBreaksForEmployee(
      user.companyId,
      user.companySlug,
      user.id,
    );
    where.employeeId = user.id;
    const [total, rows] = await Promise.all([
      this.prisma.attendanceRecord.count({ where }),
      this.prisma.attendanceRecord.findMany({
        where,
        orderBy: { date: 'desc' },
        skip,
        take: perPage,
      }),
    ]);

    const breaksMap = await this.engine.attachBreakSessionsMap(
      user.companyId,
      rows.map((r) => r.id),
    );
    const records = rows.map((r) => {
      const manualBreaks =
        Array.isArray(r.breaks) && r.breaks.length > 0
          ? (r.breaks as Array<{
              break_type: string;
              started_at: string;
              ended_at: string;
              status: string;
            }>)
          : undefined;
      return this.engine.formatAttendanceRecord(
        r,
        user.companySlug,
        manualBreaks ?? breaksMap.get(r.id) ?? [],
      );
    });

    return { records, pagination: { page, total, per_page: perPage } };
  }

  async updateSettings(user: AuthenticatedUser, data: Record<string, any>) {
    const current = await this.engine.getAttendanceSettings(user.companyId);
    const next: Record<string, any> = { ...current };
    const timeFields = [
      'checkin_open',
      'late_after',
      'checkin_close',
      'checkout_open',
      'checkout_close',
      'lunch_start',
      'lunch_end',
      'evening_start',
      'evening_end',
      'absence_mark_after',
    ];

    for (const field of timeFields) {
      if (data[field] === undefined) continue;
      let value = String(data[field] ?? '').trim();
      if (/^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(value)) {
        value = value.slice(0, 5);
      }
      if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) {
        throw new BadRequestException(`Invalid ${field} time. Expected HH:MM (24-hour).`);
      }
      next[field] = value;
    }

    if (
      next.checkin_open > next.late_after ||
      next.late_after > next.checkin_close
    ) {
      throw new BadRequestException(
        'Check-in schedule must follow checkin_open <= late_after <= checkin_close.',
      );
    }
    if (next.checkout_open > next.checkout_close) {
      throw new BadRequestException(
        'Check-out schedule must follow checkout_open <= checkout_close.',
      );
    }
    if (next.lunch_start > next.lunch_end) {
      throw new BadRequestException(
        'Lunch break start must be before or equal to lunch break end.',
      );
    }
    if (next.evening_start > next.evening_end) {
      throw new BadRequestException(
        'Evening break start must be before or equal to evening break end.',
      );
    }

    for (const [field, max] of [
      ['lunch_duration_min', 120],
      ['evening_duration_min', 60],
    ] as const) {
      if (data[field] === undefined) continue;
      const val = Number(data[field]);
      if (!Number.isFinite(val) || val < 0 || val > max) {
        throw new BadRequestException(`Invalid ${field}.`);
      }
      next[field] = Math.trunc(val);
    }

    if (data.auto_presence_pause_enabled !== undefined) {
      next.auto_presence_pause_enabled = Boolean(data.auto_presence_pause_enabled);
    }

    if (data.geofence_radius_meters !== undefined) {
      const radiusVal = Number(data.geofence_radius_meters);
      if (!Number.isFinite(radiusVal) || radiusVal < 10 || radiusVal > 5000) {
        throw new BadRequestException('Invalid geofence_radius_meters (must be between 10 and 5000 meters).');
      }
      next.geofence_radius_meters = Math.round(radiusVal);
    }

    if (data.office_locations !== undefined) {
      const locs = Array.isArray(data.office_locations) ? data.office_locations : [];
      if (locs.length > 20) {
        throw new BadRequestException('Maximum 20 office locations allowed.');
      }
      const validatedLocations: Array<{ name: string; lat: number; lng: number }> = [];
      for (const l of locs) {
        if (!l || typeof l !== 'object') {
          throw new BadRequestException('Each office location must be an object with name, lat, and lng.');
        }
        const name = String(l.name || '').trim().slice(0, 80);
        const lat = Number(l.lat);
        const lng = Number(l.lng);
        if (
          !name ||
          l.lat === '' ||
          l.lng === '' ||
          !Number.isFinite(lat) ||
          !Number.isFinite(lng) ||
          lat < -90 ||
          lat > 90 ||
          lng < -180 ||
          lng > 180 ||
          (lat === 0 && lng === 0)
        ) {
          throw new BadRequestException(
            'Each office location requires a name and valid latitude (-90..90) and longitude (-180..180).',
          );
        }
        validatedLocations.push({ name, lat, lng });
      }
      next.office_locations = validatedLocations;
    }

    if (data.devices !== undefined) {
      const devs = Array.isArray(data.devices) ? data.devices : [];
      if (devs.length > 50) {
        throw new BadRequestException('Maximum 50 registered devices allowed.');
      }
      next.devices = devs
        .map((d: any) => ({ name: String(d?.name ?? d ?? '').trim().slice(0, 80) }))
        .filter((d: any) => d.name !== '');
    }

    next.updated_at = new Date().toISOString();

    await this.prisma.companySetting.upsert({
      where: { companyId_key: { companyId: user.companyId, key: 'attendance_settings' } },
      create: {
        companyId: user.companyId,
        key: 'attendance_settings',
        value: next,
        updatedBy: user.id,
      },
      update: { value: next, updatedBy: user.id },
    });

    await Promise.all([
      this.audit.log({
        companyId: user.companyId,
        actorId: user.id,
        actorRole: user.role,
        action: 'attendance.settings_update',
        entityType: 'company_settings',
        details: next,
      }),
      this.redis?.invalidateCompanyDashboard?.(user.companyId).catch(() => undefined),
      this.redis
        ?.setJson?.(`att:settings:ver:${user.companyId}`, { v: next.updated_at }, 86400)
        .catch(() => undefined),
      this.redis?.delByPrefix?.(`notif:sum:${user.companyId}:`).catch(() => undefined),
    ]);

    return next;
  }

  async manualCreate(user: AuthenticatedUser, data: Record<string, any>) {
    if (!data.employee_id || !data.date || !data.status) {
      throw new BadRequestException('employee_id, date and status are required.');
    }
    const status = String(data.status).trim().toLowerCase();
    if (!(ALLOWED_ATTENDANCE_STATUSES as readonly string[]).includes(status)) {
      throw new BadRequestException('Invalid attendance status.');
    }

    const emp = await this.prisma.employee.findFirst({
      where: isUuid(data.employee_id)
        ? { id: data.employee_id, companyId: user.companyId }
        : { companyId: user.companyId, legacyMongoId: data.employee_id },
    });
    if (!emp) throw new NotFoundException('Employee not found.');

    const dateStr = String(data.date).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      throw new BadRequestException('Invalid date format. Expected YYYY-MM-DD.');
    }
    const dateVal = new Date(`${dateStr}T00:00:00.000Z`);
    if (Number.isNaN(dateVal.getTime()) || dateVal.toISOString().slice(0, 10) !== dateStr) {
      throw new BadRequestException('Invalid calendar date.');
    }
    const breaks = this.parseManualBreaks(data.breaks);
    const breakSecs = this.manualBreakSeconds(breaks);

    const parseTimeOrThrow = (raw: unknown, label: string): string => {
      const s = String(raw).trim();
      if (!/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(s)) {
        throw new BadRequestException(`Invalid ${label} format. Expected HH:MM or HH:MM:SS.`);
      }
      return padTimeToHms(s);
    };

    const checkIn =
      status !== 'absent'
        ? data.check_in
          ? parseTimeOrThrow(data.check_in, 'check_in')
          : '09:00:00'
        : null;
    const checkOut =
      status !== 'absent' && data.check_out ? parseTimeOrThrow(data.check_out, 'check_out') : null;

    let checkinLat: number | null = null;
    if (data.checkin_lat !== undefined && data.checkin_lat !== null && String(data.checkin_lat) !== '') {
      const lat = Number(data.checkin_lat);
      if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
        throw new BadRequestException('Invalid checkin_lat coordinate.');
      }
      checkinLat = lat;
    }
    let checkinLng: number | null = null;
    if (data.checkin_lng !== undefined && data.checkin_lng !== null && String(data.checkin_lng) !== '') {
      const lng = Number(data.checkin_lng);
      if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
        throw new BadRequestException('Invalid checkin_lng coordinate.');
      }
      checkinLng = lng;
    }

    let workingHours =
      status !== 'absent' && data.working_hours ? String(data.working_hours) : null;
    let workedSeconds = 0;

    if (status !== 'absent' && checkIn) {
      const lunchSecs = this.manualBreakSeconds(breaks, true);
      const calc = this.manualNetHours(checkIn, checkOut || timeIstString(), lunchSecs);
      if (breaks.length > 0 || !workingHours) {
        workingHours = calc.hours;
      }
      workedSeconds = calc.workedSecs;
    }

    const isActiveCheckIn = status !== 'absent' && Boolean(checkIn) && !checkOut;
    const isClosedCheckIn = status !== 'absent' && Boolean(checkIn) && Boolean(checkOut);
    const rawMode = String(data.work_mode || data.mode || '').trim().toLowerCase();
    const resolvedMode = rawMode === 'wfh' ? 'wfh' : rawMode === 'office' ? 'office' : undefined;
    const clockInDateObj = checkIn ? parseIstDateTime(dateStr, checkIn) : null;
    const clockOutDateObj = checkOut ? parseIstDateTime(dateStr, checkOut) : null;

    const recordData: any = {
      companyId: user.companyId,
      employeeId: emp.id,
      date: dateVal,
      status,
      checkIn,
      checkOut,
      lateMinutes: status === 'absent' ? 0 : Math.max(0, Number(data.late_minutes || 0)),
      workingHours,
      netWorkingHours: workingHours,
      workedSeconds,
      source: 'manual',
      ...(resolvedMode ? { mode: resolvedMode, workMode: resolvedMode } : {}),
      ...(data.daily_task_update !== undefined
        ? {
            dailyTaskUpdate: data.daily_task_update
              ? String(data.daily_task_update).trim().slice(0, 2000)
              : null,
          }
        : {}),
      checkinLocation: data.checkin_location
        ? String(data.checkin_location).trim().slice(0, 120)
        : null,
      checkinLat,
      checkinLng,
      checkinDevice: data.checkin_device
        ? String(data.checkin_device).trim().slice(0, 100)
        : null,
      breaks,
      totalBreakSeconds: breakSecs,
      ...(isActiveCheckIn
        ? {
            isCheckedIn: true,
            isCheckedOut: false,
            activeActivityType: 'working',
            checkoutAt: null,
            clockInAt: clockInDateObj,
            lastResumedAt: clockInDateObj,
            accumulatedWorkSeconds: 0,
            accumulatedMeetingSeconds: 0,
            wfhWorkingSeconds: 0,
            officeWorkingSeconds: 0,
            presencePauseSeconds: 0,
            isPaused: false,
            hrTimerPaused: false,
            breakStartTime: null,
          }
        : {}),
      ...(isClosedCheckIn
        ? {
            isCheckedIn: true,
            isCheckedOut: true,
            clockInAt: clockInDateObj,
            checkoutAt: clockOutDateObj,
            isPaused: false,
            hrTimerPaused: false,
            breakStartTime: null,
          }
        : {}),
    };

    const saved = await this.prisma.attendanceRecord.upsert({
      where: {
        companyId_employeeId_date: {
          companyId: user.companyId,
          employeeId: emp.id,
          date: dateVal,
        },
      },
      create: recordData,
      update: recordData,
    });

    await this.syncManualBreakSessions(user.companyId, emp.id, saved.id, dateStr, breaks);

    await Promise.all([
      this.audit.log({
        companyId: user.companyId,
        actorId: user.id,
        actorRole: user.role,
        action: 'attendance.manual_upsert',
        entityType: 'attendance',
        entityId: saved.id,
        details: {
          employee_id: emp.id,
          date: dateStr,
          status,
          check_in: checkIn,
          check_out: checkOut,
          late_minutes: recordData.lateMinutes,
          work_mode: resolvedMode ?? 'office',
          notes: data.notes ? String(data.notes).trim().slice(0, 500) : null,
        },
      }),
      this.redis?.invalidateCompanyDashboard(user.companyId),
    ]);

    return { id: saved.id, employee_id: emp.id, date: dateStr, check_in: checkIn, check_out: checkOut, status };
  }

  async manualUpdate(user: AuthenticatedUser, id: string, data: Record<string, any>) {
    if (!data.status) throw new BadRequestException('status is required.');
    const status = String(data.status).trim().toLowerCase();
    if (!(ALLOWED_ATTENDANCE_STATUSES as readonly string[]).includes(status)) {
      throw new BadRequestException('Invalid attendance status.');
    }

    const rec = await this.prisma.attendanceRecord.findFirst({
      where: isUuid(id)
        ? { id, companyId: user.companyId }
        : { companyId: user.companyId, legacyMongoId: id },
    });
    if (!rec) throw new NotFoundException('Attendance record not found.');

    const dateStr = formatDateIst(rec.date);
    let update: Record<string, any> = { status };

    if (status === 'absent') {
      update = {
        status: 'absent',
        checkIn: null,
        checkOut: null,
        lateMinutes: 0,
        workingHours: null,
        netWorkingHours: null,
        workedSeconds: 0,
        breaks: [],
        totalBreakSeconds: 0,
        hrTimerPaused: false,
        hrPauseStartedAt: null,
        hrPauseReason: null,
        hrPauseBy: null,
        hrPauseByName: null,
        isPaused: false,
        breakStartTime: null,
      };
    } else {
      if (data.check_in !== undefined) {
        if (data.check_in) {
          const ci = String(data.check_in).trim();
          if (!/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(ci)) {
            throw new BadRequestException('Invalid check_in format. Expected HH:MM or HH:MM:SS.');
          }
          update.checkIn = padTimeToHms(ci);
        } else {
          update.checkIn = null;
        }
      }
      if (data.check_out !== undefined) {
        if (data.check_out) {
          const co = String(data.check_out).trim();
          if (!/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(co)) {
            throw new BadRequestException('Invalid check_out format. Expected HH:MM or HH:MM:SS.');
          }
          update.checkOut = padTimeToHms(co);
        } else {
          update.checkOut = null;
        }
      }
      if (data.late_minutes !== undefined) {
        update.lateMinutes = Math.max(0, Number(data.late_minutes || 0));
      }
      if (data.working_hours !== undefined) {
        update.workingHours = data.working_hours || null;
      }
      if (data.checkin_location !== undefined) {
        update.checkinLocation = data.checkin_location
          ? String(data.checkin_location).trim().slice(0, 120)
          : null;
      }
      if (data.checkin_lat !== undefined) {
        if (
          data.checkin_lat === null ||
          String(data.checkin_lat) === ''
        ) {
          update.checkinLat = null;
        } else {
          const lat = Number(data.checkin_lat);
          if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
            throw new BadRequestException('Invalid checkin_lat coordinate.');
          }
          update.checkinLat = lat;
        }
      }
      if (data.checkin_lng !== undefined) {
        if (
          data.checkin_lng === null ||
          String(data.checkin_lng) === ''
        ) {
          update.checkinLng = null;
        } else {
          const lng = Number(data.checkin_lng);
          if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
            throw new BadRequestException('Invalid checkin_lng coordinate.');
          }
          update.checkinLng = lng;
        }
      }
      if (data.checkin_device !== undefined) {
        update.checkinDevice = data.checkin_device
          ? String(data.checkin_device).trim().slice(0, 120)
          : null;
      }
      if (data.daily_task_update !== undefined) {
        update.dailyTaskUpdate = data.daily_task_update
          ? String(data.daily_task_update).trim()
          : null;
      }

      if (data.work_mode !== undefined || data.mode !== undefined) {
        const rawMode = String(data.work_mode || data.mode || '').trim().toLowerCase();
        if (rawMode === 'wfh' || rawMode === 'office') {
          update.mode = rawMode;
          update.workMode = rawMode;
        }
      }

      if (!rec.checkIn && !update.checkIn) {
        update.checkIn = '09:00:00';
      }

      const finalCheckIn = 'checkIn' in update ? update.checkIn : rec.checkIn;
      const finalCheckOut = 'checkOut' in update ? update.checkOut : rec.checkOut;

      update.source = 'manual';

      if (data.check_in !== undefined && finalCheckIn) {
        const newClockInAt = parseIstDateTime(dateStr, padTimeToHms(finalCheckIn));
        update.clockInAt = newClockInAt;
        if (!finalCheckOut) {
          update.lastResumedAt = newClockInAt;
          update.accumulatedWorkSeconds = 0;
          update.accumulatedMeetingSeconds = 0;
          update.wfhWorkingSeconds = 0;
          update.officeWorkingSeconds = 0;
          update.presencePauseSeconds = 0;
        }
      }

      if (finalCheckIn && !finalCheckOut) {
        update.isCheckedIn = true;
        update.isCheckedOut = false;
        if (rec.isCheckedOut || rec.checkOut) {
          update.activeActivityType = 'working';
          update.checkoutAt = null;
          if (!update.lastResumedAt) {
            update.lastResumedAt = new Date();
          }
        }
      } else if (finalCheckIn && finalCheckOut) {
        update.isCheckedIn = true;
        update.isCheckedOut = true;
        update.checkoutAt = parseIstDateTime(dateStr, padTimeToHms(finalCheckOut));
        update.isPaused = false;
        update.hrTimerPaused = false;
        update.breakStartTime = null;
      }

      const hasBreaksKey = data.breaks !== undefined;
      const breaks = hasBreaksKey
        ? this.parseManualBreaks(data.breaks)
        : Array.isArray(rec.breaks)
          ? (rec.breaks as any[])
          : [];
      const breakSecs = hasBreaksKey
        ? this.manualBreakSeconds(breaks)
        : rec.totalBreakSeconds || 0;

      if (hasBreaksKey) {
        update.breaks = breaks;
        update.totalBreakSeconds = breakSecs;
      }

      if (
        breaks.length > 0 ||
        data.check_in !== undefined ||
        data.check_out !== undefined ||
        data.working_hours !== undefined
      ) {
        if (finalCheckIn) {
          const lunchSecs =
            breaks.length > 0
              ? this.manualBreakSeconds(breaks, true)
              : rec.accumulatedLunchSeconds || 0;
          const calc = this.manualNetHours(
            padTimeToHms(finalCheckIn),
            finalCheckOut ? padTimeToHms(finalCheckOut) : timeIstString(),
            lunchSecs,
          );
          update.workingHours = calc.hours;
          update.netWorkingHours = calc.hours;
          update.workedSeconds = calc.workedSecs;
        }
      }
    }

    await this.prisma.attendanceRecord.update({ where: { id: rec.id }, data: update });

    if (data.breaks !== undefined) {
      await this.syncManualBreakSessions(
        user.companyId,
        rec.employeeId,
        rec.id,
        dateStr,
        update.breaks ?? [],
      );
    }

    if (['present', 'late', 'early_checkout', 'half_day'].includes(status)) {
      await this.prisma.employee.update({
        where: { id: rec.employeeId },
        data: { status: 'active' },
      });
    }

    await Promise.all([
      this.audit.log({
        companyId: user.companyId,
        actorId: user.id,
        actorRole: user.role,
        action: 'attendance.manual_update',
        entityType: 'attendance',
        entityId: rec.id,
        details: {
          employee_id: rec.employeeId,
          date: dateStr,
          previous_check_in: rec.checkIn,
          previous_check_out: rec.checkOut,
          previous_status: rec.status,
          check_in: 'checkIn' in update ? update.checkIn : rec.checkIn,
          check_out: 'checkOut' in update ? update.checkOut : rec.checkOut,
          late_minutes: 'lateMinutes' in update ? update.lateMinutes : rec.lateMinutes,
          status,
          work_mode: update.workMode ?? rec.workMode,
          notes: data.notes ? String(data.notes).trim().slice(0, 500) : null,
        },
      }),
      this.redis?.invalidateCompanyDashboard(user.companyId),
    ]);

    return {
      id: rec.id,
      status,
      check_in: 'checkIn' in update ? update.checkIn : rec.checkIn,
      check_out: 'checkOut' in update ? update.checkOut : rec.checkOut,
    };
  }

  async updateDailyTask(user: AuthenticatedUser, taskInput: string) {
    const today = todayIstString();
    const todayDate = new Date(`${today}T00:00:00.000Z`);
    const taskUpdate = (taskInput || '').trim();
    if (!taskUpdate) throw new BadRequestException('Daily task update is required.');
    if (taskUpdate.length > 2000) throw new BadRequestException('Daily task update is too long.');

    const cutoff = parseIstDateTime(today, '21:30:00');
    if (new Date() > cutoff) {
      throw new BadRequestException('Daily task update can be edited only until 9:30 PM IST.');
    }

    const rec = await this.prisma.attendanceRecord.findFirst({
      where: { companyId: user.companyId, employeeId: user.id, date: todayDate },
    });
    if (!rec) throw new BadRequestException('Check in first, then add your daily task update.');

    await this.prisma.attendanceRecord.update({
      where: { id: rec.id },
      data: { dailyTaskUpdate: taskUpdate, dailyTaskUpdatedAt: new Date() },
    });

    const hash = crypto.createHash('sha1').update(taskUpdate).digest('hex');
    const eventId = `daily_work_update:${user.id}:${today}:${hash}`;
    const existing = await this.prisma.notification.findFirst({
      where: { companyId: user.companyId, role: 'hr', eventId: { startsWith: eventId } },
    });
    if (!existing) {
      await this.notifications.notifyHr(
        user.companyId,
        'Daily Work Update',
        `${user.name} submitted a daily work update for ${today}.`,
        'info',
        {
          eventId,
          eventType: 'daily_work_update.created',
          sourceEmployeeId: user.id,
          sourceRequestId: rec.id,
          work_date: today,
          daily_task_update: taskUpdate,
          speakText: `${user.name} submitted a daily work update.`,
        },
      );
    }

    return { date: today, daily_task_update: taskUpdate };
  }

  async checkin(user: AuthenticatedUser, body: Record<string, any>, ua: string) {
    if (isManagementRole(user.role)) throw new ForbiddenException('Management accounts cannot check in or out.');

    const now = new Date();
    const today = todayIstString(now);
    const todayDate = new Date(`${today}T00:00:00.000Z`);
    const nowStr = timeIstString(now);
    const cfg = await this.engine.getAttendanceSettings(user.companyId);

    const openDt = parseIstDateTime(today, `${cfg.checkin_open}:00`);
    const closeDt = parseIstDateTime(today, `${cfg.checkin_close}:00`);
    const lateDt = parseIstDateTime(today, `${cfg.late_after}:00`);

    const activeWfh = await this.prisma.wfhRequest.findFirst({
      where: {
        companyId: user.companyId,
        employeeId: user.id,
        status: 'approved',
        startDate: { lte: todayDate },
        endDate: { gte: todayDate },
      },
    });
    const mode = activeWfh ? 'wfh' : 'office';

    const existingRec = await this.prisma.attendanceRecord.findFirst({
      where: { companyId: user.companyId, employeeId: user.id, date: todayDate },
    });

    if (existingRec && existingRec.status !== 'absent') {
      if (existingRec.checkOut || existingRec.isCheckedOut) {
        if (existingRec.hrForceStopped) {
          throw new ForbiddenException(
            'Your session was stopped by HR. Please contact HR before resuming attendance.',
          );
        }
        if (existingRec.hrTimerPaused && existingRec.pausedBy !== 'system') {
          throw new ForbiddenException(
            'Your attendance timer is paused by HR. Please contact HR before resuming.',
          );
        }
        throw new BadRequestException(
          'You have already checked out today. Request a check-out undo from HR to resume attendance.',
        );
      }
      throw new BadRequestException('Already checked in today.');
    }

    if (typeof (this.prisma as any).leave?.findFirst === 'function') {
      const approvedLeaveToday = await (this.prisma as any).leave.findFirst({
        where: {
          companyId: user.companyId,
          employeeId: user.id,
          status: 'approved',
          isHalfDay: false,
          startDate: { lte: todayDate },
          endDate: { gte: todayDate },
        },
        select: { leaveType: true },
      });
      if (approvedLeaveToday) {
        throw new BadRequestException(
          `You are on approved leave today (${approvedLeaveToday.leaveType}). Check-in is not allowed on a full-day leave.`,
        );
      }
    }

    if (user.companySlug !== 'viyana') {
      const holiday = await this.prisma.holiday.findFirst({
        where: { companyId: user.companyId, date: todayDate },
      });
      if (holiday) {
        throw new BadRequestException(`Today is a holiday: ${holiday.title}. No check-in required.`);
      }
      if (now < openDt) {
        throw new BadRequestException(`Check-in window not open yet. Opens at ${cfg.checkin_open} IST.`);
      }
    }

    const device = this.deviceSummary(body, ua);

    if (user.companySlug !== 'viyana' && now > closeDt) {
      const existingPending = await this.prisma.notification.findFirst({
        where: {
          companyId: user.companyId,
          role: 'hr',
          sourceEmployeeId: user.id,
          eventType: 'attendance_approval.created',
          NOT: { message: { contains: ';decision=' } },
          metadata: { path: ['check_in_date'], equals: today },
        },
      });
      if (existingPending) {
        throw new HttpException(
          `Check-in closed at ${cfg.checkin_close} IST. Your approval request for today has already been sent to HR.`,
          HttpStatus.ACCEPTED,
        );
      }

      const quota = await getMonthlyLateCheckinQuota(
        this.prisma,
        user.companyId,
        user.id,
        today,
      );

      const nextRequestNumber = quota.used + 1;
      const [message, speak] = await this.notifications.cleanHrEmployeeMessage(
        user.companyId,
        user.id,
        `has requested late check-in approval (Request #${nextRequestNumber} this month)`,
      );
      await this.notifications.notifyHr(
        user.companyId,
        'Late Check-In Approval',
        message,
        'warning',
        {
          eventId: `attendance_approval:${user.id}:${today}:${nextRequestNumber}:created`,
          eventType: 'attendance_approval.created',
          sourceEmployeeId: user.id,
          sourceRequestId: `${user.id}:${today}:${nextRequestNumber}`,
          speakText: speak,
          check_in_date: today,
          check_in_time: nowStr,
          request_number: nextRequestNumber,
          monthly_limit: null,
          lat: body.lat ?? null,
          lng: body.lng ?? null,
          accuracy: body.accuracy ?? null,
          device,
          user_agent: ua,
        },
      );

      await this.redis?.invalidateCompanyDashboard(user.companyId);

      throw new HttpException(
        `Check-in closed at ${cfg.checkin_close} IST. Approval request sent to HR (Request #${nextRequestNumber} this month).`,
        HttpStatus.ACCEPTED,
      );
    }

    let lateMinutes = 0;
    let status = 'present';
    if (user.companySlug !== 'viyana' && now > lateDt) {
      lateMinutes = Math.ceil((now.getTime() - lateDt.getTime()) / 60000);
      status = 'late';
    }

    const taskUpdate = body.daily_task_update ? String(body.daily_task_update).trim() : null;
    const payload: any = {
      companyId: user.companyId,
      employeeId: user.id,
      date: todayDate,
      checkIn: nowStr,
      status,
      lateMinutes,
      mode,
      workMode: mode,
      wfhRequestId: activeWfh?.id ?? null,
      checkinLat:
        body.lat !== undefined && body.lat !== null && body.lat !== '' && Number.isFinite(Number(body.lat))
          ? Number(body.lat)
          : null,
      checkinLng:
        body.lng !== undefined && body.lng !== null && body.lng !== '' && Number.isFinite(Number(body.lng))
          ? Number(body.lng)
          : null,
      checkinAccuracy: body.accuracy !== undefined ? String(body.accuracy).slice(0, 50) : null,
      checkinDevice: device,
      checkinUserAgent: String(body.user_agent || ua).slice(0, 500),
      checkinPlatform: body.platform ? String(body.platform).slice(0, 100) : null,
      checkinLanguage: body.language ? String(body.language).slice(0, 50) : null,
      checkinScreen: body.screen ? String(body.screen).slice(0, 50) : null,
      checkinTimezone: body.timezone ? String(body.timezone).slice(0, 100) : null,
      dailyTaskUpdate: taskUpdate || null,
      activeActivityType: 'working',
      clockInAt: now,
      lastResumedAt: now,
      isCheckedIn: true,
      isCheckedOut: false,
      requiredWorkSeconds: 28800,
    };

    const saved = existingRec
      ? await this.prisma.attendanceRecord.update({ where: { id: existingRec.id }, data: payload })
      : await this.prisma.attendanceRecord.create({ data: payload });

    await this.prisma.employee.update({ where: { id: user.id }, data: { status: 'active' } });

    const label = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(now);

    await this.notifications.notifyHr(
      user.companyId,
      status === 'late' ? 'Late Arrival' : 'Employee Check-In',
      `${user.name} checked in at ${label} IST${status === 'late' ? ` (${lateMinutes} min late)` : ''}`,
      status === 'late' ? 'warning' : 'info',
    );

    const empGreeting =
      status === 'late'
        ? `You checked in at ${label} IST — ${lateMinutes} min late.`
        : `Checked in at ${label} IST. Have a productive day!${mode === 'wfh' ? ' Working from home today.' : ''}`;
    await this.notifications.notifyEmployee(user.companyId, user.id, 'Check-In', empGreeting);

    await this.redis?.invalidateCompanyDashboard(user.companyId);

    return {
      id: saved.id,
      check_in: nowStr,
      status,
      late_minutes: lateMinutes,
      mode,
      lunch_start: cfg.lunch_start,
      lunch_end: cfg.lunch_end,
      evening_start: cfg.evening_start,
      evening_end: cfg.evening_end,
    };
  }

  async checkout(user: AuthenticatedUser) {
    if (isManagementRole(user.role)) throw new ForbiddenException('Management accounts cannot check in or out.');
    const now = new Date();
    const today = todayIstString(now);
    const todayDate = new Date(`${today}T00:00:00.000Z`);
    const nowStr = timeIstString(now);
    const cfg = await this.engine.getAttendanceSettings(user.companyId);

    const initialRec = await this.prisma.attendanceRecord.findFirst({
      where: { companyId: user.companyId, employeeId: user.id, date: todayDate },
    });
    if (!initialRec) throw new BadRequestException('No check-in record found for today.');
    if (initialRec.isCheckedOut || initialRec.checkOut) {
      throw new BadRequestException('Already checked out today.');
    }
    if (initialRec.hrForceStopped) {
      throw new ForbiddenException('Your session was stopped by HR. Please contact HR.');
    }
    if (initialRec.hrTimerPaused && initialRec.pausedBy !== 'system') {
      throw new BadRequestException('Your attendance timer is paused by HR. Please contact HR before checking out.');
    }

    const syncedRec = await this.engine.syncAutoBreaksForEmployee(
      user.companyId,
      user.companySlug,
      user.id,
      initialRec,
    );
    let rec: any = syncedRec ?? initialRec;
    if (rec.hrForceStopped) {
      throw new ForbiddenException('Your session was stopped by HR. Please contact HR.');
    }
    if (rec.hrTimerPaused && rec.pausedBy !== 'system') {
      throw new BadRequestException('Your attendance timer is paused by HR. Please contact HR before checking out.');
    }

    let activeType = rec.activeActivityType || 'working';
    let extraExtended = 0;
    let activeBreakSess: any = null;

    if (activeType !== 'working' && (activeType === 'lunch' || activeType === 'break')) {
      activeBreakSess = await this.prisma.breakSession.findFirst({
        where: {
          companyId: user.companyId,
          employeeId: user.id,
          attendanceId: rec.id,
          status: { in: ['active', 'extended'] },
        },
      });
      if (activeBreakSess) {
        const actualSecs = Math.max(0, Math.floor((now.getTime() - activeBreakSess.startedAt.getTime()) / 1000));
        const allowedSecs = activeBreakSess.expectedEndAt
          ? Math.max(0, Math.floor((activeBreakSess.expectedEndAt.getTime() - activeBreakSess.startedAt.getTime()) / 1000))
          : actualSecs;
        extraExtended = Math.max(0, actualSecs - allowedSecs);
      }
    }

    const finalTrans = this.engine.transitionActivityFields(rec, 'CHECKED_OUT', now);
    const finalMerged = {
      ...rec,
      ...finalTrans,
      isCheckedOut: true,
      checkoutAt: now,
      checkOut: nowStr,
      accumulatedExtendedBreakSeconds: (rec.accumulatedExtendedBreakSeconds || 0) + extraExtended,
    };
    const live = this.engine.calcLiveDurations(finalMerged, user.companySlug);

    const requiredWorkSeconds =
      Number(rec.requiredWorkSeconds) > 0
        ? Number(rec.requiredWorkSeconds)
        : DEFAULT_REQUIRED_WORK_SECONDS;

    // Enforce each individual employee's 8-hour working quota before opening their check-out window.
    if (user.companySlug !== 'viyana' && live.live_productive_working_seconds < requiredWorkSeconds) {
      const remainingSecs = requiredWorkSeconds - live.live_productive_working_seconds;
      throw new BadRequestException({
        message: `Check-out window opens after completing your 8-hour working quota (${live.working_hours} worked · ${formatHmsFromSeconds(remainingSecs)} remaining).`,
        code: 'CHECKOUT_QUOTA_NOT_MET',
        worked_seconds: live.live_productive_working_seconds,
        required_work_seconds: requiredWorkSeconds,
        remaining_seconds: remainingSecs,
      });
    }

    if (activeBreakSess) {
      const lateReturnMins =
        activeBreakSess.expectedEndAt && now > activeBreakSess.expectedEndAt
          ? Math.ceil((now.getTime() - activeBreakSess.expectedEndAt.getTime()) / 60000)
          : 0;
      await this.prisma.breakSession.update({
        where: { id: activeBreakSess.id },
        data: {
          endedAt: now,
          lateReturnMinutes: lateReturnMins,
          status: lateReturnMins > 0 ? 'late_return' : 'completed',
        },
      });
    }

    const closeDt = parseIstDateTime(today, `${cfg.checkout_close}:00`);
    let status = 'present';
    const earlyFlag = false;
    let adjustFlag = false;

    if (typeof (this.prisma as any).leave?.findFirst === 'function') {
      const approvedLeaveToday = await (this.prisma as any).leave.findFirst({
        where: {
          companyId: user.companyId,
          employeeId: user.id,
          status: 'approved',
          isHalfDay: false,
          startDate: { lte: todayDate },
          endDate: { gte: todayDate },
        },
        select: { leaveType: true },
      });
      if (approvedLeaveToday) {
        throw new BadRequestException(
          `You are on approved leave today (${approvedLeaveToday.leaveType}). Check-in is not allowed on a full-day leave.`,
        );
      }
    }

    if (user.companySlug !== 'viyana') {
      if (now > closeDt || live.overtime_seconds > 0) {
        adjustFlag = true;
      }
      if (rec.status === 'late') status = 'late';
    }

    await this.prisma.attendanceRecord.update({
      where: { id: rec.id },
      data: {
        ...finalTrans,
        isCheckedOut: true,
        checkoutAt: now,
        checkOut: nowStr,
        status,
        workedSeconds: live.worked_seconds,
        workingHours: live.working_hours,
        netWorkingHours: live.net_working_hours,
        totalBreakSeconds: live.total_break_seconds,
        overtimeSeconds: live.overtime_seconds,
        overtimeHours: live.overtime_hours,
        accumulatedExtendedBreakSeconds: finalMerged.accumulatedExtendedBreakSeconds,
        isPaused: false,
        breakStartTime: null,
        hrTimerPaused: false,
      },
    });

    const label = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(now);

    if (earlyFlag) {
      await this.notifications.notifyHr(
        user.companyId,
        'Early Checkout',
        `${user.name} checked out early at ${label} IST (worked ${live.working_hours} net hrs)`,
        'warning',
        {
          eventId: `early_checkout:${user.id}:${today}:created`,
          eventType: 'early_checkout.created',
          sourceId: `${user.id}:${today}`,
          speakText: `${user.name} has requested early checkout.`,
        },
      );
    }

    await this.notifications.notifyEmployee(
      user.companyId,
      user.id,
      'Check-Out',
      `Checked out at ${label} IST. Working hours (excluding lunch break): ${live.working_hours}.${adjustFlag ? ' (Overtime recorded.)' : ''}`,
    );

    await this.redis?.invalidateCompanyDashboard(user.companyId);

    return {
      id: rec.id,
      check_out: nowStr,
      working_hours: live.working_hours,
      status,
      adjusted: adjustFlag,
    };
  }

  private formatCompactDuration(seconds: number): string {
    const safe = Math.max(0, Math.floor(Number(seconds) || 0));
    const hrs = Math.floor(safe / 3600);
    const mins = Math.floor((safe % 3600) / 60);
    if (hrs > 0 && mins === 0) return hrs === 1 ? '1 Hour' : `${hrs} Hours`;
    if (hrs > 0) return `${hrs}h ${mins}m`;
    if (mins > 0) return `${mins}m`;
    return safe > 0 ? 'Just in' : '0m';
  }

  async getWeeklyOverview(
    user: AuthenticatedUser,
    query: {
      date?: string;
      search?: string;
      department?: string;
      statuses?: string;
      page?: string;
      per_page?: string;
    },
  ) {
    const todayStr = todayIstString();
    const rawDate = String(query.date || '').trim().slice(0, 10);
    let anchorStr = todayStr;
    if (rawDate) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
        throw new BadRequestException('Invalid date format. Expected YYYY-MM-DD.');
      }
      const checkDt = new Date(`${rawDate}T00:00:00.000Z`);
      if (Number.isNaN(checkDt.getTime()) || checkDt.toISOString().slice(0, 10) !== rawDate) {
        throw new BadRequestException('Invalid calendar date.');
      }
      anchorStr = rawDate;
    }

    const [ay, am, ad] = anchorStr.split('-').map(Number);
    const anchorUtc = new Date(Date.UTC(ay, am - 1, ad));
    const dow = anchorUtc.getUTCDay(); // 0=Sunday .. 6=Saturday
    const weekStartUtc = new Date(Date.UTC(ay, am - 1, ad - dow));
    const weekEndUtc = new Date(Date.UTC(ay, am - 1, ad - dow + 6));

    const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const weekDays = Array.from({ length: 7 }, (_, i) => {
      const dt = new Date(weekStartUtc.getTime() + i * 86400000);
      const dateStr = dt.toISOString().slice(0, 10);
      return {
        date: dateStr,
        day_name: DAY_NAMES[i],
        day_number: dt.getUTCDate(),
        day_index: i,
        is_today: dateStr === todayStr,
        is_selected: dateStr === anchorStr,
        is_future: dateStr > todayStr,
      };
    });

    const rawPage = Number(query.page);
    const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
    const rawPerPage = Number(query.per_page);
    const perPage = Number.isInteger(rawPerPage) ? Math.min(100, Math.max(5, rawPerPage)) : 20;
    const search = String(query.search || '').trim();
    const department = String(query.department || '').trim();
    const statusFilters = String(query.statuses || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    const baseEmpWhere: Record<string, any> = {
      companyId: user.companyId,
      status: { not: 'inactive' },
    };
    const filteredEmpWhere: Record<string, any> = { ...baseEmpWhere };
    if (department) {
      filteredEmpWhere.department = department;
    }
    if (search) {
      filteredEmpWhere.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { employeeCode: { contains: search, mode: 'insensitive' } },
        { department: { contains: search, mode: 'insensitive' } },
        { designation: { contains: search, mode: 'insensitive' } },
      ];
    }

    const employeeSelect = {
      id: true,
      name: true,
      employeeCode: true,
      department: true,
      designation: true,
      profileImage: true,
      joiningDate: true,
    };

    const hasStatusFilter = statusFilters.length > 0;
    const [
      totalEmployees,
      deptRows,
      weekHolidays,
      presentToday,
      lateEntry,
      explicitAbsentCount,
      anchorApprovedLeaveEmpRows,
      totalFilteredCount,
      targetEmployees,
    ] = await Promise.all([
      this.prisma.employee.count({ where: baseEmpWhere }),
      this.prisma.employee.findMany({
        where: { ...baseEmpWhere, department: { not: null } },
        distinct: ['department'],
        select: { department: true },
      }),
      this.prisma.holiday.findMany({
        where: {
          companyId: user.companyId,
          date: { gte: weekStartUtc, lte: weekEndUtc },
        },
        select: { date: true, title: true },
      }),
      this.prisma.attendanceRecord.count({
        where: {
          companyId: user.companyId,
          date: anchorUtc,
          status: { not: 'absent' },
          employee: { status: { not: 'inactive' } },
        },
      }),
      this.prisma.attendanceRecord.count({
        where: {
          companyId: user.companyId,
          date: anchorUtc,
          status: { not: 'absent' },
          employee: { status: { not: 'inactive' } },
          OR: [{ status: 'late' }, { lateMinutes: { gt: 0 } }],
        },
      }),
      this.prisma.attendanceRecord.count({
        where: {
          companyId: user.companyId,
          date: anchorUtc,
          status: 'absent',
          employee: { status: { not: 'inactive' } },
        },
      }),
      this.prisma.leave.findMany({
        where: {
          companyId: user.companyId,
          status: 'approved',
          startDate: { lte: anchorUtc },
          endDate: { gte: anchorUtc },
          employee: { status: { not: 'inactive' } },
        },
        distinct: ['employeeId'],
        select: { employeeId: true },
      }),
      hasStatusFilter
        ? Promise.resolve(0)
        : this.prisma.employee.count({ where: filteredEmpWhere }),
      this.prisma.employee.findMany({
        where: filteredEmpWhere,
        select: employeeSelect,
        orderBy: [{ employeeCode: 'asc' }, { name: 'asc' }],
        skip: hasStatusFilter ? undefined : (page - 1) * perPage,
        take: hasStatusFilter ? 2000 : perPage,
      }),
    ]);

    const holidayMap = new Map<string, string>();
    for (const h of weekHolidays) {
      holidayMap.set(formatDateIst(h.date), h.title);
    }

    const leaveEmpIds = anchorApprovedLeaveEmpRows.map((l) => l.employeeId);
    const leaveWithAttCount =
      leaveEmpIds.length > 0
        ? await this.prisma.attendanceRecord.count({
            where: {
              companyId: user.companyId,
              date: anchorUtc,
              employeeId: { in: leaveEmpIds },
            },
          })
        : 0;
    const onLeave = Math.max(0, leaveEmpIds.length - leaveWithAttCount);

    let absentCount = explicitAbsentCount;
    if (anchorStr < todayStr && anchorUtc.getUTCDay() !== 0 && !holidayMap.has(anchorStr)) {
      const [eligibleTotal, eligibleWithRec] = await Promise.all([
        this.prisma.employee.count({
          where: {
            ...baseEmpWhere,
            OR: [{ joiningDate: null }, { joiningDate: { lte: anchorUtc } }],
          },
        }),
        this.prisma.attendanceRecord.count({
          where: {
            companyId: user.companyId,
            date: anchorUtc,
            employee: {
              status: { not: 'inactive' },
              OR: [{ joiningDate: null }, { joiningDate: { lte: anchorUtc } }],
            },
          },
        }),
      ]);
      absentCount += Math.max(0, eligibleTotal - eligibleWithRec - onLeave);
    }

    const remainingCount = Math.max(0, totalEmployees - presentToday);
    const onTimeCount = Math.max(0, presentToday - lateEntry);
    const departmentSet = deptRows
      .map((d) => d.department)
      .filter((d): d is string => Boolean(d))
      .sort();

    const targetEmployeeIds = targetEmployees.map((e) => e.id);
    const [weekRecords, weekLeaves] =
      targetEmployeeIds.length > 0
        ? await Promise.all([
            this.prisma.attendanceRecord.findMany({
              where: {
                companyId: user.companyId,
                employeeId: { in: targetEmployeeIds },
                date: { gte: weekStartUtc, lte: weekEndUtc },
              },
            }),
            this.prisma.leave.findMany({
              where: {
                companyId: user.companyId,
                employeeId: { in: targetEmployeeIds },
                status: 'approved',
                startDate: { lte: weekEndUtc },
                endDate: { gte: weekStartUtc },
              },
              select: { employeeId: true, startDate: true, endDate: true, leaveType: true },
            }),
          ])
        : [[], []];

    const recordMap = new Map<string, any>();
    for (const r of weekRecords) {
      const dateKey = formatDateIst(r.date);
      recordMap.set(`${r.employeeId}:${dateKey}`, r);
    }

    const leaveMap = new Map<string, string>();
    for (const lv of weekLeaves) {
      const sStr = formatDateIst(lv.startDate);
      const eStr = formatDateIst(lv.endDate);
      for (const wd of weekDays) {
        if (wd.date >= sStr && wd.date <= eStr) {
          leaveMap.set(`${lv.employeeId}:${wd.date}`, lv.leaveType || 'Leave');
        }
      }
    }

    const builtRows = targetEmployees.map((emp) => {
      const joinStr = emp.joiningDate ? formatDateIst(emp.joiningDate) : '';
      const days: Record<string, any> = {};
      const rowStatusTags = new Set<string>();

      for (const wd of weekDays) {
        const key = `${emp.id}:${wd.date}`;
        const rawRec = recordMap.get(key);
        const leaveType = leaveMap.get(key);
        const holidayTitle = holidayMap.get(wd.date);

        if (rawRec) {
          const formatted = this.engine.formatAttendanceRecord(rawRec, user.companySlug, []);
          const netSec = Number(formatted.worked_seconds ?? 0);
          const isCurrentlyActive = Boolean(
            formatted.check_in && !formatted.is_checked_out && wd.is_today,
          );
          const isLate = Boolean(
            formatted.status === 'late' || Number(formatted.late_minutes || 0) > 0,
          );

          if (formatted.status === 'absent') {
            rowStatusTags.add('absent');
            days[wd.date] = {
              date: wd.date,
              badge_type: 'absent',
              filter_key: 'absent',
              is_late: false,
              label: 'Absent',
              record: formatted,
            };
          } else if (isCurrentlyActive) {
            rowStatusTags.add('active');
            rowStatusTags.add('present');
            if (isLate) rowStatusTags.add('late');
            days[wd.date] = {
              date: wd.date,
              badge_type: 'active',
              filter_key: 'active',
              is_late: isLate,
              label: 'Active',
              net_seconds: netSec,
              record: formatted,
            };
          } else {
            const isShort =
              isLate ||
              formatted.status === 'half_day' ||
              formatted.status === 'early_checkout' ||
              netSec < 8 * 3600;
            rowStatusTags.add('present');
            if (isLate) rowStatusTags.add('late');
            days[wd.date] = {
              date: wd.date,
              badge_type: isShort ? 'short_hours' : 'full_hours',
              filter_key: 'present',
              is_late: isLate,
              label: this.formatCompactDuration(netSec),
              net_seconds: netSec,
              record: formatted,
            };
          }
        } else if (leaveType) {
          rowStatusTags.add('leave');
          days[wd.date] = {
            date: wd.date,
            badge_type: 'leave',
            filter_key: 'leave',
            is_late: false,
            label: 'Leave',
            leave_type: leaveType,
            record: null,
          };
        } else if (holidayTitle) {
          days[wd.date] = {
            date: wd.date,
            badge_type: 'holiday',
            filter_key: 'holiday',
            is_late: false,
            label: holidayTitle,
            record: null,
          };
        } else if (wd.is_future) {
          days[wd.date] = {
            date: wd.date,
            badge_type: 'future',
            filter_key: 'future',
            is_late: false,
            label: '',
            record: null,
          };
        } else if (wd.day_index === 0) {
          days[wd.date] = {
            date: wd.date,
            badge_type: 'week_off',
            filter_key: 'week_off',
            is_late: false,
            label: '',
            record: null,
          };
        } else if (wd.date < todayStr && (!joinStr || joinStr <= wd.date)) {
          rowStatusTags.add('absent');
          days[wd.date] = {
            date: wd.date,
            badge_type: 'absent',
            filter_key: 'absent',
            is_late: false,
            label: 'Absent',
            record: null,
          };
        } else {
          days[wd.date] = {
            date: wd.date,
            badge_type: 'pending',
            filter_key: 'pending',
            is_late: false,
            label: '',
            record: null,
          };
        }
      }

      return {
        employee: {
          id: emp.id,
          name: emp.name,
          employee_code: emp.employeeCode,
          department: emp.department || '',
          designation: emp.designation || '',
          profile_image: emp.profileImage ? `employees/${emp.id}/avatar` : null,
        },
        days,
        tags: Array.from(rowStatusTags),
      };
    });

    const finalRows = hasStatusFilter
      ? builtRows.filter((row) =>
          statusFilters.some((st) => row.tags.includes(st)),
        )
      : builtRows;

    const total = hasStatusFilter ? finalRows.length : totalFilteredCount;
    const pagedRows = hasStatusFilter
      ? finalRows.slice((page - 1) * perPage, page * perPage)
      : finalRows;

    return {
      selected_date: anchorStr,
      week_start: weekDays[0].date,
      week_end: weekDays[6].date,
      week_days: weekDays,
      kpis: {
        present_today: presentToday,
        remaining_count: remainingCount,
        late_entry: lateEntry,
        on_time_count: onTimeCount,
        on_leave: onLeave,
        absent_count: absentCount,
        total_employees: totalEmployees,
      },
      departments: departmentSet,
      rows: pagedRows,
      pagination: {
        page,
        per_page: perPage,
        total,
        total_pages: Math.max(1, Math.ceil(total / perPage)),
      },
    };
  }

  async getMonthlyExcel(
    user: AuthenticatedUser,
    query: { month?: string; date?: string; department?: string; search?: string },
  ): Promise<{ filename: string; buffer: Buffer }> {
    const todayStr = todayIstString();
    let targetMonth = todayStr.slice(0, 7);

    const rawMonth = String(query.month || '').trim();
    const rawDate = String(query.date || '').trim().slice(0, 10);
    if (rawMonth) {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(rawMonth)) {
        throw new BadRequestException('Invalid month format. Expected YYYY-MM.');
      }
      targetMonth = rawMonth;
    } else if (rawDate) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
        throw new BadRequestException('Invalid date format. Expected YYYY-MM-DD.');
      }
      const checkDt = new Date(`${rawDate}T00:00:00.000Z`);
      if (Number.isNaN(checkDt.getTime()) || checkDt.toISOString().slice(0, 10) !== rawDate) {
        throw new BadRequestException('Invalid calendar date.');
      }
      targetMonth = rawDate.slice(0, 7);
    }

    const [yearNum, monthNum] = targetMonth.split('-').map(Number);
    const daysInMonth = new Date(Date.UTC(yearNum, monthNum, 0)).getUTCDate();
    const monthStartUtc = new Date(Date.UTC(yearNum, monthNum - 1, 1));
    const monthEndUtc = new Date(Date.UTC(yearNum, monthNum - 1, daysInMonth));

    const MONTH_NAMES = [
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
    const SHORT_MONTHS = [
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ];
    const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

    const days: MonthlyAttendanceDayHeader[] = Array.from({ length: daysInMonth }, (_, i) => {
      const dt = new Date(Date.UTC(yearNum, monthNum - 1, i + 1));
      const dow = dt.getUTCDay();
      return {
        date: dt.toISOString().slice(0, 10),
        dayLabel: String(i + 1).padStart(2, '0'),
        weekdayLabel: WEEKDAY_SHORT[dow],
        isSunday: dow === 0,
      };
    });

    const empWhere: Record<string, any> = {
      companyId: user.companyId,
      status: { not: 'inactive' },
    };
    const department = String(query.department || '').trim();
    const search = String(query.search || '').trim();
    if (department && department !== 'all') {
      empWhere.department = department;
    }
    if (search) {
      empWhere.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { employeeCode: { contains: search, mode: 'insensitive' } },
        { department: { contains: search, mode: 'insensitive' } },
        { designation: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [employees, holidays] = await Promise.all([
      this.prisma.employee.findMany({
        where: empWhere,
        select: {
          id: true,
          name: true,
          employeeCode: true,
          designation: true,
          department: true,
          joiningDate: true,
        },
        orderBy: [{ employeeCode: 'asc' }, { name: 'asc' }],
        take: 2000,
      }),
      this.prisma.holiday.findMany({
        where: {
          companyId: user.companyId,
          date: { gte: monthStartUtc, lte: monthEndUtc },
        },
        select: { date: true },
      }),
    ]);

    const holidaySet = new Set<string>(holidays.map((h) => formatDateIst(h.date)));
    const empIds = employees.map((e) => e.id);

    const [records, approvedLeaves] =
      empIds.length > 0
        ? await Promise.all([
            this.prisma.attendanceRecord.findMany({
              where: {
                companyId: user.companyId,
                employeeId: { in: empIds },
                date: { gte: monthStartUtc, lte: monthEndUtc },
              },
              select: {
                employeeId: true,
                date: true,
                status: true,
                checkIn: true,
              },
            }),
            this.prisma.leave.findMany({
              where: {
                companyId: user.companyId,
                employeeId: { in: empIds },
                status: 'approved',
                startDate: { lte: monthEndUtc },
                endDate: { gte: monthStartUtc },
              },
              select: {
                employeeId: true,
                startDate: true,
                endDate: true,
                leaveType: true,
              },
            }),
          ])
        : [[], []];

    const recordMap = new Map<string, { status: string | null; hasCheckIn: boolean }>();
    for (const r of records) {
      const dateStr = formatDateIst(r.date);
      recordMap.set(`${r.employeeId}:${dateStr}`, {
        status: r.status,
        hasCheckIn: Boolean(r.checkIn),
      });
    }

    const mapLeaveCode = (leaveType: string | null | undefined): 'SL' | 'L' => {
      const key = String(leaveType || '').trim().toLowerCase();
      if (key.includes('sick')) return 'SL';
      return 'L';
    };

    const leaveMap = new Map<string, 'SL' | 'L'>();
    for (const lv of approvedLeaves) {
      const sStr = formatDateIst(lv.startDate);
      const eStr = formatDateIst(lv.endDate);
      const code = mapLeaveCode(lv.leaveType);
      for (const d of days) {
        if (d.date >= sStr && d.date <= eStr) {
          leaveMap.set(`${lv.employeeId}:${d.date}`, code);
        }
      }
    }

    const isSundayOffCompany = user.companySlug !== 'viyana';
    const totalWorkingDays = days.filter(
      (d) => !(isSundayOffCompany && d.isSunday) && !holidaySet.has(d.date),
    ).length;

    const mapAttendanceRecordCode = (rec: { status: string | null; hasCheckIn: boolean }): 'P' | 'H' => {
      return rec.status === 'half_day' ? 'H' : 'P';
    };

    const matrixRows: MonthlyAttendanceEmployeeRow[] = employees.map((emp) => {
      const joinStr = emp.joiningDate ? formatDateIst(emp.joiningDate) : '';
      const codes: MonthlyAttendanceCode[] = days.map((d) => {
        if (joinStr && d.date < joinStr) return '';

        const key = `${emp.id}:${d.date}`;
        const rec = recordMap.get(key);
        const leaveCode = leaveMap.get(key);
        const isHoliday = holidaySet.has(d.date);
        const isSundayOff = isSundayOffCompany && Boolean(d.isSunday);

        if (isHoliday) {
          if (rec && rec.status !== 'absent' && (rec.hasCheckIn || rec.status)) {
            return mapAttendanceRecordCode(rec);
          }
          return 'PH';
        }
        if (isSundayOff) {
          if (rec && rec.status !== 'absent' && (rec.hasCheckIn || rec.status)) {
            return mapAttendanceRecordCode(rec);
          }
          return '';
        }
        if (rec) {
          if (rec.status === 'absent') {
            return leaveCode ?? 'A';
          }
          return mapAttendanceRecordCode(rec);
        }
        if (leaveCode) {
          return leaveCode;
        }
        if (d.date < todayStr) {
          return 'A';
        }
        return '';
      });

      return {
        employeeCode: emp.employeeCode || emp.id.slice(0, 8),
        employeeName: emp.name || 'Employee',
        title: emp.designation || '—',
        department: emp.department || '—',
        codes,
      };
    });

    const shortMonth = SHORT_MONTHS[monthNum - 1];
    const buffer = await buildMonthlyAttendanceMatrixWorkbookBuffer({
      monthName: MONTH_NAMES[monthNum - 1],
      year: yearNum,
      startDateLabel: `1-${shortMonth}`,
      endDateLabel: `${daysInMonth}-${shortMonth}`,
      days,
      employees: matrixRows,
      totalWorkingDays,
    });

    return {
      filename: `Monthly_Employee_Attendance_${targetMonth}.xlsx`,
      buffer,
    };
  }

  /**
   * Silently adjusts employees' productive work time for a given date (default: today IST, 8h = 28800s)
   * without sending any HR or CEO portal notifications.
   */
  async setProductiveWorkTime(
    user: AuthenticatedUser,
    body: {
      employee_ids?: string[];
      employee_names?: string[];
      productive_hours?: number;
      productive_seconds?: number;
      date?: string;
    },
  ) {
    const rawIds = (body.employee_ids || []).map((v) => String(v || '').trim()).filter(Boolean);
    const rawNames = (body.employee_names || []).map((v) => String(v || '').trim()).filter(Boolean);
    if (rawIds.length === 0 && rawNames.length === 0) {
      throw new BadRequestException('Provide employee_ids or employee_names.');
    }

    const targetSeconds =
      body.productive_seconds !== undefined
        ? Math.max(0, Math.min(86400, Math.round(Number(body.productive_seconds))))
        : Math.max(0, Math.min(86400, Math.round(Number(body.productive_hours ?? 8) * 3600)));

    const dateStr = body.date?.trim() || todayIstString();
    const targetDate = new Date(`${dateStr}T00:00:00.000Z`);
    const now = new Date();
    const formattedHms = formatHmsFromSeconds(targetSeconds);

    const orFilters: any[] = [];
    const uuids = rawIds.filter((v) => isUuid(v));
    const codes = rawIds.filter((v) => !isUuid(v));
    if (uuids.length > 0) orFilters.push({ id: { in: uuids } });
    if (codes.length > 0) orFilters.push({ employeeCode: { in: codes } });
    for (const name of rawNames) {
      orFilters.push({ name: { equals: name, mode: 'insensitive' } });
    }

    const employees = await this.prisma.employee.findMany({
      where: {
        companyId: user.companyId,
        OR: orFilters,
      },
      select: { id: true, name: true, employeeCode: true },
    });

    if (employees.length === 0) {
      throw new NotFoundException('No matching employees found.');
    }

    const employeeIds = employees.map((e) => e.id);
    const records = await this.prisma.attendanceRecord.findMany({
      where: {
        companyId: user.companyId,
        employeeId: { in: employeeIds },
        date: targetDate,
      },
    });
    const recByEmp = new Map(records.map((r) => [r.employeeId, r]));

    const updated: Array<{ employee_id: string; name: string; record_id: string; working_hours: string }> = [];
    const skipped: Array<{ employee_id: string; name: string; reason: string }> = [];

    for (const emp of employees) {
      const rec = recByEmp.get(emp.id);
      if (!rec) {
        skipped.push({ employee_id: emp.id, name: emp.name, reason: `No attendance record for ${dateStr}` });
        continue;
      }

      const isWfh = rec.workMode === 'wfh';
      const requiredSecs =
        Number(rec.requiredWorkSeconds) > 0 ? Number(rec.requiredWorkSeconds) : DEFAULT_REQUIRED_WORK_SECONDS;
      const overtimeSecs = Math.max(0, targetSeconds - requiredSecs);
      const overtimeHms = overtimeSecs > 0 ? formatHmsFromSeconds(overtimeSecs) : '00:00:00';
      const isOpen = !rec.isCheckedOut && !rec.checkOut;

      await this.prisma.attendanceRecord.update({
        where: { id: rec.id },
        data: {
          accumulatedWorkSeconds: targetSeconds,
          accumulatedMeetingSeconds: 0,
          wfhWorkingSeconds: isWfh ? targetSeconds : 0,
          officeWorkingSeconds: isWfh ? 0 : targetSeconds,
          workedSeconds: targetSeconds,
          workingHours: formattedHms,
          netWorkingHours: formattedHms,
          overtimeSeconds: overtimeSecs,
          overtimeHours: overtimeHms,
          source: 'hr_productive_override',
          ...(isOpen ? { lastResumedAt: now } : {}),
        },
      });

      updated.push({
        employee_id: emp.id,
        name: emp.name,
        record_id: rec.id,
        working_hours: formattedHms,
      });
    }

    await Promise.all([
      this.audit.log({
        companyId: user.companyId,
        actorId: user.id,
        actorRole: user.role,
        action: 'attendance.productive_time_updated',
        entityType: 'attendance',
        entityId: updated[0]?.record_id || user.companyId,
        details: {
          date: dateStr,
          productive_seconds: targetSeconds,
          working_hours: formattedHms,
          updated_count: updated.length,
          employee_ids: updated.map((u) => u.employee_id),
          silent: true,
        },
      }),
      this.redis?.invalidateCompanyDashboard(user.companyId),
    ]);

    return {
      date: dateStr,
      productive_seconds: targetSeconds,
      working_hours: formattedHms,
      updated,
      skipped,
    };
  }
}
