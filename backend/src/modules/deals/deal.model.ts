import { model, Schema, type Types } from 'mongoose';
import { DEAL_STATUSES, type CustomFieldValues, type DealStatus } from '@rankone/shared';
import { tenantPlugin } from '../../db/tenantPlugin.js';

export interface DealDoc {
  _id: Types.ObjectId;
  orgId: Types.ObjectId;
  title: string;
  value: number;
  pipelineId: Types.ObjectId;
  /** Stage key in the pipeline. Closed deals keep the stage they closed in. */
  stage: string;
  status: DealStatus;
  /** 0–100. Follows the stage unless customProbability; 100 won, 0 lost. */
  probability: number;
  customProbability: boolean;
  /** "YYYY-MM-DD" (a calendar date, no time zone). */
  expectedCloseDate: string | null;
  closedAt: Date | null;
  lostReason: string | null;
  wonReason: string | null;
  closeNote: string | null;
  leadId: Types.ObjectId | null;
  companyId: Types.ObjectId | null;
  contactId: Types.ObjectId | null;
  ownerId: Types.ObjectId | null;
  tags: string[];
  description: string | null;
  /** Values of the workspace's custom fields, by field key. Empty values are absent. */
  customFields?: CustomFieldValues;
  /** Position inside its stage column on the board (ascending). */
  rank: number;
  stageEnteredAt: Date;
  lastActivityAt: Date | null;
  createdBy: Types.ObjectId | null;
  updatedBy: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const dealSchema = new Schema<DealDoc>(
  {
    title: { type: String, required: true, trim: true },
    value: { type: Number, default: 0, min: 0 },
    pipelineId: { type: Schema.Types.ObjectId, ref: 'Pipeline', required: true },
    stage: { type: String, required: true },
    status: { type: String, enum: DEAL_STATUSES, default: 'open' },
    probability: { type: Number, default: 0, min: 0, max: 100 },
    customProbability: { type: Boolean, default: false },
    expectedCloseDate: { type: String, default: null },
    closedAt: { type: Date, default: null },
    lostReason: { type: String, default: null },
    wonReason: { type: String, default: null },
    closeNote: { type: String, default: null },
    leadId: { type: Schema.Types.ObjectId, ref: 'Lead', default: null },
    companyId: { type: Schema.Types.ObjectId, ref: 'Company', default: null },
    contactId: { type: Schema.Types.ObjectId, ref: 'Contact', default: null },
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    tags: { type: [String], default: [] },
    description: { type: String, default: null },
    // No default on purpose (see the lead model): values are written key by key.
    customFields: { type: Schema.Types.Mixed },
    rank: { type: Number, default: 0 },
    stageEnteredAt: { type: Date, default: () => new Date() },
    lastActivityAt: { type: Date, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

dealSchema.plugin(tenantPlugin);
dealSchema.index({ orgId: 1, 'customFields.$**': 1 });
dealSchema.index({ orgId: 1, createdAt: -1 });
// The board: open deals of a pipeline, by stage, in rank order.
dealSchema.index({ orgId: 1, pipelineId: 1, status: 1, stage: 1, rank: 1 });
dealSchema.index({ orgId: 1, ownerId: 1, status: 1, createdAt: -1 });
dealSchema.index({ orgId: 1, createdBy: 1, createdAt: -1 });
// Won revenue by period (goals, dashboard) and the forecast by close date.
dealSchema.index({ orgId: 1, status: 1, closedAt: -1 });
dealSchema.index({ orgId: 1, status: 1, expectedCloseDate: 1 });
dealSchema.index({ orgId: 1, companyId: 1, createdAt: -1 });
dealSchema.index({ orgId: 1, contactId: 1, createdAt: -1 });
dealSchema.index({ orgId: 1, leadId: 1, createdAt: -1 });
dealSchema.index({ orgId: 1, tags: 1 });

export const Deal = model<DealDoc>('Deal', dealSchema);
