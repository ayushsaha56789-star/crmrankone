import { beforeAll, describe, expect, it } from 'vitest';
import type { ActivityDTO, CompanyDTO, LeadDTO, Paginated } from '@rankone/shared';
import {
  addMember,
  api,
  bearer,
  createCompany,
  createLead,
  createNote,
  createTask,
  registerOrg,
  type TestUser,
  verifyEmail,
} from './helpers/api.js';

describe('companies CRUD', () => {
  let admin: TestUser;
  beforeAll(async () => {
    admin = await registerOrg({ organizationName: 'Companies Inc' });
  });

  it('creates a company, deriving the domain from the website', async () => {
    const res = await api()
      .post('/v1/companies')
      .set(bearer(admin))
      .send({
        name: '  Globex ',
        website: 'www.globex.com/about',
        size: '51-200',
        annualRevenue: '1200000',
        tags: ['Target', 'target'],
      });
    expect(res.status).toBe(201);
    const company = res.body as CompanyDTO;
    expect(company).toMatchObject({
      name: 'Globex',
      website: 'https://www.globex.com/about',
      domain: 'globex.com',
      size: '51-200',
      annualRevenue: 1_200_000,
      tags: ['target'],
      leadCount: 0,
    });
    expect(company.owner?.id).toBe(admin.me.user.id);
  });

  it('normalises pasted domains and rejects bad input', async () => {
    const ok = await createCompany(admin, { name: 'Umbrella', domain: 'HTTPS://WWW.Umbrella.co.uk/path' });
    expect(ok.domain).toBe('umbrella.co.uk');

    const bad = await api().post('/v1/companies').set(bearer(admin)).send({
      name: '',
      domain: 'not a domain',
      size: 'huge',
      website: 'javascript:alert(1)',
      extra: true,
    });
    expect(bad.status).toBe(400);
    expect(Object.keys(bad.body.fields)).toEqual(
      expect.arrayContaining(['name', 'domain', 'size', 'website']),
    );
  });

  it('rejects a duplicate domain with 409, however it is written', async () => {
    await createCompany(admin, { name: 'Hooli', domain: 'hooli.com' });
    const res = await api()
      .post('/v1/companies')
      .set(bearer(admin))
      .send({ name: 'Hooli again', website: 'https://www.HOOLI.com' });
    expect(res.status).toBe(409);
    expect(res.body.details.field).toBe('domain');
  });

  it('searches, filters (case-insensitive industry), sorts and lists industries', async () => {
    await createCompany(admin, { name: 'Zeta Bank', industry: 'Banking', size: '1001-5000' });
    await createCompany(admin, { name: 'Alpha Bank', industry: 'banking', size: '11-50' });
    const filtered = await api()
      .get('/v1/companies')
      .query({ industry: 'BANKING', sortBy: 'name:asc' })
      .set(bearer(admin));
    expect(filtered.status).toBe(200);
    expect((filtered.body as Paginated<CompanyDTO>).results.map((c) => c.name)).toEqual([
      'Alpha Bank',
      'Zeta Bank',
    ]);

    const search = await api().get('/v1/companies').query({ q: 'zeta' }).set(bearer(admin));
    expect((search.body as Paginated<CompanyDTO>).results.map((c) => c.name)).toEqual(['Zeta Bank']);

    const bySize = await api().get('/v1/companies').query({ size: '11-50' }).set(bearer(admin));
    expect((bySize.body as Paginated<CompanyDTO>).results.map((c) => c.name)).toEqual(['Alpha Bank']);

    const industries = await api().get('/v1/companies/industries').set(bearer(admin));
    expect(industries.body).toEqual(expect.arrayContaining(['Banking', 'banking']));
  });

  it('updates, fills an empty domain from a new website and records activity', async () => {
    const company = await createCompany(admin, { name: 'Vandelay' });
    const res = await api()
      .patch(`/v1/companies/${company.id}`)
      .set(bearer(admin))
      .send({ website: 'vandelay.io', industry: 'Import/export' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ domain: 'vandelay.io', industry: 'Import/export' });

    const activity = await api().get(`/v1/companies/${company.id}/activity`).set(bearer(admin));
    expect((activity.body as ActivityDTO[]).map((a) => a.type)).toEqual([
      'company.updated',
      'company.created',
    ]);
  });
});

