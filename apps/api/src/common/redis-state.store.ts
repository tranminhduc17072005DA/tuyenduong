import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import { createHash } from 'crypto';
import { connect as connectNet, Socket } from 'net';
import { connect as connectTls } from 'tls';
import { appError } from './errors';
import { APP_ENV } from '../config/app-config.module';
import { AppEnv } from '../config/env';

type RespValue = string | number | null | RespValue[];
type RespParse = { value: RespValue; offset: number } | null;

const RATE_LIMIT_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
return {count, redis.call('PTTL', KEYS[1])}
`;

const ACCESS_ATTEMPT_SCRIPT = `
local count = tonumber(redis.call('GET', KEYS[1]) or '0')
if count >= tonumber(ARGV[1]) then
  return {count, redis.call('PTTL', KEYS[1]), 1}
end
count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[2]) end
return {count, redis.call('PTTL', KEYS[1]), 0}
`;

const ACCESS_LOCKED_UNTIL_SCRIPT = `
local count = tonumber(redis.call('GET', KEYS[1]) or '0')
if count < tonumber(ARGV[1]) then return {0, 0} end
return {count, redis.call('PTTL', KEYS[1])}
`;

const THROTTLER_SCRIPT = `
local blockedTtl = redis.call('PTTL', KEYS[2])
local count = tonumber(redis.call('GET', KEYS[1]) or '0')
local ttl = tonumber(ARGV[1])
local limit = tonumber(ARGV[2])
local blockDuration = tonumber(ARGV[3])
if blockedTtl > 0 then
  return {count, math.max(0, redis.call('PTTL', KEYS[1])), 1, blockedTtl}
end
if count > limit then
  redis.call('DEL', KEYS[1])
  count = 0
end
if blockDuration <= 0 and count >= limit then
  return {count + 1, math.max(0, redis.call('PTTL', KEYS[1])), 1, math.max(0, redis.call('PTTL', KEYS[1]))}
end
count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('PEXPIRE', KEYS[1], math.max(ttl, blockDuration)) end
if count > limit then
  redis.call('SET', KEYS[2], '1', 'PX', blockDuration)
  redis.call('PEXPIRE', KEYS[1], math.max(ttl, blockDuration))
  return {count, redis.call('PTTL', KEYS[1]), 1, blockDuration}
