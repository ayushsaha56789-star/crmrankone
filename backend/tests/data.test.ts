import { beforeAll, describe, expect, it } from 'vitest';
import type {
  CompanyDTO,
  ContactDTO,
  ImportResult,
  LeadDTO,
  Paginated,
  SavedViewDTO,
  SearchResponse,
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
  pngBytes,
  registerOrg,
  setPlan,
  type TestUser,
  upload,
  verifyEmail,
} from './helpers/api.js';

const runImport = (user: TestUser, resource: string, body: Record<string, unknown>) =>
  api().post(`/v1/imports/${resource}`).set(bearer(user)).send(body);

/** Parses our CSV output (quoted cells, CRLF rows). Enough for assertions. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const body = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]!;
    if (quoted) {
      if (ch === '"' && body[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && body[i + 1] === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i++;
    } else cell += ch;
  }
  return rows;
}

describe('CSV import', () => {
  let admin: TestUser;
  beforeAll(async () => {
    admin = await registerOrg({ organizationName: 'Import Co' });
    await createCompany(admin, { name: 'Acme Corp', domain: 'acme.io' });
  });

  it('dry-runs by default and writes nothing', async () => {
    const res = await runImport(admin, 'leads', {
      rows: [{ fullName: 'Dry Run', email: 'dry@example.com' }],
    });
    expect(res.status).toBe(200);
    expect(res.body as ImportResult).toMatchObject({ dryRun: true, total: 1, created: 1, failed: 0 });
    const list = await api().get('/v1/leads').query({ q: 'dry@example.com' }).set(bearer(admin));
    expect((list.body as Paginated<LeadDTO>).totalResults).toBe(0);
  });

  it('imports leads: names, labels, numbers, tags, company links, duplicates within the file', async () => {
    const rows = [
      {
        fullName: 'Lovelace, Ada',
        email: 'ADA@example.com',
        status: 'Qualified',
        source: 'Event',
        value: '$12,500.50',
        tags: 'VIP; london | vip',
        companyName: 'acme corp',
      },
      { fullName: 'Ada Again', email: 'ada@example.com' },
      { firstName: 'Bad', status: 'Scorching', value: 'lots', email: 'not-an-email' },
      { firstName: '', lastName: 'Nameless' },
      { fullName: 'Charles Babbage', companyName: 'Analytical Engines' },
    ];
    const dry = (await runImport(admin, 'leads', { rows, tags: ['csv'] })).body as ImportResult;
    expect(dry).toMatchObject({ created: 2, skipped: 1, failed: 2 });
    expect(dry.issues).toEqual(
      expect.arrayContaining([
        { row: 2, field: 'email', message: 'Same email as row 1' },
        { row: 3, field: 'status', message: 'Unknown status "Scorching"' },
        { row: 3, field: 'value', message: '"lots" isn\'t a number' },
        expect.objectContaining({ row: 3, field: 'email' }),
        { row: 4, field: 'firstName', message: 'First name is empty' },
      ]),
    );

    const real = await runImport(admin, 'leads', { rows, tags: ['csv'], dryRun: false });
    expect(real.body).toMatchObject({ dryRun: false, created: 2, skipped: 1, failed: 2 });

    const ada = (
      (await api().get('/v1/leads').query({ q: 'ada@example.com' }).set(bearer(admin)))
        .body as Paginated<LeadDTO>
    ).results[0]!;
    expect(ada).toMatchObject({
      firstName: 'Ada',
      lastName: 'Lovelace',
      email: 'ada@example.com',
      status: 'qualified',
      source: 'event',
      value: 12500.5,
      companyName: 'Acme Corp',
      company: { name: 'Acme Corp' },
    });
    expect(ada.tags.sort()).toEqual(['csv', 'london', 'vip']);
    expect(ada.owner?.id).toBe(admin.me.user.id);

    const babbage = (
      (await api().get('/v1/leads').query({ q: 'babbage' }).set(bearer(admin))).body as Paginated<LeadDTO>
    ).results[0]!;
    expect(babbage).toMatchObject({ companyName: 'Analytical Engines', company: null, source: 'import' });

    const timeline = await api().get(`/v1/leads/${ada.id}/activity`).set(bearer(admin));
    expect(timeline.body[0]).toMatchObject({ type: 'lead.created', detail: 'Imported from CSV' });

    const auditLog = await api().get('/v1/audit-logs').set(bearer(admin));
    const entry = (auditLog.body.results as { action: string; meta: Record<string, unknown> }[]).find(
      (e) => e.action === 'data.imported',
    );
    expect(entry?.meta).toMatchObject({ resource: 'leads', created: 2, failed: 2 });
  });

  it('skips or updates existing records', async () => {
    await createLead(admin, { firstName: 'Existing', email: 'existing@example.com', tags: ['old'] });
    const rows = [{ email: 'EXISTING@example.com', title: 'CFO', tags: 'new', status: 'engaged' }];

    const skip = (await runImport(admin, 'leads', { rows, dryRun: false })).body as ImportResult;
    expect(skip).toMatchObject({ created: 0, updated: 0, skipped: 1, failed: 0 });

    const update = (await runImport(admin, 'leads', { rows, duplicates: 'update', dryRun: false }))
      .body as ImportResult;
    expect(update).toMatchObject({ created: 0, updated: 1, skipped: 0, failed: 0 });
    const lead = (
      (await api().get('/v1/leads').query({ q: 'existing@example.com' }).set(bearer(admin)))
        .body as Paginated<LeadDTO>
    ).results[0]!;
    // Mapped fields change; the name (not in the file) stays; tags are added, not replaced.
    expect(lead).toMatchObject({ firstName: 'Existing', title: 'CFO', status: 'engaged', source: 'manual' });
    expect(lead.tags.sort()).toEqual(['new', 'old']);
  });

  it('imports companies: size ranges and head counts, domain from website, match by domain or name', async () => {
    const rows = [
      { name: 'Globex', website: 'https://www.globex.com/about', size: '35', annualRevenue: '1.200.000,00' },
      { name: 'Initrode', size: '201–500 employees', industry: 'Software' },
      { name: 'Acme duplicate', domain: 'ACME.io' },
      { name: 'acme corp' },
      { name: 'Huge Co', size: 'enormous' },
    ];
    const res = (await runImport(admin, 'companies', { rows, dryRun: false })).body as ImportResult;
    expect(res).toMatchObject({ created: 2, skipped: 2, failed: 1 });
    expect(res.issues).toEqual([{ row: 5, field: 'size', message: '"enormous" isn\'t a company size' }]);

    const globex = (
      (await api().get('/v1/companies').query({ q: 'globex' }).set(bearer(admin)))
        .body as Paginated<CompanyDTO>
    ).results[0]!;
    expect(globex).toMatchObject({ domain: 'globex.com', size: '11-50', annualRevenue: 1_200_000 });
  });

  it('imports contacts and links them by company name, then by email domain', async () => {
    const rows = [
      { fullName: 'Wile E. Coyote', email: 'wile@acme.io', jobTitle: 'Customer' },
      { firstName: 'Road', lastName: 'Runner', companyName: 'ACME CORP', mobile: '+1 555 0100' },
      { firstName: 'Lone', companyName: 'Nowhere Ltd' },
    ];
    const res = (await runImport(admin, 'contacts', { rows, dryRun: false })).body as ImportResult;
    expect(res).toMatchObject({ created: 3, failed: 0 });
    expect(res.warnings).toEqual([
      "1 contact names a company that isn't in your CRM yet, so it was imported without one.",
    ]);
    const list = (await api().get('/v1/contacts').query({ sortBy: 'firstName:asc' }).set(bearer(admin)))
      .body as Paginated<ContactDTO>;
    const byName = Object.fromEntries(list.results.map((c) => [c.firstName, c.company?.name ?? null]));
    expect(byName).toMatchObject({ Wile: 'Acme Corp', Road: 'Acme Corp', Lone: null });
  });

  it('rejects unknown fields, too many rows and callers without the import permission', async () => {
    const unknown = await runImport(admin, 'leads', { rows: [{ firstName: 'x', password: 'y' }] });
    expect(unknown.status).toBe(400);
    expect(unknown.body.fields.rows[0]).toContain('password');

    const tooMany = await runImport(admin, 'leads', {
      rows: Array.from({ length: 5001 }, () => ({ firstName: 'x' })),
    });
    expect(tooMany.status).toBe(400);

    await verifyEmail(admin);
    const rep = await addMember(admin, 'sales_rep');
    expect((await runImport(rep, 'leads', { rows: [{ firstName: 'x' }] })).status).toBe(403);
    expect((await runImport(admin, 'deals', { rows: [{ firstName: 'x' }] })).status).toBe(400);
  });

  it('checks the lead limit of the plan for the whole import', async () => {
    const org = await registerOrg({ organizationName: 'Tiny Plan' });
    const rows = Array.from({ length: 1001 }, (_, i) => ({ firstName: `L${i}` }));
    const dry = (await runImport(org, 'leads', { rows })).body as ImportResult;
    expect(dry.warnings[0]).toMatch(/up to 1,000 leads/);
    const real = await runImport(org, 'leads', { rows, dryRun: false });
    expect(real.status).toBe(402);
    expect(real.body.code).toBe('SUBSCRIPTION_LIMIT_REACHED');
  });
});

describe('CSV export', () => {
  let admin: TestUser;
  let rep: TestUser;
  beforeAll(async () => {
    admin = await registerOrg({ organizationName: 'Export Co' });
    await verifyEmail(admin);
    admin = await setPlan(admin, 'professional');
    rep = await addMember(admin, 'team_manager', 'Tina');
  });

  it('exports the filtered list as CSV with a BOM and neutralised formulas', async () => {
    await createLead(admin, {
      firstName: '=HYPERLINK("http://evil.example","click")',
      lastName: 'Smith, "Jr"',
      email: 'formula@example.com',
      tags: ['vip', 'eu'],
      value: 900,
    });
    await createLead(admin, { firstName: 'Other', email: 'other@example.com' });

    const res = await api()
      .get('/v1/exports/leads')
      .query({ q: 'formula@example.com' })
      .set(bearer(admin))
      .buffer(true)
      .parse((response, done) => {
        let text = '';
        response.setEncoding('utf8');
        response.on('data', (chunk: string) => (text += chunk));
        response.on('end', () => done(null, text));
      });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(res.headers['content-disposition']).toMatch(
      /^attachment; filename="leads-\d{4}-\d{2}-\d{2}\.csv"$/,
    );
    const text = res.body as string;
    expect(text.startsWith('\uFEFF')).toBe(true);

    const [header, ...rows] = parseCsv(text);
    expect(header!.slice(0, 3)).toEqual(['First name', 'Last name', 'Email']);
    expect(rows).toHaveLength(1);
    const row = Object.fromEntries(header!.map((h, i) => [h, rows[0]![i]]));
    expect(row['First name']).toBe('\'=HYPERLINK("http://evil.example","click")');
    expect(row['Last name']).toBe('Smith, "Jr"');
    expect(row.Tags).toBe('vip; eu');
    expect(row['Deal value']).toBe('900');
    expect(row.Status).toBe('New');

    const auditLog = await api().get('/v1/audit-logs').set(bearer(admin));
    const entry = (auditLog.body.results as { action: string; meta: Record<string, unknown> }[]).find(
      (e) => e.action === 'data.exported',
    );
    expect(entry?.meta).toMatchObject({ resource: 'leads', rows: 1, filters: { q: 'formula@example.com' } });
  });

  it('respects data scope and permissions', async () => {
    await createContact(admin, { firstName: 'AdminOnly' });
    await createContact(rep, { firstName: 'TeamOne' });
    const res = await api().get('/v1/exports/contacts').set(bearer(rep)).buffer(true);
    expect(res.status).toBe(200);
    const text = String(res.text);
    expect(text).toContain('TeamOne');
    expect(text).not.toContain('AdminOnly');

    const salesRep = await addMember(admin, 'sales_rep');
    expect((await api().get('/v1/exports/leads').set(bearer(salesRep))).status).toBe(403);
    expect(
      (await api().get('/v1/exports/leads').query({ sortBy: 'password:asc' }).set(bearer(admin))).status,
    ).toBe(400);
  });
});

describe('saved views', () => {
  let admin: TestUser;
  let rep: TestUser;
  beforeAll(async () => {
    admin = await registerOrg({ organizationName: 'Views Co' });
    await verifyEmail(admin);
    admin = await setPlan(admin, 'professional');
    rep = await addMember(admin, 'sales_rep', 'Vic');
  });

  it('saves a view, drops the page and validates the filters', async () => {
    const res = await api()
      .post('/v1/views')
      .set(bearer(rep))
      .send({ resource: 'leads', name: 'Hot', query: '?status=qualified,engaged&sortBy=value:desc&page=4' });
    expect(res.status).toBe(201);
    const view = res.body as SavedViewDTO;
    expect(view).toMatchObject({ name: 'Hot', shared: false, canEdit: true });
    expect(new URLSearchParams(view.query).get('page')).toBeNull();
    expect(new URLSearchParams(view.query).get('status')).toBe('qualified,engaged');

    const bad = await api()
      .post('/v1/views')
      .set(bearer(rep))
      .send({ resource: 'leads', name: 'Bad', query: 'sortBy=password:asc' });
    expect(bad.status).toBe(400);
    expect(bad.body.fields.query).toBeDefined();
  });

  it('shows private views to their owner only and shared views to everyone', async () => {
    await api()
      .post('/v1/views')
      .set(bearer(admin))
      .send({ resource: 'leads', name: 'Mine only', query: 'tag=x' });
    const shared = await api()
      .post('/v1/views')
      .set(bearer(admin))
      .send({ resource: 'leads', name: 'Team view', query: 'tag=team', shared: true });

    const repViews = (await api().get('/v1/views').query({ resource: 'leads' }).set(bearer(rep)))
      .body as SavedViewDTO[];
    expect(repViews.map((v) => v.name)).toEqual(['Hot', 'Team view']);
    expect(repViews.find((v) => v.name === 'Team view')?.canEdit).toBe(false);

    expect(
      (await api().patch(`/v1/views/${shared.body.id}`).set(bearer(rep)).send({ name: 'Mine' })).status,
    ).toBe(403);
    expect((await api().delete(`/v1/views/${shared.body.id}`).set(bearer(rep))).status).toBe(403);

    const adminViews = (await api().get('/v1/views').query({ resource: 'leads' }).set(bearer(admin)))
      .body as SavedViewDTO[];
    expect(adminViews.map((v) => v.name)).not.toContain('Hot');
    const hot = repViews.find((v) => v.name === 'Hot')!;
    expect((await api().delete(`/v1/views/${hot.id}`).set(bearer(admin))).status).toBe(404);
  });

  it('needs the list permission', async () => {
    const dealManager = await addMember(admin, 'deal_manager');
    // Deal managers can't see contacts lists... but they can see leads.
    expect((await api().get('/v1/views').query({ resource: 'leads' }).set(bearer(dealManager))).status).toBe(
      200,
    );
    const workflow = await addMember(admin, 'workflow_manager');
    expect((await api().get('/v1/views').query({ resource: 'companies' }).set(bearer(workflow))).status).toBe(
      200,
    );
  });
});

describe('global search', () => {
  let admin: TestUser;
  let rep: TestUser;
  let otherRep: TestUser;
  beforeAll(async () => {
    admin = await registerOrg({ organizationName: 'Search Co' });
    await verifyEmail(admin);
    admin = await setPlan(admin, 'professional');
    rep = await addMember(admin, 'sales_rep', 'Sam');
    otherRep = await addMember(admin, 'sales_rep', 'Sue');
  });

  it('finds every record type, with parents for tasks, notes and files', async () => {
    const company = await createCompany(rep, { name: 'Zephyr Labs', domain: 'zephyr.io' });
    const lead = await createLead(rep, { firstName: 'Zephyrine', lastName: 'Ward' });
    await createContact(rep, { firstName: 'Zed', lastName: 'Zephyr', companyId: company.id });
    await createTask(rep, { title: 'Zephyr kickoff', related: { type: 'lead', id: lead.id } });
    await createNote(rep, lead.id, '<p>Talked about the Zephyr rollout in detail</p>');
    await upload(rep, { type: 'company', id: company.id }, pngBytes(), 'zephyr-logo.png');

    const res = await api().get('/v1/search').query({ q: 'zephyr' }).set(bearer(rep));
    expect(res.status).toBe(200);
    const body = res.body as SearchResponse;
    expect(body.groups.map((g) => g.type)).toEqual(['lead', 'company', 'contact', 'task', 'note', 'file']);
    const hit = (type: string) => body.groups.find((g) => g.type === type)!.hits[0]!;
    expect(hit('company')).toMatchObject({ title: 'Zephyr Labs', domain: 'zephyr.io' });
    expect(hit('contact')).toMatchObject({ title: 'Zed Zephyr', subtitle: 'Zephyr Labs' });
    expect(hit('task').parent).toMatchObject({ type: 'lead', id: lead.id, label: 'Zephyrine Ward' });
    expect(hit('note').title).toContain('Zephyr rollout');
    expect(hit('file')).toMatchObject({
      title: 'zephyr-logo.png',
      parent: { type: 'company', id: company.id },
    });

    const onlyPeople = await api()
      .get('/v1/search')
      .query({ q: 'zephyr', types: 'lead,contact' })
      .set(bearer(rep));
    expect((onlyPeople.body as SearchResponse).groups.map((g) => g.type)).toEqual(['lead', 'contact']);

    const multiWord = await api().get('/v1/search').query({ q: 'zephyrine ward' }).set(bearer(rep));
    expect((multiWord.body as SearchResponse).groups.map((g) => g.type)).toEqual(['lead']);
  });

  it("never returns records, notes or files outside the caller's scope", async () => {
    const lead = await createLead(otherRep, { firstName: 'Quasar', lastName: 'Secret' });
    await createNote(otherRep, lead.id, '<p>Quasar pricing is confidential</p>');
    await upload(otherRep, { type: 'lead', id: lead.id }, pngBytes(), 'quasar.png');

    const res = await api().get('/v1/search').query({ q: 'quasar' }).set(bearer(rep));
    expect((res.body as SearchResponse).groups).toEqual([]);

    const adminRes = await api().get('/v1/search').query({ q: 'quasar' }).set(bearer(admin));
    expect((adminRes.body as SearchResponse).groups.map((g) => g.type)).toEqual(['lead', 'note', 'file']);
  });

  it('validates the query and treats regex characters literally', async () => {
    expect((await api().get('/v1/search').query({ q: 'a' }).set(bearer(rep))).status).toBe(400);
    const res = await api().get('/v1/search').query({ q: '.* (' }).set(bearer(rep));
    expect(res.status).toBe(200);
    expect((res.body as SearchResponse).groups).toEqual([]);
  });
});
