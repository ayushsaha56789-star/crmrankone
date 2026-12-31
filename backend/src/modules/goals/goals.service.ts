import { Types, type QueryFilter } from 'mongoose';
import type { z } from 'zod';
import {
  GOAL_HARD_LIMIT,
  GOAL_METRIC_INFO,
  goalCreateSchema,
  type GoalAssigneeType,
  type GoalDTO,
  type goalUpdateSchema,
} from '@rankone/shared';
import { ApiError } from '../../lib/errors.js';
import { zodFieldErrors } from '../../middleware/endpoint.js';
import { scopeUserIds } from '../access/scope.js';
import type { Principal } from '../auth/principal.js';
import { getOrgSettings } from '../organizations/organizations.service.js';
import { Pipeline } from '../pipelines/pipeline.model.js';
import { Team, type TeamDoc } from '../teams/team.model.js';
import { fullName, toUserRef } from '../users/user.mapper.js';
import { User } from '../users/user.model.js';
import { Goal, type GoalDoc } from './goal.model.js';
import { computeProgress } from './progress.js';

type GoalCreate = z.output<typeof goalCreateSchema>;
type GoalUpdate = z.output<typeof goalUpdateSchema>;

const oid = (id: string | Types.ObjectId) => new Types.ObjectId(String(id));

/** Teams, with who's in them. Loaded once per request: workspaces have few teams. */
interface TeamIndex {
  byId: Map<string, TeamDoc>;
  /** Teams the caller belongs to (as member or manager). */
  mine: Set<string>;
  /** Teams the caller manages. */
  managed: Set<string>;
}

async function teamIndex(principal: Principal): Promise<TeamIndex> {
  const teams = await Team.find().select('name managerIds memberIds').lean();
  const me = principal.userId;
  const has = (ids: Types.ObjectId[]) => ids.some((id) => String(id) === me);
  return {
    byId: new Map(teams.map((t) => [String(t._id), t])),
    mine: new Set(teams.filter((t) => has(t.memberIds) || has(t.managerIds)).map((t) => String(t._id))),
    managed: new Set(teams.filter((t) => has(t.managerIds)).map((t) => String(t._id))),
  };
}

const teamPeople = (team: TeamDoc) =>
  [...new Set([...team.managerIds, ...team.memberIds].map(String))].map(oid);

/**
 * Goals the caller can see: the workspace's, their teams', their own, and
 * those of the people in their data scope. Anyone with the org scope sees all.
 */
async function visibleFilter(principal: Principal, teams: TeamIndex): Promise<QueryFilter<GoalDoc>> {
  const people = await scopeUserIds(principal);
  if (!people) return {};
  return {
    $or: [
      { assigneeType: 'workspace' },
      { assigneeType: 'team', assigneeId: { $in: [...teams.mine].map(oid) } },
      { assigneeType: 'user', assigneeId: { $in: people } },
      { createdBy: oid(principal.userId) },
    ],
  };
}

/**
 * Who may set a goal for whom. Everyone may set their own goals. Setting one
 * for others needs goals:manage and reach: the workspace needs the org scope,
 * a team needs the org scope or managing it, a person must be in the caller's scope.
 */
async function canAssign(
  principal: Principal,
  assignee: { type: GoalAssigneeType; id: string | null },
  teams: TeamIndex,
): Promise<boolean> {
  if (assignee.type === 'user' && assignee.id === principal.userId) return true;
  if (!principal.permissions.has('goals:manage')) return false;
  if (principal.dataScope === 'org') return true;
  if (assignee.type === 'workspace') return false;
  if (assignee.type === 'team') return Boolean(assignee.id && teams.managed.has(assignee.id));
  const people = await scopeUserIds(principal);
  return people === null || people.some((id) => String(id) === assignee.id);
}

const assigneeOf = (goal: Pick<GoalDoc, 'assigneeType' | 'assigneeId'>) => ({
  type: goal.assigneeType,
  id: goal.assigneeId ? String(goal.assigneeId) : null,
});

