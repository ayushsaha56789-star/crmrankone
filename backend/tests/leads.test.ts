import { beforeAll, describe, expect, it } from 'vitest';
import type { LeadBoardResponse, LeadDTO } from '@rankone/shared';
import { api, bearer, createLead, registerOrg, type TestUser } from './helpers/api.js';

describe('leads CRUD', () => {
  let admin: TestUser;
  beforeAll(async () => {
    admin = await registerOrg({ organizationName: 'Leads Inc' });
  });

  it('creates a lead with defaults, normalised fields and the creator as owner', async () => {
    const res = await api()
      .post('/v1/leads')
      .set(bearer(admin))
      .send({
        firstName: '  Grace ',
        lastName: 'Hopper',
        email: 'GRACE@Navy.mil',
        website: 'navy.mil',
        tags: ['VIP', 'vip', 'Navy'],
        value: '25000',
        lastName2: undefined,
      });
    expect(res.status).toBe(201);
    const lead = res.body as LeadDTO;
    expect(lead).toMatchObject({
      firstName: 'Grace',
      fullName: 'Grace Hopper',
      email: 'grace@navy.mil',
      website: 'https://navy.mil',
      tags: ['vip', 'navy'],
      value: 25000,
      status: 'new',
      source: 'manual',
    });
    expect(lead.owner?.id).toBe(admin.me.user.id);
    expect(lead.createdBy?.id).toBe(admin.me.user.id);
  });

  it('validates input and rejects unsafe URLs and unknown statuses', async () => {
    const bad = await api().post('/v1/leads').set(bearer(admin)).send({
      firstName: '',
      email: 'nope',
      linkedinUrl: 'javascript:alert(1)',
      status: 'made_up',
      unknownField: 1,
    });
    expect(bad.status).toBe(400);
    expect(Object.keys(bad.body.fields)).toEqual(
      expect.arrayContaining(['firstName', 'email', 'linkedinUrl']),
    );

    const badStatus = await api()
      .post('/v1/leads')
      .set(bearer(admin))
      .send({ firstName: 'S', status: 'made_up' });
    expect(badStatus.status).toBe(400);
    expect(badStatus.body.fields.status).toBeDefined();
  });

  it('rejects duplicate emails within the workspace with 409', async () => {
    await createLead(admin, { firstName: 'One', email: 'dupe@example.com' });
    const res = await api()
      .post('/v1/leads')
      .set(bearer(admin))
      .send({ firstName: 'Two', email: 'Dupe@Example.com' });
    expect(res.status).toBe(409);
    expect(res.body.details.field).toBe('email');
  });

  it('updates, records activity, clears fields with empty strings, and deletes', async () => {
    const lead = await createLead(admin, { firstName: 'Ed', title: 'CTO', companyName: 'Initech' });
    const patched = await api()
      .patch(`/v1/leads/${lead.id}`)
      .set(bearer(admin))
      .send({ status: 'qualified', title: '', value: 1200 });
    expect(patched.status).toBe(200);
    expect(patched.body).toMatchObject({ status: 'qualified', title: null, value: 1200 });

    const activity = await api().get(`/v1/leads/${lead.id}/activity`).set(bearer(admin));
    const types = activity.body.map((a: { type: string }) => a.type);
    expect(types).toEqual(expect.arrayContaining(['lead.created', 'lead.status_changed', 'lead.updated']));
    const statusChange = activity.body.find((a: { type: string }) => a.type === 'lead.status_changed');
    expect(statusChange.changes.status).toEqual({ from: 'new', to: 'qualified' });

    const empty = await api().patch(`/v1/leads/${lead.id}`).set(bearer(admin)).send({});
    expect(empty.status).toBe(400);

    expect((await api().delete(`/v1/leads/${lead.id}`).set(bearer(admin))).status).toBe(204);
    expect((await api().get(`/v1/leads/${lead.id}`).set(bearer(admin))).status).toBe(404);
  });
});

