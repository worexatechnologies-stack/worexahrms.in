import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue, Worker, type ConnectionOptions, type Job, type JobsOptions } from 'bullmq';
import { RedisService } from '../cache/redis.service';

export const HRMS_MAIL_QUEUE = 'hrms-mail';
export const HRMS_MAINTENANCE_QUEUE = 'hrms-maintenance';

export type QueueJobHandler<T = any> = (payload: T, job?: Job<T>) => Promise<unknown>;

function parseBullConnection(redisUrl: string): ConnectionOptions {
  try {
    const parsed = new URL(redisUrl);
    const dbPart = parsed.pathname?.replace(/^\//, '');
    return {
      host: parsed.hostname || '127.0.0.1',
      port: Number(parsed.port || 6379),
      ...(parsed.username ? { username: decodeURIComponent(parsed.username) } : {}),
      ...(parsed.password ? { password: decodeURIComponent(parsed.password) } : {}),
      ...(dbPart && !Number.isNaN(Number(dbPart)) ? { db: Number(dbPart) } : {}),
      ...(parsed.protocol === 'rediss:' ? { tls: {} } : {}),
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
      connectTimeout: 2000,
    };
  } catch {
    return {
      host: '127.0.0.1',
      port: 6379,
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
      connectTimeout: 2000,
    };
  }
}

@Injectable()
export class BullQueueService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BullQueueService.name);
  private readonly queues = new Map<string, Queue>();
  private readonly workers = new Map<string, Worker>();
  private readonly handlers = new Map<string, QueueJobHandler>();
  private connection: ConnectionOptions | null = null;
  private enabled = false;

  constructor(
    private readonly configService: ConfigService,
    private readonly redis: RedisService,
  ) {}

  async onModuleInit(): Promise<void> {
    const isTestEnv = this.configService.get<string>('NODE_ENV') === 'test';
    const disabled = this.configService.get<string>('REDIS_DISABLED') === 'true';
    if (isTestEnv || disabled) {
      return;
    }

    const ping = await this.redis.ping();
    if (!ping.connected) {
      this.logger.warn(
        'BullMQ initialization skipped because Redis is offline; jobs will execute inline.',
      );
      return;
    }

    const redisUrl =
      this.configService.get<string>('REDIS_URL') || 'redis://127.0.0.1:6379';
    this.connection = parseBullConnection(redisUrl);
    this.enabled = true;

    this.ensureQueueAndWorker(HRMS_MAIL_QUEUE, 3);
    this.ensureQueueAndWorker(HRMS_MAINTENANCE_QUEUE, 1);
    this.logger.log(
      `BullMQ queues active: [${HRMS_MAIL_QUEUE}, ${HRMS_MAINTENANCE_QUEUE}]`,
    );
  }

  async onModuleDestroy(): Promise<void> {
    const hadActive = this.workers.size > 0 || this.queues.size > 0;
    await Promise.all(
      Array.from(this.workers.values()).map((w) => w.close().catch(() => undefined)),
    );
    await Promise.all(
      Array.from(this.queues.values()).map((q) => q.close().catch(() => undefined)),
    );
    this.workers.clear();
    this.queues.clear();
    this.enabled = false;
    if (hadActive) {
      this.logger.log('BullMQ workers and queues closed cleanly.');
    }
  }

  private ensureQueueAndWorker(queueName: string, concurrency = 2): void {
    if (!this.enabled || !this.connection) return;

    if (!this.queues.has(queueName)) {
      const queue = new Queue(queueName, {
        connection: this.connection,
        prefix: 'hrms:bull',
        defaultJobOptions: {
          attempts: 3,
          backoff: { type: 'exponential', delay: 2000 },
          removeOnComplete: { count: 100 },
          removeOnFail: { count: 200 },
        },
      });
      queue.on('error', (err) => {
        this.logger.warn(`BullMQ queue "${queueName}" error: ${err.message}`);
      });
      this.queues.set(queueName, queue);
    }

    if (!this.workers.has(queueName)) {
      const worker = new Worker(
        queueName,
        async (job) => {
          const handler = this.handlers.get(`${queueName}:${job.name}`);
          if (!handler) {
            this.logger.warn(`No BullMQ handler registered for ${queueName}:${job.name}`);
            return null;
          }
          return handler(job.data, job);
        },
        {
          connection: this.connection,
          prefix: 'hrms:bull',
          concurrency,
        },
      );

      worker.on('failed', (job, err) => {
        this.logger.warn(
          `BullMQ job failed [${queueName}:${job?.name}#${job?.id}]: ${err?.message || err}`,
        );
      });
      worker.on('error', (err) => {
        this.logger.warn(`BullMQ worker "${queueName}" error: ${err.message}`);
      });
      this.workers.set(queueName, worker);
    }
  }

  registerHandler<T = any>(
    queueName: string,
    jobName: string,
    handler: QueueJobHandler<T>,
  ): void {
    this.handlers.set(`${queueName}:${jobName}`, handler as QueueJobHandler);
  }

  isActive(): boolean {
    return this.enabled && this.redis.isConnected();
  }

  async enqueue<T = any>(
    queueName: string,
    jobName: string,
    payload: T,
    options?: JobsOptions,
  ): Promise<{ mode: 'bullmq' | 'inline'; jobId?: string; result?: unknown }> {
    const queue = this.isActive() ? this.queues.get(queueName) : undefined;
    if (queue) {
      try {
        const job = await queue.add(jobName, payload, options);
        return { mode: 'bullmq', jobId: String(job.id || '') };
      } catch (err: any) {
        this.logger.warn(
          `BullMQ enqueue failed for ${queueName}:${jobName}; falling back inline: ${err?.message}`,
        );
      }
    }

    const handler = this.handlers.get(`${queueName}:${jobName}`);
    if (!handler) {
      return { mode: 'inline' };
    }
    const result = await handler(payload);
    return { mode: 'inline', result };
  }

  async getStats(): Promise<{
    mode: 'bullmq' | 'inline-fallback';
    queues: Record<
      string,
      { waiting: number; active: number; completed: number; failed: number; delayed: number }
    >;
  }> {
    if (!this.isActive() || this.queues.size === 0) {
      return {
        mode: 'inline-fallback',
        queues: {},
      };
    }

    const stats: Record<
      string,
      { waiting: number; active: number; completed: number; failed: number; delayed: number }
    > = {};

    for (const [name, queue] of this.queues.entries()) {
      try {
        const counts = await queue.getJobCounts(
          'waiting',
          'active',
          'completed',
          'failed',
          'delayed',
        );
        stats[name] = {
          waiting: counts.waiting ?? 0,
          active: counts.active ?? 0,
          completed: counts.completed ?? 0,
          failed: counts.failed ?? 0,
          delayed: counts.delayed ?? 0,
        };
      } catch {
        stats[name] = { waiting: 0, active: 0, completed: 0, failed: 0, delayed: 0 };
      }
    }

    return {
      mode: 'bullmq',
      queues: stats,
    };
  }
}
