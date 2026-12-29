import { Router } from 'express';
import { z } from 'zod';
import {
  fileListQuerySchema,
  fileParentQuerySchema,
  fileUpdateSchema,
  fileUrlQuerySchema,
  objectIdSchema,
} from '@rankone/shared';
import { endpoint } from '../../middleware/endpoint.js';
import { rateLimit } from '../../middleware/rateLimit.js';
import * as files from './files.service.js';

const idParams = z.strictObject({ id: objectIdSchema });

const uploadLimit = rateLimit({
  name: 'file-upload',
  windowSeconds: 15 * 60,
  max: 60,
  key: (req) => req.auth?.userId,
  message: 'You are uploading a lot of files. Please wait a few minutes.',
});

// Permissions depend on the parent record (lead, company or contact), so the service checks them.
export const filesRouter = Router();

filesRouter.get(
  '/',
  endpoint({ query: fileListQuerySchema }, ({ auth, query }) => files.listFiles(auth, query)),
);

filesRouter.get(
  '/usage',
  endpoint({}, ({ auth }) => files.storageUsage(auth)),
);

filesRouter.post(
  '/',
  uploadLimit,
  endpoint({ query: fileParentQuerySchema }, async ({ auth, query, req, res }) => {
    try {
      const file = await files.uploadFile(auth, { type: query.parentType, id: query.parentId }, req);
      res.status(201);
      return file;
    } catch (err) {
      // Refused before the body was read: don't make the client keep sending it.
      if (!req.complete) res.setHeader('Connection', 'close');
      throw err;
    }
  }),
);

filesRouter.get(
  '/:id/url',
  endpoint({ params: idParams, query: fileUrlQuerySchema }, ({ auth, params, query }) =>
    files.fileUrl(auth, params.id, query.disposition),
  ),
);

filesRouter.patch(
  '/:id',
  endpoint({ params: idParams, body: fileUpdateSchema }, ({ auth, params, body }) =>
    files.renameFile(auth, params.id, body.name),
  ),
);

filesRouter.delete(
  '/:id',
  endpoint({ params: idParams }, ({ auth, params }) => files.deleteFile(auth, params.id)),
);
