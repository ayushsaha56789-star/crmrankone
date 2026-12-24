import { CSRF_HEADER, ORG_OVERRIDE_HEADER } from '@rankone/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, buildQuery, createApiClient, type SessionPort } from './api';

const json = (status: number, body: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

const expired = () => json(401, { status: 401, code: 'TOKEN_EXPIRED', message: 'Session expired' });

function headersOf(init: RequestInit | undefined): Record<string, string> {
  return (init?.headers ?? {}) as Record<string, string>;
}

function makeSession(token: string | null = 'old-token', expiresInMs = 10 * 60_000) {
  const state = {
    token,
    expiresAt: token ? Date.now() + expiresInMs : null,
    orgOverride: null as string | null,
  };
  const session: SessionPort & { state: typeof state; onAuthFailure: ReturnType<typeof vi.fn<() => void>> } =
    {
      state,
      getAccessToken: () => state.token,
      getExpiresAt: () => state.expiresAt,
      setAccessToken: (t, sec) => {
        state.token = t;
        state.expiresAt = Date.now() + sec * 1000;
      },
      getOrgOverride: () => state.orgOverride,
      onAuthFailure: vi.fn<() => void>(),
    };
  return session;
}

describe('api client: refresh', () => {
  let refreshCalls: number;

  beforeEach(() => {
    refreshCalls = 0;
  });

  it('runs a single refresh for concurrent 401s and replays every request with the new token', async () => {
    const session = makeSession();
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const auth = headersOf(init).Authorization;
      if (url === '/v1/auth/refresh') {
        refreshCalls++;
        await new Promise((r) => setTimeout(r, 20)); // keep it in flight while others queue
        return json(200, { accessToken: 'new-token', expiresIn: 900 });
      }
      if (auth === 'Bearer old-token') return expired();
      if (auth === 'Bearer new-token') return json(200, { url });
      return json(401, { status: 401, code: 'UNAUTHORIZED', message: 'no' });
    });
    const api = createApiClient({ session, fetchImpl, useWebLocks: false });

    const results = await Promise.all([
      api.get<{ url: string }>('/leads'),
      api.get<{ url: string }>('/users'),
      api.get<{ url: string }>('/roles'),
    ]);

    expect(refreshCalls).toBe(1);
    expect(results.map((r) => r.url)).toEqual(['/v1/leads', '/v1/users', '/v1/roles']);
    expect(session.state.token).toBe('new-token');
    expect(session.onAuthFailure).not.toHaveBeenCalled();

    const refreshCall = fetchImpl.mock.calls.find(([u]) => String(u) === '/v1/auth/refresh');
    expect(headersOf(refreshCall?.[1])[CSRF_HEADER]).toBe('1');
    expect(refreshCall?.[1]?.credentials).toBe('include');
    expect(headersOf(refreshCall?.[1]).Authorization).toBeUndefined();
  });

  it('refreshes proactively when the token is about to expire', async () => {
    const session = makeSession('old-token', 30_000); // inside the 60s skew
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === '/v1/auth/refresh') {
        refreshCalls++;
        return json(200, { accessToken: 'fresh', expiresIn: 900 });
      }
      return json(200, { auth: headersOf(init).Authorization });
    });
    const api = createApiClient({ session, fetchImpl, useWebLocks: false });
    const res = await api.get<{ auth: string }>('/leads');
    expect(refreshCalls).toBe(1);
    expect(res.auth).toBe('Bearer fresh');
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('retries a refresh once after REFRESH_RACE', async () => {
    const session = makeSession(null);
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === '/v1/auth/refresh') {
        refreshCalls++;
        return refreshCalls === 1
          ? json(401, { status: 401, code: 'REFRESH_RACE', message: 'race' })
          : json(200, { accessToken: 'after-race', expiresIn: 900 });
      }
      return json(200, { ok: true });
    });
    const api = createApiClient({ session, fetchImpl, useWebLocks: false, raceRetryDelayMs: 0 });
    await expect(api.refresh()).resolves.toBe('after-race');
    expect(refreshCalls).toBe(2);
  });

  it('signs out when the refresh fails', async () => {
    const session = makeSession();
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === '/v1/auth/refresh')
        return json(401, { status: 401, code: 'SESSION_REVOKED', message: 'revoked' });
      return expired();
    });
    const api = createApiClient({ session, fetchImpl, useWebLocks: false });
    const error = await api.get('/leads').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).code).toBe('SESSION_REVOKED');
    expect(session.onAuthFailure).toHaveBeenCalledTimes(1);
  });

  it('does not refresh on SESSION_REVOKED, it signs out', async () => {
    const session = makeSession();
    const fetchImpl = vi.fn(async () =>
      json(401, { status: 401, code: 'SESSION_REVOKED', message: 'revoked' }),
    );
    const api = createApiClient({ session, fetchImpl, useWebLocks: false });
    await expect(api.get('/leads')).rejects.toMatchObject({ code: 'SESSION_REVOKED' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(session.onAuthFailure).toHaveBeenCalledTimes(1);
  });

  it('turns network failures into ApiError status 0 without signing out', async () => {
    const session = makeSession();
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    const api = createApiClient({ session, fetchImpl, useWebLocks: false });
    await expect(api.get('/leads')).rejects.toMatchObject({ status: 0, code: 'SERVICE_UNAVAILABLE' });
    expect(session.onAuthFailure).not.toHaveBeenCalled();
  });

  it('serialises refreshes through Web Locks when available', async () => {
    const session = makeSession(null);
    const request = vi.fn((_name: string, cb: () => Promise<unknown>) => cb());
    vi.stubGlobal('navigator', { ...navigator, locks: { request } });
    const fetchImpl = vi.fn(async () => json(200, { accessToken: 't', expiresIn: 900 }));
    const api = createApiClient({ session, fetchImpl });
    await api.refresh();
    expect(request).toHaveBeenCalledWith('rankone-auth-refresh', expect.any(Function));
    vi.unstubAllGlobals();
  });
});

