import { ThrottlerStorage } from '@nestjs/throttler';
import { RedisStateStore } from './redis-state.store';

interface ThrottlerStorageRecord {
  totalHits: number;
  timeToExpire: number;
  isBlocked: boolean;
  timeToBlockExpire: number;
}

export class RedisThrottlerStorage implements ThrottlerStorage {
  constructor(private readonly redis: RedisStateStore) {}

  increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    return this.redis.incrementThrottler(key, ttl, limit, blockDuration, throttlerName);
  }
}
