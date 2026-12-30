import { model, Schema, type Types } from 'mongoose';
import type { CustomFieldValues } from '@rankone/shared';
import { tenantPlugin } from '../../db/tenantPlugin.js';

/** A person at a company you work with, who isn't a lead you're selling to. */
export interface ContactDoc {
  _id: Types.ObjectId;
  orgId: Types.ObjectId;
  firstName: string;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  mobile: string | null;
  jobTitle: string | null;
  department: string | null;
  linkedinUrl: string | null;
  companyId: Types.ObjectId | null;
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

const contactSchema = new Schema<ContactDoc>(
  {
    firstName: { type: String, required: true, trim: true },
    lastName: { type: String, default: null, trim: true },
    email: { type: String, default: null, lowercase: true, trim: true },
    phone: { type: String, default: null },
    mobile: { type: String, default: null },
    jobTitle: { type: String, default: null },
    department: { type: String, default: null },
    linkedinUrl: { type: String, default: null },
    companyId: { type: Schema.Types.ObjectId, ref: 'Company', default: null },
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

contactSchema.plugin(tenantPlugin);
// Filters and sorts on any custom field (MongoDB 7+ compound wildcard index).
contactSchema.index({ orgId: 1, 'customFields.$**': 1 });
contactSchema.index({ orgId: 1, createdAt: -1 });
contactSchema.index({ orgId: 1, lastName: 1, firstName: 1 });
contactSchema.index({ orgId: 1, ownerId: 1, createdAt: -1 });
contactSchema.index({ orgId: 1, createdBy: 1, createdAt: -1 });
contactSchema.index({ orgId: 1, companyId: 1, createdAt: -1 });
contactSchema.index({ orgId: 1, tags: 1 });
// One contact per email address inside a workspace (contacts without an email are allowed).
contactSchema.index(
  { orgId: 1, email: 1 },
  { unique: true, partialFilterExpression: { email: { $type: 'string' } } },
);

export const Contact = model<ContactDoc>('Contact', contactSchema);
