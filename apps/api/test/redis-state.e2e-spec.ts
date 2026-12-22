import { Test } from '@nestjs/testing';
import { ThrottlerModule, ThrottlerStorage } from '@nestjs/throttler';
import { createServer, Server, Socket } from 'net';
import { AddressInfo } from 'net';
import { AppConfigModule, APP_ENV } from '../src/config/app-config.module';
import { RedisStateStore } from '../src/common/redis-state.store';
import { RedisStateModule } from '../src/common/redis-state.module';
import { RedisThrottlerStorage } from '../src/common/redis-throttler.storage';
import { RateLimitService } from '../src/public/rate-limit.service';
import { loadEnv } from '../src/config/env';

interface Counter {
  value: number;
  expiresAt: number;
}

function readCommand(buffer: Buffer): { args: string[]; offset: number } | null {
  const end = buffer.indexOf('\r\n');
  if (end < 0 || buffer[0] !== 0x2a) return null;
  const count = Number(buffer.toString('ascii', 1, end));
  let offset = end + 2;
  const args: string[] = [];
  for (let i = 0; i < count; i++) {
    const lengthEnd = buffer.indexOf('\r\n', offset);
    if (lengthEnd < 0 || buffer[offset] !== 0x24) return null;
    const length = Number(buffer.toString('ascii', offset + 1, lengthEnd));
    const start = lengthEnd + 2;
    if (start + length + 2 > buffer.length) return null;
    args.push(buffer.toString('utf8', start, start + length));
    offset = start + length + 2;
  }
  return { args, offset };
}

function encodeIntegerArray(values: number[]): string {
  return `*${values.length}\r\n${values.map((value) => `:${value}\r\n`).join('')}`;
}

function createRedisStub(): { server: Server; counters: Map<string, Counter> } {
  const counters = new Map<string, Counter>();
  const server = createServer((socket: Socket) => {
    let input = Buffer.alloc(0);
    socket.on('data', (data) => {
      input = Buffer.concat([input, Buffer.isBuffer(data) ? data : Buffer.from(data)]);
      let parsed = readCommand(input);
      while (parsed) {
        input = input.subarray(parsed.offset);
        const [command, script, , key, ...args] = parsed.args;
        if (command === 'AUTH' || command === 'SELECT') {
          socket.write('+OK\r\n');
        } else if (command === 'EVAL' && script.includes('redis.call("DEL", KEYS[1])')) {
          counters.delete(key);
          socket.write(':1\r\n');
        } else if (command === 'EVAL' && script.includes('local blockedTtl = redis.call')) {
          const blockKey = args.shift()!;
          const current = counters.get(key);
          const existingBlock = counters.get(blockKey);
          const now = Date.now();
          const count = current && current.expiresAt > now ? current.value : 0;
          const countTtl = current && current.expiresAt > now ? current.expiresAt - now : 0;
          const blockTtl = existingBlock && existingBlock.expiresAt > now ? existingBlock.expiresAt - now : 0;
          const ttlMs = Number(args[0]);
          const limit = Number(args[1]);
          const blockDuration = Number(args[2]);
          if (blockTtl > 0) {
            socket.write(encodeIntegerArray([count, countTtl, 1, blockTtl]));
          } else if (count > limit) {
            counters.delete(key);
            counters.set(key, { value: 1, expiresAt: now + Math.max(ttlMs, blockDuration) });
            socket.write(encodeIntegerArray([1, Math.max(ttlMs, blockDuration), 0, 0]));
          } else {
            const next = count + 1;
            const expiresAt = current && current.expiresAt > now ? current.expiresAt : now + Math.max(ttlMs, blockDuration);
            if (blockDuration <= 0 && count >= limit) {
              socket.write(encodeIntegerArray([count + 1, countTtl, 1, countTtl]));
            } else if (next > limit) {
              counters.set(key, { value: next, expiresAt });
              counters.set(blockKey, { value: 1, expiresAt: now + blockDuration });
              socket.write(encodeIntegerArray([next, Math.max(ttlMs, blockDuration), 1, blockDuration]));
            } else {
              counters.set(key, { value: next, expiresAt });
              socket.write(encodeIntegerArray([next, Math.max(0, expiresAt - now), 0, 0]));
            }
          }
        } else if (command === 'EVAL') {
          const current = counters.get(key);
          const now = Date.now();
          const count = current && current.expiresAt > now ? current.value : 0;
          const ttl = current && current.expiresAt > now ? current.expiresAt - now : 0;

          if (script.includes("local count = redis.call('INCR', KEYS[1])")) {
            const next = count + 1;
            const windowMs = Number(args[0]);
            counters.set(key, { value: next, expiresAt: count === 0 ? now + windowMs : current!.expiresAt });
            socket.write(encodeIntegerArray([next, Math.max(0, counters.get(key)!.expiresAt - now)]));
          } else if (script.includes('if count < tonumber(ARGV[1]) then return {0, 0}')) {
            const maxAttempts = Number(args[0]);
            socket.write(encodeIntegerArray(count >= maxAttempts ? [count, ttl] : [0, 0]));
          } else if (script.includes('local count = tonumber(redis.call')) {
            const maxAttempts = Number(args[0]);
            if (count >= maxAttempts) {
              socket.write(encodeIntegerArray([count, ttl, 1]));
            } else {
              const next = count + 1;
              const expiresAt = count === 0 ? now + Number(args[1]) : current!.expiresAt;
              counters.set(key, { value: next, expiresAt });
              socket.write(encodeIntegerArray([next, Math.max(0, expiresAt - now), 0]));
            }
          } else {
            socket.write('-ERR unexpected test command\r\n');
          }
        } else {
          socket.write('-ERR unexpected command\r\n');
        }
        parsed = readCommand(input);
      }
    });
  });
  return { server, counters };
}

