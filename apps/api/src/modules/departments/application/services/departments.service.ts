import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../../../../infrastructure/database/prisma.service';
import { RedisService } from '../../../../infrastructure/cache/redis.service';
import { AuthenticatedUser } from '../../../../core/decorators/current-user.decorator';
import { formatDateTimeIst, isUuid } from '../../../../shared/utils/response.util';

@Injectable()
export class DepartmentsService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  private format(d: any, empCount?: number) {
    const tl = d.teamLead || null;
    const tlAvatar = tl?.profileImage
      ? `employees/${tl.id}/avatar${tl.updatedAt ? `?v=${new Date(tl.updatedAt).getTime()}` : ''}`
      : null;
    return {
      id: d.id,
      _id: d.id,
      name: d.name,
      description: d.description ?? '',
      color: d.color ?? '#6366f1',
      team_lead_id: d.teamLeadId ?? tl?.id ?? null,
      team_lead_name: tl?.name ?? null,
      team_lead_code: tl?.employeeCode ?? null,
      team_lead: tl
        ? {
            id: tl.id,
            name: tl.name,
            employee_code: tl.employeeCode,
            designation: tl.designation ?? null,
            profile_image: tlAvatar,
          }
        : null,
      ...(empCount !== undefined ? { employee_count: empCount } : {}),
      created_at: formatDateTimeIst(d.createdAt),
      updated_at: formatDateTimeIst(d.updatedAt),
    };
  }

  private async resolveTeamLeadId(companyId: string, rawId?: string | null): Promise<string | null> {
    if (rawId === null || rawId === undefined) return null;
    const clean = String(rawId).trim();
    if (!clean) return null;
    const emp = await this.prisma.employee.findFirst({
      where: isUuid(clean)
        ? { id: clean, companyId }
        : { companyId, legacyMongoId: clean },
      select: { id: true, status: true },
    });
    if (!emp) {
      throw new NotFoundException('Selected Team Lead was not found in your organization.');
    }
    if (emp.status !== 'active') {
      throw new BadRequestException('Selected Team Lead must be an active employee.');
    }
    return emp.id;
  }

  async list(user: AuthenticatedUser) {
    const cacheKey = `dept:${user.companyId}:list`;
    const cached = await this.redis?.getJson(cacheKey);
    if (cached) return cached;

    const [depts, grouped] = await Promise.all([
      this.prisma.department.findMany({
        where: { companyId: user.companyId },
        include: {
          teamLead: {
            select: {
              id: true,
              name: true,
              employeeCode: true,
              designation: true,
              profileImage: true,
              updatedAt: true,
            },
          },
        },
        orderBy: { name: 'asc' },
      }),
      this.prisma.employee.groupBy({
        by: ['department'],
        where: { companyId: user.companyId, status: 'active', department: { not: null } },
        _count: { _all: true },
      }),
    ]);

    const countMap = new Map<string, number>();
    for (const row of grouped) {
      if (row.department) countMap.set(row.department, row._count._all);
    }

    const result = depts.map((d) => this.format(d, countMap.get(d.name) ?? 0));
    await this.redis?.setJson(cacheKey, result, 120);
    return result;
  }

  async getMyTlContext(user: AuthenticatedUser) {
    const isManagement = user.role === 'hr' || user.role === 'ceo';
    if (isManagement) {
      const [allDepts, allMembers] = await Promise.all([
        this.prisma.department.findMany({
          where: { companyId: user.companyId },
          include: {
            teamLead: {
              select: {
                id: true,
                name: true,
                employeeCode: true,
                designation: true,
                profileImage: true,
                updatedAt: true,
              },
            },
          },
          orderBy: { name: 'asc' },
        }),
        this.prisma.employee.findMany({
          where: { companyId: user.companyId, status: 'active' },
          select: {
            id: true,
            name: true,
            employeeCode: true,
            designation: true,
            department: true,
            departmentId: true,
            profileImage: true,
            updatedAt: true,
          },
          orderBy: { name: 'asc' },
        }),
      ]);
      return {
        is_team_lead: false,
        can_manage_tasks: true,
        led_departments: allDepts.map((d) => this.format(d)),
        members: allMembers.map((m) => ({
          id: m.id,
          name: m.name,
          employee_code: m.employeeCode,
          designation: m.designation ?? '',
          department: m.department ?? '',
          department_id: m.departmentId ?? null,
          profile_image: m.profileImage
            ? `employees/${m.id}/avatar${m.updatedAt ? `?v=${new Date(m.updatedAt).getTime()}` : ''}`
            : null,
        })),
      };
    }

    const ledDepts = await this.prisma.department.findMany({
      where: { companyId: user.companyId, teamLeadId: user.id },
      include: {
        teamLead: {
          select: {
            id: true,
            name: true,
            employeeCode: true,
            designation: true,
            profileImage: true,
            updatedAt: true,
          },
        },
      },
      orderBy: { name: 'asc' },
    });

    if (ledDepts.length === 0) {
      return {
        is_team_lead: false,
        can_manage_tasks: false,
        led_departments: [],
        members: [],
      };
    }

    const deptIds = ledDepts.map((d) => d.id);
    const deptNames = ledDepts.map((d) => d.name.trim()).filter(Boolean);

    const members = await this.prisma.employee.findMany({
      where: {
        companyId: user.companyId,
        status: 'active',
        OR: [
          { departmentId: { in: deptIds } },
          ...deptNames.map((n) => ({ department: { equals: n, mode: 'insensitive' as const } })),
        ],
      },
      select: {
        id: true,
        name: true,
        employeeCode: true,
        designation: true,
        department: true,
        departmentId: true,
        profileImage: true,
        updatedAt: true,
      },
      orderBy: { name: 'asc' },
    });

    return {
      is_team_lead: true,
      can_manage_tasks: true,
      led_departments: ledDepts.map((d) => this.format(d)),
      members: members.map((m) => ({
        id: m.id,
        name: m.name,
        employee_code: m.employeeCode,
        designation: m.designation ?? '',
        department: m.department ?? '',
        department_id: m.departmentId ?? null,
        profile_image: m.profileImage
          ? `employees/${m.id}/avatar${m.updatedAt ? `?v=${new Date(m.updatedAt).getTime()}` : ''}`
          : null,
      })),
    };
  }

  async getOne(user: AuthenticatedUser, id: string) {
    const dept = await this.prisma.department.findFirst({
      where: isUuid(id) ? { id, companyId: user.companyId } : { companyId: user.companyId, legacyMongoId: id },
      include: {
        teamLead: {
          select: {
            id: true,
            name: true,
            employeeCode: true,
            designation: true,
            profileImage: true,
            updatedAt: true,
          },
        },
      },
    });
    if (!dept) throw new NotFoundException('Department not found.');
    const count = await this.prisma.employee.count({
      where: { companyId: user.companyId, department: dept.name, status: 'active' },
    });
    return this.format(dept, count);
  }

  async seed(user: AuthenticatedUser) {
    const existingCount = await this.prisma.department.count({
      where: { companyId: user.companyId },
    });
    if (existingCount > 0) {
      throw new ConflictException('Departments already exist. Clear them first to re-seed.');
    }

    const samples = [
      { name: 'IT', description: 'Information Technology', color: '#3b82f6' },
      { name: 'HR', description: 'Human Resources', color: '#10b981' },
      { name: 'Social Media', description: 'Social Media Marketing', color: '#ec4899' },
      { name: 'BDE', description: 'Business & Brand Excellence', color: '#f59e0b' },
      { name: 'Accounting', description: 'Finance & Accounting', color: '#6366f1' },
      { name: 'Sales', description: 'Sales & Business Development', color: '#ef4444' },
      { name: 'SEO', description: 'Search Engine Optimization', color: '#14b8a6' },
      { name: 'Performance Marketing', description: 'Performance Marketing & Analytics', color: '#8b5cf6' },
    ];

    await this.prisma.department.createMany({
      data: samples.map((s) => ({
        companyId: user.companyId,
        name: s.name,
        description: s.description,
        color: s.color,
      })),
    });

    await this.redis?.invalidateCompanyDepartments(user.companyId);
    await this.redis?.invalidateCompanyDashboard(user.companyId);
    return { count: samples.length };
  }

  async create(
    user: AuthenticatedUser,
    body: { name?: string; description?: string; color?: string; team_lead_id?: string | null },
  ) {
    const name = String(body.name || '').trim();
    if (!name) throw new BadRequestException('Department name is required.');

    const dup = await this.prisma.department.findFirst({
      where: { companyId: user.companyId, name: { equals: name, mode: 'insensitive' } },
    });
    if (dup) throw new ConflictException('Department already exists.');

    const teamLeadId = await this.resolveTeamLeadId(user.companyId, body.team_lead_id);

    const created = await this.prisma.department.create({
      data: {
        companyId: user.companyId,
        name,
        description: String(body.description || '').trim(),
        color: String(body.color || '#6366f1').trim(),
        teamLeadId,
      },
      include: {
        teamLead: {
          select: {
            id: true,
            name: true,
            employeeCode: true,
            designation: true,
            profileImage: true,
            updatedAt: true,
          },
        },
      },
    });
    await this.redis?.invalidateCompanyDepartments(user.companyId);
    await this.redis?.invalidateCompanyDashboard(user.companyId);
    return this.format(created);
  }

  async update(
    user: AuthenticatedUser,
    id: string,
    body: { name?: string; description?: string; color?: string; team_lead_id?: string | null },
  ) {
    const existing = await this.prisma.department.findFirst({
      where: isUuid(id) ? { id, companyId: user.companyId } : { companyId: user.companyId, legacyMongoId: id },
    });
    if (!existing) throw new NotFoundException('Department not found.');

    const update: Record<string, any> = {};
    if (body.name && body.name.trim()) {
      const newName = body.name.trim();
      const dup = await this.prisma.department.findFirst({
        where: { companyId: user.companyId, name: { equals: newName, mode: 'insensitive' } },
      });
      if (dup && dup.id !== existing.id) {
        throw new ConflictException('Department name already taken.');
      }
      update.name = newName;
    }
    if (body.description !== undefined) update.description = String(body.description || '').trim();
    if (body.color) update.color = String(body.color).trim();
    if (body.team_lead_id !== undefined) {
      update.teamLeadId = await this.resolveTeamLeadId(user.companyId, body.team_lead_id);
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const dept = await tx.department.update({
        where: { id: existing.id },
        data: update,
        include: {
          teamLead: {
            select: {
              id: true,
              name: true,
              employeeCode: true,
              designation: true,
              profileImage: true,
              updatedAt: true,
            },
          },
        },
      });
      if (update.name && existing.name !== update.name) {
        await tx.employee.updateMany({
          where: { companyId: user.companyId, department: existing.name },
          data: { department: update.name, departmentId: dept.id },
        });
      }
      return dept;
    });

    await this.redis?.invalidateCompanyDepartments(user.companyId);
    await this.redis?.invalidateCompanyDashboard(user.companyId);
    return this.format(updated);
  }

  async remove(user: AuthenticatedUser, id: string) {
    const existing = await this.prisma.department.findFirst({
      where: isUuid(id) ? { id, companyId: user.companyId } : { companyId: user.companyId, legacyMongoId: id },
    });
    if (!existing) throw new NotFoundException('Department not found.');

    const activeCount = await this.prisma.employee.count({
      where: { companyId: user.companyId, department: existing.name, status: 'active' },
    });
    if (activeCount > 0) {
      throw new ConflictException(
        `Cannot delete: ${activeCount} active employee(s) still in this department. Reassign them first.`,
      );
    }

    await this.prisma.department.delete({ where: { id: existing.id } });
    await this.redis?.invalidateCompanyDepartments(user.companyId);
    await this.redis?.invalidateCompanyDashboard(user.companyId);
  }
}
