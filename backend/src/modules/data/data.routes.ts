import { Router } from 'express';
import { exportResourceParamsSchema, importRequestSchema, importResourceParamsSchema } from '@rankone/shared';
import { endpoint } from '../../middleware/endpoint.js';
import { rateLimit } from '../../middleware/rateLimit.js';
import { exportCsv } from './export.service.js';
import { runImport } from './import.service.js';

const byUser = (req: { auth?: { userId: string } }) => req.auth?.userId;

/** Mounted at /imports. Its JSON body limit (6 MB) is raised in app.ts. */
export const importsRouter = Router();

importsRouter.post(
  '/:resource',
  rateLimit({ name: 'import', windowSeconds: 60 * 60, max: 60, key: byUser }),
  endpoint({ params: importResourceParamsSchema, body: importRequestSchema }, ({ auth, params, body, req }) =>
    runImport(auth, params.resource, body, req),
  ),
);

/** Mounted at /exports. Streams CSV; filters are the list's own query parameters. */
export const exportsRouter = Router();

exportsRouter.get(
  '/:resource',
  rateLimit({
    name: 'export',
    windowSeconds: 60 * 60,
    max: 10,
    key: byUser,
    message: 'You have exported a lot recently. Please try again later.',
  }),
  endpoint({ params: exportResourceParamsSchema }, ({ auth, params, req, res }) =>
    exportCsv(auth, params.resource, req, res),
  ),
);