async function assertAssignee(assignee: { type: GoalAssigneeType; id: string | null }, teams: TeamIndex) {
  if (assignee.type === 'team' && (!assignee.id || !teams.byId.has(assignee.id))) {
    throw ApiError.validation({ 'assignee.id': ['Choose one of your teams'] });
  }
  if (assignee.type === 'user' && !(await User.exists({ _id: assignee.id, status: 'active' }))) {
    throw ApiError.validation({ 'assignee.id': ['Choose an active member of this workspace'] });
  }
}

async function assertPipeline(metric: GoalDoc['metric'], pipelineId: string | null | undefined) {
  if (!pipelineId) return;
  if (!GOAL_METRIC_INFO[metric].deals) {
    throw ApiError.validation({ pipelineId: ['Only deal goals can be narrowed to a pipeline'] });
  }
  if (!(await Pipeline.exists({ _id: pipelineId }))) {
    throw ApiError.validation({ pipelineId: ['Choose one of your pipelines'] });
  }
}

async function toDTOs(principal: Principal, goals: GoalDoc[], teams: TeamIndex): Promise<GoalDTO[]> {
  if (!goals.length) return [];
  const { timezone, name: orgName } = await getOrgSettings(principal.orgId);
  const now = new Date();
  const userIds = new Set<string>();
  for (const g of goals) {
    if (g.assigneeType === 'user' && g.assigneeId) userIds.add(String(g.assigneeId));
    if (g.createdBy) userIds.add(String(g.createdBy));
  }
  const pipelineIds = [...new Set(goals.map((g) => g.pipelineId && String(g.pipelineId)).filter(Boolean))];
  const [users, pipelines] = await Promise.all([
    User.find({ _id: { $in: [...userIds].map(oid) } })
      .select('firstName lastName email')
      .lean(),
    Pipeline.find({ _id: { $in: pipelineIds.map((id) => oid(id!)) } })
      .select('name')
      .lean(),
  ]);
  const userById = new Map(users.map((u) => [String(u._id), u]));
  const pipelineById = new Map(pipelines.map((p) => [String(p._id), p]));

  return Promise.all(
    goals.map(async (goal) => {
      const assignee = assigneeOf(goal);
      let label = orgName ? `Everyone at ${orgName}` : 'Everyone';
      let people: Types.ObjectId[] | null = null;
      if (assignee.type === 'team') {
        const team = assignee.id ? teams.byId.get(assignee.id) : undefined;
        label = team?.name ?? 'Deleted team';
        people = team ? teamPeople(team) : [];
      } else if (assignee.type === 'user') {
        const user = assignee.id ? userById.get(assignee.id) : undefined;
        label = user ? fullName(user) : 'Former member';
        people = assignee.id ? [oid(assignee.id)] : [];
      }
      const pipeline = goal.pipelineId ? pipelineById.get(String(goal.pipelineId)) : undefined;
      const progress = await computeProgress(
        goal,
        { metric: goal.metric, people, pipelineId: pipeline ? pipeline._id : null },
        now,
        timezone || 'UTC',
      );
      return {
        id: String(goal._id),
        name: goal.name,
        metric: goal.metric,
        target: goal.target,
        period: goal.period,
        startDate: goal.startDate ?? null,
        endDate: goal.endDate ?? null,
        assignee: { ...assignee, label },
        pipeline: pipeline ? { id: String(pipeline._id), name: pipeline.name } : null,
        progress,
        createdBy: goal.createdBy ? toUserRef(userById.get(String(goal.createdBy))) : null,
        // Edit rights follow reach today, not who created the goal (roles change).
        canEdit: await canAssign(principal, assignee, teams),
        createdAt: goal.createdAt.toISOString(),
        updatedAt: goal.updatedAt.toISOString(),
      } satisfies GoalDTO;
    }),
  );
}

async function findVisible(principal: Principal, id: string, teams: TeamIndex): Promise<GoalDoc> {
  const goal = await Goal.findOne({ $and: [{ _id: oid(id) }, await visibleFilter(principal, teams)] }).lean();
  if (!goal) throw ApiError.notFound('Goal');
  return goal;
}

// ── Queries ────────────────────────────────────────────────────────────────

