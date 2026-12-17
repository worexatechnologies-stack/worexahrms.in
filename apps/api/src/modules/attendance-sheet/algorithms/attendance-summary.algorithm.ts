export function isScheduledOffDay(
  dateStr: string,
  holidayDates: ReadonlySet<string>,
  bypassSaturdayRule: boolean,
): boolean {
  if (holidayDates.has(dateStr)) return true;
  const dt = new Date(`${dateStr}T00:00:00+05:30`);
  const dow = dt.getDay(); // 0 = Sun, 6 = Sat
  if (dow === 0) return true;
  if (!bypassSaturdayRule && dow === 6) {
    const nth = Math.floor((dt.getDate() - 1) / 7) + 1;
    if (nth === 1 || nth === 2 || nth === 5) return true;
  }
  return false;
}

export function getOffDayLabel(
  dateStr: string,
  holidayMap: ReadonlyMap<string, string>,
  bypassSaturdayRule: boolean,
): string {
  const hName = holidayMap.get(dateStr);
  if (hName) return `Holiday: ${hName}`;
  const dt = new Date(`${dateStr}T00:00:00+05:30`);
  const dow = dt.getDay();
  if (dow === 0) return 'Sunday';
  if (!bypassSaturdayRule && dow === 6) {
    const nth = Math.floor((dt.getDate() - 1) / 7) + 1;
    const ord = nth === 1 ? '1st' : nth === 2 ? '2nd' : '5th';
    return `${ord} Saturday (Week Off)`;
  }
  return '';
}

export function computeAttendanceRate(
  presentDays: number,
  halfDays: number,
  totalWorkingDays: number,
): number {
  if (totalWorkingDays <= 0) return 0;
  return Math.round(((presentDays + halfDays * 0.5) / totalWorkingDays) * 1000) / 10;
}
