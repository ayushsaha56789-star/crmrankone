import { Router } from 'express';
import { z } from 'zod';
import {
  customFieldCreateSchema,
  customFieldListQuerySchema,
  customFieldReorderSchema,
  customFieldUpdateSchema,
  objectIdSchema,
} from '@rankone/shared';
import { requirePermission } from '../../middleware/auth.js';
import { endpoint } from '../../middleware/endpoint.js';
import * as fields from './customFields.service.js';

const idParams = z.strictObject({ id: objectIdSchema });

export const customFieldsRouter = Router();

// Definitions aren't sensitive: every member needs them to render forms and lists.
customFieldsRouter.get(
  '/',
  endpoint({ query: customFieldListQuerySchema }, ({ auth, query }) =>
    fields.listCustomFields(auth, query.resource),
  ),
);

customFieldsRouter.post(
  '/',
  requirePermission('settings:manage'),
  endpoint({ body: customFieldCreateSchema }, async ({ auth, body, req, res }) => {
    res.status(201);
    return fields.createCustomField(auth, body, req);
  }),
);

// Before /:id so "order" isn't read as an id.
customFieldsRouter.put(
  '/order',
  requirePermission('settings:manage'),
  endpoint({ body: customFieldReorderSchema }, ({ auth, body }) => fields.reorderCustomFields(auth, body)),
);

customFieldsRouter.get(
  '/:id/usage',
  requirePermission('settings:manage'),
  endpoint({ params: idParams }, ({ params }) => fields.customFieldUsage(params.id)),
);

customFieldsRouter.patch(
  '/:id',
  requirePermission('settings:manage'),
  endpoint({ params: idParams, body: customFieldUpdateSchema }, ({ auth, params, body, req }) =>
    fields.updateCustomField(auth, params.id, body, req),
  ),
);

customFieldsRouter.delete(
  '/:id',
  requirePermission('settings:manage'),
  endpoint({ params: idParams }, ({ auth, params, req }) => fields.deleteCustomField(auth, params.id, req)),
);
