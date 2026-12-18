import {
  computeLiveWorkingDurations,
  estimateIndividualCheckoutUnlockMs,
} from '../algorithms/working-hours.calculator';

describe('working-hours.calculator', () => {
  it('calculates net working hours with manual break windows and WFH mode', () => {
    const checkInMs = new Date('2026-12-01T09:00:00+05:30').getTime();
    const checkOutMs = new Date('2026-12-01T18:30:00+05:30').getTime();

    const out = computeLiveWorkingDurations({
      dateStr: '2026-12-01',
      checkIn: '09:00:00',
      checkOut: '18:30:00',
      checkInIstMs: checkInMs,
      checkOutIstMs: checkOutMs,
      workMode: 'wfh',
      companySlug: 'worexa',
      breaks: [
        { break_type: 'lunch', started_at: '13:30:00', ended_at: '14:30:00' },
        { break_type: 'evening', started_at: '16:30:00', ended_at: '16:45:00' },
      ],
    });

    expect(out.total_break_seconds).toBe(4500);
    expect(out.live_lunch_seconds).toBe(3600);
    expect(out.live_productive_working_seconds).toBe(30600); // 9h30m - 1h lunch (15m evening included)
    expect(out.live_wfh_working_seconds).toBe(30600);
    expect(out.live_office_working_seconds).toBe(0);
    expect(out.working_hours).toBe('08:30:00');
  });

  it('ignores Auto-Paused System Sleep pause state when calculating live durations', () => {
    const checkInMs = 1_700_000_000_000;
    const nowMs = checkInMs + 3600 * 1000;
    const out = computeLiveWorkingDurations({
      dateStr: '2026-12-03',
      checkIn: '09:00:00',
      checkInIstMs: checkInMs,
      clockInAtMs: checkInMs,
      lastResumedAtMs: checkInMs,
      isPaused: true,
      pauseReason: 'Auto-Paused: System Sleep / Inactivity',
      activeActivityType: 'working',
      companySlug: 'worexa',
      nowMs,
    });

    expect(out.live_work_seconds).toBe(3600);
  });

  it('estimates individual 8-hour checkout unlock timestamp skipping upcoming break windows', () => {
    const lunch = {
      startMs: new Date('2026-12-14T13:30:00+05:30').getTime(),
      endMs: new Date('2026-12-14T14:30:00+05:30').getTime(),
    };
    const tea = {
      startMs: new Date('2026-12-14T16:30:00+05:30').getTime(),
      endMs: new Date('2026-12-14T17:00:00+05:30').getTime(),
    };

    // Employee A arrives at 09:00 AM -> 8h work + 60m lunch + 30m tea = 18:30:00 IST
    const morningStart = new Date('2026-12-14T09:00:00+05:30').getTime();
    const estA = estimateIndividualCheckoutUnlockMs({
      nowMs: morningStart,
      productiveSeconds: 0,
      requiredWorkSeconds: 28800,
      scheduledBreakWindows: [lunch, tea],
    });
    expect(estA.eligible).toBe(false);
    expect(estA.remaining_work_seconds).toBe(28800);
    expect(estA.estimated_unlock_ms).toBe(new Date('2026-12-14T18:30:00+05:30').getTime());

    // Employee B approved at 15:00 PM -> skips past lunch, includes 30m tea = 23:30:00 IST
    const afternoonStart = new Date('2026-12-14T15:00:00+05:30').getTime();
    const estB = estimateIndividualCheckoutUnlockMs({
      nowMs: afternoonStart,
      productiveSeconds: 0,
      requiredWorkSeconds: 28800,
      scheduledBreakWindows: [lunch, tea],
    });
    expect(estB.eligible).toBe(false);
    expect(estB.estimated_unlock_ms).toBe(new Date('2026-12-14T23:30:00+05:30').getTime());

    // Completed 8h quota unlocks immediately
    const estDone = estimateIndividualCheckoutUnlockMs({
      nowMs: afternoonStart,
      productiveSeconds: 28800,
      requiredWorkSeconds: 28800,
      scheduledBreakWindows: [lunch, tea],
    });
    expect(estDone.eligible).toBe(true);
    expect(estDone.remaining_work_seconds).toBe(0);
  });

  it('respects hr_productive_override without re-adding check-in wall-clock gap seconds', () => {
    const checkInMs = new Date('2026-12-17T09:50:00+05:30').getTime();
    const nowMs = new Date('2026-12-17T18:30:00+05:30').getTime(); // 8h 40m after check-in

    const out = computeLiveWorkingDurations({
      dateStr: '2026-12-17',
      checkIn: '09:50:00',
      checkInIstMs: checkInMs,
      clockInAtMs: checkInMs,
      lastResumedAtMs: nowMs,
      activeActivityType: 'working',
      accumulatedWorkSeconds: 28800,
      requiredWorkSeconds: 28800,
      source: 'hr_productive_override',
      companySlug: 'worexa',
      nowMs,
    });

    expect(out.live_productive_working_seconds).toBe(28800);
    expect(out.working_hours).toBe('08:00:00');
  });
});
