const LEGACY_ACCESS_TOKEN_KEY = 'hrms_access_token';
const AUTH_SNAPSHOT_KEY = 'hrms_user_snapshot';
const DASHBOARD_CACHE_PREFIXES = ['hrms_dashboard_cache_', 'hrms_hr_dash_cache_'];

/**
 * Browser access tokens are stored exclusively in HttpOnly cookies set by the API.
 * These helpers intentionally never persist secrets into Web Storage and purge legacy entries.
 */
export function getStoredAccessToken(): string | null {
  return null;
}

export function setStoredAccessToken(_token: string): void {
  clearStoredAccessToken();
}

export function getStoredAuthUserSnapshot<T = any>(): T | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(AUTH_SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && parsed.id ? (parsed as T) : null;
  } catch {
    return null;
  }
}

export function setStoredAuthUserSnapshot(user: Record<string, any> | null | undefined): void {
  if (typeof window === 'undefined') return;
  if (!user || !user.id) {
    clearStoredAuthUserSnapshot();
    return;
  }
  try {
    const safeSnapshot = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      company_id: user.company_id,
      company_name: user.company_name,
      company_slug: user.company_slug,
      branch: user.branch ?? null,
      department: user.department ?? null,
      profile_image: user.profile_image ?? null,
      work_mode: user.work_mode ?? null,
      sound_enabled: user.sound_enabled,
      voice_enabled: user.voice_enabled,
      voice_volume: user.voice_volume,
      selected_voice: user.selected_voice,
    };
    window.sessionStorage.setItem(AUTH_SNAPSHOT_KEY, JSON.stringify(safeSnapshot));
  } catch {}
}

export function clearStoredAuthUserSnapshot(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(AUTH_SNAPSHOT_KEY);
  } catch {}
}

export function clearSensitiveDashboardCache(): void {
  if (typeof window === 'undefined') return;
  clearStoredAuthUserSnapshot();
  for (const storage of [window.localStorage, window.sessionStorage]) {
    try {
      const toRemove: string[] = [];
      for (let i = 0; i < storage.length; i += 1) {
        const key = storage.key(i);
        if (key && DASHBOARD_CACHE_PREFIXES.some((prefix) => key.startsWith(prefix))) {
          toRemove.push(key);
        }
      }
      toRemove.forEach((key) => storage.removeItem(key));
    } catch {}
  }
}

export function clearStoredAccessToken(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(LEGACY_ACCESS_TOKEN_KEY);
  } catch {}
}
