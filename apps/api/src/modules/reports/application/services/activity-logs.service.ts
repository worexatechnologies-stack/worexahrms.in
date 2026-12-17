import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../infrastructure/database/prisma.service';
import { AuthenticatedUser } from '../../../../core/decorators/current-user.decorator';
import {
  formatDateIst,
  formatDateTimeIst,
  parseIstDateTime,
  todayIstString,
} from '../../../../shared/utils/response.util';

type SeverityLevel = 'warning' | 'error' | 'info' | 'success';

const SEVERITY_VALUES = new Set<string>(['warning', 'error', 'info', 'success']);

const LEAVE_LABELS: Record<string, string> = {
  casual: 'Casual Leave',
  sick: 'Sick Leave',
  earned: 'Annual Leave',
  other: 'Other Leave',
};

function formatLeaveTypeLabel(rawType?: string | null): string {
  const key = String(rawType || '').trim().toLowerCase();
  if (!key) return 'Leave';
  if (LEAVE_LABELS[key]) return LEAVE_LABELS[key];
  return key
    .split('_')
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(' ');
}

function classifyEventCategory(rawValue?: string | null): string {
  const ev = String(rawValue || '').toLowerCase();
  if (ev.includes('leave')) return 'leave';
  if (ev.includes('wfh')) return 'wfh';
  if (ev.includes('break') || ev.includes('pause') || ev.includes('lunch')) return 'break';
  if (
    ev.includes('attendance') ||
    ev.includes('checkin') ||
    ev.includes('check_in') ||
    ev.includes('checkout') ||
    ev.includes('check_out') ||
    ev.includes('late') ||
    ev.includes('daily_work') ||
    ev.includes('presence')
  ) {
    return 'attendance';
  }
  if (ev.includes('payroll') || ev.includes('payslip') || ev.includes('salary')) return 'payroll';
  if (ev.includes('employee') || ev.includes('onboarding') || ev.includes('department')) {
    return 'employee';
  }
  if (ev.includes('helpdesk') || ev.includes('ticket')) return 'helpdesk';
  if (
    ev.includes('auth') ||
    ev.includes('login') ||
    ev.includes('password') ||
    ev.includes('logout') ||
    ev.includes('security')
  ) {
    return 'auth';
  }
  return 'system';
}

function inferNotificationSeverity(rawType?: string | null, eventType?: string | null): SeverityLevel {
  const norm = String(rawType || '').trim().toLowerCase();
  if (SEVERITY_VALUES.has(norm)) return norm as SeverityLevel;
  const ev = String(eventType || '').toLowerCase();
  if (ev.includes('error') || ev.includes('fail')) return 'error';
  if (ev.includes('warn') || ev.includes('late') || ev.includes('pause') || ev.includes('reject')) {
    return 'warning';
  }
  if (ev.includes('approve') || ev.includes('success') || ev.includes('resume')) return 'success';
  return 'info';
}

function inferAuditSeverity(action?: string | null): SeverityLevel {
  const act = String(action || '').toLowerCase();
  if (act.includes('fail') || act.includes('error') || act.includes('denied') || act.includes('block')) {
    return 'error';
  }
  if (
    act.includes('reject') ||
    act.includes('delete') ||
    act.includes('revoke') ||
    act.includes('lock') ||
    act.includes('deactivate') ||
    act.includes('pause') ||
    act.includes('override')
  ) {
    return 'warning';
  }
  if (
    act.includes('approve') ||
    act.includes('create') ||
    act.includes('verify') ||
    act.includes('unlock') ||
    act.includes('resume') ||
    act.includes('complete') ||
    act.includes('paid')
  ) {
    return 'success';
  }
  return 'info';
}

function stripInlineMetaTokens(message?: string | null): string {
  if (!message) return '';
  const withoutDecision = String(message).replace(/;decision=[^;]+/gi, '');
  if (withoutDecision.includes('=')) {
    const cleanParts = withoutDecision
      .split(';')
      .map((p) => p.trim())
      .filter((p) => p && !p.includes('='));
    if (cleanParts.length > 0) return cleanParts.join(' — ');
  }
  return withoutDecision.replace(/^;+|;+$/g, '').trim();
}

