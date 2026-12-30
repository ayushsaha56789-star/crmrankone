import { model, Schema, type Types } from 'mongoose';
import { LEAD_SOURCES, type LeadSource, type CustomFieldValues } from '@rankone/shared';
import { tenantPlugin } from '../../db/tenantPlugin.js';

export interface LeadDoc {
  _id: Types.ObjectId;
  orgId: Types.ObjectId;
  firstName: string;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  title: string | null;
  companyName: string | null;
  /** Linked company record. When set, companyName mirrors the company's name. */
  companyId: Types.ObjectId | null;
  website: string | null;
  linkedinUrl: string | null;
  status: string;
  source: LeadSource;
  tags: string[];
  ownerId: Types.ObjectId | null;
  value: number | null;
  score: number;
  city: string | null;
  country: string | null;
  description: string | null;
  /** Values of the workspace's custom fields, by field key. Empty values are absent. */
  customFields?: CustomFieldValues;
  /** Position inside its status column on the board (ascending). */
  rank: number;
  lastActivityAt: Date | null;
  createdBy: Types.ObjectId | null;
  updatedBy: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const leadSchema = new Schema<LeadDoc>(
  {
    firstName: { type: String, required: true, trim: true },
    lastName: { type: String, default: null },
    email: { type: String, default: null, lowercase: true, trim: true },
    phone: { type: String, default: null },
    title: { type: String, default: null },
    companyName: { type: String, default: null },
    companyId: { type: Schema.Types.ObjectId, ref: 'Company', default: null },
    website: { type: String, default: null },
    linkedinUrl: { type: String, default: null },
    status: { type: String, required: true },
    source: { type: String, enum: LEAD_SOURCES, default: 'manual' },
    tags: { type: [String], default: [] },
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    value: { type: Number, default: null, min: 0 },
    score: { type: Number, default: 0, min: 0, max: 100 },
    city: { type: String, default: null },
    country: { type: String, default: null },
    description: { type: String, default: null },
    // No default on purpose: a defaulted {} makes Mongoose $unset the whole object on
    // unrelated saves. Values are written key by key (see customFields/values.ts).
    customFields: { type: Schema.Types.Mixed },
    rank: { type: Number, default: 0 },
    lastActivityAt: { type: Date, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

leadSchema.plugin(tenantPlugin);
// Filters and sorts on any custom field (MongoDB 7+ compound wildcard index).
leadSchema.index({ orgId: 1, 'customFields.$**': 1 });
leadSchema.index({ orgId: 1, createdAt: -1 });
leadSchema.index({ orgId: 1, status: 1, rank: 1 });
leadSchema.index({ orgId: 1, ownerId: 1, createdAt: -1 });
leadSchema.index({ orgId: 1, createdBy: 1, createdAt: -1 });
leadSchema.index({ orgId: 1, tags: 1 });
leadSchema.index({ orgId: 1, companyId: 1, createdAt: -1 });
leadSchema.index({ orgId: 1, score: -1, value: -1 });
// No duplicate emails inside a workspace (leads without email are allowed).
leadSchema.index(
  { orgId: 1, email: 1 },
  { unique: true, partialFilterExpression: { email: { $type: 'string' } } },
);

export const Lead = model<LeadDoc>('Lead', leadSchema);
