import { Router } from 'express';
import type { HealthResponse } from '@rankone/shared';
import { isDatabaseUp } from '../../db/connect.js';
import { cache } from '../../lib/cache.js';

const version = process.env.APP_VERSION ?? 'dev';

export const healthRouter = Router();

/** Liveness: the process is up. */
healthRouter.get('/', (_req, res) => {
  const body: HealthResponse = { status: 'ok', uptime: Math.round(process.uptime()), version };
  res.json(body);
});

/** Readiness: dependencies are reachable. Load balancers should route on this. */
healthRouter.get('/ready', async (_req, res) => {
  const checks: Record<string, 'up' | 'down'> = {
    database: isDatabaseUp() ? 'up' : 'down',
    cache: (await cache().ping()) ? 'up' : 'down',
  };
  const ok = Object.values(checks).every((c) => c === 'up');
  const body: HealthResponse = {
    status: ok ? 'ok' : 'degraded',
    uptime: Math.round(process.uptime()),
    version,
    checks,
  };
  res.status(ok ? 200 : 503).json(body);
});
