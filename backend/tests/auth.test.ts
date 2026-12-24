import { afterEach, describe, expect, it } from 'vitest';
import { resetMemoryCache } from '../src/lib/cache.js';
import { setRateLimitEnabled } from '../src/middleware/rateLimit.js';
import {
  api,
  bearer,
  login,
  PASSWORD,
  refreshCookieFrom,
  registerOrg,
  tokenFromOutbox,
  uniqueEmail,
  verifyEmail,
} from './helpers/api.js';

const CSRF = { 'x-rankone-csrf': '1' };

describe('registration', () => {
  it('creates a workspace with system roles, an owner admin and a refresh cookie', async () => {
    const email = uniqueEmail();
    const res = await api()
      .post('/v1/auth/register')
      .send({
        firstName: 'Ada',
        lastName: 'Lovelace',
        email: `  ${email.toUpperCase()} `,
        password: PASSWORD,
        organizationName: 'Analytical Engines',
      });

    expect(res.status).toBe(201);
    expect(res.body.accessToken).toEqual(expect.any(String));
    expect(res.body.me.user).toMatchObject({ email, isOwner: true, emailVerified: false });
    expect(res.body.me.user).not.toHaveProperty('passwordHash');
    expect(res.body.me.organization).toMatchObject({ name: 'Analytical Engines', plan: 'free' });
    expect(res.body.me.role.key).toBe('admin');
    expect(res.body.me.organization.leadStatuses.length).toBeGreaterThan(2);

    const cookie = ([] as string[])
      .concat(res.headers['set-cookie'] ?? [])
      .find((c) => c.startsWith('rk_rt='))!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    expect(cookie).toMatch(/Path=\/v1\/auth/);

    const roles = await api()
      .get('/v1/roles')
      .set(bearer({ token: res.body.accessToken }));
    expect(roles.body).toHaveLength(6);
  });

  it('rejects duplicate emails, weak passwords and unknown fields', async () => {
    const owner = await registerOrg();
    const dup = await api().post('/v1/auth/register').send({
      firstName: 'A',
      lastName: 'B',
      email: owner.email,
      password: PASSWORD,
      organizationName: 'Dup',
    });
    expect(dup.status).toBe(409);

    const weak = await api().post('/v1/auth/register').send({
      firstName: 'A',
      lastName: 'B',
      email: uniqueEmail(),
      password: 'password',
      organizationName: 'Weak',
      isPlatformAdmin: true,
    });
    expect(weak.status).toBe(400);
    expect(weak.body.code).toBe('VALIDATION_ERROR');
    expect(weak.body.fields.password).toBeDefined();
    expect(weak.body.fields._form?.[0] ?? '').toMatch(/isPlatformAdmin/);
  });
});

describe('login', () => {
  it('signs in with the right password and gives the same error for wrong password or unknown email', async () => {
    const owner = await registerOrg();
    const ok = await login(owner.email);
    expect(ok.me.user.email).toBe(owner.email);

    const wrong = await api()
      .post('/v1/auth/login')
      .send({ email: owner.email, password: 'Wrong-password-1' });
    const unknown = await api()
      .post('/v1/auth/login')
      .send({ email: uniqueEmail(), password: 'Wrong-password-1' });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.message).toBe(unknown.body.message);
  });

  it('locks the account after 5 failed attempts, even for the right password', async () => {
    const owner = await registerOrg();
    for (let i = 0; i < 5; i++) {
      await api()
        .post('/v1/auth/login')
        .send({ email: owner.email, password: `Wrong-password-${i}` });
    }
    const locked = await api().post('/v1/auth/login').send({ email: owner.email, password: PASSWORD });
    expect(locked.status).toBe(423);
    expect(locked.body.code).toBe('ACCOUNT_LOCKED');
  });
});

describe('refresh tokens', () => {
  it('rotates the refresh token and issues a working access token', async () => {
    const owner = await registerOrg();
    const res = await api().post('/v1/auth/refresh').set(CSRF).set('Cookie', owner.refreshCookie);
    expect(res.status).toBe(200);
    const rotated = refreshCookieFrom(res);
    expect(rotated).not.toBe(owner.refreshCookie);

    const me = await api()
      .get('/v1/auth/me')
      .set(bearer({ token: res.body.accessToken }));
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe(owner.email);
  });

  it('requires the CSRF header', async () => {
    const owner = await registerOrg();
    const res = await api().post('/v1/auth/refresh').set('Cookie', owner.refreshCookie);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('CSRF_REJECTED');
  });

  it('rejects foreign origins', async () => {
    const owner = await registerOrg();
    const res = await api()
      .post('/v1/auth/refresh')
      .set(CSRF)
      .set('Origin', 'https://evil.example')
      .set('Cookie', owner.refreshCookie);
    expect(res.status).toBe(403);
  });

  it('answers REFRESH_RACE for a just-rotated token (two tabs) without killing the session', async () => {
    const owner = await registerOrg();
    const first = await api().post('/v1/auth/refresh').set(CSRF).set('Cookie', owner.refreshCookie);
    expect(first.status).toBe(200);
    const race = await api().post('/v1/auth/refresh').set(CSRF).set('Cookie', owner.refreshCookie);
    expect(race.status).toBe(401);
    expect(race.body.code).toBe('REFRESH_RACE');

    const next = await api().post('/v1/auth/refresh').set(CSRF).set('Cookie', refreshCookieFrom(first));
    expect(next.status).toBe(200);
  });

  it('revokes the whole session when an older token is replayed (theft detection)', async () => {
    const owner = await registerOrg();
    const stolen = owner.refreshCookie;
    const r1 = await api().post('/v1/auth/refresh').set(CSRF).set('Cookie', stolen);
    const r2 = await api().post('/v1/auth/refresh').set(CSRF).set('Cookie', refreshCookieFrom(r1));
    expect(r2.status).toBe(200);

    const replay = await api().post('/v1/auth/refresh').set(CSRF).set('Cookie', stolen);
    expect(replay.status).toBe(401);
    expect(replay.body.code).toBe('SESSION_REVOKED');

    // The legitimate holder is signed out too, and their access token stops working at once.
    const legit = await api().post('/v1/auth/refresh').set(CSRF).set('Cookie', refreshCookieFrom(r2));
    expect(legit.status).toBe(401);
    const me = await api()
      .get('/v1/auth/me')
      .set(bearer({ token: r2.body.accessToken }));
    expect(me.status).toBe(401);
  });

  it('rejects garbage and tampered tokens', async () => {
    const garbage = await api().post('/v1/auth/refresh').set(CSRF).set('Cookie', 'rk_rt=not-a-token');
    expect(garbage.status).toBe(401);
    const owner = await registerOrg();
    const tampered = owner.refreshCookie.slice(0, -2) + (owner.refreshCookie.endsWith('AA') ? 'BB' : 'AA');
    const res = await api().post('/v1/auth/refresh').set(CSRF).set('Cookie', tampered);
    expect(res.status).toBe(401);
  });
});

