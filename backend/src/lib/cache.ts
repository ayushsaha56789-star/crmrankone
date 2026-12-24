import { Redis } from 'ioredis';
import { logger } from '../config/logger.js';

/**
 * Small key/value cache used for auth principals, rate-limit counters and
 * team lookups. Redis in production (shared across instances), memory otherwise.
 */
export interface Cache {
  readonly kind: 'redis' | 'memory';
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown, ttlSeconds: number): Promise<void>;
  del(...keys: string[]): Promise<void>;
  /** Increment a counter, starting its TTL on first increment. Returns the new value. */
  incr(key: string, ttlSeconds: number): Promise<number>;
  /** Remaining TTL in seconds (0 if missing). */
  ttl(key: string): Promise<number>;
  ping(): Promise<boolean>;
  close(): Promise<void>;
}

class MemoryCache implements Cache {
  readonly kind = 'memory' as const;
  private store = new Map<string, { value: string; expiresAt: number }>();
  private sweeper = setInterval(() => this.sweep(), 60_000).unref();

  private live(key: string) {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= Date.now()) {
      this.store.delete(key);
      return undefined;
    }
    return entry;
  }

  private sweep() {
    const now = Date.now();
    for (const [key, entry] of this.store) if (entry.expiresAt <= now) this.store.delete(key);
  }

  async get<T>(key: string) {
    const entry = this.live(key);
    return entry ? (JSON.parse(entry.value) as T) : null;
  }

  async set(key: string, value: unknown, ttlSeconds: number) {
    this.store.set(key, { value: JSON.stringify(value), expiresAt: Date.now() + ttlSeconds * 1000 });
  }

  async del(...keys: string[]) {
    for (const key of keys) this.store.delete(key);
  }

  async incr(key: string, ttlSeconds: number) {
    const entry = this.live(key);
    const next = (entry ? Number(entry.value) : 0) + 1;
    this.store.set(key, {
      value: String(next),
      expiresAt: entry?.expiresAt ?? Date.now() + ttlSeconds * 1000,
    });
    return next;
  }

  async ttl(key: string) {
    const entry = this.live(key);
    return entry ? Math.ceil((entry.expiresAt - Date.now()) / 1000) : 0;
  }

  async ping() {
    return true;
  }

  async close() {
    clearInterval(this.sweeper);
    this.store.clear();
  }

  /** Test helper. */
  clear() {
    this.store.clear();
  }
}

class RedisCache implements Cache {
  readonly kind = 'redis' as const;
  constructor(private redis: Redis) {}

  async get<T>(key: string) {
    const raw = await this.redis.get(key);
    return raw ? (JSON.parse(raw) as T) : null;
  }

  async set(key: string, value: unknown, ttlSeconds: number) {
    await this.redis.set(key, JSON.stringify(value), 'EX', ttlSeconds);
  }

  async del(...keys: string[]) {
    if (keys.length) await this.redis.del(...keys);
  }

  async incr(key: string, ttlSeconds: number) {
    const [[, count]] = (await this.redis.multi().incr(key).exec()) as [[Error | null, number]];
    if (count === 1) await this.redis.expire(key, ttlSeconds);
    return count;
  }

  async ttl(key: string) {
    const seconds = await this.redis.ttl(key);
    return seconds > 0 ? seconds : 0;
  }

  async ping() {
    try {
      return (await this.redis.ping()) === 'PONG';
    } catch {
      return false;
    }
  }

  async close() {
    await this.redis.quit();
  }
}

let instance: Cache = new MemoryCache();

export async function initCache(redisUrl: string | undefined): Promise<Cache> {
  if (!redisUrl) {
    logger.warn('REDIS_URL not set: using in-memory cache (fine for one dev instance, not for production)');
    return instance;
  }
  const redis = new Redis(redisUrl, { keyPrefix: 'rankone:', maxRetriesPerRequest: 2, lazyConnect: true });
  redis.on('error', (err) => logger.error({ err }, 'Redis error'));
  await redis.connect();
  await instance.close();
  instance = new RedisCache(redis);
  logger.info('Redis cache connected');
  return instance;
}

export function cache(): Cache {
  return instance;
}

/** Test helper: wipe the in-memory cache between tests. */
export function resetMemoryCache() {
  if (instance instanceof MemoryCache) instance.clear();
}
