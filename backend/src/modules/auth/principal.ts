import type { Request } from 'express';
import {
  ORG_OVERRIDE_HEADER,
  PERMISSIONS,
  type DataScope,
  type Permission,
  type Plan,
} from '@rankone/shared';
import { cache } from '../../lib/cache.js';
import { runAsSystem } from '../../lib/context.js';
import { ApiError } from '../../lib/errors.js';
import type { AccessClaims } from '../../lib/jwt.js';
import { audit } from '../audit/audit.service.js';
import { Organization } from '../organizations/organization.model.js';
import { Role } from '../roles/role.model.js';
import { User } from '../users/user.model.js';
import { Session } from './session.model.js';

/** Who is calling, what they may do, and which records they may see. */
export interface Principal {
  userId: string;
  /** Workspace the request acts in (differs from homeOrgId when a platform admin impersonates). */
  orgId: string;
  homeOrgId: string;
  sessionId: string;
  roleId: string;
  permissions: Set<Permission>;
  dataScope: DataScope;
  isOwner: boolean;
  isPlatformAdmin: boolean;
  emailVerified: boolean;
  plan: Plan;
  impersonating: boolean;
}

interface CachedPrincipal {
  userId: string;
  orgId: string;
  sessionId: string;
  roleId: string;
  permissions: Permission[];
  dataScope: DataScope;
  isOwner: boolean;
  isPlatformAdmin: boolean;
  emailVerified: boolean;
  plan: Plan;
}

/**
 * Short TTL bounds staleness; explicit invalidation (logout, role change,
 * deactivation) makes revocation take effect on the very next request.
 */
const PRINCIPAL_TTL_SECONDS = 60;
const key = (sessionId: string) => `principal:${sessionId}`;

const sessionEnded = () =>
  ApiError.unauthorized('Your session has ended. Please sign in again.', 'SESSION_REVOKED');

async function loadFromDatabase(claims: AccessClaims): Promise<CachedPrincipal> {
  return runAsSystem(async () => {
    const session = await Session.findById(claims.sessionId).lean();
    if (
      !session ||
      session.revokedAt ||
      session.expiresAt <= new Date() ||
      String(session.userId) !== claims.userId
    ) {
      throw sessionEnded();
    }
    const user = await User.findById(claims.userId).lean();
    if (!user || user.status !== 'active' || String(user.orgId) !== claims.orgId) throw sessionEnded();
    const [role, org] = await Promise.all([
      Role.findOne({ _id: user.roleId, orgId: user.orgId }).lean(),
      Organization.findById(user.orgId).lean(),
    ]);
    if (!role || !org || org.status !== 'active') throw sessionEnded();
    return {
      userId: claims.userId,
      orgId: claims.orgId,
      sessionId: claims.sessionId,
      roleId: String(role._id),
      permissions: role.permissions,
      dataScope: role.dataScope,
      isOwner: user.isOwner,
      isPlatformAdmin: user.isPlatformAdmin,
      emailVerified: Boolean(user.emailVerifiedAt),
      plan: org.plan,
    };
  });
}

export async function resolvePrincipal(claims: AccessClaims, req: Request): Promise<Principal> {
  let cached = await cache().get<CachedPrincipal>(key(claims.sessionId));
  if (!cached) {
    cached = await loadFromDatabase(claims);
    await cache().set(key(claims.sessionId), cached, PRINCIPAL_TTL_SECONDS);
  }
  if (cached.userId !== claims.userId || cached.orgId !== claims.orgId) throw sessionEnded();

  const base: Principal = {
    ...cached,
    homeOrgId: cached.orgId,
    permissions: new Set(cached.permissions),
    impersonating: false,
  };

  const override = req.get(ORG_OVERRIDE_HEADER);
  if (!override || override === cached.orgId) return base;

  // Only platform admins may act inside another workspace, and it is audited.
  if (!cached.isPlatformAdmin) throw ApiError.forbidden();
  if (!/^[a-f\d]{24}$/i.test(override)) throw ApiError.badRequest('Invalid organization id');
  const org = await runAsSystem(() => Organization.findById(override).select('plan status').lean());
  if (!org) throw ApiError.notFound('Organization');

  const auditKey = `impersonation-audited:${cached.sessionId}:${override}`;
  if (!(await cache().get(auditKey))) {
    await cache().set(auditKey, 1, 3600);
    await audit({
      action: 'platform.impersonate',
      orgId: override,
      actorId: cached.userId,
      req,
      meta: { homeOrgId: cached.orgId },
    });
  }

  return {
    ...base,
    orgId: override,
    permissions: new Set(PERMISSIONS),
    dataScope: 'org',
    plan: org.plan,
    impersonating: true,
  };
}

export async function invalidatePrincipals(sessionIds: string[]): Promise<void> {
  if (sessionIds.length) await cache().del(...sessionIds.map(key));
}

/** Call after changing a user's role, status or verification state. */
export async function invalidateUserPrincipals(userIds: string[]): Promise<void> {
  if (!userIds.length) return;
  const sessions = await Session.find({ userId: { $in: userIds }, revokedAt: null })
    .select('_id')
    .lean();
  await invalidatePrincipals(sessions.map((s) => String(s._id)));
}
