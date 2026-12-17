import {
  countWorkingDaysInRange,
  doDateIntervalsOverlap,
  findOverlappingDateInterval,
} from '../algorithms/leave-interval.algorithm';

describe('leave-interval.algorithm', () => {
  it('detects inclusive overlap and non-overlapping adjacent intervals cleanly', () => {
    expect(
      doDateIntervalsOverlap(
        { startDate: '2026-12-10', endDate: '2026-12-12' },
        { startDate: '2026-12-12', endDate: '2026-12-15' },
      ),
    ).toBe(true);

    expect(
      findOverlappingDateInterval(
        { startDate: '2026-12-13', endDate: '2026-12-14' },
        [{ startDate: '2026-12-10', endDate: '2026-12-12' }],
      ),
    ).toBeNull();
  });

  it('excludes Sundays, 1st/2nd/5th Saturdays, and holidays from working-day counts', () => {
    const holidays = new Set(['2026-12-25']);
    // 2026-12-21 (Mon) to 2026-12-27 (Sun): Mon,Tue,Wed,Thu (4), Fri Dec 25 holiday (0), Sat Dec 26 4th Sat (working=1), Sun (0) -> 5 days
    expect(countWorkingDaysInRange('2026-12-21', '2026-12-27', holidays, false)).toBe(5);
    expect(countWorkingDaysInRange('2026-12-27', '2026-12-21', holidays, false)).toBe(0);
  });
});
