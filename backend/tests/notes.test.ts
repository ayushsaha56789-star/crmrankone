import { beforeAll, describe, expect, it } from 'vitest';
import type { ActivityDTO, NoteDTO, Paginated } from '@rankone/shared';
import { richTextToPlain, sanitizeRichText } from '../src/lib/richText.js';
import {
  addMember,
  api,
  bearer,
  createCompany,
  createLead,
  createNote,
  registerOrg,
  type TestUser,
  verifyEmail,
} from './helpers/api.js';

describe('rich text sanitiser', () => {
  it.each([
    ['<p>Hi<script>alert(1)</script></p>', '<p>Hi</p>'],
    ['<p onclick="alert(1)" style="color:red" class="x">Hi</p>', '<p>Hi</p>'],
    ['<img src=x onerror=alert(1)><p>ok</p>', '<p>ok</p>'],
    ['<a href="javascript:alert(1)">bad</a>', 'bad'],
    ['<a href="JaVaScRiPt:alert(1)">bad</a>', 'bad'],
    ['<a href="data:text/html,<script>alert(1)</script>">bad</a>', 'bad'],
    ['<a href="//evil.example">bad</a>', 'bad'],
    ['<iframe src="https://evil.example"></iframe><p>x</p>', '<p>x</p>'],
    ['<svg><script>alert(1)</script></svg><p>x</p>', '<p>x</p>'],
    ['<style>p{display:none}</style><p>x</p>', '<p>x</p>'],
    [
      '<a href="https://ok.example" target="_self" onclick="x()">ok</a>',
      '<a href="https://ok.example" target="_blank" rel="noopener noreferrer nofollow">ok</a>',
    ],
    ['<b>bold</b> <i>it</i>', '<strong>bold</strong> <em>it</em>'],
    [
      '<ul><li>one</li></ul><blockquote>q</blockquote><pre><code>c</code></pre>',
      '<ul><li>one</li></ul><blockquote>q</blockquote><pre><code>c</code></pre>',
    ],
  ])('sanitises %s', (input, expected) => {
    expect(sanitizeRichText(input)).toBe(expected);
  });

  it('extracts readable plain text', () => {
    expect(
      richTextToPlain('<p>Tom &amp; Jerry &lt;3</p><ul><li>a</li><li>b</li></ul><p>x&nbsp;y &#8212; z</p>'),
    ).toBe('Tom & Jerry <3\na\nb\nx y — z');
  });
});

describe('notes', () => {
  let admin: TestUser;
  let lead: { id: string };
  beforeAll(async () => {
    admin = await registerOrg({ organizationName: 'Notes Inc' });
    lead = await createLead(admin, { firstName: 'Nina', lastName: 'Note' });
  });

  it('creates a sanitised note, logs it and bumps the lead', async () => {
    const before = (await api().get(`/v1/leads/${lead.id}`).set(bearer(admin))).body.lastActivityAt as string;
    const res = await api().post('/v1/notes').set(bearer(admin)).send({
      parentType: 'lead',
      parentId: lead.id,
      body: '<p>Met <strong>Nina</strong> <img src=x onerror=alert(1)></p><script>steal()</script>',
    });
    expect(res.status).toBe(201);
    const note = res.body as NoteDTO;
    expect(note).toMatchObject({
      body: '<p>Met <strong>Nina</strong> </p>',
      text: 'Met Nina',
      pinned: false,
      canEdit: true,
      canDelete: true,
      editedAt: null,
    });
    expect(note.author?.id).toBe(admin.me.user.id);

    const activity = await api().get(`/v1/leads/${lead.id}/activity`).set(bearer(admin));
    const entry = (activity.body as ActivityDTO[]).find((a) => a.type === 'note.added');
    expect(entry?.detail).toBe('Met Nina');
    const after = (await api().get(`/v1/leads/${lead.id}`).set(bearer(admin))).body.lastActivityAt as string;
    expect(new Date(after).getTime()).toBeGreaterThanOrEqual(new Date(before).getTime());
  });

  it('rejects notes that are empty once sanitised, and oversized notes', async () => {
    const empty = await api()
      .post('/v1/notes')
      .set(bearer(admin))
      .send({ parentType: 'lead', parentId: lead.id, body: '<script>only code</script>' });
    expect(empty.status).toBe(400);
    expect(empty.body.fields.body).toBeDefined();

    const huge = await api()
      .post('/v1/notes')
      .set(bearer(admin))
      .send({ parentType: 'lead', parentId: lead.id, body: `<p>${'a'.repeat(50_001)}</p>` });
    expect(huge.status).toBe(400);
  });

  it('lists pinned notes first, then newest first', async () => {
    const parent = await createLead(admin, { firstName: 'Order' });
    const first = await createNote(admin, parent.id, '<p>first</p>');
    await createNote(admin, parent.id, '<p>second</p>');
    await api().patch(`/v1/notes/${first.id}`).set(bearer(admin)).send({ pinned: true });
    await createNote(admin, parent.id, '<p>third</p>');

    const res = await api()
      .get('/v1/notes')
      .query({ parentType: 'lead', parentId: parent.id })
      .set(bearer(admin));
    expect(res.status).toBe(200);
    expect((res.body as Paginated<NoteDTO>).results.map((n) => n.text)).toEqual(['first', 'third', 'second']);
  });

  it('marks edits and works on companies too', async () => {
    const company = await createCompany(admin, { name: 'Noted Co' });
    const note = await createNote(admin, company.id, '<p>v1</p>', 'company');
    const edited = await api().patch(`/v1/notes/${note.id}`).set(bearer(admin)).send({ body: '<p>v2</p>' });
    expect(edited.status).toBe(200);
    expect(edited.body.text).toBe('v2');
    expect(edited.body.editedAt).toBeTruthy();
  });
});

