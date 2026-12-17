import { Injectable, Optional } from '@nestjs/common';
import { PrismaService } from '../../../../infrastructure/database/prisma.service';
import { RedisService } from '../../../../infrastructure/cache/redis.service';
import { BullQueueService } from '../../../../infrastructure/queue/bull-queue.service';

@Injectable()
export class HealthService {
  private cachedBasic: { expiresAt: number; payload: { status: string; database: string; timestamp: string } } | null = null;
  private inflightDbPing: Promise<unknown> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly redis?: RedisService,
    @Optional() private readonly bullQueue?: BullQueueService,
  ) {}

  private async probeDatabase(): Promise<void> {
    if (!this.inflightDbPing) {
      this.inflightDbPing = Promise.resolve(this.prisma.$queryRaw`SELECT 1`).finally(() => {
        this.inflightDbPing = null;
      });
    }
    await this.inflightDbPing;
  }

  async checkDatabaseHealth(includeDetails = false) {
    if (!includeDetails && this.cachedBasic && Date.now() < this.cachedBasic.expiresAt) {
      return this.cachedBasic.payload;
    }

    await this.probeDatabase();
    if (!includeDetails) {
      const payload = {
        status: 'healthy',
        database: 'postgresql',
        timestamp: new Date().toISOString(),
      };
      this.cachedBasic = { expiresAt: Date.now() + 3000, payload };
      return payload;
    }

    const redisStatus = this.redis
      ? await this.redis.ping()
      : { connected: false, mode: 'memory-fallback' as const };
    const queueStats = this.bullQueue
      ? await this.bullQueue.getStats()
      : { mode: 'inline-fallback' as const, queues: {} };
    return {
      status: 'healthy',
      database: 'postgresql',
      cache: 'redis',
      redis: redisStatus,
      queues: queueStats,
      timestamp: new Date().toISOString(),
    };
  }
}
