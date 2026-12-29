import { z } from 'zod';
import { FILE_NAME_MAX_LENGTH } from '../files.js';
import { RELATED_TYPES } from '../tasks.js';
import { objectIdSchema, paginationQuerySchema } from './common.js';

/**
 * Upload: `POST /files?parentType=lead&parentId=…` with a multipart body holding
 * one part named `file`. The parent is in the query string so the API can check
 * access before it reads a single byte of the upload.
 */
export const fileParentQuerySchema = z.strictObject({
  parentType: z.enum(RELATED_TYPES),
  parentId: objectIdSchema,
});

export const fileListQuerySchema = paginationQuerySchema.extend({
  parentType: z.enum(RELATED_TYPES),
  parentId: objectIdSchema,
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

/** Path separators, control and bidi-override characters (used to disguise extensions). */
// eslint-disable-next-line no-control-regex
const UNSAFE_NAME_CHARS = /[\\/\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/;

/** Rename: the new name WITHOUT its extension. The file keeps its type. */
export const fileUpdateSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .min(1, 'Give the file a name')
    .max(FILE_NAME_MAX_LENGTH - 10, 'Use a shorter name')
    .refine((v) => !UNSAFE_NAME_CHARS.test(v), 'Remove slashes and special characters')
    .refine((v) => !/^\.+$/.test(v), 'Give the file a name'),
});

export const fileUrlQuerySchema = z.strictObject({
  /** `inline` is only allowed for images and PDFs. */
  disposition: z.enum(['attachment', 'inline']).default('attachment'),
});

export type FileParentQuery = z.input<typeof fileParentQuerySchema>;
export type FileListQuery = z.input<typeof fileListQuerySchema>;
export type FileUpdateInput = z.input<typeof fileUpdateSchema>;
