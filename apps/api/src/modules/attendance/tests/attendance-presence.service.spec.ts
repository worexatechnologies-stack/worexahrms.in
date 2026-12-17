import { AttendancePresenceService } from '../application/services/attendance-presence.service';
import { AttendanceEngineService } from '../application/services/attendance-engine.service';
import { todayIstString } from '../../../shared/utils/response.util';

describe('AttendancePresenceService', () => {
  let service: AttendancePresenceService;
  let engine: AttendanceEngineService;
  let prisma: any;
  let notifications: any;
  let audit: any;
  let redis: any;

  const empUser: any = {
    id: 'emp-1',
    role: 'employee',
    companyId: 'comp-1',
    companySlug: 'worexa',
    name: 'Rahul Sharma',
  };

  const hrUser: any = {
    id: 'hr-1',
    role: 'hr',
    companyId: 'comp-1',
    companySlug: 'worexa',
    name: 'HR Admin',
  };

  beforeEach(() => {
    const today = todayIstString();
    const activeRecord = {
      id: 'att-1',
      companyId: 'comp-1',
      employeeId: 'emp-1',
      date: new Date(`${today}T00:00:00.000Z`),
      checkIn: '09:00:00',
      checkOut: null,
      isCheckedIn: true,
      isCheckedOut: false,
      isPaused: false,
      hrTimerPaused: false,
      pausedBy: null,
      pauseReason: null,
      activeActivityType: 'working',
      workMode: 'office',
      mode: 'office',
      clockInAt: new Date(Date.now() - 3600_000),
      lastResumedAt: new Date(Date.now() - 1800_000),
      accumulatedWorkSeconds: 1800,
      accumulatedMeetingSeconds: 0,
      accumulatedLunchSeconds: 0,
      accumulatedBreakSeconds: 0,
      accumulatedExtendedBreakSeconds: 0,
      wfhWorkingSeconds: 0,
      officeWorkingSeconds: 1800,
      presencePauseSeconds: 0,
      totalBreakSeconds: 0,
      requiredWorkSeconds: 28800,
      createdAt: new Date(),
    };

    prisma = {
      companySetting: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue({}),
      },
      breakSession: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      employee: {
        findFirst: jest.fn().mockResolvedValue({ id: 'emp-1', name: 'Rahul Sharma', status: 'active' }),
        update: jest.fn().mockResolvedValue({}),
      },
      attendanceRecord: {
        findFirst: jest.fn().mockResolvedValue(activeRecord),
        findUnique: jest.fn().mockResolvedValue(activeRecord),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        update: jest.fn().mockResolvedValue(activeRecord),
      },
      $transaction: jest.fn(async (arg: any) => {
        if (typeof arg === 'function') {
          return arg(prisma);
        }
        return Promise.all(arg);
      }),
    };

    notifications = {
      notifyEmployee: jest.fn().mockResolvedValue(undefined),
      notifyHr: jest.fn().mockResolvedValue(undefined),
      cleanHrEmployeeMessage: jest.fn(async (_c: string, _e: string, action: string) => [
        `Rahul Sharma ${action}.`,
        `Rahul Sharma ${action}.`,
      ]),
    };

    audit = {
      log: jest.fn().mockResolvedValue(undefined),
    };

    redis = {
      invalidateCompanyDashboard: jest.fn().mockResolvedValue(undefined),
    };

    engine = new AttendanceEngineService(prisma, notifications);
    service = new AttendancePresenceService(prisma, engine, notifications, audit, redis);
  });

  it('notifies HR and pauses timer atomically on presencePause when enabled', async () => {
    const res = await service.presencePause(empUser);

    expect(res.data).toMatchObject({ is_paused: true });
    expect(notifications.notifyHr).toHaveBeenCalledWith(
      'comp-1',
      'Work Timer Auto-Paused',
      expect.stringContaining('Rahul Sharma'),
      'warning',
      expect.objectContaining({
        eventType: 'presence_timer_paused',
        sourceEmployeeId: 'emp-1',
      }),
    );
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'attendance.presence_pause' }),
    );
  });

  it('skips presencePause when global auto_presence_pause_enabled is turned off by HR', async () => {
    prisma.companySetting.findUnique.mockResolvedValue({
      value: { auto_presence_pause_enabled: false },
    });

    const res = await service.presencePause(empUser);

    expect(res.data).toMatchObject({ is_paused: false, skipped: true, reason: 'disabled_by_policy' });
    expect(prisma.attendanceRecord.updateMany).not.toHaveBeenCalled();
    expect(notifications.notifyHr).not.toHaveBeenCalled();
  });

  it('skips presencePause when HR has overridden auto-pause for that employee today', async () => {
    const today = todayIstString();
    prisma.companySetting.findUnique.mockImplementation(async ({ where }: any) => {
      if (where?.companyId_key?.key === 'auto_pause_overrides') {
        return {
          value: {
            'emp-1': { date: today, by: 'hr-1', by_name: 'HR Admin', reason: 'Allowed', at: today },
          },
        };
      }
      return null;
    });

    const res = await service.presencePause(empUser);

    expect(res.data).toMatchObject({ is_paused: false, skipped: true, auto_pause_overridden: true });
    expect(prisma.attendanceRecord.updateMany).not.toHaveBeenCalled();
  });

  it('hrSetAutoPauseOverride exempts employee and auto-resumes an active system pause', async () => {
    prisma.attendanceRecord.findFirst.mockResolvedValue({
      id: 'att-1',
      companyId: 'comp-1',
      employeeId: 'emp-1',
      checkOut: null,
      isCheckedOut: false,
      isPaused: true,
      pausedBy: 'system',
      pauseReason: 'Presence Paused: HRMS tab closed or screen locked',
      pausedAt: new Date(Date.now() - 120_000),
      totalBreakSeconds: 0,
      accumulatedBreakSeconds: 0,
      presencePauseSeconds: 0,
      presenceResumeActivityType: 'working',
    });

    const res = await service.hrSetAutoPauseOverride(hrUser, 'emp-1', true, 'Exempt for client call');

    expect(res.exempt).toBe(true);
    expect(res.auto_resumed).toBe(true);
    expect(prisma.companySetting.upsert).toHaveBeenCalled();
    expect(notifications.notifyEmployee).toHaveBeenCalledWith(
      'comp-1',
      'emp-1',
      'Auto-Pause Overridden by HR',
      expect.any(String),
      'success',
    );
  });

  it('notifies HR when employee returns and presenceResume executes', async () => {
    prisma.attendanceRecord.findFirst.mockResolvedValue({
      id: 'att-1',
      companyId: 'comp-1',
      employeeId: 'emp-1',
      checkOut: null,
      isCheckedOut: false,
      isPaused: true,
      pausedBy: 'system',
      pauseReason: 'Presence Paused: HRMS tab closed or screen locked',
      pausedAt: new Date(Date.now() - 180_000),
      totalBreakSeconds: 0,
      accumulatedBreakSeconds: 0,
      presencePauseSeconds: 0,
      presenceResumeActivityType: 'working',
    });

    const res = await service.presenceResume(empUser);

    expect(res.is_paused).toBe(false);
    expect(notifications.notifyHr).toHaveBeenCalledWith(
      'comp-1',
      'Work Timer Auto-Resumed',
      expect.stringContaining('Rahul Sharma'),
      'info',
      expect.objectContaining({
        eventType: 'presence_timer_resumed',
        sourceEmployeeId: 'emp-1',
      }),
    );
  });
});
