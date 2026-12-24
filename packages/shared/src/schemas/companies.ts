import { z } from 'zod';
import { COMPANY_SIZES, COMPANY_SORT_FIELDS } from '../companies.js';
import {
  csvList,
  noAngleBrackets,
  objectIdSchema,
  optionalDomain,
  optionalHttpUrl,
  optionalText,
  paginationQuerySchema,
  tagSchema,
  tagsSchema,
} from './common.js';

const companyFields = {
  name: z
    .string()
    .trim()
    .min(1, 'Company name is required')
    .max(120, 'Use at most 120 characters')
    .refine(noAngleBrackets, 'Contains invalid characters'),
  /** Filled from the website when left empty. Unique inside a workspace. */
  domain: optionalDomain,
  website: optionalHttpUrl,
  linkedinUrl: optionalHttpUrl,
  industry: optionalText(80),
  size: z.enum(COMPANY_SIZES).nullable().optional(),
  annualRevenue: z.coerce.number().min(0).max(10_000_000_000_000).nullable().optional(),
  phone: optionalText(32),
  address: optionalText(200),
  city: optionalText(80),
  country: optionalText(80),
  description: optionalText(5000),
  tags: tagsSchema.optional(),
  ownerId: objectIdSchema.nullable().optional(),
};

export const companyCreateSchema = z.strictObject(companyFields);

export const companyUpdateSchema = z
  .strictObject({ ...companyFields, name: companyFields.name.optional() })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

export const companyListQuerySchema = paginationQuerySchema.extend({
  sortBy: z
    .string()
    .regex(new RegExp(`^(${COMPANY_SORT_FIELDS.join('|')}):(asc|desc)$`), 'Invalid sort')
    .default('createdAt:desc'),
  q: z.string().trim().max(100).optional(),
  industry: csvList(z.string().trim().min(1).max(80)).optional(),
  size: csvList(z.enum(COMPANY_SIZES)).optional(),
  ownerId: csvList(z.union([objectIdSchema, z.literal('unassigned')])).optional(),
  tag: csvList(tagSchema).optional(),
});

export type CompanyCreateInput = z.input<typeof companyCreateSchema>;
export type CompanyUpdateInput = z.input<typeof companyUpdateSchema>;
export type CompanyListQuery = z.input<typeof companyListQuerySchema>;
