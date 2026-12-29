import { describe, expect, it, vi } from 'vitest';
import { ApiError, createApiClient, type SessionPort } from './api';

function session(token = 'token-1') {
  let current = token;
  const port = {
    getAccessToken: () => current,
    getExpiresAt: () => Date.now() + 10 * 60_000,
    setAccessToken: vi.fn((t: string, _expiresIn: number) => {
      current = t;
    }),
    getOrgOverride: () => null,
    onAuthFailure: vi.fn(() => undefined),
  };
  return port satisfies SessionPort;
}

interface Reply {
  status: number;
  body?: unknown;
  /** Progress events (loaded bytes of 100) sent before the response. */
  progress?: number[];
  /** Never answer; wait to be aborted. */
  hang?: boolean;
}

/** A scripted XMLHttpRequest: each send() takes the next reply from the queue. */
class FakeXhr {
  static replies: Reply[] = [];
  static sent: FakeXhr[] = [];

  method = '';
  url = '';
  headers: Record<string, string> = {};
  body: unknown = null;
  status = 0;
  responseText = '';
  upload: { onprogress: ((e: ProgressEvent) => void) | null } = { onprogress: null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  private responseHeaders: Record<string, string> = {};

  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }
  getResponseHeader(name: string) {
    return this.responseHeaders[name.toLowerCase()] ?? null;
  }
  abort() {
    queueMicrotask(() => this.onabort?.());
  }
  send(body: unknown) {
    this.body = body;
    FakeXhr.sent.push(this);
    const reply = FakeXhr.replies.shift();
    if (!reply) throw new Error('unexpected request');
    if (reply.hang) return;
    queueMicrotask(() => {
      for (const loaded of reply.progress ?? []) {
        this.upload.onprogress?.({ lengthComputable: true, loaded, total: 100 } as ProgressEvent);
      }
      this.status = reply.status;
      this.responseText = reply.body === undefined ? '' : JSON.stringify(reply.body);
      this.responseHeaders = { 'content-type': 'application/json', 'x-request-id': 'req-1' };
      this.onload?.();
    });
  }
}

function setup(replies: Reply[], port = session(), fetchImpl?: typeof fetch) {
  FakeXhr.replies = [...replies];
  FakeXhr.sent = [];
  const api = createApiClient({
    session: port,
    useWebLocks: false,
    fetchImpl: fetchImpl ?? vi.fn(async () => new Response(null, { status: 500 })),
    xhrFactory: () => new FakeXhr() as unknown as XMLHttpRequest,
  });
  return { api, port };
}

const fileForm = () => {
  const form = new FormData();
  form.append('file', new Blob(['hello'], { type: 'text/plain' }), 'hello.txt');
  return form;
};

const fileDto = { id: 'f1', name: 'hello.txt', size: 5 };

describe('api client: upload', () => {
  it('posts the form with the bearer token and query, and reports progress', async () => {
    const { api } = setup([{ status: 201, body: fileDto, progress: [25, 50, 100] }]);
    const onProgress = vi.fn();
    const form = fileForm();

    const result = await api.upload<typeof fileDto>('/files', form, {
      query: { parentType: 'contact', parentId: 'abc' },
      onProgress,
    });

    expect(result).toEqual(fileDto);
    const xhr = FakeXhr.sent[0]!;
    expect(xhr.method).toBe('POST');
    expect(xhr.url).toBe('/v1/files?parentType=contact&parentId=abc');
    expect(xhr.headers.Authorization).toBe('Bearer token-1');
    expect(xhr.headers['Content-Type']).toBeUndefined(); // the browser sets the multipart boundary
    expect(xhr.body).toBe(form);
    expect(onProgress.mock.calls.map((c) => c[0])).toEqual([0, 0.25, 0.5, 1]);
  });

  it('refreshes an expired token once and retries the upload, restarting progress', async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toBe('/v1/auth/refresh');
      return new Response(JSON.stringify({ accessToken: 'token-2', expiresIn: 900 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as unknown as typeof fetch;
    const { api, port } = setup(
      [
        { status: 401, body: { status: 401, code: 'TOKEN_EXPIRED', message: 'expired' }, progress: [100] },
        { status: 201, body: fileDto, progress: [100] },
      ],
      session('token-1'),
      fetchImpl,
    );
    const onProgress = vi.fn();

    await expect(api.upload('/files', fileForm(), { onProgress })).resolves.toEqual(fileDto);

    expect(FakeXhr.sent).toHaveLength(2);
    expect(FakeXhr.sent[0]!.headers.Authorization).toBe('Bearer token-1');
    expect(FakeXhr.sent[1]!.headers.Authorization).toBe('Bearer token-2');
    expect(port.setAccessToken).toHaveBeenCalledWith('token-2', 900);
    expect(port.onAuthFailure).not.toHaveBeenCalled();
    expect(onProgress.mock.calls.map((c) => c[0])).toEqual([0, 1, 0, 1]);
  });

  it('maps a 415 without an error body to UNSUPPORTED_FILE_TYPE', async () => {
    const { api } = setup([{ status: 415 }]);
    const error = await api.upload('/files', fileForm()).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 415, code: 'UNSUPPORTED_FILE_TYPE', requestId: 'req-1' });
  });

  it('keeps the server code, message and details for typed errors', async () => {
    const { api } = setup([
      {
        status: 402,
        body: {
          status: 402,
          code: 'SUBSCRIPTION_LIMIT_REACHED',
          message: 'Storage is full',
          details: { resource: 'maxStorageMb', limit: 1024 },
        },
      },
    ]);
    await expect(api.upload('/files', fileForm())).rejects.toMatchObject({
      status: 402,
      code: 'SUBSCRIPTION_LIMIT_REACHED',
      message: 'Storage is full',
      details: { resource: 'maxStorageMb', limit: 1024 },
    });
  });

  it('rejects with an AbortError when the signal aborts mid-upload', async () => {
    const { api } = setup([{ status: 0, hang: true }]);
    const controller = new AbortController();
    const pending = api.upload('/files', fileForm(), { signal: controller.signal });
    await vi.waitFor(() => expect(FakeXhr.sent).toHaveLength(1));
    controller.abort();
    const error = await pending.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DOMException);
    expect((error as DOMException).name).toBe('AbortError');
  });

  it('does not send anything when the signal is already aborted', async () => {
    const { api } = setup([]);
    const controller = new AbortController();
    controller.abort();
    await expect(api.upload('/files', fileForm(), { signal: controller.signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(FakeXhr.sent).toHaveLength(0);
  });

  it('turns a network failure into a status-0 ApiError', async () => {
    FakeXhr.replies = [];
    FakeXhr.sent = [];
    const api = createApiClient({
      session: session(),
      useWebLocks: false,
      xhrFactory: () => {
        const xhr = new FakeXhr();
        xhr.send = function (this: FakeXhr) {
          queueMicrotask(() => this.onerror?.());
        };
        return xhr as unknown as XMLHttpRequest;
      },
    });
    const error = await api.upload('/files', fileForm()).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).isNetwork).toBe(true);
  });
});
