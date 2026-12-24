import type { Types } from 'mongoose';
import type { ActivityDTO, ActivityType } from '@rankone/shared';
import { logger } from '../../config/logger.js';
import { toUserRef } from '../users/user.mapper.js';
import { Activity, type ActivityDoc } from './activity.model.js';

export interface ActivityInput {
  type: ActivityType;
  entityType: 'lead' | 'member';
  entityId: Types.ObjectId | string;
  entityLabel?: string | null;
  actorId?: Types.ObjectId | string | null;
  changes?: Record<string, { from: unknown; to: unknown }> | null;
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
        changes: e.changes ?? null,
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
    changes: doc.changes,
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
