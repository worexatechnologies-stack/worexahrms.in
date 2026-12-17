import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../../../infrastructure/database/prisma.service';
import { AuthenticatedUser, isManagementRole } from '../../../../core/decorators/current-user.decorator';
import { formatDateTimeIst, isUuid } from '../../../../shared/utils/response.util';
import {
  sanitizeReviewRatings,
  sanitizeStructuredPayload,
} from '../../../../core/utils/payload-sanitizer.util';

@Injectable()
export class PerformanceService {
  constructor(private readonly prisma: PrismaService) {}

  async getStats(user: AuthenticatedUser) {
    const isHr = isManagementRole(user.role);
    const [goals, pendingReviews] = await Promise.all([
      this.prisma.goal.findMany({
        where: {
          companyId: user.companyId,
          ...(isHr ? {} : { OR: [{ assignedTo: user.id }, { assignedToId: user.id }] }),
        },
      }),
      this.prisma.performanceReview.count({
        where: {
          companyId: user.companyId,
          status: 'pending',
          ...(isHr ? {} : { OR: [{ employeeId: user.id }, { reviewerId: user.id }] }),
        },
      }),
    ]);

    const total = goals.length;
    let completed = 0;
    let onTrack = 0;
    let atRisk = 0;
    let progressSum = 0;
    for (const g of goals) {
      if (g.status === 'completed') completed++;
      else if (g.status === 'at_risk') atRisk++;
      else if (g.status === 'on_track' || g.status === 'in_progress') onTrack++;
      progressSum += g.progress;
    }

    return {
      total_goals: total,
      active_goals: goals.filter((g) => g.status !== 'completed').length,
      completed_goals: completed,
      completed,
      on_track: onTrack,
      at_risk: atRisk,
      avg_progress: total > 0 ? Math.round(progressSum / total) : 0,
      pending_reviews: pendingReviews,
    };
  }

