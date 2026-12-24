import type { ErrorCode } from '@rankone/shared';

interface ApiErrorExtra {
  fields?: Record<string, string[]>;
  details?: Record<string, unknown>;
  headers?: Record<string, string>;
}

/** An error that is safe to show to the client. Anything else becomes a generic 500. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly fields: Record<string, string[]> | undefined;
  readonly details: Record<string, unknown> | undefined;
  readonly headers: Record<string, string> | undefined;

  constructor(status: number, code: ErrorCode, message: string, extra: ApiErrorExtra = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = extra.fields;
    this.details = extra.details;
    this.headers = extra.headers;
  }

  static badRequest(message: string, details?: Record<string, unknown>) {
    return new ApiError(400, 'BAD_REQUEST', message, details ? { details } : {});
  }

  static validation(fields: Record<string, string[]>, message = 'Some fields need your attention') {
    return new ApiError(400, 'VALIDATION_ERROR', message, { fields });
  }

  static unauthorized(message = 'Please sign in to continue', code: ErrorCode = 'UNAUTHORIZED') {
    return new ApiError(401, code, message);
  }

  static forbidden(message = "You don't have permission to do this", code: ErrorCode = 'FORBIDDEN') {
    return new ApiError(403, code, message);
  }

  static notFound(what = 'Resource') {
    return new ApiError(404, 'NOT_FOUND', `${what} not found`);
  }

  static conflict(message: string, details?: Record<string, unknown>) {
    return new ApiError(409, 'CONFLICT', message, details ? { details } : {});
  }

  static tooManyRequests(retryAfterSeconds: number, message = 'Too many requests. Please try again later.') {
    return new ApiError(429, 'RATE_LIMITED', message, {
      details: { retryAfter: retryAfterSeconds },
      headers: { 'Retry-After': String(Math.max(1, retryAfterSeconds)) },
    });
  }

  static limitReached(message: string, details: Record<string, unknown>) {
    return new ApiError(402, 'SUBSCRIPTION_LIMIT_REACHED', message, { details });
  }

  static featureNotInPlan(message: string, details: Record<string, unknown>) {
    return new ApiError(402, 'FEATURE_NOT_IN_PLAN', message, { details });
  }
}

/** Raised by the tenant guard. Always a programming error: logged, never shown. */
export class TenantIsolationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TenantIsolationError';
  }
}
