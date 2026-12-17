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
  formatDateTimeIst,
  isUuid,
  todayIstString,
} from '../../../../shared/utils/response.util';
import {
  CreateDailyWorkTaskDto,
  GetDailyWorkTasksQueryDto,
  UpdateDailyWorkTaskDto,
} from '../dto/attendance-sheet.dto';
import { buildDailyWorkTasksWorkbookBuffer } from '../../infrastructure/excel/daily-work-tasks-excel.exporter';

export interface LedDepartmentRef {
  id: string;
  name: string;
}

@Injectable()
export class DailyWorkTasksService {
  constructor(private readonly prisma: PrismaService) {}

  private async getPermissionContext(user: AuthenticatedUser) {
    const isManagement = user.role === 'hr' || user.role === 'ceo';
    if (isManagement) {
      const allDepts = await this.prisma.department.findMany({
        where: { companyId: user.companyId },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      });
      return {
        isManagement: true,
        isTeamLead: false,
        canManageTasks: true,
        ledDepartments: allDepts as LedDepartmentRef[],
      };
    }

    const ledDepts = await this.prisma.department.findMany({
      where: { companyId: user.companyId, teamLeadId: user.id },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });

    return {
      isManagement: false,
      isTeamLead: ledDepts.length > 0,
      canManageTasks: ledDepts.length > 0,
      ledDepartments: ledDepts as LedDepartmentRef[],
    };
  }

  private isEmployeeInLedDepartments(
    emp: { id: string; departmentId?: string | null; department?: string | null },
    ledDepartments: LedDepartmentRef[],
  ): boolean {
    if (ledDepartments.length === 0) return false;
    const empDeptName = String(emp.department || '').trim().toLowerCase();
    return ledDepartments.some(
      (d) =>
        (emp.departmentId && emp.departmentId === d.id) ||
        (empDeptName && d.name.trim().toLowerCase() === empDeptName),
    );
  }

  private canAccessTlReview(
    user: AuthenticatedUser,
    ctx: { isManagement: boolean; isTeamLead: boolean; ledDepartments: LedDepartmentRef[] },
    targetEmp: { id: string; departmentId?: string | null; department?: string | null },
    isPersonalQuery = false,
  ): boolean {
    if (ctx.isManagement) return true;
    if (isPersonalQuery) return false;
    return (
      ctx.isTeamLead &&
      targetEmp.id !== user.id &&
      this.isEmployeeInLedDepartments(targetEmp, ctx.ledDepartments)
    );
  }

  private async resolveEmployee(companyId: string, idInput: string) {
    return this.prisma.employee.findFirst({
      where: isUuid(idInput)
        ? { id: idInput, companyId }
        : { companyId, legacyMongoId: idInput },
      select: {
        id: true,
        name: true,
        employeeCode: true,
        department: true,
        departmentId: true,
        designation: true,
        status: true,
      },
    });
  }

  private async resolveDepartmentIdForEmployee(
    companyId: string,
    emp: { departmentId?: string | null; department?: string | null },
  ): Promise<string | null> {
    if (emp.departmentId) return emp.departmentId;
    const dName = String(emp.department || '').trim();
    if (!dName) return null;
    const dept = await this.prisma.department.findFirst({
      where: { companyId, name: { equals: dName, mode: 'insensitive' } },
      select: { id: true },
    });
    return dept?.id ?? null;
  }

  private parseDateBounds(query: GetDailyWorkTasksQueryDto) {
    const todayStr = todayIstString();
    if (query.date) {
      return { startStr: query.date, endStr: query.date };
    }
    if (query.from && query.to) {
      if (query.from > query.to) {
        throw new BadRequestException('Invalid date range: from must be <= to.');
      }
      const diff =
        new Date(`${query.to}T00:00:00.000Z`).getTime() -
        new Date(`${query.from}T00:00:00.000Z`).getTime();
      if (diff > 366 * 86400000) {
        throw new BadRequestException('Date range cannot exceed 366 days.');
      }
      return { startStr: query.from, endStr: query.to };
    }
    const monthParam = String(query.month || todayStr.slice(0, 7)).trim();
    const [y, m] = monthParam.split('-').map(Number);
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return {
      startStr: `${monthParam}-01`,
      endStr: `${monthParam}-${String(lastDay).padStart(2, '0')}`,
    };
  }

