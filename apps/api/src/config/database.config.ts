export const DEFAULT_PRISMA_CONNECTION_LIMIT = 20;
export const DEFAULT_PRISMA_POOL_TIMEOUT = 20;
export const DEFAULT_TYPEORM_POOL_MAX = 10;

export interface DatabaseConfig {
  url: string;
  typeormUrl: string;
  connectionLimit: number;
  poolTimeout: number;
  typeormPoolMax: number;
}

function resolveBoundedIntEnv(
  name: string,
  fallback: number,
  min: number,
  max: number,
): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(parsed)));
}

export function getDatabasePoolSettings() {
  return {
    connectionLimit: resolveBoundedIntEnv(
      'DATABASE_CONNECTION_LIMIT',
      DEFAULT_PRISMA_CONNECTION_LIMIT,
      1,
      100,
    ),
    poolTimeout: resolveBoundedIntEnv(
      'DATABASE_POOL_TIMEOUT',
      DEFAULT_PRISMA_POOL_TIMEOUT,
      1,
      120,
    ),
    typeormPoolMax: resolveBoundedIntEnv(
      'TYPEORM_POOL_MAX',
      DEFAULT_TYPEORM_POOL_MAX,
      1,
      50,
    ),
  };
}

/**
 * Normalizes localhost to 127.0.0.1 and applies consistent Prisma connection
 * pool defaults unless already specified explicitly on the connection string.
 */
export function applyResilientPostgresPoolParams(rawUrl?: string): string {
  if (!rawUrl) return '';
  const { connectionLimit, poolTimeout } = getDatabasePoolSettings();
  try {
    const parsed = new URL(rawUrl);
    if (parsed.hostname === 'localhost') {
      parsed.hostname = '127.0.0.1';
    }
    if (!parsed.searchParams.has('connection_limit')) {
      parsed.searchParams.set('connection_limit', String(connectionLimit));
    }
    if (!parsed.searchParams.has('pool_timeout')) {
      parsed.searchParams.set('pool_timeout', String(poolTimeout));
    }
    if (!parsed.searchParams.has('connect_timeout')) {
      parsed.searchParams.set('connect_timeout', '15');
    }
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

function buildPostgresUri(args: {
  host: string;
  port: string;
  database: string;
  user: string;
  password: string;
  includePrismaParams?: boolean;
}): string {
  const safeHost = args.host.trim() === 'localhost' ? '127.0.0.1' : args.host.trim();
  const safePort = args.port.trim() || '5432';
  const safeUser = encodeURIComponent(args.user.trim());
  const safePass = encodeURIComponent(args.password);
  const safeDb = encodeURIComponent(args.database.trim());
  const base = `postgresql://${safeUser}:${safePass}@${safeHost}:${safePort}/${safeDb}`;

  if (!args.includePrismaParams) {
    return base;
  }

  const { connectionLimit, poolTimeout } = getDatabasePoolSettings();
  return `${base}?schema=public&connection_limit=${connectionLimit}&pool_timeout=${poolTimeout}&connect_timeout=15`;
}

export function getDatabaseConfig(): DatabaseConfig {
  const pool = getDatabasePoolSettings();
  const pgHost = process.env.POSTGRES_HOST?.trim();
  const pgDb = process.env.POSTGRES_DB?.trim();
  const pgUser = process.env.POSTGRES_ADMIN_USER?.trim();

  if (pgHost && pgDb && pgUser) {
    const prefer5432 = process.env.POSTGRES_AUTO_PREFER_5432 === 'true';
    const pgPort = process.env.POSTGRES_PORT?.trim() || (prefer5432 ? '5432' : '5433');
    const resolvedPort = prefer5432 && !process.env.POSTGRES_PORT?.trim() ? '5432' : pgPort;
    const pgPass = process.env.POSTGRES_ADMIN_PASSWORD ?? '';
    const typeormDb = process.env.POSTGRES_TYPEORM_DB?.trim() || `${pgDb}_typeorm`;

    return {
      url: buildPostgresUri({
        host: pgHost,
        port: resolvedPort,
        database: pgDb,
        user: pgUser,
        password: pgPass,
        includePrismaParams: true,
      }),
      typeormUrl: buildPostgresUri({
        host: pgHost,
        port: resolvedPort,
        database: typeormDb,
        user: pgUser,
        password: pgPass,
        includePrismaParams: false,
      }),
      ...pool,
    };
  }

  const rawUrl = (process.env.DATABASE_URL || '').trim();
  const url = rawUrl ? applyResilientPostgresPoolParams(rawUrl) : '';
  let typeormUrl = (process.env.TYPEORM_DATABASE_URL || '').trim();
  if (!typeormUrl && rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.hostname === 'localhost') {
        parsed.hostname = '127.0.0.1';
      }
      parsed.pathname = '/worexa_hrms_typeorm';
      parsed.searchParams.delete('schema');
      typeormUrl = parsed.toString();
    } catch {
      typeormUrl = '';
    }
  }

  return { url, typeormUrl, ...pool };
}
