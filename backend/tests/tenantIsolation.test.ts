import { Types } from 'mongoose';
import { beforeAll, describe, expect, it } from 'vitest';
import { runInTenant } from '../src/lib/context.js';
import { TenantIsolationError } from '../src/lib/errors.js';
import { Company } from '../src/modules/companies/company.model.js';
import { Contact } from '../src/modules/contacts/contact.model.js';
import { CustomField } from '../src/modules/customFields/customField.model.js';
import { StoredFile } from '../src/modules/files/file.model.js';
import { Lead } from '../src/modules/leads/lead.model.js';
import { ListLayout } from '../src/modules/listLayouts/listLayout.model.js';
import { Note } from '../src/modules/notes/note.model.js';
import { Task } from '../src/modules/tasks/task.model.js';
import { User } from '../src/modules/users/user.model.js';
import { SavedView } from '../src/modules/views/view.model.js';
import {
  api,
  bearer,
  createCompany,
  createContact,
  createLead,
  pngBytes,
  registerOrg,
  type TestUser,
  upload,
} from './helpers/api.js';

describe('tenant isolation (HTTP)', () => {
  let orgA: TestUser;
  let orgB: TestUser;
  let leadB: { id: string };

  beforeAll(async () => {
    orgA = await registerOrg({ organizationName: 'Org A' });
    orgB = await registerOrg({ organizationName: 'Org B' });
    await createLead(orgA, { firstName: 'Alpha', email: 'shared@example.com', tags: ['a-only'] });
    leadB = await createLead(orgB, { firstName: 'Bravo', email: 'shared@example.com', tags: ['b-only'] });
  });

  it('lets two workspaces use the same lead email', async () => {
    const res = await api().get('/v1/leads').set(bearer(orgB));
    expect(res.body.results.map((l: { firstName: string }) => l.firstName)).toEqual(['Bravo']);
  });

  it('never lists another workspace’s leads', async () => {
    const res = await api().get('/v1/leads').set(bearer(orgA));
    expect(res.status).toBe(200);
    expect(res.body.totalResults).toBe(1);
    expect(res.body.results[0].firstName).toBe('Alpha');
  });

  it('returns 404 (not 403) for another workspace’s lead id', async () => {
    const read = await api().get(`/v1/leads/${leadB.id}`).set(bearer(orgA));
    expect(read.status).toBe(404);
  });

  it('cannot update, move or delete another workspace’s lead', async () => {
    const patch = await api().patch(`/v1/leads/${leadB.id}`).set(bearer(orgA)).send({ firstName: 'Hacked' });
    const move = await api()
      .patch(`/v1/leads/${leadB.id}/move`)
      .set(bearer(orgA))
      .send({ status: 'qualified' });
    const del = await api().delete(`/v1/leads/${leadB.id}`).set(bearer(orgA));
    const bulk = await api()
      .post('/v1/leads/bulk')
      .set(bearer(orgA))
      .send({ action: 'delete', ids: [leadB.id] });
    expect([patch.status, move.status, del.status]).toEqual([404, 404, 404]);
    expect(bulk.body).toEqual({ matched: 0, modified: 0 });

    const stillThere = await api().get(`/v1/leads/${leadB.id}`).set(bearer(orgB));
    expect(stillThere.status).toBe(200);
    expect(stillThere.body.firstName).toBe('Bravo');
  });

  it('scopes distinct (tags), aggregates (board, dashboard) and members', async () => {
    const tags = await api().get('/v1/leads/tags').set(bearer(orgA));
    expect(tags.body).toEqual(['a-only']);

    const board = await api().get('/v1/leads/board').set(bearer(orgA));
    const total = board.body.columns.reduce((n: number, c: { total: number }) => n + c.total, 0);
    expect(total).toBe(1);

    const dash = await api().get('/v1/dashboard/summary').set(bearer(orgA));
    expect(dash.body.totals.leads).toBe(1);

    const members = await api().get('/v1/users').set(bearer(orgA));
    expect(members.body.map((m: { email: string }) => m.email)).toEqual([orgA.email]);
  });

  it('rejects a token for a workspace the user is not in (x-org-id) unless platform admin', async () => {
    const res = await api().get('/v1/leads').set(bearer(orgA)).set('x-org-id', orgB.me.organization.id);
    expect(res.status).toBe(403);
  });

  it('keeps contacts, files, views, search, import and export inside the workspace', async () => {
    const companyB = await createCompany(orgB, { name: 'Bravo Holdings' });
    const contactB = await createContact(orgB, {
      firstName: 'Bravo',
      email: 'bravo@b.example',
      companyId: companyB.id,
    });
    const fileB = await upload(orgB, { type: 'contact', id: contactB.id }, pngBytes(), 'bravo.png');
    expect(fileB.status).toBe(201);
    const viewB = await api()
      .post('/v1/views')
      .set(bearer(orgB))
      .send({ resource: 'contacts', name: 'B shared', query: 'tag=b', shared: true });

    expect((await api().get(`/v1/contacts/${contactB.id}`).set(bearer(orgA))).status).toBe(404);
    expect((await api().get('/v1/contacts').set(bearer(orgA))).body.totalResults).toBe(0);
    expect(
      (await api().get('/v1/files').query({ parentType: 'contact', parentId: contactB.id }).set(bearer(orgA)))
        .status,
    ).toBe(404);
    expect((await upload(orgA, { type: 'contact', id: contactB.id }, pngBytes(), 'x.png')).status).toBe(404);
    expect((await api().get(`/v1/files/${fileB.body.id}/url`).set(bearer(orgA))).status).toBe(404);
    expect((await api().delete(`/v1/files/${fileB.body.id}`).set(bearer(orgA))).status).toBe(404);
    expect((await api().get('/v1/views').query({ resource: 'contacts' }).set(bearer(orgA))).body).toEqual([]);
    expect((await api().delete(`/v1/views/${viewB.body.id}`).set(bearer(orgA))).status).toBe(404);
    expect((await api().get('/v1/search').query({ q: 'bravo' }).set(bearer(orgA))).body.groups).toEqual([]);
    expect(
      (await api().post('/v1/contacts').set(bearer(orgA)).send({ firstName: 'X', companyId: companyB.id }))
        .status,
    ).toBe(400);

    // Same email in another workspace is a new record, not a match; the company name doesn't link across.
    const imported = await api()
      .post('/v1/imports/contacts')
      .set(bearer(orgA))
      .send({
        rows: [{ firstName: 'Copy', email: 'bravo@b.example', companyName: 'Bravo Holdings' }],
        duplicates: 'update',
      });
    expect(imported.body).toMatchObject({ created: 1, updated: 0 });
    expect(imported.body.warnings).toHaveLength(1);

    const exported = await api().get('/v1/exports/contacts').set(bearer(orgA)).buffer(true);
    expect(exported.status).toBe(200);
    expect(String(exported.text)).not.toContain('Bravo');
  });

  it('keeps custom fields and list layouts inside the workspace', async () => {
    const fieldB = await api()
      .post('/v1/custom-fields')
      .set(bearer(orgB))
      .send({ resource: 'leads', label: 'Secret tier', type: 'select', options: [{ label: 'Gold' }] });
    expect(fieldB.status).toBe(201);
    const id = fieldB.body.id as string;
    await api()
      .patch(`/v1/leads/${leadB.id}`)
      .set(bearer(orgB))
      .send({ customFields: { secret_tier: 'gold' } });
    await api()
      .put('/v1/list-layouts/leads')
      .set(bearer(orgB))
      .send({ columns: ['name', 'cf.secret_tier'] });

    expect((await api().get('/v1/custom-fields').set(bearer(orgA))).body).toEqual([]);
    expect((await api().get(`/v1/custom-fields/${id}/usage`).set(bearer(orgA))).status).toBe(404);
    expect(
      (await api().patch(`/v1/custom-fields/${id}`).set(bearer(orgA)).send({ label: 'Mine' })).status,
    ).toBe(404);
    expect((await api().delete(`/v1/custom-fields/${id}`).set(bearer(orgA))).status).toBe(404);
    expect(
      (
        await api()
          .put('/v1/custom-fields/order')
          .set(bearer(orgA))
          .send({ resource: 'leads', ids: [id] })
      ).status,
    ).toBe(400);
    // Another workspace's field keys mean nothing here.
    const write = await api()
      .post('/v1/leads')
      .set(bearer(orgA))
      .send({ firstName: 'X', customFields: { secret_tier: 'gold' } });
    expect(write.status).toBe(400);
    expect(
      (
        await api()
          .put('/v1/list-layouts/leads')
          .set(bearer(orgA))
          .send({ columns: ['cf.secret_tier'] })
      ).status,
    ).toBe(400);
    expect((await api().get('/v1/list-layouts/leads').set(bearer(orgA))).body.columns).toBeNull();
    const filtered = await api().get('/v1/leads').query({ cf: 'secret_tier:set' }).set(bearer(orgA));
    expect(filtered.body.results.map((l: { id: string }) => l.id)).not.toContain(leadB.id);

    // B's own data is intact.
    expect((await api().get(`/v1/custom-fields/${id}/usage`).set(bearer(orgB))).body).toEqual({
      records: 1,
      options: { gold: 1 },
    });
  });

  it('cannot assign a lead to a member of another workspace', async () => {
    const res = await api()
      .post('/v1/leads')
      .set(bearer(orgA))
      .send({ firstName: 'Cross', ownerId: orgB.me.user.id });
    expect(res.status).toBe(400);
    expect(res.body.fields.ownerId).toBeDefined();
  });
});

