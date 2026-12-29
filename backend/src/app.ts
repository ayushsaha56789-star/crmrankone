import compression from 'compression';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { CSRF_HEADER, ORG_OVERRIDE_HEADER } from '@rankone/shared';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { getContext } from './lib/context.js';
import { isAllowedOrigin } from './middleware/csrf.js';
import { errorHandler, notFound } from './middleware/error.js';
import { requestContext } from './middleware/requestContext.js';
import { rejectDangerousPayloads } from './middleware/sanitize.js';
import { v1 } from './routes.js';

export function createApp(): Express {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY);
  // 'simple' parsing never builds nested objects from query strings (?a[$ne]=1 stays a string key).
  app.set('query parser', 'simple');

  app.use(requestContext);
  app.use(
    pinoHttp({
      logger,
      genReqId: () => getContext()?.requestId ?? 'unknown',
      autoLogging: { ignore: (req) => req.url?.startsWith('/v1/health') ?? false },
      customLogLevel: (_req, res, err) =>
        err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
      serializers: {
        req: (req: { method: string; url: string; id: string }) => ({
          id: req.id,
          method: req.method,
          // Signed file links are bearer credentials: never write them to logs.
          url: req.url.replace(/(\/files\/content\/)[^/?#]+/, '$1[redacted]'),
        }),
        res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
      },
    }),
  );

  // A JSON API: lock the browser down completely for anything it might render.
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
      },
      crossOriginResourcePolicy: { policy: 'same-site' },
      hsts: env.isProd ? { maxAge: 63072000, includeSubDomains: true, preload: true } : false,
      referrerPolicy: { policy: 'no-referrer' },
    }),
  );

  app.use(
    cors({
      origin: (origin, cb) => cb(null, !origin || isAllowedOrigin(origin)),
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id', CSRF_HEADER, ORG_OVERRIDE_HEADER],
      exposedHeaders: ['X-Request-Id', 'Retry-After', 'RateLimit-Limit', 'RateLimit-Remaining'],
      maxAge: 600,
    }),
  );

  app.use(compression());

  // Future webhook routes (Stripe, SES) mount here, BEFORE the JSON parser, to keep the raw body.

  // CSV imports post up to 5,000 mapped rows; everything else stays at 100 KB.
  app.use('/v1/imports', express.json({ limit: '6mb', strict: true }));
  app.use(express.json({ limit: '100kb', strict: true }));
  app.use(cookieParser());
  app.use(rejectDangerousPayloads);

  app.use('/v1', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use('/v1', v1);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
