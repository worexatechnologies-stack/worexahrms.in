import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../../../infrastructure/database/prisma.service';
import { AuthenticatedUser } from '../../../../core/decorators/current-user.decorator';
import { formatDateTimeIst, isUuid } from '../../../../shared/utils/response.util';

@Injectable()
export class TeamsService {
  constructor(private readonly prisma: PrismaService) {}

  private async resolveEmployeeId(companyId: string, rawId?: string | null): Promise<string | null> {
    if (!rawId) return null;
    const clean = String(rawId).trim();
    if (!clean) return null;
    const emp = await this.prisma.employee.findFirst({
      where: isUuid(clean)
        ? { id: clean, companyId }
        : { companyId, legacyMongoId: clean },
      select: { id: true },
    });
    if (!emp) {
      throw new NotFoundException('Specified employee was not found in your organization.');
    }
    return emp.id;
  }

  private async resolveCompanyEmployeeIds(companyId: string, rawIds: unknown[]): Promise<string[]> {
    const cleanIds = Array.from(
      new Set(rawIds.map((m) => String(m || '').trim()).filter(Boolean)),
    );
    if (cleanIds.length === 0) return [];

    const uuids = cleanIds.filter((id) => isUuid(id));
    const legacyIds = cleanIds.filter((id) => !isUuid(id));

    const matched = await this.prisma.employee.findMany({
      where: {
        companyId,
        OR: [
          ...(uuids.length ? [{ id: { in: uuids } }] : []),
          ...(legacyIds.length ? [{ legacyMongoId: { in: legacyIds } }] : []),
        ],
      },
      select: { id: true },
    });
    return matched.map((e) => e.id);
  }

  async list(user: AuthenticatedUser) {
    const teams = await this.prisma.team.findMany({
      where: { companyId: user.companyId },
      include: {
        teamLead: { select: { id: true, name: true } },
        members: { select: { employeeId: true } },
      },
      orderBy: { name: 'asc' },
    });

    return teams.map((t) => ({
      id: t.id,
      _id: t.id,
      name: t.name,
      description: t.description ?? '',
      department: t.department ?? '',
      team_lead_id: t.teamLeadId ?? null,
      team_lead_name: t.teamLead?.name ?? null,
      member_ids: t.members.map((m) => m.employeeId),
      member_count: t.members.length,
      created_at: formatDateTimeIst(t.createdAt),
      updated_at: formatDateTimeIst(t.updatedAt),
    }));
  }

  async getOne(user: AuthenticatedUser, id: string) {
    const team = await this.prisma.team.findFirst({
      where: isUuid(id) ? { id, companyId: user.companyId } : { companyId: user.companyId, legacyMongoId: id },
      include: {
        teamLead: { select: { id: true, name: true } },
        members: { include: { employee: { select: { id: true, name: true } } } },
      },
    });
    if (!team) throw new NotFoundException('Team not found.');

    return {
      id: team.id,
      _id: team.id,
      name: team.name,
      description: team.description ?? '',
      department: team.department ?? '',
      team_lead_id: team.teamLeadId ?? null,
      team_lead: team.teamLead ? { id: team.teamLead.id, name: team.teamLead.name } : null,
      member_ids: team.members.map((m) => m.employeeId),
      members: team.members.map((m) => ({ id: m.employee.id, name: m.employee.name })),
      created_at: formatDateTimeIst(team.createdAt),
      updated_at: formatDateTimeIst(team.updatedAt),
    };
  }

  async seed(user: AuthenticatedUser) {
    const count = await this.prisma.team.count({ where: { companyId: user.companyId } });
    if (count > 0) throw new ConflictException('Teams already exist. Clear them first to re-seed.');

    const samples = [
      { name: 'Backend Team', description: 'Server-side development', department: 'IT' },
      { name: 'Frontend Team', description: 'UI/UX development', department: 'IT' },
      { name: 'DevOps Team', description: 'Infrastructure & deployment', department: 'IT' },
      { name: 'Recruitment', description: 'Talent acquisition', department: 'HR' },
      { name: 'Content Creators', description: 'Social media content', department: 'Social Media' },
      { name: 'SEO Specialists', description: 'Organic search optimization', department: 'SEO' },
    ];

    await this.prisma.team.createMany({
      data: samples.map((s) => ({
        companyId: user.companyId,
        name: s.name,
        description: s.description,
        department: s.department,
      })),
    });

    return { count: samples.length };
  }

