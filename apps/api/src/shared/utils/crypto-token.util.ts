import { InternalServerErrorException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import { getDatabaseConfig } from '../../config/database.config';
import { getSecurityConfig } from '../../config/security.config';

const PLACEHOLDER_SECRET_PATTERNS = [
  'replace_with_',
  'change_me',
  'dev-secret',
  'secret123',
];

let cachedEphemeralDevSecret: string | null = null;

function getEphemeralDevSecret(): string {
  if (!cachedEphemeralDevSecret) {
    cachedEphemeralDevSecret = crypto.randomBytes(32).toString('hex');
  }
  return cachedEphemeralDevSecret;
}

function isPlaceholderSecret(val: string): boolean {
  const lower = val.toLowerCase();
  return PLACEHOLDER_SECRET_PATTERNS.some((p) => lower.includes(p));
}

/**
 * Resolves a server-side HMAC key from ConfigService or process.env.
 * Throws in production/staging if missing; outside production falls back to
 * an ephemeral per-process CSPRNG key instead of a static hardcoded literal.
 */
export function resolveServerHmacSecret(
  configService?: Pick<ConfigService, 'get'>,
  candidateKeys: readonly string[] = ['JWT_ACCESS_SECRET'],
): string {
  for (const key of candidateKeys) {
    const fromConfig = configService?.get<string>(key);
    const val = (fromConfig ?? process.env[key] ?? '').trim();
    if (val.length >= 8) {
      return val;
    }
  }

  const nodeEnv = (
    configService?.get<string>('NODE_ENV') ??
    process.env.NODE_ENV ??
    'development'
  ).toLowerCase();

  if (nodeEnv === 'production' || nodeEnv === 'staging') {
    throw new InternalServerErrorException(
      `Security configuration error: one of [${candidateKeys.join(', ')}] must be configured in ${nodeEnv}.`,
    );
  }

  return getEphemeralDevSecret();
}

/**
 * Computes a domain-separated HMAC-SHA256 hex digest so hashes cannot be
 * correlated across tables or reversed with unsalted rainbow tables.
 */
export function hmacSha256Hex(secret: string, domain: string, value: string): string {
  return crypto
    .createHmac('sha256', secret)
    .update(`${domain}:${value}`)
    .digest('hex');
}

/**
 * Validates required cryptographic secrets, database URI, CORS origins, and
 * Redis configuration when booting in production/staging.
 */
export function assertProductionSecrets(): void {
  const nodeEnv = String(process.env.NODE_ENV || 'development').toLowerCase();
  if (nodeEnv !== 'production' && nodeEnv !== 'staging') {
    return;
  }

  const jwtSecret = String(process.env.JWT_ACCESS_SECRET || '').trim();
  if (jwtSecret.length < 32 || isPlaceholderSecret(jwtSecret)) {
    throw new Error(
      `Fatal: JWT_ACCESS_SECRET must be a non-placeholder secret of at least 32 characters in ${nodeEnv}.`,
    );
  }

  const dbUrl = String(getDatabaseConfig().url || '').trim();
  let parsedDb: URL | null = null;
  try {
    parsedDb = dbUrl ? new URL(dbUrl) : null;
  } catch {
    parsedDb = null;
  }
  if (
    !parsedDb ||
    (parsedDb.protocol !== 'postgresql:' && parsedDb.protocol !== 'postgres:') ||
    !parsedDb.hostname ||
    isPlaceholderSecret(dbUrl)
  ) {
    throw new Error(
      `Fatal: DATABASE_URL (or POSTGRES_HOST/POSTGRES_DB/POSTGRES_ADMIN_USER) must be validly configured in ${nodeEnv}.`,
    );
  }

  const explicitCorsEnv = String(
    process.env.CORS_ORIGIN || process.env.ALLOWED_ORIGINS || '',
  ).trim();
  const allowedOrigins = explicitCorsEnv ? getSecurityConfig().allowedOrigins : [];
  const hasValidCorsOrigin = allowedOrigins.some((origin) => {
    try {
      const parsed = new URL(origin);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      return false;
    }
  });
  if (!hasValidCorsOrigin) {
    throw new Error(
      `Fatal: CORS_ORIGIN or ALLOWED_ORIGINS must specify at least one valid non-wildcard origin in ${nodeEnv}.`,
    );
  }

  const redisDisabled = String(process.env.REDIS_DISABLED || '').toLowerCase() === 'true';
  if (!redisDisabled) {
    const redisUrl = String(process.env.REDIS_URL || '').trim();
    let parsedRedis: URL | null = null;
    try {
      parsedRedis = redisUrl ? new URL(redisUrl) : null;
    } catch {
      parsedRedis = null;
    }
    if (
      !parsedRedis ||
      (parsedRedis.protocol !== 'redis:' && parsedRedis.protocol !== 'rediss:') ||
      !parsedRedis.hostname
    ) {
      throw new Error(
        `Fatal: REDIS_URL must be configured with a valid redis:// or rediss:// URI in ${nodeEnv} (or set REDIS_DISABLED=true).`,
      );
    }
  }
}
