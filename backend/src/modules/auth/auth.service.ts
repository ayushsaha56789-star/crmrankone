import type { Request } from 'express';
import type { z } from 'zod';
import {
  PERMISSIONS,
  type acceptInviteSchema,
  type changePasswordSchema,
  type InvitePreview,
  type loginSchema,
  type MeResponse,
  type registerSchema,
  type SessionDTO,
} from '@rankone/shared';
import { env } from '../../config/env.js';
import { runAsSystem, runInTenant } from '../../lib/context.js';
import { randomToken, safeEqual, sha256 } from '../../lib/crypto.js';
import { ApiError } from '../../lib/errors.js';
import { clientIp, describeUserAgent, userAgent } from '../../lib/http.js';
import { accessTokenTtlSeconds, signAccessToken } from '../../lib/jwt.js';
import { sendMail } from '../../lib/mailer.js';
import { burnPasswordCheck, hashPassword, passwordNeedsRehash, verifyPassword } from '../../lib/password.js';
import { assertWithinLimit, planLimits } from '../../lib/plan.js';
import { consumeRateLimit } from '../../middleware/rateLimit.js';
import { recordActivity } from '../activity/activity.service.js';
import { audit } from '../audit/audit.service.js';
import { toOrganizationDTO } from '../organizations/organization.mapper.js';
import { Organization } from '../organizations/organization.model.js';
import { toRoleDTO } from '../roles/role.mapper.js';
import { Role } from '../roles/role.model.js';
import { Pipeline } from '../pipelines/pipeline.model.js';
import { seedDefaultPipeline } from '../pipelines/pipelines.service.js';
import { seedSystemRoles } from '../roles/roles.service.js';
import { Invite } from '../users/invite.model.js';
import { fullName, toUserDTO } from '../users/user.mapper.js';
import { User, type UserDoc } from '../users/user.model.js';
import { AuthToken, type AuthTokenType } from './authToken.model.js';
import { resetPasswordMessage, verifyEmailMessage } from './emails.js';
import { invalidatePrincipals, invalidateUserPrincipals, type Principal } from './principal.js';
import { Session } from './session.model.js';

type RegisterInput = z.output<typeof registerSchema>;
type LoginInput = z.output<typeof loginSchema>;
type AcceptInviteInput = z.output<typeof acceptInviteSchema>;
type ChangePasswordInput = z.output<typeof changePasswordSchema>;

const MAX_FAILED_LOGINS = 5;
const LOCKOUT_MINUTES = 15;
const MAX_SESSIONS_PER_USER = 20;
/** Two tabs refreshing at the same moment: the loser gets REFRESH_RACE, not a revoked session. */
const REFRESH_RACE_GRACE_MS = 15_000;
const USED_HASH_HISTORY = 10;
const DAY_MS = 24 * 60 * 60 * 1000;
const REFRESH_TOKEN_PATTERN = /^([a-f\d]{24})\.([A-Za-z0-9_-]{43})$/;

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export interface AuthResult extends IssuedTokens {
  me: MeResponse;
}

const invalidCredentials = () => ApiError.unauthorized('Incorrect email or password');
const sessionEnded = () =>
  ApiError.unauthorized('Your session has ended. Please sign in again.', 'SESSION_REVOKED');

function maskEmail(email: string): string {
  const [local = '', domain = ''] = email.split('@');
  return `${local.slice(0, 2)}***@${domain}`;
}

// ── Sessions & tokens ──────────────────────────────────────────────────────

