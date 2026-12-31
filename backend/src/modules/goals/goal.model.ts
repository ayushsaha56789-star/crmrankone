import { model, Schema, type Types } from 'mongoose';
import {
  GOAL_ASSIGNEE_TYPES,
  GOAL_METRICS,
  GOAL_PERIODS,
  type GoalAssigneeType,
  type GoalMetric,
  type GoalPeriod,
} from '@rankone/shared';
import { tenantPlugin } from '../../db/tenantPlugin.js';

/** A target for a tracked number. Progress isn't stored: it's computed from the records on read. */
export interface GoalDoc {
  _id: Types.ObjectId;
  orgId: Types.ObjectId;
  name: string;
  metric: GoalMetric;
  target: number;
  period: GoalPeriod;
  /** Custom period: first and last local day ("YYYY-MM-DD"). */
  startDate: string | null;
  endDate: string | null;
  assigneeType: GoalAssigneeType;
  /** Team or user id; null for the workspace. */
  assigneeId: Types.ObjectId | null;
  pipelineId: Types.ObjectId | null;
  createdBy: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const goalSchema = new Schema<GoalDoc>(
  {
    name: { type: String, required: true, trim: true },
    metric: { type: String, enum: GOAL_METRICS, required: true },
    target: { type: Number, required: true, min: 0 },
    period: { type: String, enum: GOAL_PERIODS, required: true },
    startDate: { type: String, default: null },
    endDate: { type: String, default: null },
    assigneeType: { type: String, enum: GOAL_ASSIGNEE_TYPES, required: true },
    assigneeId: { type: Schema.Types.ObjectId, default: null },
    pipelineId: { type: Schema.Types.ObjectId, ref: 'Pipeline', default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

goalSchema.plugin(tenantPlugin);
goalSchema.index({ orgId: 1, assigneeType: 1, assigneeId: 1 });
goalSchema.index({ orgId: 1, createdAt: 1 });

export const Goal = model<GoalDoc>('Goal', goalSchema);