export async function listGoals(principal: Principal): Promise<GoalDTO[]> {
  const teams = await teamIndex(principal);
  const goals = await Goal.find(await visibleFilter(principal, teams))
    .sort({ createdAt: 1, _id: 1 })
    .limit(GOAL_HARD_LIMIT)
    .lean();
  return toDTOs(principal, goals, teams);
}

export async function getGoal(principal: Principal, id: string): Promise<GoalDTO> {
  const teams = await teamIndex(principal);
  const [dto] = await toDTOs(principal, [await findVisible(principal, id, teams)], teams);
  return dto!;
}

// ── Mutations ──────────────────────────────────────────────────────────────

const noReach = () =>
  ApiError.forbidden("You can't set goals for them. Pick yourself, or someone in your teams.");

export async function createGoal(principal: Principal, input: GoalCreate): Promise<GoalDTO> {
  const teams = await teamIndex(principal);
  if (!(await canAssign(principal, input.assignee, teams))) throw noReach();
  await assertAssignee(input.assignee, teams);
  await assertPipeline(input.metric, input.pipelineId);
  if ((await Goal.countDocuments()) >= GOAL_HARD_LIMIT) {
    throw ApiError.conflict(
      `A workspace can have up to ${GOAL_HARD_LIMIT} goals. Delete some old ones first.`,
    );
  }
  const custom = input.period === 'custom';
  const goal = await Goal.create({
    name: input.name,
    metric: input.metric,
    target: input.target,
    period: input.period,
    startDate: custom ? input.startDate : null,
    endDate: custom ? input.endDate : null,
    assigneeType: input.assignee.type,
    assigneeId: input.assignee.id,
    pipelineId: input.pipelineId ?? null,
    createdBy: principal.userId,
  });
  return getGoal(principal, goal.id);
}

async function assertCanEdit(principal: Principal, goal: GoalDoc, teams: TeamIndex) {
  if (!(await canAssign(principal, assigneeOf(goal), teams))) {
    throw ApiError.forbidden("You can't change this goal");
  }
}

export async function updateGoal(principal: Principal, id: string, input: GoalUpdate): Promise<GoalDTO> {
  const teams = await teamIndex(principal);
  const goal = await findVisible(principal, id, teams);
  await assertCanEdit(principal, goal, teams);
  if (input.assignee) {
    if (!(await canAssign(principal, input.assignee, teams))) throw noReach();
    await assertAssignee(input.assignee, teams);
  }

  // Check the goal as it will be (a period change may need dates, a metric change may drop the pipeline).
  const merged = {
    name: input.name ?? goal.name,
    metric: input.metric ?? goal.metric,
    target: input.target ?? goal.target,
    period: input.period ?? goal.period,
    startDate: input.startDate !== undefined ? input.startDate : goal.startDate,
    endDate: input.endDate !== undefined ? input.endDate : goal.endDate,
    assignee: input.assignee ?? assigneeOf(goal),
    pipelineId:
      input.pipelineId !== undefined ? input.pipelineId : goal.pipelineId ? String(goal.pipelineId) : null,
  };
  if (!GOAL_METRIC_INFO[merged.metric].deals) merged.pipelineId = null;
  const checked = goalCreateSchema.safeParse(merged);
  if (!checked.success) throw ApiError.validation(zodFieldErrors(checked.error));
  await assertPipeline(merged.metric, merged.pipelineId);

  const custom = merged.period === 'custom';
  await Goal.updateOne(
    { _id: goal._id },
    {
      $set: {
        name: merged.name,
        metric: merged.metric,
        target: merged.target,
        period: merged.period,
        startDate: custom ? merged.startDate : null,
        endDate: custom ? merged.endDate : null,
        assigneeType: merged.assignee.type,
        assigneeId: merged.assignee.id,
        pipelineId: merged.pipelineId,
      },
    },
  );
  return getGoal(principal, id);
}

export async function deleteGoal(principal: Principal, id: string): Promise<void> {
  const teams = await teamIndex(principal);
  const goal = await findVisible(principal, id, teams);
  await assertCanEdit(principal, goal, teams);
  await Goal.deleteOne({ _id: goal._id });
}
