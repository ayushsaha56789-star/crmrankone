import { model, Schema, type Types } from 'mongoose';
import { COMPANY_SIZES, type CompanySize, type CustomFieldValues } from '@rankone/shared';
import { tenantPlugin } from '../../db/tenantPlugin.js';

export interface CompanyDoc {
  _id: Types.ObjectId;
  orgId: Types.ObjectId;
  name: string;
  domain: string | null;
  website: string | null;
  linkedinUrl: string | null;
  industry: string | null;
  size: CompanySize | null;
  annualRevenue: number | null;
  phone: string | null;
  address: string | null;
  city: string | null;
  country: string | null;
  description: string | null;
  /** Values of the workspace's custom fields, by field key. Empty values are absent. */
  customFields?: CustomFieldValues;
  tags: string[];
  ownerId: Types.ObjectId | null;
  lastActivityAt: Date | null;
  createdBy: Types.ObjectId | null;
  updatedBy: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const companySchema = new Schema<CompanyDoc>(
  {
    name: { type: String, required: true, trim: true },
    domain: { type: String, default: null, lowercase: true, trim: true },
    website: { type: String, default: null },
    linkedinUrl: { type: String, default: null },
    industry: { type: String, default: null },
    size: { type: String, enum: [...COMPANY_SIZES, null], default: null },
    annualRevenue: { type: Number, default: null, min: 0 },
    phone: { type: String, default: null },
    address: { type: String, default: null },
    city: { type: String, default: null },
    country: { type: String, default: null },
    description: { type: String, default: null },
    // No default on purpose: a defaulted {} makes Mongoose $unset the whole object on
    // unrelated saves. Values are written key by key (see customFields/values.ts).
    customFields: { type: Schema.Types.Mixed },
    tags: { type: [String], default: [] },
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    lastActivityAt: { type: Date, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

companySchema.plugin(tenantPlugin);
// Filters and sorts on any custom field (MongoDB 7+ compound wildcard index).
companySchema.index({ orgId: 1, 'customFields.$**': 1 });
companySchema.index({ orgId: 1, createdAt: -1 });
companySchema.index({ orgId: 1, name: 1 });
companySchema.index({ orgId: 1, ownerId: 1, createdAt: -1 });
companySchema.index({ orgId: 1, createdBy: 1, createdAt: -1 });
companySchema.index({ orgId: 1, industry: 1 });
companySchema.index({ orgId: 1, tags: 1 });
// One record per domain inside a workspace (companies without a domain are allowed).
companySchema.index(
  { orgId: 1, domain: 1 },
  { unique: true, partialFilterExpression: { domain: { $type: 'string' } } },
);

export const Company = model<CompanyDoc>('Company', companySchema);
