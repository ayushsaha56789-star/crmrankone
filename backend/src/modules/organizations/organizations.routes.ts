import { Router } from 'express';
import { updateOrganizationSchema } from '@rankone/shared';
import { requirePermission } from '../../middleware/auth.js';
import { endpoint } from '../../middleware/endpoint.js';
import * as organizations from './organizations.service.js';

export const organizationRouter = Router();

organizationRouter.get(
  '/',
  endpoint({}, ({ auth }) => organizations.getOrganization(auth.orgId)),
);

organizationRouter.patch(
  '/',
  requirePermission('settings:manage'),
  endpoint({ body: updateOrganizationSchema }, ({ auth, body, req }) =>
    organizations.updateOrganization(auth, body, req),
  ),
);
