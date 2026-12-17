export { ok } from '../response/api-response';
export {
  dateTimeIstString,
  formatDateIst,
  formatDateTimeIst,
  formatHmsFromSeconds,
  nowIstDate,
  padTimeToHms,
  parseIstDateTime,
  timeIstString,
  todayIstString,
} from '../time/ist-time.util';

export function isUuid(val: string | undefined | null): boolean {
  return Boolean(
    val &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val),
  );
}

export function isMongoHexId(val: string | undefined | null): boolean {
  return Boolean(val && /^[a-f\d]{24}$/i.test(val));
}

/** Parses strict boolean values without converting `"false"` or `"0"` into `true`. */
export function parseStrictBoolean({ value }: { value: unknown }): boolean | unknown {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value === 'boolean') return value;
  if (value === 'true' || value === '1' || value === 1) return true;
  if (value === 'false' || value === '0' || value === 0) return false;
  return value;
}

/** Converts an internal DB/storage avatar reference into a safe frontend API path. */
export function toPublicAvatarPath(
  entityId: string,
  rawProfileImage?: string | null,
  updatedAt?: Date | string | null,
): string | null {
  const trimmed = typeof rawProfileImage === 'string' ? rawProfileImage.trim() : '';
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  const suffix = updatedAt ? `?v=${new Date(updatedAt).getTime()}` : '';
  return `employees/${entityId}/avatar${suffix}`;
}
