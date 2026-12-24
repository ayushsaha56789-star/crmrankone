import { Router } from 'express';
import { z } from 'zod';
import { paginationQuerySchema } from '@rankone/shared';
import { requirePermission } from '../../middleware/auth.js';
import { endpoint } from '../../middleware/endpoint.js';
import { listAuditLogs } from './audit.service.js';

const querySchema = paginationQuerySchema.extend({
  action: z
    .string()
    .regex(/^[a-z_.]{1,64}$/)
    .optional(),
});

export const auditRouter = Router();

auditRouter.get(
  '/',
  requirePermission('audit:view'),
  endpoint({ query: querySchema }, ({ auth, query }) => listAuditLogs(auth.orgId, query)),
);
