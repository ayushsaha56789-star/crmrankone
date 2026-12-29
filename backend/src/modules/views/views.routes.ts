import { Router } from 'express';
import { z } from 'zod';
import {
  objectIdSchema,
  savedViewCreateSchema,
  savedViewListQuerySchema,
  savedViewUpdateSchema,
} from '@rankone/shared';
import { endpoint } from '../../middleware/endpoint.js';
import * as views from './views.service.js';

const idParams = z.strictObject({ id: objectIdSchema });

// Access depends on the list (leads, companies, contacts); the service checks it.
export const viewsRouter = Router();

viewsRouter.get(
  '/',
  endpoint({ query: savedViewListQuerySchema }, ({ auth, query }) => views.listViews(auth, query.resource)),
);

viewsRouter.post(
  '/',
  endpoint({ body: savedViewCreateSchema }, async ({ auth, body, res }) => {
    res.status(201);
    return views.createView(auth, body);
  }),
);

viewsRouter.patch(
  '/:id',
  endpoint({ params: idParams, body: savedViewUpdateSchema }, ({ auth, params, body }) =>
    views.updateView(auth, params.id, body),
  ),
);

viewsRouter.delete(
  '/:id',
  endpoint({ params: idParams }, ({ auth, params }) => views.deleteView(auth, params.id)),
);
