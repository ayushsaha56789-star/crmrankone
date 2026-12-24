import type { RequestHandler } from 'express';
import type { Permission } from '@rankone/shared';
import { getContext, runWithContext } from '../lib/context.js';
import { ApiError } from '../lib/errors.js';
import { verifyAccessToken } from '../lib/jwt.js';
import { resolvePrincipal } from '../modules/auth/principal.js';

/**
 * Verifies the bearer token, loads the principal (cached briefly, revocable),
 * then runs the rest of the request inside the caller's tenant context.
 */
export const authenticate: RequestHandler = async (req, _res, next) => {
  const header = req.get('authorization');
  const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) throw ApiError.unauthorized();
  const claims = await verifyAccessToken(token);
  const principal = await resolvePrincipal(claims, req);
  req.auth = principal;
  const requestId = getContext()?.requestId ?? 'unknown';
  runWithContext({ requestId, orgId: principal.orgId, userId: principal.userId }, next);
};

/** Requires every listed permission. */
export function requirePermission(...permissions: Permission[]): RequestHandler {
  return (req, _res, next) => {
    const auth = req.auth;
    if (!auth) throw ApiError.unauthorized();
    if (!permissions.every((p) => auth.permissions.has(p))) throw ApiError.forbidden();
    next();
  };
}

export const requireVerifiedEmail: RequestHandler = (req, _res, next) => {
  if (!req.auth) throw ApiError.unauthorized();
  if (!req.auth.emailVerified) throw ApiError.forbidden('Verify your email address before doing this');
  next();
};
