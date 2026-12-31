import { beforeAll, describe, expect, it } from 'vitest';
import type {
  ActivityDTO,
  DealBoardResponse,
  DealDashboard,
  DealDTO,
  LeadConvertResult,
  Paginated,
  PipelineDTO,
} from '@rankone/shared';
import {
  addMember,
  api,
  bearer,
  createCompany,
  createContact,
  createLead,
  createNote,
  createTask,
  registerOrg,
  setPlan,
  verifyEmail,
  type TestUser,
} from './helpers/api.js';

async function createDeal(user: TestUser, body: Record<string, unknown> = {}): Promise<DealDTO> {
  const res = await api()
    .post('/v1/deals')
    .set(bearer(user))
    .send({ title: 'Big deal', value: 1000, ...body });
  if (res.status !== 201) throw new Error(`create deal failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as DealDTO;
}

async function pipelines(user: TestUser): Promise<PipelineDTO[]> {
  const res = await api().get('/v1/pipelines').set(bearer(user));
  expect(res.status).toBe(200);
  return res.body as PipelineDTO[];
}

describe('pipelines', () => {
  let admin: TestUser;
  beforeAll(async () => {
    admin = await registerOrg({ organizationName: 'Pipes Inc' });
    await verifyEmail(admin);
  });

  it('gives every new workspace a default pipeline with sensible stages', async () => {
    const [pipeline, ...rest] = await pipelines(admin);
    expect(rest).toHaveLength(0);
    expect(pipeline).toMatchObject({ name: 'Sales pipeline', isDefault: true, openDeals: 0 });
    expect(pipeline!.stages.map((s) => s.key)).toEqual([
      'qualified',
      'discovery',
      'proposal',
      'negotiation',
      'commitment',
    ]);
    expect(pipeline!.stages[0]).toMatchObject({ probability: 10, rotDays: 14 });
  });

  it('enforces the plan limit and lets admins add, rename and reorder pipelines', async () => {
    const blocked = await api().post('/v1/pipelines').set(bearer(admin)).send({ name: 'Renewals' });
    expect(blocked.status).toBe(402);

    admin = await setPlan(admin, 'professional');
    const created = await api()
      .post('/v1/pipelines')
      .set(bearer(admin))
      .send({
        name: 'Renewals',
        stages: [
          { key: 'due', label: 'Due', probability: 60, color: '#6366f1', rotDays: null },
          { key: 'quoted', label: 'Quoted', probability: 80, color: '#10b981', rotDays: 7 },
        ],
      });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ name: 'Renewals', isDefault: false });

    const bad = await api()
      .post('/v1/pipelines')
      .set(bearer(admin))
      .send({
        name: '<b>x</b>',
        stages: [
          { key: 'a', label: 'A', probability: 120, color: 'red', rotDays: 0 },
          { key: 'a', label: 'B', probability: 10, color: '#000000', rotDays: null },
        ],
      });
    expect(bad.status).toBe(400);
    expect(Object.keys(bad.body.fields)).toEqual(
      expect.arrayContaining([
        'name',
        'stages.0.probability',
        'stages.0.color',
        'stages.0.rotDays',
        'stages',
      ]),
    );

    const renamed = await api()
      .patch(`/v1/pipelines/${created.body.id}`)
      .set(bearer(admin))
      .send({ name: 'Renewals 2026', isDefault: true });
    expect(renamed.status).toBe(200);
    const list = await pipelines(admin);
    expect(list.map((p) => [p.name, p.isDefault])).toEqual([
      ['Renewals 2026', true],
      ['Sales pipeline', false],
    ]);
    // Put the default back for the other tests.
    const sales = list.find((p) => p.name === 'Sales pipeline')!;
    await api().patch(`/v1/pipelines/${sales.id}`).set(bearer(admin)).send({ isDefault: true });
  });

  it('only lets workspace admins change pipelines', async () => {
    const rep = await addMember(admin, 'sales_rep', 'Rita');
    expect((await pipelines(rep)).length).toBeGreaterThan(0);
    const res = await api().post('/v1/pipelines').set(bearer(rep)).send({ name: 'Mine' });
    expect(res.status).toBe(403);
  });

  it('keeps stages with open deals and updates probabilities of deals that follow their stage', async () => {
    const [sales] = await pipelines(admin);
    const follows = await createDeal(admin, { stage: 'discovery' });
    const pinned = await createDeal(admin, { stage: 'discovery', probability: 33 });
    expect(follows.probability).toBe(25);
    expect(pinned).toMatchObject({ probability: 33, customProbability: true });

    const without = sales!.stages.filter((s) => s.key !== 'discovery');
    const blocked = await api()
      .patch(`/v1/pipelines/${sales!.id}`)
      .set(bearer(admin))
      .send({ stages: without });
    expect(blocked.status).toBe(409);
    expect(blocked.body.message).toMatch(/Move the 2 open deals out of “Discovery”/);

    const raised = sales!.stages.map((s) => (s.key === 'discovery' ? { ...s, probability: 40 } : s));
    const ok = await api().patch(`/v1/pipelines/${sales!.id}`).set(bearer(admin)).send({ stages: raised });
    expect(ok.status).toBe(200);
    const after = await api().get(`/v1/deals/${follows.id}`).set(bearer(admin));
    const stillPinned = await api().get(`/v1/deals/${pinned.id}`).set(bearer(admin));
    expect(after.body.probability).toBe(40);
    expect(stillPinned.body.probability).toBe(33);
  });

  it("won't delete the default pipeline or one that still has deals", async () => {
    const list = await pipelines(admin);
    const sales = list.find((p) => p.isDefault)!;
    const other = list.find((p) => !p.isDefault)!;
    expect((await api().delete(`/v1/pipelines/${sales.id}`).set(bearer(admin))).status).toBe(409);
    await createDeal(admin, { pipelineId: other.id, title: 'Renewal' });
    const busy = await api().delete(`/v1/pipelines/${other.id}`).set(bearer(admin));
    expect(busy.status).toBe(409);
    expect(busy.body.message).toMatch(/Move or delete the 1 deal/);
  });
});

describe('deals', () => {
  let admin: TestUser;
  let rep: TestUser;
  beforeAll(async () => {
    admin = await registerOrg({ organizationName: 'Deals Inc' });
    await verifyEmail(admin);
    rep = await addMember(admin, 'sales_rep', 'Rex');
  });

  it('creates a deal in the default pipeline’s first stage, owned by its creator', async () => {
    const deal = await createDeal(admin, {
      title: '  Acme rollout ',
      value: '25000',
      expectedCloseDate: '2027-03-31',
      tags: ['Q1', 'q1', 'Enterprise'],
    });
    expect(deal).toMatchObject({
      title: 'Acme rollout',
      value: 25000,
      stage: 'qualified',
      status: 'open',
      probability: 10,
      weightedValue: 2500,
      customProbability: false,
      expectedCloseDate: '2027-03-31',
      tags: ['q1', 'enterprise'],
      pipeline: { name: 'Sales pipeline' },
    });
    expect(deal.owner?.id).toBe(admin.me.user.id);
  });

  it('validates input', async () => {
    const res = await api().post('/v1/deals').set(bearer(admin)).send({
      title: '',
      value: -5,
      stage: 'nope',
      expectedCloseDate: '31/03/2027',
      probability: 101,
      extra: true,
    });
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.fields)).toEqual(
      expect.arrayContaining(['title', 'value', 'expectedCloseDate', 'probability']),
    );
    const stage = await api().post('/v1/deals').set(bearer(admin)).send({ title: 'X', stage: 'nope' });
    expect(stage.status).toBe(400);
    expect(stage.body.fields.stage).toBeDefined();
  });

  it('links a contact and fills in its company', async () => {
    const company = await createCompany(admin, { name: 'Globex' });
    const contact = await createContact(admin, { email: 'hank@globex.com', companyId: company.id });
    const deal = await createDeal(admin, { contactId: contact.id });
    expect(deal.contact).toMatchObject({
      id: contact.id,
      fullName: 'Cora Contact',
      email: 'hank@globex.com',
    });
    expect(deal.company).toMatchObject({ id: company.id, name: 'Globex' });

    const list = await api().get('/v1/deals').query({ companyId: company.id }).set(bearer(admin));
    expect((list.body as Paginated<DealDTO>).results.map((d) => d.id)).toEqual([deal.id]);
  });

  it('keeps deals inside the data scope', async () => {
    const mine = await createDeal(admin, { title: 'Admin only' });
    expect((await api().get(`/v1/deals/${mine.id}`).set(bearer(rep))).status).toBe(404);
    expect((await api().patch(`/v1/deals/${mine.id}`).set(bearer(rep)).send({ value: 1 })).status).toBe(404);
    const theirs = await createDeal(rep, { title: 'Rep deal' });
    const list = await api().get('/v1/deals').set(bearer(rep));
    expect((list.body as Paginated<DealDTO>).results.map((d) => d.id)).toEqual([theirs.id]);
    // Reps can't link records they can't see.
    const lead = await createLead(admin, { email: 'hidden@x.com' });
    const linked = await api().post('/v1/deals').set(bearer(rep)).send({ title: 'Sneaky', leadId: lead.id });
    expect(linked.status).toBe(400);
    expect(linked.body.fields.leadId).toBeDefined();
  });

  it('moves deals between stages, following the stage probability unless pinned', async () => {
    const a = await createDeal(admin, { title: 'A' });
    const b = await createDeal(admin, { title: 'B' });
    const moved = await api()
      .patch(`/v1/deals/${a.id}/move`)
      .set(bearer(admin))
      .send({ stage: 'proposal', afterId: null, beforeId: null });
    expect(moved.status).toBe(200);
    expect(moved.body).toMatchObject({ stage: 'proposal', probability: 50 });

    await api().patch(`/v1/deals/${b.id}`).set(bearer(admin)).send({ probability: 65 });
    const below = await api()
      .patch(`/v1/deals/${b.id}/move`)
      .set(bearer(admin))
      .send({ stage: 'proposal', afterId: a.id, beforeId: null });
    expect(below.body).toMatchObject({ stage: 'proposal', probability: 65 });
    expect(below.body.rank).toBeGreaterThan(moved.body.rank);

    const activity = await api().get(`/v1/deals/${a.id}/activity`).set(bearer(admin));
    const entry = (activity.body as ActivityDTO[]).find((x) => x.type === 'deal.stage_changed');
    expect(entry?.changes?.stage).toEqual({ from: 'qualified', to: 'proposal' });
  });

  it('needs a reason to lose a deal, and resets it when reopened', async () => {
    const deal = await createDeal(admin, { title: 'Losable', stage: 'negotiation' });
    const noReason = await api().patch(`/v1/deals/${deal.id}`).set(bearer(admin)).send({ status: 'lost' });
    expect(noReason.status).toBe(400);
    expect(noReason.body.fields.lostReason).toBeDefined();

    const lost = await api()
      .patch(`/v1/deals/${deal.id}`)
      .set(bearer(admin))
      .send({ status: 'lost', lostReason: 'Chose a competitor', closeNote: 'Went with Initech' });
    expect(lost.status).toBe(200);
    expect(lost.body).toMatchObject({
      status: 'lost',
      probability: 0,
      lostReason: 'Chose a competitor',
      closeNote: 'Went with Initech',
      stage: 'negotiation',
    });
    expect(lost.body.closedAt).toBeTruthy();

    const onBoard = await api()
      .patch(`/v1/deals/${deal.id}/move`)
      .set(bearer(admin))
      .send({ stage: 'proposal' });
    expect(onBoard.status).toBe(409);

    const wrongReason = await api()
      .patch(`/v1/deals/${deal.id}`)
      .set(bearer(admin))
      .send({ wonReason: 'Price' });
    expect(wrongReason.status).toBe(400);

    const reopened = await api().patch(`/v1/deals/${deal.id}`).set(bearer(admin)).send({ status: 'open' });
    expect(reopened.body).toMatchObject({
      status: 'open',
      probability: 75,
      lostReason: null,
      closeNote: null,
      closedAt: null,
    });

    const won = await api()
      .patch(`/v1/deals/${deal.id}`)
      .set(bearer(admin))
      .send({ status: 'won', wonReason: 'Relationship and trust' });
    expect(won.body).toMatchObject({ status: 'won', probability: 100, wonReason: 'Relationship and trust' });

    const types = (
      (await api().get(`/v1/deals/${deal.id}/activity`).set(bearer(admin))).body as ActivityDTO[]
    ).map((a) => a.type);
    expect(types).toEqual(expect.arrayContaining(['deal.lost', 'deal.reopened', 'deal.won', 'deal.created']));
  });

  it('lets the workspace make lost reasons optional', async () => {
    const off = await api()
      .patch('/v1/organization')
      .set(bearer(admin))
      .send({ dealSettings: { requireLostReason: false, lostReasons: ['Too slow'] } });
    expect(off.status).toBe(200);
    expect(off.body.dealSettings).toMatchObject({ requireLostReason: false, lostReasons: ['Too slow'] });
    expect(off.body.dealSettings.wonReasons.length).toBeGreaterThan(0);
    const deal = await createDeal(admin, { title: 'Quiet loss' });
    const lost = await api().patch(`/v1/deals/${deal.id}`).set(bearer(admin)).send({ status: 'lost' });
    expect(lost.status).toBe(200);
    await api()
      .patch('/v1/organization')
      .set(bearer(admin))
      .send({ dealSettings: { requireLostReason: true } });
  });

  it('shows open deals of a pipeline on the board with value and weighted totals', async () => {
    const org = await registerOrg({ organizationName: 'Board Inc' });
    await createDeal(org, { title: 'One', value: 1000 });
    await createDeal(org, { title: 'Two', value: 3000 });
    const done = await createDeal(org, { title: 'Done', value: 9999 });
    await api().patch(`/v1/deals/${done.id}`).set(bearer(org)).send({ status: 'won' });

    const res = await api().get('/v1/deals/board').set(bearer(org));
    expect(res.status).toBe(200);
    const board = res.body as DealBoardResponse;
    expect(board.pipeline.isDefault).toBe(true);
    const first = board.columns[0]!;
    expect(first).toMatchObject({ stage: 'qualified', total: 2, totalValue: 4000, weightedValue: 400 });
    expect(first.deals.map((d) => d.title)).toEqual(['Two', 'One']);
    expect(board.columns).toHaveLength(5);
  });

  it('bulk-moves, assigns and deletes deals, cleaning up their tasks and notes', async () => {
    const a = await createDeal(admin, { title: 'Bulk A' });
    const b = await createDeal(admin, { title: 'Bulk B' });
    const [sales] = await pipelines(admin);
    const moved = await api()
      .post('/v1/deals/bulk')
      .set(bearer(admin))
      .send({ action: 'stage', ids: [a.id, b.id], pipelineId: sales!.id, stage: 'commitment' });
    expect(moved.body).toMatchObject({ matched: 2, modified: 2 });
    expect((await api().get(`/v1/deals/${a.id}`).set(bearer(admin))).body).toMatchObject({
      stage: 'commitment',
      probability: 90,
    });

    const assigned = await api()
      .post('/v1/deals/bulk')
      .set(bearer(admin))
      .send({ action: 'assign', ids: [a.id], ownerId: rep.me.user.id });
    expect(assigned.body.modified).toBe(1);
    expect((await api().get(`/v1/deals/${a.id}`).set(bearer(rep))).status).toBe(200);

    const task = await createTask(admin, { related: { type: 'deal', id: b.id } });
    await createNote(admin, b.id, '<p>Call them</p>', 'deal');
    const notes = await api()
      .get('/v1/notes')
      .query({ parentType: 'deal', parentId: b.id })
      .set(bearer(admin));
    expect(notes.body.totalResults).toBe(1);

    const removed = await api()
      .post('/v1/deals/bulk')
      .set(bearer(admin))
      .send({ action: 'delete', ids: [b.id] });
    expect(removed.body).toMatchObject({ matched: 1, modified: 1 });
    expect((await api().get(`/v1/tasks/${task.id}`).set(bearer(admin))).status).toBe(404);
  });

  it('keeps deals when their company is deleted, without the link', async () => {
    const company = await createCompany(admin, { name: 'Doomed Co' });
    const deal = await createDeal(admin, { companyId: company.id });
    expect((await api().delete(`/v1/companies/${company.id}`).set(bearer(admin))).status).toBe(204);
    const after = await api().get(`/v1/deals/${deal.id}`).set(bearer(admin));
    expect(after.status).toBe(200);
    expect(after.body.company).toBeNull();
  });

  it('finds deals in global search and exports them as CSV', async () => {
    await createDeal(admin, { title: 'Zephyr expansion', value: 4200 });
    const search = await api().get('/v1/search').query({ q: 'zephyr' }).set(bearer(admin));
    const group = search.body.groups.find((g: { type: string }) => g.type === 'deal');
    expect(group.hits[0]).toMatchObject({ type: 'deal', title: 'Zephyr expansion' });

    const csv = await api().get('/v1/exports/deals').query({ q: 'zephyr' }).set(bearer(admin));
    expect(csv.status).toBe(200);
    const [header, row] = csv.text
      .replace(/^\uFEFF/, '')
      .trim()
      .split('\r\n');
    expect(header).toMatch(/^Deal,Value,Weighted value,Pipeline,Stage,Status,Probability/);
    expect(row).toMatch(/^Zephyr expansion,4200,420,Sales pipeline,Qualified,Open,10%/);

    const repExport = await api().get('/v1/exports/deals').set(bearer(rep));
    expect(repExport.status).toBe(403);
    expect(
      (
        await api()
          .post('/v1/imports/deals')
          .set(bearer(admin))
          .send({ rows: [{ title: 'x' }] })
      ).status,
    ).toBe(400);
  });

  it('supports custom fields and saved views on deals', async () => {
    const field = await api()
      .post('/v1/custom-fields')
      .set(bearer(admin))
      .send({ resource: 'deals', label: 'Contract length', type: 'number' });
    expect(field.status).toBe(201);
    const deal = await createDeal(admin, { title: 'Custom', customFields: { contract_length: 24 } });
    expect(deal.customFields).toEqual({ contract_length: 24 });
    const filtered = await api().get('/v1/deals').query({ cf: 'contract_length:gte:12' }).set(bearer(admin));
    expect((filtered.body as Paginated<DealDTO>).results.map((d) => d.id)).toEqual([deal.id]);

    const view = await api()
      .post('/v1/views')
      .set(bearer(admin))
      .send({ resource: 'deals', name: 'Open', query: 'status=open&sortBy=value:desc' });
    expect(view.status).toBe(201);
    const bad = await api()
      .post('/v1/views')
      .set(bearer(admin))
      .send({ resource: 'deals', name: 'Bad', query: 'status=maybe' });
    expect(bad.status).toBe(400);
  });

  it("doesn't leak deals to other workspaces", async () => {
    const other = await registerOrg({ organizationName: 'Elsewhere' });
    const deal = await createDeal(admin, { title: 'Private' });
    expect((await api().get(`/v1/deals/${deal.id}`).set(bearer(other))).status).toBe(404);
    const list = await api().get('/v1/deals').set(bearer(other));
    expect(list.body.totalResults).toBe(0);
  });
});

describe('lead → deal conversion', () => {
  let admin: TestUser;
  beforeAll(async () => {
    admin = await registerOrg({ organizationName: 'Convert Inc' });
    await verifyEmail(admin);
  });

  it('creates the deal, company and contact and marks the lead converted', async () => {
    const lead = await createLead(admin, {
      firstName: 'Ada',
      lastName: 'Lovelace',
      email: 'ada@engines.io',
      companyName: 'Analytical Engines',
      website: 'engines.io',
      title: 'CTO',
      value: 5000,
      tags: ['hot'],
    });
    const res = await api()
      .post(`/v1/leads/${lead.id}/convert`)
      .set(bearer(admin))
      .send({
        deal: {
          title: 'Analytical Engines deal',
          value: 5000,
          stage: 'discovery',
          expectedCloseDate: '2027-01-31',
        },
        createCompany: true,
        createContact: true,
      });
    expect(res.status).toBe(201);
    const result = res.body as LeadConvertResult;
    expect(result.createdCompany).toBe(true);
    expect(result.createdContact).toBe(true);
    expect(result.company).toMatchObject({ name: 'Analytical Engines', domain: 'engines.io' });
    expect(result.contact).toMatchObject({ fullName: 'Ada Lovelace', email: 'ada@engines.io' });
    expect(result.deal).toMatchObject({
      title: 'Analytical Engines deal',
      stage: 'discovery',
      lead: { id: lead.id, fullName: 'Ada Lovelace' },
      company: { id: result.company!.id },
      contact: { id: result.contact!.id },
      tags: ['hot'],
    });
    expect(result.lead).toMatchObject({ status: 'converted', company: { id: result.company!.id } });

    const activity = await api().get(`/v1/leads/${lead.id}/activity`).set(bearer(admin));
    const converted = (activity.body as ActivityDTO[]).find((a) => a.type === 'lead.converted');
    expect(converted).toMatchObject({ detail: 'Analytical Engines deal' });

    // Converting again reuses the company and the contact.
    const again = await api()
      .post(`/v1/leads/${lead.id}/convert`)
      .set(bearer(admin))
      .send({ deal: { title: 'Upsell' }, createCompany: true, createContact: true });
    expect(again.status).toBe(201);
    expect(again.body).toMatchObject({ createdCompany: false, createdContact: false });
    expect(again.body.contact.id).toBe(result.contact!.id);
  });

  it('checks the deal before creating anything, and needs the right permissions', async () => {
    const lead = await createLead(admin, { companyName: 'Nothing Yet Ltd', email: 'n@nothing.com' });
    const bad = await api()
      .post(`/v1/leads/${lead.id}/convert`)
      .set(bearer(admin))
      .send({ deal: { title: 'Bad', stage: 'imaginary' }, createCompany: true, createContact: true });
    expect(bad.status).toBe(400);
    const companies = await api().get('/v1/companies').query({ q: 'Nothing Yet' }).set(bearer(admin));
    expect(companies.body.totalResults).toBe(0);

    const dealManager = await addMember(admin, 'deal_manager', 'Dana');
    const denied = await api()
      .post(`/v1/leads/${lead.id}/convert`)
      .set(bearer(dealManager))
      .send({ deal: { title: 'Nope' } });
    expect(denied.status).toBe(403);
  });
});

describe('deal dashboard', () => {
  it('summarises the pipeline, wins, losses and what closes soon', async () => {
    const admin = await registerOrg({ organizationName: 'Numbers Inc' });
    const soon = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    await createDeal(admin, { title: 'Open A', value: 1000, expectedCloseDate: soon });
    await createDeal(admin, { title: 'Open B', value: 3000, stage: 'proposal' });
    const won = await createDeal(admin, { title: 'Won', value: 2000 });
    await api().patch(`/v1/deals/${won.id}`).set(bearer(admin)).send({ status: 'won' });
    const lost = await createDeal(admin, { title: 'Lost', value: 500 });
    await api()
      .patch(`/v1/deals/${lost.id}`)
      .set(bearer(admin))
      .send({ status: 'lost', lostReason: 'No budget' });

    const res = await api().get('/v1/dashboard/deals').set(bearer(admin));
    expect(res.status).toBe(200);
    const d = res.body as DealDashboard;
    expect(d.totals).toMatchObject({
      openCount: 2,
      openValue: 4000,
      weightedValue: 1600,
      wonThisMonth: 2000,
      wonThisMonthCount: 1,
      winRate: 0.5,
      avgWonValue: 2000,
      overdue: 0,
    });
    expect(d.pipeline?.stages.find((s) => s.key === 'proposal')).toMatchObject({ count: 1, value: 3000 });
    expect(d.lostReasons).toEqual([{ reason: 'No budget', count: 1, value: 500 }]);
    expect(d.closingSoon.map((x) => x.title)).toEqual(['Open A']);
    expect(d.leaderboard[0]).toMatchObject({ wonValue: 2000, wonCount: 1, user: { id: admin.me.user.id } });
    expect(d.wonTrend).toHaveLength(6);
    expect(d.wonTrend.at(-1)).toMatchObject({ count: 1, value: 2000 });
    expect(d.forecast).toHaveLength(6);
  });
});
