import { z } from 'zod';
import { LEAD_SORT_FIELDS, LEAD_SOURCES } from '../leads.js';
import {
  csvList,
  emailSchema,
  noAngleBrackets,
  objectIdSchema,
  optionalHttpUrl,
  optionalText,
  paginationQuerySchema,
  tagSchema,
  tagsSchema,
} from './common.js';
import { cfFilterParam, customFieldsInputSchema, listSortBySchema } from './customFields.js';

const statusKey = z
  .string()
  .trim()
  .min(1)
  .max(32)
  .regex(/^[a-z0-9_]+$/, 'Invalid status');

const leadFields = {
  firstName: z
    .string()
    .trim()
    .min(1, 'First name is required')
    .max(60)
    .refine(noAngleBrackets, 'Contains invalid characters'),
  lastName: optionalText(60),
  email: z
    .union([z.literal(''), emailSchema])
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional(),
  phone: optionalText(32),
  title: optionalText(100),
  companyName: optionalText(120),
  /** Links the lead to a company record; the server then keeps companyName in sync with it. */
  companyId: objectIdSchema.nullable().optional(),
  website: optionalHttpUrl,
  linkedinUrl: optionalHttpUrl,
  status: statusKey.optional(),
  source: z.enum(LEAD_SOURCES).optional(),
  tags: tagsSchema.optional(),
  ownerId: objectIdSchema.nullable().optional(),
  value: z.coerce.number().min(0).max(1_000_000_000_000).nullable().optional(),
  city: optionalText(80),
  country: optionalText(80),
  description: optionalText(5000),
  /** Values for the workspace's custom fields, keyed by field key. */
  customFields: customFieldsInputSchema.optional(),
};

export const leadCreateSchema = z.strictObject(leadFields);

export const leadUpdateSchema = z
  .strictObject({ ...leadFields, firstName: leadFields.firstName.optional() })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

const sortBySchema = listSortBySchema(LEAD_SORT_FIELDS);

const isoDate = z.iso.date().or(z.iso.datetime());

export const leadListQuerySchema = paginationQuerySchema.extend({
  sortBy: sortBySchema,
  q: z.string().trim().max(100).optional(),
  status: csvList(statusKey).optional(),
  source: csvList(z.enum(LEAD_SOURCES)).optional(),
  ownerId: csvList(z.union([objectIdSchema, z.literal('unassigned')])).optional(),
  tag: csvList(tagSchema).optional(),
  companyId: csvList(objectIdSchema).optional(),
  createdFrom: isoDate.optional(),
  createdTo: isoDate.optional(),
  cf: cfFilterParam.optional(),
});

export const leadBoardQuerySchema = z.strictObject({
  q: z.string().trim().max(100).optional(),
  ownerId: csvList(z.union([objectIdSchema, z.literal('unassigned')])).optional(),
  source: csvList(z.enum(LEAD_SOURCES)).optional(),
  tag: csvList(tagSchema).optional(),
  cf: cfFilterParam.optional(),
  perColumn: z.coerce.number().int().min(1).max(200).default(50),
});

/** Move a card on the board: drop it into `status`, between `afterId` (above) and `beforeId` (below). */
export const leadMoveSchema = z.strictObject({
  status: statusKey,
  afterId: objectIdSchema.nullable().optional(),
  beforeId: objectIdSchema.nullable().optional(),
});

const bulkIds = z
  .array(objectIdSchema)
  .min(1, 'Select at least one lead')
  .max(500, 'Select at most 500 leads');

export const leadBulkSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('delete'), ids: bulkIds }),
  z.strictObject({ action: z.literal('assign'), ids: bulkIds, ownerId: objectIdSchema.nullable() }),
  z.strictObject({ action: z.literal('status'), ids: bulkIds, status: statusKey }),
  z.strictObject({ action: z.literal('addTags'), ids: bulkIds, tags: tagsSchema }),
  z.strictObject({ action: z.literal('removeTags'), ids: bulkIds, tags: tagsSchema }),
]);

export type LeadCreateInput = z.input<typeof leadCreateSchema>;
export type LeadUpdateInput = z.input<typeof leadUpdateSchema>;
export type LeadListQuery = z.input<typeof leadListQuerySchema>;
export type LeadMoveInput = z.input<typeof leadMoveSchema>;
export type LeadBulkInput = z.input<typeof leadBulkSchema>;
