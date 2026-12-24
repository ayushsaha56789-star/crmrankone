import { Router, type Response } from 'express';
import { z } from 'zod';
import {
  acceptInviteSchema,
  changePasswordSchema,
  forgotPasswordSchema,
  inviteTokenParamsSchema,
  loginSchema,
  objectIdSchema,
  registerSchema,
  resetPasswordSchema,
  verifyEmailSchema,
  type AuthResponse,
  type RefreshResponse,
} from '@rankone/shared';
import { authenticate } from '../../middleware/auth.js';
import { requireCsrf } from '../../middleware/csrf.js';
import { endpoint } from '../../middleware/endpoint.js';
import { rateLimit } from '../../middleware/rateLimit.js';
import * as auth from './auth.service.js';
import { clearRefreshCookie, readRefreshCookie, setRefreshCookie } from './cookies.js';

const MIN = 60;
const HOUR = 60 * MIN;

const loginLimiter = rateLimit({
  name: 'login-ip',
  windowSeconds: 15 * MIN,
  max: 10,
  message: 'Too many sign-in attempts. Try again in a few minutes.',
});
const registerLimiter = rateLimit({ name: 'register-ip', windowSeconds: HOUR, max: 10 });
const recoveryLimiter = rateLimit({ name: 'recovery-ip', windowSeconds: HOUR, max: 10 });
const refreshLimiter = rateLimit({ name: 'refresh-ip', windowSeconds: 15 * MIN, max: 120 });
const inviteLimiter = rateLimit({ name: 'invite-ip', windowSeconds: 15 * MIN, max: 30 });

function respondWithSession(res: Response, result: auth.AuthResult, status = 200): AuthResponse {
  setRefreshCookie(res, result.refreshToken);
  res.status(status);
  return { accessToken: result.accessToken, expiresIn: result.expiresIn, me: result.me };
}

export const authRouter = Router();

authRouter.post(
  '/register',
  registerLimiter,
  endpoint({ body: registerSchema }, async ({ body, req, res }) =>
    respondWithSession(res, await auth.register(body, req), 201),
  ),
);

authRouter.post(
  '/login',
  loginLimiter,
  endpoint({ body: loginSchema }, async ({ body, req, res }) =>
    respondWithSession(res, await auth.login(body, req)),
  ),
);

authRouter.post(
  '/refresh',
  refreshLimiter,
  requireCsrf,
  endpoint({}, async ({ req, res }): Promise<RefreshResponse> => {
    try {
      const tokens = await auth.refresh(readRefreshCookie(req), req);
      setRefreshCookie(res, tokens.refreshToken);
      return { accessToken: tokens.accessToken, expiresIn: tokens.expiresIn };
    } catch (err) {
      // Keep the cookie on a two-tab race (the other tab already holds the new one).
      if (!(err instanceof Error && 'code' in err && err.code === 'REFRESH_RACE')) clearRefreshCookie(res);
      throw err;
    }
  }),
);

authRouter.post(
  '/logout',
  requireCsrf,
  endpoint({}, async ({ req, res }) => {
    await auth.logout(readRefreshCookie(req), req);
    clearRefreshCookie(res);
  }),
);

authRouter.post(
  '/forgot-password',
  recoveryLimiter,
  endpoint({ body: forgotPasswordSchema }, async ({ body, req, res }) => {
    await auth.forgotPassword(body.email, req);
    res.status(202);
    return { message: 'If an account exists for that email, a reset link is on its way.' };
  }),
);

authRouter.post(
  '/reset-password',
  recoveryLimiter,
  endpoint({ body: resetPasswordSchema }, async ({ body, req }) =>
    auth.resetPassword(body.token, body.password, req),
  ),
);

authRouter.post(
  '/verify-email',
  recoveryLimiter,
  endpoint({ body: verifyEmailSchema }, async ({ body }) => auth.verifyEmail(body.token)),
);

authRouter.get(
  '/invites/:token',
  inviteLimiter,
  endpoint({ params: inviteTokenParamsSchema }, async ({ params }) => auth.previewInvite(params.token)),
);

authRouter.post(
  '/accept-invite',
  inviteLimiter,
  endpoint({ body: acceptInviteSchema }, async ({ body, req, res }) =>
    respondWithSession(res, await auth.acceptInvite(body, req), 201),
  ),
);

// ── Signed-in routes ───────────────────────────────────────────────────────
authRouter.use(authenticate);

authRouter.get(
  '/me',
  endpoint({}, ({ auth: principal }) => auth.getMe(principal)),
);

authRouter.post(
  '/resend-verification',
  endpoint({}, async ({ auth: principal, res }) => {
    await auth.resendVerification(principal);
    res.status(202);
    return { message: 'Verification email sent.' };
  }),
);

authRouter.post(
  '/change-password',
  endpoint({ body: changePasswordSchema }, ({ auth: principal, body, req }) =>
    auth.changePassword(principal, body, req),
  ),
);

authRouter.get(
  '/sessions',
  endpoint({}, ({ auth: principal }) => auth.listSessions(principal)),
);

authRouter.delete(
  '/sessions/:id',
  endpoint({ params: z.strictObject({ id: objectIdSchema }) }, ({ auth: principal, params, req }) =>
    auth.revokeSession(principal, params.id, req),
  ),
);

authRouter.delete(
  '/sessions',
  endpoint({}, ({ auth: principal, req }) => auth.revokeOtherSessions(principal, req)),
);
