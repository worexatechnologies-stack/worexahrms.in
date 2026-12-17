'use client';

export interface GeoCoordinates {
  lat: number;
  lng: number;
  accuracy: number;
}

export type GeoErrorCode =
  | 'unsupported'
  | 'insecure_context'
  | 'permission_denied'
  | 'unavailable'
  | 'timeout';

export interface GeoCaptureResult {
  coords: GeoCoordinates | null;
  errorCode: GeoErrorCode | null;
  errorMessage: string | null;
}

const PERMISSION_DENIED_MESSAGE =
  'Location permission is blocked in your browser. Click the lock/site-settings icon in the address bar, set Location to Allow, then click Retry location check.';

export async function getGeolocationPermissionState(): Promise<
  PermissionState | 'unsupported' | 'unknown'
> {
  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
    return 'unsupported';
  }
  if (!navigator.permissions?.query) {
    return 'unknown';
  }
  try {
    const status = await navigator.permissions.query({
      name: 'geolocation' as PermissionName,
    });
    return status.state;
  } catch {
    return 'unknown';
  }
}

function getPosition(options: PositionOptions): Promise<GeolocationPosition> {
  return new Promise<GeolocationPosition>((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('Geolocation not supported'));
      return;
    }
    navigator.geolocation.getCurrentPosition(resolve, reject, options);
  });
}

function watchPositionOnce(
  options: PositionOptions,
  maxWaitMs: number,
): Promise<GeolocationPosition> {
  return new Promise<GeolocationPosition>((resolve, reject) => {
    if (!('geolocation' in navigator) || typeof navigator.geolocation.watchPosition !== 'function') {
      reject(new Error('Geolocation watch not supported'));
      return;
    }

    let settled = false;
    let watchId: number | null = null;
    const cleanup = () => {
      if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
        watchId = null;
      }
    };

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject({ code: 3, message: 'Location check timed out' });
    }, maxWaitMs);

    watchId = navigator.geolocation.watchPosition(
      (pos) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        cleanup();
        resolve(pos);
      },
      (err) => {
        if (settled) return;
        if (err?.code === 1) {
          settled = true;
          clearTimeout(timer);
          cleanup();
          reject(err);
        }
      },
      options,
    );
  });
}

function toGeoCoords(pos: GeolocationPosition): GeoCoordinates {
  return {
    lat: pos.coords.latitude,
    lng: pos.coords.longitude,
    accuracy: pos.coords.accuracy,
  };
}

/**
 * Captures the user's current position along with an actionable error status
 * when permission is denied, context is insecure, or GPS is unavailable.
 */
export async function requestLocationWithStatus(): Promise<GeoCaptureResult> {
  if (typeof window !== 'undefined' && window.isSecureContext === false) {
    return {
      coords: null,
      errorCode: 'insecure_context',
      errorMessage:
        'Browser location requires HTTPS (or localhost). Please open HRMS over HTTPS to verify your office location.',
    };
  }

  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
    return {
      coords: null,
      errorCode: 'unsupported',
      errorMessage:
        'Your browser does not support GPS location. Please use a supported browser at the office to clock in.',
    };
  }

  let lastCode: GeoErrorCode = 'unavailable';

  // 1) Fresh high-accuracy fix for office geofence precision.
  try {
    const pos = await getPosition({
      enableHighAccuracy: true,
      timeout: 6000,
      maximumAge: 0,
    });
    return { coords: toGeoCoords(pos), errorCode: null, errorMessage: null };
  } catch (err: any) {
    if (err?.code === 1) {
      return {
        coords: null,
        errorCode: 'permission_denied',
        errorMessage: PERMISSION_DENIED_MESSAGE,
      };
    }
    lastCode = err?.code === 3 ? 'timeout' : 'unavailable';
  }

  // 2) Warm-up watchPosition fallback (helps macOS CoreLocation / mobile GPS cold starts).
  try {
    const pos = await watchPositionOnce(
      { enableHighAccuracy: true, maximumAge: 0, timeout: 5500 },
      5500,
    );
    return { coords: toGeoCoords(pos), errorCode: null, errorMessage: null };
  } catch (err: any) {
    if (err?.code === 1) {
      return {
        coords: null,
        errorCode: 'permission_denied',
        errorMessage: PERMISSION_DENIED_MESSAGE,
      };
    }
    lastCode = err?.code === 3 ? 'timeout' : lastCode;
  }

  // 3) Short cached high-accuracy fix fallback (<= 30s old).
  try {
    const pos = await getPosition({
      enableHighAccuracy: true,
      timeout: 3500,
      maximumAge: 30000,
    });
    return { coords: toGeoCoords(pos), errorCode: null, errorMessage: null };
  } catch (err: any) {
    if (err?.code === 1) {
      return {
        coords: null,
        errorCode: 'permission_denied',
        errorMessage: PERMISSION_DENIED_MESSAGE,
      };
    }
    lastCode = err?.code === 3 ? 'timeout' : lastCode;
  }

  // 4) Network/Wi-Fi fallback accuracy.
  try {
    const pos = await getPosition({
      enableHighAccuracy: false,
      timeout: 5000,
      maximumAge: 60000,
    });
    return { coords: toGeoCoords(pos), errorCode: null, errorMessage: null };
  } catch (err: any) {
    if (err?.code === 1) {
      return {
        coords: null,
        errorCode: 'permission_denied',
        errorMessage: PERMISSION_DENIED_MESSAGE,
      };
    }
    lastCode = err?.code === 3 ? 'timeout' : 'unavailable';
  }

  return {
    coords: null,
    errorCode: lastCode,
    errorMessage:
      lastCode === 'timeout'
        ? 'Could not determine your location in time. Please turn on device location services and retry.'
        : 'Unable to detect your current location. Please check your device location services and retry.',
  };
}

/**
 * Attempts to capture the current position.
 */
export async function requestCurrentLocation(): Promise<GeoCoordinates | null> {
  const result = await requestLocationWithStatus();
  return result.coords;
}
