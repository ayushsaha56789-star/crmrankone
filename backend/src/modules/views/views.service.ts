import type { z } from 'zod';
import {
  SAVED_VIEW_MAX_PER_USER,
  type DataResource,
  type savedViewCreateSchema,
  type SavedViewDTO,
  type savedViewUpdateSchema,
} from '@rankone/shared';
import { zodFieldErrors } from '../../middleware/endpoint.js';
import { ApiError } from '../../lib/errors.js';
import type { Principal } from '../auth/principal.js';
import { queryStringToObject, RESOURCE_ACCESS } from '../data/resources.js';
import { toUserRef } from '../users/user.mapper.js';
import { SavedView, type SavedViewDoc } from './view.model.js';

type ViewCreate = z.output<typeof savedViewCreateSchema>;
type ViewUpdate = z.output<typeof savedViewUpdateSchema>;
type PopulatedView = Omit<SavedViewDoc, 'ownerId'> & { ownerId: unknown };

const OWNER = { path: 'ownerId', select: 'firstName lastName email' };

function ownerIdOf(view: { ownerId: unknown }): string {
  const owner = view.ownerId as { _id?: unknown } | null;
  return String(owner && typeof owner === 'object' && '_id' in owner ? owner._id : owner);
}

/** The owner edits their views; shared views can also be edited by workspace admins. */
function canEdit(principal: Principal, view: { ownerId: unknown; shared: boolean }): boolean {
  return (
    ownerIdOf(view) === principal.userId || (view.shared && principal.permissions.has('settings:manage'))
  );
}

function toViewDTO(principal: Principal, view: PopulatedView): SavedViewDTO {
  return {
    id: String(view._id),
    resource: view.resource,
    name: view.name,
    query: view.query,
    shared: view.shared,
    owner: toUserRef(view.ownerId),
    canEdit: canEdit(principal, view),
    createdAt: view.createdAt.toISOString(),
    updatedAt: view.updatedAt.toISOString(),
  };
}

function assertCanView(principal: Principal, resource: DataResource) {
  if (!principal.permissions.has(RESOURCE_ACCESS[resource].view)) throw ApiError.forbidden();
}

/** Rejects a query string the list itself would reject, so saved views always load. */
function assertValidQuery(resource: DataResource, query: string) {
  const params = queryStringToObject(query);
  delete params.page;
  const result = RESOURCE_ACCESS[resource].listQuery.safeParse(params);
  if (!result.success) {
    const problems = Object.entries(zodFieldErrors(result.error)).map(
      ([field, msgs]) => `${field}: ${msgs[0]}`,
    );
    throw ApiError.validation({ query: [`These filters aren't valid (${problems.slice(0, 3).join('; ')})`] });
  }
}

/** Drops the page number: a view is a filter, not a position. */
function normaliseQuery(query: string): string {
  const params = new URLSearchParams(query);
  params.delete('page');
  return params.toString();
}

async function visibleView(principal: Principal, id: string) {
  const view = await SavedView.findOne({ _id: id, $or: [{ ownerId: principal.userId }, { shared: true }] });
  if (!view) throw ApiError.notFound('View');
  assertCanView(principal, view.resource);
  return view;
}

async function loadDTO(principal: Principal, id: unknown): Promise<SavedViewDTO> {
  const view = await SavedView.findById(id).populate(OWNER).lean<PopulatedView>();
  if (!view) throw ApiError.notFound('View');
  return toViewDTO(principal, view);
}

export async function listViews(principal: Principal, resource: DataResource): Promise<SavedViewDTO[]> {
  assertCanView(principal, resource);
  const views = await SavedView.find({ resource, $or: [{ ownerId: principal.userId }, { shared: true }] })
    .sort({ createdAt: 1, _id: 1 })
    .limit(200)
    .populate(OWNER)
    .lean<PopulatedView[]>();
  const mine = views.filter((v) => ownerIdOf(v) === principal.userId);
  const others = views.filter((v) => ownerIdOf(v) !== principal.userId);
  return [...mine, ...others].map((v) => toViewDTO(principal, v));
}

export async function createView(principal: Principal, input: ViewCreate): Promise<SavedViewDTO> {
  assertCanView(principal, input.resource);
  const query = normaliseQuery(input.query);
  assertValidQuery(input.resource, query);
  const count = await SavedView.countDocuments({ resource: input.resource, ownerId: principal.userId });
  if (count >= SAVED_VIEW_MAX_PER_USER) {
    throw ApiError.conflict(
      `You can save up to ${SAVED_VIEW_MAX_PER_USER} views per list. Delete one first.`,
    );
  }
  const view = await SavedView.create({ ...input, query, ownerId: principal.userId });
  return loadDTO(principal, view._id);
}

export async function updateView(principal: Principal, id: string, input: ViewUpdate): Promise<SavedViewDTO> {
  const view = await visibleView(principal, id);
  if (!canEdit(principal, view)) throw ApiError.forbidden('Only the owner can change this view');
  if (input.query !== undefined) {
    const query = normaliseQuery(input.query);
    assertValidQuery(view.resource, query);
    view.query = query;
  }
  if (input.name !== undefined) view.name = input.name;
  if (input.shared !== undefined) view.shared = input.shared;
  if (view.isModified()) await view.save();
  return loadDTO(principal, view._id);
}

export async function deleteView(principal: Principal, id: string): Promise<void> {
  const view = await visibleView(principal, id);
  if (!canEdit(principal, view)) throw ApiError.forbidden('Only the owner can delete this view');
  await SavedView.deleteOne({ _id: view._id });
}
