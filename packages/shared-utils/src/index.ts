export function formatHmsFromSeconds(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds || 0));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function padTimeToHms(t: string): string {
  const parts = String(t || '00:00:00').trim().split(':');
  const h = Number(parts[0] ?? 0) || 0;
  const m = Number(parts[1] ?? 0) || 0;
  const s = Number(parts[2] ?? 0) || 0;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function timeStringToSeconds(t: string | null | undefined): number {
  if (!t) return 0;
  const parts = String(t).trim().split(':');
  const h = Number(parts[0] ?? 0) || 0;
  const m = Number(parts[1] ?? 0) || 0;
  const s = Number(parts[2] ?? 0) || 0;
  return h * 3600 + m * 60 + s;
}

/** O(n) Map index builder for fast ID lookups without nested linear scans. */
export function indexByKey<T>(items: readonly T[], getKey: (item: T) => string): Map<string, T> {
  const map = new Map<string, T>();
  for (const item of items) {
    const key = getKey(item);
    if (key) map.set(key, item);
  }
  return map;
}

/** O(n) Map grouper for grouping collections by date, department, employee, etc. */
export function groupByKey<T>(items: readonly T[], getKey: (item: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const key = getKey(item);
    const bucket = map.get(key);
    if (bucket) bucket.push(item);
    else map.set(key, [item]);
  }
  return map;
}

export interface OfficeLocationPoint {
  name: string;
  lat: number;
  lng: number;
}

export interface GeofenceEvaluation {
  withinGeofence: boolean;
  nearestOffice: OfficeLocationPoint | null;
  distanceMeters: number | null;
  radiusMeters: number;
}

const EARTH_RADIUS_METERS = 6371000;

/** Computes great-circle distance in meters using the Haversine formula. */
export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_METERS * c;
}

/** Formats a distance in meters into a user-readable meter/km string. */
export function formatGeofenceDistance(distanceMeters: number): string {
  const safe = Math.max(0, distanceMeters);
  if (safe >= 1000) {
    return `${(safe / 1000).toFixed(2)} km`;
  }
  return `${Math.round(safe)} m`;
}

/** Evaluates whether coordinates fall within the configured radius of any valid office location. */
export function evaluateOfficeGeofence(
  lat: number,
  lng: number,
  officeLocations: readonly OfficeLocationPoint[],
  radiusMeters = 50,
): GeofenceEvaluation {
  const validLocations = (officeLocations || [])
    .map((loc) => ({
      name: String(loc?.name || 'Office').trim() || 'Office',
      lat: Number(loc?.lat),
      lng: Number(loc?.lng),
    }))
    .filter(
      (loc) =>
        Number.isFinite(loc.lat) &&
        Number.isFinite(loc.lng) &&
        loc.lat >= -90 &&
        loc.lat <= 90 &&
        loc.lng >= -180 &&
        loc.lng <= 180 &&
        !(loc.lat === 0 && loc.lng === 0),
    );

  const allowedRadius =
    Number.isFinite(radiusMeters) && radiusMeters > 0 ? radiusMeters : 50;

  if (validLocations.length === 0) {
    return {
      withinGeofence: true,
      nearestOffice: null,
      distanceMeters: null,
      radiusMeters: allowedRadius,
    };
  }

  let nearestOffice: OfficeLocationPoint | null = null;
  let minDistance = Infinity;

  for (const office of validLocations) {
    const d = haversineDistanceMeters(lat, lng, office.lat, office.lng);
    if (d < minDistance) {
      minDistance = d;
      nearestOffice = office;
    }
  }

  return {
    withinGeofence: minDistance <= allowedRadius,
    nearestOffice,
    distanceMeters: minDistance,
    radiusMeters: allowedRadius,
  };
}

const FORMULA_TRIGGER_RE = /^[\t\r\n ]*[=+\-@]/;

/**
 * Neutralizes spreadsheet formula injection (CSV/Excel Injection) by prefixing
 * values starting with `=`, `+`, `-`, `@`, tab, or CR/LF with a single quote.
 * Preserves bare `'-'` placeholders used as empty cell markers.
 */
export function sanitizeSpreadsheetCell(value: unknown): string {
  const str = String(value ?? '');
  if (!str || str === '-') return str;
  if (FORMULA_TRIGGER_RE.test(str) || str.startsWith('\t') || str.startsWith('\r')) {
    return `'${str}`;
  }
  return str;
}

/**
 * Sanitizes a cell against spreadsheet formula injection and RFC-4180 quotes it for CSV export.
 */
export function escapeCsvCell(value: unknown): string {
  return `"${sanitizeSpreadsheetCell(value).replace(/"/g, '""')}"`;
}

export * from './payroll';
export * from './leave';
