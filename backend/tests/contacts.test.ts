import { beforeAll, describe, expect, it } from 'vitest';
import type { ActivityDTO, CompanyDTO, ContactDTO, Paginated, TaskDTO } from '@rankone/shared';
import {
  addMember,
  api,
  bearer,
  createCompany,
  createContact,
  createNote,
  createTask,
  pngBytes,
  registerOrg,
  setPlan,
  type TestUser,
  upload,
  verifyEmail,
} from './helpers/api.js';

describe('contacts CRUD', () => {
  let admin: TestUser;
  beforeAll(async () => {
    admin = await registerOrg({ organizationName: 'Contacts Inc' });
  });

  it('creates a contact linked to a company and counts it on the company', async () => {
    const company = await createCompany(admin, { name: 'Wayne Enterprises', domain: 'wayne.com' });
    const res = await api()
      .post('/v1/contacts')
      .set(bearer(admin))
      .send({
        firstName: ' Lucius ',
        lastName: 'Fox',
        email: 'LUCIUS@wayne.com',
        jobTitle: 'CEO',
        companyId: company.id,
        tags: ['Exec', 'exec'],
        linkedinUrl: 'linkedin.com/in/lucius',
      });
    expect(res.status).toBe(201);
    const contact = res.body as ContactDTO;
    expect(contact).toMatchObject({
      firstName: 'Lucius',
      fullName: 'Lucius Fox',
      email: 'lucius@wayne.com',
      company: { id: company.id, name: 'Wayne Enterprises', domain: 'wayne.com' },
      tags: ['exec'],
      linkedinUrl: 'https://linkedin.com/in/lucius',
    });
    expect(contact.owner?.id).toBe(admin.me.user.id);

    const detail = await api().get(`/v1/companies/${company.id}`).set(bearer(admin));
    expect((detail.body as CompanyDTO).contactCount).toBe(1);

    const byCompany = await api().get('/v1/contacts').query({ companyId: company.id }).set(bearer(admin));
    expect((byCompany.body as Paginated<ContactDTO>).results.map((c) => c.id)).toEqual([contact.id]);
  });

  it('rejects bad input and duplicate emails', async () => {
    const bad = await api()
      .post('/v1/contacts')
      .set(bearer(admin))
      .send({ firstName: '', email: 'nope', linkedinUrl: 'javascript:alert(1)', role: 'admin' });
    expect(bad.status).toBe(400);
    expect(Object.keys(bad.body.fields)).toEqual(
      expect.arrayContaining(['firstName', 'email', 'linkedinUrl']),
    );

    await createContact(admin, { email: 'dup@example.com' });
    const dup = await api()
      .post('/v1/contacts')
      .set(bearer(admin))
      .send({ firstName: 'Again', email: 'DUP@example.com' });
    expect(dup.status).toBe(409);
    expect(dup.body.details.field).toBe('email');
  });

  it('searches, filters by company/none/tag and sorts', async () => {
    const company = await createCompany(admin, { name: 'Stark Industries' });
    await createContact(admin, {
      firstName: 'Pepper',
      lastName: 'Potts',
      companyId: company.id,
      tags: ['vip'],
    });
    await createContact(admin, { firstName: 'Happy', lastName: 'Hogan', department: 'Security' });

    const search = await api().get('/v1/contacts').query({ q: 'pepper potts' }).set(bearer(admin));
    expect((search.body as Paginated<ContactDTO>).results.map((c) => c.fullName)).toEqual(['Pepper Potts']);

    const byDepartment = await api().get('/v1/contacts').query({ q: 'secur' }).set(bearer(admin));
    expect((byDepartment.body as Paginated<ContactDTO>).results.map((c) => c.firstName)).toEqual(['Happy']);

    const none = await api()
      .get('/v1/contacts')
      .query({ companyId: 'none', sortBy: 'firstName:asc' })
      .set(bearer(admin));
    const names = (none.body as Paginated<ContactDTO>).results.map((c) => c.firstName);
    expect(names).toContain('Happy');
    expect(names).not.toContain('Pepper');
    expect([...names].sort((a, b) => a.localeCompare(b))).toEqual(names);

    const tagged = await api().get('/v1/contacts').query({ tag: 'VIP' }).set(bearer(admin));
    expect((tagged.body as Paginated<ContactDTO>).results.map((c) => c.firstName)).toEqual(['Pepper']);

    const tags = await api().get('/v1/contacts/tags').set(bearer(admin));
    expect(tags.body).toEqual(expect.arrayContaining(['vip']));
  });

  it('records activity with company changes by name', async () => {
    const a = await createCompany(admin, { name: 'Daily Planet' });
    const b = await createCompany(admin, { name: 'Daily Bugle' });
    const contact = await createContact(admin, { firstName: 'Lois', companyId: a.id });
    const res = await api()
      .patch(`/v1/contacts/${contact.id}`)
      .set(bearer(admin))
      .send({ companyId: b.id, jobTitle: 'Reporter' });
    expect(res.status).toBe(200);
    expect((res.body as ContactDTO).company?.name).toBe('Daily Bugle');

    const activity = await api().get(`/v1/contacts/${contact.id}/activity`).set(bearer(admin));
    const entries = activity.body as ActivityDTO[];
    expect(entries.map((e) => e.type)).toEqual(['contact.updated', 'contact.created']);
    expect(entries[0]!.changes).toMatchObject({
      company: { from: 'Daily Planet', to: 'Daily Bugle' },
      jobTitle: { from: null, to: 'Reporter' },
    });
    expect(entries[0]!.changes).not.toHaveProperty('companyId');
  });

  it('unlinks contacts when their company is deleted', async () => {
    const company = await createCompany(admin, { name: 'Oscorp' });
    const contact = await createContact(admin, { firstName: 'Norman', companyId: company.id });
    expect((await api().delete(`/v1/companies/${company.id}`).set(bearer(admin))).status).toBe(204);
    const after = await api().get(`/v1/contacts/${contact.id}`).set(bearer(admin));
    expect(after.status).toBe(200);
    expect((after.body as ContactDTO).company).toBeNull();
  });

  it('deletes the tasks, notes and files of a deleted contact', async () => {
    const contact = await createContact(admin, { firstName: 'Temp' });
    const task = await createTask(admin, { related: { type: 'contact', id: contact.id } });
    expect((task as unknown as TaskDTO).related).toMatchObject({ type: 'contact', label: 'Temp Contact' });
    await createNote(admin, contact.id, '<p>About Temp</p>', 'contact');
    const file = await upload(admin, { type: 'contact', id: contact.id }, pngBytes(), 'temp.png');
    expect(file.status).toBe(201);

    expect((await api().delete(`/v1/contacts/${contact.id}`).set(bearer(admin))).status).toBe(204);
    expect((await api().get(`/v1/tasks/${task.id}`).set(bearer(admin))).status).toBe(404);
    const notes = await api()
      .get('/v1/notes')
      .query({ parentType: 'contact', parentId: contact.id })
      .set(bearer(admin));
    expect(notes.status).toBe(404);
    const usage = await api().get('/v1/files/usage').set(bearer(admin));
    expect(usage.body.fileCount).toBe(0);
  });
});

