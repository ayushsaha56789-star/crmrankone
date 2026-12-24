import type { Request, RequestHandler } from 'express';
import { cache } from '../lib/cache.js';
import { ApiError } from '../lib/errors.js';
import { clientIp } from '../lib/http.js';

let enabled = process.env.RATE_LIMIT !== 'off';

/** Test hook: the suite disables limits except in the rate-limit tests. */
export function setRateLimitEnabled(value: boolean) {
  enabled = value;
}

interface RateLimitOptions {
  name: string;
  windowSeconds: number;
  max: number;
  key?: (req: Request) => string | undefined;
  message?: string;
}

/** Fixed-window limiter backed by the shared cache (Redis in production). */
export function rateLimit({ name, windowSeconds, max, key, message }: RateLimitOptions): RequestHandler {
  return async (req, res, next) => {
    if (!enabled) return next();
    const id = key ? key(req) : clientIp(req);
    if (!id) return next();
    await hit(`rl:${name}:${id}`, windowSeconds, max, message, (remaining) => {
      res.setHeader('RateLimit-Limit', String(max));
      res.setHeader('RateLimit-Remaining', String(remaining));
    });
    next();
  };
}

/** Programmatic limiter for keys only known inside a service (e.g. per email). */
export async function consumeRateLimit(key: string, windowSeconds: number, max: number, message?: string) {
  if (!enabled) return;
  await hit(`rl:${key}`, windowSeconds, max, message);
}

async function hit(
  key: string,
  windowSeconds: number,
  max: number,
  message: string | undefined,
  onCount?: (remaining: number) => void,
) {
  const count = await cache().incr(key, windowSeconds);
  onCount?.(Math.max(0, max - count));
  if (count > max) {
    const retryAfter = (await cache().ttl(key)) || windowSeconds;
    throw ApiError.tooManyRequests(retryAfter, message);
  }
}
