import {
  CSRF_HEADER,
  ERROR_CODES,
  ORG_OVERRIDE_HEADER,
  type ApiErrorBody,
  type ErrorCode,
  type RefreshResponse,
} from '@rankone/shared';

/** Typed error for every non-2xx response (and network failures, status 0). */
export class ApiError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly fields: Record<string, string[]> | undefined;
  readonly details: Record<string, unknown> | undefined;
  readonly requestId: string | undefined;

  constructor(body: ApiErrorBody) {
    super(body.message);
    this.name = 'ApiError';
    this.status = body.status;
    this.code = body.code;
    this.fields = body.fields;
    this.details = body.details;
    this.requestId = body.requestId;
  }

  get isNetwork(): boolean {
    return this.status === 0;
  }
}

/**
 * Stable toast id for an error. A form and the global mutation handler may both
 * report the same failure; sharing the id makes sonner show it once.
 */
export function errorToastId(error: unknown): string {
  if (isApiError(error) && error.requestId) return `error:${error.requestId}`;
  return `error:${error instanceof Error ? error.message : String(error)}`;
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

const STATUS_FALLBACK: Record<number, ErrorCode> = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHORIZED',
  402: 'SUBSCRIPTION_LIMIT_REACHED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  413: 'PAYLOAD_TOO_LARGE',
  415: 'UNSUPPORTED_FILE_TYPE',
  423: 'ACCOUNT_LOCKED',
  429: 'RATE_LIMITED',
  503: 'SERVICE_UNAVAILABLE',
};

function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === 'string' && (ERROR_CODES as readonly string[]).includes(value);
}

/** Builds an ApiError from any response, even a non-JSON one (e.g. a proxy's HTML 502 page). */
export async function toApiError(res: Response): Promise<ApiError> {
  let body: Partial<ApiErrorBody> = {};
  try {
    const parsed: unknown = await res.json();
    if (parsed && typeof parsed === 'object') body = parsed as Partial<ApiErrorBody>;
  } catch {
    // Not JSON; fall back to status-based defaults below.
  }
  const code = isErrorCode(body.code) ? body.code : (STATUS_FALLBACK[res.status] ?? 'INTERNAL');
  return new ApiError({
    status: res.status,
    code,
    message:
      typeof body.message === 'string' && body.message
        ? body.message
        : res.status === 429
          ? 'Too many requests. Please wait a moment and try again.'
          : 'Something went wrong. Please try again.',
    fields: body.fields,
    details: body.details,
    requestId: body.requestId ?? res.headers.get('x-request-id') ?? undefined,
  });
}

const networkError = () =>
  new ApiError({
    status: 0,
    code: 'SERVICE_UNAVAILABLE',
    message: "Can't reach the server. Check your connection and try again.",
  });

export type QueryValue = string | number | boolean | null | undefined | readonly string[];

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  query?: Record<string, QueryValue>;
  /** Send the bearer token (default true). Public endpoints pass false. */
  auth?: boolean;
  signal?: AbortSignal;
}

export interface UploadOptions {
  query?: Record<string, QueryValue>;
  /** Called with 0..1 as the body is sent. */
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

export interface DownloadResult {
  blob: Blob;
  /** From Content-Disposition, or null when the server didn't name it. */
  filename: string | null;
}

/** Reads the file name from a Content-Disposition header (RFC 6266 / 5987). */
export function filenameFromDisposition(header: string | null): string | null {
  if (!header) return null;
  const star = /filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/.exec(header);
  if (star?.[1]) {
    try {
      return decodeURIComponent(star[1].trim());
    } catch {
      // Fall through to the plain parameter.
    }
  }
  const plain = /filename\s*=\s*"([^"]*)"|filename\s*=\s*([^;]+)/.exec(header);
  const name = (plain?.[1] ?? plain?.[2])?.trim();
  return name ? name : null;
}

/** Where the client reads and writes session state. The app wires this to the zustand auth store. */
export interface SessionPort {
  getAccessToken(): string | null;
  /** Epoch ms when the access token expires. */
  getExpiresAt(): number | null;
  setAccessToken(token: string, expiresInSeconds: number): void;
  getOrgOverride(): string | null;
  /** Called when the session can't be recovered (refresh failed): clear state, go to /login. */
  onAuthFailure(): void;
}

