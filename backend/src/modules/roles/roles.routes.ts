import { Router } from 'express';
import { z } from 'zod';
import { objectIdSchema, roleInputSchema, roleUpdateSchema } from '@rankone/shared';
import { requirePermission } from '../../middleware/auth.js';
import { endpoint } from '../../middleware/endpoint.js';
import * as roles from './roles.service.js';

const idParams = z.strictObject({ id: objectIdSchema });

export const rolesRouter = Router();

rolesRouter.get(
  '/',
  requirePermission('members:view'),
  endpoint({}, () => roles.listRoles()),
);

rolesRouter.post(
  '/',
  requirePermission('roles:manage'),
  endpoint({ body: roleInputSchema }, async ({ auth, body, req, res }) => {
    res.status(201);
    return roles.createRole(auth, body, req);
  }),
);

rolesRouter.patch(
  '/:id',
  requirePermission('roles:manage'),
  endpoint({ params: idParams, body: roleUpdateSchema }, ({ auth, params, body, req }) =>
    roles.updateRole(auth, params.id, body, req),
  ),
);

rolesRouter.delete(
  '/:id',
  requirePermission('roles:manage'),
  endpoint({ params: idParams }, ({ auth, params, req }) => roles.deleteRole(auth, params.id, req)),
);
