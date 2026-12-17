import { Global, Module } from '@nestjs/common';
import { InMemoryCacheService } from './in-memory-cache.service';
import { RedisService } from './redis.service';
import { RedisThrottlerStorage } from './redis-throttler.storage';

@Global()
@Module({
  providers: [InMemoryCacheService, RedisService, RedisThrottlerStorage],
  exports: [InMemoryCacheService, RedisService, RedisThrottlerStorage],
})
export class RedisModule {}
