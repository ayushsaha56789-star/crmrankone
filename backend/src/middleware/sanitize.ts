import type { RequestHandler } from 'express';
import { ApiError } from '../lib/errors.js';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_DEPTH = 12;

function inspect(value: unknown, depth: number): string | null {
  if (depth > MAX_DEPTH) return 'Payload is nested too deeply';
  if (Array.isArray(value)) {
    for (const item of value) {
      const problem = inspect(item, depth + 1);
      if (problem) return problem;
    }
    return null;
  }
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      if (key.startsWith('$') || key.includes('.') || FORBIDDEN_KEYS.has(key))
        return `Field name "${key.slice(0, 40)}" is not allowed`;
      const problem = inspect(child, depth + 1);
      if (problem) return problem;
    }
  }
  return null;
}

/**
 * Defence in depth against NoSQL operator injection ({"email": {"$ne": null}})
 * and prototype pollution. Zod validation is the primary guard; this rejects
 * hostile shapes before any handler sees them.
 */
export const rejectDangerousPayloads: RequestHandler = (req, _res, next) => {
  const problem = inspect(req.body, 0);
  if (problem) throw ApiError.badRequest(problem);
  next();
};