describe('note access', () => {
  let admin: TestUser;
  let rep: TestUser;
  let dealManager: TestUser;
  let repLead: { id: string };
  let adminLead: { id: string };
  beforeAll(async () => {
    admin = await registerOrg({ organizationName: 'Note Access' });
    await verifyEmail(admin);
    rep = await addMember(admin, 'sales_rep', 'Reed');
    dealManager = await addMember(admin, 'deal_manager', 'Dana');
    repLead = await createLead(rep, { firstName: 'Reps' });
    adminLead = await createLead(admin, { firstName: 'Admins', ownerId: admin.me.user.id });
  });

  it("lets only the author edit; managers may pin and delete others' notes", async () => {
    const adminNote = await createNote(admin, repLead.id, '<p>From the boss</p>');

    const asRep = await api()
      .get('/v1/notes')
      .query({ parentType: 'lead', parentId: repLead.id })
      .set(bearer(rep));
    const seen = (asRep.body as Paginated<NoteDTO>).results.find((n) => n.id === adminNote.id)!;
    expect(seen).toMatchObject({ canEdit: false, canDelete: false });

    expect(
      (await api().patch(`/v1/notes/${adminNote.id}`).set(bearer(rep)).send({ body: '<p>Edited</p>' }))
        .status,
    ).toBe(403);
    expect((await api().delete(`/v1/notes/${adminNote.id}`).set(bearer(rep))).status).toBe(403);
    expect(
      (await api().patch(`/v1/notes/${adminNote.id}`).set(bearer(rep)).send({ pinned: true })).status,
    ).toBe(200);

    const repNote = await createNote(rep, repLead.id, '<p>Rep wrote this</p>');
    expect(
      (await api().patch(`/v1/notes/${repNote.id}`).set(bearer(admin)).send({ body: '<p>Rewritten</p>' }))
        .status,
    ).toBe(403);
    expect((await api().delete(`/v1/notes/${repNote.id}`).set(bearer(admin))).status).toBe(204);
  });

  it('requires edit rights on the parent to write', async () => {
    // Deal managers can view leads but not edit them.
    await api()
      .patch(`/v1/leads/${adminLead.id}`)
      .set(bearer(admin))
      .send({ ownerId: dealManager.me.user.id });
    const read = await api()
      .get('/v1/notes')
      .query({ parentType: 'lead', parentId: adminLead.id })
      .set(bearer(dealManager));
    expect(read.status).toBe(200);
    const write = await api()
      .post('/v1/notes')
      .set(bearer(dealManager))
      .send({ parentType: 'lead', parentId: adminLead.id, body: '<p>hi</p>' });
    expect(write.status).toBe(403);
  });

  it("answers 404 for notes on records outside the caller's scope", async () => {
    const hiddenLead = await createLead(admin, { firstName: 'Secret', ownerId: admin.me.user.id });
    const hidden = await createNote(admin, hiddenLead.id, '<p>secret</p>');
    expect(
      (await api().get('/v1/notes').query({ parentType: 'lead', parentId: hiddenLead.id }).set(bearer(rep)))
        .status,
    ).toBe(404);
    expect((await api().patch(`/v1/notes/${hidden.id}`).set(bearer(rep)).send({ pinned: true })).status).toBe(
      404,
    );
    expect((await api().delete(`/v1/notes/${hidden.id}`).set(bearer(rep))).status).toBe(404);
    const write = await api()
      .post('/v1/notes')
      .set(bearer(rep))
      .send({ parentType: 'lead', parentId: hiddenLead.id, body: '<p>x</p>' });
    expect(write.status).toBe(404);
  });

  it('never crosses workspaces', async () => {
    const note = await createNote(admin, adminLead.id, '<p>ours</p>');
    const other = await registerOrg({ organizationName: 'Other Notes' });
    expect((await api().delete(`/v1/notes/${note.id}`).set(bearer(other))).status).toBe(404);
    expect(
      (await api().get('/v1/notes').query({ parentType: 'lead', parentId: adminLead.id }).set(bearer(other)))
        .status,
    ).toBe(404);
  });
});