async function createSession(user: Pick<UserDoc, '_id' | 'orgId'>, req: Request): Promise<IssuedTokens> {
  const secret = randomToken(32);
  const session = await Session.create({
    userId: user._id,
    orgId: user.orgId,
    tokenHash: sha256(secret),
    expiresAt: new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * DAY_MS),
    ip: clientIp(req),
    userAgent: userAgent(req),
  });

  // Cap concurrent sessions: the least recently used ones beyond the cap are revoked.
  const stale = await Session.find({ userId: user._id, revokedAt: null })
    .sort({ lastUsedAt: -1 })
    .skip(MAX_SESSIONS_PER_USER)
    .select('_id')
    .lean();
  if (stale.length)
    await revokeSessions(
      stale.map((s) => String(s._id)),
      'session_limit',
    );

  const accessToken = await signAccessToken({
    userId: String(user._id),
    orgId: String(user.orgId),
    sessionId: session.id,
  });
  return { accessToken, refreshToken: `${session.id}.${secret}`, expiresIn: accessTokenTtlSeconds };
}

async function revokeSessions(ids: string[], reason: string): Promise<void> {
  if (!ids.length) return;
  await Session.updateMany(
    { _id: { $in: ids }, revokedAt: null },
    { $set: { revokedAt: new Date(), revokedReason: reason } },
  );
  await invalidatePrincipals(ids);
}

async function revokeAllUserSessions(
  userId: string,
  reason: string,
  exceptSessionId?: string,
): Promise<void> {
  const sessions = await Session.find({
    userId,
    revokedAt: null,
    ...(exceptSessionId ? { _id: { $ne: exceptSessionId } } : {}),
  })
    .select('_id')
    .lean();
  await revokeSessions(
    sessions.map((s) => String(s._id)),
    reason,
  );
}

function parseRefreshToken(raw: string | undefined): { sessionId: string; secret: string } | null {
  const match = raw ? REFRESH_TOKEN_PATTERN.exec(raw) : null;
  return match ? { sessionId: match[1]!, secret: match[2]! } : null;
}

async function createAuthToken(type: AuthTokenType, user: Pick<UserDoc, '_id' | 'orgId'>, ttlMs: number) {
  // Only the newest link of each type works.
  await AuthToken.deleteMany({ userId: user._id, type, usedAt: null });
  const token = randomToken(32);
  await AuthToken.create({
    type,
    userId: user._id,
    orgId: user.orgId,
    tokenHash: sha256(token),
    expiresAt: new Date(Date.now() + ttlMs),
  });
  return token;
}

/** Atomically marks a token as used, so a link can never be replayed. */
async function consumeAuthToken(type: AuthTokenType, token: string) {
  return AuthToken.findOneAndUpdate(
    { tokenHash: sha256(token), type, usedAt: null, expiresAt: { $gt: new Date() } },
    { $set: { usedAt: new Date() } },
    { returnDocument: 'after' },
  ).lean();
}

// ── Me ─────────────────────────────────────────────────────────────────────

export async function buildMe(userId: string, orgId: string, impersonating = false): Promise<MeResponse> {
  return runAsSystem(async () => {
    const user = await User.findById(userId).lean();
    if (!user) throw sessionEnded();
    const [org, role] = await Promise.all([
      Organization.findById(orgId).lean(),
      Role.findOne({ _id: user.roleId, orgId: user.orgId }).lean(),
    ]);
    if (!org || !role) throw sessionEnded();
    const roleDTO = impersonating
      ? {
          ...toRoleDTO(role),
          id: 'platform-admin',
          key: null,
          name: 'Platform admin',
          permissions: [...PERMISSIONS],
          dataScope: 'org' as const,
        }
      : toRoleDTO(role);
    return {
      user: toUserDTO(user),
      organization: toOrganizationDTO(org),
      role: roleDTO,
      permissions: roleDTO.permissions,
      dataScope: roleDTO.dataScope,
      limits: planLimits(org.plan),
      impersonating,
    };
  });
}

export function getMe(principal: Principal): Promise<MeResponse> {
  return buildMe(principal.userId, principal.orgId, principal.impersonating);
}

// ── Register & login ───────────────────────────────────────────────────────

function slugify(name: string): string {
  const base = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `${base || 'workspace'}-${randomToken(4)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 5)}`;
}

