import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../../../infrastructure/database/prisma.service';
import { AuthenticatedUser, isManagementRole } from '../../../../core/decorators/current-user.decorator';
import { formatDateTimeIst, isUuid } from '../../../../shared/utils/response.util';

@Injectable()
export class HelpdeskService {
  constructor(private readonly prisma: PrismaService) {}

  async list(
    user: AuthenticatedUser,
    query: { status?: string; priority?: string; category?: string },
  ) {
    const where: any = { companyId: user.companyId };
    if (!isManagementRole(user.role)) {
      where.OR = [{ createdBy: user.id }, { employeeId: user.id }];
    }
    if (query.status) where.status = query.status;
    if (query.priority) where.priority = query.priority;
    if (query.category) where.category = query.category;

    const [tickets, employees, users] = await Promise.all([
      this.prisma.helpdeskTicket.findMany({
        where,
        include: { _count: { select: { comments: true } } },
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
      this.prisma.employee.findMany({
        where: { companyId: user.companyId },
        select: { id: true, name: true, employeeCode: true },
      }),
      this.prisma.user.findMany({
        where: { companyId: user.companyId },
        select: { id: true, name: true },
      }),
    ]);

    const nameMap = new Map<string, string>();
    for (const u of users) nameMap.set(u.id, u.name);
    for (const e of employees) nameMap.set(e.id, e.name);

    return tickets.map((t) => {
      const resolvedName =
        (t.employeeId && nameMap.get(t.employeeId)) ||
        (t.createdBy && nameMap.get(t.createdBy)) ||
        'Team member';
      return {
        id: t.id,
        subject: t.subject,
        description: t.description,
        category: t.category,
        priority: t.priority,
        status: t.status,
        created_by: t.createdBy,
        assigned_to: t.assignedTo,
        employee_id: t.employeeId,
        employee_name: resolvedName,
        name: resolvedName,
        comments_count: t._count.comments,
        created_at: formatDateTimeIst(t.createdAt),
        updated_at: formatDateTimeIst(t.updatedAt),
      };
    });
  }

  async create(user: AuthenticatedUser, body: Record<string, any>) {
    if (!body.subject || !body.description || !body.category) {
      throw new BadRequestException('subject, description, and category are required.');
    }

    let scopedEmployeeId: string | null = user.role === 'employee' ? user.id : null;
    if (isManagementRole(user.role) && body.employee_id) {
      const target = await this.prisma.employee.findFirst({
        where: isUuid(String(body.employee_id))
          ? { id: String(body.employee_id), companyId: user.companyId }
          : { companyId: user.companyId, legacyMongoId: String(body.employee_id) },
        select: { id: true },
      });
      if (!target) throw new NotFoundException('Employee not found.');
      scopedEmployeeId = target.id;
    }

    const created = await this.prisma.helpdeskTicket.create({
      data: {
        companyId: user.companyId,
        subject: String(body.subject).trim(),
        description: String(body.description).trim(),
        category: String(body.category).trim(),
        priority: String(body.priority || 'medium'),
        status: 'open',
        createdBy: user.id,
        employeeId: scopedEmployeeId,
      },
    });

    return {
      id: created.id,
      subject: created.subject,
      description: created.description,
      category: created.category,
      priority: created.priority,
      status: created.status,
      created_by: created.createdBy,
      comments: [],
      created_at: formatDateTimeIst(created.createdAt),
    };
  }

  async update(user: AuthenticatedUser, id: string, body: Record<string, any>) {
    const existing = await this.prisma.helpdeskTicket.findFirst({
      where: {
        ...(isUuid(id) ? { id } : { legacyMongoId: id }),
        companyId: user.companyId,
        ...(!isManagementRole(user.role)
          ? { OR: [{ createdBy: user.id }, { employeeId: user.id }] }
          : {}),
      },
    });
    if (!existing) throw new NotFoundException('Ticket not found.');

    const update: Record<string, any> = {};
    if (body.subject !== undefined) update.subject = String(body.subject).trim();
    if (body.description !== undefined) update.description = String(body.description).trim();
    if (isManagementRole(user.role)) {
      if (body.status !== undefined) update.status = String(body.status);
      if (body.priority !== undefined) update.priority = String(body.priority);
      if (body.assigned_to !== undefined) {
        const assigneeRaw = body.assigned_to ? String(body.assigned_to).trim() : '';
        if (!assigneeRaw) {
          update.assignedTo = null;
        } else {
          const [assigneeEmp, assigneeUser] = await Promise.all([
            this.prisma.employee.findFirst({
              where: isUuid(assigneeRaw)
                ? { id: assigneeRaw, companyId: user.companyId }
                : { companyId: user.companyId, legacyMongoId: assigneeRaw },
              select: { id: true },
            }),
            isUuid(assigneeRaw)
              ? this.prisma.user.findFirst({
                  where: { id: assigneeRaw, companyId: user.companyId },
                  select: { id: true },
                })
              : Promise.resolve(null),
          ]);
          const resolvedAssignee = assigneeEmp?.id ?? assigneeUser?.id;
          if (!resolvedAssignee) {
            throw new NotFoundException('Assignee not found in your organization.');
          }
          update.assignedTo = resolvedAssignee;
        }
      }
    }

    await this.prisma.helpdeskTicket.update({ where: { id: existing.id }, data: update });
  }

  async addComment(user: AuthenticatedUser, id: string, commentText: string) {
    const text = (commentText || '').trim();
    if (!text) throw new BadRequestException('Comment text required.');

    const existing = await this.prisma.helpdeskTicket.findFirst({
      where: {
        ...(isUuid(id) ? { id } : { legacyMongoId: id }),
        companyId: user.companyId,
        ...(!isManagementRole(user.role)
          ? { OR: [{ createdBy: user.id }, { employeeId: user.id }] }
          : {}),
      },
    });
    if (!existing) throw new NotFoundException('Ticket not found.');

    const comment = await this.prisma.helpdeskTicketComment.create({
      data: {
        ticketId: existing.id,
        authorId: user.id,
        authorName: user.name || 'User',
        text,
      },
    });
    await this.prisma.helpdeskTicket.update({
      where: { id: existing.id },
      data: { updatedAt: new Date() },
    });

    return {
      id: comment.id,
      author_id: comment.authorId,
      author_name: comment.authorName,
      text: comment.text,
      created_at: formatDateTimeIst(comment.createdAt),
    };
  }

  async stats(user: AuthenticatedUser) {
    const [total, open, inProgress, resolved, closed, urgent, resolvedRows] = await Promise.all([
      this.prisma.helpdeskTicket.count({ where: { companyId: user.companyId } }),
      this.prisma.helpdeskTicket.count({ where: { companyId: user.companyId, status: 'open' } }),
      this.prisma.helpdeskTicket.count({ where: { companyId: user.companyId, status: 'in_progress' } }),
      this.prisma.helpdeskTicket.count({ where: { companyId: user.companyId, status: 'resolved' } }),
      this.prisma.helpdeskTicket.count({ where: { companyId: user.companyId, status: 'closed' } }),
      this.prisma.helpdeskTicket.count({
        where: { companyId: user.companyId, priority: 'urgent', status: { not: 'resolved' } },
      }),
      this.prisma.helpdeskTicket.findMany({
        where: { companyId: user.companyId, status: 'resolved' },
        select: { createdAt: true, updatedAt: true },
      }),
    ]);

    let totalSec = 0;
    for (const r of resolvedRows) {
      totalSec += Math.max(0, (r.updatedAt.getTime() - r.createdAt.getTime()) / 1000);
    }
    const avgResolutionHours =
      resolvedRows.length > 0 ? Math.round((totalSec / resolvedRows.length / 3600) * 10) / 10 : 0;

    return {
      total,
      open,
      in_progress: inProgress,
      resolved,
      closed,
      urgent,
      avg_resolution_hours: avgResolutionHours,
    };
  }
}
