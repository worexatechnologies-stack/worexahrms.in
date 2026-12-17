import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { LeavesService } from '../application/services/leaves.service';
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

function makeService(overrides: Partial<any> = {}) {
  const txMock: any = {
    $executeRaw: jest.fn().mockResolvedValue(undefined),
    leave: {
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn().mockImplementation(async ({ data }) => ({ id: 'lv-1', ...data })),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      ...(overrides.tx?.leave || {}),
    },
    wfhRequest: {
      findMany: jest.fn().mockResolvedValue([]),
      ...(overrides.tx?.wfhRequest || {}),
    },
    attendanceRecord: {
      findFirst: jest.fn().mockResolvedValue(null),
      ...(overrides.tx?.attendanceRecord || {}),
    },
  };

  const prisma: any = {
    companySetting: {
      findUnique: jest.fn().mockResolvedValue(null),
      upsert: jest.fn().mockResolvedValue(undefined),
      ...(overrides.prisma?.companySetting || {}),
    },
    holiday: {
      findMany: jest.fn().mockResolvedValue([{ date: new Date('2026-12-25T00:00:00.000Z') }]),
      ...(overrides.prisma?.holiday || {}),
    },
    leave: {
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      ...(overrides.prisma?.leave || {}),
    },
    $transaction: jest.fn().mockImplementation(async (cb: any) => cb(txMock)),
  };

  const notifications: any = {
    cleanHrEmployeeMessage: jest.fn().mockResolvedValue(['Sachin has requested leave', 'Sachin requested leave']),
    notifyHr: jest.fn().mockResolvedValue(undefined),
    notifyEmployee: jest.fn().mockResolvedValue(undefined),
  };

  const audit: any = { log: jest.fn().mockResolvedValue(undefined) };
  const redis: any = { invalidateCompanyDashboard: jest.fn().mockResolvedValue(undefined) };

  return {
    service: new LeavesService(prisma, notifications, audit, redis),
    prisma,
    txMock,
    notifications,
    audit,
  };
}

