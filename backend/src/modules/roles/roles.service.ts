import type { Request } from 'express';
import type { z } from 'zod';
import {
  SYSTEM_ROLES,
  type Permission,
  type roleInputSchema,
  type roleUpdateSchema,
  type RoleDTO,
} from '@rankone/shared';
import { runAsSystem } from '../../lib/context.js';
import { ApiError } from '../../lib/errors.js';
import { assertFeature, assertWithinLimit } from '../../lib/plan.js';
import { audit } from '../audit/audit.service.js';
import type { Principal } from '../auth/principal.js';
import { invalidateUserPrincipals } from '../auth/principal.js';
import { Invite } from '../users/invite.model.js';
import { User } from '../users/user.model.js';
import { toRoleDTO } from './role.mapper.js';
import { Role, type RoleDoc } from './role.model.js';

type RoleInput = z.output<typeof roleInputSchema>;
type RoleUpdate = z.output<typeof roleUpdateSchema>;

/** Creates the built-in roles for a new workspace (runs inside its tenant context). */
export async function seedSystemRoles(): Promise<RoleDoc[]> {
  return Role.insertMany(
    SYSTEM_ROLES.map((r) => ({
      key: r.key,
      name: r.name,
      description: r.description,
      permissions: r.permissions,
      dataScope: r.dataScope,
      isSystem: true,
    })),
  );
}

/**
 * Brings the built-in roles of every workspace in line with SYSTEM_ROLES, so
 * permissions added in a release (e.g. contacts) reach existing workspaces.
 * Built-in roles are read-only, so no customer change is overwritten. Runs at
 * startup; idempotent. Cached principals pick the change up within a minute.
 */
export async function syncSystemRoles(): Promise<number> {
  return runAsSystem(async () => {
    let modified = 0;
    for (const role of SYSTEM_ROLES) {
      const result = await Role.updateMany(
        {
          isSystem: true,
          key: role.key,
          $or: [
            { permissions: { $ne: role.permissions } },
            { dataScope: { $ne: role.dataScope } },
            { name: { $ne: role.name } },
            { description: { $ne: role.description } },
          ],
        },
        {
          $set: {
            permissions: role.permissions,
            dataScope: role.dataScope,
            name: role.name,
            description: role.description,
          },
        },
      );
      modified += result.modifiedCount;
    }
    return modified;
  });
}

/** Nobody can grant permissions they don't hold themselves (prevents privilege escalation). */
export function assertCanGrant(principal: Principal, permissions: readonly Permission[]) {
  const missing = permissions.filter((p) => !principal.permissions.has(p));
  if (missing.length) {
    throw ApiError.forbidden("You can't grant permissions you don't have yourself");
  }
}

export async function listRoles(): Promise<RoleDTO[]> {
  const [roles, counts] = await Promise.all([
    Role.find().sort({ isSystem: -1, createdAt: 1 }).lean(),
    User.aggregate<{ _id: unknown; count: number }>([
      { $match: { status: 'active' } },
      { $group: { _id: '$roleId', count: { $sum: 1 } } },
    ]),
  ]);
  const byRole = new Map(counts.map((c) => [String(c._id), c.count]));
  return roles.map((r) => toRoleDTO(r, byRole.get(String(r._id)) ?? 0));
}

export async function createRole(principal: Principal, input: RoleInput, req: Request): Promise<RoleDTO> {
  assertFeature(principal.plan, 'customRoles');
  const customCount = await Role.countDocuments({ isSystem: false });
  assertWithinLimit(principal.plan, 'maxCustomRoles', customCount, 1, 'custom roles');
  assertCanGrant(principal, input.permissions);
  const role = await Role.create({ ...input, isSystem: false, key: null });
  await audit({
    action: 'role.created',
    orgId: principal.orgId,
    actorId: principal.userId,
    req,
    meta: { roleId: role.id, name: role.name },
  });
  return toRoleDTO(role.toObject(), 0);
}

export async function updateRole(
  principal: Principal,
  id: string,
  input: RoleUpdate,
  req: Request,
): Promise<RoleDTO> {
  const role = await Role.findById(id);
  if (!role) throw ApiError.notFound('Role');
  if (role.isSystem) throw ApiError.forbidden('Built-in roles are read-only. Create a custom role instead.');
  if (input.permissions) assertCanGrant(principal, input.permissions);
  role.set(input);
  await role.save();
  const members = await User.find({ roleId: role._id }).select('_id').lean();
  await invalidateUserPrincipals(members.map((m) => String(m._id)));
  await audit({
    action: 'role.updated',
    orgId: principal.orgId,
    actorId: principal.userId,
    req,
    meta: { roleId: id, changes: Object.keys(input) },
  });
  return toRoleDTO(role.toObject(), members.length);
}

export async function deleteRole(principal: Principal, id: string, req: Request): Promise<void> {
  const role = await Role.findById(id).lean();
  if (!role) throw ApiError.notFound('Role');
  if (role.isSystem) throw ApiError.forbidden("Built-in roles can't be deleted");
  const [members, invites] = await Promise.all([
    User.countDocuments({ roleId: role._id }),
    Invite.countDocuments({ roleId: role._id, status: 'pending' }),
  ]);
  if (members || invites) {
    throw ApiError.conflict(
      `Move ${members} member(s) and ${invites} pending invite(s) to another role before deleting it.`,
      { members, invites },
    );
  }
  await Role.deleteOne({ _id: role._id });
  await audit({
    action: 'role.deleted',
    orgId: principal.orgId,
    actorId: principal.userId,
    req,
    meta: { roleId: id, name: role.name },
  });
}
