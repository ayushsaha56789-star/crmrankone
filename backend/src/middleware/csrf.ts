import type { RequestHandler } from 'express';
import { CSRF_HEADER } from '@rankone/shared';
import { env } from '../config/env.js';
import { ApiError } from '../lib/errors.js';

const allowedOrigins = new Set([...env.corsOrigins, new URL(env.APP_URL).origin]);

export function isAllowedOrigin(origin: string): boolean {
  return allowedOrigins.has(origin.replace(/\/$/, ''));
}

/**
 * Guards endpoints authenticated by cookie (refresh, logout). Browsers can't
 * attach a custom header cross-site without a CORS preflight, which our
 * allow-list rejects, so requiring it blocks CSRF. Origin is checked too.
 */
export const requireCsrf: RequestHandler = (req, _res, next) => {
  if (req.get(CSRF_HEADER) !== '1') throw new ApiError(403, 'CSRF_REJECTED', 'Request blocked');
  const origin = req.get('origin');
  if (origin && !isAllowedOrigin(origin)) throw new ApiError(403, 'CSRF_REJECTED', 'Request blocked');
  next();
};