describe('logout and sessions', () => {
  it('logout revokes the session and its access token immediately', async () => {
    const owner = await registerOrg();
    const res = await api().post('/v1/auth/logout').set(CSRF).set('Cookie', owner.refreshCookie);
    expect(res.status).toBe(204);
    const me = await api().get('/v1/auth/me').set(bearer(owner));
    expect(me.status).toBe(401);
    expect(me.body.code).toBe('SESSION_REVOKED');
  });

  it('lists sessions and signs out other devices', async () => {
    const owner = await registerOrg();
    const laptop = await login(owner.email);
    const sessions = await api().get('/v1/auth/sessions').set(bearer(laptop));
    expect(sessions.body).toHaveLength(2);
    expect(sessions.body.filter((s: { current: boolean }) => s.current)).toHaveLength(1);

    const out = await api().delete('/v1/auth/sessions').set(bearer(laptop));
    expect(out.status).toBe(204);
    expect((await api().get('/v1/auth/me').set(bearer(owner))).status).toBe(401);
    expect((await api().get('/v1/auth/me').set(bearer(laptop))).status).toBe(200);
  });

  it('rejects requests without or with a forged access token', async () => {
    expect((await api().get('/v1/auth/me')).status).toBe(401);
    const forged = await api()
      .get('/v1/auth/me')
      .set('Authorization', 'Bearer eyJhbGciOiJub25lIn0.eyJzdWIiOiJ4In0.');
    expect(forged.status).toBe(401);
  });
});

describe('password reset and email verification', () => {
  it('always answers 202 and resets with a single-use link that revokes sessions', async () => {
    const owner = await registerOrg();
    const unknown = await api().post('/v1/auth/forgot-password').send({ email: uniqueEmail() });
    const known = await api().post('/v1/auth/forgot-password').send({ email: owner.email });
    expect(unknown.status).toBe(202);
    expect(known.status).toBe(202);
    expect(known.body).toEqual(unknown.body);

    const token = tokenFromOutbox(owner.email, '/reset-password');
    const reset = await api().post('/v1/auth/reset-password').send({ token, password: 'Brand-new-pass-9' });
    expect(reset.status).toBe(204);

    const reuse = await api().post('/v1/auth/reset-password').send({ token, password: 'Another-pass-99' });
    expect(reuse.status).toBe(400);

    expect((await api().get('/v1/auth/me').set(bearer(owner))).status).toBe(401);
    const relog = await login(owner.email, 'Brand-new-pass-9');
    expect(relog.me.user.emailVerified).toBe(true);
  });

  it('verifies email with the mailed token', async () => {
    const owner = await registerOrg();
    await verifyEmail(owner);
    const me = await api().get('/v1/auth/me').set(bearer(owner));
    expect(me.body.user.emailVerified).toBe(true);
  });

  it('changes password only with the current one and signs out other sessions', async () => {
    const owner = await registerOrg();
    const other = await login(owner.email);
    const bad = await api()
      .post('/v1/auth/change-password')
      .set(bearer(owner))
      .send({ currentPassword: 'nope', newPassword: 'Changed-pass-123' });
    expect(bad.status).toBe(400);
    expect(bad.body.fields.currentPassword).toBeDefined();

    const ok = await api()
      .post('/v1/auth/change-password')
      .set(bearer(owner))
      .send({ currentPassword: PASSWORD, newPassword: 'Changed-pass-123' });
    expect(ok.status).toBe(204);
    expect((await api().get('/v1/auth/me').set(bearer(owner))).status).toBe(200);
    expect((await api().get('/v1/auth/me').set(bearer(other))).status).toBe(401);
  });
});

describe('rate limiting', () => {
  afterEach(() => {
    setRateLimitEnabled(false);
    resetMemoryCache();
  });

  it('limits login attempts per IP with Retry-After', async () => {
    setRateLimitEnabled(true);
    resetMemoryCache();
    let last;
    for (let i = 0; i < 11; i++) {
      last = await api().post('/v1/auth/login').send({ email: uniqueEmail(), password: 'Whatever-123' });
    }
    expect(last!.status).toBe(429);
    expect(last!.body.code).toBe('RATE_LIMITED');
    expect(Number(last!.headers['retry-after'])).toBeGreaterThan(0);
  });
});
