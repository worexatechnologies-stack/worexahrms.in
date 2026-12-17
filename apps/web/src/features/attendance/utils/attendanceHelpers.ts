'use client';

// ─── Shared Attendance Utilities ────────────────────────────────────────────
// Used by: Employee/Dashboard.jsx, HR/Attendance.jsx, HR/Dashboard.jsx

export const DEFAULT_CFG: any = {
  checkin_open: '09:00',
  checkin_close: '09:40',
  late_after: '09:40',
  checkout_open: '18:30',
  checkout_close: '19:00',
  lunch_start: '13:30',
  lunch_end: '14:30',
  lunch_duration_min: 60,
  evening_start: '16:30',
  evening_end: '17:00',
  evening_duration_min: 30,
  absence_mark_after: '13:00',
  auto_presence_pause_enabled: false,
  geofence_radius_meters: 50,
  office_locations: [
    { name: 'Gopalan Workspace - Banashankari', lat: 12.9264217, lng: 77.5510417 },
  ],
}

/** Returns current time as a Date object in IST */
export function nowIST() {
  return new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }))
}

/** Converts "HH:MM" or "HH:MM:SS" to total seconds */
export function timeToSecs(hhmmss: any) {
  if (!hhmmss) return 0
  const parts = hhmmss.split(':').map(Number)
  const h = parts[0] || 0
  const m = parts[1] || 0
  const s = parts[2] || 0
  return h * 3600 + m * 60 + s
}

/** Converts seconds to "HH:MM:SS" */
export function secsToHHMM(s: any) {
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
}

/** Converts seconds to "04h 25m 12s" */
export function secsToWorked(s: any) {
  const safe = Math.max(0, Number(s) || 0)
  const h = Math.floor(safe / 3600)
  const m = Math.floor((safe % 3600) / 60)
  const sec = safe % 60
  return `${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m ${String(sec).padStart(2, '0')}s`
}

export function displayWorkedHours(record: any) {
  const raw = record?.net_working_hours || record?.working_hours
  if (!raw) return '-'
  const [h = '00', m = '00', s = '00'] = String(raw).split(':')
  return `${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`
}

/** Formats "HH:MM", "HH:MM:SS" or datetime string to "H:MM AM/PM" */
export function fmtTime(hhmm: any) {
  if (!hhmm) return '-'
  const str = String(hhmm).trim()
  const part = str.includes(' ') ? str.split(' ')[1] : str
  const [h, m] = part.split(':').map(Number)
  if (isNaN(h)) return str
  return `${(h % 12) || 12}:${String(m || 0).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`
}

function unwrapSettingsPayload(raw: any): Record<string, any> | null {
  if (!raw || typeof raw !== 'object') return null
  const candidate = raw?.data?.data || raw?.data || raw
  return candidate && typeof candidate === 'object' && !Array.isArray(candidate)
    ? candidate
    : null
}

function parseSettingsTimestamp(payload: Record<string, any> | null): number {
  if (!payload?.updated_at) return 0
  const ts = Date.parse(String(payload.updated_at))
  return Number.isFinite(ts) ? ts : 0
}

/**
 * Merges company attendance settings from dashboard and /attendance/settings without
 * allowing an older cached payload to overwrite a newer HR policy update.
 */
export function mergeAttendanceSettings(
  defaults: Record<string, any>,
  dashboardSettingsRaw?: any,
  endpointSettingsRaw?: any,
): Record<string, any> {
  const dash = unwrapSettingsPayload(dashboardSettingsRaw)
  const endpoint = unwrapSettingsPayload(endpointSettingsRaw)

  if (!dash && !endpoint) return { ...defaults }
  if (!dash) return { ...defaults, ...endpoint }
  if (!endpoint) return { ...defaults, ...dash }

  const dashTs = parseSettingsTimestamp(dash)
  const endpointTs = parseSettingsTimestamp(endpoint)

  if (dashTs > endpointTs) {
    return { ...defaults, ...endpoint, ...dash }
  }
  return { ...defaults, ...dash, ...endpoint }
}

/**
 * Mirrors backend break-window duration resolution so UI cards and idle exemptions
 * always reflect the exact break schedule enforced on the server.
 */
export function resolveBreakWindowInfo(
  startHm: any,
  endHm: any,
  configuredMin: any,
  fallbackMin: number,
): {
  startHm: string
  endHm: string
  windowSpanMins: number
  effectiveMins: number
  enabled: boolean
} {
  const startStr = String(startHm || '').trim().slice(0, 5)
  const endStr = String(endHm || '').trim().slice(0, 5)
  const timeRe = /^(?:[01]\d|2[0-3]):[0-5]\d$/
  let windowSpanMins = 0
  if (timeRe.test(startStr) && timeRe.test(endStr)) {
    const [sh, sm] = startStr.split(':').map(Number)
    const [eh, em] = endStr.split(':').map(Number)
    const span = eh * 60 + em - (sh * 60 + sm)
    if (span > 0) windowSpanMins = span
  }

  let effectiveMins = windowSpanMins > 0 ? windowSpanMins : fallbackMin
  if (configuredMin !== undefined && configuredMin !== null && String(configuredMin).trim() !== '') {
    const n = Number(configuredMin)
    if (Number.isFinite(n)) {
      if (n <= 0) {
        effectiveMins = 0
      } else {
        effectiveMins = windowSpanMins > 0 ? Math.min(Math.trunc(n), windowSpanMins) : Math.trunc(n)
      }
    }
  }

  return {
    startHm: startStr,
    endHm: endStr,
    windowSpanMins,
    effectiveMins,
    enabled: effectiveMins > 0,
  }
}
