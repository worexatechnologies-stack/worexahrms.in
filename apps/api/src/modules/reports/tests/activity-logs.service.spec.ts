import { BadRequestException } from '@nestjs/common';
import { ActivityLogsService } from '../application/services/activity-logs.service';

describe('ActivityLogsService', () => {
  const companyId = 'comp-1';
  const hrUser: any = {
    id: 'hr-1',
    role: 'hr',
    companyId,
    companySlug: 'worexa',
  };

  function makePrismaMock() {
    return {
      notification: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'n-1',
            eventId: 'ev-1',
            eventType: 'late_checkin_approval',
            title: 'Late Check-In',
            message: 'Rahul checked in late;employee_id=emp-1;check_in_time=10:25',
            type: 'warning',
            sourceEmployeeId: 'emp-1',
            sourceEmployeeName: 'Rahul',
            role: 'hr',
            metadata: { lat: 17.4, lng: 78.5, late_minutes: 25 },
            createdAt: new Date('2026-12-08T05:00:00.000Z'),
          },
          {
            id: 'n-2',
            eventId: 'ev-2',
            eventType: 'payroll_completed',
            title: 'Payroll Processed',
            message: 'Monthly payroll run finished cleanly',
            type: 'success',
            sourceEmployeeId: null,
            sourceEmployeeName: null,
            role: 'hr',
            metadata: {},
            createdAt: new Date('2026-12-08T04:00:00.000Z'),
          },
        ]),
      },
      auditLog: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'a-1',
            actorId: 'ceo-1',
            actorRole: 'ceo',
            action: 'auth.login',
            entityType: 'auth',
            entityId: 'ceo-1',
            details: {},
            ipAddress: '127.0.0.1',
            createdAt: new Date('2026-12-08T06:00:00.000Z'),
          },
          {
            id: 'a-2',
            actorId: 'hr-1',
            actorRole: 'hr',
            action: 'leave.rejected',
            entityType: 'leave',
            entityId: 'lv-2',
            details: { reason: 'Insufficient notice' },
            ipAddress: '127.0.0.1',
            createdAt: new Date('2026-12-08T03:00:00.000Z'),
          },
        ]),
      },
      employee: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'emp-1', name: 'Rahul Verma', employeeCode: 'EMP101', designation: 'Engineer' },
        ]),
      },
      user: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'ceo-1', name: 'Aarav CEO', role: 'ceo', employeeCode: 'CEO001' },
          { id: 'hr-1', name: 'Priya HR', role: 'hr', employeeCode: 'HR001' },
        ]),
      },
      leave: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'lv-1',
            employeeId: 'emp-1',
            leaveType: 'casual',
            startDate: new Date('2026-12-08T00:00:00.000Z'),
            endDate: new Date('2026-12-09T00:00:00.000Z'),
            reason: 'Family event',
            status: 'approved',
            decidedBy: 'hr-1',
            decidedAt: new Date('2026-12-07T10:00:00.000Z'),
            createdAt: new Date('2026-12-07T08:00:00.000Z'),
          },
          {
            id: 'lv-2',
            employeeId: 'emp-1',
            leaveType: 'sick',
            startDate: new Date('2026-11-01T00:00:00.000Z'),
            endDate: new Date('2026-11-01T00:00:00.000Z'),
            reason: 'Fever',
            status: 'rejected',
            decidedBy: 'hr-1',
            decidedAt: new Date('2026-10-31T12:00:00.000Z'),
            createdAt: new Date('2026-10-31T09:00:00.000Z'),
          },
        ]),
      },
    };
  }

  it('merges notifications and audit logs chronologically with accurate severity & category summaries', async () => {
    const prisma = makePrismaMock();
    const svc = new ActivityLogsService(prisma as any);

    const res = await svc.getLogs(hrUser, {
      from: '2026-12-01',
      to: '2026-12-08',
      page: '1',
      per_page: '20',
    });

    expect(res.logs).toHaveLength(4);
    expect(res.logs.map((l) => l.id)).toEqual(['a-1', 'n-1', 'n-2', 'a-2']);
    expect(res.logs[0].employee_name).toBe('Aarav CEO');
    expect(res.logs[0].category).toBe('auth');
    expect(res.logs[1].summary).toBe('Rahul checked in late');

    expect(res.severity_summary).toEqual({
      total: 4,
      warning: 2,
      error: 0,
      info: 1,
      success: 1,
    });
    expect(res.category_summary).toEqual({
      auth: 1,
      attendance: 1,
      payroll: 1,
      leave: 1,
    });
    expect(res.pagination.total_pages).toBe(1);
    expect(res.pagination.pages).toBe(1);

    // Leaves filtered to 2026-12-01..2026-12-08 excludes 2026-11-01 leave
    expect(res.leaves).toHaveLength(1);
    expect(res.leaves[0].leave_type).toBe('Casual Leave');
    expect(res.leaves[0].reviewed_by_name).toBe('Priya HR');
    expect(res.leave_summary).toEqual({
      total: 1,
      approved: 1,
      pending: 0,
      rejected: 0,
    });
  });

  it('filters by severity while preserving full-range severity_summary counts', async () => {
    const prisma = makePrismaMock();
    const svc = new ActivityLogsService(prisma as any);

    const res = await svc.getLogs(hrUser, {
      from: '2026-12-01',
      to: '2026-12-08',
      type: 'warning',
    });

    expect(res.logs.map((l) => l.id)).toEqual(['n-1', 'a-2']);
    expect(res.pagination.total).toBe(2);
    expect(res.severity_summary.total).toBe(4);
    expect(res.severity_summary.warning).toBe(2);
  });

  it('filters cleanly by domain category', async () => {
    const prisma = makePrismaMock();
    const svc = new ActivityLogsService(prisma as any);

    const res = await svc.getLogs(hrUser, {
      from: '2026-12-01',
      to: '2026-12-08',
      category: 'attendance',
    });

    expect(res.logs).toHaveLength(1);
    expect(res.logs[0].id).toBe('n-1');
  });

  it('rejects reversed or >90-day date ranges', async () => {
    const prisma = makePrismaMock();
    const svc = new ActivityLogsService(prisma as any);

    await expect(
      svc.getLogs(hrUser, { from: '2026-12-10', to: '2026-12-01' }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      svc.getLogs(hrUser, { from: '2026-01-01', to: '2026-06-01' }),
    ).rejects.toThrow(BadRequestException);
  });
});
