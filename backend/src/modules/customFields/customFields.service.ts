import type { Request } from 'express';
import type { z } from 'zod';
import {
  CUSTOM_FIELD_HARD_LIMIT,
  CUSTOM_FIELD_OPTION_COLORS,
  CUSTOM_FIELD_TYPE_INFO,
  customFieldKeyFrom,
  cfToken,
  type customFieldCreateSchema,
  type CustomFieldDTO,
  type CustomFieldOption,
  type customFieldReorderSchema,
  type CustomFieldType,
  type customFieldUpdateSchema,
  type CustomFieldUsage,
  type DataResource,
} from '@rankone/shared';
import { cache } from '../../lib/cache.js';
import { ApiError } from '../../lib/errors.js';
import { assertWithinLimit } from '../../lib/plan.js';
import { audit } from '../audit/audit.service.js';
import type { Principal } from '../auth/principal.js';
import { ListLayout } from '../listLayouts/listLayout.model.js';
import { CustomField, type CustomFieldDoc } from './customField.model.js';
import { recordModel, valuePath } from './records.js';

type FieldCreate = z.output<typeof customFieldCreateSchema>;
type FieldUpdate = z.output<typeof customFieldUpdateSchema>;
type FieldReorder = z.output<typeof customFieldReorderSchema>;
type OptionInput = NonNullable<FieldCreate['options']>[number];

const cacheKey = (orgId: string) => `custom-fields:${orgId}`;
/** Value cleanup after a field or option is removed is admin housekeeping, not a record edit. */
const QUIET = { timestamps: false } as const;

