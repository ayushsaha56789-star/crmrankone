import type { Request, RequestHandler, Response } from 'express';
import type { z, ZodType } from 'zod';
import { ApiError } from '../lib/errors.js';
import type { Principal } from '../modules/auth/principal.js';

interface Schemas {
  body?: ZodType;
  query?: ZodType;
  params?: ZodType;
}

type Parsed<S extends Schemas, K extends keyof Schemas> = S[K] extends ZodType ? z.output<S[K]> : undefined;

export interface EndpointContext<S extends Schemas> {
  req: Request;
  res: Response;
  body: Parsed<S, 'body'>;
  query: Parsed<S, 'query'>;
  params: Parsed<S, 'params'>;
  /** The signed-in principal. Throws 401 if the route isn't behind `authenticate`. */
  auth: Principal;
}

export function zodFieldErrors(error: z.ZodError): Record<string, string[]> {
  const fields: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.length ? issue.path.join('.') : '_form';
    (fields[key] ??= []).push(issue.message);
  }
  return fields;
}

function parse<T extends ZodType>(schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value);
  if (!result.success) throw ApiError.validation(zodFieldErrors(result.error));
  return result.data;
}

/**
 * Declares a route handler with validated, typed input. This is the
 * "controller" layer: it parses input, calls a service, and returns the result.
 * Return a value to send JSON, or nothing to send 204.
 */
export function endpoint<S extends Schemas>(
  schemas: S,
  handler: (ctx: EndpointContext<S>) => unknown,
): RequestHandler {
  return async (req, res) => {
    const ctx = {
      req,
      res,
      body: (schemas.body ? parse(schemas.body, req.body ?? {}) : undefined) as Parsed<S, 'body'>,
      query: (schemas.query ? parse(schemas.query, req.query) : undefined) as Parsed<S, 'query'>,
      params: (schemas.params ? parse(schemas.params, req.params) : undefined) as Parsed<S, 'params'>,
      get auth(): Principal {
        if (!req.auth) throw ApiError.unauthorized();
        return req.auth;
      },
    };
    const result = await handler(ctx);
    if (res.headersSent) return;
    if (result === undefined) {
      res.status(res.statusCode === 200 ? 204 : res.statusCode).end();
    } else {
      res.json(result);
    }
  };
}
