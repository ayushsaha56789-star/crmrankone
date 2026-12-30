import type { z } from 'zod';
import {
  cfKeyOf,
  isBuiltInColumn,
  resolveListColumns,
  type DataResource,
  type ListLayoutDTO,
  type listLayoutUpdateSchema,
} from '@rankone/shared';
import { ApiError } from '../../lib/errors.js';
import type { Principal } from '../auth/principal.js';
import { fieldsFor } from '../customFields/customFields.service.js';
import { RESOURCE_ACCESS } from '../data/resources.js';
import { ListLayout } from './listLayout.model.js';

type LayoutUpdate = z.output<typeof listLayoutUpdateSchema>;

function assertCanView(principal: Principal, resource: DataResource) {
  if (!principal.permissions.has(RESOURCE_ACCESS[resource].view)) throw ApiError.forbidden();
}

/** The caller's columns for a list; `columns` is null while they use the defaults. */
export async function getLayout(principal: Principal, resource: DataResource): Promise<ListLayoutDTO> {
  assertCanView(principal, resource);
  const layout = await ListLayout.findOne({ userId: principal.userId, resource }).lean();
  if (!layout) return { resource, columns: null, updatedAt: null };
  const fields = await fieldsFor(principal.orgId, resource);
  return {
    resource,
    columns: resolveListColumns(resource, layout.columns, fields),
    updatedAt: layout.updatedAt.toISOString(),
  };
}

export async function saveLayout(
  principal: Principal,
  resource: DataResource,
  input: LayoutUpdate,
): Promise<ListLayoutDTO> {
  assertCanView(principal, resource);
  const fields = await fieldsFor(principal.orgId, resource);
  const customKeys = new Set(fields.map((f) => f.key));
  const unknown = input.columns.filter((c) => {
    const key = cfKeyOf(c);
    return key ? !customKeys.has(key) : !isBuiltInColumn(resource, c);
  });
  if (unknown.length) {
    throw ApiError.validation({ columns: [`Unknown column: ${unknown.slice(0, 3).join(', ')}`] });
  }
  const columns = resolveListColumns(resource, input.columns, fields);
  const layout = await ListLayout.findOneAndUpdate(
    { userId: principal.userId, resource },
    { $set: { columns } },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
  ).lean();
  return { resource, columns, updatedAt: layout ? layout.updatedAt.toISOString() : null };
}

export async function resetLayout(principal: Principal, resource: DataResource): Promise<void> {
  assertCanView(principal, resource);
  await ListLayout.deleteOne({ userId: principal.userId, resource });
}