@Injectable()
export class ActivityLogsService {
  constructor(private readonly prisma: PrismaService) {}

  private assertValidCalendarDate(dateStr: string, label: string): void {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      throw new BadRequestException(`Invalid ${label} date format. Expected YYYY-MM-DD.`);
    }
    const dt = new Date(`${dateStr}T00:00:00.000Z`);
    if (Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== dateStr) {
      throw new BadRequestException(`Invalid calendar ${label} date.`);
    }
  }

  async getLogs(
    user: AuthenticatedUser,
    query: {
      date?: string;
      from?: string;
      to?: string;
      leave_date?: string;
      leave_from?: string;
      leave_to?: string;
      type?: string;
      severity?: string;
      category?: string;
      search?: string;
      page?: string;
      per_page?: string;
    },
  ) {
    const today = todayIstString();
    const dateFilter = String(query.date || '').trim();
    const fromFilter = String(query.from || '').trim();
    const toFilter = String(query.to || '').trim();
    const rawTypeFilter = String(query.type || 'all').trim().toLowerCase();
    const rawSeverityFilter = String(query.severity || '').trim().toLowerCase();
    const rawCategoryFilter = String(query.category || '').trim().toLowerCase();
    const search = String(query.search || '').trim().toLowerCase();

    const severityFilter =
      rawSeverityFilter && rawSeverityFilter !== 'all'
        ? rawSeverityFilter
        : SEVERITY_VALUES.has(rawTypeFilter)
          ? rawTypeFilter
          : 'all';

    const categoryFilter =
      rawCategoryFilter && rawCategoryFilter !== 'all'
        ? rawCategoryFilter
        : rawTypeFilter && rawTypeFilter !== 'all' && !SEVERITY_VALUES.has(rawTypeFilter)
          ? rawTypeFilter
          : 'all';

    const rawPage = Number(query.page);
    const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
    const rawPerPage = Number(query.per_page);
    const perPage = Number.isInteger(rawPerPage) ? Math.min(200, Math.max(10, rawPerPage)) : 50;

    let startDateStr = fromFilter || dateFilter || today;
    let endDateStr = toFilter || dateFilter || today;
    if (!dateFilter && !fromFilter && !toFilter) {
      const startDt = new Date(Date.now() - 30 * 86400000);
      startDateStr = formatDateIst(startDt);
      endDateStr = today;
    }

    this.assertValidCalendarDate(startDateStr, 'start');
    this.assertValidCalendarDate(endDateStr, 'end');

    const startDb = parseIstDateTime(startDateStr, '00:00:00');
    const endDb = parseIstDateTime(endDateStr, '23:59:59');
    if (endDb < startDb) {
      throw new BadRequestException('End date cannot be earlier than start date.');
    }
    if (endDb.getTime() - startDb.getTime() > 90 * 86400000) {
      throw new BadRequestException('Activity log date range cannot exceed 90 days.');
    }

    const leaveDate = String(query.leave_date || '').trim();
    const leaveFrom = String(query.leave_from || leaveDate || '').trim();
    const leaveTo = String(query.leave_to || leaveDate || '').trim();
    if (leaveFrom) this.assertValidCalendarDate(leaveFrom, 'leave_from');
    if (leaveTo) this.assertValidCalendarDate(leaveTo, 'leave_to');

    const effectiveLeaveFrom = leaveFrom || (fromFilter || dateFilter ? startDateStr : '');
    const effectiveLeaveTo = leaveTo || (toFilter || dateFilter ? endDateStr : '');

    const [notifs, auditLogs, employees, adminUsers, leavesRaw] = await Promise.all([
      this.prisma.notification.findMany({
        where: {
          companyId: user.companyId,
          createdAt: { gte: startDb, lte: endDb },
        },
        orderBy: { createdAt: 'desc' },
        take: 1000,
      }),
      this.prisma.auditLog.findMany({
        where: {
          companyId: user.companyId,
          createdAt: { gte: startDb, lte: endDb },
        },
        orderBy: { createdAt: 'desc' },
        take: 500,
      }),
      this.prisma.employee.findMany({
        where: { companyId: user.companyId },
        select: { id: true, name: true, employeeCode: true, designation: true },
        take: 2000,
      }),
      this.prisma.user.findMany({
        where: { companyId: user.companyId },
        select: { id: true, name: true, role: true, employeeCode: true },
        take: 200,
      }),
      this.prisma.leave.findMany({
        where: { companyId: user.companyId },
        orderBy: { createdAt: 'desc' },
        take: 500,
      }),
    ]);

    const empMap = new Map(employees.map((e) => [e.id, e]));
    const actorMap = new Map(adminUsers.map((u) => [u.id, u]));

    const baseMatchedLogs: any[] = [];
    const seenIds = new Set<string>();

    for (const n of notifs) {
      const evType = String(n.eventType || '').toLowerCase();
      const category = classifyEventCategory(evType || n.title);
      const severity = inferNotificationSeverity(n.type, evType);

      if (categoryFilter !== 'all' && category !== categoryFilter && !evType.includes(categoryFilter)) {
        continue;
      }

      const emp = n.sourceEmployeeId ? empMap.get(n.sourceEmployeeId) : undefined;
      const adminActor = n.sourceEmployeeId ? actorMap.get(n.sourceEmployeeId) : undefined;
      const empName = n.sourceEmployeeName || emp?.name || adminActor?.name || 'System';
      const empCode = emp?.employeeCode ?? adminActor?.employeeCode ?? null;
      const cleanSummary = stripInlineMetaTokens(n.message);

      if (
        search &&
        !empName.toLowerCase().includes(search) &&
        !String(empCode || '').toLowerCase().includes(search) &&
        !String(n.title || '').toLowerCase().includes(search) &&
        !String(n.message || '').toLowerCase().includes(search) &&
        !cleanSummary.toLowerCase().includes(search) &&
        !category.includes(search)
      ) {
        continue;
      }

      const key = n.eventId || n.id;
      if (seenIds.has(key)) continue;
      seenIds.add(key);

      const metaObj =
        n.metadata && typeof n.metadata === 'object' ? (n.metadata as Record<string, any>) : {};

      baseMatchedLogs.push({
        _ts: n.createdAt.getTime(),
        id: n.id,
        source: 'notification',
        category,
        event_type: n.eventType || 'notification',
        title: n.title,
        message: n.message,
        summary: cleanSummary || n.title,
        type: severity,
        severity,
        employee_id: n.sourceEmployeeId ?? null,
        employee_name: empName,
        employee_code: empCode,
        role: n.role,
        created_at: formatDateTimeIst(n.createdAt),
        date: formatDateIst(n.createdAt),
        metadata: {
          ...metaObj,
          employee_name: metaObj.employee_name || empName,
          employee_code: metaObj.employee_code || empCode || undefined,
        },
      });
    }

    for (const a of auditLogs) {
      const category = classifyEventCategory(`${a.entityType || ''} ${a.action || ''}`);
      const severity = inferAuditSeverity(a.action);

      if (
        categoryFilter !== 'all' &&
        category !== categoryFilter &&
        !String(a.action || '').toLowerCase().includes(categoryFilter) &&
        !String(a.entityType || '').toLowerCase().includes(categoryFilter)
      ) {
        continue;
      }

      const emp = a.actorId ? empMap.get(a.actorId) : undefined;
      const adminActor = a.actorId ? actorMap.get(a.actorId) : undefined;
      const actorName =
        adminActor?.name ||
        emp?.name ||
        (a.actorRole === 'ceo' ? 'CEO' : a.actorRole === 'hr' ? 'HR Admin' : 'System');
      const actorCode = adminActor?.employeeCode ?? emp?.employeeCode ?? null;
      const readableTitle = a.action
        .replace(/[._]/g, ' ')
        .replace(/\b\w/g, (c) => c.toUpperCase());
      const details =
        a.details && typeof a.details === 'object' ? (a.details as Record<string, any>) : {};
      const detailText =
        typeof details.reason === 'string' && details.reason.trim()
          ? `${actorName} performed ${readableTitle} — ${details.reason.trim()}`
          : `${actorName} performed ${readableTitle}`;

      if (
        search &&
        !actorName.toLowerCase().includes(search) &&
        !String(actorCode || '').toLowerCase().includes(search) &&
        !a.action.toLowerCase().includes(search) &&
        !readableTitle.toLowerCase().includes(search) &&
        !detailText.toLowerCase().includes(search) &&
        !category.includes(search)
      ) {
        continue;
      }

      baseMatchedLogs.push({
        _ts: a.createdAt.getTime(),
        id: a.id,
        source: 'audit',
        category,
        event_type: a.action,
        title: readableTitle,
        message: detailText,
        summary: detailText,
        type: severity,
        severity,
        employee_id: a.actorId ?? null,
        employee_name: actorName,
        employee_code: actorCode,
        role: a.actorRole ?? adminActor?.role ?? 'hr',
        created_at: formatDateTimeIst(a.createdAt),
        date: formatDateIst(a.createdAt),
        metadata: {
          ...details,
          actor_name: actorName,
          actor_role: a.actorRole ?? adminActor?.role ?? 'hr',
          entity_type: a.entityType,
          entity_id: a.entityId ?? undefined,
          ip_address: a.ipAddress ?? undefined,
        },
      });
    }

    // Compute accurate counts across ALL matched events before severity filtering & pagination
    const severitySummary = {
      total: baseMatchedLogs.length,
      warning: 0,
      error: 0,
      info: 0,
      success: 0,
    };
    const categorySummary: Record<string, number> = {};
    for (const entry of baseMatchedLogs) {
      const sev = entry.type as SeverityLevel;
      if (severitySummary[sev] !== undefined) severitySummary[sev]++;
      categorySummary[entry.category] = (categorySummary[entry.category] || 0) + 1;
    }

    const filteredLogs =
      severityFilter === 'all'
        ? baseMatchedLogs
        : baseMatchedLogs.filter((entry) => entry.type === severityFilter);

    filteredLogs.sort((a, b) => b._ts - a._ts);

    const total = filteredLogs.length;
    const totalPages = Math.max(1, Math.ceil(total / perPage));
    const safePage = Math.min(page, totalPages);
    const pagedLogs = filteredLogs
      .slice((safePage - 1) * perPage, safePage * perPage)
      .map(({ _ts, ...rest }) => rest);

    const formattedLeaves = leavesRaw
      .map((l) => {
        const emp = empMap.get(l.employeeId);
        const reviewer = l.decidedBy ? actorMap.get(l.decidedBy) || empMap.get(l.decidedBy) : undefined;
        const sDate = formatDateIst(l.startDate);
        const eDate = formatDateIst(l.endDate);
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
          type: l.leaveType,
          leave_type: formatLeaveTypeLabel(l.leaveType),
          start_date: sDate,
          end_date: eDate,
          days,
          reason: l.reason,
          status: l.status,
          applied_on: formatDateIst(l.createdAt),
          reviewed_by: l.decidedBy ?? null,
          reviewed_by_name: reviewer?.name ?? null,
          reviewed_at: l.decidedAt ? formatDateTimeIst(l.decidedAt) : null,
        };
      })
      .filter((l) => {
        if (effectiveLeaveFrom && l.end_date < effectiveLeaveFrom) return false;
        if (effectiveLeaveTo && l.start_date > effectiveLeaveTo) return false;
        if (
          search &&
          !l.employee_name.toLowerCase().includes(search) &&
          !l.employee_code.toLowerCase().includes(search) &&
          !l.type.toLowerCase().includes(search) &&
          !l.leave_type.toLowerCase().includes(search)
        ) {
          return false;
        }
        return true;
      });

    const leaveSummary = {
      total: formattedLeaves.length,
      approved: formattedLeaves.filter((l) => l.status === 'approved').length,
      pending: formattedLeaves.filter((l) => l.status === 'pending').length,
      rejected: formattedLeaves.filter((l) => l.status === 'rejected').length,
    };

    return {
      logs: pagedLogs,
      pagination: {
        page: safePage,
        per_page: perPage,
        total,
        total_pages: totalPages,
        pages: totalPages,
      },
      severity_summary: severitySummary,
      category_summary: categorySummary,
      leaves: formattedLeaves,
      leave_summary: leaveSummary,
      filters_applied: {
        date: dateFilter || null,
        from: startDateStr,
        to: endDateStr,
        type: rawTypeFilter,
        severity: severityFilter,
        category: categoryFilter,
        search: search || null,
      },
    };
  }
}