export async function register(input: RegisterInput, req: Request): Promise<AuthResult> {
  const taken = await runAsSystem(() => User.exists({ email: input.email }));
  if (taken) {
    throw ApiError.conflict('An account with this email already exists. Try signing in instead.', {
      field: 'email',
    });
  }

  const org = await runAsSystem(() =>
    Organization.create({ name: input.organizationName, slug: slugify(input.organizationName) }),
  );
  const orgId = org.id as string;

  try {
    const user = await runInTenant(orgId, async () => {
      const roles = await seedSystemRoles();
      const admin = roles.find((r) => r.key === 'admin');
      if (!admin) throw new Error('Admin role was not seeded');
      await seedDefaultPipeline();
      return User.create({
        email: input.email,
        firstName: input.firstName,
        lastName: input.lastName,
        passwordHash: await hashPassword(input.password),
        roleId: admin._id,
        isOwner: true,
      });
    });
    await runAsSystem(() => Organization.updateOne({ _id: org._id }, { $set: { ownerId: user._id } }));

    const verifyToken = await createAuthToken('verify_email', user, DAY_MS);
    void sendMail(verifyEmailMessage(user.email, user.firstName, verifyToken));

    const tokens = await createSession(user, req);
    await audit({ action: 'auth.registered', orgId, actorId: user._id, req });
    return { ...tokens, me: await buildMe(user.id, orgId) };
  } catch (err) {
    // No transactions needed: undo the partial workspace so a retry starts clean.
    await runAsSystem(() =>
      Promise.all([
        User.deleteMany({ orgId: org._id }),
        Role.deleteMany({ orgId: org._id }),
        Pipeline.deleteMany({ orgId: org._id }),
        Organization.deleteOne({ _id: org._id }),
      ]),
    );
    throw err;
  }
}

export async function login(input: LoginInput, req: Request): Promise<AuthResult> {
  // Per-account throttle on top of the per-IP limiter (slows credential stuffing).
  await consumeRateLimit(
    `login-email:${sha256(input.email)}`,
    15 * 60,
    10,
    'Too many sign-in attempts. Try again in a few minutes.',
  );

  const user = await runAsSystem(() =>
    User.findOne({ email: input.email }).select('+passwordHash +failedLoginCount +lockedUntil').lean(),
  );

  if (!user) {
    await burnPasswordCheck(input.password);
    await audit({
      action: 'auth.login_failed',
      req,
      meta: { reason: 'unknown_email', email: maskEmail(input.email) },
    });
    throw invalidCredentials();
  }

  const orgId = String(user.orgId);
  if (user.lockedUntil && user.lockedUntil > new Date()) {
    const minutes = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60_000);
    throw new ApiError(
      423,
      'ACCOUNT_LOCKED',
      `Too many failed attempts. Try again in ${minutes} minute(s) or reset your password.`,
      {
        details: { retryAfter: minutes * 60 },
      },
    );
  }

  if (!(await verifyPassword(user.passwordHash, input.password))) {
    const failed = (user.failedLoginCount ?? 0) + 1;
    const lock = failed >= MAX_FAILED_LOGINS;
    await runInTenant(orgId, () =>
      User.updateOne(
        { _id: user._id },
        lock
          ? { $set: { failedLoginCount: 0, lockedUntil: new Date(Date.now() + LOCKOUT_MINUTES * 60_000) } }
          : { $set: { failedLoginCount: failed } },
      ),
    );
    await audit({
      action: lock ? 'auth.account_locked' : 'auth.login_failed',
      orgId,
      actorId: user._id,
      req,
      meta: { reason: 'bad_password', attempts: failed },
    });
    throw invalidCredentials();
  }

  if (user.status !== 'active') {
    throw ApiError.forbidden(
      'This account has been deactivated. Ask your workspace admin to restore access.',
      'ACCOUNT_DISABLED',
    );
  }
  const org = await runAsSystem(() => Organization.findById(orgId).select('status').lean());
  if (!org || org.status !== 'active') {
    throw ApiError.forbidden('This workspace is suspended. Contact support.', 'ACCOUNT_DISABLED');
  }

  const update: Record<string, unknown> = { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() };
  if (passwordNeedsRehash(user.passwordHash)) update.passwordHash = await hashPassword(input.password);
  await runInTenant(orgId, () => User.updateOne({ _id: user._id }, { $set: update }));

  const tokens = await createSession(user, req);
  await audit({ action: 'auth.login', orgId, actorId: user._id, req });
  return { ...tokens, me: await buildMe(String(user._id), orgId) };
}

