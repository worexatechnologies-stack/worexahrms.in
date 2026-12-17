const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export function nowIstDate(): Date {
  return new Date(Date.now() + IST_OFFSET_MS);
}

/** Current IST date string YYYY-MM-DD */
export function todayIstString(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** Current IST time string HH:mm:ss */
export function timeIstString(now = new Date()): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(now);
}

/** Full IST timestamp string YYYY-MM-DD HH:mm:ss */
export function dateTimeIstString(now = new Date()): string {
  return `${todayIstString(now)} ${timeIstString(now)}`;
}

/** Format a Date in Asia/Kolkata as YYYY-MM-DD */
export function formatDateIst(val: Date | string | null | undefined): string {
  if (!val) return '';
  if (typeof val === 'string') {
    if (/^\d{4}-\d{2}-\d{2}$/.test(val.trim())) return val.trim();
    const parsed = new Date(val);
    if (Number.isNaN(parsed.getTime())) return val;
    return todayIstString(parsed);
  }
  return todayIstString(val);
}

/** Format a Date in Asia/Kolkata as YYYY-MM-DD HH:mm:ss */
export function formatDateTimeIst(val: Date | string | null | undefined): string {
  if (!val) return '';
  if (typeof val === 'string') {
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(val.trim())) return val.trim();
    const parsed = new Date(val);
    if (Number.isNaN(parsed.getTime())) return val;
    return dateTimeIstString(parsed);
  }
  return dateTimeIstString(val);
}

/** Parse an IST date + optional time string into a UTC Date object */
export function parseIstDateTime(dateStr: string, timeStr = '00:00:00'): Date {
  const cleanDate = dateStr.trim().slice(0, 10);
  const cleanTime = padTimeToHms(timeStr.trim());
  return new Date(`${cleanDate}T${cleanTime}+05:30`);
}

export function padTimeToHms(t: string): string {
  const parts = String(t || '00:00:00').trim().split(':');
  const h = Number(parts[0] ?? 0) || 0;
  const m = Number(parts[1] ?? 0) || 0;
  const s = Number(parts[2] ?? 0) || 0;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatHmsFromSeconds(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds || 0));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