  async listGoals(
    user: AuthenticatedUser,
    query: { employee_id?: string; quarter?: string; year?: string; status?: string },
  ) {
    const where: any = { companyId: user.companyId };
    if (!isManagementRole(user.role)) {
      where.OR = [{ assignedTo: user.id }, { assignedToId: user.id }];
    } else if (query.employee_id) {
      where.assignedTo = query.employee_id;
    }
    if (query.quarter) where.quarter = query.quarter;
    if (query.year !== undefined && query.year !== '') {
      const parsedYear = Number(query.year);
      if (!Number.isInteger(parsedYear) || parsedYear < 2000 || parsedYear > 2100) {
        throw new BadRequestException('Invalid year filter.');
      }
      where.year = parsedYear;
    }
    if (query.status) where.status = query.status;

    const goals = await this.prisma.goal.findMany({
      where,
      include: { employee: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });

    return goals.map((g) => ({
      id: g.id,
      title: g.title,
      description: g.description ?? '',
      key_results: g.keyResults ?? [],
      assigned_to: g.assignedTo,
      employee_id: g.assignedToId,
      employee_name: g.employee?.name ?? undefined,
      department: g.department ?? '',
      quarter: g.quarter ?? '',
      year: g.year,
      target_date: g.targetDate ?? '',
      target: g.target ?? '',
      progress: g.progress,
      status: g.status,
      created_at: formatDateTimeIst(g.createdAt),
      updated_at: formatDateTimeIst(g.updatedAt),
    }));
  }

  async createGoal(user: AuthenticatedUser, body: Record<string, any>) {
    if (!body.title || String(body.title).trim() === '') {
      throw new BadRequestException('Title is required.');
    }
    const isHr = isManagementRole(user.role);
    const requestedAssignee = body.employee_id || body.assigned_to || null;
    if (!isHr && requestedAssignee && String(requestedAssignee) !== user.id) {
      throw new ForbiddenException('You can only create goals for yourself.');
    }

    const assignedRaw = isHr ? requestedAssignee : user.id;
    let assignedToId: string | null = null;
    let assignedToStr: string | null = null;

    if (assignedRaw) {
      const targetId = String(assignedRaw).trim();
      const targetEmp = await this.prisma.employee.findFirst({
        where: isUuid(targetId)
          ? { id: targetId, companyId: user.companyId }
          : { companyId: user.companyId, legacyMongoId: targetId },
        select: { id: true },
      });
      if (isHr && !targetEmp) {
        throw new NotFoundException('Assigned employee not found.');
      }
      assignedToId = targetEmp?.id ?? (isUuid(user.id) ? user.id : null);
      assignedToStr = targetEmp?.id ?? targetId;
    }

    const q = `Q${Math.ceil((new Date().getMonth() + 1) / 3)}`;
    const safeKeyResults =
      body.key_results !== undefined
        ? sanitizeStructuredPayload(body.key_results, {
            maxDepth: 3,
            maxKeys: 15,
            maxArrayLength: 25,
            maxStringLength: 300,
          })
        : [];
    const created = await this.prisma.goal.create({
      data: {
        companyId: user.companyId,
        assignedToId,
        assignedTo: assignedToStr,
        title: String(body.title).trim(),
        description: String(body.description || '').trim(),
        keyResults: safeKeyResults as any,
        department: String(body.department || user.department || ''),
        quarter: String(body.quarter || q),
        year: Number(body.year || new Date().getFullYear()),
        targetDate: String(body.target_date || ''),
        target: String(body.target || ''),
        progress: Math.max(0, Math.min(100, Number(body.progress || 0))),
        status: String(body.status || 'on_track'),
        createdBy: user.id,
      },
    });

    return {
      id: created.id,
      title: created.title,
      description: created.description,
      status: created.status,
      progress: created.progress,
      quarter: created.quarter,
      created_at: formatDateTimeIst(created.createdAt),
    };
  }

  async updateGoal(user: AuthenticatedUser, id: string, body: Record<string, any>) {
    const existing = await this.prisma.goal.findFirst({
      where: {
        ...(isUuid(id) ? { id } : { legacyMongoId: id }),
        companyId: user.companyId,
        ...(!isManagementRole(user.role)
          ? { OR: [{ assignedTo: user.id }, { assignedToId: user.id }] }
          : {}),
      },
    });
    if (!existing) throw new NotFoundException('Goal not found.');

    const isCreatorOrHr =
      isManagementRole(user.role) || existing.createdBy === user.id;
    const structuralFields = [
      'title',
      'description',
      'target_date',
      'quarter',
      'department',
      'target',
      'key_results',
      'year',
    ];
    if (!isCreatorOrHr && structuralFields.some((f) => body[f] !== undefined)) {
      throw new ForbiddenException(
        'Only HR or the goal creator can modify goal definition fields.',
      );
    }

    const update: Record<string, any> = {};
    if (isCreatorOrHr) {
      for (const f of ['title', 'description', 'target_date', 'quarter', 'department', 'target']) {
        if (body[f] !== undefined) {
          const pk = f === 'target_date' ? 'targetDate' : f;
          update[pk] = String(body[f]).trim();
        }
      }
      if (body.key_results !== undefined) {
        update.keyResults = sanitizeStructuredPayload(body.key_results, {
          maxDepth: 3,
          maxKeys: 15,
          maxArrayLength: 25,
          maxStringLength: 300,
        });
      }
      if (body.year !== undefined) {
        const parsedYear = Number(body.year);
        if (!Number.isInteger(parsedYear) || parsedYear < 2000 || parsedYear > 2100) {
          throw new BadRequestException('year must be a valid integer.');
        }
        update.year = parsedYear;
      }
    }
    if (body.progress !== undefined) {
      const p = Math.max(0, Math.min(100, Number(body.progress)));
      update.progress = p;
      if (p >= 100) update.status = 'completed';
    }
    if (body.status !== undefined) {
      const valid = ['on_track', 'at_risk', 'completed', 'cancelled', 'planned'];
      if (valid.includes(String(body.status))) update.status = String(body.status);
    }

    await this.prisma.goal.update({ where: { id: existing.id }, data: update });
  }

  async deleteGoal(user: AuthenticatedUser, id: string) {
    const existing = await this.prisma.goal.findFirst({
      where: {
        ...(isUuid(id) ? { id } : { legacyMongoId: id }),
        companyId: user.companyId,
        ...(!isManagementRole(user.role)
          ? { OR: [{ assignedTo: user.id }, { assignedToId: user.id }] }
          : {}),
      },
    });
    if (!existing) throw new NotFoundException('Goal not found.');
    if (!isManagementRole(user.role) && existing.createdBy !== user.id) {
      throw new ForbiddenException('Only HR or the goal creator can delete an assigned goal.');
    }
    await this.prisma.goal.delete({ where: { id: existing.id } });
  }

  async listReviews(user: AuthenticatedUser, cycleId?: string) {
    const where: any = { companyId: user.companyId };
    if (!isManagementRole(user.role)) {
      where.OR = [
        { reviewerId: user.id },
        { employeeId: user.id, type: 'self' },
        { employeeId: user.id, status: 'completed' },
      ];
    }
    if (cycleId) where.cycleId = cycleId;

    const reviews = await this.prisma.performanceReview.findMany({
      where,
      include: { employee: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });

    return reviews.map((r) => ({
      id: r.id,
      title: r.title,
      employee_id: r.employeeId,
      employee_name: r.employee?.name ?? 'Unknown',
      reviewer_id: r.reviewerId,
      type: r.type,
      period: r.period,
      status: r.status,
      ratings: r.ratings ?? {},
      comments: r.comments ?? '',
      strengths: r.strengths ?? '',
      improvements: r.improvements ?? '',
      overall_rating: r.overallRating,
      created_at: formatDateTimeIst(r.createdAt),
    }));
  }

  async createReview(user: AuthenticatedUser, body: Record<string, any>) {
    if (!body.title || !body.employee_id) {
      throw new BadRequestException('title and employee_id are required.');
    }
    const emp = await this.prisma.employee.findFirst({
      where: isUuid(body.employee_id)
        ? { id: body.employee_id, companyId: user.companyId }
        : { companyId: user.companyId, legacyMongoId: body.employee_id },
    });
    if (!emp) throw new NotFoundException('Employee not found.');

    let reviewerId = user.id;
    if (body.reviewer_id !== undefined && String(body.reviewer_id).trim() !== '') {
      const reqReviewer = String(body.reviewer_id).trim();
      const [revUser, revEmp] = await Promise.all([
        this.prisma.user.findFirst({
          where: { id: reqReviewer, companyId: user.companyId },
          select: { id: true },
        }),
        this.prisma.employee.findFirst({
          where: isUuid(reqReviewer)
            ? { id: reqReviewer, companyId: user.companyId }
            : { companyId: user.companyId, legacyMongoId: reqReviewer },
          select: { id: true },
        }),
      ]);
      const resolved = revUser?.id ?? revEmp?.id;
      if (!resolved) {
        throw new NotFoundException('Reviewer not found in this company.');
      }
      reviewerId = resolved;
    }

    const created = await this.prisma.performanceReview.create({
      data: {
        companyId: user.companyId,
        employeeId: emp.id,
        title: String(body.title).trim(),
        reviewerId,
        type: String(body.type || 'quarterly'),
        period: String(
          body.period || `${new Date().getFullYear()} Q${Math.ceil((new Date().getMonth() + 1) / 3)}`,
        ),
        status: 'pending',
        ratings: {},
      },
    });
    return { id: created.id, title: created.title, status: created.status };
  }

  async submitReview(user: AuthenticatedUser, body: Record<string, any>) {
    const reviewId = String(body.review_id || '').trim();
    if (!reviewId) throw new BadRequestException('Review ID required.');

    const existing = await this.prisma.performanceReview.findFirst({
      where: isUuid(reviewId)
        ? { id: reviewId, companyId: user.companyId }
        : { companyId: user.companyId, legacyMongoId: reviewId },
    });
    if (!existing) throw new NotFoundException('Review not found.');

    const canSubmit =
      isManagementRole(user.role) ||
      existing.reviewerId === user.id ||
      (existing.type === 'self' && existing.employeeId === user.id);

    if (!canSubmit) {
      throw new ForbiddenException(
        'You are not authorized to submit or modify this performance review.',
      );
    }
    if (existing.status === 'completed' && !isManagementRole(user.role)) {
      throw new ConflictException('This performance review has already been completed.');
    }

    const update: Record<string, any> = { status: 'completed' };
    if (body.ratings !== undefined) update.ratings = sanitizeReviewRatings(body.ratings);
    if (body.comments !== undefined) update.comments = String(body.comments).trim().slice(0, 2000);
    if (body.strengths !== undefined) update.strengths = String(body.strengths).trim().slice(0, 2000);
    if (body.improvements !== undefined) {
      update.improvements = String(body.improvements).trim().slice(0, 2000);
    }
    if (body.overall_rating !== undefined) {
      const parsedRating = Number(body.overall_rating);
      if (!Number.isFinite(parsedRating)) {
        throw new BadRequestException('overall_rating must be a valid number.');
      }
      update.overallRating = Math.max(0, Math.min(5, parsedRating));
    }
    await this.prisma.performanceReview.update({ where: { id: existing.id }, data: update });
  }
}
