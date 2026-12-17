import { AttendanceEngineService } from '../application/services/attendance-engine.service';
import { timeIstString, todayIstString } from '../../../shared/utils/response.util';

describe('AttendanceEngineService', () => {
  let engine: AttendanceEngineService;
  let prisma: any;
  let notifications: any;

  beforeEach(() => {
    prisma = {
      companySetting: { findUnique: jest.fn().mockResolvedValue(null) },
      breakSession: { findMany: jest.fn().mockResolvedValue([]) },
    };
    notifications = {
      notifyEmployee: jest.fn(),
      notifyHr: jest.fn(),
      cleanHrEmployeeMessage: jest.fn().mockResolvedValue(['msg', 'speak']),
    };
    engine = new AttendanceEngineService(prisma, notifications);
  });

  it('computes net working hours and break seconds for a manual attendance snapshot', () => {
    const rec = {
      id: 'att-1',
      employeeId: 'emp-1',
      date: new Date('2026-12-01T00:00:00.000Z'),
      checkIn: '09:00:00',
      checkOut: '18:30:00', // 9h 30m = 34200s
      status: 'present',
      isCheckedOut: true,
      isPaused: false,
      requiredWorkSeconds: 28800, // 8h
      breaks: [
        { break_type: 'lunch', started_at: '13:30:00', ended_at: '14:30:00' }, // 60m = 3600s
      ],
    };

    const live = engine.calcLiveDurations(rec, 'worexa');

    expect(live.total_break_seconds).toBe(3600);
    expect(live.live_productive_working_seconds).toBe(34200); // 9h 30m (includes 1h break)
    expect(live.working_hours).toBe('09:30:00');
    expect(live.overtime_seconds).toBe(5400); // 1h 30m over 8h
    expect(live.overtime_hours).toBe('01:30:00');
  });

  it('calculates ongoing break session deltas while employee is actively on lunch break', () => {
    const oneHourAgo = new Date(Date.now() - 3600 * 1000);
    const tenMinAgo = new Date(Date.now() - 600 * 1000);
    const todayStr = todayIstString(oneHourAgo);
    const rec = {
      id: 'att-2',
      employeeId: 'emp-1',
      date: new Date(`${todayStr}T00:00:00.000Z`),
      checkIn: timeIstString(oneHourAgo),
      checkOut: null,
      status: 'present',
      isCheckedOut: false,
      isPaused: false,
      activeActivityType: 'lunch',
      clockInAt: oneHourAgo,
      lastResumedAt: tenMinAgo,
      accumulatedWorkSeconds: 3000,
      accumulatedMeetingSeconds: 0,
      accumulatedLunchSeconds: 0,
      accumulatedBreakSeconds: 0,
      accumulatedExtendedBreakSeconds: 0,
      wfhWorkingSeconds: 0,
      officeWorkingSeconds: 3000,
      requiredWorkSeconds: 28800,
      breaks: [],
    };

    const live = engine.calcLiveDurations(rec, 'worexa');

    expect(live.live_work_seconds).toBe(3000);
    expect(live.live_lunch_seconds).toBeGreaterThanOrEqual(598);
    expect(live.live_lunch_seconds).toBeLessThanOrEqual(605);
    expect(live.live_productive_working_seconds).toBeGreaterThanOrEqual(3598);
    expect(live.live_productive_working_seconds).toBeLessThanOrEqual(3605);
  });

  it('formats attendance records cleanly preserving boolean flags and live counters', () => {
    const rec = {
      id: 'att-3',
      employeeId: 'emp-2',
      date: new Date('2026-12-01T00:00:00.000Z'),
      checkIn: '09:15:00',
      checkOut: '18:00:00',
      status: 'present',
      mode: 'wfh',
      workMode: 'wfh',
      isCheckedIn: true,
      isCheckedOut: true,
      isPaused: false,
      accumulatedWorkSeconds: 31500, // 8h 45m
      accumulatedMeetingSeconds: 0,
      accumulatedLunchSeconds: 0,
      accumulatedBreakSeconds: 0,
      accumulatedExtendedBreakSeconds: 0,
      requiredWorkSeconds: 28800,
      breaks: [],
      createdAt: new Date('2026-12-01T03:45:00.000Z'),
    };

    const formatted = engine.formatAttendanceRecord(rec, 'worexa');

    expect(formatted.id).toBe('att-3');
    expect(formatted.mode).toBe('wfh');
    expect(formatted.is_checked_out).toBe(true);
    expect(formatted.working_hours).toBe('08:45:00');
  });

  it('automatically ends expired lunch/tea break sessions at expectedEndAt and resumes work timer', async () => {
    jest.useFakeTimers();
    // 14:30:05 IST (5 seconds after lunch break ended at 14:30:00 IST)
    const nowInstant = new Date('2026-12-14T09:00:05.000Z');
    const lunchStart = new Date('2026-12-14T08:00:00.000Z'); // 13:30:00 IST
    const lunchEnd = new Date('2026-12-14T09:00:00.000Z'); // 14:30:00 IST
    jest.setSystemTime(nowInstant);

    const activeRec = {
      id: 'att-lunch',
      employeeId: 'emp-1',
      date: new Date('2026-12-14T00:00:00.000Z'),
      checkIn: '09:00:00',
      checkOut: null,
      isCheckedOut: false,
      isPaused: false,
      hrTimerPaused: false,
      hrForceStopped: false,
      activeActivityType: 'lunch',
      breakStartTime: '13:30:00',
      clockInAt: new Date('2026-12-14T03:30:00.000Z'),
      lastResumedAt: lunchStart,
      accumulatedWorkSeconds: 16200, // 09:00 -> 13:30 (4.5h)
      accumulatedMeetingSeconds: 0,
      accumulatedLunchSeconds: 0,
      accumulatedBreakSeconds: 0,
      accumulatedExtendedBreakSeconds: 0,
      wfhWorkingSeconds: 0,
      officeWorkingSeconds: 16200,
      requiredWorkSeconds: 28800,
    };

    const completedRec = {
      ...activeRec,
      activeActivityType: 'working',
      breakStartTime: null,
      lastResumedAt: lunchEnd,
      accumulatedLunchSeconds: 3600,
    };

    prisma.breakSession = {
      findFirst: jest
        .fn()
        .mockResolvedValueOnce({
          id: 'bs-lunch-1',
          breakType: 'lunch',
          startedAt: lunchStart,
          expectedEndAt: lunchEnd,
          status: 'active',
        })
        .mockResolvedValueOnce({ id: 'bs-lunch-1' }), // lunch window already exists
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    };
    prisma.attendanceRecord = {
      update: jest.fn().mockResolvedValue(completedRec),
    };
    notifications.notifyEmployee = jest.fn().mockResolvedValue(undefined);

    try {
      const result = await engine.syncAutoBreaksForEmployee('comp-1', 'worexa', 'emp-1', activeRec);

      expect(prisma.breakSession.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ id: 'bs-lunch-1' }),
          data: expect.objectContaining({ status: 'completed', endedAt: lunchEnd }),
        }),
      );
      expect(prisma.attendanceRecord.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'att-lunch' },
          data: expect.objectContaining({
            activeActivityType: 'working',
            breakStartTime: null,
            lastResumedAt: lunchEnd,
            accumulatedLunchSeconds: 3600,
          }),
        }),
      );
      expect(notifications.notifyEmployee).toHaveBeenCalledWith(
        'comp-1',
        'emp-1',
        'Break Ended',
        expect.stringContaining('resumed automatically'),
        'success',
        expect.objectContaining({ eventType: 'break.ended' }),
      );
      expect(result?.activeActivityType).toBe('working');
    } finally {
      jest.useRealTimers();
    }
  });

  it('coordinates scheduledMaintenance across workers via Postgres advisory lock when Redis is offline and via Redis lock when online', async () => {
    const closeSpy = jest
      .spyOn(engine, 'closeAllOpenSessions')
      .mockResolvedValue(undefined as any);

    prisma.company = {
      findMany: jest.fn().mockResolvedValue([{ id: 'comp-1', slug: 'worexa' }]),
    };

    // Case 1: Postgres advisory lock NOT acquired (held by sibling worker) -> skips sweep
    prisma.$transaction = jest.fn(async (cb: any) =>
      cb({ $queryRaw: jest.fn().mockResolvedValue([{ acquired: false }]) }),
    );
    await engine.runScheduledMaintenance();
    expect(closeSpy).not.toHaveBeenCalled();

    // Case 2: Postgres advisory lock acquired -> executes sweep once
    prisma.$transaction = jest.fn(async (cb: any) =>
      cb({ $queryRaw: jest.fn().mockResolvedValue([{ acquired: true }]) }),
    );
    await engine.runScheduledMaintenance();
    expect(closeSpy).toHaveBeenCalledTimes(1);

    // Case 3: Redis distributed lock held by another worker -> skips sweep without DB tx
    closeSpy.mockClear();
    prisma.$transaction.mockClear();
    const mockRedis: any = {
      acquireDistributedLock: jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce('tok-1'),
      releaseDistributedLock: jest.fn().mockResolvedValue(undefined),
    };
    const redisEngine = new AttendanceEngineService(prisma, notifications, undefined, mockRedis);
    const redisCloseSpy = jest
      .spyOn(redisEngine, 'closeAllOpenSessions')
      .mockResolvedValue(undefined as any);

    await redisEngine.runScheduledMaintenance();
    expect(redisCloseSpy).not.toHaveBeenCalled();

    await redisEngine.runScheduledMaintenance();
    expect(redisCloseSpy).toHaveBeenCalledTimes(1);
    expect(mockRedis.releaseDistributedLock).toHaveBeenCalledWith(
      'lock:attendance:maintenance',
      'tok-1',
    );
  });
});
