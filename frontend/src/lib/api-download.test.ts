import { describe, expect, it, vi } from 'vitest';
import { createApiClient, filenameFromDisposition, type SessionPort } from './api';

function session(token = 'token-1'): SessionPort & { setAccessToken: ReturnType<typeof vi.fn> } {
  let current = token;
  return {
    getAccessToken: () => current,
    getExpiresAt: () => Date.now() + 10 * 60_000,
    setAccessToken: vi.fn((t: string) => {
      current = t;
    }),
    getOrgOverride: () => null,
    onAuthFailure: vi.fn(),
  };
}

describe('filenameFromDisposition', () => {
  it('reads RFC 5987 filename* and decodes it', () => {
    expect(filenameFromDisposition(`attachment; filename*=UTF-8''leads%20%E2%80%93%20Q4.csv`)).toBe(
      'leads – Q4.csv',
    );
  });

  it('prefers filename* over the plain parameter', () => {
    expect(filenameFromDisposition(`attachment; filename="leads.csv"; filename*=UTF-8''l%C3%A9ads.csv`)).toBe(
      'léads.csv',
    );
  });

  it('reads quoted and plain filename parameters', () => {
    expect(filenameFromDisposition('attachment; filename="leads-2026-12-29.csv"')).toBe(
      'leads-2026-12-29.csv',
    );
    expect(filenameFromDisposition('attachment; filename=companies.csv')).toBe('companies.csv');
  });

  it('falls back to the plain name when filename* is malformed', () => {
    expect(filenameFromDisposition(`attachment; filename="a.csv"; filename*=UTF-8''%E0%A4%A`)).toBe('a.csv');
  });

  it('returns null without a header or a name', () => {
    expect(filenameFromDisposition(null)).toBeNull();
    expect(filenameFromDisposition('attachment')).toBeNull();
    expect(filenameFromDisposition('attachment; filename=""')).toBeNull();
  });
});

describe('api client: download', () => {
  it('returns the blob and the server-provided file name, sending the bearer token and query', async () => {
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
      return new Response('\uFEFFFirst name,Email\r\nAda,ada@example.com\r\n', {
        status: 200,
        headers: {
          'content-type': 'text/csv; charset=utf-8',
          'content-disposition': `attachment; filename="leads-2026-12-29.csv"`,
        },
      });
    });
    const api = createApiClient({ session: session(), fetchImpl, useWebLocks: false });
    const { blob, filename } = await api.download('/exports/leads', {
      status: ['new', 'qualified'],
      q: 'acme',
    });

    expect(filename).toBe('leads-2026-12-29.csv');
    expect(await blob.text()).toContain('Ada,ada@example.com');
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(String(url)).toBe('/v1/exports/leads?status=new%2Cqualified&q=acme');
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer token-1');
  });

  it('refreshes an expired token once and replays the download', async () => {
    const port = session('old');
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const auth = (init?.headers as Record<string, string>).Authorization;
      if (url === '/v1/auth/refresh') {
        return new Response(JSON.stringify({ accessToken: 'new', expiresIn: 900 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (auth === 'Bearer old') {
        return new Response(JSON.stringify({ status: 401, code: 'TOKEN_EXPIRED', message: 'expired' }), {
          status: 401,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response('a,b\r\n', { status: 200, headers: { 'content-type': 'text/csv' } });
    });
    const api = createApiClient({ session: port, fetchImpl, useWebLocks: false });
    const result = await api.download('/exports/companies');
    expect(result.filename).toBeNull();
    expect(await result.blob.text()).toBe('a,b\r\n');
    expect(port.setAccessToken).toHaveBeenCalledWith('new', 900);
  });

  it('throws a typed ApiError for error responses', async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(JSON.stringify({ status: 403, code: 'FORBIDDEN', message: 'No export for you' }), {
          status: 403,
          headers: { 'content-type': 'application/json' },
        }),
    );
    const api = createApiClient({ session: session(), fetchImpl, useWebLocks: false });
    await expect(api.download('/exports/leads')).rejects.toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
      message: 'No export for you',
    });
  });
});