  private formatTask(t: any, slNo: number, includeTlReview: boolean) {
    return {
      id: t.id,
      _id: t.id,
      sl_no: slNo,
      serial_order: t.serialOrder ?? 1,
      task_date: formatDateIst(t.taskDate),
      date: formatDateIst(t.taskDate),
      employee_id: t.employeeId,
      employee_name: t.assignee?.name ?? '',
      employee_code: t.assignee?.employeeCode ?? '',
      department: t.department?.name ?? t.assignee?.department ?? '',
      department_id: t.departmentId ?? t.assignee?.departmentId ?? null,
      assigned_task: t.assignedTask,
      daily_target: t.dailyTarget ?? '',
      completed_task: t.completedTask ?? '',
      pending_task: t.pendingTask ?? '',
      completion_percent: t.completionPercent ?? 0,
      status: t.status || 'pending',
      remarks: t.remarks ?? '',
      has_tl_review: Boolean(t.teamLeaderReview),
      ...(includeTlReview
        ? {
            team_leader_review: t.teamLeaderReview ?? '',
            reviewed_by_name: t.reviewedByName ?? null,
            reviewed_at: t.reviewedAt ? formatDateTimeIst(t.reviewedAt) : null,
          }
        : {}),
      assigned_by_id: t.assignedById ?? null,
      assigned_by_name: t.assignedByName ?? null,
      assigned_by_role: t.assignedByRole ?? 'employee',
      created_at: formatDateTimeIst(t.createdAt),
      updated_at: formatDateTimeIst(t.updatedAt),
    };
  }

  private async syncAttendanceDailySummary(
    companyId: string,
    employeeId: string,
    taskDateStr: string,
    clearWhenEmpty = false,
  ) {
    const taskDateDb = new Date(`${taskDateStr}T00:00:00.000Z`);
    const existingAtt = await this.prisma.attendanceRecord.findFirst({
      where: { companyId, employeeId, date: taskDateDb },
      select: { id: true },
    });
    if (!existingAtt) return;

    const tasksForDay = await this.prisma.dailyWorkTask.findMany({
      where: { companyId, employeeId, taskDate: taskDateDb },
      orderBy: [{ serialOrder: 'asc' }, { createdAt: 'asc' }],
    });

    if (tasksForDay.length === 0) {
      if (clearWhenEmpty) {
        await this.prisma.attendanceRecord.update({
          where: { id: existingAtt.id },
          data: { dailyTaskUpdate: null, taskStatus: 'pending' },
        });
      }
      return;
    }

    const summaryLines = tasksForDay.map((t) => {
      const donePart = t.completedTask ? ` — ${t.completedTask}` : '';
      return `* ${t.assignedTask}${donePart} (${t.completionPercent}%)`;
    });
    const allCompleted = tasksForDay.every((t) => t.status === 'completed');

    await this.prisma.attendanceRecord.update({
      where: { id: existingAtt.id },
      data: {
        dailyTaskUpdate: summaryLines.join('\n').slice(0, 2000),
        taskStatus: allCompleted ? 'completed' : 'pending',
      },
    });
  }

