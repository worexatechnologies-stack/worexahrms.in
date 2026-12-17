import { ForbiddenException } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { DailyWorkTasksService } from '../application/services/daily-work-tasks.service';
import { buildDailyWorkTasksWorkbookBuffer } from '../infrastructure/excel/daily-work-tasks-excel.exporter';
import type { AuthenticatedUser } from '../../../core/decorators/current-user.decorator';

const makeUser = (overrides: Partial<AuthenticatedUser>): AuthenticatedUser => ({
  id: 'emp-tl',
  name: 'Riya Lead',
  email: 'riya@worexa.com',
  role: 'employee',
  companyId: 'comp-1',
  companyDb: 'worexa',
  companyName: 'Worexa',
  companySlug: 'worexa',
  soundEnabled: false,
  voiceEnabled: false,
  voiceVolume: 1,
  selectedVoice: 'default',
  ...overrides,
});

describe('DailyWorkTasksService & Excel Export', () => {
  let prisma: any;
  let service: DailyWorkTasksService;

  const tlUser = makeUser({ id: 'emp-tl', name: 'Riya Lead', role: 'employee' });
  const itMemberUser = makeUser({ id: 'emp-it', name: 'Arjun Dev', role: 'employee' });
  const hrUser = makeUser({ id: 'hr-1', name: 'HR Admin', role: 'hr' });

  beforeEach(() => {
    prisma = {
      department: {
        findMany: jest.fn().mockResolvedValue([{ id: 'dept-it', name: 'IT' }]),
        findFirst: jest.fn().mockResolvedValue({ id: 'dept-it', name: 'IT' }),
      },
      employee: {
        findFirst: jest.fn(),
      },
      dailyWorkTask: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn(),
        aggregate: jest.fn().mockResolvedValue({ _max: { serialOrder: 0 } }),
        create: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
      attendanceRecord: {
        findFirst: jest.fn().mockResolvedValue(null),
        update: jest.fn(),
      },
    };
    service = new DailyWorkTasksService(prisma);
  });

  it('allows an assigned Department TL to assign a task to a department member', async () => {
    prisma.employee.findFirst.mockResolvedValueOnce({
      id: 'emp-it',
      name: 'Arjun Dev',
      employeeCode: 'WRX-10',
      department: 'IT',
      departmentId: 'dept-it',
      designation: 'Engineer',
      status: 'active',
    });
    prisma.dailyWorkTask.create.mockResolvedValueOnce({
      id: 'task-1',
      employeeId: 'emp-it',
      departmentId: 'dept-it',
      taskDate: new Date('2026-12-16T00:00:00.000Z'),
      serialOrder: 1,
      assignedTask: 'Build API endpoints',
      dailyTarget: '3 endpoints',
      completedTask: null,
      pendingTask: null,
      completionPercent: 0,
      status: 'pending',
      remarks: null,
      teamLeaderReview: null,
      assignedById: 'emp-tl',
      assignedByName: 'Riya Lead',
      assignedByRole: 'tl',
      reviewedByName: null,
      reviewedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      department: { id: 'dept-it', name: 'IT' },
      assignee: {
        id: 'emp-it',
        name: 'Arjun Dev',
        employeeCode: 'WRX-10',
        department: 'IT',
        departmentId: 'dept-it',
      },
    });

    const created = await service.createTask(tlUser, {
      employee_id: 'emp-it',
      task_date: '2026-12-16',
      assigned_task: 'Build API endpoints',
      daily_target: '3 endpoints',
    });

    expect(prisma.dailyWorkTask.create).toHaveBeenCalledTimes(1);
    expect(created.assigned_by_role).toBe('tl');
    expect(created.assigned_task).toBe('Build API endpoints');
  });

  it('blocks a Department TL from assigning tasks to employees outside their led department', async () => {
    prisma.employee.findFirst.mockResolvedValueOnce({
      id: 'emp-sales',
      name: 'Kiran Sales',
      employeeCode: 'WRX-20',
      department: 'Sales',
      departmentId: 'dept-sales',
      designation: 'Executive',
      status: 'active',
    });

    await expect(
      service.createTask(tlUser, {
        employee_id: 'emp-sales',
        task_date: '2026-12-16',
        assigned_task: 'Call leads',
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('blocks a non-TL member from editing TL review or deleting a TL-assigned task, while allowing progress updates', async () => {
    prisma.department.findMany.mockResolvedValue([]); // itMemberUser is not TL

    const tlAssignedRow = {
      id: '11111111-1111-4111-8111-111111111111',
      companyId: 'comp-1',
      employeeId: 'emp-it',
      departmentId: 'dept-it',
      taskDate: new Date('2026-12-16T00:00:00.000Z'),
      serialOrder: 1,
      assignedTask: 'Deploy module',
      dailyTarget: 'Staging ready',
      completedTask: null,
      pendingTask: null,
      completionPercent: 0,
      status: 'pending',
      remarks: null,
      teamLeaderReview: null,
      assignedById: 'emp-tl',
      assignedByName: 'Riya Lead',
      assignedByRole: 'tl',
      assignee: {
        id: 'emp-it',
        name: 'Arjun Dev',
        employeeCode: 'WRX-10',
        department: 'IT',
        departmentId: 'dept-it',
      },
    };

    prisma.dailyWorkTask.findFirst.mockResolvedValue(tlAssignedRow);

    await expect(
      service.updateTask(itMemberUser, tlAssignedRow.id, {
        team_leader_review: 'Self-approved',
      }),
    ).rejects.toThrow(ForbiddenException);

    await expect(service.deleteTask(itMemberUser, tlAssignedRow.id)).rejects.toThrow(
      ForbiddenException,
    );

    prisma.dailyWorkTask.update.mockResolvedValueOnce({
      ...tlAssignedRow,
      completedTask: 'API deployed',
      pendingTask: 'Smoke test',
      completionPercent: 80,
      status: 'in_progress',
      department: { id: 'dept-it', name: 'IT' },
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const updated = await service.updateTask(itMemberUser, tlAssignedRow.id, {
      completed_task: 'API deployed',
      pending_task: 'Smoke test',
      completion_percent: 80,
      status: 'in_progress',
    });

    expect(updated.completion_percent).toBe(80);
    expect(updated.completed_task).toBe('API deployed');
    expect((updated as any).team_leader_review).toBeUndefined();
  });

  it('shows team_leader_review to TL (for team members), HR, and CEO, while hiding it from teammates/employees', async () => {
    const memberTask = {
      id: '33333333-3333-4333-8333-333333333333',
      employeeId: 'emp-it',
      departmentId: 'dept-it',
      taskDate: new Date('2026-12-16T00:00:00.000Z'),
      serialOrder: 1,
      assignedTask: 'Build API endpoints',
      dailyTarget: '3 endpoints',
      completedTask: '3 endpoints',
      pendingTask: 'None',
      completionPercent: 100,
      status: 'completed',
      remarks: 'Done',
      teamLeaderReview: 'Strong engineering execution',
      assignedByRole: 'tl',
      reviewedByName: 'Riya Lead',
      reviewedAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
      department: { id: 'dept-it', name: 'IT' },
      assignee: {
        id: 'emp-it',
        name: 'Arjun Dev',
        employeeCode: 'WRX-10',
        department: 'IT',
        departmentId: 'dept-it',
      },
    };
    const tlOwnTask = {
      ...memberTask,
      id: '44444444-4444-4444-8444-444444444444',
      employeeId: 'emp-tl',
      teamLeaderReview: 'HR/CEO review on TL',
      reviewedByName: 'HR Admin',
      assignee: {
        id: 'emp-tl',
        name: 'Riya Lead',
        employeeCode: 'WRX-05',
        department: 'IT',
        departmentId: 'dept-it',
      },
    };

    // 1. Regular employee / teammate sees NO team_leader_review in API or Excel export
    prisma.department.findMany.mockResolvedValueOnce([]);
    prisma.dailyWorkTask.findMany.mockResolvedValueOnce([memberTask]);
    prisma.employee.findFirst.mockResolvedValueOnce({
      id: 'emp-it',
      name: 'Arjun Dev',
      employeeCode: 'WRX-10',
      department: 'IT',
      departmentId: 'dept-it',
      designation: 'Engineer',
      status: 'active',
    });

    const empResult = await service.listTasks(itMemberUser, { my: '1', month: '2026-12' });
    expect(empResult.tasks).toHaveLength(1);
    expect((empResult.tasks[0] as any).team_leader_review).toBeUndefined();
    expect((empResult.tasks[0] as any).reviewed_by_name).toBeUndefined();

    const empExcel = await service.generateWorkbookBuffer(itMemberUser, empResult, { my: '1' });
    const empWb = new ExcelJS.Workbook();
    await empWb.xlsx.load(empExcel.buffer as any);
    const empHeaders = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((c) => empWb.worksheets[0].getRow(1).getCell(c).value);
    expect(empHeaders).toEqual([
      'Sl no',
      'Date',
      'Assigned Task',
      'Daily Target',
      'Completed Task',
      'Pending Task',
      'Completion %',
      'Status',
      'Remarks',
      null,
    ]);

    // 2. Assigned TL sees team_leader_review for led department members, NOT on their own personal row
    prisma.department.findMany.mockResolvedValueOnce([{ id: 'dept-it', name: 'IT' }]);
    prisma.dailyWorkTask.findMany.mockResolvedValueOnce([memberTask, tlOwnTask]);
    const tlTeamResult = await service.listTasks(tlUser, { month: '2026-12' });
    expect(tlTeamResult.tasks[0].team_leader_review).toBe('Strong engineering execution');
    expect((tlTeamResult.tasks[1] as any).team_leader_review).toBeUndefined();

    // 3. CEO sees all reviews across the company
    const ceoUser = makeUser({ id: 'ceo-1', name: 'CEO', role: 'ceo' });
    prisma.department.findMany.mockResolvedValueOnce([{ id: 'dept-it', name: 'IT' }]);
    prisma.dailyWorkTask.findMany.mockResolvedValueOnce([memberTask, tlOwnTask]);
    const ceoResult = await service.listTasks(ceoUser, { month: '2026-12' });
    expect(ceoResult.tasks[0].team_leader_review).toBe('Strong engineering execution');
    expect(ceoResult.tasks[1].team_leader_review).toBe('HR/CEO review on TL');
  });

  it('allows HR/TL to submit Team Leader Review and exports the exact 10-column Excel sheet for HR/CEO', async () => {
    prisma.dailyWorkTask.findFirst.mockResolvedValueOnce({
      id: '22222222-2222-4222-8222-222222222222',
      companyId: 'comp-1',
      employeeId: 'emp-it',
      departmentId: 'dept-it',
      taskDate: new Date('2026-12-16T00:00:00.000Z'),
      serialOrder: 1,
      assignedTask: 'Build API endpoints',
      dailyTarget: '3 endpoints',
      completedTask: '3 endpoints tested',
      pendingTask: 'None',
      completionPercent: 100,
      status: 'completed',
      remarks: 'Smooth release',
      teamLeaderReview: null,
      assignedByRole: 'tl',
      assignee: {
        id: 'emp-it',
        name: 'Arjun Dev',
        employeeCode: 'WRX-10',
        department: 'IT',
        departmentId: 'dept-it',
      },
    });
    prisma.dailyWorkTask.update.mockResolvedValueOnce({
      id: '22222222-2222-4222-8222-222222222222',
      employeeId: 'emp-it',
      departmentId: 'dept-it',
      taskDate: new Date('2026-12-16T00:00:00.000Z'),
      serialOrder: 1,
      assignedTask: 'Build API endpoints',
      dailyTarget: '3 endpoints',
      completedTask: '3 endpoints tested',
      pendingTask: 'None',
      completionPercent: 100,
      status: 'completed',
      remarks: 'Smooth release',
      teamLeaderReview: 'Verified and approved',
      reviewedByName: 'HR Admin',
      reviewedAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
      department: { id: 'dept-it', name: 'IT' },
      assignee: {
        id: 'emp-it',
        name: 'Arjun Dev',
        employeeCode: 'WRX-10',
        department: 'IT',
        departmentId: 'dept-it',
      },
    });

    const reviewed = await service.updateTask(
      hrUser,
      '22222222-2222-4222-8222-222222222222',
      { team_leader_review: 'Verified and approved' },
    );
    expect(reviewed.team_leader_review).toBe('Verified and approved');

    const { buffer } = await buildDailyWorkTasksWorkbookBuffer({
      tasks: [reviewed as any],
      filenameLabel: 'WRX-10',
    });

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as any);
    const ws = wb.worksheets[0];
    const row1Headers = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((c) => ws.getRow(1).getCell(c).value);

    expect(row1Headers).toEqual([
      'Sl no',
      'Date',
      'Assigned Task',
      'Daily Target',
      'Completed Task',
      'Pending Task',
      'Completion %',
      'Status',
      'Remarks',
      'Team Leader Review',
    ]);
    expect(ws.getRow(2).getCell(1).value).toBe(1);
    expect(ws.getRow(2).getCell(3).value).toBe('Build API endpoints');
    expect(ws.getRow(2).getCell(7).value).toBe('100%');
    expect(ws.getRow(2).getCell(10).value).toBe('Verified and approved');
  });
});
