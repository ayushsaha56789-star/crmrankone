import { z } from 'zod';
import {
  DEAL_REASON_MAX_LENGTH,
  DEAL_REASONS_MAX,
  DEAL_SORT_FIELDS,
  DEAL_STATUSES,
  PIPELINE_MAX_STAGES,
} from '../deals.js';
import {
  csvList,
  noAngleBrackets,
  objectIdSchema,
  optionalText,
  paginationQuerySchema,
  tagSchema,
  tagsSchema,
} from './common.js';
import { cfFilterParam, customFieldsInputSchema, listSortBySchema } from './customFields.js';

const hexColor = z.string().regex(/^#[0-9a-f]{6}$/i, 'Use a hex colour like #6366f1');

export const stageKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(32)
  .regex(/^[a-z0-9_]+$/, 'Use lowercase letters, digits and _');

/** A calendar date ("2026-03-31"): close dates have no time or time zone. */
export const dateOnlySchema = z.iso.date({ error: 'Enter a date like 2026-03-31' });

const probabilitySchema = z.coerce
  .number({ error: 'Enter a number from 0 to 100' })
  .int('Use a whole number')
  .min(0, 'Use 0 to 100')
  .max(100, 'Use 0 to 100');

// ── Pipelines ──────────────────────────────────────────────────────────────

export const dealStageDefSchema = z.strictObject({
  key: stageKeySchema,
  label: z
    .string()
    .trim()
    .min(1, 'Name the stage')
    .max(40, 'Use at most 40 characters')
    .refine(noAngleBrackets, 'Contains invalid characters'),
  probability: probabilitySchema,
  color: hexColor,
  rotDays: z.coerce.number().int().min(1, 'Use at least 1 day').max(365).nullable(),
});

const stagesSchema = z
  .array(dealStageDefSchema)
  .min(1, 'Keep at least one stage')
  .max(PIPELINE_MAX_STAGES, `Use at most ${PIPELINE_MAX_STAGES} stages`)
  .refine((list) => new Set(list.map((s) => s.key)).size === list.length, 'Stage keys must be unique');

const pipelineName = z
  .string()
  .trim()
  .min(1, 'Name the pipeline')
  .max(60, 'Use at most 60 characters')
  .refine(noAngleBrackets, 'Contains invalid characters');

export const pipelineCreateSchema = z.strictObject({
  name: pipelineName,
  /** Default: the standard stages. */
  stages: stagesSchema.optional(),
});

export const pipelineUpdateSchema = z
  .strictObject({
    name: pipelineName.optional(),
    stages: stagesSchema.optional(),
    /** Only `true`: the default moves to this pipeline. */
    isDefault: z.literal(true).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

// ── Win / loss reasons ─────────────────────────────────────────────────────

const reasonSchema = z
  .string()
  .trim()
  .min(1, 'Write a reason')
  .max(DEAL_REASON_MAX_LENGTH, `Use at most ${DEAL_REASON_MAX_LENGTH} characters`)
  .refine(noAngleBrackets, 'Contains invalid characters');

const reasonListSchema = z
  .array(reasonSchema)
  .max(DEAL_REASONS_MAX, `Use at most ${DEAL_REASONS_MAX} reasons`)
  .refine(
    (list) => new Set(list.map((r) => r.toLowerCase())).size === list.length,
    'Each reason can appear once',
  );

export const dealSettingsSchema = z
  .strictObject({
    lostReasons: reasonListSchema.optional(),
    wonReasons: reasonListSchema.optional(),
    /** Ask for a reason whenever a deal is marked lost. */
    requireLostReason: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

// ── Deals ──────────────────────────────────────────────────────────────────

const dealFields = {
  title: z
    .string()
    .trim()
    .min(1, 'Give the deal a name')
    .max(200, 'Use at most 200 characters')
    .refine(noAngleBrackets, 'Contains invalid characters'),
  value: z.coerce
    .number({ error: 'Enter an amount' })
    .min(0, "Value can't be negative")
    .max(1_000_000_000_000, 'That value is too large'),
  /** Default: the workspace's default pipeline. */
  pipelineId: objectIdSchema.optional(),
  /** Default: the pipeline's first stage. */
  stage: stageKeySchema.optional(),
  /** Overrides the stage's probability. null: use the stage's again. */
  probability: probabilitySchema.nullable().optional(),
  expectedCloseDate: dateOnlySchema.nullable().optional(),
  leadId: objectIdSchema.nullable().optional(),
  companyId: objectIdSchema.nullable().optional(),
  contactId: objectIdSchema.nullable().optional(),
  ownerId: objectIdSchema.nullable().optional(),
  tags: tagsSchema.optional(),
  description: optionalText(5000),
  customFields: customFieldsInputSchema.optional(),
};

export const dealCreateSchema = z.strictObject({
  ...dealFields,
  value: dealFields.value.default(0),
});

/**
 * Winning, losing and reopening also go through here: `status` with the reason
 * (required for losing when the workspace asks for one) and an optional note.
 */
export const dealUpdateSchema = z
  .strictObject({
    ...dealFields,
    title: dealFields.title.optional(),
    value: dealFields.value.optional(),
    status: z.enum(DEAL_STATUSES).optional(),
    lostReason: reasonSchema.nullable().optional(),
    wonReason: reasonSchema.nullable().optional(),
    closeNote: optionalText(1000),
  })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

const isoDate = z.iso.date().or(z.iso.datetime());

export const dealListQuerySchema = paginationQuerySchema.extend({
  sortBy: listSortBySchema(DEAL_SORT_FIELDS),
  q: z.string().trim().max(100).optional(),
  pipelineId: objectIdSchema.optional(),
  stage: csvList(stageKeySchema).optional(),
  status: csvList(z.enum(DEAL_STATUSES)).optional(),
  ownerId: csvList(z.union([objectIdSchema, z.literal('unassigned')])).optional(),
  tag: csvList(tagSchema).optional(),
  companyId: csvList(objectIdSchema).optional(),
  contactId: csvList(objectIdSchema).optional(),
  leadId: csvList(objectIdSchema).optional(),
  /** Expected close date range (inclusive). */
  closeFrom: dateOnlySchema.optional(),
  closeTo: dateOnlySchema.optional(),
  createdFrom: isoDate.optional(),
  createdTo: isoDate.optional(),
  cf: cfFilterParam.optional(),
});

export const dealBoardQuerySchema = z.strictObject({
  /** Default: the workspace's default pipeline. */
  pipelineId: objectIdSchema.optional(),
  q: z.string().trim().max(100).optional(),
  ownerId: csvList(z.union([objectIdSchema, z.literal('unassigned')])).optional(),
  tag: csvList(tagSchema).optional(),
  closeFrom: dateOnlySchema.optional(),
  closeTo: dateOnlySchema.optional(),
  cf: cfFilterParam.optional(),
  perColumn: z.coerce.number().int().min(1).max(200).default(50),
});

/** Move a card on the board: into `stage` of its pipeline, between `afterId` (above) and `beforeId` (below). */
export const dealMoveSchema = z.strictObject({
  stage: stageKeySchema,
  afterId: objectIdSchema.nullable().optional(),
  beforeId: objectIdSchema.nullable().optional(),
});

const bulkIds = z
  .array(objectIdSchema)
  .min(1, 'Select at least one deal')
  .max(500, 'Select at most 500 deals');

export const dealBulkSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('delete'), ids: bulkIds }),
  z.strictObject({ action: z.literal('assign'), ids: bulkIds, ownerId: objectIdSchema.nullable() }),
  /** Moves open deals to a stage (of another pipeline, too). Closed deals are left alone. */
  z.strictObject({
    action: z.literal('stage'),
    ids: bulkIds,
    pipelineId: objectIdSchema,
    stage: stageKeySchema,
  }),
  z.strictObject({ action: z.literal('addTags'), ids: bulkIds, tags: tagsSchema }),
  z.strictObject({ action: z.literal('removeTags'), ids: bulkIds, tags: tagsSchema }),
]);

// ── Lead → deal ────────────────────────────────────────────────────────────

export const leadConvertSchema = z.strictObject({
  deal: z.strictObject({
    title: dealFields.title,
    value: dealFields.value.default(0),
    pipelineId: dealFields.pipelineId,
    stage: dealFields.stage,
    expectedCloseDate: dealFields.expectedCloseDate,
    ownerId: dealFields.ownerId,
    customFields: dealFields.customFields,
  }),
  /** Create (or link, by name) a company record from the lead's company name. */
  createCompany: z.boolean().default(false),
  /** Create (or link, by email) a contact from the lead's person details. */
  createContact: z.boolean().default(false),
  /** Status to give the lead. Default: the workspace's first "won" status, if any. */
  leadStatus: z
    .string()
    .trim()
    .min(1)
    .max(32)
    .regex(/^[a-z0-9_]+$/, 'Invalid status')
    .optional(),
});

export type PipelineCreateInput = z.input<typeof pipelineCreateSchema>;
export type PipelineUpdateInput = z.input<typeof pipelineUpdateSchema>;
export type DealSettingsInput = z.input<typeof dealSettingsSchema>;
export type DealCreateInput = z.input<typeof dealCreateSchema>;
export type DealUpdateInput = z.input<typeof dealUpdateSchema>;
export type DealListQuery = z.input<typeof dealListQuerySchema>;
export type DealMoveInput = z.input<typeof dealMoveSchema>;
export type DealBulkInput = z.input<typeof dealBulkSchema>;
export type LeadConvertInput = z.input<typeof leadConvertSchema>;
