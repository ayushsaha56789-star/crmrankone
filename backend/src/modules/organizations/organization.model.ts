import { model, Schema, type Types } from 'mongoose';
import {
  DEFAULT_LEAD_STATUSES,
  DEFAULT_LOST_REASONS,
  DEFAULT_WON_REASONS,
  LEAD_STATUS_CATEGORIES,
  PLANS,
  type DealSettings,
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
  dealSettings: DealSettings;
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

const dealSettingsSchema = new Schema<DealSettings>(
  {
    lostReasons: { type: [String], default: () => [...DEFAULT_LOST_REASONS] },
    wonReasons: { type: [String], default: () => [...DEFAULT_WON_REASONS] },
    requireLostReason: { type: Boolean, default: true },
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
    // Workspaces created before deals get the defaults on read (see toDealSettings).
    dealSettings: { type: dealSettingsSchema, default: () => ({}) },
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

export const Organization = model<OrganizationDoc>('Organization', organizationSchema);
