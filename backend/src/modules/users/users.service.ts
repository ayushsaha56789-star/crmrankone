import type { Request } from 'express';
import type { z } from 'zod';
import type {
  InviteDTO,
  inviteMemberSchema,
  MemberDTO,
  memberListQuerySchema,
  updateMemberSchema,
  updateProfileSchema,
  UserDTO,
} from '@rankone/shared';
import { runAsSystem } from '../../lib/context.js';
import { randomToken, sha256 } from '../../lib/crypto.js';
import { ApiError } from '../../lib/errors.js';
import { escapeRegex } from '../../lib/http.js';
import { sendMail } from '../../lib/mailer.js';
import { assertWithinLimit } from '../../lib/plan.js';
import { recordActivity } from '../activity/activity.service.js';
import { audit } from '../audit/audit.service.js';
import { revokeAllUserSessions } from '../auth/auth.service.js';
import { inviteMessage } from '../auth/emails.js';
import { invalidateUserPrincipals, type Principal } from '../auth/principal.js';
import { getOrgSettings } from '../organizations/organizations.service.js';
import { Role } from '../roles/role.model.js';
import { assertCanGrant } from '../roles/roles.service.js';
import { Invite, type InviteDoc } from './invite.model.js';
import { fullName, toMemberDTO, toUserDTO, toUserRef } from './user.mapper.js';
import { User } from './user.model.js';

type MemberListQuery = z.output<typeof memberListQuerySchema>;
type UpdateMember = z.output<typeof updateMemberSchema>;
type UpdateProfile = z.output<typeof updateProfileSchema>;
type InviteMember = z.output<typeof inviteMemberSchema>;

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

// ── Members ────────────────────────────────────────────────────────────────

export async function listMembers(query: MemberListQuery): Promise<MemberDTO[]> {
  const filter: Record<string, unknown> = {};
  if (query.status) filter.status = query.status;
  if (query.q) {
    const re = new RegExp(escapeRegex(query.q), 'i');
    filter.$or = [{ firstName: re }, { lastName: re }, { email: re }];
  }
  const users = await User.find(filter)
    .sort({ status: 1, firstName: 1, lastName: 1 })
    .limit(500)
    .populate('roleId', 'name')
    .lean();
  return users.map((u) => toMemberDTO(u));
}

export async function updateProfile(principal: Principal, input: UpdateProfile): Promise<UserDTO> {
  if (principal.impersonating) throw ApiError.forbidden("Platform admins can't edit a member's profile");
  const user = await User.findByIdAndUpdate(
    principal.userId,
    { $set: input },
    { returnDocument: 'after', runValidators: true },
  ).lean();
  if (!user) throw ApiError.notFound('User');
  return toUserDTO(user);
}

export async function updateMember(
  principal: Principal,
  id: string,
  input: UpdateMember,
  req: Request,
): Promise<MemberDTO> {
  if (id === principal.userId) throw ApiError.forbidden("You can't change your own role or status");
  const user = await User.findById(id);
  if (!user) throw ApiError.notFound('Member');
  if (user.isOwner) throw ApiError.forbidden("The workspace owner's role and status can't be changed");

  const changes: Record<string, { from: unknown; to: unknown }> = {};
  if (input.roleId && input.roleId !== String(user.roleId)) {
    const role = await Role.findById(input.roleId).lean();
    if (!role) throw ApiError.validation({ roleId: ['Role not found'] });
    assertCanGrant(principal, role.permissions);
    changes.roleId = { from: String(user.roleId), to: input.roleId };
    user.roleId = role._id;
  }
  if (input.status && input.status !== user.status) {
    if (input.status === 'active') {
      const active = await User.countDocuments({ status: 'active' });
      assertWithinLimit(principal.plan, 'maxUsers', active, 1, 'members');
    }
    changes.status = { from: user.status, to: input.status };
    user.status = input.status;
  }
  await user.save();

  if (changes.status?.to === 'deactivated') await revokeAllUserSessions(id, 'deactivated');
  await invalidateUserPrincipals([id]);
  if (Object.keys(changes).length) {
    await audit({
      action: 'member.updated',
      orgId: principal.orgId,
      actorId: principal.userId,
      req,
      meta: { memberId: id, changes },
    });
  }
  const populated = await User.findById(id).populate('roleId', 'name').lean();
  return toMemberDTO(populated!);
}

// ── Invites ────────────────────────────────────────────────────────────────

