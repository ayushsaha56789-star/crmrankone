import { Router } from 'express';
import { z } from 'zod';
import {
  inviteMemberSchema,
  memberListQuerySchema,
  objectIdSchema,
  updateMemberSchema,
  updateProfileSchema,
} from '@rankone/shared';
import { requirePermission, requireVerifiedEmail } from '../../middleware/auth.js';
import { endpoint } from '../../middleware/endpoint.js';
import * as users from './users.service.js';

const idParams = z.strictObject({ id: objectIdSchema });

export const usersRouter = Router();

usersRouter.get(
  '/',
  requirePermission('members:view'),
  endpoint({ query: memberListQuerySchema }, ({ query }) => users.listMembers(query)),
);

usersRouter.patch(
  '/me',
  endpoint({ body: updateProfileSchema }, ({ auth, body }) => users.updateProfile(auth, body)),
);

usersRouter.get(
  '/invites',
  requirePermission('members:manage'),
  endpoint({}, () => users.listInvites()),
);

usersRouter.post(
  '/invites',
  requirePermission('members:manage'),
  requireVerifiedEmail,
  endpoint({ body: inviteMemberSchema }, async ({ auth, body, req, res }) => {
    res.status(201);
    return users.createInvite(auth, body, req);
  }),
);

usersRouter.post(
  '/invites/:id/resend',
  requirePermission('members:manage'),
  requireVerifiedEmail,
  endpoint({ params: idParams }, ({ auth, params, req }) => users.resendInvite(auth, params.id, req)),
);

usersRouter.delete(
  '/invites/:id',
  requirePermission('members:manage'),
  endpoint({ params: idParams }, ({ auth, params, req }) => users.revokeInvite(auth, params.id, req)),
);

usersRouter.patch(
  '/:id',
  requirePermission('members:manage'),
  endpoint({ params: idParams, body: updateMemberSchema }, ({ auth, params, body, req }) =>
    users.updateMember(auth, params.id, body, req),
  ),
);
