import {
  computeAttendanceRate,
  getOffDayLabel,
  isScheduledOffDay,
} from '../algorithms/attendance-summary.algorithm';

describe('attendance-summary.algorithm', () => {
  it('enforces Worexa 1st, 2nd, and 5th Saturday week-offs + Sundays + holidays', () => {
    const holidays = new Set<string>(['2026-12-25']);
    const holidayMap = new Map<string, string>([['2026-12-25', 'Christmas']]);

    // Dec 5, 2026 = 1st Saturday -> off
    expect(isScheduledOffDay('2026-12-05', holidays, false)).toBe(true);
    expect(getOffDayLabel('2026-12-05', holidayMap, false)).toContain('1st Saturday');

    // Dec 19, 2026 = 3rd Saturday -> working day
    expect(isScheduledOffDay('2026-12-19', holidays, false)).toBe(false);

    // Dec 25, 2026 = Friday holiday -> off
    expect(isScheduledOffDay('2026-12-25', holidays, false)).toBe(true);
    expect(getOffDayLabel('2026-12-25', holidayMap, false)).toBe('Holiday: Christmas');

    // Viyana bypasses Saturday rule (unless Sunday or Holiday)
    expect(isScheduledOffDay('2026-12-05', holidays, true)).toBe(false);
    expect(isScheduledOffDay('2026-12-06', holidays, true)).toBe(true); // Sunday still off
  });

  it('computes rounded attendance rate with half-day weight 0.5', () => {
    expect(computeAttendanceRate(0, 0, 0)).toBe(0);
    expect(computeAttendanceRate(18, 2, 20)).toBe(95);
  });
});