describe('tenant plugin (data layer)', () => {
  it('fails closed when there is no tenant in context', async () => {
    await expect(Lead.find()).rejects.toBeInstanceOf(TenantIsolationError);
    await expect(Lead.countDocuments()).rejects.toBeInstanceOf(TenantIsolationError);
    await expect(Lead.aggregate([{ $match: {} }])).rejects.toBeInstanceOf(TenantIsolationError);
    await expect(Lead.updateMany({}, { $set: { score: 1 } })).rejects.toBeInstanceOf(TenantIsolationError);
    await expect(Lead.deleteMany({})).rejects.toBeInstanceOf(TenantIsolationError);
    await expect(Lead.create({ firstName: 'X', status: 'new' })).rejects.toBeInstanceOf(TenantIsolationError);
  });

  it.each([
    ['Company', () => Company.find(), () => Company.create({ name: 'X' })],
    ['Task', () => Task.find(), () => Task.create({ title: 'X' })],
    [
      'Note',
      () => Note.find(),
      () => Note.create({ parentType: 'lead', parentId: new Types.ObjectId(), body: '<p>x</p>' }),
    ],
    ['Contact', () => Contact.find(), () => Contact.create({ firstName: 'X' })],
    [
      'StoredFile',
      () => StoredFile.find(),
      () =>
        StoredFile.create({
          parentType: 'lead',
          parentId: new Types.ObjectId(),
          name: 'x.png',
          ext: 'png',
          mimeType: 'image/png',
          category: 'image',
          size: 1,
          sha256: 'x',
          storageKey: 'k',
          storageDriver: 'local',
        }),
    ],
    [
      'SavedView',
      () => SavedView.find(),
      () => SavedView.create({ resource: 'leads', name: 'X', query: '', ownerId: new Types.ObjectId() }),
    ],
    [
      'CustomField',
      () => CustomField.find(),
      () => CustomField.create({ resource: 'leads', key: 'x', label: 'X', type: 'text' }),
    ],
    [
      'ListLayout',
      () => ListLayout.find(),
      () => ListLayout.create({ resource: 'leads', userId: new Types.ObjectId(), columns: ['name'] }),
    ],
  ])('fails closed for %s too', async (_name, read, write) => {
    await expect(read()).rejects.toBeInstanceOf(TenantIsolationError);
    await expect(write()).rejects.toBeInstanceOf(TenantIsolationError);
  });

  it('stamps orgId on inserts and blocks cross-tenant writes', async () => {
    const orgId = new Types.ObjectId().toString();
    const otherOrg = new Types.ObjectId();
    await runInTenant(orgId, async () => {
      const [doc] = await Lead.insertMany([{ firstName: 'Ins', status: 'new' }]);
      expect(String(doc!.orgId)).toBe(orgId);

      const created = await Lead.create({ firstName: 'Cre', status: 'new' });
      expect(String(created.orgId)).toBe(orgId);

      await expect(Lead.create({ firstName: 'Evil', status: 'new', orgId: otherOrg })).rejects.toBeInstanceOf(
        TenantIsolationError,
      );
      await expect(
        Lead.insertMany([{ firstName: 'Evil', status: 'new', orgId: otherOrg }]),
      ).rejects.toBeInstanceOf(TenantIsolationError);
    });
  });

  it('cannot move a document to another tenant via update', async () => {
    const orgId = new Types.ObjectId().toString();
    await runInTenant(orgId, async () => {
      const lead = await Lead.create({ firstName: 'Stay', status: 'new' });
      await Lead.updateOne({ _id: lead._id }, { $set: { orgId: new Types.ObjectId() } });
      const reloaded = await Lead.findById(lead._id).lean();
      expect(String(reloaded!.orgId)).toBe(orgId);
    });
  });

  it('blocks uncorrelated $lookup, $unionWith, bulkWrite and estimatedDocumentCount', async () => {
    await runInTenant(new Types.ObjectId().toString(), async () => {
      await expect(
        Lead.aggregate([{ $lookup: { from: 'users', pipeline: [{ $match: {} }], as: 'everyone' } }]),
      ).rejects.toBeInstanceOf(TenantIsolationError);
      await expect(
        Lead.aggregate([{ $facet: { x: [{ $lookup: { from: 'users', pipeline: [], as: 'u' } }] } }]),
      ).rejects.toBeInstanceOf(TenantIsolationError);
      await expect(Lead.aggregate([{ $unionWith: { coll: 'leads' } }])).rejects.toBeInstanceOf(
        TenantIsolationError,
      );
      await expect(Lead.bulkWrite([{ deleteMany: { filter: {} } }])).rejects.toBeInstanceOf(
        TenantIsolationError,
      );
      await expect(Lead.estimatedDocumentCount()).rejects.toBeInstanceOf(TenantIsolationError);
    });
  });

  it('scopes query cursors (used by CSV export) and fails closed without a tenant', async () => {
    const orgA = new Types.ObjectId().toString();
    const orgB = new Types.ObjectId().toString();
    await runInTenant(orgA, () => Contact.create([{ firstName: 'CurA1' }, { firstName: 'CurA2' }]));
    await runInTenant(orgB, () => Contact.create({ firstName: 'CurB' }));

    const names = await runInTenant(orgA, async () => {
      const seen: string[] = [];
      for await (const doc of Contact.find().sort({ firstName: 1 }).lean().cursor()) seen.push(doc.firstName);
      return seen;
    });
    expect(names).toEqual(['CurA1', 'CurA2']);

    await expect(
      (async () => {
        for await (const _doc of Contact.find().cursor()) {
          // unreachable
        }
      })(),
    ).rejects.toBeInstanceOf(TenantIsolationError);
  });

  it('filters reads to the tenant in context', async () => {
    const orgA = new Types.ObjectId().toString();
    const orgB = new Types.ObjectId().toString();
    await runInTenant(orgA, () => Lead.create({ firstName: 'InA', status: 'new' }));
    await runInTenant(orgB, () => Lead.create({ firstName: 'InB', status: 'new' }));
    const names = await runInTenant(orgA, async () => (await Lead.find().lean()).map((l) => l.firstName));
    expect(names).toEqual(['InA']);
    const counted = await runInTenant(orgB, () => Lead.distinct('firstName'));
    expect(counted).toEqual(['InB']);
    const users = await runInTenant(orgB, () => User.countDocuments());
    expect(users).toBe(0);
  });
});
