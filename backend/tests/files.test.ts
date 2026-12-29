import { access } from 'node:fs/promises';
import path from 'node:path';
import { Types } from 'mongoose';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ActivityDTO, FileDTO, FileUrlResponse, Paginated, StorageUsage } from '@rankone/shared';
import { runInTenant } from '../src/lib/context.js';
import { StoredFile } from '../src/modules/files/file.model.js';
import { signFileToken } from '../src/modules/files/fileTokens.js';
import { cleanFileName } from '../src/modules/files/files.service.js';
import {
  addMember,
  api,
  bearer,
  createLead,
  pngBytes,
  registerOrg,
  setPlan,
  type TestUser,
  upload,
  verifyEmail,
} from './helpers/api.js';

const exists = (file: string) =>
  access(file).then(
    () => true,
    () => false,
  );

async function storedPath(orgId: string, fileId: string): Promise<string> {
  const doc = await runInTenant(orgId, () => StoredFile.findById(fileId).lean());
  return path.join(process.env.FILE_STORAGE_DIR!, doc!.storageKey);
}

describe('file uploads', () => {
  let admin: TestUser;
  let lead: { id: string };
  beforeAll(async () => {
    admin = await registerOrg({ organizationName: 'Files Inc' });
    lead = await createLead(admin, { firstName: 'Fiona' });
  });
  const parent = () => ({ type: 'lead', id: lead.id });

  it('uploads an image, lists it with a thumbnail and serves the exact bytes', async () => {
    const res = await upload(admin, parent(), pngBytes(), 'Logo.PNG');
    expect(res.status).toBe(201);
    const file = res.body as FileDTO;
    expect(file).toMatchObject({
      name: 'Logo.png',
      ext: 'png',
      mimeType: 'image/png',
      category: 'image',
      previewable: true,
      size: pngBytes().length,
      parentType: 'lead',
      parentId: lead.id,
      canRename: true,
      canDelete: true,
    });
    expect(file.thumbnailUrl).toMatch(/^\/v1\/files\/content\//);

    const list = await api()
      .get('/v1/files')
      .query({ parentType: 'lead', parentId: lead.id })
      .set(bearer(admin));
    expect((list.body as Paginated<FileDTO>).results.map((f) => f.id)).toEqual([file.id]);

    const { url } = (
      await api().get(`/v1/files/${file.id}/url`).query({ disposition: 'inline' }).set(bearer(admin))
    ).body as FileUrlResponse;
    const content = await api().get(url).buffer(true);
    expect(content.status).toBe(200);
    expect(Buffer.compare(content.body as Buffer, pngBytes())).toBe(0);
    expect(content.headers['content-type']).toBe('image/png');
    expect(content.headers['content-disposition']).toMatch(/^inline; filename="Logo.png"/);
    expect(content.headers['x-content-type-options']).toBe('nosniff');
    expect(content.headers['content-security-policy']).toContain('sandbox');

    const timeline = await api().get(`/v1/leads/${lead.id}/activity`).set(bearer(admin));
    expect((timeline.body as ActivityDTO[])[0]).toMatchObject({ type: 'file.uploaded', detail: 'Logo.png' });
  });

  it.each([
    ['an extension that is not allowed', '<b>hi</b>', 'page.html'],
    ['an SVG (can carry script)', '<svg onload="alert(1)"/>', 'logo.svg'],
    ['HTML disguised as a PNG', '<html><script>alert(1)</script></html>', 'cat.png'],
    [
      'an executable renamed to .pdf',
      Buffer.concat([Buffer.from('MZ\x90\x00'), Buffer.alloc(200)]),
      'invoice.pdf',
    ],
    ['binary bytes in a .txt', Buffer.from([0x68, 0x69, 0x00, 0x01, 0x02]), 'notes.txt'],
    ['a PNG renamed to .csv', pngBytes(), 'data.csv'],
    ['a file without an extension', 'hello', 'README'],
  ])('refuses %s with 415', async (_what, content, name) => {
    const res = await upload(
      admin,
      parent(),
      typeof content === 'string' ? Buffer.from(content) : content,
      name,
    );
    expect(res.status).toBe(415);
    expect(res.body.code).toBe('UNSUPPORTED_FILE_TYPE');
  });

  it('accepts text formats, including UTF-16 CSVs from Excel', async () => {
    expect((await upload(admin, parent(), 'name,email\nAda,ada@x.io\n', 'list.csv')).status).toBe(201);
    const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('a,b\n', 'utf16le')]);
    expect((await upload(admin, parent(), utf16, 'excel.csv')).status).toBe(201);
  });

  it('rejects empty files, oversized files and malformed requests', async () => {
    expect((await upload(admin, parent(), Buffer.alloc(0), 'empty.txt')).status).toBe(400);

    const big = await upload(admin, parent(), Buffer.alloc(1024 * 1024 + 10, 0x61), 'big.txt');
    expect(big.status).toBe(413);
    expect(big.body.code).toBe('PAYLOAD_TOO_LARGE');

    const two = await api()
      .post('/v1/files')
      .query({ parentType: 'lead', parentId: lead.id })
      .set(bearer(admin))
      .attach('file', pngBytes(), 'a.png')
      .attach('file', pngBytes(), 'b.png');
    expect(two.status).toBe(400);

    const extraField = await api()
      .post('/v1/files')
      .query({ parentType: 'lead', parentId: lead.id })
      .set(bearer(admin))
      .field('parentId', 'x')
      .attach('file', pngBytes(), 'a.png');
    expect(extraField.status).toBe(400);

    const json = await api()
      .post('/v1/files')
      .query({ parentType: 'lead', parentId: lead.id })
      .set(bearer(admin))
      .send({ file: 'x' });
    expect(json.status).toBe(400);

    const noParent = await api().post('/v1/files').set(bearer(admin)).attach('file', pngBytes(), 'a.png');
    expect(noParent.status).toBe(400);
  });

  it('sanitises file names and keeps the extension on rename', async () => {
    expect(cleanFileName('../../etc/passwd.txt', 'txt')).toBe('passwd.txt');
    expect(cleanFileName('C:\\Users\\me\\report.pdf', 'pdf')).toBe('report.pdf');
    expect(cleanFileName('invoice\u202Efdp.exe.pdf', 'pdf')).toBe('invoicefdp.exe.pdf');
    expect(cleanFileName('  .hidden.png', 'png')).toBe('hidden.png');
    expect(cleanFileName('...png', 'png')).toBe('file.png');
    expect(cleanFileName(`${'a'.repeat(300)}.png`, 'png')).toHaveLength(200);

    const res = await upload(admin, parent(), pngBytes(), 'photo.png');
    const renamed = await api()
      .patch(`/v1/files/${res.body.id}`)
      .set(bearer(admin))
      .send({ name: 'Team photo 2026' });
    expect(renamed.status).toBe(200);
    expect(renamed.body.name).toBe('Team photo 2026.png');

    const sneaky = await api().patch(`/v1/files/${res.body.id}`).set(bearer(admin)).send({ name: '../x' });
    expect(sneaky.status).toBe(400);
  });

  it('only opens images and PDFs inline, and serves everything else as an attachment', async () => {
    const csv = await upload(admin, parent(), 'a,b\n1,2\n', 'numbers.csv');
    const inline = await api()
      .get(`/v1/files/${csv.body.id}/url`)
      .query({ disposition: 'inline' })
      .set(bearer(admin));
    expect(inline.status).toBe(400);

    // Even a hand-made inline token can't make a CSV render in the browser.
    const token = await signFileToken(
      { fileId: csv.body.id, orgId: admin.me.organization.id, disposition: 'inline' },
      60,
    );
    const content = await api().get(`/v1/files/content/${token}`);
    expect(content.status).toBe(200);
    expect(content.headers['content-disposition']).toMatch(/^attachment;/);
    expect(content.headers['content-type']).toMatch(/^text\/csv/);
  });

  it('rejects tampered, expired and cross-workspace download tokens', async () => {
    const res = await upload(admin, parent(), pngBytes(), 'secret.png');
    const { url } = (await api().get(`/v1/files/${res.body.id}/url`).set(bearer(admin)))
      .body as FileUrlResponse;
    const token = url.split('/').pop()!;

    const [header, payload, signature] = token.split('.');
    const forged = Buffer.from(payload!, 'base64url')
      .toString()
      .replace(/"d":"attachment"/, '"d":"inline"');
    expect(
      (
        await api().get(
          `/v1/files/content/${header}.${Buffer.from(forged).toString('base64url')}.${signature}`,
        )
      ).status,
    ).toBe(404);
    expect((await api().get(`/v1/files/content/${token.slice(0, -2)}xx`)).status).toBe(404);
    expect((await api().get('/v1/files/content/not-a-token')).status).toBe(404);

    const otherOrg = new Types.ObjectId().toString();
    const wrongOrg = await signFileToken(
      { fileId: res.body.id, orgId: otherOrg, disposition: 'attachment' },
      60,
    );
    expect((await api().get(`/v1/files/content/${wrongOrg}`)).status).toBe(404);

    const shortLived = await signFileToken(
      { fileId: res.body.id, orgId: admin.me.organization.id, disposition: 'attachment' },
      1,
    );
    await new Promise((resolve) => setTimeout(resolve, 2100));
    expect((await api().get(`/v1/files/content/${shortLived}`)).status).toBe(404);
  });

  it('enforces the plan storage quota before reading the upload', async () => {
    const org = await registerOrg({ organizationName: 'Full Disk' });
    const target = await createLead(org);
    const usage = (await api().get('/v1/files/usage').set(bearer(org))).body as StorageUsage;
    expect(usage).toMatchObject({ usedBytes: 0, fileCount: 0, maxFileBytes: 1024 * 1024 });
    expect(usage.limitBytes).toBe(1024 * 1024 * 1024);

    await runInTenant(org.me.organization.id, () =>
      StoredFile.create({
        parentType: 'lead',
        parentId: target.id,
        name: 'huge.zip',
        ext: 'zip',
        mimeType: 'application/zip',
        category: 'archive',
        size: usage.limitBytes! - 10,
        sha256: 'x',
        storageKey: `${org.me.organization.id}/2026/01/${'0'.repeat(8)}-0000-0000-0000-${'0'.repeat(12)}`,
        storageDriver: 'local',
      }),
    );
    const res = await upload(org, { type: 'lead', id: target.id }, pngBytes(), 'one-more.png');
    expect(res.status).toBe(402);
    expect(res.body.code).toBe('SUBSCRIPTION_LIMIT_REACHED');
    expect(res.body.details.resource).toBe('maxStorageMb');
  });

  it('removes stored bytes when a file or its record is deleted', async () => {
    const orgId = admin.me.organization.id;
    const one = await upload(admin, parent(), pngBytes(), 'gone.png');
    const onePath = await storedPath(orgId, one.body.id);
    expect(await exists(onePath)).toBe(true);
    expect((await api().delete(`/v1/files/${one.body.id}`).set(bearer(admin))).status).toBe(204);
    expect(await exists(onePath)).toBe(false);

    const doomed = await createLead(admin, { firstName: 'Doomed' });
    const two = await upload(admin, { type: 'lead', id: doomed.id }, pngBytes(), 'cascade.png');
    const twoPath = await storedPath(orgId, two.body.id);
    expect((await api().delete(`/v1/leads/${doomed.id}`).set(bearer(admin))).status).toBe(204);
    expect(await exists(twoPath)).toBe(false);
    expect((await api().get(`/v1/files/${two.body.id}/url`).set(bearer(admin))).status).toBe(404);
  });
});

