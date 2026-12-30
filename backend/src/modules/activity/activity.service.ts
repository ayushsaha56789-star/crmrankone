import type { Types } from 'mongoose';
import type { ActivityDTO, ActivityEntityType, ActivityType } from '@rankone/shared';
import { logger } from '../../config/logger.js';
import { toUserRef } from '../users/user.mapper.js';
import { Activity, type ActivityDoc } from './activity.model.js';

export interface ActivityInput {
  type: ActivityType;
  entityType: ActivityEntityType;
  entityId: Types.ObjectId | string;
  entityLabel?: string | null;
  actorId?: Types.ObjectId | string | null;
  changes?: Record<string, { from: unknown; to: unknown }> | null;
  /** Short context, e.g. a task title or the start of a note (trimmed to 160 chars). */
  detail?: string | null;
}

/**
 * Stored field names can't contain dots, so custom-field changes (`cf.<key>` in
 * the API) are stored as `cf:<key>` and turned back on the way out.
 */
function storedChanges(changes: ActivityInput['changes']): ActivityInput['changes'] {
  if (!changes) return null;
  return Object.fromEntries(Object.entries(changes).map(([k, v]) => [k.replace(/^cf\./, 'cf:'), v]));
}

function apiChanges(changes: ActivityDoc['changes']): ActivityDTO['changes'] {
  if (!changes) return null;
  return Object.fromEntries(Object.entries(changes).map(([k, v]) => [k.replace(/^cf:/, 'cf.'), v]));
}

/** Records feed entries. Best effort: the business write already succeeded. */
export async function recordActivity(...entries: ActivityInput[]): Promise<void> {
  if (!entries.length) return;
  try {
    await Activity.insertMany(
      entries.map((e) => ({
        type: e.type,
        entityType: e.entityType,
        entityId: e.entityId,
        entityLabel: e.entityLabel ?? null,
        actorId: e.actorId ?? null,
        changes: storedChanges(e.changes),
        detail: e.detail ? e.detail.slice(0, 160) : null,
      })),
    );
  } catch (err) {
    logger.error({ err }, 'Failed to record activity');
  }
}

export function toActivityDTO(doc: ActivityDoc & { actorId: unknown }): ActivityDTO {
  return {
    id: String(doc._id),
    type: doc.type,
    entityType: doc.entityType,
    entityId: String(doc.entityId),
    entityLabel: doc.entityLabel,
    actor: toUserRef(doc.actorId),
    changes: apiChanges(doc.changes),
    detail: doc.detail ?? null,
    createdAt: doc.createdAt.toISOString(),
  };
}

export async function listActivity(filter: Record<string, unknown>, limit: number): Promise<ActivityDTO[]> {
  const docs = await Activity.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit)
    .populate('actorId', 'firstName lastName email')
    .lean();
  return docs.map((d) => toActivityDTO(d as ActivityDoc & { actorId: unknown }));
}
