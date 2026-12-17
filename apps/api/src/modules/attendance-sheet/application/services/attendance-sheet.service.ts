import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../../../infrastructure/database/prisma.service';
import { AuthenticatedUser } from '../../../../core/decorators/current-user.decorator';
import {
  formatDateIst,
  isUuid,
  parseIstDateTime,
  timeIstString,
  todayIstString,
} from '../../../../shared/utils/response.util';
import { AttendanceEngineService } from '../../../attendance/application/services/attendance-engine.service';
import {
  computeAttendanceRate,
  getOffDayLabel,
  isScheduledOffDay as isOffDayAlgo,
} from '../../algorithms/attendance-summary.algorithm';
import { buildAttendanceSheetWorkbookBuffer } from '../../infrastructure/excel/attendance-sheet-excel.exporter';

export interface AttendanceSheetQuery {
  employee_id?: string;
  month?: string;
  from?: string;
  to?: string;
  my?: string;
  download?: string;
}

@Injectable()
export class AttendanceSheetService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly engine: AttendanceEngineService,
  ) {}

  private isScheduledOffDay(dateStr: string, holidayDates: Set<string>, bypassSat: boolean): boolean {
    return isOffDayAlgo(dateStr, holidayDates, bypassSat);
  }

  private getOffDayReason(
    dateStr: string,
    holidayMap: Map<string, string>,
    bypassSat: boolean,
  ): string {
    return getOffDayLabel(dateStr, holidayMap, bypassSat);
  }

  private fmtTime12(hms: string | null | undefined): string {
    if (!hms) return '-';
    const parts = String(hms).trim().split(':');
    const h24 = Number(parts[0] ?? 0);
    const m = String(Number(parts[1] ?? 0)).padStart(2, '0');
    const ampm = h24 >= 12 ? 'PM' : 'AM';
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    return `${String(h12).padStart(2, '0')}:${m} ${ampm}`;
  }

  private fmtHmsDisplay(secs: number): string {
    const safe = Math.max(0, Math.floor(secs || 0));
    const h = Math.floor(safe / 3600);
    const m = Math.floor((safe % 3600) / 60);
    const s = safe % 60;
    return `${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
  }

  private formatBreakSessionsForSheet(sessions: any[]) {
    return (sessions || []).map((s) => {
      const sDate = s.startedAt ? new Date(s.startedAt) : null;
      const eDate = s.endedAt ? new Date(s.endedAt) : null;
      const sHms = sDate ? timeIstString(sDate) : '';
      const eHms = eDate ? timeIstString(eDate) : '';
      const durSecs =
        sDate && eDate ? Math.max(0, Math.floor((eDate.getTime() - sDate.getTime()) / 1000)) : 0;
      const durMin = Math.round(durSecs / 60);
      return {
        break_type: s.breakType || 'break',
        started_at: sHms ? this.fmtTime12(sHms) : '-',
        ended_at: eHms ? this.fmtTime12(eHms) : 'Ongoing',
        duration_minutes: durMin,
        duration_formatted: durMin > 0 ? `${durMin}m` : '-',
        status: s.status || 'completed',
      };
    });
  }

  private parseWorkingHoursToSeconds(rec: any): number {
    if (typeof rec.workedSeconds === 'number' && rec.workedSeconds > 0) {
      return rec.workedSeconds;
    }
    const wh = String(rec.workingHours || '');
    const m = /^(\d{1,3}):(\d{2})/.exec(wh);
    if (m) {
      return Number(m[1]) * 3600 + Number(m[2]) * 60;
    }
    return 0;
  }

  async resolveEmployee(companyId: string, idInput: string) {
    const where = isUuid(idInput)
      ? { id: idInput, companyId }
      : { companyId, legacyMongoId: idInput };
    return this.prisma.employee.findFirst({
      where,
      include: { dept: { select: { name: true } } },
    });
  }

  async getSheet(user: AuthenticatedUser, query: AttendanceSheetQuery) {
    const isEmployeeRole = user.role === 'employee';
    const isPersonalRequest = isEmployeeRole || query.my === '1';
    const empId = isPersonalRequest ? user.id : String(query.employee_id || '').trim();

    if (!empId) {
      throw new BadRequestException('employee_id parameter is required.');
    }

    const emp = await this.resolveEmployee(user.companyId, empId);
    if (!emp) {
      throw new NotFoundException('Employee not found.');
    }

    const todayStr = todayIstString();
    const joinStr = emp.joiningDate ? formatDateIst(emp.joiningDate) : '2000-01-01';
    const monthParam = String(query.month || todayStr.slice(0, 7)).trim();
    const fromParam = String(query.from || '').trim();
    const toParam = String(query.to || '').trim();

    let startDateStr: string;
    let endDateStr: string;

    if (fromParam && toParam) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(fromParam) || !/^\d{4}-\d{2}-\d{2}$/.test(toParam)) {
        throw new BadRequestException('Invalid date format. Expected YYYY-MM-DD.');
      }
      const fromDt = new Date(`${fromParam}T00:00:00.000Z`);
      const toDt = new Date(`${toParam}T00:00:00.000Z`);
      if (
        Number.isNaN(fromDt.getTime()) ||
        Number.isNaN(toDt.getTime()) ||
        fromDt.toISOString().slice(0, 10) !== fromParam ||
        toDt.toISOString().slice(0, 10) !== toParam ||
        fromParam > toParam
      ) {
        throw new BadRequestException('Invalid date range.');
      }
      if (toDt.getTime() - fromDt.getTime() > 366 * 86400000) {
        throw new BadRequestException('Date range cannot exceed 366 days.');
      }
      startDateStr = fromParam;
      endDateStr = toParam;
    } else {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(monthParam)) {
        throw new BadRequestException('Invalid month format. Expected YYYY-MM.');
      }
      const [y, m] = monthParam.split('-').map(Number);
      const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
      startDateStr = `${monthParam}-01`;
      endDateStr = `${monthParam}-${String(lastDay).padStart(2, '0')}`;
    }

    const effectiveEndStr = endDateStr > todayStr ? todayStr : endDateStr;
    const effectiveStartStr = startDateStr < joinStr ? joinStr : startDateStr;

    const startDb = new Date(`${startDateStr}T00:00:00.000Z`);
    const endDb = new Date(`${endDateStr}T23:59:59.999Z`);

    const [attRecords, breakSessions, holidays, approvedLeaves, approvedWfh] = await Promise.all([
      this.prisma.attendanceRecord.findMany({
        where: {
          companyId: user.companyId,
          employeeId: emp.id,
          date: { gte: startDb, lte: endDb },
        },
        orderBy: { date: 'asc' },
      }),
      this.prisma.breakSession.findMany({
        where: {
          companyId: user.companyId,
          employeeId: emp.id,
          startedAt: {
            gte: parseIstDateTime(startDateStr, '00:00:00'),
            lte: parseIstDateTime(endDateStr, '23:59:59'),
          },
        },
        orderBy: { startedAt: 'asc' },
      }),
      this.prisma.holiday.findMany({
        where: {
          companyId: user.companyId,
          date: { gte: startDb, lte: endDb },
        },
      }),
      this.prisma.leave.findMany({
        where: {
          companyId: user.companyId,
          employeeId: emp.id,
          status: 'approved',
          startDate: { lte: endDb },
          endDate: { gte: startDb },
        },
      }),
      this.prisma.wfhRequest.findMany({
        where: {
          companyId: user.companyId,
          employeeId: emp.id,
          status: 'approved',
          startDate: { lte: endDb },
          endDate: { gte: startDb },
        },
      }),
    ]);

    const attByDate = new Map<string, any>();
    for (const a of attRecords) {
      attByDate.set(formatDateIst(a.date), a);
    }

    const breaksByAttId = new Map<string, any[]>();
    const breaksByDate = new Map<string, any[]>();
    for (const bs of breakSessions) {
      const bArr = breaksByAttId.get(bs.attendanceId) ?? [];
      bArr.push(bs);
      breaksByAttId.set(bs.attendanceId, bArr);
      if (bs.startedAt) {
        const dKey = formatDateIst(bs.startedAt);
        const dArr = breaksByDate.get(dKey) ?? [];
        dArr.push(bs);
        breaksByDate.set(dKey, dArr);
      }
    }

    const holidayDates = new Set<string>();
    const holidayMap = new Map<string, string>();
    for (const h of holidays) {
      const ds = formatDateIst(h.date);
      holidayDates.add(ds);
      holidayMap.set(ds, h.title);
    }

    const leaveDates = new Map<string, string>();
    for (const l of approvedLeaves) {
      const s = formatDateIst(l.startDate);
      const e = formatDateIst(l.endDate);
      let cur = new Date(`${s}T00:00:00.000Z`);
      const last = new Date(`${e}T00:00:00.000Z`);
      while (cur <= last) {
        const ds = cur.toISOString().slice(0, 10);
        leaveDates.set(ds, l.leaveType || 'Leave');
        cur = new Date(cur.getTime() + 86400000);
      }
    }

    const wfhDates = new Set<string>();
    for (const w of approvedWfh) {
      const s = formatDateIst(w.startDate);
      const e = formatDateIst(w.endDate);
      let cur = new Date(`${s}T00:00:00.000Z`);
      const last = new Date(`${e}T00:00:00.000Z`);
      while (cur <= last) {
        wfhDates.add(cur.toISOString().slice(0, 10));
        cur = new Date(cur.getTime() + 86400000);
      }
    }

    const bypassSat = user.companySlug === 'viyana';

    let totalWorkingDays = 0;
    let presentDays = 0;
    let lateDays = 0;
    let absentDays = 0;
    let halfDays = 0;
    let wfhDays = 0;
    let leaveDays = 0;
    let holidayCount = 0;
    let offDays = 0;
    let workedOffDays = 0;
    let totalWorkedSeconds = 0;
    let totalBreakSeconds = 0;

    const rows: any[] = [];
    let curDt = new Date(`${startDateStr}T00:00:00.000Z`);
    const endLoopDt = new Date(`${endDateStr}T00:00:00.000Z`);

    while (curDt <= endLoopDt) {
      const dStr = curDt.toISOString().slice(0, 10);
      const dispDt = new Date(`${dStr}T00:00:00+05:30`);
      const dayName = dispDt.toLocaleDateString('en-US', {
        weekday: 'long',
        timeZone: 'Asia/Kolkata',
      });
      const dayShort = dispDt.toLocaleDateString('en-US', {
        weekday: 'short',
        timeZone: 'Asia/Kolkata',
      });
      const rec = attByDate.get(dStr);
      const isOff = this.isScheduledOffDay(dStr, holidayDates, bypassSat);
      const offReason = this.getOffDayReason(dStr, holidayMap, bypassSat);
      const isFuture = dStr > effectiveEndStr;
      const isBeforeJoin = dStr < effectiveStartStr;

      if (rec) {
        const live = this.engine.calcLiveDurations(rec, user.companySlug);
        const sessions = breaksByAttId.get(rec.id) ?? breaksByDate.get(dStr) ?? [];
        const formattedBreaks = this.formatBreakSessionsForSheet(sessions);

        const recBreakSecs =
          live.total_break_seconds ||
          rec.totalBreakSeconds ||
          sessions.reduce((acc, s) => {
            if (s.startedAt && s.endedAt) {
              return acc + Math.max(0, Math.floor((s.endedAt.getTime() - s.startedAt.getTime()) / 1000));
            }
            return acc;
          }, 0);

        const workedSecs =
          live.live_productive_working_seconds || this.parseWorkingHoursToSeconds(rec);

        const statusLower = String(rec.status || 'present').toLowerCase();
        const isWfh = rec.mode === 'wfh' || rec.workMode === 'wfh' || wfhDates.has(dStr);
        const workedOff = Boolean(isOff && rec.checkIn && statusLower !== 'absent');

        if (!isOff && !isFuture && !isBeforeJoin) {
          totalWorkingDays++;
        }

        if (statusLower === 'absent') {
          if (!isOff) absentDays++;
        } else if (statusLower === 'half_day') {
          halfDays++;
          if (isWfh) wfhDays++;
          if (workedOff) workedOffDays++;
        } else {
          if (rec.checkIn) {
            presentDays++;
            if (statusLower === 'late' || (rec.lateMinutes || 0) > 0) lateDays++;
            if (isWfh) wfhDays++;
            if (workedOff) workedOffDays++;
          }
        }

        totalWorkedSeconds += workedSecs;
        totalBreakSeconds += recBreakSecs;

        rows.push({
          date: dStr,
          day: dayName,
          day_name: dayShort,
          row_type: statusLower === 'absent' ? 'absent' : 'work',
          status: statusLower,
          status_label: isOff
            ? `${statusLower.replace(/_/g, ' ').toUpperCase()} (${offReason})`
            : statusLower.replace(/_/g, ' ').toUpperCase(),
          is_off_day: isOff,
          worked_off_day: workedOff,
          off_reason: offReason || null,
          special_label: workedOff ? offReason : null,
          check_in: rec.checkIn ?? null,
          check_out: rec.checkOut ?? null,
          check_in_display: rec.checkIn ? this.fmtTime12(rec.checkIn) : '-',
          check_out_display: rec.checkOut ? this.fmtTime12(rec.checkOut) : rec.checkIn ? 'Active' : '-',
          check_in_raw: rec.checkIn ?? null,
          check_out_raw: rec.checkOut ?? null,
          working_hours: live.working_hours || rec.workingHours || null,
          worked_formatted: this.fmtHmsDisplay(workedSecs),
          worked_seconds: workedSecs,
          break_seconds: recBreakSecs,
          break_formatted: this.fmtHmsDisplay(recBreakSecs),
          breaks: formattedBreaks,
          late_minutes: rec.lateMinutes || 0,
          mode: isWfh ? 'wfh' : 'office',
          task: rec.dailyTaskUpdate ?? '',
          daily_task_update: rec.dailyTaskUpdate ?? '',
          task_status: rec.taskStatus ?? null,
          source: rec.source ?? null,
          checkin_location: rec.checkinLocation ?? null,
        });
      } else if (isOff) {
        const isHoliday = holidayMap.has(dStr);
        if (isHoliday) holidayCount++;
        else offDays++;

        rows.push({
          date: dStr,
          day: dayName,
          day_name: dayShort,
          row_type: isHoliday ? 'holiday' : 'week_off',
          status: isHoliday ? 'holiday' : 'week_off',
          status_label: offReason,
          is_off_day: true,
          worked_off_day: false,
          off_reason: offReason,
          special_label: offReason,
          check_in: null,
          check_out: null,
          check_in_display: '-',
          check_out_display: '-',
          check_in_raw: null,
          check_out_raw: null,
          working_hours: null,
          worked_formatted: '-',
          worked_seconds: 0,
          break_seconds: 0,
          break_formatted: '-',
          breaks: [],
          late_minutes: 0,
          mode: null,
          task: '',
          daily_task_update: '',
          task_status: null,
          source: null,
          checkin_location: null,
        });
      } else if (leaveDates.has(dStr)) {
        totalWorkingDays++;
        leaveDays++;
        const lType = leaveDates.get(dStr) || 'Leave';
        rows.push({
          date: dStr,
          day: dayName,
          day_name: dayShort,
          row_type: 'absent',
          status: 'on_leave',
          status_label: `On Leave (${lType})`,
          is_off_day: false,
          worked_off_day: false,
          off_reason: null,
          special_label: `On Leave (${lType})`,
          check_in: null,
          check_out: null,
          check_in_display: '-',
          check_out_display: '-',
          check_in_raw: null,
          check_out_raw: null,
          working_hours: null,
          worked_formatted: '-',
          worked_seconds: 0,
          break_seconds: 0,
          break_formatted: '-',
          breaks: [],
          late_minutes: 0,
          mode: null,
          task: `On Leave (${lType})`,
          daily_task_update: '',
          task_status: null,
          source: null,
          checkin_location: null,
        });
      } else if (isFuture || isBeforeJoin) {
        rows.push({
          date: dStr,
          day: dayName,
          day_name: dayShort,
          row_type: isBeforeJoin ? 'week_off' : 'upcoming',
          status: isBeforeJoin ? 'not_joined' : 'upcoming',
          status_label: isBeforeJoin ? 'Not Joined' : 'Upcoming',
          is_off_day: false,
          worked_off_day: false,
          off_reason: null,
          special_label: isBeforeJoin ? 'Not Joined' : 'Upcoming',
          check_in: null,
          check_out: null,
          check_in_display: '-',
          check_out_display: '-',
          check_in_raw: null,
          check_out_raw: null,
          working_hours: null,
          worked_formatted: '-',
          worked_seconds: 0,
          break_seconds: 0,
          break_formatted: '-',
          breaks: [],
          late_minutes: 0,
          mode: null,
          task: '',
          daily_task_update: '',
          task_status: null,
          source: null,
          checkin_location: null,
        });
      } else {
        totalWorkingDays++;
        absentDays++;
        rows.push({
          date: dStr,
          day: dayName,
          day_name: dayShort,
          row_type: 'absent',
          status: 'absent',
          status_label: 'Absent',
          is_off_day: false,
          worked_off_day: false,
          off_reason: null,
          special_label: null,
          check_in: null,
          check_out: null,
          check_in_display: '-',
          check_out_display: '-',
          check_in_raw: null,
          check_out_raw: null,
          working_hours: null,
          worked_formatted: '00h 00m 00s',
          worked_seconds: 0,
          break_seconds: 0,
          break_formatted: '-',
          breaks: [],
          late_minutes: 0,
          mode: null,
          task: '',
          daily_task_update: '',
          task_status: null,
          source: null,
          checkin_location: null,
        });
      }

      curDt = new Date(curDt.getTime() + 86400000);
    }

    const attendanceRate = computeAttendanceRate(presentDays, halfDays, totalWorkingDays);

    return {
      employee: {
        id: emp.id,
        employee_code: emp.employeeCode,
        name: emp.name,
        email: emp.email,
        designation: emp.designation,
        department: emp.dept?.name || emp.department || emp.branch || '',
        join_date: joinStr,
      },
      period: {
        month: fromParam && toParam ? undefined : monthParam,
        from: startDateStr,
        to: endDateStr,
      },
      summary: {
        present: presentDays,
        absent: absentDays,
        late: lateDays,
        week_off: offDays,
        holiday: holidayCount,
        worked_off_day: workedOffDays,
        total_working_days: totalWorkingDays,
        present_days: presentDays,
        late_days: lateDays,
        absent_days: absentDays,
        half_days: halfDays,
        wfh_days: wfhDays,
        leave_days: leaveDays,
        holiday_days: holidayCount,
        off_days: offDays,
        attendance_rate: attendanceRate,
        total_worked_seconds: totalWorkedSeconds,
        total_worked_formatted: this.fmtHmsDisplay(totalWorkedSeconds),
        total_break_seconds: totalBreakSeconds,
        total_break_formatted: this.fmtHmsDisplay(totalBreakSeconds),
      },
      rows,
    };
  }

  async updateTaskStatus(
    user: AuthenticatedUser,
    body: { date?: string; status?: string },
  ) {
    if (user.role !== 'employee') {
      throw new ForbiddenException('Only employees can update their own daily task status.');
    }
    const todayStr = todayIstString();
    const targetDate = String(body.date || todayStr).trim();
    if (targetDate !== todayStr) {
      throw new ForbiddenException("Task status can only be updated for today's attendance.");
    }
    const status = String(body.status || '').trim().toLowerCase();
    if (!['pending', 'completed'].includes(status)) {
      throw new BadRequestException("Task status must be either 'pending' or 'completed'.");
    }

    const todayDate = new Date(`${todayStr}T00:00:00.000Z`);
    const rec = await this.prisma.attendanceRecord.findFirst({
      where: { companyId: user.companyId, employeeId: user.id, date: todayDate },
    });
    if (!rec) {
      throw new NotFoundException('Attendance record not found for today.');
    }

    await this.prisma.attendanceRecord.update({
      where: { id: rec.id },
      data: { taskStatus: status },
    });

    return { date: todayStr, task_status: status };
  }

  async generateWorkbookBuffer(sheet: Awaited<ReturnType<AttendanceSheetService['getSheet']>>): Promise<{
    buffer: Buffer;
    filename: string;
  }> {
    return buildAttendanceSheetWorkbookBuffer(sheet);
  }
}
