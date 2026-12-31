import { beforeAll, describe, expect, it } from 'vitest';
import type {
  ActivityDTO,
  AuditLogDTO,
  CompanyDTO,
  ContactDTO,
  CustomFieldDTO,
  ImportResult,
  LeadDTO,
  ListLayoutDTO,
  Paginated,
} from '@rankone/shared';
import {
  addMember,
  api,
  bearer,
  createCompany,
  createContact,
  createLead,
  registerOrg,
  setPlan,
  type TestUser,
  verifyEmail,
} from './helpers/api.js';

async function createField(user: TestUser, body: Record<string, unknown>): Promise<CustomFieldDTO> {
  const res = await api()
    .post('/v1/custom-fields')
    .set(bearer(user))
    .send({ resource: 'leads', ...body });
  if (res.status !== 201) throw new Error(`create field failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as CustomFieldDTO;
}

const patchLead = (user: TestUser, id: string, body: Record<string, unknown>) =>
  api().patch(`/v1/leads/${id}`).set(bearer(user)).send(body);

async function leadIds(user: TestUser, query: Record<string, string>): Promise<string[]> {
  const res = await api().get('/v1/leads').query(query).set(bearer(user));
  if (res.status !== 200) throw new Error(`list failed: ${res.status} ${JSON.stringify(res.body)}`);
  return (res.body as Paginated<LeadDTO>).results.map((l) => l.id);
}

function csvText(path: string, user: TestUser, query: Record<string, string> = {}) {
  return api()
    .get(path)
    .query(query)
    .set(bearer(user))
    .buffer(true)
    .parse((response, done) => {
      let text = '';
      response.setEncoding('utf8');
      response.on('data', (chunk: string) => (text += chunk));
      response.on('end', () => done(null, text));
    });
}

describe('custom field definitions', () => {
  let admin: TestUser;
  let rep: TestUser;
  beforeAll(async () => {
    admin = await registerOrg({ organizationName: 'Fields Co' });
    await verifyEmail(admin);
    admin = await setPlan(admin, 'professional');
    rep = await addMember(admin, 'sales_rep');
  });

  it('creates fields with keys and option keys made from labels', async () => {
    const field = await createField(admin, {
      label: 'Customer tier',
      type: 'select',
      options: [{ label: 'Gold' }, { label: 'Silver', color: '#64748B' }, { label: 'Gold rush' }],
      showInList: true,
      helpText: 'Set by account management',
    });
    expect(field).toMatchObject({
      resource: 'leads',
      key: 'customer_tier',
      type: 'select',
      required: false,
      showInList: true,
      order: 0,
      helpText: 'Set by account management',
    });
    expect(field.options).toEqual([
      { key: 'gold', label: 'Gold', color: '#6366f1' },
      { key: 'silver', label: 'Silver', color: '#64748b' },
      { key: 'gold_rush', label: 'Gold rush', color: '#14b8a6' },
    ]);

    const second = await createField(admin, { label: 'Customer tier', type: 'text' });
    expect(second).toMatchObject({ key: 'customer_tier_2', order: 1 });
  });

  it('lets every member read definitions but only admins change them', async () => {
    const list = await api().get('/v1/custom-fields').query({ resource: 'leads' }).set(bearer(rep));
    expect(list.status).toBe(200);
    expect((list.body as CustomFieldDTO[]).map((f) => f.key)).toEqual(['customer_tier', 'customer_tier_2']);

    const create = await api()
      .post('/v1/custom-fields')
      .set(bearer(rep))
      .send({ resource: 'leads', label: 'Sneaky', type: 'text' });
    expect(create.status).toBe(403);
    const field = (list.body as CustomFieldDTO[])[0]!;
    expect(
      (await api().patch(`/v1/custom-fields/${field.id}`).set(bearer(rep)).send({ label: 'x' })).status,
    ).toBe(403);
    expect((await api().delete(`/v1/custom-fields/${field.id}`).set(bearer(rep))).status).toBe(403);
    expect((await api().get(`/v1/custom-fields/${field.id}/usage`).set(bearer(rep))).status).toBe(403);
  });

  it('validates definitions', async () => {
    const send = (body: Record<string, unknown>) =>
      api()
        .post('/v1/custom-fields')
        .set(bearer(admin))
        .send({ resource: 'leads', ...body });

    const cases: [Record<string, unknown>, string][] = [
      [{ label: 'Agreed', type: 'checkbox', required: true }, 'required'],
      [{ label: 'Plan', type: 'select' }, 'options'],
      [{ label: 'Notes', type: 'text', options: [{ label: 'A' }] }, 'options'],
      [{ label: 'Dup', type: 'select', options: [{ label: 'A' }, { label: 'a' }] }, 'options'],
      [{ label: '<b>x</b>', type: 'text' }, 'label'],
      [{ label: 'Bad key', key: '9lives', type: 'text' }, 'key'],
      [{ label: 'Reserved', key: 'constructor', type: 'text' }, 'key'],
      [{ label: 'Weird', type: 'rich_text' }, 'type'],
      [{ label: 'Extra', type: 'text', orgId: 'x' }, '_form'],
    ];
    for (const [body, field] of cases) {
      const res = await send(body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(Object.keys(res.body.fields as object), JSON.stringify(body)).toContain(field);
    }

    const dup = await send({ label: 'Again', key: 'customer_tier', type: 'text' });
    expect(dup.status).toBe(409);
    expect(dup.body.details).toEqual({ field: 'key' });
  });

  it('updates labels and options but never the key or type', async () => {
    const field = await createField(admin, {
      label: 'Stage',
      type: 'multiselect',
      options: [{ label: 'One' }, { label: 'Two' }],
    });
    const res = await api()
      .patch(`/v1/custom-fields/${field.id}`)
      .set(bearer(admin))
      .send({
        label: 'Stages',
        options: [{ key: 'two', label: 'Second' }, { key: 'one', label: 'First' }, { label: 'Third' }],
        required: true,
      });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ key: 'stage', label: 'Stages', required: true });
    expect((res.body as CustomFieldDTO).options).toEqual([
      { key: 'two', label: 'Second', color: field.options[1]!.color },
      { key: 'one', label: 'First', color: field.options[0]!.color },
      { key: 'third', label: 'Third', color: '#14b8a6' },
    ]);

    for (const body of [{ type: 'text' }, { key: 'other' }, { resource: 'companies' }]) {
      expect((await api().patch(`/v1/custom-fields/${field.id}`).set(bearer(admin)).send(body)).status).toBe(
        400,
      );
    }
    const empty = await api().patch(`/v1/custom-fields/${field.id}`).set(bearer(admin)).send({ options: [] });
    expect(empty.status).toBe(400);
    const text = (await api().get('/v1/custom-fields').set(bearer(admin))).body as CustomFieldDTO[];
    const plain = text.find((f) => f.key === 'customer_tier_2')!;
    const noOptions = await api()
      .patch(`/v1/custom-fields/${plain.id}`)
      .set(bearer(admin))
      .send({ options: [{ label: 'A' }] });
    expect(noOptions.status).toBe(400);
    await api().delete(`/v1/custom-fields/${field.id}`).set(bearer(admin));
  });

  it('reorders the fields of one record type', async () => {
    const fields = (await api().get('/v1/custom-fields').query({ resource: 'leads' }).set(bearer(admin)))
      .body as CustomFieldDTO[];
    const ids = fields.map((f) => f.id).reverse();
    const res = await api()
      .put('/v1/custom-fields/order')
      .set(bearer(admin))
      .send({ resource: 'leads', ids });
    expect(res.status).toBe(200);
    expect((res.body as CustomFieldDTO[]).map((f) => f.id)).toEqual(ids);

    const partial = await api()
      .put('/v1/custom-fields/order')
      .set(bearer(admin))
      .send({ resource: 'leads', ids: ids.slice(1) });
    expect(partial.status).toBe(400);
    const wrongType = await api()
      .put('/v1/custom-fields/order')
      .set(bearer(admin))
      .send({ resource: 'companies', ids });
    expect(wrongType.status).toBe(400);
  });

  it('caps fields per record type by plan', async () => {
    const free = await registerOrg({ organizationName: 'Small Fields' });
    for (let i = 1; i <= 5; i++) await createField(free, { label: `Field ${i}`, type: 'text' });
    const sixth = await api()
      .post('/v1/custom-fields')
      .set(bearer(free))
      .send({ resource: 'leads', label: 'Field 6', type: 'text' });
    expect(sixth.status).toBe(402);
    expect(sixth.body).toMatchObject({
      code: 'SUBSCRIPTION_LIMIT_REACHED',
      details: { resource: 'maxCustomFields', limit: 5, current: 5 },
    });
    // The cap is per record type.
    await createField(free, { resource: 'contacts', label: 'Field 1', type: 'text' });
    const pro = await setPlan(free, 'professional');
    await createField(pro, { label: 'Field 6', type: 'text' });
  });

  it('audits definition changes', async () => {
    const field = await createField(admin, { label: 'Audited', type: 'number' });
    await api().patch(`/v1/custom-fields/${field.id}`).set(bearer(admin)).send({ label: 'Audited twice' });
    await api().delete(`/v1/custom-fields/${field.id}`).set(bearer(admin));
    const logs = await api().get('/v1/audit-logs').query({ limit: 20 }).set(bearer(admin));
    const actions = (logs.body as Paginated<AuditLogDTO>).results.map((l) => l.action);
    expect(actions).toEqual(
      expect.arrayContaining(['custom_field.created', 'custom_field.updated', 'custom_field.deleted']),
    );
  });
});

describe('custom field values', () => {
  let admin: TestUser;
  let tier: CustomFieldDTO;
  let langs: CustomFieldDTO;
  beforeAll(async () => {
    admin = await setPlan(await registerOrg({ organizationName: 'Values Co' }), 'professional');
    tier = await createField(admin, {
      label: 'Tier',
      type: 'select',
      options: [{ label: 'Gold' }, { label: 'Silver' }],
    });
    langs = await createField(admin, {
      label: 'Languages',
      type: 'multiselect',
      options: [{ label: 'English' }, { label: 'German' }, { label: 'French' }],
    });
    await createField(admin, { label: 'Budget', type: 'currency' });
    await createField(admin, { label: 'Renewal', type: 'date' });
    await createField(admin, { label: 'Newsletter', type: 'checkbox' });
    await createField(admin, { label: 'Portal', type: 'url' });
    await createField(admin, { label: 'Billing email', type: 'email' });
    await createField(admin, { label: 'Notes for AM', type: 'textarea' });
  });

  it('stores normalised values on create and returns them', async () => {
    const lead = (await createLead(admin, {
      customFields: {
        tier: 'gold',
        languages: ['german', 'english', 'german'],
        budget: 1250.5,
        renewal: '2027-01-31',
        newsletter: false,
        portal: 'portal.acme.com',
        billing_email: 'Billing@Acme.com',
        notes_for_am: '',
      },
    })) as unknown as LeadDTO;
    expect(lead.customFields).toEqual({
      tier: 'gold',
      languages: ['german', 'english'],
      budget: 1250.5,
      renewal: '2027-01-31',
      newsletter: false,
      portal: 'https://portal.acme.com',
      billing_email: 'billing@acme.com',
    });
    const plain = (await createLead(admin)) as unknown as LeadDTO;
    expect(plain.customFields).toEqual({});
  });

  it('rejects values that break the definitions, keyed by field', async () => {
    const res = await api()
      .post('/v1/leads')
      .set(bearer(admin))
      .send({
        firstName: 'Bad',
        customFields: {
          tier: 'bronze',
          languages: 'english',
          budget: '12',
          renewal: '2027-02-30',
          newsletter: 'yes',
          portal: 'javascript:alert(1)',
          billing_email: 'nope',
          ghost: 'boo',
        },
      });
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.fields as object).sort()).toEqual(
      [
        'customFields.billing_email',
        'customFields.budget',
        'customFields.ghost',
        'customFields.languages',
        'customFields.newsletter',
        'customFields.portal',
        'customFields.renewal',
        'customFields.tier',
      ].sort(),
    );
    expect(res.body.fields['customFields.tier']).toEqual(['Pick one of the options']);

    const injected = await api()
      .post('/v1/leads')
      .set(bearer(admin))
      .send({ firstName: 'Bad', customFields: { tier: { $ne: null } } });
    expect(injected.status).toBe(400);
    const badKey = await api()
      .post('/v1/leads')
      .set(bearer(admin))
      .send({ firstName: 'Bad', customFields: { 'a.b': 'x', $where: 'x' } });
    expect(badKey.status).toBe(400);
  });

  it('patches only the keys sent, clears with null and records the change', async () => {
    const lead = await createLead(admin, { customFields: { tier: 'gold', budget: 100 } });
    const res = await patchLead(admin, lead.id, { customFields: { budget: 250, tier: null } });
    expect(res.status).toBe(200);
    expect((res.body as LeadDTO).customFields).toEqual({ budget: 250 });

    const same = await patchLead(admin, lead.id, { customFields: { budget: 250 } });
    expect(same.status).toBe(200);

    const activity = (await api().get(`/v1/leads/${lead.id}/activity`).set(bearer(admin)))
      .body as ActivityDTO[];
    const updates = activity.filter((a) => a.type === 'lead.updated');
    expect(updates).toHaveLength(1);
    expect(updates[0]!.changes).toEqual({
      'cf.budget': { from: 100, to: 250 },
      'cf.tier': { from: 'gold', to: null },
    });
  });

  it('keeps concurrent edits of different fields', async () => {
    const lead = await createLead(admin);
    const results = await Promise.all([
      patchLead(admin, lead.id, { customFields: { tier: 'silver' } }),
      patchLead(admin, lead.id, { customFields: { budget: 9 } }),
      patchLead(admin, lead.id, { customFields: { renewal: '2027-06-01' } }),
    ]);
    expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
    const after = (await api().get(`/v1/leads/${lead.id}`).set(bearer(admin))).body as LeadDTO;
    expect(after.customFields).toEqual({ tier: 'silver', budget: 9, renewal: '2027-06-01' });
  });

  it('enforces required fields on create, and stops clearing them on update', async () => {
    const older = await createLead(admin, { firstName: 'Before region' });
    const field = await createField(admin, { label: 'Region', type: 'text', required: true });
    const missing = await api().post('/v1/leads').set(bearer(admin)).send({ firstName: 'No region' });
    expect(missing.status).toBe(400);
    expect(missing.body.fields).toEqual({ 'customFields.region': ['Region is required'] });

    const lead = await createLead(admin, { customFields: { region: 'EMEA' } });
    // Other edits don't need to resend it…
    expect((await patchLead(admin, lead.id, { title: 'CTO' })).status).toBe(200);
    // …but it can't be emptied.
    const cleared = await patchLead(admin, lead.id, { customFields: { region: '  ' } });
    expect(cleared.status).toBe(400);
    expect(cleared.body.fields).toEqual({ 'customFields.region': ['Region is required'] });

    // A record from before the field was required can still be saved with it empty
    // (a form sends the empty value): nothing is being cleared.
    const saved = await patchLead(admin, older.id, { title: 'VP', customFields: { region: null } });
    expect(saved.status).toBe(200);
    expect((saved.body as LeadDTO).customFields).toEqual({});
    expect((saved.body as LeadDTO).title).toBe('VP');
    await api().delete(`/v1/custom-fields/${field.id}`).set(bearer(admin));
  });

  it('works on companies and contacts too', async () => {
    const field = await createField(admin, { resource: 'companies', label: 'ARR band', type: 'text' });
    const company = await createCompany(admin, { name: 'Valued Inc', customFields: { arr_band: '1-5M' } });
    expect((company as unknown as CompanyDTO).customFields).toEqual({ arr_band: '1-5M' });
    const patched = await api()
      .patch(`/v1/companies/${company.id}`)
      .set(bearer(admin))
      .send({ customFields: { arr_band: '5-10M' } });
    expect((patched.body as CompanyDTO).customFields).toEqual({ arr_band: '5-10M' });
    // A company field isn't a lead field.
    const wrong = await api()
      .post('/v1/leads')
      .set(bearer(admin))
      .send({ firstName: 'X', customFields: { arr_band: '1M' } });
    expect(wrong.status).toBe(400);

    await createField(admin, { resource: 'contacts', label: 'Champion', type: 'checkbox' });
    const contact = await createContact(admin, { customFields: { champion: true } });
    expect((contact as unknown as ContactDTO).customFields).toEqual({ champion: true });
    await api().delete(`/v1/custom-fields/${field.id}`).set(bearer(admin));
  });

  it('clears removed options and deleted fields from records', async () => {
    const a = await createLead(admin, { customFields: { tier: 'gold', languages: ['english', 'german'] } });
    const b = await createLead(admin, { customFields: { tier: 'silver', languages: ['german'] } });

    const usage = await api().get(`/v1/custom-fields/${langs.id}/usage`).set(bearer(admin));
    expect(usage.body).toMatchObject({ options: { german: expect.any(Number) as number } });
    const germanBefore = (usage.body as { options: Record<string, number> }).options.german!;

    await api()
      .patch(`/v1/custom-fields/${tier.id}`)
      .set(bearer(admin))
      .send({ options: [{ key: 'silver', label: 'Silver' }] });
    await api()
      .patch(`/v1/custom-fields/${langs.id}`)
      .set(bearer(admin))
      .send({
        options: [
          { key: 'english', label: 'English' },
          { key: 'french', label: 'French' },
        ],
      });
    const get = async (id: string) =>
      ((await api().get(`/v1/leads/${id}`).set(bearer(admin))).body as LeadDTO).customFields;
    expect(await get(a.id)).toEqual({ languages: ['english'] });
    expect(await get(b.id)).toEqual({ tier: 'silver' });

    const after = await api().get(`/v1/custom-fields/${langs.id}/usage`).set(bearer(admin));
    expect((after.body as { options: Record<string, number> }).options.german).toBeUndefined();
    expect(germanBefore).toBeGreaterThanOrEqual(2);

    await api().delete(`/v1/custom-fields/${langs.id}`).set(bearer(admin));
    expect(await get(a.id)).toEqual({});
    // Deleting the field frees its key.
    const again = await createField(admin, { label: 'Languages', type: 'text' });
    expect(again.key).toBe('languages');
    expect(await get(a.id)).toEqual({});
  });
});

describe('custom field filters and sorting', () => {
  let admin: TestUser;
  let rep: TestUser;
  const ids: Record<string, string> = {};
  beforeAll(async () => {
    admin = await registerOrg({ organizationName: 'Filters Co' });
    await verifyEmail(admin);
    admin = await setPlan(admin, 'professional');
    rep = await addMember(admin, 'sales_rep');
    await createField(admin, {
      label: 'Tier',
      type: 'select',
      options: [{ label: 'Gold' }, { label: 'Silver' }, { label: 'Bronze' }],
    });
    await createField(admin, {
      label: 'Regions',
      type: 'multiselect',
      options: [{ label: 'EMEA' }, { label: 'APAC' }],
    });
    await createField(admin, { label: 'Seats', type: 'number' });
    await createField(admin, { label: 'Renewal', type: 'date' });
    await createField(admin, { label: 'Partner', type: 'checkbox' });
    await createField(admin, { label: 'Codename', type: 'text' });
    const rows: [string, Record<string, unknown>][] = [
      [
        'a',
        {
          tier: 'gold',
          regions: ['emea'],
          seats: 50,
          renewal: '2027-01-10',
          partner: true,
          codename: 'Blue Falcon',
        },
      ],
      [
        'b',
        { tier: 'silver', regions: ['emea', 'apac'], seats: 5, renewal: '2027-03-01', codename: 'red, fox' },
      ],
      ['c', { tier: 'bronze', seats: 500, partner: false }],
      ['d', {}],
    ];
    for (const [name, customFields] of rows) {
      ids[name] = (await createLead(admin, { firstName: `Lead ${name}`, customFields })).id;
    }
  });

  const filter = (...cf: string[]) => leadIds(admin, { cf: cf.join(','), sortBy: 'firstName:asc' });
  const names = async (...cf: string[]) => {
    const found = await filter(...cf);
    return Object.entries(ids)
      .filter(([, id]) => found.includes(id))
      .map(([n]) => n);
  };

  it('filters by options, ranges, text, checkboxes and presence', async () => {
    expect(await names('tier:in:gold|silver')).toEqual(['a', 'b']);
    expect(await names('regions:in:apac')).toEqual(['b']);
    expect(await names('seats:gte:10')).toEqual(['a', 'c']);
    expect(await names('seats:gte:10', 'seats:lte:100')).toEqual(['a']);
    expect(await names('seats:eq:5')).toEqual(['b']);
    expect(await names('renewal:lte:2027-02-01')).toEqual(['a']);
    expect(await names('partner:eq:true')).toEqual(['a']);
    expect(await names('partner:eq:false')).toEqual(['b', 'c', 'd']);
    expect(await names(`codename:contains:${encodeURIComponent('red, f')}`)).toEqual(['b']);
    expect(await names('codename:contains:FALCON')).toEqual(['a']);
    expect(await names('codename:eq:blue%20falcon')).toEqual(['a']);
    expect(await names('codename:contains:.*')).toEqual([]);
    expect(await names('tier:set')).toEqual(['a', 'b', 'c']);
    expect(await names('tier:empty')).toEqual(['d']);
    expect(await names('tier:in:gone')).toEqual([]);
    // Filters on fields that no longer exist are ignored, so saved views keep working.
    expect(await names('deleted_field:in:x')).toEqual(['a', 'b', 'c', 'd']);
  });

  it('rejects malformed filters', async () => {
    for (const cf of [
      'seats:gte:lots',
      'tier:gte:1',
      'partner:eq:maybe',
      'codename:contains:',
      'tier',
      'x:nope:1',
    ]) {
      const res = await api().get('/v1/leads').query({ cf }).set(bearer(admin));
      expect(res.status, cf).toBe(400);
    }
    const tooMany = Array.from({ length: 11 }, () => 'tier:set').join(',');
    expect((await api().get('/v1/leads').query({ cf: tooMany }).set(bearer(admin))).status).toBe(400);
  });

  it('sorts by a custom field', async () => {
    const asc = await leadIds(admin, { sortBy: 'cf.seats:asc', cf: 'seats:set' });
    expect(asc).toEqual([ids.b, ids.a, ids.c]);
    const desc = await leadIds(admin, { sortBy: 'cf.renewal:desc', cf: 'renewal:set' });
    expect(desc).toEqual([ids.b, ids.a]);
    for (const sortBy of ['cf.$where:asc', 'customFields.seats:asc', 'cf.seats']) {
      expect((await api().get('/v1/leads').query({ sortBy }).set(bearer(admin))).status, sortBy).toBe(400);
    }
  });

  it('keeps the data scope', async () => {
    const own = await createLead(rep, { firstName: 'Rep lead', customFields: { tier: 'gold' } });
    expect(await leadIds(rep, { cf: 'tier:in:gold' })).toEqual([own.id]);
  });

  it('applies to the board, companies and contacts', async () => {
    const board = await api().get('/v1/leads/board').query({ cf: 'tier:in:gold' }).set(bearer(admin));
    expect(board.status).toBe(200);
    const total = (board.body as { columns: { total: number }[] }).columns.reduce((s, c) => s + c.total, 0);
    expect(total).toBe(2); // lead a and the rep's lead: the admin sees the whole workspace

    await createField(admin, { resource: 'companies', label: 'Employees', type: 'number' });
    const big = await createCompany(admin, { name: 'Big Co', customFields: { employees: 900 } });
    await createCompany(admin, { name: 'Small Co', customFields: { employees: 9 } });
    const companies = await api().get('/v1/companies').query({ cf: 'employees:gte:100' }).set(bearer(admin));
    expect((companies.body as Paginated<CompanyDTO>).results.map((c) => c.id)).toEqual([big.id]);

    await createField(admin, { resource: 'contacts', label: 'VIP', type: 'checkbox' });
    const vip = await createContact(admin, { firstName: 'Val', customFields: { vip: true } });
    await createContact(admin, { firstName: 'Nate' });
    const contacts = await api().get('/v1/contacts').query({ cf: 'vip:eq:true' }).set(bearer(admin));
    expect((contacts.body as Paginated<ContactDTO>).results.map((c) => c.id)).toEqual([vip.id]);
  });

  it('round-trips through saved views', async () => {
    const res = await api()
      .post('/v1/views')
      .set(bearer(admin))
      .send({ resource: 'leads', name: 'Gold tier', query: 'cf=tier:in:gold&sortBy=cf.seats:desc' });
    expect(res.status).toBe(201);
    const bad = await api()
      .post('/v1/views')
      .set(bearer(admin))
      .send({ resource: 'leads', name: 'Broken', query: 'cf=tier' });
    expect(bad.status).toBe(400);
  });
});

describe('custom fields in CSV import and export', () => {
  let admin: TestUser;
  beforeAll(async () => {
    admin = await registerOrg({ organizationName: 'CSV Fields' });
    await createField(admin, {
      label: 'Tier',
      type: 'select',
      options: [{ label: 'Gold' }, { label: 'Silver' }],
    });
    await createField(admin, { label: 'Budget', type: 'currency' });
    await createField(admin, { label: 'Renewal', type: 'date' });
    await createField(admin, { label: 'Email', type: 'text' });
  });

  const runImport = (body: Record<string, unknown>) =>
    api().post('/v1/imports/leads').set(bearer(admin)).send(body);

  it('imports cf:<key> columns parsed by type', async () => {
    const rows = [
      {
        firstName: 'Ada',
        email: 'ada@x.io',
        'cf:tier': 'GOLD',
        'cf:budget': '$12,000',
        'cf:renewal': '12 Mar 2027',
      },
      { firstName: 'Bob', email: 'bob@x.io', 'cf:tier': 'Bronze', 'cf:budget': 'lots' },
      { firstName: 'Cy', 'cf:ghost': 'x' },
    ];
    const unknown = await runImport({ rows, dryRun: true });
    expect(unknown.status).toBe(400);
    expect(unknown.body.fields.rows[0]).toContain('cf:ghost');

    const dry = await runImport({ rows: rows.slice(0, 2), dryRun: true });
    expect(dry.status).toBe(200);
    const result = dry.body as ImportResult;
    expect(result).toMatchObject({ created: 1, failed: 1 });
    expect(result.issues).toEqual([
      { row: 2, field: 'cf:tier', message: '"Bronze" isn\'t an option of Tier' },
      { row: 2, field: 'cf:budget', message: '"lots" isn\'t a number' },
    ]);

    const real = await runImport({ rows: rows.slice(0, 1), dryRun: false });
    expect((real.body as ImportResult).created).toBe(1);
    const list = (await api().get('/v1/leads').query({ q: 'ada@x.io' }).set(bearer(admin)))
      .body as Paginated<LeadDTO>;
    expect(list.results[0]!.customFields).toEqual({ tier: 'gold', budget: 12000, renewal: '2027-03-12' });
  });

  it('updates only the custom fields in the file', async () => {
    const res = await runImport({
      rows: [{ email: 'ada@x.io', 'cf:budget': '15000' }],
      duplicates: 'update',
      dryRun: false,
    });
    expect((res.body as ImportResult).updated).toBe(1);
    const list = (await api().get('/v1/leads').query({ q: 'ada@x.io' }).set(bearer(admin)))
      .body as Paginated<LeadDTO>;
    expect(list.results[0]!.customFields).toEqual({ tier: 'gold', budget: 15000, renewal: '2027-03-12' });
  });

  it('fails new rows that miss a required field', async () => {
    const field = await createField(admin, { label: 'Region', type: 'text', required: true });
    const res = await runImport({ rows: [{ firstName: 'Dee' }, { firstName: 'Eve', 'cf:region': 'EMEA' }] });
    expect(res.body).toMatchObject({ created: 1, failed: 1 });
    expect((res.body as ImportResult).issues).toEqual([
      { row: 1, field: 'cf:region', message: 'Region is required' },
    ]);
    await api().delete(`/v1/custom-fields/${field.id}`).set(bearer(admin));
  });

  it('exports custom fields as labelled columns', async () => {
    const res = await csvText('/v1/exports/leads', admin, { q: 'ada@x.io' });
    expect(res.status).toBe(200);
    const [header, row] = (res.body as string)
      .replace(/^\uFEFF/, '')
      .trim()
      .split('\r\n');
    const headers = header!.split(',');
    expect(headers.slice(-4)).toEqual(['Tier', 'Budget', 'Renewal', 'Email (custom)']);
    expect(row!.split(',').slice(-4)).toEqual(['Gold', '15000', '2027-03-12', '']);
  });
});

describe('list layouts', () => {
  let admin: TestUser;
  let rep: TestUser;
  beforeAll(async () => {
    admin = await registerOrg({ organizationName: 'Layouts Co' });
    await verifyEmail(admin);
    rep = await addMember(admin, 'sales_rep');
    await createField(admin, { label: 'Tier', type: 'text' });
  });

  const get = (user: TestUser, resource = 'leads') =>
    api().get(`/v1/list-layouts/${resource}`).set(bearer(user));
  const put = (user: TestUser, columns: string[], resource = 'leads') =>
    api().put(`/v1/list-layouts/${resource}`).set(bearer(user)).send({ columns });

  it('starts on the defaults', async () => {
    const res = await get(admin);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ resource: 'leads', columns: null, updatedAt: null });
  });

  it('saves a normalised layout per person', async () => {
    const res = await put(admin, ['status', 'cf.tier', 'status', 'name', 'value']);
    expect(res.status).toBe(200);
    expect((res.body as ListLayoutDTO).columns).toEqual(['name', 'status', 'cf.tier', 'value']);
    expect(((await get(admin)).body as ListLayoutDTO).columns).toEqual([
      'name',
      'status',
      'cf.tier',
      'value',
    ]);
    // Someone else's list is untouched.
    expect(((await get(rep)).body as ListLayoutDTO).columns).toBeNull();
    // Saving again replaces it.
    expect(((await put(admin, ['email'])).body as ListLayoutDTO).columns).toEqual(['name', 'email']);
  });

  it('rejects unknown columns', async () => {
    for (const columns of [['bogus'], ['cf.ghost'], ['industry'], [], ['cf.$where']]) {
      expect((await put(admin, columns)).status, JSON.stringify(columns)).toBe(400);
    }
    expect((await api().get('/v1/list-layouts/widgets').set(bearer(admin))).status).toBe(400);
  });

  it('drops deleted custom fields and resets', async () => {
    const field = await createField(admin, { label: 'Temp', type: 'number' });
    await put(admin, ['cf.temp', 'cf.tier']);
    await api().delete(`/v1/custom-fields/${field.id}`).set(bearer(admin));
    expect(((await get(admin)).body as ListLayoutDTO).columns).toEqual(['name', 'cf.tier']);

    expect((await api().delete('/v1/list-layouts/leads').set(bearer(admin))).status).toBe(204);
    expect(((await get(admin)).body as ListLayoutDTO).columns).toBeNull();
  });
});
