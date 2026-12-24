import { z } from 'zod';
import { NOTE_MAX_HTML_LENGTH } from '../notes.js';
import { RELATED_TYPES } from '../tasks.js';
import { objectIdSchema, paginationQuerySchema } from './common.js';

/** Rough "has visible text" check; the server repeats it after sanitising. */
const hasText = (html: string) =>
  html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ')
    .trim().length > 0;

const noteBody = z
  .string()
  .max(NOTE_MAX_HTML_LENGTH, 'This note is too long')
  .refine(hasText, 'Write something first');

export const noteCreateSchema = z.strictObject({
  parentType: z.enum(RELATED_TYPES),
  parentId: objectIdSchema,
  /** Rich text as HTML. Sanitised on the server against NOTE_ALLOWED_TAGS. */
  body: noteBody,
  pinned: z.boolean().optional(),
});

export const noteUpdateSchema = z
  .strictObject({
    body: noteBody.optional(),
    pinned: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

export const noteListQuerySchema = paginationQuerySchema.extend({
  parentType: z.enum(RELATED_TYPES),
  parentId: objectIdSchema,
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type NoteCreateInput = z.input<typeof noteCreateSchema>;
export type NoteUpdateInput = z.input<typeof noteUpdateSchema>;
export type NoteListQuery = z.input<typeof noteListQuerySchema>;
