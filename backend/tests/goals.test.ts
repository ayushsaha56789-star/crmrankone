import { beforeAll, describe, expect, it } from 'vitest';
import type { GoalDTO } from '@rankone/shared';
import { dayRange, periodAt, startOfLocalDay } from '../src/lib/periods.js';
import {
  addMember,
  api,
  bearer,
  createLead,
  createTask,
  registerOrg,
  setPlan,
  verifyEmail,
  type TestUser,
} from './helpers/api.js';

async function wonDeal(user: TestUser, value: number) {
  const deal = await api()
    .post('/v1/deals')
    .set(bearer(user))
    .send({ title: `Won ${value}`, value });
  const res = await api().patch(`/v1/deals/${deal.body.id}`).set(bearer(user)).send({ status: 'won' });
  expect(res.status).toBe(200);
}

const goal = (user: TestUser, body: Record<string, unknown>) =>
  api()
    .post('/v1/goals')
    .set(bearer(user))
    .send({ name: 'Goal', metric: 'won_value', target: 10_000, period: 'month', ...body });

describe('periods in a time zone', () => {
  it('starts months and days at local midnight, across DST', () => {
    // Sydney is UTC+11 in January: local midnight on 1 Jan is 13:00 UTC on 31 Dec.
    const jan = periodAt('month', new Date('2026-01-15T00:00:00Z'), 'Australia/Sydney');
    expect(jan.start.toISOString()).toBe('2025-12-31T13:00:00.000Z');
    expect(jan.end.toISOString()).toBe('2026-01-31T13:00:00.000Z');
    expect([jan.startDate, jan.endDate]).toEqual(['2026-01-01', '2026-01-31']);

    // New York springs forward on 8 March 2026.
    expect(startOfLocalDay({ year: 2026, month: 3, day: 8 }, 'America/New_York').toISOString()).toBe(
      '2026-03-08T05:00:00.000Z',
    );
    expect(startOfLocalDay({ year: 2026, month: 3, day: 9 }, 'America/New_York').toISOString()).toBe(
      '2026-03-09T04:00:00.000Z',
    );

    const q = periodAt('quarter', new Date('2026-05-20T12:00:00Z'), 'UTC', -1);
    expect([q.startDate, q.endDate]).toEqual(['2026-01-01', '2026-03-31']);
    const year = dayRange({ year: 2026, month: 1, day: 1 }, { year: 2026, month: 12, day: 31 }, 'UTC');
    expect(year.end.toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });
});

describe('goals', () => {
  let admin: TestUser;
  let rep: TestUser;
  beforeAll(async () => {
    const owner = await registerOrg({ organizationName: 'Goals Inc' });
    await verifyEmail(owner);
    admin = await setPlan(owner, 'professional');
    rep = await addMember(admin, 'sales_rep', 'Remy');
  });

  it('tracks revenue won this month against a workspace target', async () => {
    const created = await goal(admin, { name: 'Monthly revenue', assignee: { type: 'workspace' } });
    expect(created.status).toBe(201);
    await wonDeal(admin, 4000);
    await wonDeal(rep, 1000);
    const res = await api().get(`/v1/goals/${created.body.id}`).set(bearer(admin));
    const g = res.body as GoalDTO;
    expect(g.assignee).toMatchObject({ type: 'workspace', id: null, label: 'Everyone at Goals Inc' });
    expect(g.progress).toMatchObject({ current: 5000, ratio: 0.5 });
    expect(g.progress.series.at(-1)?.value).toBe(5000);
    expect(g.progress.previous).toMatchObject({ current: 0 });
    expect(['on_track', 'behind']).toContain(g.progress.status);
    expect(g.canEdit).toBe(true);
  });

  it('lets people see shared goals, set their own and nobody else’s', async () => {
    const list = await api().get('/v1/goals').set(bearer(rep));
    const workspace = (list.body as GoalDTO[]).find((g) => g.name === 'Monthly revenue');
    expect(workspace?.canEdit).toBe(false);
    expect(
      (await api().patch(`/v1/goals/${workspace!.id}`).set(bearer(rep)).send({ target: 1 })).status,
    ).toBe(403);
    expect((await api().delete(`/v1/goals/${workspace!.id}`).set(bearer(rep))).status).toBe(403);

    const own = await goal(rep, {
      name: 'My deals',
      metric: 'won_deals',
      target: 3,
      assignee: { type: 'user', id: rep.me.user.id },
    });
    expect(own.status).toBe(201);
    expect(own.body).toMatchObject({ canEdit: true, progress: { current: 1 } });

    const forBoss = await goal(rep, { assignee: { type: 'user', id: admin.me.user.id } });
    expect(forBoss.status).toBe(403);
    const forAll = await goal(rep, { assignee: { type: 'workspace' } });
    expect(forAll.status).toBe(403);

    // The admin's own goals stay private from the rep.
    const adminOwn = await goal(admin, {
      name: 'Admin private',
      assignee: { type: 'user', id: admin.me.user.id },
    });
    const repList = (await api().get('/v1/goals').set(bearer(rep))).body as GoalDTO[];
    expect(repList.map((g) => g.id)).not.toContain(adminOwn.body.id);
  });

  it('counts only the team’s records for a team goal, set by its manager', async () => {
    const manager = await addMember(admin, 'team_manager', 'Tess');
    const team = await api()
      .post('/v1/teams')
      .set(bearer(admin))
      .send({ name: 'Closers', managerIds: [manager.me.user.id], memberIds: [rep.me.user.id] });
    expect(team.status).toBe(201);

    const res = await goal(manager, { name: 'Team revenue', assignee: { type: 'team', id: team.body.id } });
    expect(res.status).toBe(201);
    // The rep's 1,000 counts; the admin's 4,000 doesn't.
    expect(res.body).toMatchObject({ assignee: { label: 'Closers' }, progress: { current: 1000 } });

    const otherTeam = await api().post('/v1/teams').set(bearer(admin)).send({ name: 'Others' });
    const notTheirs = await goal(manager, { assignee: { type: 'team', id: otherTeam.body.id } });
    expect(notTheirs.status).toBe(403);
    const repSees = ((await api().get('/v1/goals').set(bearer(rep))).body as GoalDTO[]).map((g) => g.name);
    expect(repSees).toContain('Team revenue');
  });

  it('validates periods, assignees and pipelines', async () => {
    const noDates = await goal(admin, { period: 'custom', assignee: { type: 'workspace' } });
    expect(noDates.status).toBe(400);
    expect(Object.keys(noDates.body.fields)).toEqual(expect.arrayContaining(['startDate', 'endDate']));

    const backwards = await goal(admin, {
      period: 'custom',
      startDate: '2027-02-01',
      endDate: '2027-01-01',
      assignee: { type: 'workspace' },
    });
    expect(backwards.body.fields.endDate).toBeDefined();

    const missingId = await goal(admin, { assignee: { type: 'user' } });
    expect(missingId.status).toBe(400);

    const pipelines = await api().get('/v1/pipelines').set(bearer(admin));
    const leadsWithPipeline = await goal(admin, {
      metric: 'new_leads',
      pipelineId: pipelines.body[0].id,
      assignee: { type: 'workspace' },
    });
    expect(leadsWithPipeline.body.fields.pipelineId).toBeDefined();

    const future = await goal(admin, {
      name: 'Next year',
      period: 'custom',
      startDate: '2099-01-01',
      endDate: '2099-12-31',
      assignee: { type: 'workspace' },
    });
    expect(future.status).toBe(201);
    expect(future.body.progress).toMatchObject({
      status: 'upcoming',
      current: 0,
      series: [],
      previous: null,
    });

    const toCustom = await api()
      .patch(`/v1/goals/${future.body.id}`)
      .set(bearer(admin))
      .send({ startDate: null });
    expect(toCustom.status).toBe(400);
  });

  it('counts leads created and tasks completed', async () => {
    const org = await registerOrg({ organizationName: 'Busy Inc' });
    const leads = await goal(org, { metric: 'new_leads', target: 4, assignee: { type: 'workspace' } });
    const tasks = await goal(org, {
      metric: 'completed_tasks',
      target: 2,
      assignee: { type: 'user', id: org.me.user.id },
    });
    await createLead(org, { firstName: 'One' });
    await createLead(org, { firstName: 'Two' });
    const task = await createTask(org);
    await api().patch(`/v1/tasks/${task.id}`).set(bearer(org)).send({ status: 'done' });
    await createTask(org);

    const all = (await api().get('/v1/goals').set(bearer(org))).body as GoalDTO[];
    expect(all.find((g) => g.id === leads.body.id)?.progress).toMatchObject({ current: 2, ratio: 0.5 });
    expect(all.find((g) => g.id === tasks.body.id)?.progress).toMatchObject({ current: 1, ratio: 0.5 });

    const other = await registerOrg({ organizationName: 'Nosy Inc' });
    expect((await api().get(`/v1/goals/${leads.body.id}`).set(bearer(other))).status).toBe(404);
  });
});
