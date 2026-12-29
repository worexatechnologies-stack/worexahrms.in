import { AttendancePunchService } from '../application/services/attendance-punch.service';

describe('AttendancePunchService manual timing overrides', () => {
  const hrUser: any = {
    id: 'hr-1',
    name: 'HR Admin',
    role: 'hr',
    companyId: 'comp-1',
    companySlug: 'worexa',
  };

  const makeService = () => {
    const prisma: any = {
      employee: {
        findFirst: jest.fn(),
        update: jest.fn().mockResolvedValue({}),
      },
      attendanceRecord: {
        upsert: jest.fn(),
        findFirst: jest.fn(),
        update: jest.fn().mockResolvedValue({}),
      },
      breakSession: {
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
        create: jest.fn().mockResolvedValue({}),
      },
    };
    const engine: any = { getAttendanceSettings: jest.fn() };
    const notifications: any = {
      notifyHr: jest.fn(),
      notifyEmployee: jest.fn(),
      cleanHrEmployeeMessage: jest.fn(),
    };
    const audit: any = { log: jest.fn().mockResolvedValue(undefined) };
    const redis: any = { invalidateCompanyDashboard: jest.fn().mockResolvedValue(undefined) };

    const service = new AttendancePunchService(prisma, engine, notifications, audit, redis);
    return { service, prisma, audit, redis };
  };

  it('creates a manual clock-in override with clockInAt, work mode, source=manual, and cache invalidation', async () => {
    const { service, prisma, audit, redis } = makeService();
    const empId = '33333333-3333-4333-8333-333333333333';
    prisma.employee.findFirst.mockResolvedValue({ id: empId, name: 'Asha' });
    prisma.attendanceRecord.upsert.mockResolvedValue({ id: 'att-1' });

    const res = await service.manualCreate(hrUser, {
      employee_id: empId,
      date: '2026-12-29',
      status: 'present',
      check_in: '09:15',
      check_out: '18:30',
      work_mode: 'wfh',
      late_minutes: 0,
      notes: 'Approved remote morning shift',
    });

    expect(res).toMatchObject({
      id: 'att-1',
      employee_id: empId,
      date: '2026-12-29',
      check_in: '09:15:00',
      check_out: '18:30:00',
      status: 'present',
    });
    expect(prisma.attendanceRecord.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          checkIn: '09:15:00',
          checkOut: '18:30:00',
          mode: 'wfh',
          workMode: 'wfh',
          source: 'manual',
          isCheckedIn: true,
          isCheckedOut: true,
        }),
      }),
    );
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'attendance.manual_upsert',
        details: expect.objectContaining({
          check_in: '09:15:00',
          check_out: '18:30:00',
          work_mode: 'wfh',
          notes: 'Approved remote morning shift',
        }),
      }),
    );
    expect(redis.invalidateCompanyDashboard).toHaveBeenCalledWith('comp-1');
  });

  it('updates check_in on an active shift, resets accumulated buckets, syncs clockInAt, and invalidates dashboard cache', async () => {
    const { service, prisma, audit, redis } = makeService();
    const recId = '44444444-4444-4444-8444-444444444444';
    prisma.attendanceRecord.findFirst.mockResolvedValue({
      id: recId,
      companyId: 'comp-1',
      employeeId: 'emp-1',
      date: new Date('2026-12-29T00:00:00.000Z'),
      checkIn: '10:30:00',
      checkOut: null,
      status: 'late',
      lateMinutes: 50,
      workMode: 'office',
      isCheckedOut: false,
      breaks: [],
      totalBreakSeconds: 0,
      accumulatedLunchSeconds: 0,
    });

    const res = await service.manualUpdate(hrUser, recId, {
      status: 'present',
      check_in: '09:20',
      check_out: '',
      late_minutes: 0,
      work_mode: 'office',
    });

    expect(res).toEqual({
      id: recId,
      status: 'present',
      check_in: '09:20:00',
      check_out: null,
    });

    const updateArgs = prisma.attendanceRecord.update.mock.calls[0][0];
    expect(updateArgs.data.checkIn).toBe('09:20:00');
    expect(updateArgs.data.source).toBe('manual');
    expect(updateArgs.data.accumulatedWorkSeconds).toBe(0);
    expect(updateArgs.data.clockInAt.toISOString()).toBe('2026-12-29T03:50:00.000Z');
    expect(updateArgs.data.lastResumedAt.toISOString()).toBe('2026-12-29T03:50:00.000Z');
    expect(updateArgs.data.isCheckedOut).toBe(false);
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'attendance.manual_update',
        details: expect.objectContaining({
          previous_check_in: '10:30:00',
          check_in: '09:20:00',
          previous_status: 'late',
          status: 'present',
        }),
      }),
    );
    expect(redis.invalidateCompanyDashboard).toHaveBeenCalledWith('comp-1');
  });
});
