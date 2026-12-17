export const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const YEAR_MONTH_RE = /^\d{4}-\d{2}$/;
export const TIME_HM_RE = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidIsoDate(value: string | null | undefined): boolean {
  if (!value || !ISO_DATE_RE.test(value.trim())) return false;
  const parsed = new Date(`${value.trim()}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value.trim();
}

export function isValidYearMonth(value: string | null | undefined): boolean {
  if (!value || !YEAR_MONTH_RE.test(value.trim())) return false;
  const [, monthStr] = value.trim().split('-');
  const month = Number(monthStr);
  return month >= 1 && month <= 12;
}

export function isValidTimeString(value: string | null | undefined): boolean {
  return Boolean(value && TIME_HM_RE.test(value.trim()));
}

export function isValidUuid(value: string | null | undefined): boolean {
  return Boolean(value && UUID_RE.test(value));
}

export function isValidEmailFormat(value: string | null | undefined): boolean {
  if (!value) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

export function isNonNegativeFinite(value: unknown): boolean {
  const num = Number(value);
  return Number.isFinite(num) && num >= 0;
}