  async listTasks(user: AuthenticatedUser, query: GetDailyWorkTasksQueryDto) {
    const ctx = await this.getPermissionContext(user);
    const { startStr, endStr } = this.parseDateBounds(query);
    const startDb = new Date(`${startStr}T00:00:00.000Z`);
    const endDb = new Date(`${endStr}T00:00:00.000Z`);

    const where: Record<string, any> = {
      companyId: user.companyId,
      taskDate: { gte: startDb, lte: endDb },
    };

    if (query.status) {
      where.status = query.status;
    }

    let scopedEmployee: any = null;
    const isPersonal = query.my === '1' || query.my === 'true';

    if (isPersonal) {
      if (user.role !== 'employee') {
        throw new BadRequestException('employee_id is required for management accounts.');
      }
      where.employeeId = user.id;
      scopedEmployee = await this.resolveEmployee(user.companyId, user.id);
    } else if (query.employee_id) {
      const targetEmp = await this.resolveEmployee(user.companyId, query.employee_id.trim());
      if (!targetEmp) throw new NotFoundException('Employee not found.');

      if (
        !ctx.isManagement &&
        targetEmp.id !== user.id &&
        !this.isEmployeeInLedDepartments(targetEmp, ctx.ledDepartments)
      ) {
        throw new ForbiddenException(
          'You can only view daily work tasks for yourself or members of the department you lead.',
        );
      }

      where.employeeId = targetEmp.id;
      scopedEmployee = targetEmp;
    } else if (ctx.isManagement) {
      if (query.department_id && isUuid(query.department_id)) {
        const dept = await this.prisma.department.findFirst({
          where: { id: query.department_id, companyId: user.companyId },
          select: { id: true, name: true },
        });
        if (!dept) throw new NotFoundException('Department not found.');
        where.OR = [
          { departmentId: dept.id },
          { assignee: { departmentId: dept.id } },
          { assignee: { department: { equals: dept.name, mode: 'insensitive' } } },
        ];
      }
    } else if (ctx.isTeamLead) {
      const ledIds = ctx.ledDepartments.map((d) => d.id);
      const ledNames = ctx.ledDepartments.map((d) => d.name);
      if (query.department_id && isUuid(query.department_id)) {
        if (!ledIds.includes(query.department_id)) {
          throw new ForbiddenException('You do not lead the requested department.');
        }
        const match = ctx.ledDepartments.find((d) => d.id === query.department_id)!;
        where.OR = [
          { departmentId: match.id },
          { assignee: { departmentId: match.id } },
          { assignee: { department: { equals: match.name, mode: 'insensitive' } } },
        ];
      } else {
        where.OR = [
          { employeeId: user.id },
          { departmentId: { in: ledIds } },
          { assignee: { departmentId: { in: ledIds } } },
          ...ledNames.map((n) => ({
            assignee: { department: { equals: n, mode: 'insensitive' } },
          })),
        ];
      }
    } else {
      where.employeeId = user.id;
      scopedEmployee = await this.resolveEmployee(user.companyId, user.id);
    }

    const rawTasks = await this.prisma.dailyWorkTask.findMany({
      where,
      include: {
        department: { select: { id: true, name: true } },
        assignee: {
          select: {
            id: true,
            name: true,
            employeeCode: true,
            department: true,
            departmentId: true,
          },
        },
      },
      orderBy: [{ taskDate: 'desc' }, { serialOrder: 'asc' }, { createdAt: 'asc' }],
      take: 1000,
    });

    const tasks = rawTasks.map((t, idx) =>
      this.formatTask(t, idx + 1, this.canAccessTlReview(user, ctx, t.assignee, isPersonal)),
    );
    const total = tasks.length;
    const completedCount = tasks.filter((t) => t.status === 'completed').length;
    const avgCompletion =
      total > 0
        ? Math.round(tasks.reduce((sum, t) => sum + Number(t.completion_percent || 0), 0) / total)
        : 0;

    return {
      period: { from: startStr, to: endStr },
      employee: scopedEmployee
        ? {
            id: scopedEmployee.id,
            name: scopedEmployee.name,
            employee_code: scopedEmployee.employeeCode,
            department: scopedEmployee.department ?? '',
            designation: scopedEmployee.designation ?? '',
          }
        : null,
      summary: {
        total,
        completed: completedCount,
        pending: tasks.filter((t) => t.status === 'pending').length,
        in_progress: tasks.filter((t) => t.status === 'in_progress').length,
        partially_completed: tasks.filter((t) => t.status === 'partially_completed').length,
        blocked: tasks.filter((t) => t.status === 'blocked').length,
        average_completion: avgCompletion,
      },
      is_team_lead: ctx.isTeamLead,
      can_manage_tasks: ctx.canManageTasks,
      led_departments: ctx.ledDepartments,
      tasks,
    };
  }

