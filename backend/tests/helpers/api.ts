import { randomBytes } from 'node:crypto';
import request from 'supertest';
import type { AuthResponse, MeResponse } from '@rankone/shared';
import type { Plan } from '@rankone/shared';
import { createApp } from '../../src/app.js';
import { runAsSystem } from '../../src/lib/context.js';
import { outbox } from '../../src/lib/mailer.js';
import { Organization } from '../../src/modules/organizations/organization.model.js';

export const app = createApp();
export const api = () => request(app);

export const PASSWORD = 'Sup3r-secret-pass';

export interface TestUser {
  email: string;
  password: string;
  token: string;
  refreshCookie: string;
  me: MeResponse;
}

let counter = 0;
export const uniqueEmail = (prefix = 'user') =>
  `${prefix}.${Date.now()}.${++counter}.${randomBytes(2).toString('hex')}@example.com`;

export function refreshCookieFrom(res: request.Response): string {
  const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const cookie = cookies.find((c) => c.startsWith('rk_rt='));
  if (!cookie) throw new Error('No refresh cookie set');
  return cookie.split(';')[0]!;
}

function toTestUser(res: request.Response, email: string, password: string): TestUser {
  const body = res.body as AuthResponse;
  return { email, password, token: body.accessToken, refreshCookie: refreshCookieFrom(res), me: body.me };
}

export async function registerOrg(
  overrides: Partial<{ email: string; organizationName: string }> = {},
): Promise<TestUser> {
  const email = overrides.email ?? uniqueEmail('owner');
  const res = await api()
    .post('/v1/auth/register')
    .send({
      firstName: 'Olive',
      lastName: 'Owner',
      email,
      password: PASSWORD,
      organizationName: overrides.organizationName ?? 'Acme Inc',
    });
  if (res.status !== 201) throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
  return toTestUser(res, email, PASSWORD);
}

export async function login(email: string, password = PASSWORD): Promise<TestUser> {
  const res = await api().post('/v1/auth/login').send({ email, password });
  if (res.status !== 200) throw new Error(`login failed: ${res.status} ${JSON.stringify(res.body)}`);
  return toTestUser(res, email, password);
}

/** Moves the workspace to another plan and logs in again (principals are cached per session). */
export async function setPlan(user: TestUser, plan: Plan): Promise<TestUser> {
  await runAsSystem(() => Organization.updateOne({ _id: user.me.organization.id }, { $set: { plan } }));
  return login(user.email, user.password);
}

export function bearer(user: { token: string }) {
  return { Authorization: `Bearer ${user.token}` };
}

/** Last token mailed to `email` for a link containing `path` (e.g. '/verify-email'). */
export function tokenFromOutbox(email: string, path: string): string {
  const message = [...outbox].reverse().find((m) => m.to === email && m.text.includes(path));
  const match = message?.text.match(/token=([A-Za-z0-9_%-]+)/);
  if (!match) throw new Error(`No ${path} email for ${email}`);
  return decodeURIComponent(match[1]!);
}

export async function verifyEmail(user: TestUser) {
  const res = await api()
    .post('/v1/auth/verify-email')
    .send({ token: tokenFromOutbox(user.email, '/verify-email') });
  if (res.status !== 204) throw new Error(`verify failed: ${res.status} ${JSON.stringify(res.body)}`);
}

export async function roleId(admin: TestUser, key: string): Promise<string> {
  const res = await api().get('/v1/roles').set(bearer(admin));
  const role = (res.body as { id: string; key: string | null }[]).find((r) => r.key === key);
  if (!role) throw new Error(`role ${key} not found`);
  return role.id;
}

/** Invites a member with a system role and accepts the invite. */
export async function addMember(admin: TestUser, roleKey: string, firstName = 'Mia'): Promise<TestUser> {
  const email = uniqueEmail(roleKey);
  const invite = await api()
    .post('/v1/users/invites')
    .set(bearer(admin))
    .send({ email, roleId: await roleId(admin, roleKey) });
  if (invite.status !== 201)
    throw new Error(`invite failed: ${invite.status} ${JSON.stringify(invite.body)}`);
  const res = await api()
    .post('/v1/auth/accept-invite')
    .send({ token: tokenFromOutbox(email, '/invite'), firstName, lastName: 'Member', password: PASSWORD });
  if (res.status !== 201) throw new Error(`accept failed: ${res.status} ${JSON.stringify(res.body)}`);
  return toTestUser(res, email, PASSWORD);
}

export async function createLead(user: TestUser, body: Record<string, unknown> = {}) {
  const res = await api()
    .post('/v1/leads')
    .set(bearer(user))
    .send({ firstName: 'Lena', lastName: 'Lead', ...body });
  if (res.status !== 201) throw new Error(`create lead failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as { id: string } & Record<string, unknown>;
}

async function created<T>(what: string, res: request.Response): Promise<T> {
  if (res.status !== 201) throw new Error(`create ${what} failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as T;
}

export async function createCompany(user: TestUser, body: Record<string, unknown> = {}) {
  return created<{ id: string } & Record<string, unknown>>(
    'company',
    await api()
      .post('/v1/companies')
      .set(bearer(user))
      .send({ name: 'Initech', ...body }),
  );
}

export async function createTask(user: TestUser, body: Record<string, unknown> = {}) {
  return created<{ id: string } & Record<string, unknown>>(
    'task',
    await api()
      .post('/v1/tasks')
      .set(bearer(user))
      .send({ title: 'Call back', ...body }),
  );
}

export async function createNote(
  user: TestUser,
  parentId: string,
  body = '<p>Hello</p>',
  parentType = 'lead',
) {
  return created<{ id: string } & Record<string, unknown>>(
    'note',
    await api().post('/v1/notes').set(bearer(user)).send({ parentType, parentId, body }),
  );
}

export async function createContact(user: TestUser, body: Record<string, unknown> = {}) {
  return created<{ id: string } & Record<string, unknown>>(
    'contact',
    await api()
      .post('/v1/contacts')
      .set(bearer(user))
      .send({ firstName: 'Cora', lastName: 'Contact', ...body }),
  );
}

/** A real 16x16 PNG, so content sniffing accepts it. */
export function pngBytes(): Buffer {
  return Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAFklEQVR42mNITvtIEmIY1TCqYfhqAABsrLoQohLTXQAAAABJRU5ErkJggg==',
    'base64',
  );
}

export function upload(
  user: TestUser,
  parent: { type: string; id: string },
  content: Buffer | string,
  filename: string,
) {
  return api()
    .post('/v1/files')
    .query({ parentType: parent.type, parentId: parent.id })
    .set(bearer(user))
    .attach('file', typeof content === 'string' ? Buffer.from(content) : content, filename);
}
