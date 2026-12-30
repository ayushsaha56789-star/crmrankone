import { Router } from 'express';
import { listLayoutParamsSchema, listLayoutUpdateSchema } from '@rankone/shared';
import { endpoint } from '../../middleware/endpoint.js';
import * as layouts from './listLayouts.service.js';

// Each person's own columns. Access needs view permission on the list; the service checks it.
export const listLayoutsRouter = Router();

listLayoutsRouter.get(
  '/:resource',
  endpoint({ params: listLayoutParamsSchema }, ({ auth, params }) =>
    layouts.getLayout(auth, params.resource),
  ),
);

listLayoutsRouter.put(
  '/:resource',
  endpoint({ params: listLayoutParamsSchema, body: listLayoutUpdateSchema }, ({ auth, params, body }) =>
    layouts.saveLayout(auth, params.resource, body),
  ),
);

listLayoutsRouter.delete(
  '/:resource',
  endpoint({ params: listLayoutParamsSchema }, ({ auth, params }) =>
    layouts.resetLayout(auth, params.resource),
  ),
);