export interface ApiClientOptions {
  session: SessionPort;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  /** Refresh this long before the access token expires. */
  refreshSkewMs?: number;
  /** Wait before retrying a refresh that lost a race with another tab. */
  raceRetryDelayMs?: number;
  /** Serialise refreshes across tabs with the Web Locks API when available. */
  useWebLocks?: boolean;
  /** Test hook for uploads (fetch can't report upload progress, XMLHttpRequest can). */
  xhrFactory?: () => XMLHttpRequest;
}

/** Endpoints authenticated by the httpOnly refresh cookie; these need the CSRF header. */
const COOKIE_AUTH_PATHS = new Set(['/auth/refresh', '/auth/logout']);

export function buildQuery(query: Record<string, QueryValue> | undefined): string {
  if (!query) return '';
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value)) {
      if (value.length > 0) params.set(key, value.join(','));
    } else {
      params.set(key, String(value));
    }
  }
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

export function createApiClient(options: ApiClientOptions) {
  const {
    session,
    baseUrl = '/v1',
    refreshSkewMs = 60_000,
    raceRetryDelayMs = 300,
    useWebLocks = true,
  } = options;
  const fetchImpl =
    options.fetchImpl ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
  const xhrFactory = options.xhrFactory ?? (() => new XMLHttpRequest());

  /** The one in-flight refresh. Every caller that needs a fresh token awaits this same promise. */
  let refreshInFlight: Promise<string> | null = null;

  async function send(path: string, opts: RequestOptions, token: string | null): Promise<Response> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;
    if (COOKIE_AUTH_PATHS.has(path)) headers[CSRF_HEADER] = '1';
    const orgOverride = session.getOrgOverride();
    if (orgOverride && token) headers[ORG_OVERRIDE_HEADER] = orgOverride;

    try {
      return await fetchImpl(`${baseUrl}${path}${buildQuery(opts.query)}`, {
        method: opts.method ?? 'GET',
        headers,
        body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
        // Auth endpoints set/read the refresh cookie; everything else is bearer-only.
        credentials: path.startsWith('/auth/') ? 'include' : 'same-origin',
        signal: opts.signal,
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') throw error;
      throw networkError();
    }
  }

  async function refreshOnce(): Promise<string> {
    for (let attempt = 0; ; attempt++) {
      const res = await send('/auth/refresh', { method: 'POST' }, null);
      if (res.ok) {
        const data = (await res.json()) as RefreshResponse;
        session.setAccessToken(data.accessToken, data.expiresIn);
        return data.accessToken;
      }
      const error = await toApiError(res);
      // Another tab rotated the cookie a moment ago. The browser now holds the new cookie: retry once.
      if (error.code === 'REFRESH_RACE' && attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, raceRetryDelayMs));
        continue;
      }
      throw error;
    }
  }

  function exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
    if (useWebLocks && locks && typeof locks.request === 'function') {
      return locks.request('rankone-auth-refresh', () => fn()) as Promise<T>;
    }
    return fn();
  }

  /** Single-flight refresh: concurrent callers share one network call. Throws ApiError on failure. */
  function refresh(): Promise<string> {
    if (!refreshInFlight) {
      refreshInFlight = exclusive(refreshOnce).finally(() => {
        refreshInFlight = null;
      });
    }
    return refreshInFlight;
  }

  /** Refresh, and end the session if that fails for any reason other than being offline. */
  async function refreshOrSignOut(): Promise<string> {
    try {
      return await refresh();
    } catch (error) {
      if (!(isApiError(error) && error.isNetwork)) session.onAuthFailure();
      throw error;
    }
  }

  async function validToken(): Promise<string> {
    if (refreshInFlight) return refreshInFlight;
    const token = session.getAccessToken();
    const expiresAt = session.getExpiresAt();
    if (!token) return refreshOrSignOut();
    if (expiresAt !== null && expiresAt - Date.now() < refreshSkewMs) return refreshOrSignOut();
    return token;
  }

  async function parse<T>(res: Response): Promise<T> {
    if (res.status === 204 || res.headers.get('content-length') === '0') return undefined as T;
    const text = await res.text();
    return (text ? JSON.parse(text) : undefined) as T;
  }

  /**
   * Sends with the bearer token; on 401 TOKEN_EXPIRED refreshes once and replays.
   * Resolves with the successful Response, throws ApiError otherwise.
   */
  async function authed(
    auth: boolean,
    sendWith: (token: string | null) => Promise<Response>,
  ): Promise<Response> {
    let token = auth ? await validToken() : null;
    let res = await sendWith(token);

    if (auth && res.status === 401) {
      const error = await toApiError(res);
      // Expired (or unreadable) access token: refresh once, then replay the original request.
      if (error.code === 'TOKEN_EXPIRED' || error.code === 'UNAUTHORIZED') {
        token = await refreshOrSignOut();
        res = await sendWith(token);
        if (res.status === 401) {
          const retryError = await toApiError(res);
          session.onAuthFailure();
          throw retryError;
        }
      } else {
        // SESSION_REVOKED and friends: the session is gone.
        session.onAuthFailure();
        throw error;
      }
    }

    if (!res.ok) throw await toApiError(res);
    return res;
  }

  async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
    const res = await authed(opts.auth ?? true, (token) => send(path, opts, token));
    return parse<T>(res);
  }

  /** One multipart POST over XMLHttpRequest, adapted to a fetch Response. */
  function sendUpload(path: string, form: FormData, opts: UploadOptions, token: string | null) {
    return new Promise<Response>((resolve, reject) => {
      const xhr = xhrFactory();
      xhr.open('POST', `${baseUrl}${path}${buildQuery(opts.query)}`);
      xhr.setRequestHeader('Accept', 'application/json');
      if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      const orgOverride = session.getOrgOverride();
      if (orgOverride && token) xhr.setRequestHeader(ORG_OVERRIDE_HEADER, orgOverride);

      const onAbort = () => xhr.abort();
      opts.signal?.addEventListener('abort', onAbort, { once: true });
      const cleanup = () => opts.signal?.removeEventListener('abort', onAbort);

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) opts.onProgress?.(event.loaded / event.total);
      };
      xhr.onload = () => {
        cleanup();
        const headers = new Headers();
        const contentType = xhr.getResponseHeader('content-type');
        const requestId = xhr.getResponseHeader('x-request-id');
        if (contentType) headers.set('content-type', contentType);
        if (requestId) headers.set('x-request-id', requestId);
        const status = xhr.status;
        resolve(
          new Response(status === 204 || status === 304 ? null : xhr.responseText, { status, headers }),
        );
      };
      xhr.onerror = () => {
        cleanup();
        reject(networkError());
      };
      xhr.onabort = () => {
        cleanup();
        reject(new DOMException('Upload cancelled', 'AbortError'));
      };
      xhr.send(form);
    });
  }

  /** Multipart upload with progress. Refreshes an expired token and retries once, like request(). */
  async function upload<T>(path: string, form: FormData, opts: UploadOptions = {}): Promise<T> {
    if (opts.signal?.aborted) throw new DOMException('Upload cancelled', 'AbortError');
    const res = await authed(true, (token) => {
      opts.onProgress?.(0);
      return sendUpload(path, form, opts, token);
    });
    return parse<T>(res);
  }

  /** GET a file (CSV export, …) with the bearer token. Save it with saveBlob(). */
  async function download(
    path: string,
    query?: RequestOptions['query'],
    opts: Omit<RequestOptions, 'query' | 'method' | 'body'> = {},
  ): Promise<DownloadResult> {
    const res = await authed(opts.auth ?? true, (token) => send(path, { ...opts, query }, token));
    return {
      blob: await res.blob(),
      filename: filenameFromDisposition(res.headers.get('content-disposition')),
    };
  }

  return {
    request,
    refresh,
    upload,
    download,
    get: <T>(
      path: string,
      query?: RequestOptions['query'],
      opts?: Omit<RequestOptions, 'query' | 'method'>,
    ) => request<T>(path, { ...opts, query, method: 'GET' }),
    post: <T>(path: string, body?: unknown, opts?: Omit<RequestOptions, 'body' | 'method'>) =>
      request<T>(path, { ...opts, body, method: 'POST' }),
    patch: <T>(path: string, body?: unknown, opts?: Omit<RequestOptions, 'body' | 'method'>) =>
      request<T>(path, { ...opts, body, method: 'PATCH' }),
    put: <T>(path: string, body?: unknown, opts?: Omit<RequestOptions, 'body' | 'method'>) =>
      request<T>(path, { ...opts, body, method: 'PUT' }),
    del: <T = void>(path: string, opts?: Omit<RequestOptions, 'method'>) =>
      request<T>(path, { ...opts, method: 'DELETE' }),
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
