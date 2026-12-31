import { z } from 'zod';
import {
  DATA_RESOURCES,
  IMPORT_DUPLICATE_MODES,
  IMPORT_MAX_ROWS,
  IMPORT_RESOURCES,
  SEARCH_TYPES,
} from '../data.js';
import { csvList, noAngleBrackets, objectIdSchema, tagsSchema } from './common.js';

// ── Saved views ────────────────────────────────────────────────────────────

const viewName = z
  .string()
  .trim()
  .min(1, 'Name the view')
  .max(60, 'Use at most 60 characters')
  .refine(noAngleBrackets, 'Contains invalid characters');

/**
 * The list page's URL query string, without the page number, e.g.
 * "status=new,contacted&sortBy=value:desc". The API checks it against the
 * list's filter schema.
 */
const viewQuery = z
  .string()
  .trim()
  .max(2000, 'This view has too many filters')
  .transform((v) => v.replace(/^\?/, ''));

export const savedViewListQuerySchema = z.strictObject({ resource: z.enum(DATA_RESOURCES) });

export const savedViewCreateSchema = z.strictObject({
  resource: z.enum(DATA_RESOURCES),
  name: viewName,
  query: viewQuery,
  /** Shared views show up for everyone in the workspace (each person still sees only their records). */
  shared: z.boolean().default(false),
});

export const savedViewUpdateSchema = z
  .strictObject({
    name: viewName.optional(),
    query: viewQuery.optional(),
    shared: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

// ── Import ─────────────────────────────────────────────────────────────────

export const importResourceParamsSchema = z.strictObject({ resource: z.enum(IMPORT_RESOURCES) });

/** Every list can be exported, including deals (which can't be imported yet). */
export const exportResourceParamsSchema = z.strictObject({ resource: z.enum(DATA_RESOURCES) });

/**
 * Rows are already mapped to field keys by the web app ({ firstName, email, … }).
 * Values are raw strings: the API parses numbers, tags, statuses and sizes.
 * `dryRun` (the default) validates everything and reports what would happen.
 */
export const importRequestSchema = z.strictObject({
  rows: z
    .array(z.record(z.string().max(40), z.string().max(5000, 'A cell is too long')))
    .min(1, 'The file has no rows')
    .max(IMPORT_MAX_ROWS, `Import at most ${IMPORT_MAX_ROWS.toLocaleString('en-US')} rows at a time`),
  /** What to do with rows that match an existing record. */
  duplicates: z.enum(IMPORT_DUPLICATE_MODES).default('skip'),
  /** Owner for every created record (default: the importer). */
  ownerId: objectIdSchema.nullable().optional(),
  /** Tags added to every imported record. */
  tags: tagsSchema.optional(),
  dryRun: z.boolean().default(true),
});

// ── Search ─────────────────────────────────────────────────────────────────

export const searchQuerySchema = z.object({
  q: z.string().trim().min(2, 'Type at least 2 characters').max(100),
  types: csvList(z.enum(SEARCH_TYPES)).optional(),
  /** Hits per type. */
  limit: z.coerce.number().int().min(1).max(10).default(5),
});

export type SavedViewCreateInput = z.input<typeof savedViewCreateSchema>;
export type SavedViewUpdateInput = z.input<typeof savedViewUpdateSchema>;
export type ImportRequestInput = z.input<typeof importRequestSchema>;
export type SearchQuery = z.input<typeof searchQuerySchema>;