// ── Refresh & logout ───────────────────────────────────────────────────────

export async function refresh(raw: string | undefined, req: Request): Promise<IssuedTokens> {
  const parsed = parseRefreshToken(raw);
  if (!parsed) throw sessionEnded();
  const { sessionId, secret } = parsed;
  const presentedHash = sha256(secret);
  const now = new Date();
  const nextSecret = randomToken(32);

  const rotated = await Session.findOneAndUpdate(
    { _id: sessionId, tokenHash: presentedHash, revokedAt: null, expiresAt: { $gt: now } },
    {
      $set: {
        tokenHash: sha256(nextSecret),
        rotatedAt: now,
        lastUsedAt: now,
        expiresAt: new Date(now.getTime() + env.REFRESH_TOKEN_TTL_DAYS * DAY_MS),
        ip: clientIp(req),
        userAgent: userAgent(req),
      },
      $push: { usedTokenHashes: { $each: [presentedHash], $slice: -USED_HASH_HISTORY } },
    },
    { returnDocument: 'after' },
  ).lean();

  if (!rotated) {
    const session = await Session.findById(sessionId).lean();
    if (session && !session.revokedAt && session.usedTokenHashes.some((h) => safeEqual(h, presentedHash))) {
      const isLatest = safeEqual(session.usedTokenHashes.at(-1), presentedHash);
      const recent = session.rotatedAt && now.getTime() - session.rotatedAt.getTime() < REFRESH_RACE_GRACE_MS;
      if (isLatest && recent) throw ApiError.unauthorized('Session was just refreshed', 'REFRESH_RACE');
      // An already-used token came back: someone copied it. Kill the session.
      await revokeSessions([sessionId], 'refresh_token_reuse');
      await audit({
        action: 'auth.refresh_token_reuse',
        orgId: session.orgId,
        actorId: session.userId,
        req,
        meta: { sessionId },
      });
    }
    throw sessionEnded();
  }

  const user = await runAsSystem(() => User.findById(rotated.userId).select('status orgId').lean());
  if (!user || user.status !== 'active') {
    await revokeSessions([sessionId], 'user_inactive');
    throw sessionEnded();
  }

  const accessToken = await signAccessToken({
    userId: String(rotated.userId),
    orgId: String(rotated.orgId),
    sessionId,
  });
  return { accessToken, refreshToken: `${sessionId}.${nextSecret}`, expiresIn: accessTokenTtlSeconds };
}

/** Revokes the session only if the presented refresh token matches it. */
export async function logout(raw: string | undefined, req: Request): Promise<void> {
  const parsed = parseRefreshToken(raw);
  if (!parsed) return;
  const session = await Session.findById(parsed.sessionId).lean();
  if (!session || session.revokedAt || !safeEqual(session.tokenHash, sha256(parsed.secret))) return;
  await revokeSessions([parsed.sessionId], 'logout');
  await audit({ action: 'auth.logout', orgId: session.orgId, actorId: session.userId, req });
}

// ── Passwords & email verification ─────────────────────────────────────────