describe('file access', () => {
  let admin: TestUser;
  let rep: TestUser;
  let otherRep: TestUser;
  let dealManager: TestUser;
  let repLead: { id: string };

  beforeAll(async () => {
    admin = await registerOrg({ organizationName: 'File Access Co' });
    await verifyEmail(admin);
    admin = await setPlan(admin, 'professional');
    rep = await addMember(admin, 'sales_rep', 'Rita');
    otherRep = await addMember(admin, 'sales_rep', 'Otto');
    dealManager = await addMember(admin, 'deal_manager', 'Dean');
    repLead = await createLead(rep, { firstName: 'Rita lead' });
  });

  it("follows the parent record: no access to another rep's lead files", async () => {
    const file = await upload(rep, { type: 'lead', id: repLead.id }, pngBytes(), 'mine.png');
    expect(file.status).toBe(201);

    const parent = { parentType: 'lead', parentId: repLead.id };
    expect((await api().get('/v1/files').query(parent).set(bearer(otherRep))).status).toBe(404);
    expect((await upload(otherRep, { type: 'lead', id: repLead.id }, pngBytes(), 'x.png')).status).toBe(404);
    expect((await api().get(`/v1/files/${file.body.id}/url`).set(bearer(otherRep))).status).toBe(404);
    expect(
      (await api().patch(`/v1/files/${file.body.id}`).set(bearer(otherRep)).send({ name: 'x' })).status,
    ).toBe(404);
    expect((await api().delete(`/v1/files/${file.body.id}`).set(bearer(otherRep))).status).toBe(404);
  });

  it('needs edit rights on the parent to upload', async () => {
    const adminLead = await createLead(admin, { firstName: 'Admin lead', ownerId: dealManager.me.user.id });
    const res = await upload(dealManager, { type: 'lead', id: adminLead.id }, pngBytes(), 'nope.png');
    expect(res.status).toBe(403);
  });

  it('lets only the uploader or an org-wide editor rename or delete', async () => {
    // The admin uploads to the rep's lead: the rep sees it but can't remove it.
    const byAdmin = await upload(admin, { type: 'lead', id: repLead.id }, pngBytes(), 'admin.png');
    const list = await api()
      .get('/v1/files')
      .query({ parentType: 'lead', parentId: repLead.id })
      .set(bearer(rep));
    const seen = (list.body as Paginated<FileDTO>).results.find((f) => f.id === byAdmin.body.id)!;
    expect(seen).toMatchObject({ canRename: false, canDelete: false });
    expect((await api().delete(`/v1/files/${byAdmin.body.id}`).set(bearer(rep))).status).toBe(403);

    const byRep = await upload(rep, { type: 'lead', id: repLead.id }, pngBytes(), 'rep.png');
    expect((await api().delete(`/v1/files/${byRep.body.id}`).set(bearer(admin))).status).toBe(204);
    expect((await api().delete(`/v1/files/${byAdmin.body.id}`).set(bearer(admin))).status).toBe(204);
  });
});
