import { Router } from 'express';
import { z } from 'zod';
import { noteCreateSchema, noteListQuerySchema, noteUpdateSchema, objectIdSchema } from '@rankone/shared';
import { endpoint } from '../../middleware/endpoint.js';
import * as notes from './notes.service.js';

const idParams = z.strictObject({ id: objectIdSchema });

// Permissions depend on the parent record (lead or company), so the service checks them.
export const notesRouter = Router();

notesRouter.get(
  '/',
  endpoint({ query: noteListQuerySchema }, ({ auth, query }) => notes.listNotes(auth, query)),
);

notesRouter.post(
  '/',
  endpoint({ body: noteCreateSchema }, async ({ auth, body, res }) => {
    res.status(201);
    return notes.createNote(auth, body);
  }),
);

notesRouter.patch(
  '/:id',
  endpoint({ params: idParams, body: noteUpdateSchema }, ({ auth, params, body }) =>
    notes.updateNote(auth, params.id, body),
  ),
);

notesRouter.delete(
  '/:id',
  endpoint({ params: idParams }, ({ auth, params }) => notes.deleteNote(auth, params.id)),
);
