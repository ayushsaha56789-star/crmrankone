import { z } from 'zod';
import { DATA_SCOPES, PERMISSIONS } from '../permissions.js';
import { LEAD_STATUS_CATEGORIES } from '../leads.js';
import { emailSchema, objectIdSchema, optionalText, timeZoneSchema } from './common.js';
import { dealSettingsSchema } from './deals.js';

export const inviteMemberSchema = z.strictObject({
  email: emailSchema,
  roleId: objectIdSchema,
});

export const updateMemberSchema = z
  .strictObject({
    roleId: objectIdSchema.optional(),
    status: z.enum(['active', 'deactivated']).optional(),
  })
  .refine((v) => v.roleId !== undefined || v.status !== undefined, 'Nothing to update');

export const memberListQuerySchema = z.strictObject({
  q: z.string().trim().max(100).optional(),
  status: z.enum(['active', 'deactivated']).optional(),
});

export const roleInputSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .min(2, 'Use at least 2 characters')
    .max(40, 'Use at most 40 characters')
    .refine((v) => !/[<>]/.test(v), 'Contains invalid characters'),
  description: optionalText(200),
  permissions: z
    .array(z.enum(PERMISSIONS))
    .max(PERMISSIONS.length)
    .transform((list) => [...new Set(list)]),
  dataScope: z.enum(DATA_SCOPES),
});

export const roleUpdateSchema = roleInputSchema.partial();

const hexColor = z.string().regex(/^#[0-9a-f]{6}$/i, 'Use a hex colour like #6366f1');

export const leadStatusDefSchema = z.strictObject({
  key: z
    .string()
    .trim()
    .min(1)
    .max(32)
    .regex(/^[a-z0-9_]+$/, 'Use lowercase letters, digits and _'),
  label: z.string().trim().min(1).max(32),
  color: hexColor,
  category: z.enum(LEAD_STATUS_CATEGORIES),
});

export const updateOrganizationSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .min(2)
    .max(80)
    .refine((v) => !/[<>]/.test(v), 'Contains invalid characters')
    .optional(),
  timezone: timeZoneSchema.optional(),
  currency: z
    .string()
    .trim()
    .regex(/^[A-Z]{3}$/, 'Use a 3-letter currency code')
    .optional(),
  leadStatuses: z
    .array(leadStatusDefSchema)
    .min(2, 'Keep at least two statuses')
    .max(20)
    .refine((list) => new Set(list.map((s) => s.key)).size === list.length, 'Status keys must be unique')
    .refine((list) => list.some((s) => s.category === 'open'), 'Keep at least one open status')
    .optional(),
  /** Win/loss reasons and whether losing needs one. Only the keys sent change. */
  dealSettings: dealSettingsSchema.optional(),
});

export type InviteMemberInput = z.input<typeof inviteMemberSchema>;
export type UpdateMemberInput = z.input<typeof updateMemberSchema>;
export type RoleInput = z.input<typeof roleInputSchema>;
export type UpdateOrganizationInput = z.input<typeof updateOrganizationSchema>;

const memberIds = z
  .array(objectIdSchema)
  .max(500)
  .transform((ids) => [...new Set(ids)]);

const teamFields = {
  name: z
    .string()
    .trim()
    .min(2, 'Use at least 2 characters')
    .max(60, 'Use at most 60 characters')
    .refine((v) => !/[<>]/.test(v), 'Contains invalid characters'),
  description: optionalText(200),
  managerIds: memberIds,
  memberIds: memberIds,
};

export const teamInputSchema = z.strictObject({
  ...teamFields,
  managerIds: memberIds.default([]),
  memberIds: memberIds.default([]),
});

// No defaults here: a PATCH that omits a list must leave it untouched.
export const teamUpdateSchema = z
  .strictObject({
    name: teamFields.name.optional(),
    description: teamFields.description,
    managerIds: memberIds.optional(),
    memberIds: memberIds.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

export type TeamInput = z.input<typeof teamInputSchema>;
