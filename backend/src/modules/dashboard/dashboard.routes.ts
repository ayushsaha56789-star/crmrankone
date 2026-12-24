import { Router } from 'express';
import { requirePermission } from '../../middleware/auth.js';
import { endpoint } from '../../middleware/endpoint.js';
import { dashboardSummary } from './dashboard.service.js';

export const dashboardRouter = Router();

dashboardRouter.get(
  '/summary',
  requirePermission('leads:view'),
  endpoint({}, ({ auth }) => dashboardSummary(auth)),
);