async function listen(server: Server): Promise<number> {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return (server.address() as AddressInfo).port;
}

describe('shared Redis state across API service instances', () => {
  let server: Server;
  let firstStore: RedisStateStore;
  let secondStore: RedisStateStore;

  beforeAll(async () => {
    const stub = createRedisStub();
    server = stub.server;
    const port = await listen(server);
    const env = {
      redisUrl: `redis://127.0.0.1:${port}/0`,
      redisKeyPrefix: 'test:',
    };
    firstStore = new RedisStateStore(env);
    secondStore = new RedisStateStore(env);
  });

  describe('Redis configuration and failure behavior', () => {
    const base: NodeJS.ProcessEnv = {
      DB_HOST: 'localhost',
      DB_USER: 'test',
      DB_PASSWORD: 'test-password',
      DB_NAME: 'test_db',
      JWT_ACCESS_SECRET: 'x7Qm2Vb9Lk4Zp8Wt3Rn6Yc1Hd5Fg0JsAeUo7XiMq2Bv',
      DEVICE_SECRET: 'Kd83mZq1Wx7Lp4Vn9Rt2Yb6Hc0FgJsUeAoXiMq5Bv3',
    };

    it('uses local-state defaults when Redis is unset and validates configured URLs/limits', () => {
      expect(loadEnv(base)).toMatchObject({
        redisUrl: null,
        redisKeyPrefix: 'tdc:',
        uploadMaxConcurrent: 4,
      });
      expect(loadEnv({ ...base, REDIS_URL: 'rediss://user:pass@redis.internal:6380/2', UPLOAD_MAX_CONCURRENT: '2' }))
        .toMatchObject({ redisUrl: 'rediss://user:pass@redis.internal:6380/2', uploadMaxConcurrent: 2 });
      expect(() => loadEnv({ ...base, REDIS_URL: 'http://redis.internal' })).toThrow(/redis:\/\/|rediss:\/\//);
      expect(() => loadEnv({ ...base, UPLOAD_MAX_CONCURRENT: '0' })).toThrow(/1 den 16/);
    });

    it('preserves the in-memory limiter when Redis is not configured', async () => {
      const limiter = new RateLimitService();
      try {
        await expect(limiter.hit('dev-1', 1, 60_000)).resolves.toBeNull();
        await expect(limiter.hit('dev-1', 1, 60_000)).resolves.toBeGreaterThan(0);
      } finally {
        limiter.onModuleDestroy();
      }
    });

    it('fails closed with HTTP 503 when configured Redis is unreachable', async () => {
      const probe = createServer();
      const port = await listen(probe);
      await new Promise<void>((resolve, reject) => probe.close((error) => error ? reject(error) : resolve()));
      const store = new RedisStateStore({
        redisUrl: `redis://127.0.0.1:${port}/0`,
        redisKeyPrefix: 'test:',
      });
      await expect(store.hitRateLimit('client', 3, 60_000)).rejects.toMatchObject({ status: 503 });
      store.onModuleDestroy();
    });

    it('wires the Nest throttler to shared storage when Redis is configured', async () => {
      const previousUrl = process.env.REDIS_URL;
      process.env.REDIS_URL = 'redis://127.0.0.1:6379/0';
      try {
        const moduleRef = await Test.createTestingModule({
          imports: [
            AppConfigModule,
            RedisStateModule,
            ThrottlerModule.forRootAsync({
              inject: [APP_ENV, RedisStateStore],
              useFactory: (env: ReturnType<typeof loadEnv>, store: RedisStateStore) => ({
                throttlers: [{ ttl: 60_000, limit: env.globalRateLimitPerMin }],
                storage: store.configured ? new RedisThrottlerStorage(store) : undefined,
              }),
            }),
          ],
        }).compile();
        try {
          expect(moduleRef.get(ThrottlerStorage)).toBeInstanceOf(RedisThrottlerStorage);
        } finally {
          await moduleRef.close();
        }
      } finally {
        if (previousUrl === undefined) delete process.env.REDIS_URL;
        else process.env.REDIS_URL = previousUrl;
      }
    });
  });

  afterAll(async () => {
    firstStore.onModuleDestroy();
    secondStore.onModuleDestroy();
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  });

  it('shares atomic fixed-window rate limits between independent services', async () => {
    const first = new RateLimitService(firstStore);
    const second = new RateLimitService(secondStore);
    try {
      const results = await Promise.all(
        Array.from({ length: 10 }, (_, index) =>
          (index % 2 ? first : second).hit('same-client', 3, 60_000),
        ),
      );
      expect(results.filter((value) => value === null)).toHaveLength(3);
      expect(results.filter((value) => value !== null)).toHaveLength(7);
    } finally {
      first.onModuleDestroy();
      second.onModuleDestroy();
    }
  });

  it('shares Nest throttler limits and active blocks between independent storage instances', async () => {
    const first = new RedisThrottlerStorage(firstStore);
    const second = new RedisThrottlerStorage(secondStore);
    const records = await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        (index % 2 ? first : second).increment('login-ip-key', 60_000, 3, 60_000, 'login'),
      ),
    );
    expect(records.filter((record) => !record.isBlocked)).toHaveLength(3);
    expect(records.filter((record) => record.isBlocked)).toHaveLength(5);
    expect(records.filter((record) => record.isBlocked).every((record) => record.timeToBlockExpire > 0)).toBe(true);
  });

  it('shares AccessCode lockout, TTL state, and successful reset between instances', async () => {
    for (let attempt = 0; attempt < 5; attempt++) {
      const result = await (attempt % 2 ? firstStore : secondStore).takeAccessAttempt('24211TM1001', 5);
      expect(result.locked).toBe(false);
    }
    expect(await firstStore.accessLockedUntil('24211TM1001', 5)).toBeInstanceOf(Date);
    await expect(secondStore.takeAccessAttempt('24211TM1001', 5)).resolves.toMatchObject({ locked: true, failures: 5 });
    await secondStore.clearAccessAttempts('24211TM1001');
    await expect(firstStore.takeAccessAttempt('24211TM1001', 5)).resolves.toMatchObject({ locked: false, failures: 1 });
  });
});
