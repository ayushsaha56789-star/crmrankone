import type { RoleDTO } from '@rankone/shared';
import type { RoleDoc } from './role.model.js';

export function toRoleDTO(role: RoleDoc, memberCount?: number): RoleDTO {
  return {
    id: String(role._id),
    key: role.key ?? null,
    name: role.name,
    description: role.description ?? null,
    permissions: [...role.permissions],
    dataScope: role.dataScope,
    isSystem: role.isSystem,
    ...(memberCount !== undefined ? { memberCount } : {}),
    createdAt: role.createdAt.toISOString(),
  };
}
