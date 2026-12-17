/**
 * Returns true if the YYYY-MM-DD date falls on a Sunday, a company holiday,
 * or (unless bypassed) a 1st/2nd/5th Saturday off-day in IST.
 */
export function isScheduledCompanyOffDay(
  dateStr: string,
  holidayDates: ReadonlySet<string>,
  bypassSaturdayRule = false,
): boolean {
  if (holidayDates.has(dateStr)) return true;
  const dt = new Date(`${dateStr}T12:00:00.000Z`);
  if (Number.isNaN(dt.getTime())) return false;
  const dow = dt.getUTCDay(); // 0 = Sun, 6 = Sat
  if (dow === 0) return true;
  if (!bypassSaturdayRule && dow === 6) {
    const dayOfMonth = Number(dateStr.slice(8, 10));
    const nth = Math.floor((dayOfMonth - 1) / 7) + 1;
    if (nth === 1 || nth === 2 || nth === 5) return true;
  }
  return false;
}

/**
 * Computes chargeable leave days across [startDate, endDate] in YYYY-MM-DD format,
 * accounting for half-day requests, company holidays, Sundays, and Saturday rules.
 */
export function countLeaveWorkingDays(
  startDate: string,
  endDate: string,
  holidayDates: ReadonlySet<string>,
  bypassSaturdayRule = false,
  isHalfDay = false,
): { workingDays: number; calendarDays: number } {
  if (!startDate || !endDate || endDate < startDate) {
    return { workingDays: 0, calendarDays: 0 };
  }
  let cur = new Date(`${startDate}T00:00:00.000Z`);
  const last = new Date(`${endDate}T00:00:00.000Z`);
  if (Number.isNaN(cur.getTime()) || Number.isNaN(last.getTime())) {
    return { workingDays: 0, calendarDays: 0 };
  }
  let calendarDays = 0;
  let workingDays = 0;
  while (cur <= last) {
    calendarDays++;
    const ds = cur.toISOString().slice(0, 10);
    if (!isScheduledCompanyOffDay(ds, holidayDates, bypassSaturdayRule)) {
      workingDays++;
    }
    cur = new Date(cur.getTime() + 86_400_000);
  }
  if (isHalfDay) {
    return {
      workingDays: workingDays > 0 ? 0.5 : 0,
      calendarDays,
    };
  }
  return { workingDays, calendarDays };
}