describe('lead ↔ company links', () => {
  let admin: TestUser;
  beforeAll(async () => {
    admin = await registerOrg({ organizationName: 'Links Inc' });
  });

  it('links a lead, mirrors the name, counts it and follows renames', async () => {
    const company = await createCompany(admin, { name: 'Acme Corp', domain: 'acme-links.com' });
    const lead = (await createLead(admin, {
      companyName: 'typed text',
      companyId: company.id,
    })) as unknown as LeadDTO;
    expect(lead.companyName).toBe('Acme Corp');
    expect(lead.company).toEqual({ id: company.id, name: 'Acme Corp', domain: 'acme-links.com' });

    const detail = await api().get(`/v1/companies/${company.id}`).set(bearer(admin));
    expect(detail.body.leadCount).toBe(1);

    const people = await api().get('/v1/leads').query({ companyId: company.id }).set(bearer(admin));
    expect((people.body as Paginated<LeadDTO>).results.map((l) => l.id)).toEqual([lead.id]);

    await api().patch(`/v1/companies/${company.id}`).set(bearer(admin)).send({ name: 'Acme Holdings' });
    const renamed = await api().get(`/v1/leads/${lead.id}`).set(bearer(admin));
    expect(renamed.body.companyName).toBe('Acme Holdings');
    expect(renamed.body.company.name).toBe('Acme Holdings');
  });

  it('keeps the link when a form re-sends it, and unlinks when a different name is typed', async () => {
    const company = await createCompany(admin, { name: 'Stark Industries' });
    const lead = await createLead(admin, { companyId: company.id });

    const resend = await api()
      .patch(`/v1/leads/${lead.id}`)
      .set(bearer(admin))
      .send({ companyId: company.id, companyName: 'Stark Industries', title: 'CEO' });
    expect(resend.body.company?.id).toBe(company.id);

    const typed = await api()
      .patch(`/v1/leads/${lead.id}`)
      .set(bearer(admin))
      .send({ companyName: 'Wayne Corp' });
    expect(typed.status).toBe(200);
    expect(typed.body).toMatchObject({ companyName: 'Wayne Corp', company: null });

    // The timeline shows the company name change, never raw ids.
    const activity = await api().get(`/v1/leads/${lead.id}/activity`).set(bearer(admin));
    const changes = (activity.body as ActivityDTO[]).flatMap((a) => Object.keys(a.changes ?? {}));
    expect(changes).toContain('companyName');
    expect(changes).not.toContain('companyId');
  });

  it('rejects links to unknown companies', async () => {
    const res = await api()
      .post('/v1/leads')
      .set(bearer(admin))
      .send({ firstName: 'Nope', companyId: '0123456789abcdef01234567' });
    expect(res.status).toBe(400);
    expect(res.body.fields.companyId).toBeDefined();
  });

  it('deleting a company unlinks its leads and removes its notes and tasks', async () => {
    const company = await createCompany(admin, { name: 'Soon Gone' });
    const lead = await createLead(admin, { companyId: company.id });
    const note = await createNote(admin, company.id, '<p>Company note</p>', 'company');
    const task = await createTask(admin, { related: { type: 'company', id: company.id } });

    const del = await api().delete(`/v1/companies/${company.id}`).set(bearer(admin));
    expect(del.status).toBe(204);

    const after = await api().get(`/v1/leads/${lead.id}`).set(bearer(admin));
    expect(after.body).toMatchObject({ companyName: 'Soon Gone', company: null });
    expect((await api().get(`/v1/companies/${company.id}`).set(bearer(admin))).status).toBe(404);
    expect((await api().get(`/v1/tasks/${task.id}`).set(bearer(admin))).status).toBe(404);
    expect((await api().patch(`/v1/notes/${note.id}`).set(bearer(admin)).send({ pinned: true })).status).toBe(
      404,
    );
  });
});

describe('company access', () => {
  let admin: TestUser;
  let rep: TestUser;
  let dealManager: TestUser;
  let adminCompany: { id: string };
  beforeAll(async () => {
    admin = await registerOrg({ organizationName: 'Scoped Companies' });
    await verifyEmail(admin);
    rep = await addMember(admin, 'sales_rep', 'Rita');
    dealManager = await addMember(admin, 'deal_manager', 'Dean');
    adminCompany = await createCompany(admin, { name: 'Admin Only' });
  });

  it("hides companies outside the caller's data scope", async () => {
    expect((await api().get(`/v1/companies/${adminCompany.id}`).set(bearer(rep))).status).toBe(404);
    const list = await api().get('/v1/companies').set(bearer(rep));
    expect((list.body as Paginated<CompanyDTO>).results.map((c) => c.id)).not.toContain(adminCompany.id);
    expect(
      (await api().patch(`/v1/companies/${adminCompany.id}`).set(bearer(rep)).send({ name: 'Mine now' }))
        .status,
    ).toBe(404);
    expect((await api().delete(`/v1/companies/${adminCompany.id}`).set(bearer(rep))).status).toBe(404);
  });

  it("won't link a lead to a company the caller can't see", async () => {
    const res = await api()
      .post('/v1/leads')
      .set(bearer(rep))
      .send({ firstName: 'Sneaky', companyId: adminCompany.id });
    expect(res.status).toBe(400);
    expect(res.body.fields.companyId).toBeDefined();
  });

  it('lets a rep manage their own companies', async () => {
    const own = await createCompany(rep, { name: 'Rep Co' });
    expect((await api().get(`/v1/companies/${own.id}`).set(bearer(rep))).status).toBe(200);
    // ...and the admin (org scope) sees it too.
    expect((await api().get(`/v1/companies/${own.id}`).set(bearer(admin))).status).toBe(200);
  });

  it('requires companies:manage to write', async () => {
    const res = await api().post('/v1/companies').set(bearer(dealManager)).send({ name: 'Nope' });
    expect(res.status).toBe(403);
  });

  it('never crosses workspaces', async () => {
    const other = await registerOrg({ organizationName: 'Other Co' });
    expect((await api().get(`/v1/companies/${adminCompany.id}`).set(bearer(other))).status).toBe(404);
    const link = await api()
      .post('/v1/leads')
      .set(bearer(other))
      .send({ firstName: 'Cross', companyId: adminCompany.id });
    expect(link.status).toBe(400);
  });
});
