import type { ErrorRequestHandler, RequestHandler } from 'express';
import mongoose from 'mongoose';
import type { ApiErrorBody } from '@rankone/shared';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { getContext } from '../lib/context.js';
import { ApiError, TenantIsolationError } from '../lib/errors.js';

export const notFound: RequestHandler = (req) => {
  throw ApiError.notFound(`Route ${req.method} ${req.path}`);
};

interface BodyParserError extends Error {
  type?: string;
  status?: number;
}

function isBodyParserError(err: unknown): err is BodyParserError {
  return err instanceof Error && typeof (err as BodyParserError).type === 'string' && 'status' in err;
}

function isDuplicateKey(err: unknown): err is { code: number; keyValue?: Record<string, unknown> } {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 11000;
}

function isMongoUnavailable(err: unknown): boolean {
  const name = (err as { name?: string } | null)?.name ?? '';
  return /MongoServerSelectionError|MongoNetworkError|MongoNotConnectedError|MongoTopologyClosedError/.test(
    name,
  );
}

function toApiError(err: unknown): ApiError {
  if (err instanceof ApiError) return err;

  if (isBodyParserError(err)) {
    if (err.type === 'entity.too.large')
      return new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large');
    if (err.type === 'entity.parse.failed') return ApiError.badRequest('Malformed JSON body');
    return ApiError.badRequest('Unsupported request body');
  }

  if (err instanceof mongoose.Error.ValidationError) {
    const fields: Record<string, string[]> = {};
    for (const [path, detail] of Object.entries(err.errors)) fields[path] = [detail.message];
    return ApiError.validation(fields);
  }

  if (err instanceof mongoose.Error.CastError) return ApiError.badRequest('Invalid identifier');

  if (err instanceof mongoose.Error.StrictModeError) return ApiError.badRequest('Unknown field in update');

  if (isDuplicateKey(err)) {
    const field = Object.keys(err.keyValue ?? {}).filter((k) => k !== 'orgId')[0];
    return ApiError.conflict(
      field ? `A record with this ${field} already exists` : 'This record already exists',
      {
        ...(field ? { field } : {}),
      },
    );
  }

  if (isMongoUnavailable(err)) {
    return new ApiError(
      503,
      'SERVICE_UNAVAILABLE',
      'The service is temporarily unavailable. Please retry shortly.',
    );
  }

  return new ApiError(500, 'INTERNAL', 'Something went wrong on our side. Please try again.');
}

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  const apiError = toApiError(err);
  const requestId = getContext()?.requestId ?? String(res.getHeader('X-Request-Id') ?? '');

  if (apiError.status >= 500) {
    const level = err instanceof TenantIsolationError ? 'fatal' : 'error';
    logger[level]({ err, requestId, method: req.method, path: req.path }, 'Request failed');
  } else {
    logger.debug({ code: apiError.code, requestId, path: req.path }, apiError.message);
  }

  if (res.headersSent) return;

  const body: ApiErrorBody & { stack?: string } = {
    status: apiError.status,
    code: apiError.code,
    message: apiError.message,
    ...(apiError.fields ? { fields: apiError.fields } : {}),
    ...(apiError.details ? { details: apiError.details } : {}),
    requestId,
  };
  if (env.NODE_ENV === 'development' && apiError.status >= 500 && err instanceof Error && err.stack) {
    body.stack = err.stack;
  }

  if (apiError.headers) res.set(apiError.headers);
  res.status(apiError.status).json(body);
};
