import { AttendanceBreaksService } from '../application/services/attendance-breaks.service';
import { AttendanceEngineService } from '../application/services/attendance-engine.service';

describe('AttendanceBreaksService Approvals & Sync', () => {
  let service: AttendanceBreaksService;
  let engine: AttendanceEngineService;
  let prisma: any;
  let notifications: any;
  let audit: any;
  let redis: any;

  const hrUser: any = {
    id: 'hr-1',
    role: 'hr',
    companyId: 'comp-1',
    companySlug: 'worexa',
    name: 'HR Admin',
  };

  beforeEach(() => {
    prisma = {
      companySetting: { findUnique: jest.fn().mockResolvedValue(null) },
      breakSession: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
        updateMany: jest.fn(),
        update: jest.fn(),
      },
      notification: {
        findFirst: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      employee: {
        findFirst: jest.fn().mockResolvedValue({ id: 'emp-1', name: 'Alice', status: 'active' }),
        update: jest.fn().mockResolvedValue({}),
      },
      wfhRequest: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      attendanceRecord: {
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
        upsert: jest.fn(),
      },
      breakRequest: {
        findFirst: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      $transaction: jest.fn(async (arg: any) => {
        if (typeof arg === 'function') return arg(prisma);
        return Promise.all(arg);
      }),
    };

    notifications = {
      notifyEmployee: jest.fn().mockResolvedValue(undefined),
      notifyHr: jest.fn().mockResolvedValue(undefined),
      cleanHrEmployeeMessage: jest.fn(async (_c: string, _e: string, msg: string) => [msg, msg]),
    };

    audit = { log: jest.fn().mockResolvedValue(undefined) };
    redis = {
      delByPrefix: jest.fn().mockResolvedValue(undefined),
      invalidateCompanyDashboard: jest.fn().mockResolvedValue(undefined),
    };

    engine = new AttendanceEngineService(prisma, notifications);
    service = new AttendanceBreaksService(prisma, engine, notifications, audit, redis);
  });

  it('syncs sibling HR late check-in notifications, logs audit, and invalidates caches on approve', async () => {
    prisma.notification.findFirst.mockResolvedValue({
      id: 'notif-hr1',
      companyId: 'comp-1',
      role: 'hr',
      title: 'Late Check-In Approval',
      sourceEmployeeId: 'emp-1',
      message: 'Alice checked in late at 10:15 AM.',
      metadata: { check_in_date: '2026-12-08', check_in_time: '10:15:00' },
    });

    const res = await service.decideLateCheckin(hrUser, 'notif-hr1', true);

    expect(res).toEqual({ employee_id: 'emp-1', date: '2026-12-08', check_in: '10:15:00' });
    expect(prisma.notification.updateMany).toHaveBeenCalledTimes(2);
    expect(prisma.notification.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          companyId: 'comp-1',
          role: 'hr',
          sourceEmployeeId: 'emp-1',
          id: { not: 'notif-hr1' },
        }),
        data: expect.objectContaining({ isRead: true }),
      }),
    );
    expect(redis.delByPrefix).toHaveBeenCalledWith('notif:sum:comp-1:hr:');
    expect(redis.invalidateCompanyDashboard).toHaveBeenCalledWith('comp-1');
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'attendance.late_checkin_approved' }),
    );
  });

  it('invalidates company dashboard and logs audit when rejecting a break request', async () => {
    prisma.breakRequest.findFirst.mockResolvedValue({
      id: 'brk-1',
      companyId: 'comp-1',
      employeeId: 'emp-1',
      requestType: 'manual',
      date: new Date('2026-12-08T00:00:00.000Z'),
      status: 'pending',
    });

    await service.rejectBreak(hrUser, 'brk-1');

    expect(notifications.notifyEmployee).toHaveBeenCalledWith(
      'comp-1',
      'emp-1',
      'Break Rejected',
      expect.any(String),
      'error',
    );
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'attendance.break_rejected', entityId: 'brk-1' }),
    );
    expect(redis.invalidateCompanyDashboard).toHaveBeenCalledWith('comp-1');
  });

  it('emits meeting_request.created and invalidates company dashboard on meeting & checkout-undo requests', async () => {
    const empUser: any = { id: 'emp-1', role: 'employee', companyId: 'comp-1', name: 'Alice' };
    prisma.$executeRaw = jest.fn().mockResolvedValue(1);
    prisma.attendanceRecord.findFirst.mockResolvedValue({
      id: 'att-1',
      checkOut: null,
      breakStartTime: null,
    });
    prisma.breakRequest.findFirst.mockResolvedValue(null);
    prisma.breakRequest.create = jest.fn().mockResolvedValue({ id: 'mreq-1' });

    await service.requestMeeting(empUser);

    expect(notifications.notifyHr).toHaveBeenCalledWith(
      'comp-1',
      'Meeting Request',
      expect.any(String),
      'info',
      expect.objectContaining({
        eventId: 'meeting_request:mreq-1:created',
        eventType: 'meeting_request.created',
        sourceEmployeeId: 'emp-1',
        sourceRequestId: 'mreq-1',
      }),
    );
    expect(redis.invalidateCompanyDashboard).toHaveBeenCalledWith('comp-1');

    redis.invalidateCompanyDashboard.mockClear();
    prisma.attendanceRecord.findFirst.mockResolvedValue({
      id: 'att-1',
      checkOut: '18:30:00',
      hrForceStopped: false,
    });
    prisma.breakRequest.create = jest.fn().mockResolvedValue({ id: 'ureq-1' });

    await service.requestCheckoutUndo(empUser);

    expect(notifications.notifyHr).toHaveBeenCalledWith(
      'comp-1',
      'Check-Out Undo Request',
      expect.any(String),
      'warning',
      expect.objectContaining({
        eventId: 'checkout_undo_request:ureq-1:created',
        eventType: 'checkout_undo_request.created',
      }),
    );
    expect(redis.invalidateCompanyDashboard).toHaveBeenCalledWith('comp-1');
  });

  it('starts today clock-in timing strictly at HR approval timestamp rather than request timestamp', async () => {
    jest.useFakeTimers();
    // Request created at 14:53:08 IST, HR approves at 15:00:12 IST (09:30:12 UTC) on 2026-12-14
    const approvalInstant = new Date('2026-12-14T09:30:12.000Z');
    jest.setSystemTime(approvalInstant);

    prisma.notification.findFirst.mockResolvedValue({
      id: 'notif-today',
      companyId: 'comp-1',
      role: 'hr',
      title: 'Late Check-In Approval',
      sourceEmployeeId: 'emp-1',
      message: 'Alice has requested late check-in approval (Request 1/3).',
      metadata: {
        check_in_date: '2026-12-14',
        check_in_time: '14:53:08',
        lat: 12.9264,
        lng: 77.551,
        device: 'Mac device',
      },
    });
    prisma.attendanceRecord.findFirst.mockResolvedValue(null);

    try {
      const res = await service.decideLateCheckin(hrUser, 'notif-today', true);

      expect(res).toEqual({ employee_id: 'emp-1', date: '2026-12-14', check_in: '15:00:12' });
      expect(prisma.attendanceRecord.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({
            checkIn: '15:00:12',
            clockInAt: approvalInstant,
            lastResumedAt: approvalInstant,
            isCheckedIn: true,
            isCheckedOut: false,
            activeActivityType: 'working',
            accumulatedWorkSeconds: 0,
          }),
        }),
      );
      expect(prisma.employee.update).toHaveBeenCalledWith({
        where: { id: 'emp-1' },
        data: { status: 'active' },
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it('handles Early Check-Out request creation, HR approval (check-out), and HR rejection', async () => {
    jest.useFakeTimers();
    // 13:00:00 IST on 2026-12-14 (4 hours after 09:00 check-in; before 13:30 lunch)
    const nowInstant = new Date('2026-12-14T07:30:00.000Z');
    const checkInInstant = new Date('2026-12-14T03:30:00.000Z'); // 09:00:00 IST
    jest.setSystemTime(nowInstant);

    const empUser: any = {
      id: 'emp-1',
      role: 'employee',
      companyId: 'comp-1',
      companySlug: 'worexa',
      name: 'Alice',
    };
    const openAttRec = {
      id: 'att-early-1',
      companyId: 'comp-1',
      employeeId: 'emp-1',
      date: new Date('2026-12-14T00:00:00.000Z'),
      checkIn: '09:00:00',
      checkOut: null,
      isCheckedOut: false,
      hrForceStopped: false,
      hrTimerPaused: false,
      isPaused: false,
      activeActivityType: 'working',
      workMode: 'office',
      clockInAt: checkInInstant,
      lastResumedAt: checkInInstant,
      accumulatedWorkSeconds: 0,
      accumulatedMeetingSeconds: 0,
      accumulatedLunchSeconds: 0,
      accumulatedBreakSeconds: 0,
      accumulatedExtendedBreakSeconds: 0,
      requiredWorkSeconds: 28800,
    };

    prisma.$executeRaw = jest.fn().mockResolvedValue(1);
    prisma.attendanceRecord.findFirst.mockResolvedValue(openAttRec);
    prisma.breakRequest.findFirst.mockResolvedValue(null);
    prisma.breakRequest.create = jest.fn().mockResolvedValue({ id: 'ec-req-1' });

    try {
      const created = await service.requestEarlyCheckout(empUser, {
        reason: 'Medical appointment at 1:30 PM',
      });

      expect(created).toEqual({
        pending_approval: true,
        request_id: 'ec-req-1',
        worked_hours: '04:00:00',
      });
      expect(notifications.notifyHr).toHaveBeenCalledWith(
        'comp-1',
        'Early Check-Out Approval',
        expect.any(String),
        'warning',
        expect.objectContaining({
          eventId: 'early_checkout_request:ec-req-1:created',
          eventType: 'early_checkout_request.created',
          worked_hours: '04:00:00',
        }),
      );
      expect(redis.invalidateCompanyDashboard).toHaveBeenCalledWith('comp-1');

      // HR approves Early Check-Out
      prisma.breakRequest.findFirst.mockResolvedValue({
        id: 'ec-req-1',
        companyId: 'comp-1',
        employeeId: 'emp-1',
        date: new Date('2026-12-14T00:00:00.000Z'),
        requestType: 'early_checkout',
        reason: 'Medical appointment at 1:30 PM',
        status: 'pending',
      });
      redis.invalidateCompanyDashboard.mockClear();

      const approveMsg = await service.approveBreak(hrUser, { request_id: 'ec-req-1' });

      expect(approveMsg).toBe('Early check-out request approved.');
      expect(prisma.attendanceRecord.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'att-early-1' },
          data: expect.objectContaining({
            checkOut: '13:00:00',
            isCheckedOut: true,
            status: 'early_checkout',
            workedSeconds: 14400,
            workingHours: '04:00:00',
          }),
        }),
      );
      expect(notifications.notifyEmployee).toHaveBeenCalledWith(
        'comp-1',
        'emp-1',
        'Early Check-Out Approved',
        expect.stringContaining('13:00:00 IST'),
        'success',
        expect.objectContaining({ eventType: 'early_checkout_request.approved' }),
      );
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'attendance.early_checkout_approved' }),
      );
      expect(redis.invalidateCompanyDashboard).toHaveBeenCalledWith('comp-1');

      // HR rejects Early Check-Out
      await service.rejectBreak(hrUser, 'ec-req-1');
      expect(notifications.notifyEmployee).toHaveBeenCalledWith(
        'comp-1',
        'emp-1',
        'Early Check-Out Rejected',
        expect.any(String),
        'error',
        expect.objectContaining({ eventType: 'early_checkout_request.rejected' }),
      );
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'attendance.early_checkout_rejected' }),
      );
    } finally {
      jest.useRealTimers();
    }
  });

  it('resets clock-in approval tokens company-wide and invalidates caches', async () => {
    prisma.notification.deleteMany.mockResolvedValue({ count: 14 });

    const res = await service.resetLateCheckinTokens(hrUser);

    expect(res).toEqual({
      reset_count: 14,
      scope: 'all',
      employee_id: null,
    });
    expect(prisma.notification.deleteMany).toHaveBeenCalledWith({
      where: {
        companyId: 'comp-1',
        eventType: {
          in: [
            'attendance_approval.created',
            'late_checkin_approval',
            'attendance_approval.approved',
            'attendance_approval.rejected',
          ],
        },
      },
    });
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        companyId: 'comp-1',
        actorId: 'hr-1',
        action: 'attendance.late_checkin_tokens_reset',
        entityType: 'company',
        entityId: 'comp-1',
        details: { scope: 'all', employee_id: null, deleted_notifications: 14 },
      }),
    );
    expect(redis.delByPrefix).toHaveBeenCalledWith('notif:sum:comp-1:');
    expect(redis.invalidateCompanyDashboard).toHaveBeenCalledWith('comp-1');
  });

  it('resets clock-in approval tokens for a specific employee and rejects unknown employees', async () => {
    prisma.employee.findFirst.mockResolvedValueOnce({ id: 'emp-uuid-9' });
    prisma.notification.deleteMany.mockResolvedValueOnce({ count: 3 });

    const res = await service.resetLateCheckinTokens(hrUser, 'EMP009');

    expect(res).toEqual({
      reset_count: 3,
      scope: 'employee',
      employee_id: 'emp-uuid-9',
    });
    expect(prisma.notification.deleteMany).toHaveBeenCalledWith({
      where: {
        companyId: 'comp-1',
        eventType: {
          in: [
            'attendance_approval.created',
            'late_checkin_approval',
            'attendance_approval.approved',
            'attendance_approval.rejected',
          ],
        },
        OR: [
          { sourceEmployeeId: 'emp-uuid-9' },
          { userId: 'emp-uuid-9' },
          { recipientId: 'emp-uuid-9' },
        ],
      },
    });
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'attendance.late_checkin_tokens_reset',
        entityType: 'employee',
        entityId: 'emp-uuid-9',
      }),
    );

    prisma.employee.findFirst.mockResolvedValueOnce(null);
    await expect(service.resetLateCheckinTokens(hrUser, 'UNKNOWN')).rejects.toThrow(
      'Employee not found.',
    );
  });

  it('ends an active break session on time, sets netWorkingHours, and notifies employee', async () => {
    jest.useFakeTimers();
    const nowInstant = new Date('2026-12-17T08:30:00.000Z'); // 14:00:00 IST
    const lunchStart = new Date('2026-12-17T08:00:00.000Z'); // 13:30:00 IST
    const lunchEnd = new Date('2026-12-17T09:00:00.000Z'); // 14:30:00 IST
    jest.setSystemTime(nowInstant);

    const empUser: any = {
      id: 'emp-1',
      role: 'employee',
      companyId: 'comp-1',
      companySlug: 'worexa',
      name: 'Alice',
    };
    const activeRec = {
      id: 'att-brk-1',
      companyId: 'comp-1',
      employeeId: 'emp-1',
      date: new Date('2026-12-17T00:00:00.000Z'),
      checkIn: '09:00:00',
      checkOut: null,
      isCheckedOut: false,
      hrTimerPaused: false,
      isPaused: false,
      activeActivityType: 'lunch',
      breakStartTime: '13:30:00',
      workMode: 'office',
      clockInAt: new Date('2026-12-17T03:30:00.000Z'),
      lastResumedAt: lunchStart,
      accumulatedWorkSeconds: 16200,
      accumulatedMeetingSeconds: 0,
      accumulatedLunchSeconds: 0,
      accumulatedBreakSeconds: 0,
      accumulatedExtendedBreakSeconds: 0,
      officeWorkingSeconds: 16200,
      wfhWorkingSeconds: 0,
      requiredWorkSeconds: 28800,
    };

    try {
      prisma.$executeRaw = jest.fn().mockResolvedValue(1);
      prisma.attendanceRecord.findFirst.mockResolvedValue(activeRec);
      prisma.breakSession.findFirst.mockResolvedValue({
        id: 'bs-active-1',
        companyId: 'comp-1',
        employeeId: 'emp-1',
        attendanceId: 'att-brk-1',
        breakType: 'lunch',
        startedAt: lunchStart,
        expectedEndAt: lunchEnd,
        status: 'active',
      });
      prisma.breakSession.updateMany.mockResolvedValue({ count: 1 });

      const res = await service.endBreak(empUser);

      expect(res.message).toBe('Break ended successfully.');
      expect(prisma.breakSession.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'bs-active-1', companyId: 'comp-1', status: { in: ['active', 'extended'] } },
          data: expect.objectContaining({ status: 'completed', lateReturnMinutes: 0 }),
        }),
      );
      expect(prisma.attendanceRecord.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'att-brk-1' },
          data: expect.objectContaining({
            activeActivityType: 'working',
            breakStartTime: null,
            netWorkingHours: '05:00:00',
            workingHours: '05:00:00',
            workedSeconds: 18000,
          }),
        }),
      );
      expect(notifications.notifyEmployee).toHaveBeenCalledWith(
        'comp-1',
        'emp-1',
        'Break Ended',
        'Your break has ended.',
        'success',
      );
      expect(redis.invalidateCompanyDashboard).toHaveBeenCalledWith('comp-1');
    } finally {
      jest.useRealTimers();
    }
  });

  it('ends a legacy break state without an open BreakSession row and records a completed session', async () => {
    jest.useFakeTimers();
    const nowInstant = new Date('2026-12-17T08:20:00.000Z'); // 13:50:00 IST
    jest.setSystemTime(nowInstant);

    const empUser: any = {
      id: 'emp-2',
      role: 'employee',
      companyId: 'comp-1',
      companySlug: 'worexa',
      name: 'Bob',
    };
    const legacyBreakRec = {
      id: 'att-brk-2',
      companyId: 'comp-1',
      employeeId: 'emp-2',
      date: new Date('2026-12-17T00:00:00.000Z'),
      checkIn: '09:00:00',
      checkOut: null,
      isCheckedOut: false,
      hrTimerPaused: false,
      isPaused: false,
      activeActivityType: 'lunch',
      breakStartTime: '13:30:00',
      workMode: 'office',
      clockInAt: new Date('2026-12-17T03:30:00.000Z'),
      lastResumedAt: new Date('2026-12-17T08:00:00.000Z'),
      accumulatedWorkSeconds: 16200,
      accumulatedMeetingSeconds: 0,
      accumulatedLunchSeconds: 0,
      accumulatedBreakSeconds: 0,
      accumulatedExtendedBreakSeconds: 0,
      officeWorkingSeconds: 16200,
      wfhWorkingSeconds: 0,
      requiredWorkSeconds: 28800,
    };

    try {
      prisma.$executeRaw = jest.fn().mockResolvedValue(1);
      prisma.attendanceRecord.findFirst.mockResolvedValue(legacyBreakRec);
      prisma.breakSession.findFirst.mockResolvedValue(null);
      prisma.breakSession.create = jest.fn().mockResolvedValue({ id: 'bs-legacy-closed' });

      const res = await service.endBreak(empUser);

      expect(res.message).toBe('Break ended successfully.');
      expect(prisma.breakSession.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            attendanceId: 'att-brk-2',
            breakType: 'lunch',
            status: 'completed',
            source: 'employee_end_break',
          }),
        }),
      );
      expect(prisma.attendanceRecord.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'att-brk-2' },
          data: expect.objectContaining({
            activeActivityType: 'working',
            breakStartTime: null,
          }),
        }),
      );
    } finally {
      jest.useRealTimers();
    }
  });
});
