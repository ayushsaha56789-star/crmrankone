import { beforeAll, describe, expect, it } from 'vitest';
import { api, bearer, registerOrg, type TestUser } from './helpers/api.js';

describe('HTTP hardening', () => {
  it('sets security headers and hides the framework', async () => {
    const res = await api().get('/v1/health');
    expect(res.status).toBe(200);
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBeDefined();
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-request-id']).toMatch(/[0-9a-f-]{36}/);
  });

  it('reports readiness of its dependencies', async () => {
    const res = await api().get('/v1/health/ready');
    expect(res.status).toBe(200);
    expect(res.body.checks).toEqual({ database: 'up', cache: 'up' });
  });

  it('allows the app origin and refuses others in CORS', async () => {
    const ok = await api()
      .options('/v1/auth/login')
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'POST');
    expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(ok.headers['access-control-allow-credentials']).toBe('true');
    const evil = await api()
      .options('/v1/auth/login')
      .set('Origin', 'https://evil.example')
      .set('Access-Control-Request-Method', 'POST');
    expect(evil.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('returns a consistent JSON error for unknown routes, with a request id', async () => {
    const res = await api().get('/v1/nope');
    expect(res.status).toBe(401); // everything past /auth requires sign-in first
    const unknown = await api().get('/nope');
    expect(unknown.status).toBe(404);
    expect(unknown.body).toMatchObject({ status: 404, code: 'NOT_FOUND' });
    expect(unknown.body.requestId).toBe(unknown.headers['x-request-id']);
  });
});

describe('malicious input', () => {
  let user: TestUser;
  beforeAll(async () => {
    user = await registerOrg();
  });

  it('blocks NoSQL operator injection in JSON bodies', async () => {
    const res = await api()
      .post('/v1/auth/login')
      .send({ email: { $ne: null }, password: { $ne: null } });
    expect(res.status).toBe(400);
    const nested = await api()
      .post('/v1/leads')
      .set(bearer(user))
      .send({ firstName: 'x', tags: [{ $gt: '' }] });
    expect(nested.status).toBe(400);
  });

  it('blocks prototype-pollution keys', async () => {
    const res = await api()
      .post('/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email":"a@b.co","password":"x","__proto__":{"isAdmin":true}}');
    expect(res.status).toBe(400);
  });

  it('does not build objects from query strings (?status[$ne]=x)', async () => {
    const res = await api().get('/v1/leads?status[$ne]=x').set(bearer(user));
    expect(res.status).toBe(200);
    expect(res.body.results).toEqual([]);
  });

  it('rejects malformed JSON and oversized bodies cleanly', async () => {
    const malformed = await api()
      .post('/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email":');
    expect(malformed.status).toBe(400);
    expect(malformed.body.code).toBe('BAD_REQUEST');

    const huge = await api()
      .post('/v1/leads')
      .set(bearer(user))
      .send({ firstName: 'Big', description: 'x'.repeat(200_000) });
    expect(huge.status).toBe(413);
    expect(huge.body.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('rejects invalid ids without leaking internals', async () => {
    const res = await api().get('/v1/leads/not-an-id').set(bearer(user));
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).not.toMatch(/Cast|mongoose|stack/i);
  });

  it('never returns password hashes or token hashes', async () => {
    const me = await api().get('/v1/auth/me').set(bearer(user));
    const members = await api().get('/v1/users').set(bearer(user));
    const text = JSON.stringify([me.body, members.body]);
    expect(text).not.toMatch(/passwordHash|tokenHash|\$argon2/);
  });
});