export async function forgotPassword(email: string, req: Request): Promise<void> {
  try {
    await consumeRateLimit(`forgot-email:${sha256(email)}`, 60 * 60, 3);
  } catch {
    return; // Silently drop: the response must look the same either way.
  }
  const user = await runAsSystem(() => User.findOne({ email, status: 'active' }).lean());
  if (!user) return;
  const token = await createAuthToken('reset_password', user, 30 * 60 * 1000);
  // Not awaited, so response time doesn't reveal whether the account exists.
  void sendMail(resetPasswordMessage(user.email, user.firstName, token));
  await audit({ action: 'auth.password_reset_requested', orgId: user.orgId, actorId: user._id, req });
}

export async function resetPassword(token: string, password: string, req: Request): Promise<void> {
  const record = await consumeAuthToken('reset_password', token);
  if (!record) throw ApiError.badRequest('This reset link is invalid or has expired. Request a new one.');
  const orgId = String(record.orgId);
  const userId = String(record.userId);
  await runInTenant(orgId, async () => {
    await User.updateOne(
      { _id: record.userId },
      {
        $set: {
          passwordHash: await hashPassword(password),
          passwordChangedAt: new Date(),
          failedLoginCount: 0,
          lockedUntil: null,
        },
      },
    );
    // Clicking the emailed link proves they own the address.
    await User.updateOne(
      { _id: record.userId, emailVerifiedAt: null },
      { $set: { emailVerifiedAt: new Date() } },
    );
  });
  await revokeAllUserSessions(userId, 'password_reset');
  await audit({ action: 'auth.password_reset', orgId, actorId: userId, req });
}

export async function verifyEmail(token: string): Promise<void> {
  const record = await consumeAuthToken('verify_email', token);
  if (!record) throw ApiError.badRequest('This verification link is invalid or has expired.');
  await runInTenant(String(record.orgId), () =>
    User.updateOne({ _id: record.userId, emailVerifiedAt: null }, { $set: { emailVerifiedAt: new Date() } }),
  );
  await invalidateUserPrincipals([String(record.userId)]);
}

export async function resendVerification(principal: Principal): Promise<void> {
  if (principal.emailVerified) return;
  await consumeRateLimit(
    `resend-verify:${principal.userId}`,
    60 * 60,
    3,
    'You can request 3 verification emails per hour.',
  );
  const user = await User.findById(principal.userId).lean();
  if (!user || user.emailVerifiedAt) return;
  const token = await createAuthToken('verify_email', user, DAY_MS);
  void sendMail(verifyEmailMessage(user.email, user.firstName, token));
}

export async function changePassword(
  principal: Principal,
  input: ChangePasswordInput,
  req: Request,
): Promise<void> {
  if (principal.impersonating) throw ApiError.forbidden("Platform admins can't change a member's password");
  const user = await User.findById(principal.userId).select('+passwordHash').lean();
  if (!user) throw sessionEnded();
  if (!(await verifyPassword(user.passwordHash, input.currentPassword))) {
    throw ApiError.validation({ currentPassword: ['Current password is incorrect'] });
  }
  await User.updateOne(
    { _id: user._id },
    { $set: { passwordHash: await hashPassword(input.newPassword), passwordChangedAt: new Date() } },
  );
  await revokeAllUserSessions(principal.userId, 'password_changed', principal.sessionId);
  await audit({ action: 'auth.password_changed', orgId: principal.orgId, actorId: principal.userId, req });
}

// ── Active sessions ────────────────────────────────────────────────────────

export async function listSessions(principal: Principal): Promise<SessionDTO[]> {
  const sessions = await Session.find({
    userId: principal.userId,
    revokedAt: null,
    expiresAt: { $gt: new Date() },
  })
    .sort({ lastUsedAt: -1 })
    .lean();
  return sessions.map((s) => ({
    id: String(s._id),
    ...describeUserAgent(s.userAgent),
    ip: s.ip,
    createdAt: s.createdAt.toISOString(),
    lastUsedAt: s.lastUsedAt.toISOString(),
    current: String(s._id) === principal.sessionId,
  }));
}

