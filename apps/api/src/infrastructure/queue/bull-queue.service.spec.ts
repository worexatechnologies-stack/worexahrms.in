import { ConfigService } from '@nestjs/config';
import { InMemoryCacheService } from '../cache/in-memory-cache.service';
import { RedisService } from '../cache/redis.service';
import {
  BullQueueService,
  HRMS_MAIL_QUEUE,
  HRMS_MAINTENANCE_QUEUE,
} from './bull-queue.service';

describe('BullQueueService', () => {
  let queueService: BullQueueService;

  beforeEach(() => {
    const config = {
      get: (key: string) => (key === 'NODE_ENV' ? 'test' : undefined),
    } as unknown as ConfigService;
    const redis = new RedisService(config, new InMemoryCacheService());
    queueService = new BullQueueService(config, redis);
  });

  it('registers handlers and falls back cleanly to inline execution in test mode', async () => {
    const processed: any[] = [];
    queueService.registerHandler(HRMS_MAIL_QUEUE, 'send-email', async (payload) => {
      processed.push(payload);
      return { delivered: true };
    });

    const outcome = await queueService.enqueue(HRMS_MAIL_QUEUE, 'send-email', {
      to: 'dev@worexa.com',
      subject: 'Hello',
    });

    expect(outcome.mode).toBe('inline');
    expect(outcome.result).toEqual({ delivered: true });
    expect(processed).toHaveLength(1);
    expect(processed[0].to).toBe('dev@worexa.com');
  });

  it('reports fallback mode in getStats when Redis worker sockets are inactive', async () => {
    queueService.registerHandler(HRMS_MAINTENANCE_QUEUE, 'sweep', async () => 'ok');
    const stats = await queueService.getStats();
    expect(stats.mode).toBe('inline-fallback');
    expect(stats.queues).toEqual({});
  });

  it('closes active BullMQ workers before closing queues on shutdown', async () => {
    const closeOrder: string[] = [];
    const mockWorker = {
      close: jest.fn(async () => {
        closeOrder.push('worker');
      }),
    };
    const mockQueue = {
      close: jest.fn(async () => {
        closeOrder.push('queue');
      }),
    };

    (queueService as any).workers.set(HRMS_MAIL_QUEUE, mockWorker);
    (queueService as any).queues.set(HRMS_MAIL_QUEUE, mockQueue);
    (queueService as any).enabled = true;

    await queueService.onModuleDestroy();

    expect(mockWorker.close).toHaveBeenCalledTimes(1);
    expect(mockQueue.close).toHaveBeenCalledTimes(1);
    expect(closeOrder).toEqual(['worker', 'queue']);
    expect((queueService as any).enabled).toBe(false);
  });
});