  async create(
    user: AuthenticatedUser,
    body: {
      name?: string;
      description?: string;
      department?: string;
      team_lead_id?: string | null;
      member_ids?: string[];
    },
  ) {
    const name = String(body.name || '').trim();
    if (!name) throw new BadRequestException('Team name is required.');

    const dup = await this.prisma.team.findFirst({
      where: { companyId: user.companyId, name: { equals: name, mode: 'insensitive' } },
    });
    if (dup) throw new ConflictException('Team name already exists.');

    const teamLeadId = await this.resolveEmployeeId(user.companyId, body.team_lead_id);
    const memberIds = Array.isArray(body.member_ids)
      ? await this.resolveCompanyEmployeeIds(user.companyId, body.member_ids)
      : [];

    const created = await this.prisma.team.create({
      data: {
        companyId: user.companyId,
        name,
        description: String(body.description || '').trim(),
        department: String(body.department || '').trim(),
        teamLeadId,
        members: memberIds.length
          ? { create: memberIds.map((employeeId) => ({ employeeId })) }
          : undefined,
      },
      include: { members: true },
    });

    return {
      id: created.id,
      _id: created.id,
      name: created.name,
      description: created.description ?? '',
      department: created.department ?? '',
      team_lead_id: created.teamLeadId,
      member_ids: created.members.map((m) => m.employeeId),
      created_at: formatDateTimeIst(created.createdAt),
      updated_at: formatDateTimeIst(created.updatedAt),
    };
  }

  async update(
    user: AuthenticatedUser,
    id: string,
    body: {
      name?: string;
      description?: string;
      department?: string;
      team_lead_id?: string | null;
      member_ids?: string[];
    },
  ) {
    const existing = await this.prisma.team.findFirst({
      where: isUuid(id) ? { id, companyId: user.companyId } : { companyId: user.companyId, legacyMongoId: id },
    });
    if (!existing) throw new NotFoundException('Team not found.');

    const update: Record<string, any> = {};
    if (body.name && body.name.trim()) {
      const newName = body.name.trim();
      const dup = await this.prisma.team.findFirst({
        where: { companyId: user.companyId, name: { equals: newName, mode: 'insensitive' } },
      });
      if (dup && dup.id !== existing.id) throw new ConflictException('Team name already taken.');
      update.name = newName;
    }
    if (body.description !== undefined) update.description = String(body.description || '').trim();
    if (body.department !== undefined) update.department = String(body.department || '').trim();
    if (body.team_lead_id !== undefined) {
      update.teamLeadId = await this.resolveEmployeeId(user.companyId, body.team_lead_id);
    }

    const resolvedMemberIds = Array.isArray(body.member_ids)
      ? await this.resolveCompanyEmployeeIds(user.companyId, body.member_ids)
      : null;

    await this.prisma.$transaction(async (tx) => {
      if (Object.keys(update).length > 0) {
        await tx.team.update({ where: { id: existing.id }, data: update });
      }
      if (resolvedMemberIds !== null) {
        await tx.teamMember.deleteMany({ where: { teamId: existing.id } });
        if (resolvedMemberIds.length > 0) {
          await tx.teamMember.createMany({
            data: resolvedMemberIds.map((employeeId) => ({ teamId: existing.id, employeeId })),
            skipDuplicates: true,
          });
        }
      }
    });

    return this.getOne(user, existing.id);
  }

  async remove(user: AuthenticatedUser, id: string) {
    const existing = await this.prisma.team.findFirst({
      where: isUuid(id) ? { id, companyId: user.companyId } : { companyId: user.companyId, legacyMongoId: id },
    });
    if (!existing) throw new NotFoundException('Team not found.');
    await this.prisma.team.delete({ where: { id: existing.id } });
  }
}
