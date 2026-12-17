import { Injectable, Optional } from '@nestjs/common';
import { PrismaService } from '../../../../infrastructure/database/prisma.service';
import { RedisService } from '../../../../infrastructure/cache/redis.service';
import { AuthenticatedUser } from '../../../../core/decorators/current-user.decorator';
import {
  formatDateIst,
  formatDateTimeIst,
  formatHmsFromSeconds,
  parseIstDateTime,
  timeIstString,
  todayIstString,
} from '../../../../shared/utils/response.util';
import { AttendanceEngineService } from '../../../attendance/application/services/attendance-engine.service';
import { estimateIndividualCheckoutUnlockMs } from '../../../attendance/algorithms/working-hours.calculator';
import { getMonthlyLateCheckinQuota } from '../../../../shared/utils/late-checkin-quota.util';

@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly engine: AttendanceEngineService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  async getDashboard(user: AuthenticatedUser, rangeParam = 'day') {
    const safeRange = ['day', 'week', 'month'].includes(rangeParam) ? rangeParam : 'day';
    if (user.role === 'ceo') {
      return this.getCeoDashboard(user, safeRange);
    }
    if (user.role === 'hr') {
      const cacheKey = `dash:${user.companyId}:hr:${safeRange}`;
      const cached = await this.redis?.getJson(cacheKey);
      if (cached) return cached;
      const fresh = await this.getHrDashboard(user, safeRange);
      await this.redis?.setJson(cacheKey, fresh, 15);
      return fresh;
    }
    const empCacheKey = `dash:${user.companyId}:emp:${user.id}`;
    const cachedEmp = await this.redis?.getJson(empCacheKey);
    if (cachedEmp) return cachedEmp;
    const freshEmp = await this.getEmployeeDashboard(user);
    await this.redis?.setJson(empCacheKey, freshEmp, 15);
    return freshEmp;
  }

  /**
   * Comprehensive CEO Executive Command dataset combining full HR/Admin user details
   * with complete employee profiles, live attendance, leaves, WFH, payroll, and audit logs.
   */
  async getCeoDashboard(user: AuthenticatedUser, rangeParam = 'day') {
    const safeRange = ['day', 'week', 'month'].includes(rangeParam) ? rangeParam : 'day';
    const cacheKey = `dash:${user.companyId}:ceo:${safeRange}`;
    const cached = await this.redis?.getJson(cacheKey);
    if (cached) return cached;
    const todayStr = todayIstString();
    const todayDate = new Date(`${todayStr}T00:00:00.000Z`);
    const monthStartStr = `${todayStr.slice(0, 7)}-01`;
    const monthStartDate = new Date(`${monthStartStr}T00:00:00.000Z`);

    const hrCacheKey = `dash:${user.companyId}:hr:${safeRange}`;
    let hrOverview = await this.redis?.getJson<any>(hrCacheKey);
    if (!hrOverview) {
      hrOverview = await this.getHrDashboard(user, safeRange);
      await this.redis?.setJson(hrCacheKey, hrOverview, 15);
    }

    const [
      adminUsers,
      adminAvatarRows,
      employeesRaw,
      empAvatarRows,
      todayAttRaw,
      monthAttRaw,
      recentLeavesRaw,
      recentWfhRaw,
      payrollsRaw,
      recentAuditRaw,
      openTicketsCount,
      openJobsCount,
    ] = await Promise.all([
      this.prisma.user.findMany({
        where: { companyId: user.companyId },
        select: {
          id: true,
          role: true,
          employeeCode: true,
          name: true,
          email: true,
          phone: true,
          department: true,
          designation: true,
          branch: true,
          status: true,
          joiningDate: true,
          reportingManager: true,
          updatedAt: true,
          createdAt: true,
        },
        orderBy: [{ role: 'asc' }, { name: 'asc' }],
      }),
      this.prisma.user.findMany({
        where: {
          companyId: user.companyId,
          profileImage: { not: null },
          NOT: { profileImage: '' },
        },
        select: { id: true },
      }),
      this.prisma.employee.findMany({
        where: { companyId: user.companyId },
        select: {
          id: true,
          employeeCode: true,
          name: true,
          email: true,
          phone: true,
          department: true,
          designation: true,
          branch: true,
          status: true,
          employmentType: true,
          basicSalary: true,
          joiningDate: true,
          dateOfBirth: true,
          reportingManager: true,
          shift: true,
          isPaused: true,
          updatedAt: true,
          createdAt: true,
          personalProfile: true,
          emergencyContact: true,
          employmentDetails: true,
          compensationDetails: true,
          itProfile: true,
          dept: { select: { id: true, name: true } },
          onboarding: {
            select: {
              status: true,
              submittedAt: true,
              reviewedAt: true,
              verifiedAt: true,
            },
          },
        },
        orderBy: [{ employeeCode: 'asc' }, { name: 'asc' }],
      }),
      this.prisma.employee.findMany({
        where: {
          companyId: user.companyId,
          profileImage: { not: null },
          NOT: { profileImage: '' },
        },
        select: { id: true },
      }),
      this.prisma.attendanceRecord.findMany({
        where: { companyId: user.companyId, date: todayDate },
      }),
      this.prisma.attendanceRecord.findMany({
        where: {
          companyId: user.companyId,
          date: { gte: monthStartDate, lte: todayDate },
        },
        select: {
          employeeId: true,
          status: true,
          lateMinutes: true,
          checkIn: true,
          workedSeconds: true,
          accumulatedWorkSeconds: true,
        },
      }),
      this.prisma.leave.findMany({
        where: { companyId: user.companyId },
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
      this.prisma.wfhRequest.findMany({
        where: { companyId: user.companyId },
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
      this.prisma.payroll.findMany({
        where: { companyId: user.companyId },
        orderBy: [{ year: 'desc' }, { month: 'desc' }],
        take: 400,
      }),
      this.prisma.auditLog.findMany({
        where: { companyId: user.companyId },
        orderBy: { createdAt: 'desc' },
        take: 60,
      }),
      this.prisma.helpdeskTicket.count({
        where: { companyId: user.companyId, status: { in: ['open', 'in_progress'] } },
      }),
      this.prisma.jobPosting.count({
        where: { companyId: user.companyId, status: 'open' },
      }),
    ]);

    const todayAttMap = new Map(todayAttRaw.map((r) => [r.employeeId, r]));
    const monthAttStatsMap = new Map<string, { present: number; late: number; hours: number }>();
    for (const r of monthAttRaw) {
      const cur = monthAttStatsMap.get(r.employeeId) || { present: 0, late: 0, hours: 0 };
      if (r.status !== 'absent' && r.checkIn) cur.present++;
      if (r.status === 'late' || (r.lateMinutes || 0) > 0) cur.late++;
      cur.hours += (Number(r.workedSeconds || r.accumulatedWorkSeconds || 0) / 3600);
      monthAttStatsMap.set(r.employeeId, cur);
    }

    const leavesByEmp = new Map<string, any[]>();
    for (const l of recentLeavesRaw) {
      const arr = leavesByEmp.get(l.employeeId) || [];
      if (arr.length < 5) {
        arr.push({
          id: l.id,
          leave_type: l.leaveType,
          start_date: formatDateIst(l.startDate),
          end_date: formatDateIst(l.endDate),
          status: l.status,
          reason: l.reason,
        });
      }
      leavesByEmp.set(l.employeeId, arr);
    }

    const wfhByEmp = new Map<string, any[]>();
    for (const w of recentWfhRaw) {
      const arr = wfhByEmp.get(w.employeeId) || [];
      if (arr.length < 5) {
        arr.push({
          id: w.id,
          start_date: formatDateIst(w.startDate),
          end_date: formatDateIst(w.endDate),
          status: w.status,
          reason: w.reason,
        });
      }
      wfhByEmp.set(w.employeeId, arr);
    }

    const latestPayrollByEmp = new Map<string, any>();
    for (const p of payrollsRaw) {
      if (!latestPayrollByEmp.has(p.employeeId)) {
        latestPayrollByEmp.set(p.employeeId, {
          month: p.month,
          year: p.year,
          basic_salary: Number(p.basicSalary || 0),
          allowances: Number(p.allowances || 0),
          deductions: Number(p.deductions || 0),
          net_salary: Number(p.netSalary || 0),
          status: p.status,
        });
      }
    }

    const auditByActor = new Map<string, any[]>();
    for (const a of recentAuditRaw) {
      if (!a.actorId) continue;
      const arr = auditByActor.get(a.actorId) || [];
      if (arr.length < 10) {
        arr.push({
          id: a.id,
          action: a.action,
          entity_type: a.entityType,
          created_at: formatDateTimeIst(a.createdAt),
        });
      }
      auditByActor.set(a.actorId, arr);
    }

    const nameLookup = new Map<string, { name: string; role: string }>();
    for (const u of adminUsers) {
      nameLookup.set(u.id, { name: u.name, role: u.role === 'ceo' ? 'CEO' : 'HR Admin' });
    }
    for (const e of employeesRaw) {
      nameLookup.set(e.id, { name: e.name, role: 'Employee' });
    }

    const adminAvatarIds = new Set(adminAvatarRows.map((a) => a.id));
    const empAvatarIds = new Set(empAvatarRows.map((a) => a.id));
    const avatarPathFor = (id: string, hasImg: boolean, updatedAt?: Date | null) => {
      if (!hasImg) return null;
      return `employees/${id}/avatar${updatedAt ? `?v=${new Date(updatedAt).getTime()}` : ''}`;
    };

    const hrAndLeadership = adminUsers.map((u) => {
      const normalizedRole = u.role?.toLowerCase() === 'ceo' ? 'ceo' : 'hr';
      const actorActions = auditByActor.get(u.id) || [];
      return {
        id: u.id,
        account_type: normalizedRole === 'ceo' ? 'ceo' : 'hr_admin',
        role: normalizedRole,
        role_label: normalizedRole === 'ceo' ? 'CEO' : 'HR Admin',
        employee_code: u.employeeCode || (normalizedRole === 'ceo' ? 'CEO001' : 'HR001'),
        name: u.name,
        email: u.email,
        phone: u.phone ?? null,
        department: u.department || (normalizedRole === 'ceo' ? 'Executive Leadership' : 'Human Resources'),
        designation: u.designation || (normalizedRole === 'ceo' ? 'Chief Executive Officer' : 'HR Manager'),
        branch: u.branch ?? null,
        status: (u.status || 'active').toLowerCase(),
        employment_type: 'full_time',
        basic_salary: 0,
        joining_date: formatDateIst(u.joiningDate),
        reporting_manager: u.reportingManager ?? null,
        profile_image: avatarPathFor(u.id, adminAvatarIds.has(u.id), u.updatedAt),
        today_attendance: null,
        month_stats: null,
        latest_payroll: null,
        onboarding_status: 'verified',
        recent_leaves: [],
        recent_wfh: [],
        recent_actions: actorActions,
        actions_count: actorActions.length,
        created_at: formatDateIst(u.createdAt),
      };
    });

    const formattedEmployees = employeesRaw.map((e) => {
      const att = todayAttMap.get(e.id);
      const monthStats = monthAttStatsMap.get(e.id) || { present: 0, late: 0, hours: 0 };
      const latestPayroll = latestPayrollByEmp.get(e.id) || null;
      return {
        id: e.id,
        account_type: 'employee',
        role: 'employee',
        role_label: 'Employee',
        employee_code: e.employeeCode,
        name: e.name,
        email: e.email,
        phone: e.phone ?? null,
        department: e.dept?.name || e.department || e.branch || '',
        designation: e.designation || 'Team Member',
        branch: e.branch ?? null,
        status: e.status || 'active',
        employment_type: e.employmentType || 'full_time',
        basic_salary: Number(e.basicSalary || 0),
        joining_date: formatDateIst(e.joiningDate),
        date_of_birth: formatDateIst(e.dateOfBirth),
        reporting_manager: e.reportingManager ?? null,
        shift: e.shift ?? null,
        is_paused: Boolean(e.isPaused),
        profile_image: avatarPathFor(e.id, empAvatarIds.has(e.id), e.updatedAt),
        personal_profile: e.personalProfile ?? undefined,
        emergency_contact: e.emergencyContact ?? undefined,
        employment_details: e.employmentDetails ?? undefined,
        compensation_details: e.compensationDetails ?? undefined,
        it_profile: e.itProfile ?? undefined,
        today_attendance: att
          ? {
              status: att.status,
              work_mode: att.workMode,
              check_in: att.checkIn || (att.clockInAt ? timeIstString(att.clockInAt) : null),
              check_out: att.checkOut || (att.checkoutAt ? timeIstString(att.checkoutAt) : null),
              total_hours: Number(((att.workedSeconds || att.accumulatedWorkSeconds || 0) / 3600).toFixed(1)),
              late_minutes: att.lateMinutes || 0,
              current_activity: att.activeActivityType || (att.isCheckedOut ? 'CHECKED_OUT' : 'working'),
            }
          : null,
        month_stats: {
          present_days: monthStats.present,
          late_days: monthStats.late,
          total_hours: Number(monthStats.hours.toFixed(1)),
        },
        latest_payroll: latestPayroll,
        onboarding_status: e.onboarding?.status || 'not_started',
        recent_leaves: leavesByEmp.get(e.id) || [],
        recent_wfh: wfhByEmp.get(e.id) || [],
        recent_actions: auditByActor.get(e.id) || [],
        actions_count: (auditByActor.get(e.id) || []).length,
        created_at: formatDateIst(e.createdAt),
      };
    });

    const allPeople = [...hrAndLeadership, ...formattedEmployees];
    const monthlySalaryBaseline = employeesRaw
      .filter((e) => e.status === 'active')
      .reduce((acc, e) => acc + Number(e.basicSalary || 0), 0);
    const latestMonthPayrollTotal = formattedEmployees.reduce(
      (acc, e) => acc + Number(e.latest_payroll?.net_salary || e.basic_salary || 0),
      0,
    );

    const pendingApprovalsTotal =
      (hrOverview.pending_leaves || 0) +
      (hrOverview.pending_wfh_requests?.length || 0) +
      (hrOverview.pending_break_requests?.length || 0) +
      (hrOverview.pending_late_approvals?.length || 0);

    const ceoResult = {
      ...hrOverview,
      ceo_summary: {
        total_people: allPeople.length,
        total_hr_and_leadership: hrAndLeadership.length,
        total_hr: hrAndLeadership.filter((u) => u.role === 'hr').length,
        total_employees: formattedEmployees.length,
        active_employees: formattedEmployees.filter((e) => e.status === 'active').length,
        present_today: hrOverview.present_today || 0,
        departments_count: (hrOverview.department_summary || []).length,
        pending_approvals: pendingApprovalsTotal,
        open_tickets: openTicketsCount,
        open_jobs: openJobsCount,
        monthly_basic_payroll: monthlySalaryBaseline,
        monthly_payroll_total: latestMonthPayrollTotal,
      },
      hr_and_leadership: hrAndLeadership,
      all_people: allPeople,
      recent_audit_logs: recentAuditRaw.slice(0, 20).map((a) => {
        const actor = a.actorId ? nameLookup.get(a.actorId) : undefined;
        return {
          id: a.id,
          actor_name: actor?.name || a.actorRole || 'System',
          actor_role: actor?.role || a.actorRole || '',
          action: a.action,
          entity_type: a.entityType,
          created_at: formatDateTimeIst(a.createdAt),
        };
      }),
    };
    await this.redis?.setJson(cacheKey, ceoResult, 15);
    return ceoResult;
  }

  private async getHrDashboard(user: AuthenticatedUser, rangeParam = 'day') {
    const todayStr = todayIstString();
    const todayDate = new Date(`${todayStr}T00:00:00.000Z`);
    const monthStartStr = `${todayStr.slice(0, 7)}-01`;
    const monthStartDate = new Date(`${monthStartStr}T00:00:00.000Z`);

    const absenceKey = `absence_checked:${user.companyId}:${todayStr}`;
    const alreadyCheckedAbsence = await this.redis?.getJson<boolean>(absenceKey);
    if (!alreadyCheckedAbsence) {
      await this.engine.markMissedAttendanceAbsent(user.companyId, user.companySlug).catch(() => null);
      await this.redis?.setJson(absenceKey, true, 3600);
    }

    const [
      employees,
      empAvatarRows,
      departments,
      todayAttRaw,
      monthAttRaw,
      pendingLeavesRaw,
      approvedLeavesToday,
      pendingWfhRaw,
      approvedWfhToday,
      pendingBreakReqsRaw,
      activeBreakSessionsRaw,
      lateCheckinNotifs,
      attSettings,
      overridesToday,
    ] = await Promise.all([
      this.prisma.employee.findMany({
        where: { companyId: user.companyId },
        select: {
          id: true,
          employeeCode: true,
          name: true,
          email: true,
          designation: true,
          department: true,
          departmentId: true,
          status: true,
          employmentType: true,
          branch: true,
          joiningDate: true,
          dateOfBirth: true,
          updatedAt: true,
          dept: { select: { id: true, name: true } },
        },
        orderBy: { name: 'asc' },
        take: 2000,
      }),
      this.prisma.employee.findMany({
        where: {
          companyId: user.companyId,
          profileImage: { not: null },
          NOT: { profileImage: '' },
        },
        select: { id: true },
      }),
      this.prisma.department.findMany({
        where: { companyId: user.companyId },
        orderBy: { name: 'asc' },
      }),
      this.prisma.attendanceRecord.findMany({
        where: { companyId: user.companyId, date: todayDate },
      }),
      this.prisma.attendanceRecord.findMany({
        where: {
          companyId: user.companyId,
          date: { gte: monthStartDate, lte: todayDate },
        },
        select: {
          date: true,
          status: true,
          lateMinutes: true,
          checkIn: true,
        },
        orderBy: { date: 'asc' },
        take: 5000,
      }),
      this.prisma.leave.findMany({
        where: { companyId: user.companyId, status: 'pending' },
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
      this.prisma.leave.findMany({
        where: {
          companyId: user.companyId,
          status: 'approved',
          startDate: { lte: todayDate },
          endDate: { gte: todayDate },
        },
      }),
      this.prisma.wfhRequest.findMany({
        where: { companyId: user.companyId, status: 'pending' },
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
      this.prisma.wfhRequest.findMany({
        where: {
          companyId: user.companyId,
          status: 'approved',
          startDate: { lte: todayDate },
          endDate: { gte: todayDate },
        },
      }),
      this.prisma.breakRequest.findMany({
        where: { companyId: user.companyId, status: 'pending' },
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
      this.prisma.breakSession.findMany({
        where: {
          companyId: user.companyId,
          status: { in: ['active', 'extended'] },
          startedAt: { gte: new Date(`${todayStr}T00:00:00+05:30`) },
        },
        orderBy: { startedAt: 'desc' },
        take: 500,
      }),
      this.prisma.notification.findMany({
        where: {
          companyId: user.companyId,
          role: 'hr',
          eventType: { in: ['late_checkin_approval', 'attendance_approval.created'] },
          isCleared: false,
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      this.engine.getAttendanceSettings(user.companyId),
      this.engine.getAutoPauseOverridesForDate(user.companyId, todayStr),
    ]);

    const empMap = new Map(employees.map((e) => [e.id, e]));
    const activeEmployees = employees.filter((e) => e.status === 'active');
    const inactiveEmployees = employees.filter((e) => e.status !== 'active');

    const empAvatarIds = new Set(empAvatarRows.map((a) => a.id));
    const hrAvatarPathFor = (id: string, updatedAt?: Date | null) => {
      if (!empAvatarIds.has(id)) return null;
      return `employees/${id}/avatar${updatedAt ? `?v=${new Date(updatedAt).getTime()}` : ''}`;
    };

    const totalEmployeesList = employees.map((e) => ({
      id: e.id,
      _id: e.id,
      employee_code: e.employeeCode,
      name: e.name,
      email: e.email,
      designation: e.designation,
      department: e.dept?.name || e.department || e.branch || '',
      department_id: e.departmentId,
      status: e.status,
      branch: e.branch,
      join_date: formatDateIst(e.joiningDate),
      profile_image: hrAvatarPathFor(e.id, e.updatedAt),
    }));

    const deptCountsById = new Map<string, number>();
    const deptCountsByName = new Map<string, number>();
    for (const e of employees) {
      if (e.departmentId) {
        deptCountsById.set(e.departmentId, (deptCountsById.get(e.departmentId) || 0) + 1);
      }
      const dName = (e.dept?.name || e.department || '').trim().toLowerCase();
      if (dName) {
        deptCountsByName.set(dName, (deptCountsByName.get(dName) || 0) + 1);
      }
    }
    const squadPalette = [
      '#2563eb',
      '#06b6d4',
      '#8b5cf6',
      '#f59e0b',
      '#10b981',
      '#ec4899',
      '#f97316',
      '#64748b',
    ];
    const totalEmpDenom = Math.max(1, employees.length);
    const departmentSummary = departments
      .map((d, idx) => {
        const count =
          deptCountsById.get(d.id) ??
          deptCountsByName.get(d.name.trim().toLowerCase()) ??
          0;
        return {
          id: d.id,
          _id: d.id,
          name: d.name,
          count,
          employee_count: count,
          percentage: Number(((count / totalEmpDenom) * 100).toFixed(1)),
          color: squadPalette[idx % squadPalette.length],
          description: d.description || '',
        };
      })
      .sort((a, b) => b.count - a.count);

    const onLeaveEmpIds = new Set(approvedLeavesToday.map((l) => l.employeeId));
    const onLeaveEmployees = approvedLeavesToday
      .map((l) => {
        const emp = empMap.get(l.employeeId);
        return emp
          ? {
              id: emp.id,
              employee_id: emp.id,
              name: emp.name,
              employee_name: emp.name,
              employee_code: emp.employeeCode,
              designation: emp.designation,
              department: emp.dept?.name || emp.department || emp.branch || '',
              profile_image: hrAvatarPathFor(emp.id, emp.updatedAt),
              leave_type: l.leaveType,
              start_date: formatDateIst(l.startDate),
              end_date: formatDateIst(l.endDate),
            }
          : null;
      })
      .filter(Boolean);

    const wfhApprovedEmpIds = new Set(approvedWfhToday.map((w) => w.employeeId));

    const attBreakMap = await this.engine.attachBreakSessionsMap(
      user.companyId,
      todayAttRaw.map((a) => a.id),
    );

    const presentEmployees: any[] = [];
    const floorEmployees: any[] = [];
    const presentEmpIds = new Set<string>();
    const wfhEmployees: any[] = [];
    let presentToday = 0;
    let lateToday = 0;
    let earlyToday = 0;
    let explicitAbsentToday = 0;
    let wfhToday = 0;

    for (const rec of todayAttRaw) {
      const emp = empMap.get(rec.employeeId);
      if (!emp) continue;
      const formatted = this.engine.formatAttendanceRecord(
        rec,
        user.companySlug,
        attBreakMap.get(rec.id),
        Boolean(overridesToday[emp.id]),
      );
      const isPresentStatus = !['absent'].includes(String(rec.status || '').toLowerCase());
      if (rec.checkIn && isPresentStatus) {
        presentToday++;
        presentEmpIds.add(emp.id);
        if ((rec.lateMinutes || 0) > 0 || rec.status === 'late') lateToday++;
        else earlyToday++;

        const row = {
          ...formatted,
          employee_name: emp.name,
          employee_code: emp.employeeCode,
          designation: emp.designation,
          department: emp.dept?.name || emp.department || emp.branch || '',
          profile_image: hrAvatarPathFor(emp.id, emp.updatedAt),
        };
        presentEmployees.push(row);

        const isWfhEntry =
          rec.mode === 'wfh' || rec.workMode === 'wfh' || wfhApprovedEmpIds.has(emp.id);
        if (isWfhEntry) {
          wfhToday++;
          wfhEmployees.push(row);
        } else {
          floorEmployees.push(row);
        }
      } else if (rec.status === 'absent') {
        explicitAbsentToday++;
      }
    }

    const fleetPriority = (r: any) => {
      if (r.is_checked_out) return 3;
      if (r.is_paused || r.hr_timer_paused) return 1;
      if (r.active_activity_type === 'lunch' || r.active_activity_type === 'break') return 1;
      return 0;
    };
    floorEmployees.sort((a, b) => fleetPriority(a) - fleetPriority(b));
    wfhEmployees.sort((a, b) => fleetPriority(a) - fleetPriority(b));

    for (const w of approvedWfhToday) {
      if (!presentEmpIds.has(w.employeeId)) {
        const emp = empMap.get(w.employeeId);
        if (emp) {
          wfhToday++;
          wfhEmployees.push({
            id: w.id,
            employee_id: emp.id,
            employee_name: emp.name,
            employee_code: emp.employeeCode,
            designation: emp.designation,
            department: emp.dept?.name || emp.department || emp.branch || '',
            mode: 'wfh',
            status: 'wfh_scheduled',
            check_in: null,
          });
        }
      }
    }

    const absentEmployees: any[] = [];
    for (const emp of activeEmployees) {
      if (!presentEmpIds.has(emp.id) && !onLeaveEmpIds.has(emp.id)) {
        absentEmployees.push({
          id: emp.id,
          name: emp.name,
          employee_code: emp.employeeCode,
          designation: emp.designation,
          department: emp.dept?.name || emp.department || emp.branch || '',
          profile_image: hrAvatarPathFor(emp.id, emp.updatedAt),
        });
      }
    }
    const absentToday = Math.max(explicitAbsentToday, absentEmployees.length);

    const pendingLeaveRequests = pendingLeavesRaw.map((l) => {
      const emp = empMap.get(l.employeeId);
      const days = Math.max(
        1,
        Math.floor((l.endDate.getTime() - l.startDate.getTime()) / 86400000) + 1,
      );
      return {
        id: l.id,
        _id: l.id,
        employee_id: l.employeeId,
        employee_name: emp?.name || 'Employee',
        employee_code: emp?.employeeCode || '',
        designation: emp?.designation || '',
        department: emp?.dept?.name || emp?.department || emp?.branch || '',
        profile_image: emp ? hrAvatarPathFor(emp.id, emp.updatedAt) : null,
        type: l.leaveType,
        leave_type: l.leaveType,
        start_date: formatDateIst(l.startDate),
        end_date: formatDateIst(l.endDate),
        days,
        reason: l.reason,
        status: l.status,
        applied_on: formatDateIst(l.createdAt),
        created_at: formatDateTimeIst(l.createdAt),
      };
    });

    const pendingWfhRequests = pendingWfhRaw.map((w) => {
      const emp = empMap.get(w.employeeId);
      const days = Math.max(
        1,
        Math.floor((w.endDate.getTime() - w.startDate.getTime()) / 86400000) + 1,
      );
      return {
        id: w.id,
        _id: w.id,
        employee_id: w.employeeId,
        employee_name: emp?.name || 'Employee',
        employee_code: emp?.employeeCode || '',
        designation: emp?.designation || '',
        department: emp?.dept?.name || emp?.department || emp?.branch || '',
        profile_image: emp ? hrAvatarPathFor(emp.id, emp.updatedAt) : null,
        start_date: formatDateIst(w.startDate),
        end_date: formatDateIst(w.endDate),
        days,
        reason: w.reason,
        status: w.status,
        created_at: formatDateTimeIst(w.createdAt),
      };
    });

    const pendingBreakRequests = pendingBreakReqsRaw.map((b) => {
      const emp = empMap.get(b.employeeId);
      return {
        id: b.id,
        _id: b.id,
        employee_id: b.employeeId,
        employee_name: emp?.name || 'Employee',
        employee_code: emp?.employeeCode || '',
        designation: emp?.designation || '',
        department: emp?.dept?.name || emp?.department || emp?.branch || '',
        profile_image: emp ? hrAvatarPathFor(emp.id, emp.updatedAt) : null,
        type: b.breakType || b.requestType || 'break',
        request_type: b.requestType || 'manual',
        break_type: b.breakType || 'manual',
        requested_minutes: b.requestedMinutes ?? b.durationMinutes ?? 0,
        duration_minutes: b.durationMinutes ?? b.requestedMinutes ?? 0,
        working_seconds_credited: b.workingSecondsCredited ?? 0,
        worked_hours:
          b.workingSecondsCredited != null
            ? formatHmsFromSeconds(b.workingSecondsCredited)
            : null,
        date: formatDateIst(b.date || b.createdAt),
        reason: b.reason,
        status: b.status,
        created_at: formatDateTimeIst(b.createdAt),
      };
    });

    const activeBreakSessions = activeBreakSessionsRaw.map((bs) => {
      const emp = empMap.get(bs.employeeId);
      return {
        id: bs.id,
        employee_id: bs.employeeId,
        employee_name: emp?.name || 'Employee',
        employee_code: emp?.employeeCode || '',
        designation: emp?.designation || '',
        department: emp?.dept?.name || emp?.department || emp?.branch || '',
        profile_image: emp ? hrAvatarPathFor(emp.id, emp.updatedAt) : null,
        break_type: bs.breakType,
        pause_kind: bs.breakType || 'break',
        started_at: formatDateTimeIst(bs.startedAt),
        expected_end_at: bs.expectedEndAt ? formatDateTimeIst(bs.expectedEndAt) : null,
        status: bs.status,
      };
    });

    const livePauses = activeBreakSessions;

    const seenLateKeys = new Set<string>();
    const pendingLateApprovals = lateCheckinNotifs
      .filter((n) => {
        const msg = String(n.message || '');
        const meta = (n.metadata && typeof n.metadata === 'object' ? n.metadata : {}) as Record<
          string,
          any
        >;
        if (msg.includes(';decision=approved') || msg.includes(';decision=rejected')) return false;
        if (meta.decision) return false;
        const checkInDate = meta.check_in_date || formatDateIst(n.createdAt);
        if (checkInDate !== todayStr) return false;
        const empKey = String(
          n.sourceRequestId || `${n.sourceEmployeeId || meta.employee_id || n.id}:${checkInDate}`,
        );
        if (seenLateKeys.has(empKey)) return false;
        seenLateKeys.add(empKey);
        return true;
      })
      .map((n) => {
        const meta = (n.metadata && typeof n.metadata === 'object' ? n.metadata : {}) as Record<
          string,
          any
        >;
        const empId = n.sourceEmployeeId ?? meta.employee_id ?? null;
        const emp = empId ? empMap.get(empId) : undefined;
        return {
          id: n.id,
          employee_id: empId,
          employee_name: n.sourceEmployeeName || emp?.name || 'Employee',
          employee_code: emp?.employeeCode || '',
          designation: emp?.designation || '',
          department: emp?.dept?.name || emp?.department || emp?.branch || '',
          profile_image: emp ? hrAvatarPathFor(emp.id, emp.updatedAt) : null,
          check_in_date: meta.check_in_date || todayStr,
          check_in_time: meta.check_in_time || '',
          late_minutes: meta.late_minutes || 0,
          request_number: Number(meta.request_number || 0) || null,
          monthly_limit: Number(meta.monthly_limit || 3),
          message: n.message,
          created_at: formatDateTimeIst(n.createdAt),
        };
      });

    // Recent hires (latest 5)
    const recentHires = [...employees]
      .sort(
        (a, b) =>
          (b.joiningDate ? new Date(b.joiningDate).getTime() : 0) -
          (a.joiningDate ? new Date(a.joiningDate).getTime() : 0),
      )
      .slice(0, 5)
      .map((e) => {
        const joined = formatDateIst(e.joiningDate);
        return {
          id: e.id,
          name: e.name,
          employee_code: e.employeeCode,
          designation: e.designation,
          department: e.dept?.name || e.department || e.branch || '',
          join_date: joined,
          joining_date: joined,
          profile_image: hrAvatarPathFor(e.id, e.updatedAt),
        };
      });

    // Upcoming birthdays (next 30 days)
    const nowDt = new Date();
    const upcomingBirthdays = employees
      .filter((e) => e.dateOfBirth)
      .map((e) => {
        const bStr = formatDateIst(e.dateOfBirth);
        const m = /(\d{2})-(\d{2})$/.exec(bStr);
        if (!m) return null;
        const bMonth = Number(m[1]);
        const bDay = Number(m[2]);
        let nextBday = new Date(Date.UTC(nowDt.getUTCFullYear(), bMonth - 1, bDay));
        if (nextBday.getTime() < nowDt.getTime() - 86400000) {
          nextBday = new Date(Date.UTC(nowDt.getUTCFullYear() + 1, bMonth - 1, bDay));
        }
        const diffDays = Math.ceil((nextBday.getTime() - nowDt.getTime()) / 86400000);
        if (diffDays < 0 || diffDays > 30) return null;
        const bdayMd = nextBday.toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
          timeZone: 'UTC',
        });
        return {
          id: e.id,
          name: e.name,
          designation: e.designation,
          department: e.dept?.name || e.department || e.branch || '',
          birthday: bStr,
          bday_md: bdayMd,
          days_until: diffDays,
        };
      })
      .filter(Boolean)
      .sort((a: any, b: any) => a.days_until - b.days_until);

    // Chart data by date in range
    const daysCount = rangeParam === 'month' ? 30 : rangeParam === 'week' ? 7 : 7;
    const chartMap = new Map<string, { date: string; present: number; late: number; absent: number }>();
    for (let i = daysCount - 1; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400000);
      const ds = formatDateIst(d);
      chartMap.set(ds, { date: ds, present: 0, late: 0, absent: 0 });
    }
    for (const r of monthAttRaw) {
      const ds = formatDateIst(r.date);
      const entry = chartMap.get(ds);
      if (!entry) continue;
      if (r.status === 'absent') entry.absent++;
      else if (r.status === 'late' || (r.lateMinutes || 0) > 0) {
        entry.present++;
        entry.late++;
      } else if (r.checkIn) {
        entry.present++;
      }
    }

    const overdueCutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const overduePendingApprovals =
      pendingLeavesRaw.filter((l) => l.createdAt < overdueCutoff).length +
      pendingWfhRaw.filter((w) => w.createdAt < overdueCutoff).length +
      pendingBreakReqsRaw.filter((b) => b.createdAt < overdueCutoff).length;

    const internCount = activeEmployees.filter(
      (e) => String(e.employmentType || '').toLowerCase() === 'intern',
    ).length;
    const fullTimeCount = Math.max(0, activeEmployees.length - internCount);

    return {
      total_employees: employees.length,
      total_employees_list: totalEmployeesList,
      active_employees: activeEmployees.length,
      inactive_employees: inactiveEmployees.length,
      department_summary: departmentSummary,
      departments: departmentSummary,
      workforce_stats: {
        total: employees.length,
        active: activeEmployees.length,
        inactive: inactiveEmployees.length,
        full_time_count: fullTimeCount,
        intern_count: internCount,
        on_leave: onLeaveEmployees.length,
        wfh_today: wfhToday,
      },
      pending_leaves: pendingLeavesRaw.length,
      present_today: presentToday,
      present_employees: presentEmployees,
      floor_employees: floorEmployees,
      late_today: lateToday,
      early_today: earlyToday,
      absent_today: absentToday,
      absent_employees: absentEmployees,
      on_leave_today: onLeaveEmployees.length,
      on_leave_employees: onLeaveEmployees,
      pending_leave_requests: pendingLeaveRequests,
      wfh_today: wfhToday,
      wfh_employees: wfhEmployees,
      pending_wfh_requests: pendingWfhRequests,
      recent_hires: recentHires,
      upcoming_birthdays: upcomingBirthdays,
      monthly_stats: {
        total_records: monthAttRaw.length,
        present: monthAttRaw.filter((r) => r.checkIn && r.status !== 'absent').length,
        late: monthAttRaw.filter((r) => r.status === 'late' || (r.lateMinutes || 0) > 0).length,
        absent: monthAttRaw.filter((r) => r.status === 'absent').length,
      },
      attendance_chart: Array.from(chartMap.values()),
      pending_break_requests: pendingBreakRequests,
      pending_late_approvals: pendingLateApprovals,
      active_break_sessions: activeBreakSessions,
      live_pauses: livePauses,
      attendance_settings: attSettings,
      overdue_pending_approvals: overduePendingApprovals,
    };
  }

  private async getEmployeeDashboard(user: AuthenticatedUser) {
    const todayStr = todayIstString();
    const todayDate = new Date(`${todayStr}T00:00:00.000Z`);

    let todayRec = await this.prisma.attendanceRecord.findFirst({
      where: { companyId: user.companyId, employeeId: user.id, date: todayDate },
    });
    if (todayRec) {
      todayRec = await this.engine.syncAutoBreaksForEmployee(
        user.companyId,
        user.companySlug,
        user.id,
        todayRec,
      );
    }

    const [
      recentRecs,
      pendingLeavesCount,
      upcomingHolidaysRaw,
      attSettings,
      todayBreakRequestsRaw,
      activeBreakSession,
      todayBreakSessionsRaw,
      approvedWfhToday,
      autoPauseOverridden,
      lateCheckinQuota,
    ] = await Promise.all([
      this.prisma.attendanceRecord.findMany({
        where: { companyId: user.companyId, employeeId: user.id },
        orderBy: { date: 'desc' },
        take: 14,
      }),
      this.prisma.leave.count({
        where: { companyId: user.companyId, employeeId: user.id, status: 'pending' },
      }),
      this.prisma.holiday.findMany({
        where: { companyId: user.companyId, date: { gte: todayDate } },
        orderBy: { date: 'asc' },
        take: 5,
      }),
      this.engine.getAttendanceSettings(user.companyId),
      this.prisma.breakRequest.findMany({
        where: {
          companyId: user.companyId,
          employeeId: user.id,
          createdAt: { gte: new Date(`${todayStr}T00:00:00+05:30`) },
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.breakSession.findFirst({
        where: {
          companyId: user.companyId,
          employeeId: user.id,
          status: { in: ['active', 'extended'] },
        },
        orderBy: { startedAt: 'desc' },
      }),
      this.prisma.breakSession.findMany({
        where: {
          companyId: user.companyId,
          employeeId: user.id,
          startedAt: { gte: new Date(`${todayStr}T00:00:00+05:30`) },
        },
        orderBy: { startedAt: 'asc' },
      }),
      this.prisma.wfhRequest.findFirst({
        where: {
          companyId: user.companyId,
          employeeId: user.id,
          status: 'approved',
          startDate: { lte: todayDate },
          endDate: { gte: todayDate },
        },
      }),
      this.engine.isAutoPauseOverridden(user.companyId, user.id, todayStr),
      getMonthlyLateCheckinQuota(this.prisma, user.companyId, user.id, todayStr),
    ]);

    const pendingBreakRequest =
      todayBreakRequestsRaw.find(
        (b) => b.status === 'pending' && b.requestType !== 'early_checkout',
      ) ?? null;
    const approvedBreakRequest =
      todayBreakRequestsRaw.find(
        (b) => b.status === 'approved' && b.requestType !== 'early_checkout',
      ) ?? null;
    const pendingEarlyCheckoutRequest =
      todayBreakRequestsRaw.find(
        (b) => b.status === 'pending' && b.requestType === 'early_checkout',
      ) ?? null;

    const breakMap = await this.engine.attachBreakSessionsMap(
      user.companyId,
      recentRecs.map((r) => r.id),
    );

    const formattedTodayBase = todayRec
      ? this.engine.formatAttendanceRecord(
          todayRec,
          user.companySlug,
          breakMap.get(todayRec.id),
          autoPauseOverridden,
        )
      : null;

    let formattedToday: any = formattedTodayBase;
    if (formattedTodayBase && todayRec?.checkIn && !todayRec.checkOut && !todayRec.isCheckedOut) {
      if (user.companySlug === 'viyana') {
        formattedToday = {
          ...formattedTodayBase,
          checkout_eligible: true,
          checkout_unlocks_at: null,
        };
      } else {
        const scheduledBreakWindows: Array<{ startMs: number; endMs: number }> = [];
        const lStart = parseIstDateTime(todayStr, `${attSettings?.lunch_start || '13:30'}:00`);
        const lEnd = parseIstDateTime(todayStr, `${attSettings?.lunch_end || '14:30'}:00`);
        const lDurMin = Number(attSettings?.lunch_duration_min);
        if (lEnd > lStart && (!Number.isFinite(lDurMin) || lDurMin > 0)) {
          const lEndMs =
            Number.isFinite(lDurMin) && lDurMin > 0
              ? Math.min(lEnd.getTime(), lStart.getTime() + lDurMin * 60000)
              : lEnd.getTime();
          if (lEndMs > lStart.getTime()) {
            scheduledBreakWindows.push({ startMs: lStart.getTime(), endMs: lEndMs });
          }
        }
        const eStart = parseIstDateTime(todayStr, `${attSettings?.evening_start || '16:30'}:00`);
        const eEnd = parseIstDateTime(todayStr, `${attSettings?.evening_end || '17:00'}:00`);
        const eDurMin = Number(attSettings?.evening_duration_min);
        if (eEnd > eStart && (!Number.isFinite(eDurMin) || eDurMin > 0)) {
          const eEndMs =
            Number.isFinite(eDurMin) && eDurMin > 0
              ? Math.min(eEnd.getTime(), eStart.getTime() + eDurMin * 60000)
              : eEnd.getTime();
          if (eEndMs > eStart.getTime()) {
            scheduledBreakWindows.push({ startMs: eStart.getTime(), endMs: eEndMs });
          }
        }

        if (activeBreakSession?.expectedEndAt) {
          scheduledBreakWindows.push({
            startMs: activeBreakSession.startedAt.getTime(),
            endMs: activeBreakSession.expectedEndAt.getTime(),
          });
        }

        const est = estimateIndividualCheckoutUnlockMs({
          nowMs: Date.now(),
          productiveSeconds: formattedTodayBase.live_productive_working_seconds ?? 0,
          requiredWorkSeconds: formattedTodayBase.required_work_seconds,
          scheduledBreakWindows,
        });
        formattedToday = {
          ...formattedTodayBase,
          checkout_eligible: est.eligible,
          remaining_work_seconds: est.remaining_work_seconds,
          checkout_unlocks_at: formatDateTimeIst(new Date(est.estimated_unlock_ms)),
        };
      }
    }

    const formattedRecent = recentRecs.map((r) =>
      this.engine.formatAttendanceRecord(r, user.companySlug, breakMap.get(r.id)),
    );

    const formatBreakReq = (b: any) =>
      b
        ? {
            id: b.id,
            _id: b.id,
            employee_id: b.employeeId,
            attendance_id: b.attendanceId,
            type: b.breakType || b.requestType || 'break',
            duration_minutes: b.durationMinutes ?? b.requestedMinutes ?? 0,
            reason: b.reason,
            status: b.status,
            created_at: formatDateTimeIst(b.createdAt),
            reviewed_at: b.approvedAt
              ? formatDateTimeIst(b.approvedAt)
              : b.rejectedAt
                ? formatDateTimeIst(b.rejectedAt)
                : null,
          }
        : null;

    const formatBreakSess = (s: any) =>
      s
        ? {
            id: s.id,
            break_type: s.breakType,
            started_at: formatDateTimeIst(s.startedAt),
            started_at_time: timeIstString(s.startedAt),
            ended_at: s.endedAt ? formatDateTimeIst(s.endedAt) : null,
            expected_end_at: s.expectedEndAt ? formatDateTimeIst(s.expectedEndAt) : null,
            status: s.status,
          }
        : null;

    return {
      today_attendance: formattedToday,
      recent_attendance: formattedRecent,
      pending_leaves: pendingLeavesCount,
      upcoming_holidays: upcomingHolidaysRaw.map((h) => ({
        id: h.id,
        name: h.title,
        title: h.title,
        date: formatDateIst(h.date),
        description: h.description ?? '',
      })),
      attendance_settings: attSettings,
      pending_break_request: formatBreakReq(pendingBreakRequest),
      approved_break_request: formatBreakReq(approvedBreakRequest),
      pending_early_checkout_request: formatBreakReq(pendingEarlyCheckoutRequest),
      today_break_requests: todayBreakRequestsRaw.map(formatBreakReq),
      active_break_session: formatBreakSess(activeBreakSession),
      today_break_sessions: todayBreakSessionsRaw.map(formatBreakSess),
      approved_wfh_today: Boolean(approvedWfhToday),
      auto_pause_overridden: autoPauseOverridden,
      late_checkin_quota: lateCheckinQuota,
      current_time_ist: timeIstString(),
    };
  }
}
