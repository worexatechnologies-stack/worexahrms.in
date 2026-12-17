import { Injectable } from '@nestjs/common';
import type { ThrottlerStorage } from '@nestjs/throttler';
import type { ThrottlerStorageRecord } from '@nestjs/throttler/dist/throttler-storage-record.interface';
import { RedisService } from './redis.service';

@Injectable()
export class RedisThrottlerStorage implements ThrottlerStorage {
  constructor(private readonly redis: RedisService) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    const ttlSec = Math.max(1, Math.ceil(ttl / 1000));
    const blockSec = Math.max(ttlSec, Math.ceil((blockDuration || ttl) / 1000));
    const safeName = throttlerName || 'default';
    const hitKey = `throttle:${safeName}:${key}`;
    const blockKey = `throttle:block:${safeName}:${key}`;

    const isRedisOnline =
      typeof this.redis.isConnected === 'function' ? this.redis.isConnected() : true;
    const workers =
      !isRedisOnline && typeof this.redis.getClusterWorkerCount === 'function'
        ? this.redis.getClusterWorkerCount()
        : 1;
    if (!isRedisOnline && workers > 1 && typeof this.redis.warnIfClusterDegraded === 'function') {
      this.redis.warnIfClusterDegraded('rate-limiter');
    }
    const effectiveLimit =
      workers > 1 ? Math.max(1, Math.ceil(limit / workers)) : limit;

    const blockedUntil = await this.redis.getJson<{ expiresAt: number }>(blockKey);
    if (blockedUntil && blockedUntil.expiresAt > Date.now()) {
      return {
        totalHits: effectiveLimit + 1,
        timeToExpire: ttlSec,
        isBlocked: true,
        timeToBlockExpire: Math.max(1, Math.ceil((blockedUntil.expiresAt - Date.now()) / 1000)),
      };
    }

    const { count, ttlSeconds } = await this.redis.incrWithTtl(hitKey, ttlSec);
    if (count > effectiveLimit) {
      await this.redis.setJson(blockKey, { expiresAt: Date.now() + blockSec * 1000 }, blockSec);
      return {
        totalHits: count,
        timeToExpire: ttlSeconds,
        isBlocked: true,
        timeToBlockExpire: blockSec,
      };
    }

    return {
      totalHits: count,
      timeToExpire: ttlSeconds,
      isBlocked: false,
      timeToBlockExpire: 0,
    };
  }
}