describe('api client: requests', () => {
  it('maps error bodies, including field errors, to ApiError', async () => {
    const session = makeSession();
    const fetchImpl = vi.fn(async () =>
      json(400, {
        status: 400,
        code: 'VALIDATION_ERROR',
        message: 'Invalid',
        fields: { email: ['Enter a valid email address'] },
        requestId: 'r1',
      }),
    );
    const api = createApiClient({ session, fetchImpl, useWebLocks: false });
    await expect(api.post('/leads', { email: 'x' })).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
      fields: { email: ['Enter a valid email address'] },
      requestId: 'r1',
    });
  });

  it('falls back to status codes for non-JSON errors', async () => {
    const session = makeSession();
    const fetchImpl = vi.fn(async () => new Response('<html>Bad gateway</html>', { status: 429 }));
    const api = createApiClient({ session, fetchImpl, useWebLocks: false });
    await expect(api.get('/leads')).rejects.toMatchObject({ status: 429, code: 'RATE_LIMITED' });
  });

  it('sends x-org-id only for authenticated calls when a platform admin picked an org', async () => {
    const session = makeSession();
    session.state.orgOverride = '507f1f77bcf86cd799439011';
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => json(200, {}));
    const api = createApiClient({ session, fetchImpl, useWebLocks: false });
    await api.get('/leads');
    await api.post('/auth/login', { email: 'a@b.co', password: 'x' }, { auth: false });
    expect(headersOf(fetchImpl.mock.calls[0]?.[1])[ORG_OVERRIDE_HEADER]).toBe('507f1f77bcf86cd799439011');
    expect(headersOf(fetchImpl.mock.calls[1]?.[1])[ORG_OVERRIDE_HEADER]).toBeUndefined();
    expect(headersOf(fetchImpl.mock.calls[1]?.[1]).Authorization).toBeUndefined();
  });

  it('returns undefined for 204 responses', async () => {
    const session = makeSession();
    const fetchImpl = vi.fn(async () => new Response(null, { status: 204 }));
    const api = createApiClient({ session, fetchImpl, useWebLocks: false });
    await expect(api.del('/leads/1')).resolves.toBeUndefined();
  });

  it('builds comma-separated query strings and skips empty values', () => {
    expect(buildQuery({ status: ['new', 'won'], q: '', page: 2, ownerId: [], x: undefined, y: null })).toBe(
      '?status=new%2Cwon&page=2',
    );
    expect(buildQuery(undefined)).toBe('');
  });
});
