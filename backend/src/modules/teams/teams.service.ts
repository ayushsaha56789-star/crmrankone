import type { Request } from 'express';
import { Types } from 'mongoose';
import type { z } from 'zod';
import type { TeamDTO, teamInputSchema, teamUpdateSchema } from '@rankone/shared';
import { cache } from '../../lib/cache.js';
import { ApiError } from '../../lib/errors.js';
import { assertFeature } from '../../lib/plan.js';
import { audit } from '../audit/audit.service.js';
import type { Principal } from '../auth/principal.js';
import { toUserRef } from '../users/user.mapper.js';
import { User } from '../users/user.model.js';
import { Team, type TeamDoc } from './team.model.js';

type TeamInput = z.output<typeof teamInputSchema>;
type TeamUpdate = z.output<typeof teamUpdateSchema>;

// Bumping the version invalidates every cached team scope in the org at once.
const versionKey = (orgId: string) => `team-version:${orgId}`;

async function bumpVersion(orgId: string) {
  await cache().incr(versionKey(orgId), 7 * 24 * 3600);
}

/**
 * User ids whose records a "team" scoped user can see: themselves plus everyone
 * in any team they manage or belong to. Cached per org-version for 2 minutes.
 */
export async function teamScopeUserIds(principal: Principal): Promise<Types.ObjectId[]> {
  const version = (await cache().get<number>(versionKey(principal.orgId))) ?? 0;
  const key = `team-scope:${principal.orgId}:${version}:${principal.userId}`;
  let ids = await cache().get<string[]>(key);
  if (!ids) {
    const teams = await Team.find({
      $or: [{ managerIds: principal.userId }, { memberIds: principal.userId }],
    })
      .select('managerIds memberIds')
      .lean();
    const set = new Set<string>([principal.userId]);
    for (const team of teams) for (const id of [...team.managerIds, ...team.memberIds]) set.add(String(id));
    ids = [...set];
    await cache().set(key, ids, 120);
  }
  return ids.map((id) => new Types.ObjectId(id));
}

function toTeamDTO(team: TeamDoc & { managerIds: unknown[]; memberIds: unknown[] }): TeamDTO {
  return {
    id: String(team._id),
    name: team.name,
    description: team.description ?? null,
    managers: team.managerIds.map(toUserRef).filter((u) => u !== null),
    members: team.memberIds.map(toUserRef).filter((u) => u !== null),
    createdAt: team.createdAt.toISOString(),
  };
}

async function assertMembersExist(ids: string[]) {
  if (!ids.length) return;
  const found = await User.countDocuments({ _id: { $in: ids } });
  if (found !== ids.length)
    throw ApiError.validation({ memberIds: ['Some selected people are not in this workspace'] });
}

async function loadTeam(id: string) {
  const team = await Team.findById(id)
    .populate('managerIds', 'firstName lastName email')
    .populate('memberIds', 'firstName lastName email')
    .lean();
  if (!team) throw ApiError.notFound('Team');
  return toTeamDTO(team as TeamDoc & { managerIds: unknown[]; memberIds: unknown[] });
}

export async function listTeams(): Promise<TeamDTO[]> {
  const teams = await Team.find()
    .sort({ name: 1 })
    .populate('managerIds', 'firstName lastName email')
    .populate('memberIds', 'firstName lastName email')
    .lean();
  return teams.map((t) => toTeamDTO(t as TeamDoc & { managerIds: unknown[]; memberIds: unknown[] }));
}

export async function createTeam(principal: Principal, input: TeamInput, req: Request): Promise<TeamDTO> {
  assertFeature(principal.plan, 'teams');
  await assertMembersExist([...input.managerIds, ...input.memberIds]);
  const team = await Team.create(input);
  await bumpVersion(principal.orgId);
  await audit({
    action: 'team.created',
    orgId: principal.orgId,
    actorId: principal.userId,
    req,
    meta: { teamId: team.id, name: team.name },
  });
  return loadTeam(team.id);
}

export async function updateTeam(
  principal: Principal,
  id: string,
  input: TeamUpdate,
  req: Request,
): Promise<TeamDTO> {
  assertFeature(principal.plan, 'teams');
  await assertMembersExist([...(input.managerIds ?? []), ...(input.memberIds ?? [])]);
  const result = await Team.updateOne({ _id: id }, { $set: input }, { runValidators: true });
  if (!result.matchedCount) throw ApiError.notFound('Team');
  await bumpVersion(principal.orgId);
  await audit({
    action: 'team.updated',
    orgId: principal.orgId,
    actorId: principal.userId,
    req,
    meta: { teamId: id, changes: Object.keys(input) },
  });
  return loadTeam(id);
}

export async function deleteTeam(principal: Principal, id: string, req: Request): Promise<void> {
  const result = await Team.deleteOne({ _id: id });
  if (!result.deletedCount) throw ApiError.notFound('Team');
  await bumpVersion(principal.orgId);
  await audit({
    action: 'team.deleted',
    orgId: principal.orgId,
    actorId: principal.userId,
    req,
    meta: { teamId: id },
  });
}
