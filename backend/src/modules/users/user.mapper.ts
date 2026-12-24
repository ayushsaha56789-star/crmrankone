import type { MemberDTO, UserDTO, UserRef } from '@rankone/shared';
import type { UserDoc } from './user.model.js';

type UserLike = Pick<
  UserDoc,
  | '_id'
  | 'email'
  | 'firstName'
  | 'lastName'
  | 'title'
  | 'phone'
  | 'timezone'
  | 'status'
  | 'emailVerifiedAt'
  | 'isOwner'
  | 'isPlatformAdmin'
  | 'roleId'
  | 'lastLoginAt'
  | 'createdAt'
>;

export function fullName(user: { firstName: string; lastName?: string | null }): string {
  return [user.firstName, user.lastName].filter(Boolean).join(' ');
}

/** Explicit allow-list mapping: new model fields never leak to clients by accident. */
export function toUserDTO(user: UserLike): UserDTO {
  return {
    id: String(user._id),
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    fullName: fullName(user),
    title: user.title ?? null,
    phone: user.phone ?? null,
    timezone: user.timezone ?? null,
    status: user.status,
    emailVerified: Boolean(user.emailVerifiedAt),
    isOwner: user.isOwner,
    isPlatformAdmin: user.isPlatformAdmin,
    roleId: String(
      user.roleId && typeof user.roleId === 'object' && '_id' in user.roleId ? user.roleId._id : user.roleId,
    ),
    lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
    createdAt: user.createdAt.toISOString(),
  };
}

export function toMemberDTO(user: UserLike & { roleId: unknown }): MemberDTO {
  const role = user.roleId as { _id?: unknown; name?: string } | null;
  return {
    ...toUserDTO(user as UserLike),
    role: { id: String(role?._id ?? user.roleId), name: role?.name ?? 'Unknown role' },
  };
}

/** Maps a populated user reference (or anything else) to a small UserRef. */
export function toUserRef(value: unknown): UserRef | null {
  if (!value || typeof value !== 'object' || !('firstName' in value)) return null;
  const u = value as { _id: unknown; firstName: string; lastName?: string | null; email: string };
  return { id: String(u._id), fullName: fullName(u), email: u.email };
}
