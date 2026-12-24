import { Router } from 'express';
import { z } from 'zod';
import {
  companyCreateSchema,
  companyListQuerySchema,
  companyUpdateSchema,
  objectIdSchema,
} from '@rankone/shared';
import { requirePermission } from '../../middleware/auth.js';
import { endpoint } from '../../middleware/endpoint.js';
import * as companies from './companies.service.js';

const idParams = z.strictObject({ id: objectIdSchema });

export const companiesRouter = Router();

companiesRouter.get(
  '/',
  requirePermission('companies:view'),
  endpoint({ query: companyListQuerySchema }, ({ auth, query }) => companies.listCompanies(auth, query)),
);

companiesRouter.get(
  '/industries',
  requirePermission('companies:view'),
  endpoint({}, ({ auth }) => companies.listIndustries(auth)),
);

companiesRouter.post(
  '/',
  requirePermission('companies:manage'),
  endpoint({ body: companyCreateSchema }, async ({ auth, body, res }) => {
    res.status(201);
    return companies.createCompany(auth, body);
  }),
);

companiesRouter.get(
  '/:id',
  requirePermission('companies:view'),
  endpoint({ params: idParams }, ({ auth, params }) => companies.getCompany(auth, params.id)),
);

companiesRouter.get(
  '/:id/activity',
  requirePermission('companies:view'),
  endpoint({ params: idParams }, ({ auth, params }) => companies.companyActivity(auth, params.id)),
);

companiesRouter.patch(
  '/:id',
  requirePermission('companies:manage'),
  endpoint({ params: idParams, body: companyUpdateSchema }, ({ auth, params, body }) =>
    companies.updateCompany(auth, params.id, body),
  ),
);

companiesRouter.delete(
  '/:id',
  requirePermission('companies:manage'),
  endpoint({ params: idParams }, ({ auth, params }) => companies.deleteCompany(auth, params.id)),
);