describe('LeavesService', () => {
  it('normalizes LOP aliases to unpaid and creates half-day leave with 0.5 working days', async () => {
    const { service, txMock } = makeService();

    const res = await service.create(empUser, {
      leave_type: 'lop',
      start_date: '2026-12-21',
      end_date: '2026-12-21',
      is_half_day: true,
      half_day_session: 'second_half',
      reason: 'Personal errand in afternoon',
    });

    expect(res.leave_type).toBe('unpaid');
    expect(res.is_half_day).toBe(true);
    expect(res.half_day_session).toBe('second_half');
    expect(res.working_days).toBe(0.5);
    expect(txMock.leave.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          leaveType: 'unpaid',
          isHalfDay: true,
          halfDaySession: 'second_half',
          totalDays: 0.5,
        }),
      }),
    );
  });

  it('rejects unsupported leave types, mismatched half-day dates, and 0-working-day holiday/weekend ranges', async () => {
    const { service } = makeService();

    await expect(
      service.create(empUser, {
        leave_type: 'invalid_type',
        start_date: '2026-12-21',
        end_date: '2026-12-21',
        reason: 'Test',
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.create(empUser, {
        leave_type: 'casual',
        start_date: '2026-12-21',
        end_date: '2026-12-22',
        is_half_day: true,
        reason: 'Two days half',
      }),
    ).rejects.toThrow(BadRequestException);

    // 2026-12-25 is a holiday and 2026-12-27 is a Sunday
    await expect(
      service.create(empUser, {
        leave_type: 'casual',
        start_date: '2026-12-25',
        end_date: '2026-12-25',
        reason: 'Christmas holiday',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('enforces annual leave quota and excludes weekends/holidays from working days', async () => {
    // 2026-12-21..2026-12-27 has 5 working days (excludes Dec 25 holiday + Dec 27 Sun)
    // With casual quota=6 and 2 days already used, 5 working days > 4 remaining -> reject
    const { service } = makeService({
      prisma: {
        companySetting: {
          findUnique: jest.fn().mockResolvedValue({ value: { casual: 6, sick: 8, earned: 15, other: 5 } }),
        },
        holiday: {
          findMany: jest.fn().mockResolvedValue([{ date: new Date('2026-12-25T00:00:00.000Z') }]),
        },
      },
      tx: {
        leave: {
          findMany: jest.fn().mockResolvedValue([
            {
              leaveType: 'casual',
              startDate: new Date('2026-12-01T00:00:00.000Z'),
              endDate: new Date('2026-12-02T00:00:00.000Z'),
              isHalfDay: false,
              totalDays: 2,
              status: 'approved',
            },
          ]),
        },
      },
    });

    await expect(
      service.create(empUser, {
        leave_type: 'casual',
        start_date: '2026-12-21',
        end_date: '2026-12-27',
        reason: 'Family trip',
      }),
    ).rejects.toThrow(BadRequestException);

    // Unpaid / LOP ignores quota limits cleanly
    const unpaid = await service.create(empUser, {
      leave_type: 'unpaid',
      start_date: '2026-12-21',
      end_date: '2026-12-27',
      reason: 'Extended personal leave',
    });
    expect(unpaid.working_days).toBe(5);
  });

  it('rejects leave overlapping WFH requests or recorded attendance check-ins', async () => {
    const { service: wfhOverlapSvc } = makeService({
      tx: {
        wfhRequest: {
          findMany: jest.fn().mockResolvedValue([
            {
              startDate: new Date('2026-12-21T00:00:00.000Z'),
              endDate: new Date('2026-12-22T00:00:00.000Z'),
              status: 'approved',
            },
          ]),
        },
      },
    });

    await expect(
      wfhOverlapSvc.create(empUser, {
        leave_type: 'casual',
        start_date: '2026-12-22',
        end_date: '2026-12-23',
        reason: 'Overlap test',
      }),
    ).rejects.toThrow(BadRequestException);

    const { service: attOverlapSvc } = makeService({
      tx: {
        attendanceRecord: {
          findFirst: jest.fn().mockResolvedValue({
            date: new Date('2026-12-21T00:00:00.000Z'),
            checkIn: '09:15:00',
          }),
        },
      },
    });

    await expect(
      attOverlapSvc.create(empUser, {
        leave_type: 'casual',
        start_date: '2026-12-21',
        end_date: '2026-12-21',
        reason: 'Already clocked in',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('allows owner to cancel pending leave, blocks cancelling approved leave, and locks decided leaves from reversal', async () => {
    const { service, prisma } = makeService();

    prisma.leave.findFirst.mockResolvedValueOnce({
      id: 'lv-1',
      companyId: 'comp-1',
      employeeId: 'other-emp',
      startDate: new Date('2026-12-21T00:00:00.000Z'),
      endDate: new Date('2026-12-21T00:00:00.000Z'),
      status: 'pending',
    });
    await expect(service.cancel(empUser, 'lv-1')).rejects.toThrow(ForbiddenException);

    prisma.leave.findFirst.mockResolvedValueOnce({
      id: 'lv-1',
      companyId: 'comp-1',
      employeeId: 'emp-1',
      startDate: new Date('2026-12-21T00:00:00.000Z'),
      endDate: new Date('2026-12-21T00:00:00.000Z'),
      status: 'pending',
    });
    const cancelled = await service.cancel(empUser, 'lv-1');
    expect(cancelled).toEqual({ already: false, status: 'cancelled' });

    prisma.leave.findFirst.mockResolvedValueOnce({
      id: 'lv-2',
      companyId: 'comp-1',
      employeeId: 'emp-1',
      startDate: new Date('2026-12-22T00:00:00.000Z'),
      endDate: new Date('2026-12-22T00:00:00.000Z'),
      status: 'approved',
      leaveType: 'casual',
    });
    await expect(service.cancel(empUser, 'lv-2')).rejects.toThrow(ConflictException);

    // Once approved, HR cannot flip status to rejected
    prisma.leave.findFirst.mockResolvedValueOnce({
      id: 'lv-2',
      companyId: 'comp-1',
      employeeId: 'emp-1',
      startDate: new Date('2026-12-22T00:00:00.000Z'),
      endDate: new Date('2026-12-22T00:00:00.000Z'),
      status: 'approved',
      leaveType: 'casual',
    });
    await expect(
      service.decide(hrUser, 'lv-2', { status: 'rejected' }),
    ).rejects.toThrow(ConflictException);
  });

  it('computes accurate summary balances per leave type for the year', async () => {
    const year = new Date().getUTCFullYear();
    const { service, prisma } = makeService();
    prisma.companySetting.findUnique.mockResolvedValueOnce({
      value: { casual: 10, sick: 6, earned: 12, other: 4 },
    });
    prisma.leave.findMany.mockResolvedValueOnce([
      {
        leaveType: 'casual',
        startDate: new Date(`${year}-03-02T00:00:00.000Z`),
        endDate: new Date(`${year}-03-03T00:00:00.000Z`),
        isHalfDay: false,
        totalDays: 2,
        status: 'approved',
      },
      {
        leaveType: 'casual',
        startDate: new Date(`${year}-04-01T00:00:00.000Z`),
        endDate: new Date(`${year}-04-01T00:00:00.000Z`),
        isHalfDay: true,
        totalDays: 0.5,
        status: 'pending',
      },
      {
        leaveType: 'unpaid',
        startDate: new Date(`${year}-05-04T00:00:00.000Z`),
        endDate: new Date(`${year}-05-04T00:00:00.000Z`),
        isHalfDay: true,
        totalDays: 0.5,
        status: 'approved',
      },
    ]);

    const summary = await service.getSummary(empUser, String(year));
    const casual = summary.balances.find((b: any) => b.leave_type === 'casual');
    const unpaid = summary.balances.find((b: any) => b.leave_type === 'unpaid');
    expect(casual).toEqual(
      expect.objectContaining({ quota: 10, used: 2, pending: 0.5, remaining: 7.5 }),
    );
    expect(unpaid).toEqual(
      expect.objectContaining({ used: 0.5, unlimited: true, remaining: null }),
    );
  });
});
