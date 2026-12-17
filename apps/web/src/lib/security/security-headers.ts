export interface BuildCspOptions {
  nonce?: string;
  isDev: boolean;
  isHttps: boolean;
  apiUrl?: string;
}

export interface BuildSecurityHeadersOptions extends BuildCspOptions {
  isStaticAsset?: boolean;
  isApiRoute?: boolean;
}

/**
 * Generates a cryptographically random 128-bit base64 nonce compatible with both
 * Edge Runtime and Node.js.
 */
export function generateCspNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function extractOrigin(rawUrl?: string): string | null {
  if (!rawUrl || !/^https?:\/\//i.test(rawUrl.trim())) {
    return null;
  }
  try {
    return new URL(rawUrl.trim()).origin;
  } catch {
    return null;
  }
}

/**
 * Builds a strict Content-Security-Policy tailored for the Next.js HRMS app:
 * - Blocks framing anywhere (`frame-ancestors 'none'`) to prevent clickjacking.
 * - Uses per-request cryptographic nonces + `'strict-dynamic'` in production so
 *   injected inline scripts are blocked even without `'unsafe-inline'`.
 * - Allows Google Fonts stylesheets/fonts and Google Maps attendance embed frames.
 */
export function buildContentSecurityPolicy({
  nonce,
  isDev,
  isHttps,
  apiUrl,
}: BuildCspOptions): string {
  const apiOrigin = extractOrigin(apiUrl);

  const scriptSources = ["'self'"];
  if (nonce) {
    scriptSources.push(`'nonce-${nonce}'`);
    if (!isDev) {
      scriptSources.push("'strict-dynamic'");
    }
  }
  if (isDev) {
    // Next.js Fast Refresh / webpack source-map evaluation in local dev only
    scriptSources.push("'unsafe-eval'", "'unsafe-inline'");
  }

  const connectSources = ["'self'"];
  if (apiOrigin) {
    connectSources.push(apiOrigin);
  }
  if (isDev) {
    connectSources.push('ws:', 'wss:', 'http://localhost:*', 'http://127.0.0.1:*');
  }

  const imgSources = ["'self'", 'data:', 'blob:', 'https:'];
  if (apiOrigin && !imgSources.includes(apiOrigin)) {
    imgSources.push(apiOrigin);
  }

  const directives = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    `script-src ${scriptSources.join(' ')}`,
    // Prevent unsafe event-handler attributes (`onload`, `onclick`, etc.)
    "script-src-attr 'none'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    `img-src ${imgSources.join(' ')}`,
    "media-src 'self' blob: data:",
    `connect-src ${connectSources.join(' ')}`,
    "frame-src 'self' https://maps.google.com https://www.google.com",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
  ];

  if (isHttps && !isDev) {
    directives.push('upgrade-insecure-requests');
  }

  return directives.join('; ');
}

/**
 * Returns the complete set of HTTP security headers for frontend pages and routes.
 */
export function buildSecurityHeaders(
  options: BuildSecurityHeadersOptions,
): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Frame-Options': 'DENY',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy':
      'camera=(), microphone=(), geolocation=(self), payment=(), usb=(), magnetometer=(), gyroscope=(), accelerometer=(), browsing-topics=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'X-DNS-Prefetch-Control': 'off',
    'X-Permitted-Cross-Domain-Policies': 'none',
  };

  if (!options.isStaticAsset && !options.isApiRoute) {
    headers['Content-Security-Policy'] = buildContentSecurityPolicy(options);
    // Prevent shared proxy or browser history caching of authenticated HR views
    headers['Cache-Control'] = 'private, no-store, max-age=0, must-revalidate';
  } else if (options.isApiRoute) {
    // Baseline framing, caching & XSS isolation for proxied API responses if opened directly
    headers['Content-Security-Policy'] =
      "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
    headers['Cache-Control'] = 'private, no-store, max-age=0, must-revalidate';
  }

  if (options.isHttps && !options.isDev) {
    headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  }

  return headers;
}
