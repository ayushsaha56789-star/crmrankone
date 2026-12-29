import { beforeAll, describe, expect, it } from 'vitest';
import { runAsSystem } from '../src/lib/context.js';
import { SYSTEM_ROLES } from '@rankone/shared';
import { Organization } from '../src/modules/organizations/organization.model.js';
import { Role } from '../src/modules/roles/role.model.js';
import { syncSystemRoles } from '../src/modules/roles/roles.service.js';
import {
  addMember,
  api,
  bearer,
  createLead,
  registerOrg,
  roleId,
  uniqueEmail,
  verifyEmail,
  type TestUser,
} from './helpers/api.js';

describe('roles, data scope and members', () => {
  let admin: TestUser;
  let rep: TestUser;
  let otherRep: TestUser;

  beforeAll(async () => {
    admin = await registerOrg({ organizationName: 'Scope Co' });
    await verifyEmail(admin);
    rep = await addMember(admin, 'sales_rep', 'Rita');
    // Free plan allows 3 users: admin + 2 reps.
    otherRep = await addMember(admin, 'sales_rep', 'Otto');
  });

  it('a sales rep only sees leads they own or created', async () => {
    await createLead(admin, { firstName: 'AdminOnly' });
    await createLead(admin, { firstName: 'AssignedToRep', ownerId: rep.me.user.id });
    await createLead(rep, { firstName: 'RepCreated' });
    await createLead(otherRep, { firstName: 'OttoCreated' });

    const repView = await api().get('/v1/leads?sortBy=firstName:asc').set(bearer(rep));
    expect(repView.body.results.map((l: { firstName: string }) => l.firstName)).toEqual([
      'AssignedToRep',
      'RepCreated',
    ]);

    const adminView = await api().get('/v1/leads').set(bearer(admin));
    expect(adminView.body.totalResults).toBe(4);
  });

  it('out-of-scope leads are 404 for the rep', async () => {
    const hidden = await createLead(admin, { firstName: 'Hidden' });
    expect((await api().get(`/v1/leads/${hidden.id}`).set(bearer(rep))).status).toBe(404);
    expect(
      (await api().patch(`/v1/leads/${hidden.id}`).set(bearer(rep)).send({ firstName: 'x' })).status,
    ).toBe(404);
  });

  it('enforces permissions per action', async () => {
    const own = await createLead(rep, { firstName: 'Mine' });
    const del = await api().delete(`/v1/leads/${own.id}`).set(bearer(rep));
    expect(del.status).toBe(403);
    expect(del.body.code).toBe('FORBIDDEN');

    const bulkDelete = await api()
      .post('/v1/leads/bulk')
      .set(bearer(rep))
      .send({ action: 'delete', ids: [own.id] });
    expect(bulkDelete.status).toBe(403);

    expect((await api().get('/v1/users/invites').set(bearer(rep))).status).toBe(403);
    expect((await api().patch('/v1/organization').set(bearer(rep)).send({ name: 'Mine now' })).status).toBe(
      403,
    );
    expect((await api().get('/v1/audit-logs').set(bearer(rep))).status).toBe(403);
    expect((await api().get('/v1/users').set(bearer(rep))).status).toBe(200);
  });

  it('nobody can change their own role, and the owner is protected', async () => {
    const self = await api()
      .patch(`/v1/users/${admin.me.user.id}`)
      .set(bearer(admin))
      .send({ roleId: await roleId(admin, 'sales_rep') });
    expect(self.status).toBe(403);
  });

  it('deactivating a member signs them out on their very next request', async () => {
    expect((await api().get('/v1/auth/me').set(bearer(otherRep))).status).toBe(200);
    const res = await api()
      .patch(`/v1/users/${otherRep.me.user.id}`)
      .set(bearer(admin))
      .send({ status: 'deactivated' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('deactivated');

    const after = await api().get('/v1/auth/me').set(bearer(otherRep));
    expect(after.status).toBe(401);
    const relogin = await api()
      .post('/v1/auth/login')
      .send({ email: otherRep.email, password: otherRep.password });
    expect(relogin.status).toBe(403);
    expect(relogin.body.code).toBe('ACCOUNT_DISABLED');
  });

  it('changing a member’s role applies immediately', async () => {
    const before = await api().get('/v1/audit-logs').set(bearer(rep));
    expect(before.status).toBe(403);
    await api()
      .patch(`/v1/users/${rep.me.user.id}`)
      .set(bearer(admin))
      .send({ roleId: await roleId(admin, 'sales_manager') });
    const after = await api().get('/v1/audit-logs').set(bearer(rep));
    expect(after.status).toBe(200);
    expect(after.body.results.some((e: { action: string }) => e.action === 'member.updated')).toBe(true);
  });

  it('system roles are read-only and custom roles need a paid plan', async () => {
    const adminRole = await roleId(admin, 'admin');
    const edit = await api().patch(`/v1/roles/${adminRole}`).set(bearer(admin)).send({ name: 'Boss' });
    expect(edit.status).toBe(403);

    const create = await api()
      .post('/v1/roles')
      .set(bearer(admin))
      .send({ name: 'Interns', permissions: ['leads:view'], dataScope: 'own' });
    expect(create.status).toBe(402);
    expect(create.body.code).toBe('FEATURE_NOT_IN_PLAN');
  });
});

describe('invites and plan limits', () => {
  it('requires a verified email before inviting', async () => {
    const admin = await registerOrg();
    const res = await api()
      .post('/v1/users/invites')
      .set(bearer(admin))
      .send({ email: uniqueEmail(), roleId: await roleId(admin, 'sales_rep') });
    expect(res.status).toBe(403);
  });

  it('stops at the free plan’s 3 seats (pending invites count) with a 402', async () => {
    const admin = await registerOrg();
    await verifyEmail(admin);
    const role = await roleId(admin, 'sales_rep');
    for (let i = 0; i < 2; i++) {
      const ok = await api()
        .post('/v1/users/invites')
        .set(bearer(admin))
        .send({ email: uniqueEmail(), roleId: role });
      expect(ok.status).toBe(201);
    }
    const blocked = await api()
      .post('/v1/users/invites')
      .set(bearer(admin))
      .send({ email: uniqueEmail(), roleId: role });
    expect(blocked.status).toBe(402);
    expect(blocked.body.code).toBe('SUBSCRIPTION_LIMIT_REACHED');
    expect(blocked.body.details).toMatchObject({ limit: 3, plan: 'free' });
  });

  it('a sales manager cannot grant the Admin role (no privilege escalation)', async () => {
    const admin = await registerOrg();
    await verifyEmail(admin);
    const manager = await addMember(admin, 'sales_manager', 'Max');
    // Invited members verified their email by accepting, so only the escalation guard is in play.
    expect(manager.me.user.emailVerified).toBe(true);
    const res = await api()
      .post('/v1/users/invites')
      .set(bearer(manager))
      .send({ email: uniqueEmail(), roleId: await roleId(admin, 'admin') });
    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/can't grant permissions/);
  });

  it('invite links work once and preview the workspace', async () => {
    const admin = await registerOrg({ organizationName: 'Preview Ltd' });
    await verifyEmail(admin);
    const member = await addMember(admin, 'deal_manager', 'Dee');
    expect(member.me.role.key).toBe('deal_manager');
    expect(member.me.user.emailVerified).toBe(true);
    expect(member.me.organization.name).toBe('Preview Ltd');
  });

  it('custom roles work on a paid plan and cannot exceed the creator’s permissions', async () => {
    const admin = await registerOrg();
    await runAsSystem(() =>
      Organization.updateOne({ _id: admin.me.organization.id }, { $set: { plan: 'professional' } }),
    );
    // Re-login so the principal picks up the new plan.
    const fresh = await api().post('/v1/auth/login').send({ email: admin.email, password: admin.password });
    const token = { token: fresh.body.accessToken as string };

    const created = await api()
      .post('/v1/roles')
      .set(bearer(token))
      .send({
        name: 'Researchers',
        description: 'Read only',
        permissions: ['leads:view', 'leads:view', 'reports:view'],
        dataScope: 'team',
      });
    expect(created.status).toBe(201);
    expect(created.body.permissions).toEqual(['leads:view', 'reports:view']);

    const dupName = await api()
      .post('/v1/roles')
      .set(bearer(token))
      .send({ name: 'researchers', permissions: [], dataScope: 'own' });
    expect(dupName.status).toBe(409);

    const bogus = await api()
      .post('/v1/roles')
      .set(bearer(token))
      .send({ name: 'Bad', permissions: ['root:everything'], dataScope: 'own' });
    expect(bogus.status).toBe(400);

    const del = await api().delete(`/v1/roles/${created.body.id}`).set(bearer(token));
    expect(del.status).toBe(204);
  });
});

describe('system role sync', () => {
  it('brings built-in roles up to date with new permissions and leaves custom roles alone', async () => {
    const admin = await registerOrg({ organizationName: 'Old Roles Ltd' });
    const orgId = admin.me.organization.id;
    const repId = await roleId(admin, 'sales_rep');
    // A workspace created before contacts existed.
    await runAsSystem(async () => {
      await Role.updateOne({ _id: repId }, { $set: { permissions: ['leads:view'], dataScope: 'org' } });
      await Role.create({
        orgId,
        name: 'Custom',
        permissions: ['leads:view'],
        dataScope: 'own',
        isSystem: false,
      });
    });

    expect(await syncSystemRoles()).toBeGreaterThanOrEqual(1);
    const template = SYSTEM_ROLES.find((r) => r.key === 'sales_rep')!;
    const [rep, custom] = await runAsSystem(() =>
      Promise.all([Role.findById(repId).lean(), Role.findOne({ orgId, name: 'Custom' }).lean()]),
    );
    expect(rep!.permissions).toEqual(template.permissions);
    expect(rep!.dataScope).toBe(template.dataScope);
    expect(custom!.permissions).toEqual(['leads:view']);

    // Nothing left to change on a second run.
    expect(await syncSystemRoles()).toBe(0);
  });
});
