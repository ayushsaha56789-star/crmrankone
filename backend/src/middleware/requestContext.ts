import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';
import { runWithContext } from '../lib/context.js';

const SAFE_ID = /^[A-Za-z0-9._-]{8,64}$/;

/** Assigns a request id (reusing a well-formed incoming one) and opens the async context. */
export const requestContext: RequestHandler = (req, res, next) => {
  const incoming = req.get('x-request-id');
  const requestId = incoming && SAFE_ID.test(incoming) ? incoming : randomUUID();
  res.setHeader('X-Request-Id', requestId);
  runWithContext({ requestId }, next);
};
