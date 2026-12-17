import {
  DEFAULT_PRISMA_CONNECTION_LIMIT,
  DEFAULT_PRISMA_POOL_TIMEOUT,
  DEFAULT_TYPEORM_POOL_MAX,
  applyResilientPostgresPoolParams,
  getDatabaseConfig,
} from './database.config';
import { getAuthConfig } from './auth.config';

describe('DatabaseConfig & AuthConfig hardening', () => {
  const savedEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...savedEnv };
  });

  it('uses consistent conservative connection_limit (20) across POSTGRES_* and DATABASE_URL paths', () => {
    delete process.env.POSTGRES_HOST;
    delete process.env.POSTGRES_DB;
    delete process.env.POSTGRES_ADMIN_USER;
    delete process.env.DATABASE_CONNECTION_LIMIT;
    delete process.env.DATABASE_POOL_TIMEOUT;
    delete process.env.TYPEORM_POOL_MAX;
    process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/worexa_hrms?schema=public';

    const fromUrl = getDatabaseConfig();
    const parsedFromUrl = new URL(fromUrl.url);
    expect(parsedFromUrl.hostname).toBe('127.0.0.1');
    expect(parsedFromUrl.searchParams.get('connection_limit')).toBe(
      String(DEFAULT_PRISMA_CONNECTION_LIMIT),
    );
    expect(parsedFromUrl.searchParams.get('pool_timeout')).toBe(
      String(DEFAULT_PRISMA_POOL_TIMEOUT),
    );
    expect(fromUrl.connectionLimit).toBe(20);
    expect(fromUrl.typeormPoolMax).toBe(DEFAULT_TYPEORM_POOL_MAX);

    delete process.env.DATABASE_URL;
    process.env.POSTGRES_HOST = 'localhost';
    process.env.POSTGRES_PORT = '5433';
    process.env.POSTGRES_DB = 'appuge';
    process.env.POSTGRES_ADMIN_USER = 'appuge';
    process.env.POSTGRES_ADMIN_PASSWORD = 'secret';

    const fromPg = getDatabaseConfig();
    const parsedFromPg = new URL(fromPg.url);
    expect(parsedFromPg.hostname).toBe('127.0.0.1');
    expect(parsedFromPg.port).toBe('5433');
    expect(parsedFromPg.searchParams.get('connection_limit')).toBe(
      String(DEFAULT_PRISMA_CONNECTION_LIMIT),
    );
    expect(parsedFromPg.searchParams.get('pool_timeout')).toBe(
      String(DEFAULT_PRISMA_POOL_TIMEOUT),
    );
  });

  it('preserves explicit connection_limit in URI and clamps invalid env bounds cleanly', () => {
    process.env.DATABASE_CONNECTION_LIMIT = '999';
    const limited = getDatabaseConfig();
    expect(limited.connectionLimit).toBe(100);

    const preserved = applyResilientPostgresPoolParams(
      'postgresql://user:pass@localhost:5432/db?connection_limit=12',
    );
    expect(new URL(preserved).searchParams.get('connection_limit')).toBe('12');
    expect(new URL(preserved).searchParams.get('pool_timeout')).toBe('20');
  });

  it('omits dead JWT_REFRESH_SECRET configuration from AuthConfig', () => {
    process.env.JWT_ACCESS_SECRET = '0123456789abcdef0123456789abcdef';
    const auth = getAuthConfig();
    expect(auth.accessSecret).toBe('0123456789abcdef0123456789abcdef');
    expect('refreshSecret' in auth).toBe(false);
  });
});
