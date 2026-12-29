import { formatDateIst } from './response.util';

export interface MonthlyLateCheckinQuota {
  limit: number | null;
  used: number;
  remaining: number | null;
  unlimited: boolean;
  requested_today: boolean;
  has_pending_today: boolean;
}

/**
 * Tracks Late Check-In Approval request status for an employee in the current
 * IST calendar month (deduplicated per request across HR/CEO recipients).
 * Monthly request limits are disabled so every employee can request approval as needed.
 */
export async function getMonthlyLateCheckinQuota(
  prisma: any,
  companyId: string,
  employeeId: string,
  todayIstStr: string,
): Promise<MonthlyLateCheckinQuota> {
  const monthKey = String(todayIstStr || '').slice(0, 7);
  if (!monthKey || typeof prisma?.notification?.findMany !== 'function') {
    return {
      limit: null,
      used: 0,
      remaining: null,
      unlimited: true,
      requested_today: false,
      has_pending_today: false,
    };
  }

  const monthStartIst = new Date(`${monthKey}-01T00:00:00+05:30`);
  const rows: Array<{
    id?: string;
    sourceRequestId?: string | null;
    message?: string | null;
    metadata?: any;
    createdAt?: Date | string;
  }> =
    (await prisma.notification.findMany({
      where: {
        companyId,
        role: 'hr',
        sourceEmployeeId: employeeId,
        eventType: { in: ['attendance_approval.created', 'late_checkin_approval'] },
        createdAt: { gte: monthStartIst },
      },
      select: { id: true, sourceRequestId: true, message: true, metadata: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: 1000,
    })) || [];

  const distinctRequests = new Set<string>();
  let requestedToday = false;
  let hasPendingToday = false;

  for (const row of rows) {
    const meta =
      row?.metadata && typeof row.metadata === 'object'
        ? (row.metadata as Record<string, unknown>)
        : {};
    const metaDate =
      typeof meta.check_in_date === 'string' ? meta.check_in_date.slice(0, 10) : '';
    const dateStr = metaDate || (row.createdAt ? formatDateIst(row.createdAt) : '');
    const reqKey = row.sourceRequestId
      ? String(row.sourceRequestId)
      : dateStr || String(row.id || '');

    if (!dateStr || dateStr.startsWith(monthKey)) {
      if (reqKey) distinctRequests.add(reqKey);
    }

    if (dateStr === todayIstStr) {
      requestedToday = true;
      const msg = String(row.message || '');
      const isDecided =
        msg.includes(';decision=approved') ||
        msg.includes(';decision=rejected') ||
        Boolean(meta.decision);
      if (!isDecided) {
        hasPendingToday = true;
      }
    }
  }

  const used = distinctRequests.size;
  return {
    limit: null,
    used,
    remaining: null,
    unlimited: true,
    requested_today: requestedToday,
    has_pending_today: hasPendingToday,
  };
}
