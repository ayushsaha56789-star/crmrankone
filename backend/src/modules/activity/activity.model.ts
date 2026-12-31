import { model, Schema, type Types } from 'mongoose';
import type { ActivityEntityType, ActivityType } from '@rankone/shared';
import { tenantPlugin } from '../../db/tenantPlugin.js';

/** Business activity feed (what happened to a lead, company, contact or deal), shown on timelines and the dashboard. */
export interface ActivityDoc {
  _id: Types.ObjectId;
  orgId: Types.ObjectId;
  type: ActivityType;
  entityType: ActivityEntityType;
  entityId: Types.ObjectId;
  entityLabel: string | null;
  actorId: Types.ObjectId | null;
  changes: Record<string, { from: unknown; to: unknown }> | null;
  detail: string | null;
  createdAt: Date;
}

const activitySchema = new Schema<ActivityDoc>(
  {
    type: { type: String, required: true },
    entityType: { type: String, enum: ['lead', 'company', 'contact', 'deal', 'member'], required: true },
    entityId: { type: Schema.Types.ObjectId, required: true },
    entityLabel: { type: String, default: null },
    actorId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    changes: { type: Schema.Types.Mixed, default: null },
    detail: { type: String, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

activitySchema.plugin(tenantPlugin);
activitySchema.index({ orgId: 1, entityType: 1, entityId: 1, createdAt: -1 });
activitySchema.index({ orgId: 1, createdAt: -1 });
activitySchema.index({ orgId: 1, actorId: 1, createdAt: -1 });

export const Activity = model<ActivityDoc>('Activity', activitySchema);