export async function revokeSession(principal: Principal, sessionId: string, req: Request): Promise<void> {
  const session = await Session.findOne({ _id: sessionId, userId: principal.userId, revokedAt: null }).lean();
  if (!session) throw ApiError.notFound('Session');
  await revokeSessions([sessionId], 'revoked_by_user');
  await audit({
    action: 'auth.session_revoked',
    orgId: principal.orgId,
    actorId: principal.userId,
    req,
    meta: { sessionId },
  });
}

export async function revokeOtherSessions(principal: Principal, req: Request): Promise<void> {
  await revokeAllUserSessions(principal.userId, 'revoked_by_user', principal.sessionId);
  await audit({
    action: 'auth.other_sessions_revoked',
    orgId: principal.orgId,
    actorId: principal.userId,
    req,
  });
}

export { revokeAllUserSessions };

// ── Invites (public side) ──────────────────────────────────────────────────

async function findPendingInvite(token: string) {
  return runAsSystem(() =>
    Invite.findOne({ tokenHash: sha256(token), status: 'pending', expiresAt: { $gt: new Date() } }).lean(),
  );
}

const invalidInvite = () =>
  ApiError.badRequest('This invite link is invalid or has expired. Ask for a new one.');

export async function previewInvite(token: string): Promise<InvitePreview> {
  const invite = await findPendingInvite(token);
  if (!invite) throw invalidInvite();
  return runAsSystem(async () => {
    const [org, role, inviter] = await Promise.all([
      Organization.findById(invite.orgId).select('name').lean(),
      Role.findById(invite.roleId).select('name').lean(),
      invite.invitedBy ? User.findById(invite.invitedBy).select('firstName lastName').lean() : null,
    ]);
    if (!org) throw invalidInvite();
    return {
      email: invite.email,
      organizationName: org.name,
      invitedBy: inviter ? fullName(inviter) : null,
      roleName: role?.name ?? 'Member',
    };
  });
}

export async function acceptInvite(input: AcceptInviteInput, req: Request): Promise<AuthResult> {
  const pending = await findPendingInvite(input.token);
  if (!pending) throw invalidInvite();
  if (await runAsSystem(() => User.exists({ email: pending.email }))) {
    throw ApiError.conflict('An account with this email already exists. Sign in instead.');
  }
  const orgId = String(pending.orgId);

  return runInTenant(orgId, async () => {
    const org = await runAsSystem(() => Organization.findById(orgId).select('plan status').lean());
    if (!org || org.status !== 'active') throw invalidInvite();
    const activeUsers = await User.countDocuments({ status: 'active' });
    assertWithinLimit(org.plan, 'maxUsers', activeUsers, 1, 'members');

    // Consume the invite atomically: a link can only ever create one account.
    const invite = await Invite.findOneAndUpdate(
      { _id: pending._id, status: 'pending', expiresAt: { $gt: new Date() } },
      { $set: { status: 'accepted', acceptedAt: new Date() } },
      { returnDocument: 'after' },
    ).lean();
    if (!invite) throw invalidInvite();

    const role =
      (await Role.findById(invite.roleId).lean()) ?? (await Role.findOne({ key: 'sales_rep' }).lean());
    if (!role) throw invalidInvite();

    let user;
    try {
      user = await User.create({
        email: invite.email,
        firstName: input.firstName,
        lastName: input.lastName,
        passwordHash: await hashPassword(input.password),
        roleId: role._id,
        emailVerifiedAt: new Date(),
      });
    } catch (err) {
      await Invite.updateOne({ _id: invite._id }, { $set: { status: 'pending', acceptedAt: null } });
      throw err;
    }

    await recordActivity({
      type: 'member.joined',
      entityType: 'member',
      entityId: user._id,
      entityLabel: fullName(user),
      actorId: user._id,
    });
    const tokens = await createSession(user, req);
    await audit({
      action: 'member.joined',
      orgId,
      actorId: user._id,
      req,
      meta: { inviteId: String(invite._id) },
    });
    return { ...tokens, me: await buildMe(user.id, orgId) };
  });
}
