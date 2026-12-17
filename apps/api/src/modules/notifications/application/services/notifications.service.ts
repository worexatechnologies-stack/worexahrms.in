import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import * as crypto from 'crypto';
import { PrismaService } from '../../../../infrastructure/database/prisma.service';
import { RedisService } from '../../../../infrastructure/cache/redis.service';
import { AuthenticatedUser, isManagementRole } from '../../../../core/decorators/current-user.decorator';
import { formatDateTimeIst, isUuid } from '../../../../shared/utils/response.util';

const NOTIFICATION_SUMMARY_CACHE_TTL_SECONDS = 20;

interface CachedNotificationSummary {
  unread_count: number;
  leave_unread: number;
  wfh_unread: number;
  latest_event_cursor: string;
  settings_updated_at?: string;
}

export interface CreateNotificationOptions {
  eventId?: string;
  eventType?: string;
  speakText?: string;
  sourceEmployeeId?: string;
  sourceRequestId?: string;
  [key: string]: unknown;
}

@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  private summaryCacheKey(companyId: string, role: string, userId: string): string {
    return `notif:sum:${companyId}:${role}:${userId}`;
  }

  private async invalidateSummaryCache(
    companyId: string,
    role: string,
    userId?: string | null,
  ): Promise<void> {
    if (!this.redis || !userId) return;
    await this.redis.del(this.summaryCacheKey(companyId, role, userId)).catch(() => undefined);
  }

  private async getAttendanceSettingsVersion(companyId: string): Promise<string> {
    const verKey = `att:settings:ver:${companyId}`;
    const cached = await this.redis?.getJson<{ v?: string }>(verKey).catch(() => null);
    if (cached && typeof cached.v === 'string') return cached.v;

    if (typeof (this.prisma as any).companySetting?.findUnique !== 'function') {
      return '';
    }
    const row = await (this.prisma as any).companySetting
      .findUnique({
        where: { companyId_key: { companyId, key: 'attendance_settings' } },
        select: { updatedAt: true, value: true },
      })
      .catch(() => null);
    const val = row?.value && typeof row.value === 'object' ? (row.value as Record<string, any>) : null;
    const ver =
      (typeof val?.updated_at === 'string' && val.updated_at) ||
      (row?.updatedAt ? new Date(row.updatedAt).toISOString() : '');
    await this.redis?.setJson(verKey, { v: ver }, 60).catch(() => undefined);
    return ver;
  }

  async resolveEmployeeDisplayName(companyId: string, employeeId: string): Promise<string> {
    if (!employeeId) return 'Employee';
    const where = isUuid(employeeId)
      ? { id: employeeId, companyId }
      : { companyId, legacyMongoId: employeeId };
    const emp = await this.prisma.employee.findFirst({
      where,
      select: { name: true },
    });
    return emp?.name?.trim() || 'Employee';
  }

  async cleanHrEmployeeMessage(
    companyId: string,
    employeeId: string,
    action: string,
  ): Promise<[string, string]> {
    const name = await this.resolveEmployeeDisplayName(companyId, employeeId);
    const msg = `${name} ${action}.`;
    return [msg, msg];
  }

  private buildNotificationRow(
    companyId: string,
    userId: string,
    role: string,
    title: string,
    message: string,
    type: string,
    sourceEmployeeName: string | null,
    options: CreateNotificationOptions = {},
  ) {
    const eventId =
      (options.eventId && String(options.eventId).trim()) ||
      `notification:${crypto.randomBytes(8).toString('hex')}`;
    const eventType = String(options.eventType || 'notification');
    const speakText = String(options.speakText || message);

    const reserved = new Set([
      'eventId',
      'eventType',
      'speakText',
      'sourceEmployeeId',
      'sourceRequestId',
      'event_id',
      'event_type',
      'speak_text',
      'source_employee_id',
      'source_request_id',
    ]);
    const metadata: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(options)) {
      if (!reserved.has(k) && v !== undefined) {
        metadata[k] = v;
      }
    }

    return {
      companyId,
      userId: userId || null,
      recipientId: userId || null,
      role,
      title,
      message,
      type,
      eventId,
      eventType,
      speakText,
      isRead: false,
      isCleared: false,
      sourceEmployeeId: options.sourceEmployeeId ? String(options.sourceEmployeeId) : null,
      sourceEmployeeName,
      sourceRequestId: options.sourceRequestId ? String(options.sourceRequestId) : null,
      metadata: Object.keys(metadata).length ? (metadata as any) : undefined,
    };
  }

  async createNotification(
    companyId: string,
    userId: string,
    role: string,
    title: string,
    message: string,
    type = 'info',
    options: CreateNotificationOptions = {},
  ): Promise<void> {
    let sourceEmployeeName: string | null = null;
    if (options.sourceEmployeeId) {
      sourceEmployeeName = await this.resolveEmployeeDisplayName(
        companyId,
        String(options.sourceEmployeeId),
      );
    }

    await this.prisma.notification.create({
      data: this.buildNotificationRow(
        companyId,
        userId,
        role,
        title,
        message,
        type,
        sourceEmployeeName,
        options,
      ),
    });
    await this.invalidateSummaryCache(companyId, role, userId);
  }

  async notifyHr(
    companyId: string,
    title: string,
    message: string,
    type = 'info',
    options: CreateNotificationOptions = {},
  ): Promise<void> {
    const hrs = await this.prisma.user.findMany({
      where: { companyId, role: { in: ['hr', 'ceo'] }, status: { not: 'inactive' } },
      select: { id: true, role: true },
    });
    if (hrs.length === 0) return;

    const sourceEmployeeName = options.sourceEmployeeId
      ? await this.resolveEmployeeDisplayName(companyId, String(options.sourceEmployeeId))
      : null;

    if (typeof (this.prisma.notification as any)?.createMany === 'function') {
      const rows = hrs.map((hr) => {
        const targetRole = hr.role === 'ceo' ? 'ceo' : 'hr';
        const hrOptions: CreateNotificationOptions = { ...options };
        if (hrOptions.eventId) {
          hrOptions.eventId = `${hrOptions.eventId}:${targetRole}:${hr.id}`;
        }
        return this.buildNotificationRow(
          companyId,
          hr.id,
          targetRole,
          title,
          message,
          type,
          sourceEmployeeName,
          hrOptions,
        );
      });
      await this.prisma.notification
        .createMany({ data: rows, skipDuplicates: true })
        .catch(() => undefined);
      await Promise.all(
        hrs.map((hr) =>
          this.invalidateSummaryCache(companyId, hr.role === 'ceo' ? 'ceo' : 'hr', hr.id),
        ),
      );
      return;
    }

    for (const hr of hrs) {
      const targetRole = hr.role === 'ceo' ? 'ceo' : 'hr';
      const hrOptions: CreateNotificationOptions = { ...options };
      if (hrOptions.eventId) {
        hrOptions.eventId = `${hrOptions.eventId}:${targetRole}:${hr.id}`;
      }
      await this.createNotification(
        companyId,
        hr.id,
        targetRole,
        title,
        message,
        type,
        hrOptions,
      ).catch(() => undefined);
    }
  }

  async notifyEmployee(
    companyId: string,
    employeeId: string,
    title: string,
    message: string,
    type = 'info',
    options: CreateNotificationOptions = {},
  ): Promise<void> {
    await this.createNotification(companyId, employeeId, 'employee', title, message, type, options).catch(
      () => undefined,
    );
  }

  formatNotification(n: any) {
    const meta = (n.metadata && typeof n.metadata === 'object' ? n.metadata : {}) as Record<
      string,
      unknown
    >;
    return {
      ...meta,
      id: n.id,
      user_id: n.userId ?? '',
      recipient_id: n.recipientId ?? '',
      role: n.role,
      title: n.title,
      message: n.message,
      type: n.type,
      event_id: n.eventId ?? undefined,
      event_type: n.eventType ?? undefined,
      speak_text: n.speakText ?? undefined,
      source_employee_id: n.sourceEmployeeId ?? undefined,
      source_employee_name: n.sourceEmployeeName ?? undefined,
      source_request_id: n.sourceRequestId ?? undefined,
      is_read: n.isRead,
      is_cleared: n.isCleared,
      created_at: formatDateTimeIst(n.createdAt),
    };
  }

  private async fetchEventsAfter(
    baseWhere: { companyId: string; userId: string; role: string; isCleared: boolean },
    user: AuthenticatedUser,
    cursor: string,
  ) {
    if (!cursor || !isUuid(cursor)) return [];
    const anchor = await this.prisma.notification.findFirst({
      where: {
        id: cursor,
        companyId: user.companyId,
        userId: user.id,
        role: user.role,
      },
      select: { createdAt: true },
    });
    if (!anchor?.createdAt) return [];
    const rows = await this.prisma.notification.findMany({
      where: {
        ...baseWhere,
        eventId: { not: null },
        OR: [
          { createdAt: { gt: anchor.createdAt } },
          { createdAt: anchor.createdAt, id: { gt: cursor } },
        ],
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: 10,
    });
    return rows.map((r) => this.formatNotification(r));
  }

  async getSummary(user: AuthenticatedUser, after?: string) {
    const baseWhere = {
      companyId: user.companyId,
      userId: user.id,
      role: user.role,
      isCleared: false,
    };
    const afterTrimmed = after?.trim() || '';
    const cacheKey = this.summaryCacheKey(user.companyId, user.role, user.id);

    const [cached, settingsUpdatedAt] = await Promise.all([
      this.redis?.getJson<CachedNotificationSummary>(cacheKey).catch(() => null),
      this.getAttendanceSettingsVersion(user.companyId),
    ]);

    if (cached) {
      if (
        !afterTrimmed ||
        !cached.latest_event_cursor ||
        afterTrimmed === cached.latest_event_cursor
      ) {
        return {
          ...cached,
          settings_updated_at: settingsUpdatedAt || cached.settings_updated_at || '',
          events: [],
        };
      }
      const events = await this.fetchEventsAfter(baseWhere, user, afterTrimmed);
      return {
        unread_count: cached.unread_count,
        leave_unread: cached.leave_unread,
        wfh_unread: cached.wfh_unread,
        latest_event_cursor:
          events.length > 0 ? events[events.length - 1].id : cached.latest_event_cursor,
        settings_updated_at: settingsUpdatedAt || cached.settings_updated_at || '',
        events,
      };
    }

    const mgmt = isManagementRole(user.role);
    const [unreadCount, latest, leaveDocs, wfhDocs] = await Promise.all([
      this.prisma.notification.count({
        where: { ...baseWhere, isRead: false },
      }),
      this.prisma.notification.findFirst({
        where: { ...baseWhere, eventId: { not: null } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { id: true, createdAt: true },
      }),
      mgmt
        ? this.prisma.notification.findMany({
            where: {
              ...baseWhere,
              isRead: false,
              eventId: { not: null },
              eventType: { startsWith: 'leave_request' },
            },
            select: { eventId: true },
            orderBy: { createdAt: 'desc' },
            take: 200,
          })
        : Promise.resolve([]),
      mgmt
        ? this.prisma.notification.findMany({
            where: {
              ...baseWhere,
              isRead: false,
              eventId: { not: null },
              eventType: { startsWith: 'wfh_request' },
            },
            select: { eventId: true },
            orderBy: { createdAt: 'desc' },
            take: 200,
          })
        : Promise.resolve([]),
    ]);

    const leaveUnread = mgmt ? new Set(leaveDocs.map((d) => d.eventId).filter(Boolean)).size : 0;
    const wfhUnread = mgmt ? new Set(wfhDocs.map((d) => d.eventId).filter(Boolean)).size : 0;

    let events: any[] = [];
    if (afterTrimmed && latest?.id && afterTrimmed !== latest.id) {
      events = await this.fetchEventsAfter(baseWhere, user, afterTrimmed);
    }

    const baseCursor = latest?.id ?? '';
    const latestCursor = events.length > 0 ? events[events.length - 1].id : baseCursor;

    await this.redis
      ?.setJson(
        cacheKey,
        {
          unread_count: unreadCount,
          leave_unread: leaveUnread,
          wfh_unread: wfhUnread,
          latest_event_cursor: baseCursor,
          settings_updated_at: settingsUpdatedAt,
        } satisfies CachedNotificationSummary,
        NOTIFICATION_SUMMARY_CACHE_TTL_SECONDS,
      )
      .catch(() => undefined);

    return {
      unread_count: unreadCount,
      leave_unread: leaveUnread,
      wfh_unread: wfhUnread,
      latest_event_cursor: latestCursor,
      settings_updated_at: settingsUpdatedAt,
      events,
    };
  }

  async list(user: AuthenticatedUser, limitInput = 30) {
    const limit = Math.min(50, Math.max(10, Number(limitInput) || 30));
    const where = {
      companyId: user.companyId,
      userId: user.id,
      role: user.role,
      isCleared: false,
    };

    const [rows, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: limit,
      }),
      this.prisma.notification.count({
        where: { ...where, isRead: false },
      }),
    ]);

    const sourceEmployeeIds = Array.from(
      new Set(
        rows
          .map((r) => r.sourceEmployeeId)
          .filter((id): id is string => Boolean(id && isUuid(id))),
      ),
    );
    const avatarMap = new Map<string, string | null>();
    if (
      sourceEmployeeIds.length > 0 &&
      typeof this.prisma.employee?.findMany === 'function'
    ) {
      const emps = await this.prisma.employee.findMany({
        where: { companyId: user.companyId, id: { in: sourceEmployeeIds } },
        select: { id: true, profileImage: true, updatedAt: true },
      });
      for (const emp of emps) {
        avatarMap.set(
          emp.id,
          emp.profileImage && String(emp.profileImage).trim()
            ? `employees/${emp.id}/avatar${emp.updatedAt ? `?v=${new Date(emp.updatedAt).getTime()}` : ''}`
            : null,
        );
      }
    }

    return {
      notifications: rows.map((r) => ({
        ...this.formatNotification(r),
        source_employee_avatar: r.sourceEmployeeId
          ? avatarMap.get(r.sourceEmployeeId) ?? null
          : null,
      })),
      unread_count: unreadCount,
    };
  }

  async markRead(user: AuthenticatedUser, id: string) {
    if (!isUuid(id)) return;
    await this.prisma.notification.updateMany({
      where: { id, companyId: user.companyId, userId: user.id },
      data: { isRead: true },
    });
    await this.invalidateSummaryCache(user.companyId, user.role, user.id);
  }

  async markAllRead(user: AuthenticatedUser) {
    await this.prisma.notification.updateMany({
      where: { companyId: user.companyId, userId: user.id, role: user.role },
      data: { isRead: true },
    });
    await this.invalidateSummaryCache(user.companyId, user.role, user.id);
  }

  async markTypeViewed(user: AuthenticatedUser, view: 'leave' | 'wfh') {
    const prefix = view === 'leave' ? 'leave_request' : 'wfh_request';
    await this.prisma.notification.updateMany({
      where: {
        companyId: user.companyId,
        userId: user.id,
        role: user.role,
        isCleared: false,
        eventType: { startsWith: prefix },
      },
      data: { isRead: true },
    });
    await this.invalidateSummaryCache(user.companyId, user.role, user.id);
    return { viewed: view };
  }

  async dismissOne(user: AuthenticatedUser, id: string) {
    if (!isUuid(id)) return;
    await this.prisma.notification.updateMany({
      where: { id, companyId: user.companyId, userId: user.id, role: user.role },
      data: { isCleared: true },
    });
    await this.invalidateSummaryCache(user.companyId, user.role, user.id);
  }

  async clearAll(user: AuthenticatedUser) {
    await this.prisma.notification.updateMany({
      where: { companyId: user.companyId, userId: user.id, role: user.role },
      data: { isCleared: true },
    });
    await this.invalidateSummaryCache(user.companyId, user.role, user.id);
  }

  async purgeOld(user: AuthenticatedUser, days = 30) {
    if (!Number.isInteger(days) || days < 1 || days > 3650) {
      throw new BadRequestException('days must be an integer between 1 and 3650.');
    }
    const cutoff = new Date(Date.now() - days * 86400 * 1000);
    const res = await this.prisma.notification.deleteMany({
      where: {
        companyId: user.companyId,
        userId: user.id,
        role: user.role,
        isCleared: true,
        createdAt: { lt: cutoff },
      },
    });
    await this.invalidateSummaryCache(user.companyId, user.role, user.id);
    return { deleted_count: res.count };
  }
}
