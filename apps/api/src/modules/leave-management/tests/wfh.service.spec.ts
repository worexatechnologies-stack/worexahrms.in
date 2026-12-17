import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { WfhService } from '../application/services/wfh.service';
import type { AuthenticatedUser } from '../../../core/decorators/current-user.decorator';

const hrUser: AuthenticatedUser = {
  id: 'hr-1',
  name: 'HR Admin',
  email: 'hr@worexa.com',
  role: 'hr',
  companyId: 'comp-1',
  companyDb: 'worexa',
  companyName: 'Worexa',
  companySlug: 'worexa',
  soundEnabled: false,
  voiceEnabled: false,
  voiceVolume: 1,
  selectedVoice: 'default',
};

const empUser: AuthenticatedUser = {
  ...hrUser,
  id: 'emp-1',
  name: 'Sachin',
  email: 'sachin@worexa.com',
  role: 'employee',
};

function makeWfhService(overrides: Partial<any> = {}) {
  const txMock: any = {
    $executeRaw: jest.fn().mockResolvedValue(undefined),
    wfhRequest: {
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn().mockImplementation(async ({ data }) => ({ id: 'wfh-1', ...data })),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      ...(overrides.tx?.wfhRequest || {}),
    },
    leave: {
      findMany: jest.fn().mockResolvedValue([]),
      ...(overrides.tx?.leave || {}),
    },
    breakSession: {
      update: jest.fn().mockResolvedValue({ id: 'bs-1', status: 'completed' }),
      ...(overrides.tx?.breakSession || {}),
    },
    attendanceRecord: {
      findFirst: jest.fn().mockResolvedValue(null),
      update: jest.fn().mockResolvedValue(undefined),
      ...(overrides.tx?.attendanceRecord || {}),
    },
    employee: {
      update: jest.fn().mockResolvedValue(undefined),
      ...(overrides.tx?.employee || {}),
    },
    wfhStatusUpdate: {
      create: jest.fn().mockResolvedValue({ id: 'st-1' }),
      ...(overrides.tx?.wfhStatusUpdate || {}),
    },
    wfhSleepRequest: {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 'sr-1' }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      ...(overrides.tx?.wfhSleepRequest || {}),
    },
  };

  const prisma: any = {
    holiday: {
      findMany: jest.fn().mockResolvedValue([{ date: new Date('2026-12-25T00:00:00.000Z') }]),
      ...(overrides.prisma?.holiday || {}),
    },
    wfhRequest: {
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      ...(overrides.prisma?.wfhRequest || {}),
    },
    employee: {
      findFirst: jest.fn().mockResolvedValue({ id: 'emp-1', name: 'Sachin' }),
      ...(overrides.prisma?.employee || {}),
    },
    attendanceRecord: {
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      ...(overrides.prisma?.attendanceRecord || {}),
    },
    breakSession: {
      findFirst: jest.fn().mockResolvedValue(null),
      ...(overrides.prisma?.breakSession || {}),
    },
    wfhStatusUpdate: {
      findMany: jest.fn().mockResolvedValue([]),
      ...(overrides.prisma?.wfhStatusUpdate || {}),
    },
    wfhSleepRequest: {
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      ...(overrides.prisma?.wfhSleepRequest || {}),
    },
    $transaction: jest.fn().mockImplementation(async (cb: any) =>
      typeof cb === 'function' ? cb(txMock) : Promise.all(cb),
    ),
  };

  const notifications: any = {
    cleanHrEmployeeMessage: jest
      .fn()
      .mockResolvedValue(['Sachin has requested work from home', 'Sachin requested WFH']),
    notifyHr: jest.fn().mockResolvedValue(undefined),
    notifyEmployee: jest.fn().mockResolvedValue(undefined),
  };
  const audit: any = { log: jest.fn().mockResolvedValue(undefined) };
  const redis: any = { invalidateCompanyDashboard: jest.fn().mockResolvedValue(undefined) };
  const engine: any = {
    syncAutoBreaksForEmployee: jest.fn().mockImplementation(async (_cid, _slug, _eid, rec) => rec),
    transitionActivityFields: jest.fn().mockReturnValue({
      accumulatedWorkSeconds: 14400,
      accumulatedBreakSeconds: 1800,
      activeActivityType: 'CHECKED_OUT',
    }),
    calcLiveDurations: jest.fn().mockReturnValue({
      worked_seconds: 14400,
      working_hours: '04:00:00',
      net_working_hours: '04:00:00',
      total_break_seconds: 1800,
      overtime_seconds: 0,
      overtime_hours: '00:00:00',
    }),
    ...(overrides.engine || {}),
  };

  return {
    service: new WfhService(prisma, notifications, audit, redis, engine),
    prisma,
    txMock,
    notifications,
    audit,
    redis,
    engine,
  };
}