describe('contact access', () => {
  let admin: TestUser;
  let rep: TestUser;
  let otherRep: TestUser;
  let dealManager: TestUser;

  beforeAll(async () => {
    admin = await registerOrg({ organizationName: 'Contact Access Co' });
    await verifyEmail(admin);
    admin = await setPlan(admin, 'professional');
    rep = await addMember(admin, 'sales_rep', 'Rita');
    otherRep = await addMember(admin, 'sales_rep', 'Otto');
    dealManager = await addMember(admin, 'deal_manager', 'Dean');
  });

  it("limits sales reps to their own contacts (others' are 404)", async () => {
    const mine = await createContact(rep, { firstName: 'Mine' });
    const theirs = await createContact(otherRep, { firstName: 'Theirs' });

    const list = await api().get('/v1/contacts').set(bearer(rep));
    const ids = (list.body as Paginated<ContactDTO>).results.map((c) => c.id);
    expect(ids).toContain(mine.id);
    expect(ids).not.toContain(theirs.id);

    expect((await api().get(`/v1/contacts/${theirs.id}`).set(bearer(rep))).status).toBe(404);
    expect(
      (await api().patch(`/v1/contacts/${theirs.id}`).set(bearer(rep)).send({ jobTitle: 'x' })).status,
    ).toBe(404);
    expect((await api().delete(`/v1/contacts/${theirs.id}`).set(bearer(rep))).status).toBe(404);

    const all = await api().get('/v1/contacts').set(bearer(admin));
    expect((all.body as Paginated<ContactDTO>).results.map((c) => c.id)).toEqual(
      expect.arrayContaining([mine.id, theirs.id]),
    );
  });

  it("won't link a contact to a company the caller can't see", async () => {
    const hidden = await createCompany(otherRep, { name: 'Hidden Ltd' });
    const res = await api()
      .post('/v1/contacts')
      .set(bearer(rep))
      .send({ firstName: 'Linky', companyId: hidden.id });
    expect(res.status).toBe(400);
    expect(res.body.fields.companyId).toBeDefined();
  });

  it("accepts an unchanged company link even when the caller can't see that company", async () => {
    const hidden = await createCompany(otherRep, { name: 'Partner Co' });
    const contact = await createContact(admin, {
      firstName: 'Linked',
      companyId: hidden.id,
      ownerId: rep.me.user.id,
    });
    const res = await api()
      .patch(`/v1/contacts/${contact.id}`)
      .set(bearer(rep))
      .send({ companyId: hidden.id, jobTitle: 'Buyer' });
    expect(res.status).toBe(200);
    expect((res.body as ContactDTO).company?.id).toBe(hidden.id);
  });

  it('lets view-only roles read but not write', async () => {
    const contact = await createContact(admin, { firstName: 'Shared' });
    expect((await api().get(`/v1/contacts/${contact.id}`).set(bearer(dealManager))).status).toBe(404);
    expect((await api().get('/v1/contacts').set(bearer(dealManager))).status).toBe(200);
    expect((await api().post('/v1/contacts').set(bearer(dealManager)).send({ firstName: 'No' })).status).toBe(
      403,
    );
  });

  it('gave the new contact permissions to existing built-in roles', async () => {
    const res = await api().get('/v1/auth/me').set(bearer(rep));
    expect(res.body.permissions).toEqual(expect.arrayContaining(['contacts:view', 'contacts:manage']));
    expect(res.body.permissions).not.toContain('contacts:export');
  });
});
