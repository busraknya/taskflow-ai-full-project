import {
  Injectable,
  OnModuleDestroy,
  ServiceUnavailableException,
} from '@nestjs/common';
import Redis from 'ioredis';

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
}

const FIXED_WINDOW_SCRIPT = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('TTL', KEYS[1])
return { current, ttl }
`;

const PEEK_SCRIPT = `
local current = redis.call('GET', KEYS[1])
local ttl = redis.call('TTL', KEYS[1])
return { tonumber(current) or 0, ttl }
`;

/** Upper bound for establishing a connection (ioredis connectTimeout + margin). */
const CONNECT_DEADLINE_MS = 3_500;

/**
 * After a failure Redis is skipped for this long, so an outage costs requests
 * no extra latency (go_live M-2) instead of a connection attempt each.
 */
const OUTAGE_BACKOFF_MS = 5_000;

const unavailable = () =>
  new ServiceUnavailableException(
    'Authentication is temporarily unavailable. Please try again shortly.',
  );

@Injectable()
export class RateLimitService implements OnModuleDestroy {
  private readonly redis: Redis;
  private connectPromise: Promise<void> | null = null;
  private skipUntil = 0;

  /** Runs a Redis operation unless Redis failed within OUTAGE_BACKOFF_MS. */
  private async guarded<T>(operation: () => Promise<T>): Promise<T> {
    if (Date.now() < this.skipUntil) throw unavailable();
    try {
      // lazyConnect + enableOfflineQueue:false requires an explicit awaited
      // connection before the first Redis command.
      await this.ensureConnected();
      return await operation();
    } catch {
      this.skipUntil = Date.now() + OUTAGE_BACKOFF_MS;
      throw unavailable();
    }
  }

  constructor() {
    const host = process.env.REDIS_HOST;
    const port = Number(process.env.REDIS_PORT);

    if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error('FATAL: valid REDIS_HOST and REDIS_PORT are required.');
    }

    this.redis = new Redis({
      host,
      port,
      password: process.env.REDIS_PASSWORD || undefined,
      lazyConnect: true,
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      connectTimeout: 3000,
      retryStrategy: () => null,
    });

    // ioredis emits connection errors independently of command promises.
    // Keep an error listener attached; consume() still fails closed on errors.
    this.redis.on('error', () => undefined);
  }

  private async ensureConnected(): Promise<void> {
    if (this.redis.status === 'ready') {
      return;
    }

    if (!this.connectPromise) {
      this.connectPromise = new Promise<void>((resolve, reject) => {
        // After a failed attempt ioredis can end the connection without
        // emitting 'error' again; treat 'end' and a deadline as failures so
        // callers always fail fast (503) instead of hanging.
        const timer = setTimeout(
          () => onError(new Error('Redis connection timed out')),
          CONNECT_DEADLINE_MS,
        );
        const cleanup = () => {
          clearTimeout(timer);
          this.redis.off('ready', onReady);
          this.redis.off('error', onError);
          this.redis.off('end', onEnd);
        };
        const onReady = () => {
          cleanup();
          resolve();
        };
        const onError = (error: Error) => {
          cleanup();
          reject(error);
        };
        const onEnd = () => onError(new Error('Redis connection closed'));

        this.redis.once('ready', onReady);
        this.redis.once('error', onError);
        this.redis.once('end', onEnd);

        if (this.redis.status === 'wait' || this.redis.status === 'end') {
          this.redis.connect().catch(onError);
        }
        // If another operation already started the connection, wait for
        // its ready/error event rather than calling connect() twice.
      }).finally(() => {
        this.connectPromise = null;
      });
    }

    await this.connectPromise;
  }

  async consume(
    key: string,
    limit: number,
    windowSeconds: number,
  ): Promise<RateLimitResult> {
    // Callers decide: credential routes fail closed, baseline traffic opens.
    const result = await this.guarded(
      () =>
        this.redis.eval(
          FIXED_WINDOW_SCRIPT,
          1,
          key,
          String(windowSeconds),
        ) as Promise<[number, number]>,
    );
    const count = Number(result[0]);
    return {
      allowed: count <= limit,
      limit,
      remaining: Math.max(0, limit - count),
      retryAfterSeconds: Math.max(1, Number(result[1])),
    };
  }

  /**
   * Reads a counter without changing it. Fails closed like consume(): callers
   * use it for credential checks that must not reopen when Redis is down.
   */
  async peek(key: string, limit: number): Promise<RateLimitResult> {
    const [count, ttl] = await this.guarded(
      () => this.redis.eval(PEEK_SCRIPT, 1, key) as Promise<[number, number]>,
    );
    return {
      allowed: Number(count) < limit,
      limit,
      remaining: Math.max(0, limit - Number(count)),
      retryAfterSeconds: Math.max(1, Number(ttl)),
    };
  }

  /** Best effort: a counter that cannot be cleared simply expires. */
  async reset(key: string): Promise<void> {
    try {
      await this.ensureConnected();
      await this.redis.del(key);
    } catch {
      // The window expires on its own.
    }
  }

  /**
   * Readiness probe for the shared Redis connection. Resolves when Redis
   * answers PING and rejects otherwise (including connection failures).
   */
  async ping(): Promise<void> {
    await this.ensureConnected();
    const reply = await this.redis.ping();
    if (reply !== 'PONG') {
      throw new Error('Unexpected Redis PING reply');
    }
  }

  onModuleDestroy(): void {
    this.redis.disconnect();
  }
}
