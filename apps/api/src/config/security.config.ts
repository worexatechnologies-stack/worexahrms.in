export interface SecurityConfig {
  allowedOrigins: string[];
  trustProxy: string | number | boolean;
  throttleTtlMs: number;
  throttleLimit: number;
  throttleShortTtlMs: number;
  throttleShortLimit: number;
  throttleBlockMs: number;
}

function resolveTrustProxyEnv(): string | number | boolean {
  const raw = String(process.env.TRUST_PROXY ?? 'loopback').trim();
  if (!raw || raw.toLowerCase() === 'false') return false;
  if (raw.toLowerCase() === 'true') return 1;
  if (/^\d+$/.test(raw)) return Number(raw);
  return raw;
}

function positiveIntEnv(name: string, fallback: number): number {
  const parsed = Number(process.env[name]);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

export function isCorsOriginAllowed(
  origin: string | undefined,
  allowedOrigins: readonly string[],
): boolean {
  if (!origin) return true;
  const normalized = origin.trim().replace(/\/+$/, '');
  return allowedOrigins.includes(normalized);
}

export function getSecurityConfig(): SecurityConfig {
  const raw =
    process.env.CORS_ORIGIN ||
    process.env.ALLOWED_ORIGINS ||
    'http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173';
  return {
    allowedOrigins: raw
      .split(',')
      .map((o) => o.trim().replace(/\/+$/, ''))
      .filter((o) => Boolean(o) && o !== '*'),
    trustProxy: resolveTrustProxyEnv(),
    throttleTtlMs: positiveIntEnv('THROTTLE_TTL_MS', 60000),
    throttleLimit: positiveIntEnv('THROTTLE_LIMIT', 180),
    throttleShortTtlMs: positiveIntEnv('THROTTLE_SHORT_TTL_MS', 10000),
    throttleShortLimit: positiveIntEnv('THROTTLE_SHORT_LIMIT', 40),
    throttleBlockMs: positiveIntEnv('THROTTLE_BLOCK_MS', 60000),
  };
}
