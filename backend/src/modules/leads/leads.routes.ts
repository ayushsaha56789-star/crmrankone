import { Router } from 'express';
import { z } from 'zod';
import {
  leadBoardQuerySchema,
  leadBulkSchema,
  leadConvertSchema,
  leadCreateSchema,
  leadListQuerySchema,
  leadMoveSchema,
  leadUpdateSchema,
  objectIdSchema,
} from '@rankone/shared';
import { requirePermission } from '../../middleware/auth.js';
import { endpoint } from '../../middleware/endpoint.js';
import { convertLead } from '../deals/convert.service.js';
import * as leads from './leads.service.js';

const idParams = z.strictObject({ id: objectIdSchema });

export const leadsRouter = Router();

leadsRouter.get(
  '/',
  requirePermission('leads:view'),
  endpoint({ query: leadListQuerySchema }, ({ auth, query }) => leads.listLeads(auth, query)),
);

leadsRouter.get(
  '/board',
  requirePermission('leads:view'),
  endpoint({ query: leadBoardQuerySchema }, ({ auth, query }) => leads.boardLeads(auth, query)),
);

leadsRouter.get(
  '/tags',
  requirePermission('leads:view'),
  endpoint({}, ({ auth }) => leads.listTags(auth)),
);

leadsRouter.post(
  '/',
  requirePermission('leads:create'),
  endpoint({ body: leadCreateSchema }, async ({ auth, body, res }) => {
    res.status(201);
    return leads.createLead(auth, body);
  }),
);

// Per-action permission (update vs delete) is checked in the service.
leadsRouter.post(
  '/bulk',
  endpoint({ body: leadBulkSchema }, ({ auth, body }) => leads.bulkLeads(auth, body)),
);

leadsRouter.get(
  '/:id',
  requirePermission('leads:view'),
  endpoint({ params: idParams }, ({ auth, params }) => leads.getLead(auth, params.id)),
);

leadsRouter.get(
  '/:id/activity',
  requirePermission('leads:view'),
  endpoint({ params: idParams }, ({ auth, params }) => leads.leadActivity(auth, params.id)),
);

leadsRouter.patch(
  '/:id',
  requirePermission('leads:update'),
  endpoint({ params: idParams, body: leadUpdateSchema }, ({ auth, params, body }) =>
    leads.updateLead(auth, params.id, body),
  ),
);

leadsRouter.patch(
  '/:id/move',
  requirePermission('leads:update'),
  endpoint({ params: idParams, body: leadMoveSchema }, ({ auth, params, body }) =>
    leads.moveLead(auth, params.id, body),
  ),
);

// Creating the company or contact too needs companies:manage / contacts:manage (checked in the service).
leadsRouter.post(
  '/:id/convert',
  requirePermission('leads:update', 'deals:manage'),
  endpoint({ params: idParams, body: leadConvertSchema }, async ({ auth, params, body, res }) => {
    res.status(201);
    return convertLead(auth, params.id, body);
  }),
);

leadsRouter.delete(
  '/:id',
  requirePermission('leads:delete'),
  endpoint({ params: idParams }, ({ auth, params }) => leads.deleteLead(auth, params.id)),
);
