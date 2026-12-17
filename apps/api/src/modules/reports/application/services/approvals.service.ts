import { Injectable } from '@nestjs/common';
import { AuthenticatedUser } from '../../../../core/decorators/current-user.decorator';
import { PrismaService } from '../../../../infrastructure/database/prisma.service';
import { AuditService } from '../../../../infrastructure/logging/audit.service';

@Injectable()
export class ApprovalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async getOverdue(user: AuthenticatedUser) {
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [pendingLeaves, pendingWfh, pendingBreaks] = await Promise.all([
      this.prisma.leave.count({
        where: {
          companyId: user.companyId,
          status: 'pending',
          createdAt: { lt: cutoff },
        },
      }),
      this.prisma.wfhRequest.count({
        where: {
          companyId: user.companyId,
          status: 'pending',
          createdAt: { lt: cutoff },
        },
      }),
      this.prisma.breakRequest.count({
        where: {
          companyId: user.companyId,
          status: 'pending',
          createdAt: { lt: cutoff },
        },
      }),
    ]);

    const total = pendingLeaves + pendingWfh + pendingBreaks;
    return {
      locked: total > 0,
      overdue_count: total,
      overdue_leaves: pendingLeaves,
      overdue_wfh: pendingWfh,
      overdue_breaks: pendingBreaks,
    };
  }

  async unlockOverdue(user: AuthenticatedUser) {
    await this.audit.log({
      companyId: user.companyId,
      actorId: user.id,
      actorRole: user.role,
      action: 'approvals.overdue_acknowledged',
      entityType: 'company',
      entityId: user.companyId,
    });
    return { unlocked: true };
  }
}
