import { ConfigService } from '@nestjs/config';
import { InMemoryCacheService } from './in-memory-cache.service';
import { RedisService } from './redis.service';
import { RedisThrottlerStorage } from './redis-throttler.storage';

describe('RedisService & RedisThrottlerStorage (memory fallback when offline)', () => {
  let redisService: RedisService;
  let throttlerStorage: RedisThrottlerStorage;

  beforeEach(() => {
    const config = {
      get: (key: string) => (key === 'NODE_ENV' ? 'test' : undefined),
    } as unknown as ConfigService;
    redisService = new RedisService(config, new InMemoryCacheService());
    throttlerStorage = new RedisThrottlerStorage(redisService);
  });

  it('stores, retrieves, and invalidates JSON entries by key and prefix', async () => {
    await redisService.setJson('dash:comp1:hr:all:day', { total: 10 }, 30);
    await redisService.setJson('dash:comp1:ceo:all:day', { total: 12 }, 30);
    await redisService.setJson('dash:comp2:hr:all:day', { total: 5 }, 30);

    expect(await redisService.getJson('dash:comp1:hr:all:day')).toEqual({ total: 10 });

    await redisService.invalidateCompanyDashboard('comp1');
    expect(await redisService.getJson('dash:comp1:hr:all:day')).toBeNull();
    expect(await redisService.getJson('dash:comp1:ceo:all:day')).toBeNull();
    expect(await redisService.getJson('dash:comp2:hr:all:day')).toEqual({ total: 5 });
  });

  it('tracks throttler hits and blocks once limit is exceeded', async () => {
    const r1 = await throttlerStorage.increment('127.0.0.1', 60_000, 2, 60_000, 'default');
    expect(r1.totalHits).toBe(1);
    expect(r1.isBlocked).toBe(false);

    const r2 = await throttlerStorage.increment('127.0.0.1', 60_000, 2, 60_000, 'default');
    expect(r2.totalHits).toBe(2);
    expect(r2.isBlocked).toBe(false);

    const r3 = await throttlerStorage.increment('127.0.0.1', 60_000, 2, 60_000, 'default');
    expect(r3.totalHits).toBe(3);
    expect(r3.isBlocked).toBe(true);
  });

  it('blacklists individual JTIs and revokes user tokens issued before cutoff', async () => {
    await redisService.blacklistAccessTokenJti('jti-abc', 120);
    expect(await redisService.isAccessTokenJtiBlacklisted('jti-abc')).toBe(true);
    expect(await redisService.isAccessTokenJtiBlacklisted('jti-other')).toBe(false);

    const beforeMs = Date.now() - 500;
    await redisService.revokeUserTokensIssuedBefore('comp-1', 'user-1', 600);
    const afterMs = Date.now() + 50;

    expect(
      await redisService.isUserTokenIssuedBeforeRevocation('comp-1', 'user-1', undefined, beforeMs),
    ).toBe(true);
    expect(
      await redisService.isUserTokenIssuedBeforeRevocation('comp-1', 'user-1', undefined, afterMs),
    ).toBe(false);
  });

  it('fails fast on unreachable Redis in production unless REDIS_OPTIONAL or REDIS_DISABLED is set', async () => {
    const prodConfig = {
      get: (key: string) => {
        if (key === 'NODE_ENV') return 'production';
        // Unused high localhost port refuses immediately instead of timing out.
        if (key === 'REDIS_URL') return 'redis://127.0.0.1:65439';
        return undefined;
      },
    } as unknown as ConfigService;

    const strictProdRedis = new RedisService(prodConfig, new InMemoryCacheService());
    await expect(strictProdRedis.onModuleInit()).rejects.toThrow(/Redis is required in production/);

    const optionalProdConfig = {
      get: (key: string) => {
        if (key === 'NODE_ENV') return 'production';
        if (key === 'REDIS_URL') return 'redis://127.0.0.1:65439';
        if (key === 'REDIS_OPTIONAL') return 'true';
        return undefined;
      },
    } as unknown as ConfigService;
    const optionalProdRedis = new RedisService(optionalProdConfig, new InMemoryCacheService());
    await expect(optionalProdRedis.onModuleInit()).resolves.toBeUndefined();
    expect(optionalProdRedis.isConnected()).toBe(false);
  });

  it('shares JTI blacklist and user revocation timestamps via PostgreSQL across workers when Redis is offline', async () => {
    const dbRows = new Map<string, any>();
    const sharedPrisma: any = {
      refreshToken: {
        upsert: jest.fn(async ({ where, create, update }: any) => {
          const prev = dbRows.get(where.tokenHash);
          const next = prev ? { ...prev, ...update } : { ...create };
          dbRows.set(where.tokenHash, next);
          return next;
        }),
        findUnique: jest.fn(async ({ where }: any) => dbRows.get(where.tokenHash) ?? null),
      },
    };

    const config = {
      get: (key: string) => (key === 'NODE_ENV' ? 'test' : undefined),
    } as unknown as ConfigService;

    const worker1 = new RedisService(config, new InMemoryCacheService(), sharedPrisma);
    const worker2 = new RedisService(config, new InMemoryCacheService(), sharedPrisma);

    await worker1.blacklistAccessTokenJti('jti-shared-logout', 300);
    await expect(worker2.isAccessTokenJtiBlacklisted('jti-shared-logout')).resolves.toBe(true);
    await expect(worker2.isAccessTokenJtiBlacklisted('jti-fresh')).resolves.toBe(false);

    const beforeIssueMs = Date.now() - 1000;
    await worker1.revokeUserTokensIssuedBefore('comp-1', 'emp-77', 3600);
    const afterIssueMs = Date.now() + 50;

    await expect(
      worker2.isUserTokenIssuedBeforeRevocation('comp-1', 'emp-77', undefined, beforeIssueMs),
    ).resolves.toBe(true);
    await expect(
      worker2.isUserTokenIssuedBeforeRevocation('comp-1', 'emp-77', undefined, afterIssueMs),
    ).resolves.toBe(false);
  });

  it('scales fallback throttler limit across configured CLUSTER_WORKERS when Redis is offline', async () => {
    const clusterConfig = {
      get: (key: string) => {
        if (key === 'NODE_ENV') return 'test';
        if (key === 'CLUSTER_WORKERS') return '4';
        return undefined;
      },
    } as unknown as ConfigService;
    const clusterRedis = new RedisService(clusterConfig, new InMemoryCacheService());
    const clusterThrottler = new RedisThrottlerStorage(clusterRedis);

    // Global limit 8 across 4 workers -> 2 allowed per worker before local block
    const hit1 = await clusterThrottler.increment('10.0.0.5', 60_000, 8, 60_000, 'default');
    const hit2 = await clusterThrottler.increment('10.0.0.5', 60_000, 8, 60_000, 'default');
    const hit3 = await clusterThrottler.increment('10.0.0.5', 60_000, 8, 60_000, 'default');

    expect(hit1.isBlocked).toBe(false);
    expect(hit2.isBlocked).toBe(false);
    expect(hit3.isBlocked).toBe(true);
  });

  it('acquires and releases Redis distributed locks with ownership tokens', async () => {
    const mockClient: any = {
      status: 'ready',
      set: jest.fn().mockResolvedValueOnce('OK').mockResolvedValueOnce(null),
      eval: jest.fn().mockResolvedValue(1),
    };
    (redisService as any).client = mockClient;
    (redisService as any).connected = true;

    const token1 = await redisService.acquireDistributedLock('lock:cron', 30_000);
    const token2 = await redisService.acquireDistributedLock('lock:cron', 30_000);

    expect(typeof token1).toBe('string');
    expect(token2).toBeNull();

    await redisService.releaseDistributedLock('lock:cron', token1 as string);
    expect(mockClient.eval).toHaveBeenCalledWith(
      expect.stringContaining('redis.call("del", KEYS[1])'),
      1,
      'lock:cron',
      token1,
    );
  });
});
