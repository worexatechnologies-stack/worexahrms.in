import { AttendancePunchService } from '../application/services/attendance-punch.service';
import { AttendanceEngineService } from '../application/services/attendance-engine.service';

describe('AttendancePunchService.setProductiveWorkTime', () => {
  it('sets productive work time to 8 hours without sending HR/CEO or employee notifications', async () => {
    const prisma: any = {
      companySetting: { findUnique: jest.fn().mockResolvedValue(null) },
      breakSession: { findMany: jest.fn().mockResolvedValue([]) },
      employee: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'emp-1', name: 'SACHIN A', employeeCode: 'WT0055' },
          { id: 'emp-2', name: 'ULLAS M', employeeCode: 'WT0039' },
        ]),
      },
      attendanceRecord: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'att-1',
            employeeId: 'emp-1',
            workMode: 'office',
            isCheckedOut: false,
            checkOut: null,
            requiredWorkSeconds: 28800,
          },
          {
            id: 'att-2',
            employeeId: 'emp-2',
            workMode: 'wfh',
            isCheckedOut: true,
            checkOut: '18:30:00',
            requiredWorkSeconds: 28800,
          },
        ]),
        update: jest.fn().mockResolvedValue({}),
      },
    };
    const notifications: any = {
      notifyHr: jest.fn(),
      notifyEmployee: jest.fn(),
      cleanHrEmployeeMessage: jest.fn(),
    };
    const audit: any = { log: jest.fn().mockResolvedValue(undefined) };
    const redis: any = { invalidateCompanyDashboard: jest.fn().mockResolvedValue(undefined) };

    const engine = new AttendanceEngineService(prisma, notifications);
    const service = new AttendancePunchService(prisma, engine, notifications, audit, redis);

    const res = await service.setProductiveWorkTime(
      { id: 'hr-1', role: 'hr', companyId: 'comp-1', companySlug: 'worexa', name: 'HR' } as any,
      {
        employee_names: ['Sachin A', 'Ullas M'],
        productive_hours: 8,
        date: '2026-12-17',
      },
    );

    expect(res.productive_seconds).toBe(28800);
    expect(res.working_hours).toBe('08:00:00');
    expect(res.updated).toHaveLength(2);
    expect(prisma.attendanceRecord.update).toHaveBeenCalledTimes(2);
    expect(prisma.attendanceRecord.update).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: { id: 'att-1' },
        data: expect.objectContaining({
          accumulatedWorkSeconds: 28800,
          officeWorkingSeconds: 28800,
          wfhWorkingSeconds: 0,
          workedSeconds: 28800,
          workingHours: '08:00:00',
          netWorkingHours: '08:00:00',
          overtimeSeconds: 0,
          source: 'hr_productive_override',
          lastResumedAt: expect.any(Date),
        }),
      }),
    );
    expect(notifications.notifyHr).not.toHaveBeenCalled();
    expect(notifications.notifyEmployee).not.toHaveBeenCalled();
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'attendance.productive_time_updated',
        details: expect.objectContaining({ silent: true, productive_seconds: 28800 }),
      }),
    );
    expect(redis.invalidateCompanyDashboard).toHaveBeenCalledWith('comp-1');
  });
});
