import { Router } from 'express';
import { z } from 'zod';
import {
  dealBoardQuerySchema,
  dealBulkSchema,
  dealCreateSchema,
  dealListQuerySchema,
  dealMoveSchema,
  dealUpdateSchema,
  objectIdSchema,
} from '@rankone/shared';
import { requirePermission } from '../../middleware/auth.js';
import { endpoint } from '../../middleware/endpoint.js';
import * as deals from './deals.service.js';

const idParams = z.strictObject({ id: objectIdSchema });

export const dealsRouter = Router();

dealsRouter.get(
  '/',
  requirePermission('deals:view'),
  endpoint({ query: dealListQuerySchema }, ({ auth, query }) => deals.listDeals(auth, query)),
);

dealsRouter.get(
  '/board',
  requirePermission('deals:view'),
  endpoint({ query: dealBoardQuerySchema }, ({ auth, query }) => deals.boardDeals(auth, query)),
);

dealsRouter.get(
  '/tags',
  requirePermission('deals:view'),
  endpoint({}, ({ auth }) => deals.listDealTags(auth)),
);

dealsRouter.post(
  '/',
  requirePermission('deals:manage'),
  endpoint({ body: dealCreateSchema }, async ({ auth, body, res }) => {
    res.status(201);
    return deals.createDeal(auth, body);
  }),
);

dealsRouter.post(
  '/bulk',
  requirePermission('deals:manage'),
  endpoint({ body: dealBulkSchema }, ({ auth, body }) => deals.bulkDeals(auth, body)),
);

dealsRouter.get(
  '/:id',
  requirePermission('deals:view'),
  endpoint({ params: idParams }, ({ auth, params }) => deals.getDeal(auth, params.id)),
);

dealsRouter.get(
  '/:id/activity',
  requirePermission('deals:view'),
  endpoint({ params: idParams }, ({ auth, params }) => deals.dealActivity(auth, params.id)),
);

dealsRouter.patch(
  '/:id',
  requirePermission('deals:manage'),
  endpoint({ params: idParams, body: dealUpdateSchema }, ({ auth, params, body }) =>
    deals.updateDeal(auth, params.id, body),
  ),
);

dealsRouter.patch(
  '/:id/move',
  requirePermission('deals:manage'),
  endpoint({ params: idParams, body: dealMoveSchema }, ({ auth, params, body }) =>
    deals.moveDeal(auth, params.id, body),
  ),
);

dealsRouter.delete(
  '/:id',
  requirePermission('deals:manage'),
  endpoint({ params: idParams }, ({ auth, params }) => deals.deleteDeal(auth, params.id)),
);
