import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import Redis from 'ioredis';
import { InMemoryCacheService } from './in-memory-cache.service';
import { PrismaService } from '../database/prisma.service';

const SYSTEM_NAMESPACE_UUID = '00000000-0000-0000-0000-000000000000';
const RELEASE_LOCK_LUA =
  'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end';

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private client: Redis | null = null;
  private connected = false;
  private readonly memoryKeys = new Set<string>();
  private readonly counterStore = new Map<string, { count: number; expiresAt: number }>();
  private readonly revokedJtiStore = new Map<string, number>();
  private readonly revokedBeforeStore = new Map<string, { tsMs: number; expiresAt: number }>();
  private lastClusterFallbackWarnAt = 0;

  constructor(
    private readonly configService: ConfigService,
    private readonly memoryFallback: InMemoryCacheService,
    @Optional() private readonly prisma?: PrismaService,
  ) {}

  private hashMarkerKey(prefix: string, raw: string): string {
    return `${prefix}:${crypto.createHash('sha256').update(raw).digest('hex')}`;
  }

  getClusterWorkerCount(): number {
    const raw =
      this.configService?.get<string>('CLUSTER_WORKERS') ??
      process.env.CLUSTER_WORKERS ??
      this.configService?.get<string>('WEB_CONCURRENCY') ??
      process.env.WEB_CONCURRENCY;
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 1) {
      return Math.min(64, Math.floor(parsed));
    }
    return 1;
  }

  warnIfClusterDegraded(subsystem: string): void {
    const workers = this.getClusterWorkerCount();
    const isPm2Worker =
      process.env.NODE_APP_INSTANCE !== undefined || process.env.pm_id !== undefined;
    if (workers <= 1 && !isPm2Worker) return;
    const now = Date.now();
    if (now - this.lastClusterFallbackWarnAt < 60_000) return;
    this.lastClusterFallbackWarnAt = now;
    this.logger.warn(
      `[Cluster Fallback] Redis offline while running multi-worker process (${subsystem}); coordinating via PostgreSQL / scaled local limits.`,
    );
  }

  /**
   * Acquires an atomic Redis distributed lock using SET NX PX.
   * Returns a unique ownership token when acquired, `null` when already held by another worker,
   * or `undefined` when Redis is offline so callers can fall back to PostgreSQL advisory locks.
   */
  async acquireDistributedLock(
    key: string,
    ttlMs = 240_000,
  ): Promise<string | null | undefined> {
    const client = this.getClient();
    if (!client) return undefined;

    const token = crypto.randomBytes(16).toString('hex');
    const safeTtl = Math.max(1000, Math.floor(ttlMs));
    try {
      const res = await client.set(key, token, 'PX', safeTtl, 'NX');
      return res === 'OK' ? token : null;
    } catch {
      return undefined;
    }
  }

  /** Atomically releases a Redis distributed lock only if the caller still owns the token. */
  async releaseDistributedLock(key: string, token: string): Promise<void> {
    if (!token) return;
    const client = this.getClient();
    if (!client) return;
    try {
      await client.eval(RELEASE_LOCK_LUA, 1, key, token);
    } catch {
      // Lock will auto-expire via PX TTL
    }
  }

  async onModuleInit(): Promise<void> {
    const nodeEnv = String(
      this.configService.get<string>('NODE_ENV') || process.env.NODE_ENV || 'development',
    ).toLowerCase();
    const isTestEnv = nodeEnv === 'test';
    const disabled = this.configService.get<string>('REDIS_DISABLED') === 'true';
    if (isTestEnv || disabled) {
      return;
    }

    const requireRedis =
      (nodeEnv === 'production' || nodeEnv === 'staging') &&
      this.configService.get<string>('REDIS_OPTIONAL') !== 'true';
    const redisUrl =
      this.configService.get<string>('REDIS_URL') || 'redis://127.0.0.1:6379';

    try {
      const client = new Redis(redisUrl, {
        keyPrefix: 'hrms:',
        lazyConnect: true,
        connectTimeout: 2000,
        maxRetriesPerRequest: 1,
        enableReadyCheck: true,
        retryStrategy: (times) => Math.min(times * 500, 5000),
      });

      client.on('ready', () => {
        if (!this.connected) {
          let safeTarget = 'redis://configured';
          try {
            const parsed = new URL(redisUrl);
            safeTarget = `${parsed.protocol}//${parsed.hostname}:${parsed.port || 6379}`;
          } catch {
            // Keep opaque label if REDIS_URL is non-standard
          }
          this.logger.log(`Connected to Redis (${safeTarget})`);
        }
        this.connected = true;
      });

      client.on('close', () => {
        this.connected = false;
      });

      client.on('error', (err) => {
        if (this.connected) {
          this.logger.warn(`Redis connection lost; falling back to memory cache: ${err.message}`);
        }
        this.connected = false;
      });

      this.client = client;
      await client.connect();
      await client.ping();
      this.connected = true;
    } catch (err: any) {
      this.connected = false;
      if (this.client) {
        this.client.disconnect(false);
        this.client = null;
      }
      if (requireRedis) {
        throw new Error(
          `Fatal: Redis is required in ${nodeEnv} but failed connectivity check: ${err?.message || 'connection refused'}.`,
        );
      }
      this.logger.warn(
        `Redis unavailable at startup (${err?.message || 'connection refused'}); using in-memory fallback.`,
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client) {
      await this.client.quit().catch(() => undefined);
      this.client.disconnect();
      this.client = null;
      this.connected = false;
    }
  }

  isConnected(): boolean {
    return Boolean(this.client && this.connected && this.client.status === 'ready');
  }

  getClient(): Redis | null {
    return this.isConnected() ? this.client : null;
  }

  async ping(): Promise<{
    connected: boolean;
    mode: 'redis' | 'memory-fallback';
    latencyMs?: number;
  }> {
    const client = this.getClient();
    if (!client) {
      return { connected: false, mode: 'memory-fallback' };
    }
    const start = Date.now();
    try {
      await client.ping();
      return {
        connected: true,
        mode: 'redis',
        latencyMs: Date.now() - start,
      };
    } catch {
      this.connected = false;
      return { connected: false, mode: 'memory-fallback' };
    }
  }

  async getJson<T>(key: string): Promise<T | null> {
    const client = this.getClient();
    if (client) {
      try {
        const raw = await client.get(key);
        if (raw === null) return null;
        return JSON.parse(raw) as T;
      } catch {
        // fall through to memory cache
      }
    }
    return this.memoryFallback.get<T>(key);
  }

  async setJson(key: string, value: unknown, ttlSeconds = 30): Promise<void> {
    const ttl = Math.max(1, Math.floor(ttlSeconds));
    const client = this.getClient();
    if (client) {
      try {
        await client.set(key, JSON.stringify(value), 'EX', ttl);
        return;
      } catch {
        // fall through to memory cache
      }
    }
    if (key.startsWith('dash:') || key.startsWith('dept:')) {
      this.memoryKeys.add(key);
    }
    this.memoryFallback.set(key, value, ttl * 1000);
  }

  async del(key: string): Promise<void> {
    this.memoryKeys.delete(key);
    this.memoryFallback.invalidate(key);
    const client = this.getClient();
    if (client) {
      try {
        await client.del(key);
      } catch {
        // ignore transient cache delete failures
      }
    }
  }

  async delByPrefix(prefix: string): Promise<void> {
    for (const key of Array.from(this.memoryKeys)) {
      if (key.startsWith(prefix)) {
        this.memoryKeys.delete(key);
        this.memoryFallback.invalidate(key);
      }
    }

    const client = this.getClient();
    if (!client) return;

    try {
      const fullPattern = `hrms:${prefix}*`;
      let cursor = '0';
      do {
        const [nextCursor, keys] = await client.scan(
          cursor,
          'MATCH',
          fullPattern,
          'COUNT',
          200,
        );
        cursor = nextCursor;
        if (keys.length > 0) {
          const unprefixed = keys.map((k) =>
            k.startsWith('hrms:') ? k.slice('hrms:'.length) : k,
          );
          await client.del(...unprefixed);
        }
      } while (cursor !== '0');
    } catch {
      // ignore scan failures
    }
  }

  async invalidateCompanyDashboard(companyId: string): Promise<void> {
    await this.delByPrefix(`dash:${companyId}:`);
  }

  async invalidateCompanyDepartments(companyId: string): Promise<void> {
    await this.delByPrefix(`dept:${companyId}:`);
  }

  async invalidateAuthActor(companyId: string, subjectId: string): Promise<void> {
    if (!companyId || !subjectId) return;
    await this.del(`auth:actor:${companyId}:${subjectId}`);
  }

  async incrWithTtl(
    key: string,
    ttlSeconds: number,
  ): Promise<{ count: number; ttlSeconds: number }> {
    const ttl = Math.max(1, Math.ceil(ttlSeconds));
    const client = this.getClient();
    if (client) {
      try {
        const count = await client.incr(key);
        let remaining = await client.ttl(key);
        if (count === 1 || remaining < 0) {
          await client.expire(key, ttl);
          remaining = ttl;
        }
        return { count, ttlSeconds: Math.max(1, remaining) };
      } catch {
        // fall through to memory counter
      }
    }

    const now = Date.now();
    if (this.counterStore.size >= 5000) {
      for (const [k, entry] of this.counterStore.entries()) {
        if (now >= entry.expiresAt) {
          this.counterStore.delete(k);
        }
      }
      while (this.counterStore.size >= 10_000) {
        const oldestKey = this.counterStore.keys().next().value;
        if (oldestKey === undefined) break;
        this.counterStore.delete(oldestKey);
      }
    }
    const existing = this.counterStore.get(key);
    if (!existing || now >= existing.expiresAt) {
      this.counterStore.set(key, { count: 1, expiresAt: now + ttl * 1000 });
      return { count: 1, ttlSeconds: ttl };
    }
    existing.count += 1;
    const remainingSec = Math.max(1, Math.ceil((existing.expiresAt - now) / 1000));
    return { count: existing.count, ttlSeconds: remainingSec };
  }

  /** Blacklists a single access JWT ID (`jti`) until its expiration timestamp. */
  private pruneRevocationMaps(nowMs: number): void {
    if (this.revokedJtiStore.size > 5000) {
      for (const [k, exp] of this.revokedJtiStore.entries()) {
        if (nowMs > exp) this.revokedJtiStore.delete(k);
      }
    }
    if (this.revokedBeforeStore.size > 5000) {
      for (const [k, rec] of this.revokedBeforeStore.entries()) {
        if (nowMs > rec.expiresAt) this.revokedBeforeStore.delete(k);
      }
    }
  }

  /** Blacklists a single access token JWT ID (`jti`) until its expiry. */
  async blacklistAccessTokenJti(jti: string, ttlSeconds = 900): Promise<void> {
    if (!jti) return;
    const ttl = Math.max(1, Math.floor(ttlSeconds));
    const nowMs = Date.now();
    this.pruneRevocationMaps(nowMs);
    this.revokedJtiStore.set(jti, nowMs + ttl * 1000);
    await this.setJson(`auth:revoked-jti:${jti}`, { revoked: true }, ttl);

    // When Redis is offline, persist a shared revocation tombstone in PostgreSQL
    // so other cluster workers reject the logged-out JWT immediately.
    if (!this.isConnected() && typeof this.prisma?.refreshToken?.upsert === 'function') {
      this.warnIfClusterDegraded('jti-blacklist');
      const tokenHash = this.hashMarkerKey('jti', jti);
      const expiresAt = new Date(nowMs + ttl * 1000);
      const revokedAt = new Date(nowMs);
      await this.prisma.refreshToken
        .upsert({
          where: { tokenHash },
          update: { expiresAt, revokedAt },
          create: {
            companyId: SYSTEM_NAMESPACE_UUID,
            subjectId: SYSTEM_NAMESPACE_UUID,
            role: 'jti_blacklist',
            tokenHash,
            expiresAt,
            revokedAt,
          },
        })
        .catch(() => undefined);
    }
  }

  /** Returns true if an access JWT ID (`jti`) was explicitly blacklisted (e.g. logout). */
  async isAccessTokenJtiBlacklisted(jti?: string): Promise<boolean> {
    if (!jti) return false;
    const nowMs = Date.now();
    const localExp = this.revokedJtiStore.get(jti);
    if (localExp !== undefined) {
      if (nowMs <= localExp) return true;
      this.revokedJtiStore.delete(jti);
    }

    if (this.isConnected()) {
      const rec = await this.getJson<{ revoked?: boolean }>(`auth:revoked-jti:${jti}`);
      return Boolean(rec?.revoked);
    }

    if (typeof this.prisma?.refreshToken?.findUnique === 'function') {
      const tokenHash = this.hashMarkerKey('jti', jti);
      const dbRec = await this.prisma.refreshToken
        .findUnique({
          where: { tokenHash },
          select: { expiresAt: true },
        })
        .catch(() => null);
      if (dbRec?.expiresAt && new Date(dbRec.expiresAt).getTime() > nowMs) {
        this.revokedJtiStore.set(jti, new Date(dbRec.expiresAt).getTime());
        return true;
      }
    }
    return false;
  }

  /**
   * Marks all previously issued access JWTs for a subject as invalid immediately
   * (e.g. password reset/change, deactivation, or refresh-token replay).
   */
  async revokeUserTokensIssuedBefore(
    companyId: string,
    subjectId: string,
    ttlSeconds = 86400,
  ): Promise<void> {
    if (!companyId || !subjectId) return;
    const ttl = Math.max(60, Math.floor(ttlSeconds));
    const nowMs = Date.now();
    const mapKey = `${companyId}:${subjectId}`;
    this.pruneRevocationMaps(nowMs);
    const prev = this.revokedBeforeStore.get(mapKey);
    const tsMs = prev ? Math.max(prev.tsMs, nowMs) : nowMs;
    this.revokedBeforeStore.set(mapKey, { tsMs, expiresAt: nowMs + ttl * 1000 });
    await this.invalidateAuthActor(companyId, subjectId);
    await this.setJson(
      `auth:revoked-before:${mapKey}`,
      { tsMs },
      ttl,
    );

    if (!this.isConnected() && typeof this.prisma?.refreshToken?.upsert === 'function') {
      this.warnIfClusterDegraded('revoked-before');
      const tokenHash = this.hashMarkerKey('rb', mapKey);
      const expiresAt = new Date(nowMs + ttl * 1000);
      const revokedAt = new Date(tsMs);
      await this.prisma.refreshToken
        .upsert({
          where: { tokenHash },
          update: { expiresAt, revokedAt },
          create: {
            companyId,
            subjectId,
            role: 'revoked_before',
            tokenHash,
            expiresAt,
            revokedAt,
          },
        })
        .catch(() => undefined);
    }
  }

  /** Returns true if a token's issue timestamp predates the subject's latest revocation event. */
  async isUserTokenIssuedBeforeRevocation(
    companyId: string,
    subjectId: string,
    iatSeconds?: number,
    iatMs?: number,
  ): Promise<boolean> {
    if (!companyId || !subjectId) return false;
    const mapKey = `${companyId}:${subjectId}`;
    const nowMs = Date.now();
    let cutoffMs = 0;

    const localRec = this.revokedBeforeStore.get(mapKey);
    if (localRec) {
      if (nowMs <= localRec.expiresAt) {
        cutoffMs = localRec.tsMs;
      } else {
        this.revokedBeforeStore.delete(mapKey);
      }
    }

    if (this.isConnected()) {
      const rec = await this.getJson<{ tsMs?: number }>(`auth:revoked-before:${mapKey}`);
      if (rec?.tsMs && rec.tsMs > cutoffMs) {
        cutoffMs = rec.tsMs;
      }
    } else if (typeof this.prisma?.refreshToken?.findUnique === 'function') {
      const tokenHash = this.hashMarkerKey('rb', mapKey);
      const dbRec = await this.prisma.refreshToken
        .findUnique({
          where: { tokenHash },
          select: { revokedAt: true, expiresAt: true },
        })
        .catch(() => null);
      if (
        dbRec?.revokedAt &&
        dbRec?.expiresAt &&
        new Date(dbRec.expiresAt).getTime() > nowMs
      ) {
        const dbTsMs = new Date(dbRec.revokedAt).getTime();
        if (dbTsMs > cutoffMs) {
          cutoffMs = dbTsMs;
          this.revokedBeforeStore.set(mapKey, {
            tsMs: dbTsMs,
            expiresAt: new Date(dbRec.expiresAt).getTime(),
          });
        }
      }
    }

    if (!cutoffMs) return false;

    const tokenIssuedMs =
      typeof iatMs === 'number' && Number.isFinite(iatMs)
        ? iatMs
        : typeof iatSeconds === 'number' && Number.isFinite(iatSeconds)
          ? iatSeconds * 1000
          : 0;
    return tokenIssuedMs <= cutoffMs;
  }
}