  async createTask(user: AuthenticatedUser, body: CreateDailyWorkTaskDto) {
    const ctx = await this.getPermissionContext(user);
    const targetEmpId = String(body.employee_id || '').trim() || (user.role === 'employee' ? user.id : '');

    if (!targetEmpId) {
      throw new BadRequestException('employee_id is required when creating a task.');
    }

    const targetEmp = await this.resolveEmployee(user.companyId, targetEmpId);
    if (!targetEmp) {
      throw new NotFoundException('Target employee not found in your organization.');
    }

    const isSelf = targetEmp.id === user.id && user.role === 'employee';
    const isMemberOfLedDept =
      ctx.isTeamLead &&
      targetEmp.id !== user.id &&
      this.isEmployeeInLedDepartments(targetEmp, ctx.ledDepartments);
    const canManageTarget = ctx.isManagement || isMemberOfLedDept;

    if (!canManageTarget && !isSelf) {
      throw new ForbiddenException(
        'Only HR, CEO, or the assigned Department Team Lead can assign tasks to department members.',
      );
    }

    if (body.team_leader_review !== undefined && body.team_leader_review.trim() && !canManageTarget) {
      throw new ForbiddenException('Only a Team Lead or HR can add a Team Leader Review.');
    }

    const taskDateStr = String(body.task_date || todayIstString()).trim();
    const taskDateDb = new Date(`${taskDateStr}T00:00:00.000Z`);
    const deptId = await this.resolveDepartmentIdForEmployee(user.companyId, targetEmp);

    const lastOrder = await this.prisma.dailyWorkTask.aggregate({
      where: { companyId: user.companyId, employeeId: targetEmp.id, taskDate: taskDateDb },
      _max: { serialOrder: true },
    });
    const nextSerial = (lastOrder._max.serialOrder ?? 0) + 1;

    const status = body.status || 'pending';
    const pct =
      body.completion_percent !== undefined
        ? Math.min(100, Math.max(0, Number(body.completion_percent)))
        : status === 'completed'
          ? 100
          : 0;

    const assignedByRole =
      user.role === 'ceo'
        ? 'ceo'
        : user.role === 'hr'
          ? 'hr'
          : canManageTarget
            ? 'tl'
            : 'employee';

    const reviewText =
      canManageTarget && body.team_leader_review !== undefined
        ? body.team_leader_review.trim() || null
        : null;

    const created = await this.prisma.dailyWorkTask.create({
      data: {
        companyId: user.companyId,
        departmentId: deptId,
        employeeId: targetEmp.id,
        assignedById: user.role === 'employee' ? user.id : null,
        assignedByName: user.name,
        assignedByRole,
        taskDate: taskDateDb,
        serialOrder: nextSerial,
        assignedTask: body.assigned_task.trim(),
        dailyTarget: body.daily_target ? body.daily_target.trim() : null,
        completedTask: body.completed_task ? body.completed_task.trim() : null,
        pendingTask: body.pending_task ? body.pending_task.trim() : null,
        completionPercent: pct,
        status,
        remarks: body.remarks ? body.remarks.trim() : null,
        teamLeaderReview: reviewText,
        reviewedById: reviewText && user.role === 'employee' ? user.id : null,
        reviewedByName: reviewText ? user.name : null,
        reviewedAt: reviewText ? new Date() : null,
      },
      include: {
        department: { select: { id: true, name: true } },
        assignee: {
          select: {
            id: true,
            name: true,
            employeeCode: true,
            department: true,
            departmentId: true,
          },
        },
      },
    });

    await this.syncAttendanceDailySummary(user.companyId, targetEmp.id, taskDateStr);
    return this.formatTask(created, nextSerial, canManageTarget);
  }

