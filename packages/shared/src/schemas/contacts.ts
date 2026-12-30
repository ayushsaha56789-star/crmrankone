import { z } from 'zod';
import { CONTACT_SORT_FIELDS } from '../contacts.js';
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

const contactFields = {
  firstName: z
    .string()
    .trim()
    .min(1, 'First name is required')
    .max(60, 'Use at most 60 characters')
    .refine(noAngleBrackets, 'Contains invalid characters'),
  lastName: optionalText(60),
  /** Unique inside a workspace when set. */
  email: z
    .union([z.literal(''), emailSchema])
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional(),
  phone: optionalText(32),
  mobile: optionalText(32),
  jobTitle: optionalText(100),
  department: optionalText(80),
  linkedinUrl: optionalHttpUrl,
  /** The company they work at. Must be a company the caller can see. */
  companyId: objectIdSchema.nullable().optional(),
  city: optionalText(80),
  country: optionalText(80),
  description: optionalText(5000),
  tags: tagsSchema.optional(),
  ownerId: objectIdSchema.nullable().optional(),
  /** Values for the workspace's custom fields, keyed by field key. */
  customFields: customFieldsInputSchema.optional(),
};

export const contactCreateSchema = z.strictObject(contactFields);

export const contactUpdateSchema = z
  .strictObject({ ...contactFields, firstName: contactFields.firstName.optional() })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

export const contactListQuerySchema = paginationQuerySchema.extend({
  sortBy: listSortBySchema(CONTACT_SORT_FIELDS),
  q: z.string().trim().max(100).optional(),
  /** Company ids, or `none` for contacts without a company. */
  companyId: csvList(z.union([objectIdSchema, z.literal('none')])).optional(),
  ownerId: csvList(z.union([objectIdSchema, z.literal('unassigned')])).optional(),
  tag: csvList(tagSchema).optional(),
  cf: cfFilterParam.optional(),
});

export type ContactCreateInput = z.input<typeof contactCreateSchema>;
export type ContactUpdateInput = z.input<typeof contactUpdateSchema>;
export type ContactListQuery = z.input<typeof contactListQuerySchema>;
