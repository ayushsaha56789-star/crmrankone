import { Router } from 'express';
import { z } from 'zod';
import {
  contactCreateSchema,
  contactListQuerySchema,
  contactUpdateSchema,
  objectIdSchema,
} from '@rankone/shared';
import { requirePermission } from '../../middleware/auth.js';
import { endpoint } from '../../middleware/endpoint.js';
import * as contacts from './contacts.service.js';

const idParams = z.strictObject({ id: objectIdSchema });

export const contactsRouter = Router();

contactsRouter.get(
  '/',
  requirePermission('contacts:view'),
  endpoint({ query: contactListQuerySchema }, ({ auth, query }) => contacts.listContacts(auth, query)),
);

contactsRouter.get(
  '/tags',
  requirePermission('contacts:view'),
  endpoint({}, ({ auth }) => contacts.listContactTags(auth)),
);

contactsRouter.post(
  '/',
  requirePermission('contacts:manage'),
  endpoint({ body: contactCreateSchema }, async ({ auth, body, res }) => {
    res.status(201);
    return contacts.createContact(auth, body);
  }),
);

contactsRouter.get(
  '/:id',
  requirePermission('contacts:view'),
  endpoint({ params: idParams }, ({ auth, params }) => contacts.getContact(auth, params.id)),
);

contactsRouter.get(
  '/:id/activity',
  requirePermission('contacts:view'),
  endpoint({ params: idParams }, ({ auth, params }) => contacts.contactActivity(auth, params.id)),
);

contactsRouter.patch(
  '/:id',
  requirePermission('contacts:manage'),
  endpoint({ params: idParams, body: contactUpdateSchema }, ({ auth, params, body }) =>
    contacts.updateContact(auth, params.id, body),
  ),
);

contactsRouter.delete(
  '/:id',
  requirePermission('contacts:manage'),
  endpoint({ params: idParams }, ({ auth, params }) => contacts.deleteContact(auth, params.id)),
);
