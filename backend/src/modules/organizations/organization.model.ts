import { model, Schema, type Types } from 'mongoose';
import {
  DEFAULT_LEAD_STATUSES,
  LEAD_STATUS_CATEGORIES,
  PLANS,
  type LeadStatusDef,
  type Plan,
} from '@rankone/shared';

export interface OrganizationDoc {
  _id: Types.ObjectId;
  name: string;
  slug: string;
  plan: Plan;
  status: 'active' | 'suspended';
  timezone: string;
  currency: string;
  leadStatuses: LeadStatusDef[];
  ownerId: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const leadStatusSchema = new Schema<LeadStatusDef>(
  {
    key: { type: String, required: true },
    label: { type: String, required: true },
    color: { type: String, required: true },
    category: { type: String, enum: LEAD_STATUS_CATEGORIES, required: true },
  },
  { _id: false },
);

/** The tenant itself. Not tenant-scoped: access always goes through the caller's orgId. */
const organizationSchema = new Schema<OrganizationDoc>(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    slug: { type: String, required: true, unique: true, lowercase: true },
    plan: { type: String, enum: PLANS, default: 'free' },
    status: { type: String, enum: ['active', 'suspended'], default: 'active' },
    timezone: { type: String, default: 'UTC' },
    currency: { type: String, default: 'USD' },
    leadStatuses: { type: [leadStatusSchema], default: () => DEFAULT_LEAD_STATUSES.map((s) => ({ ...s })) },
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

export const Organization = model<OrganizationDoc>('Organization', organizationSchema);