async function toInviteDTO(invite: InviteDoc): Promise<InviteDTO> {
  const [role, inviter] = await Promise.all([
    Role.findById(invite.roleId).select('name').lean(),
    invite.invitedBy ? User.findById(invite.invitedBy).select('firstName lastName email').lean() : null,
  ]);
  return {
    id: String(invite._id),
    email: invite.email,
    role: { id: String(invite.roleId), name: role?.name ?? 'Deleted role' },
    invitedBy: toUserRef(inviter),
    expiresAt: invite.expiresAt.toISOString(),
    createdAt: invite.createdAt.toISOString(),
  };
}

async function sendInviteEmail(principal: Principal, email: string, token: string) {
  const [inviter, settings] = await Promise.all([
    User.findById(principal.userId).select('firstName lastName').lean(),
    getOrgSettings(principal.orgId),
  ]);
  void sendMail(inviteMessage(email, inviter ? fullName(inviter) : 'A teammate', settings.name, token));
}

export async function listInvites(): Promise<InviteDTO[]> {
  const invites = await Invite.find({ status: 'pending' }).sort({ createdAt: -1 }).limit(200).lean();
  return Promise.all(invites.map(toInviteDTO));
}

export async function createInvite(
  principal: Principal,
  input: InviteMember,
  req: Request,
): Promise<InviteDTO> {
  const role = await Role.findById(input.roleId).lean();
  if (!role) throw ApiError.validation({ roleId: ['Role not found'] });
  assertCanGrant(principal, role.permissions);

  const [activeUsers, pendingInvites] = await Promise.all([
    User.countDocuments({ status: 'active' }),
    Invite.countDocuments({ status: 'pending', expiresAt: { $gt: new Date() } }),
  ]);
  assertWithinLimit(
    principal.plan,
    'maxUsers',
    activeUsers + pendingInvites,
    1,
    'members (including pending invites)',
  );

  const existing = await runAsSystem(() => User.findOne({ email: input.email }).select('orgId').lean());
  if (existing) {
    throw ApiError.conflict(
      String(existing.orgId) === principal.orgId
        ? 'This person is already a member of the workspace.'
        : 'This email already belongs to an account in another workspace.',
      { field: 'email' },
    );
  }
  // Expired pending invites for the same email are cleared so a fresh one can be sent.
  await Invite.updateMany(
    { email: input.email, status: 'pending', expiresAt: { $lte: new Date() } },
    { $set: { status: 'revoked' } },
  );
  if (await Invite.exists({ email: input.email, status: 'pending' })) {
    throw ApiError.conflict('An invite is already pending for this email. Resend it instead.', {
      field: 'email',
    });
  }

  const token = randomToken(32);
  const invite = await Invite.create({
    email: input.email,
    roleId: role._id,
    invitedBy: principal.userId,
    tokenHash: sha256(token),
    expiresAt: new Date(Date.now() + INVITE_TTL_MS),
  });
  await sendInviteEmail(principal, invite.email, token);
  await recordActivity({
    type: 'member.invited',
    entityType: 'member',
    entityId: invite._id,
    entityLabel: invite.email,
    actorId: principal.userId,
  });
  await audit({
    action: 'member.invited',
    orgId: principal.orgId,
    actorId: principal.userId,
    req,
    meta: { email: invite.email, roleId: input.roleId },
  });
  return toInviteDTO(invite.toObject());
}

export async function resendInvite(principal: Principal, id: string, req: Request): Promise<InviteDTO> {
  const token = randomToken(32);
  const invite = await Invite.findOneAndUpdate(
    { _id: id, status: 'pending' },
    { $set: { tokenHash: sha256(token), expiresAt: new Date(Date.now() + INVITE_TTL_MS) } },
    { returnDocument: 'after' },
  ).lean();
  if (!invite) throw ApiError.notFound('Invite');
  await sendInviteEmail(principal, invite.email, token);
  await audit({
    action: 'member.invite_resent',
    orgId: principal.orgId,
    actorId: principal.userId,
    req,
    meta: { inviteId: id },
  });
  return toInviteDTO(invite);
}

export async function revokeInvite(principal: Principal, id: string, req: Request): Promise<void> {
  const result = await Invite.updateOne({ _id: id, status: 'pending' }, { $set: { status: 'revoked' } });
  if (!result.matchedCount) throw ApiError.notFound('Invite');
  await audit({
    action: 'member.invite_revoked',
    orgId: principal.orgId,
    actorId: principal.userId,
    req,
    meta: { inviteId: id },
  });
}
