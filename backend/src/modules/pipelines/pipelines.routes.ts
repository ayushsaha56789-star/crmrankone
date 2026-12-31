import { Router } from 'express';
import { z } from 'zod';
import { objectIdSchema, pipelineCreateSchema, pipelineUpdateSchema } from '@rankone/shared';
import { requirePermission } from '../../middleware/auth.js';
import { endpoint } from '../../middleware/endpoint.js';
import * as pipelines from './pipelines.service.js';

const idParams = z.strictObject({ id: objectIdSchema });

export const pipelinesRouter = Router();

// Anyone who sees deals sees the pipelines they sit in. Changing them is workspace admin.
pipelinesRouter.get(
  '/',
  requirePermission('deals:view'),
  endpoint({}, () => pipelines.listPipelines()),
);

pipelinesRouter.post(
  '/',
  requirePermission('settings:manage'),
  endpoint({ body: pipelineCreateSchema }, async ({ auth, body, req, res }) => {
    res.status(201);
    return pipelines.createPipeline(auth, body, req);
  }),
);

pipelinesRouter.patch(
  '/:id',
  requirePermission('settings:manage'),
  endpoint({ params: idParams, body: pipelineUpdateSchema }, ({ auth, params, body, req }) =>
    pipelines.updatePipeline(auth, params.id, body, req),
  ),
);

pipelinesRouter.delete(
  '/:id',
  requirePermission('settings:manage'),
  endpoint({ params: idParams }, ({ auth, params, req }) => pipelines.deletePipeline(auth, params.id, req)),
);