end
return {count, redis.call('PTTL', KEYS[1]), 0, 0}
`;

const MAX_QUEUED_COMMANDS = 1000;
const COMMAND_TIMEOUT_MS = 3000;
const ACCESS_LOCK_TTL_MS = 15 * 60_000;

function parseResp(buffer: Buffer, offset = 0): RespParse {
  if (offset >= buffer.length) return null;
  const marker = buffer[offset];
  const lineEnd = buffer.indexOf('\r\n', offset + 1);
  if (lineEnd < 0) return null;
  const line = buffer.toString('utf8', offset + 1, lineEnd);
  const bodyOffset = lineEnd + 2;

  if (marker === 0x2b) return { value: line, offset: bodyOffset };
  if (marker === 0x2d) throw new Error(`Redis error: ${line}`);
  if (marker === 0x3a) return { value: Number(line), offset: bodyOffset };
  if (marker === 0x24) {
    const length = Number(line);
    if (length === -1) return { value: null, offset: bodyOffset };
    if (!Number.isSafeInteger(length) || length < 0) throw new Error('Malformed Redis bulk response');
    const end = bodyOffset + length;
    if (end + 2 > buffer.length) return null;
    if (buffer[end] !== 0x0d || buffer[end + 1] !== 0x0a) throw new Error('Malformed Redis bulk terminator');
    return { value: buffer.toString('utf8', bodyOffset, end), offset: end + 2 };
  }
  if (marker === 0x2a) {
    const count = Number(line);
    if (count === -1) return { value: null, offset: bodyOffset };
    if (!Number.isSafeInteger(count) || count < 0) throw new Error('Malformed Redis array response');
    const values: RespValue[] = [];
    let cursor = bodyOffset;
    for (let i = 0; i < count; i++) {
      const item = parseResp(buffer, cursor);
      if (!item) return null;
      values.push(item.value);
      cursor = item.offset;
    }
    return { value: values, offset: cursor };
  }
  throw new Error('Unsupported Redis response type');
}

function encodeCommand(args: Array<string | number>): Buffer {
  const chunks: Buffer[] = [Buffer.from(`*${args.length}\r\n`)];
  for (const arg of args) {
    const value = Buffer.from(String(arg));
    chunks.push(Buffer.from(`$${value.length}\r\n`), value, Buffer.from('\r\n'));
  }
  return Buffer.concat(chunks);
}

@Injectable()
export class RedisStateStore implements OnModuleDestroy {
  private readonly url: URL | null;
  private readonly prefix: string;
  private socket: Socket | null = null;
  private connecting: Promise<void> | null = null;
  private receiveBuffer = Buffer.alloc(0);
  private pending: {
    resolve: (value: RespValue) => void;
    reject: (error: Error) => void;
    timeout: NodeJS.Timeout;
  } | null = null;
  private queue: Promise<void> = Promise.resolve();
  private queuedCommands = 0;

  constructor(@Inject(APP_ENV) env: Pick<AppEnv, 'redisUrl' | 'redisKeyPrefix'>) {
    this.url = env.redisUrl ? new URL(env.redisUrl) : null;
    this.prefix = env.redisKeyPrefix;
  }

  get configured(): boolean {
    return this.url !== null;
  }

  async hitRateLimit(key: string, limit: number, windowMs: number): Promise<number | null> {
    const result = await this.eval(RATE_LIMIT_SCRIPT, this.key('rate', key), [windowMs]);
    const [count, ttl] = this.numberPair(result);
    if (count <= limit) return null;
    return Math.max(1, Math.ceil(ttl / 1000));
  }

  async takeAccessAttempt(
    mssv: string,
    maxAttempts: number,
  ): Promise<{ failures: number; lockedUntil: number | null; locked: boolean }> {
    const result = await this.eval(ACCESS_ATTEMPT_SCRIPT, this.key('access', mssv), [
      maxAttempts,
      ACCESS_LOCK_TTL_MS,
    ]);
    if (!Array.isArray(result) || result.length !== 3) throw appError(503, 'STATE_STORE_UNAVAILABLE', 'Kho trạng thái dùng chung tạm thời không khả dụng.');
    const failures = Number(result[0]);
    const ttl = Number(result[1]);
    return {
      failures,
      lockedUntil: failures >= maxAttempts ? Date.now() + Math.max(0, ttl) : null,
      locked: Number(result[2]) === 1,
    };
  }

  async accessLockedUntil(mssv: string, maxAttempts: number): Promise<Date | null> {
    const result = await this.eval(ACCESS_LOCKED_UNTIL_SCRIPT, this.key('access', mssv), [maxAttempts]);
    const [failures, ttl] = this.numberPair(result);
    return failures >= maxAttempts && ttl > 0 ? new Date(Date.now() + ttl) : null;
  }

  async clearAccessAttempts(mssv: string): Promise<void> {
    await this.eval('return redis.call("DEL", KEYS[1])', this.key('access', mssv), []);
  }

  async incrementThrottler(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<{ totalHits: number; timeToExpire: number; isBlocked: boolean; timeToBlockExpire: number }> {
    const identity = this.key('throttle', `${throttlerName}:${key}`);
    const result = await this.eval(THROTTLER_SCRIPT, identity, [ttl, limit, blockDuration], [`${identity}:blocked`]);
    if (!Array.isArray(result) || result.length !== 4) {
      throw appError(503, 'STATE_STORE_UNAVAILABLE', 'Kho trạng thái dùng chung tạm thời không khả dụng.');
    }
    const [totalHits, ttlMs, blocked, blockMs] = result.map(Number);
    if (![totalHits, ttlMs, blocked, blockMs].every(Number.isFinite)) {
      throw appError(503, 'STATE_STORE_UNAVAILABLE', 'Kho trạng thái dùng chung trả về dữ liệu không hợp lệ.');
    }
    return {
      totalHits,
      timeToExpire: Math.max(0, Math.ceil(ttlMs / 1000)),
      isBlocked: blocked === 1,
      timeToBlockExpire: Math.max(0, Math.ceil(blockMs / 1000)),
    };
  }

  onModuleDestroy(): void {
    this.socket?.destroy();
    this.socket = null;
  }

  private key(kind: string, value: string): string {
    const digest = createHash('sha256').update(value.trim()).digest('hex');
    return `${this.prefix}${kind}:${digest}`;
  }

  private numberPair(value: RespValue): [number, number] {
    if (!Array.isArray(value) || value.length < 2) {
      throw appError(503, 'STATE_STORE_UNAVAILABLE', 'Kho trạng thái dùng chung trả về dữ liệu không hợp lệ.');
    }
    const first = Number(value[0]);
    const second = Number(value[1]);
    if (!Number.isFinite(first) || !Number.isFinite(second)) {
      throw appError(503, 'STATE_STORE_UNAVAILABLE', 'Kho trạng thái dùng chung trả về dữ liệu không hợp lệ.');
    }
    return [first, second];
  }

  private eval(
    script: string,
    key: string,
    args: Array<string | number>,
    extraKeys: string[] = [],
  ): Promise<RespValue> {
    if (!this.url) throw appError(503, 'STATE_STORE_UNAVAILABLE', 'Redis chưa được cấu hình.');
    if (this.queuedCommands >= MAX_QUEUED_COMMANDS) {
      throw appError(503, 'STATE_STORE_OVERLOADED', 'Kho trạng thái dùng chung đang quá tải.');
    }
    this.queuedCommands++;
    const command = this.queue.then(() => this.executeEval(script, key, args, extraKeys));
    this.queue = command.then(() => undefined, () => undefined);
    return command.finally(() => {
      this.queuedCommands--;
    }).catch(() => {
      throw appError(503, 'STATE_STORE_UNAVAILABLE', 'Kho trạng thái dùng chung tạm thời không khả dụng.');
    });
  }

  private async executeEval(
    script: string,
    key: string,
    args: Array<string | number>,
    extraKeys: string[],
  ): Promise<RespValue> {
    try {
      await this.ensureConnected();
      return await this.sendCommand(['EVAL', script, 1 + extraKeys.length, key, ...extraKeys, ...args]);
    } catch (error) {
      this.socket?.destroy(error instanceof Error ? error : undefined);
      this.socket = null;
      this.connecting = null;
      throw error;
    }
  }

  private ensureConnected(): Promise<void> {
    if (this.socket && !this.socket.destroyed) return Promise.resolve();
    if (this.connecting) return this.connecting;
    const url = this.url;
    if (!url) return Promise.reject(new Error('Redis URL is missing'));
    const host = url.hostname;
    const port = Number(url.port || 6379);
    const socket = url.protocol === 'rediss:'
      ? connectTls({ host, port, servername: host })
      : connectNet({ host, port });
    this.socket = socket;
    this.receiveBuffer = Buffer.alloc(0);
    socket.setNoDelay(true);
    socket.setKeepAlive(true, 30_000);

    this.connecting = new Promise<void>((resolve, reject) => {
      let settled = false;
      const timeout = setTimeout(() => socket.destroy(new Error('Redis connection timed out')), COMMAND_TIMEOUT_MS);
      const onConnect = async () => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        try {
          const password = decodeURIComponent(url.password);
          const username = decodeURIComponent(url.username);
          if (password) {
            await this.sendCommand(username
              ? ['AUTH', username, password]
              : ['AUTH', password]);
          }
          const database = url.pathname.replace(/^\//, '');
          if (database && database !== '0') await this.sendCommand(['SELECT', database]);
          resolve();
        } catch (error) {
          reject(error);
        }
      };
      socket.on(url.protocol === 'rediss:' ? 'secureConnect' : 'connect', onConnect);
      socket.on('data', (data) => this.onData(Buffer.isBuffer(data) ? data : Buffer.from(data)));
      socket.on('error', (error) => {
        clearTimeout(timeout);
        if (!settled) {
          settled = true;
          reject(error);
        }
        this.rejectPending(error);
      });
      socket.on('close', () => {
        clearTimeout(timeout);
        this.socket = null;
        if (!settled) {
          settled = true;
          reject(new Error('Redis connection closed during setup'));
        }
        this.rejectPending(new Error('Redis connection closed'));
      });
    }).finally(() => {
      this.connecting = null;
    });
    return this.connecting;
  }

  private sendCommand(args: Array<string | number>): Promise<RespValue> {
    const socket = this.socket;
    if (!socket || socket.destroyed || this.pending) {
      return Promise.reject(new Error('Redis socket is not ready'));
    }
    return new Promise<RespValue>((resolve, reject) => {
      const timeout = setTimeout(() => {
        const error = new Error('Redis command timed out');
        this.pending = null;
        socket.destroy(error);
        reject(error);
      }, COMMAND_TIMEOUT_MS);
      this.pending = {
        resolve: (value) => {
          clearTimeout(timeout);
          this.pending = null;
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timeout);
          this.pending = null;
          reject(error);
        },
        timeout,
      };
      socket.write(encodeCommand(args), (error) => {
        if (error) this.rejectPending(error);
      });
    });
  }

  private onData(data: Buffer): void {
    this.receiveBuffer = Buffer.concat([this.receiveBuffer, data]);
    if (!this.pending) return;
    try {
      const parsed = parseResp(this.receiveBuffer);
      if (!parsed) return;
      this.receiveBuffer = this.receiveBuffer.subarray(parsed.offset);
      this.pending.resolve(parsed.value);
    } catch (error) {
      this.rejectPending(error instanceof Error ? error : new Error('Invalid Redis response'));
      this.socket?.destroy();
    }
  }

  private rejectPending(error: Error): void {
    if (!this.pending) return;
    clearTimeout(this.pending.timeout);
    this.pending.reject(error);
  }
}