describe('WfhService', () => {
  it('rejects 0-working-day holiday/weekend WFH ranges and overlapping leave dates', async () => {
    const { service } = makeWfhService();

    // 2026-12-25 is a holiday
    await expect(
      service.create(empUser, {
        start_date: '2026-12-25',
        end_date: '2026-12-25',
        reason: 'Holiday WFH test',
      }),
    ).rejects.toThrow(BadRequestException);

    const { service: overlapSvc } = makeWfhService({
      tx: {
        leave: {
          findMany: jest.fn().mockResolvedValue([
            {
              startDate: new Date('2026-12-21T00:00:00.000Z'),
              endDate: new Date('2026-12-22T00:00:00.000Z'),
            },
          ]),
        },
      },
    });

    await expect(
      overlapSvc.create(empUser, {
        start_date: '2026-12-22',
        end_date: '2026-12-23',
        reason: 'Leave overlap test',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('allows owner to cancel pending WFH, blocks cancelling approved WFH, and locks decided WFH requests from reversal', async () => {
    const { service, prisma } = makeWfhService();

    prisma.wfhRequest.findFirst.mockResolvedValueOnce({
      id: 'wfh-1',
      companyId: 'comp-1',
      employeeId: 'other-emp',
      startDate: new Date('2026-12-21T00:00:00.000Z'),
      endDate: new Date('2026-12-21T00:00:00.000Z'),
      status: 'pending',
    });
    await expect(service.cancel(empUser, 'wfh-1')).rejects.toThrow(ForbiddenException);

    prisma.wfhRequest.findFirst.mockResolvedValueOnce({
      id: 'wfh-1',
      companyId: 'comp-1',
      employeeId: 'emp-1',
      startDate: new Date('2026-12-21T00:00:00.000Z'),
      endDate: new Date('2026-12-21T00:00:00.000Z'),
      status: 'pending',
    });
    const cancelled = await service.cancel(empUser, 'wfh-1');
    expect(cancelled).toEqual({ already: false, status: 'cancelled' });

    prisma.wfhRequest.findFirst.mockResolvedValueOnce({
      id: 'wfh-2',
      companyId: 'comp-1',
      employeeId: 'emp-1',
      startDate: new Date('2026-12-22T00:00:00.000Z'),
      endDate: new Date('2026-12-22T00:00:00.000Z'),
      status: 'approved',
    });
    await expect(service.cancel(empUser, 'wfh-2')).rejects.toThrow(ConflictException);

    // Once approved, HR cannot reverse to rejected
    prisma.wfhRequest.findFirst.mockResolvedValueOnce({
      id: 'wfh-2',
      companyId: 'comp-1',
      employeeId: 'emp-1',
      startDate: new Date('2026-12-22T00:00:00.000Z'),
      endDate: new Date('2026-12-22T00:00:00.000Z'),
      status: 'approved',
    });
    await expect(
      service.decide(hrUser, 'wfh-2', { status: 'rejected' }),
    ).rejects.toThrow(ConflictException);
  });

  it('uses AttendanceEngineService in forceStop(), closes active BreakSession, sets netWorkingHours, and invalidates dashboard cache', async () => {
    const activeBreakStart = new Date(Date.now() - 10 * 60_000);
    const activeBreakExpectedEnd = new Date(Date.now() + 20 * 60_000);
    const { service, txMock, redis, engine } = makeWfhService({
      prisma: {
        attendanceRecord: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'att-1',
            companyId: 'comp-1',
            employeeId: 'emp-1',
            checkIn: '09:00:00',
            checkOut: null,
            isCheckedOut: false,
            activeActivityType: 'lunch',
          }),
        },
        breakSession: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'bs-1',
            startedAt: activeBreakStart,
            expectedEndAt: activeBreakExpectedEnd,
            status: 'active',
          }),
        },
      },
    });

    const res = await service.forceStop(hrUser, {
      employee_id: 'emp-1',
      reason: 'Policy check',
    });

    expect(res).toEqual({ employee_name: 'Sachin' });
    expect(engine.syncAutoBreaksForEmployee).toHaveBeenCalled();
    expect(engine.transitionActivityFields).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'att-1' }),
      'CHECKED_OUT',
      expect.any(Date),
    );
    expect(engine.calcLiveDurations).toHaveBeenCalled();
    expect(txMock.breakSession.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'bs-1' },
        data: expect.objectContaining({ status: 'completed' }),
      }),
    );
    expect(txMock.attendanceRecord.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'att-1' },
        data: expect.objectContaining({
          workingHours: '04:00:00',
          netWorkingHours: '04:00:00',
          workedSeconds: 14400,
          hrForceStopped: true,
        }),
      }),
    );
    expect(redis.invalidateCompanyDashboard).toHaveBeenCalledWith('comp-1');
  });

  it('excludes inactive employees from liveStatus monitor', async () => {
    const { service } = makeWfhService({
      prisma: {
        wfhRequest: {
          findMany: jest.fn().mockResolvedValue([
            {
              id: 'wfh-a',
              employeeId: 'emp-1',
              startDate: new Date('2026-12-17T00:00:00.000Z'),
              endDate: new Date('2026-12-17T00:00:00.000Z'),
              employee: { id: 'emp-1', name: 'Sachin', employeeCode: 'WT1', status: 'active' },
            },
            {
              id: 'wfh-i',
              employeeId: 'emp-2',
              startDate: new Date('2026-12-17T00:00:00.000Z'),
              endDate: new Date('2026-12-17T00:00:00.000Z'),
              employee: { id: 'emp-2', name: 'Old Emp', employeeCode: 'WT2', status: 'inactive' },
            },
          ]),
        },
      },
    });

    const live = await service.liveStatus(hrUser);
    expect(live.live_status).toHaveLength(1);
    expect(live.live_status[0].employee_id).toBe('emp-1');
  });

  it('returns sleep_request in myStatusToday and allows employee to resume approved or pending Sleep Mode', async () => {
    const pausedAt = new Date(Date.now() - 120_000);
    const { service, txMock, audit, notifications, redis } = makeWfhService({
      prisma: {
        attendanceRecord: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'att-1',
            companyId: 'comp-1',
            employeeId: 'emp-1',
            isPaused: true,
            hrTimerPaused: true,
            pausedBy: 'sleep_request',
            hrPauseReason: 'Sleep Mode Requested: System reboot',
          }),
        },
        wfhSleepRequest: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'sr-1',
            reason: 'System reboot',
            status: 'approved',
            createdAt: new Date(),
          }),
        },
      },
      tx: {
        attendanceRecord: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'att-1',
            companyId: 'comp-1',
            employeeId: 'emp-1',
            checkOut: null,
            isCheckedOut: false,
            hrForceStopped: false,
            isPaused: true,
            hrTimerPaused: true,
            pausedBy: 'sleep_request',
            hrPauseBy: null,
            pausedAt,
            totalBreakSeconds: 60,
            accumulatedBreakSeconds: 60,
          }),
        },
        wfhSleepRequest: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'sr-pending',
            status: 'pending',
          }),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
      },
    });

    const statusToday = await service.myStatusToday(empUser);
    expect(statusToday.status).toBe('sleep');
    expect(statusToday.sleep_request).toEqual(
      expect.objectContaining({ id: 'sr-1', status: 'approved', reason: 'System reboot' }),
    );

    const resumed = await service.resumeSleepMode(empUser);
    expect(resumed).toEqual(
      expect.objectContaining({ resumed: true, cancelled_pending: true }),
    );
    expect(txMock.attendanceRecord.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'att-1' },
        data: expect.objectContaining({
          isPaused: false,
          hrTimerPaused: false,
          pausedBy: null,
          activeActivityType: 'working',
        }),
      }),
    );
    expect(txMock.wfhSleepRequest.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: 'sr-pending', status: 'pending' }),
        data: expect.objectContaining({ status: 'cancelled' }),
      }),
    );
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'wfh.sleep_resumed' }),
    );
    expect(notifications.notifyHr).toHaveBeenCalled();
    expect(redis.invalidateCompanyDashboard).toHaveBeenCalledWith('comp-1');
  });
});