function toDTO(doc: CustomFieldDoc): CustomFieldDTO {
  return {
    id: String(doc._id),
    resource: doc.resource,
    key: doc.key,
    label: doc.label,
    type: doc.type,
    options: (doc.options ?? []).map((o) => ({ key: o.key, label: o.label, color: o.color })),
    required: doc.required,
    helpText: doc.helpText ?? null,
    showInList: doc.showInList,
    order: doc.order,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

const isDuplicateKey = (err: unknown) =>
  typeof err === 'object' && err !== null && (err as { code?: number }).code === 11000;

// ── Reads ──────────────────────────────────────────────────────────────────

/**
 * Every field in the workspace, ordered. Used on hot paths (each record write,
 * filtered lists, import, export), so it's cached until a field changes.
 */
export async function allFields(orgId: string): Promise<CustomFieldDTO[]> {
  const cached = await cache().get<CustomFieldDTO[]>(cacheKey(orgId));
  if (cached) return cached;
  const docs = await CustomField.find().sort({ resource: 1, order: 1, _id: 1 }).lean<CustomFieldDoc[]>();
  const fields = docs.map(toDTO);
  await cache().set(cacheKey(orgId), fields, 300);
  return fields;
}

export async function fieldsFor(orgId: string, resource: DataResource): Promise<CustomFieldDTO[]> {
  return (await allFields(orgId)).filter((f) => f.resource === resource);
}

const forget = (orgId: string) => cache().del(cacheKey(orgId));

export async function listCustomFields(
  principal: Principal,
  resource?: DataResource,
): Promise<CustomFieldDTO[]> {
  const fields = await allFields(principal.orgId);
  return resource ? fields.filter((f) => f.resource === resource) : fields;
}

async function findField(id: string) {
  const field = await CustomField.findById(id);
  if (!field) throw ApiError.notFound('Custom field');
  return field;
}

// ── Options ────────────────────────────────────────────────────────────────

/** Gives new options a key (from the label) and a colour; keeps existing keys. */
function normaliseOptions(input: OptionInput[], current: CustomFieldOption[] = []): CustomFieldOption[] {
  const taken = new Set(input.map((o) => o.key).filter((k): k is string => Boolean(k)));
  const currentColor = new Map(current.map((o) => [o.key, o.color]));
  return input.map((o, i) => {
    const key = o.key ?? customFieldKeyFrom(o.label, taken, 'option');
    taken.add(key);
    const color =
      o.color ??
      currentColor.get(key) ??
      CUSTOM_FIELD_OPTION_COLORS[i % CUSTOM_FIELD_OPTION_COLORS.length] ??
      '#64748b';
    return { key, label: o.label, color: color.toLowerCase() };
  });
}

/** Removes options that no longer exist from every record's value. */
async function clearOptions(resource: DataResource, key: string, type: CustomFieldType, removed: string[]) {
  if (!removed.length) return;
  const Model = recordModel(resource);
  const path = valuePath(key);
  if (type === 'select') {
    await Model.updateMany({ [path]: { $in: removed } }, { $unset: { [path]: '' } }, QUIET);
    return;
  }
  await Model.updateMany({ [path]: { $in: removed } }, { $pull: { [path]: { $in: removed } } }, QUIET);
  await Model.updateMany({ [path]: { $size: 0 } }, { $unset: { [path]: '' } }, QUIET);
}

// ── Mutations ──────────────────────────────────────────────────────────────

export async function createCustomField(
  principal: Principal,
  input: FieldCreate,
  req: Request,
): Promise<CustomFieldDTO> {
  const existing = await CustomField.find({ resource: input.resource })
    .select('key order')
    .lean<Pick<CustomFieldDoc, 'key' | 'order'>[]>();
  if (existing.length >= CUSTOM_FIELD_HARD_LIMIT) {
    throw ApiError.conflict(`A record type can have at most ${CUSTOM_FIELD_HARD_LIMIT} custom fields.`);
  }
  assertWithinLimit(principal.plan, 'maxCustomFields', existing.length, 1, 'custom fields per record type');

  const keys = existing.map((f) => f.key);
  if (input.key && keys.includes(input.key)) {
    throw ApiError.conflict('Another field already uses this key', { field: 'key' });
  }
  const key = input.key ?? customFieldKeyFrom(input.label, keys);
  const order = existing.reduce((max, f) => Math.max(max, f.order), -1) + 1;

  let doc;
  try {
    doc = await CustomField.create({
      resource: input.resource,
      key,
      label: input.label,
      type: input.type,
      options: CUSTOM_FIELD_TYPE_INFO[input.type].hasOptions ? normaliseOptions(input.options ?? []) : [],
      required: input.type === 'checkbox' ? false : input.required,
      helpText: input.helpText ?? null,
      showInList: input.showInList,
      order,
      createdBy: principal.userId,
    });
  } catch (err) {
    if (isDuplicateKey(err)) throw ApiError.conflict('Another field already uses this key', { field: 'key' });
    throw err;
  }
  await forget(principal.orgId);
  await audit({
    action: 'custom_field.created',
    orgId: principal.orgId,
    actorId: principal.userId,
    req,
    meta: { resource: doc.resource, key: doc.key, type: doc.type },
  });
  return toDTO(doc.toObject());
}

export async function updateCustomField(
  principal: Principal,
  id: string,
  input: FieldUpdate,
  req: Request,
): Promise<CustomFieldDTO> {
  const field = await findField(id);
  const { hasOptions } = CUSTOM_FIELD_TYPE_INFO[field.type];

  let removed: string[] = [];
  if (input.options !== undefined) {
    if (!hasOptions) throw ApiError.validation({ options: ['Only dropdowns have options'] });
    if (!input.options.length) throw ApiError.validation({ options: ['Add at least one option'] });
    const current = field.options.map((o) => ({ key: o.key, label: o.label, color: o.color }));
    const next = normaliseOptions(input.options, current);
    const kept = new Set(next.map((o) => o.key));
    removed = current.map((o) => o.key).filter((k) => !kept.has(k));
    field.options = next;
  }
  if (input.required !== undefined) {
    if (field.type === 'checkbox' && input.required) {
      throw ApiError.validation({ required: ["A checkbox can't be required"] });
    }
    field.required = input.required;
  }
  if (input.label !== undefined) field.label = input.label;
  if (input.helpText !== undefined) field.helpText = input.helpText ?? null;
  if (input.showInList !== undefined) field.showInList = input.showInList;

  const changed = field.modifiedPaths();
  if (!changed.length) return toDTO(field.toObject());
  await field.save();
  await forget(principal.orgId);
  await clearOptions(field.resource, field.key, field.type, removed);
  await audit({
    action: 'custom_field.updated',
    orgId: principal.orgId,
    actorId: principal.userId,
    req,
    meta: {
      resource: field.resource,
      key: field.key,
      changes: changed,
      ...(removed.length ? { removedOptions: removed } : {}),
    },
  });
  return toDTO(field.toObject());
}

export async function deleteCustomField(principal: Principal, id: string, req: Request): Promise<void> {
  const field = await findField(id);
  await CustomField.deleteOne({ _id: field._id });
  await forget(principal.orgId);
  const path = valuePath(field.key);
  const cleared = await recordModel(field.resource).updateMany(
    { [path]: { $exists: true } },
    { $unset: { [path]: '' } },
    QUIET,
  );
  await ListLayout.updateMany(
    { resource: field.resource, columns: cfToken(field.key) },
    { $pull: { columns: cfToken(field.key) } },
  );
  await audit({
    action: 'custom_field.deleted',
    orgId: principal.orgId,
    actorId: principal.userId,
    req,
    meta: {
      resource: field.resource,
      key: field.key,
      label: field.label,
      clearedRecords: cleared.modifiedCount,
    },
  });
}

export async function reorderCustomFields(
  principal: Principal,
  input: FieldReorder,
): Promise<CustomFieldDTO[]> {
  const fields = await CustomField.find({ resource: input.resource }).select('_id').lean();
  const known = new Set(fields.map((f) => String(f._id)));
  if (fields.length !== input.ids.length || !input.ids.every((id) => known.has(id))) {
    throw ApiError.validation({ ids: ['Send every field of this record type, once each'] });
  }
  // bulkWrite isn't tenant-scoped (the plugin refuses it); at most 100 small updates.
  await Promise.all(input.ids.map((id, order) => CustomField.updateOne({ _id: id }, { $set: { order } })));
  await forget(principal.orgId);
  return fieldsFor(principal.orgId, input.resource);
}

export async function customFieldUsage(id: string): Promise<CustomFieldUsage> {
  const field = await findField(id);
  const Model = recordModel(field.resource);
  const path = valuePath(field.key);
  const records = await Model.countDocuments({ [path]: { $exists: true } });
  const options: Record<string, number> = {};
  if (CUSTOM_FIELD_TYPE_INFO[field.type].hasOptions && records > 0) {
    const counts = await Model.aggregate<{ _id: string; count: number }>([
      { $match: { [path]: { $exists: true } } },
      { $project: { v: `$${path}` } },
      { $unwind: '$v' },
      { $group: { _id: '$v', count: { $sum: 1 } } },
    ]);
    for (const c of counts) options[c._id] = c.count;
  }
  return { records, options };
}
