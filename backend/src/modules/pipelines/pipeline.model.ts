import { model, Schema, type Types } from 'mongoose';
import type { DealStageDef } from '@rankone/shared';
import { tenantPlugin } from '../../db/tenantPlugin.js';

/** A deal pipeline: its stages, in order. Deals point at a pipeline and one of its stage keys. */
export interface PipelineDoc {
  _id: Types.ObjectId;
  orgId: Types.ObjectId;
  name: string;
  stages: DealStageDef[];
  isDefault: boolean;
  createdBy: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const stageSchema = new Schema<DealStageDef>(
  {
    key: { type: String, required: true },
    label: { type: String, required: true },
    probability: { type: Number, required: true, min: 0, max: 100 },
    color: { type: String, required: true },
    rotDays: { type: Number, default: null },
  },
  { _id: false },
);

const pipelineSchema = new Schema<PipelineDoc>(
  {
    name: { type: String, required: true, trim: true },
    stages: { type: [stageSchema], required: true },
    isDefault: { type: Boolean, default: false },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

pipelineSchema.plugin(tenantPlugin);
pipelineSchema.index({ orgId: 1, createdAt: 1 });
// One default per workspace: concurrent "ensure default" calls can't create two.
pipelineSchema.index({ orgId: 1 }, { unique: true, partialFilterExpression: { isDefault: true } });

export const Pipeline = model<PipelineDoc>('Pipeline', pipelineSchema);