describe('lead lists, filters and board', () => {
  let admin: TestUser;
  beforeAll(async () => {
    admin = await registerOrg({ organizationName: 'Filters Ltd' });
    await createLead(admin, {
      firstName: 'Jane',
      lastName: 'Doe',
      companyName: 'Acme',
      status: 'new',
      source: 'linkedin',
      tags: ['hot'],
      value: 500,
    });
    await createLead(admin, {
      firstName: 'John',
      lastName: 'Smith',
      companyName: 'Globex',
      status: 'qualified',
      source: 'website',
      value: 9000,
    });
    await createLead(admin, {
      firstName: 'Janet',
      lastName: 'Ng',
      companyName: 'Acme',
      status: 'contacted',
      source: 'linkedin',
      tags: ['hot', 'eu'],
    });
    await createLead(admin, {
      firstName: 'Zed',
      companyName: 'Umbrella',
      status: 'converted',
      ownerId: null,
    });
  });

  it('paginates and sorts', async () => {
    const page1 = await api().get('/v1/leads?limit=2&page=1&sortBy=firstName:asc').set(bearer(admin));
    const page2 = await api().get('/v1/leads?limit=2&page=2&sortBy=firstName:asc').set(bearer(admin));
    expect(page1.body).toMatchObject({ page: 1, limit: 2, totalPages: 2, totalResults: 4 });
    expect([...page1.body.results, ...page2.body.results].map((l: LeadDTO) => l.firstName)).toEqual([
      'Jane',
      'Janet',
      'John',
      'Zed',
    ]);
  });

  it('searches across fields with every word matching', async () => {
    const res = await api().get('/v1/leads').query({ q: 'jan acme' }).set(bearer(admin));
    expect(res.body.results.map((l: LeadDTO) => l.firstName).sort()).toEqual(['Jane', 'Janet']);
  });

  it('treats regex characters in search as plain text', async () => {
    const res = await api().get('/v1/leads').query({ q: '(.*)+[' }).set(bearer(admin));
    expect(res.status).toBe(200);
    expect(res.body.totalResults).toBe(0);
  });

  it('filters by status, source, tag and unassigned owner', async () => {
    const byStatus = await api().get('/v1/leads?status=new,qualified').set(bearer(admin));
    expect(byStatus.body.totalResults).toBe(2);
    const bySourceTag = await api().get('/v1/leads?source=linkedin&tag=eu').set(bearer(admin));
    expect(bySourceTag.body.results.map((l: LeadDTO) => l.firstName)).toEqual(['Janet']);
    const unassigned = await api().get('/v1/leads?ownerId=unassigned').set(bearer(admin));
    expect(unassigned.body.results.map((l: LeadDTO) => l.firstName)).toEqual(['Zed']);
    const badSort = await api().get('/v1/leads?sortBy=passwordHash:asc').set(bearer(admin));
    expect(badSort.status).toBe(400);
  });

  it('builds the board in status order and moves cards between neighbours', async () => {
    const a = await createLead(admin, { firstName: 'A', status: 'engaged' });
    const b = await createLead(admin, { firstName: 'B', status: 'engaged' });
    const c = await createLead(admin, { firstName: 'C', status: 'engaged' });

    const column = async () => {
      const res = await api().get('/v1/leads/board').set(bearer(admin));
      const board = res.body as LeadBoardResponse;
      expect(board.columns.map((col) => col.status)).toEqual(
        admin.me.organization.leadStatuses.map((s) => s.key),
      );
      return board.columns.find((col) => col.status === 'engaged')!.leads.map((l) => l.firstName);
    };
    // Newest first at the top of a column.
    expect(await column()).toEqual(['C', 'B', 'A']);

    // Drop A between C and B.
    const move = await api()
      .patch(`/v1/leads/${a.id}/move`)
      .set(bearer(admin))
      .send({ status: 'engaged', afterId: c.id, beforeId: b.id });
    expect(move.status).toBe(200);
    expect(await column()).toEqual(['C', 'A', 'B']);

    // Move C to the bottom of another column.
    await api().patch(`/v1/leads/${c.id}/move`).set(bearer(admin)).send({ status: 'nurturing' });
    expect(await column()).toEqual(['A', 'B']);
  });

  it('survives many midpoint inserts (rank rebalancing)', async () => {
    const top = await createLead(admin, { firstName: 'Top', status: 'nurturing' });
    const bottom = await createLead(admin, { firstName: 'Bottom', status: 'nurturing' });
    // bottom was created last so it is on top; put "top" first explicitly.
    await api()
      .patch(`/v1/leads/${top.id}/move`)
      .set(bearer(admin))
      .send({ status: 'nurturing', beforeId: bottom.id });
    let above = top.id;
    for (let i = 0; i < 60; i++) {
      const card = await createLead(admin, { firstName: `Mid${i}`, status: 'unqualified' });
      const res = await api()
        .patch(`/v1/leads/${card.id}/move`)
        .set(bearer(admin))
        .send({ status: 'nurturing', afterId: above, beforeId: bottom.id });
      expect(res.status).toBe(200);
      above = card.id;
    }
    const board = (await api().get('/v1/leads/board?perColumn=200').set(bearer(admin)))
      .body as LeadBoardResponse;
    const names = board.columns.find((col) => col.status === 'nurturing')!.leads.map((l) => l.firstName);
    expect(names.indexOf('Top')).toBeLessThan(names.indexOf('Mid0'));
    expect(names.indexOf('Mid59')).toBe(names.indexOf('Bottom') - 1);
  });

  it('runs bulk status, tag and assign actions', async () => {
    const x = await createLead(admin, { firstName: 'BulkX', tags: ['old'] });
    const y = await createLead(admin, { firstName: 'BulkY' });
    const ids = [x.id, y.id];

    const status = await api()
      .post('/v1/leads/bulk')
      .set(bearer(admin))
      .send({ action: 'status', ids, status: 'contacted' });
    expect(status.body).toEqual({ matched: 2, modified: 2 });

    await api()
      .post('/v1/leads/bulk')
      .set(bearer(admin))
      .send({ action: 'addTags', ids, tags: ['Q3', 'old', '$email'] });
    await api()
      .post('/v1/leads/bulk')
      .set(bearer(admin))
      .send({ action: 'removeTags', ids, tags: ['old', '$email'] });
    const withLiteral = await api().get(`/v1/leads/${y.id}`).set(bearer(admin));
    expect(withLiteral.body.tags).toEqual(['q3']);
    const lx = await api().get(`/v1/leads/${x.id}`).set(bearer(admin));
    expect(lx.body.tags).toEqual(['q3']);

    const unassign = await api()
      .post('/v1/leads/bulk')
      .set(bearer(admin))
      .send({ action: 'assign', ids, ownerId: null });
    expect(unassign.body.modified).toBe(2);
    const tags = await api().get('/v1/leads/tags').set(bearer(admin));
    expect(tags.body).toEqual(expect.arrayContaining(['eu', 'hot', 'q3']));
  });

  it('summarises the dashboard', async () => {
    const res = await api().get('/v1/dashboard/summary').set(bearer(admin));
    expect(res.status).toBe(200);
    expect(res.body.totals.leads).toBeGreaterThan(4);
    expect(res.body.trend).toHaveLength(30);
    expect(res.body.trend.at(-1).count).toBeGreaterThan(0);
    expect(res.body.byStatus.map((s: { status: string }) => s.status)).toEqual(
      admin.me.organization.leadStatuses.map((s) => s.key),
    );
    expect(res.body.totals.converted).toBe(1);
    expect(res.body.recentActivity.length).toBeGreaterThan(0);
  });
});

describe('workspace settings', () => {
  it('updates statuses but refuses to drop a status that leads still use', async () => {
    const admin = await registerOrg();
    await createLead(admin, { firstName: 'Keep', status: 'engaged' });
    const statuses = admin.me.organization.leadStatuses;

    const drop = await api()
      .patch('/v1/organization')
      .set(bearer(admin))
      .send({ leadStatuses: statuses.filter((s) => s.key !== 'engaged') });
    expect(drop.status).toBe(409);

    const renamed = statuses.map((s) =>
      s.key === 'engaged' ? { ...s, label: 'In talks', color: '#123456' } : s,
    );
    const ok = await api()
      .patch('/v1/organization')
      .set(bearer(admin))
      .send({ leadStatuses: renamed, timezone: 'Asia/Kolkata', currency: 'INR' });
    expect(ok.status).toBe(200);
    expect(ok.body.leadStatuses.find((s: { key: string }) => s.key === 'engaged').label).toBe('In talks');
    expect(ok.body.timezone).toBe('Asia/Kolkata');

    const badTz = await api().patch('/v1/organization').set(bearer(admin)).send({ timezone: 'Mars/Olympus' });
    expect(badTz.status).toBe(400);
  });
});