  async updateTask(user: AuthenticatedUser, id: string, body: UpdateDailyWorkTaskDto) {
    if (!isUuid(id)) {
      throw new BadRequestException('Invalid task ID.');
    }

    const existing = await this.prisma.dailyWorkTask.findFirst({
      where: { id, companyId: user.companyId },
      include: {
        assignee: {
          select: {
            id: true,
            name: true,
            employeeCode: true,
            department: true,
            departmentId: true,
          },
        },
      },
    });
    if (!existing) {
      throw new NotFoundException('Daily work task not found.');
    }

    const ctx = await this.getPermissionContext(user);
    const isAuthorizedManager =
      ctx.isManagement ||
      (ctx.isTeamLead &&
        existing.employeeId !== user.id &&
        this.isEmployeeInLedDepartments(existing.assignee, ctx.ledDepartments));
    const isOwner = existing.employeeId === user.id && user.role === 'employee';

    if (!isAuthorizedManager && !isOwner) {
      throw new ForbiddenException('You do not have permission to update this task.');
    }

    const isTlOrHrAssigned = existing.assignedByRole !== 'employee';
    const data: Record<string, any> = {};

    if (!isAuthorizedManager) {
      if (
        body.team_leader_review !== undefined &&
        body.team_leader_review.trim() !== String(existing.teamLeaderReview || '').trim()
      ) {
        throw new ForbiddenException(
          'Only your Department Team Lead or HR can update the Team Leader Review.',
        );
      }

      if (isTlOrHrAssigned) {
        if (
          body.assigned_task !== undefined &&
          body.assigned_task.trim() !== existing.assignedTask
        ) {
          throw new ForbiddenException(
            'Only your Department Team Lead or HR can modify the assigned task description.',
          );
        }
        if (
          body.daily_target !== undefined &&
          body.daily_target.trim() !== String(existing.dailyTarget || '').trim()
        ) {
          throw new ForbiddenException(
            'Only your Department Team Lead or HR can modify the daily target.',
          );
        }
        if (
          body.task_date !== undefined &&
          body.task_date !== formatDateIst(existing.taskDate)
        ) {
          throw new ForbiddenException(
            'Only your Department Team Lead or HR can reschedule the task date.',
          );
        }
      } else {
        if (body.assigned_task !== undefined) data.assignedTask = body.assigned_task.trim();
        if (body.daily_target !== undefined) data.dailyTarget = body.daily_target.trim() || null;
        if (body.task_date !== undefined) {
          data.taskDate = new Date(`${body.task_date}T00:00:00.000Z`);
        }
      }
    } else {
      if (body.assigned_task !== undefined) data.assignedTask = body.assigned_task.trim();
      if (body.daily_target !== undefined) data.dailyTarget = body.daily_target.trim() || null;
      if (body.task_date !== undefined) {
        data.taskDate = new Date(`${body.task_date}T00:00:00.000Z`);
      }
      if (body.serial_order !== undefined) data.serialOrder = body.serial_order;
      if (body.team_leader_review !== undefined) {
        const cleanReview = body.team_leader_review.trim();
        data.teamLeaderReview = cleanReview || null;
        data.reviewedById = cleanReview && user.role === 'employee' ? user.id : null;
        data.reviewedByName = cleanReview ? user.name : null;
        data.reviewedAt = cleanReview ? new Date() : null;
      }
    }

    if (body.completed_task !== undefined) data.completedTask = body.completed_task.trim() || null;
    if (body.pending_task !== undefined) data.pendingTask = body.pending_task.trim() || null;
    if (body.remarks !== undefined) data.remarks = body.remarks.trim() || null;
    if (body.status !== undefined) data.status = body.status;
    if (body.completion_percent !== undefined) {
      data.completionPercent = Math.min(100, Math.max(0, Number(body.completion_percent)));
    } else if (body.status === 'completed' && existing.completionPercent < 100) {
      data.completionPercent = 100;
    }

    const updated = await this.prisma.dailyWorkTask.update({
      where: { id: existing.id },
      data,
      include: {
        department: { select: { id: true, name: true } },
        assignee: {
          select: {
            id: true,
            name: true,
            employeeCode: true,
            department: true,
            departmentId: true,
          },
        },
      },
    });

    await this.syncAttendanceDailySummary(
      user.companyId,
      existing.employeeId,
      formatDateIst(updated.taskDate),
    );
    return this.formatTask(updated, updated.serialOrder ?? 1, isAuthorizedManager);
  }

  async deleteTask(user: AuthenticatedUser, id: string) {
    if (!isUuid(id)) {
      throw new BadRequestException('Invalid task ID.');
    }

    const existing = await this.prisma.dailyWorkTask.findFirst({
      where: { id, companyId: user.companyId },
      include: {
        assignee: {
          select: {
            id: true,
            department: true,
            departmentId: true,
          },
        },
      },
    });
    if (!existing) {
      throw new NotFoundException('Daily work task not found.');
    }

    const ctx = await this.getPermissionContext(user);
    const isAuthorizedManager =
      ctx.isManagement ||
      (ctx.isTeamLead &&
        existing.employeeId !== user.id &&
        this.isEmployeeInLedDepartments(existing.assignee, ctx.ledDepartments));
    const isSelfCreatedOwner =
      existing.employeeId === user.id &&
      user.role === 'employee' &&
      existing.assignedByRole === 'employee';

    if (!isAuthorizedManager && !isSelfCreatedOwner) {
      throw new ForbiddenException(
        'Only your Department Team Lead or HR can delete an assigned task.',
      );
    }

    await this.prisma.dailyWorkTask.delete({ where: { id: existing.id } });
    await this.syncAttendanceDailySummary(
      user.companyId,
      existing.employeeId,
      formatDateIst(existing.taskDate),
      true,
    );
  }

  async generateWorkbookBuffer(
    user: AuthenticatedUser,
    data: Awaited<ReturnType<DailyWorkTasksService['listTasks']>>,
    query?: GetDailyWorkTasksQueryDto,
  ) {
    const isPersonal = query?.my === '1' || query?.my === 'true';
    const includeTlReview =
      user.role === 'hr' || user.role === 'ceo' || (!isPersonal && Boolean(data.is_team_lead));
    const label = data.employee?.employee_code
      ? `${data.employee.employee_code}_${data.period.from}_to_${data.period.to}`
      : `${data.period.from}_to_${data.period.to}`;
    return buildDailyWorkTasksWorkbookBuffer({
      tasks: data.tasks,
      filenameLabel: label,
      includeTlReview,
    });
  }
}
