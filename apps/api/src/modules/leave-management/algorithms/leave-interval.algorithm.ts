import type { DateRangeInterval } from '@hrms/shared-types';
import { isScheduledOffDay } from '../../attendance-sheet/algorithms/attendance-summary.algorithm';

/**
 * Checks whether two closed YYYY-MM-DD date intervals overlap (inclusive on both ends).
 */
export function doDateIntervalsOverlap(a: DateRangeInterval, b: DateRangeInterval): boolean {
  return a.startDate <= b.endDate && b.startDate <= a.endDate;
}

/**
 * Finds if a candidate leave/WFH interval collides with any existing approved/pending intervals.
 */
export function findOverlappingDateInterval(
  candidate: DateRangeInterval,
  existing: readonly DateRangeInterval[],
): DateRangeInterval | null {
  for (const item of existing) {
    if (doDateIntervalsOverlap(candidate, item)) {
      return item;
    }
  }
  return null;
}

/**
 * Computes billable leave working days in [startDate, endDate] excluding company holidays & off-days.
 */
export function countWorkingDaysInRange(
  startDate: string,
  endDate: string,
  holidayDates: ReadonlySet<string>,
  bypassSaturdayRule = false,
): number {
  if (!startDate || !endDate || endDate < startDate) return 0;
  let cur = new Date(`${startDate}T00:00:00.000Z`);
  const last = new Date(`${endDate}T00:00:00.000Z`);
  let workingDays = 0;
  while (cur <= last) {
    const ds = cur.toISOString().slice(0, 10);
    if (!isScheduledOffDay(ds, holidayDates, bypassSaturdayRule)) {
      workingDays++;
    }
    cur = new Date(cur.getTime() + 86400000);
  }
  return workingDays;
}
