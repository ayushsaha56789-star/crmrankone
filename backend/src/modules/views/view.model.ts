import { model, Schema, type Types } from 'mongoose';
import { DATA_RESOURCES, type DataResource } from '@rankone/shared';
import { tenantPlugin } from '../../db/tenantPlugin.js';

/** A named set of list filters (a tab above the leads, companies or contacts list). */
export interface SavedViewDoc {
  _id: Types.ObjectId;
  orgId: Types.ObjectId;
  resource: DataResource;
  name: string;
  /** The list's URL query string, validated against the list's filter schema. */
  query: string;
  shared: boolean;
  ownerId: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const savedViewSchema = new Schema<SavedViewDoc>(
  {
    resource: { type: String, enum: DATA_RESOURCES, required: true },
    name: { type: String, required: true, trim: true },
    query: { type: String, default: '' },
    shared: { type: Boolean, default: false },
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true },
);

savedViewSchema.plugin(tenantPlugin);
savedViewSchema.index({ orgId: 1, resource: 1, ownerId: 1, createdAt: 1 });
savedViewSchema.index({ orgId: 1, resource: 1, shared: 1, createdAt: 1 });

export const SavedView = model<SavedViewDoc>('SavedView', savedViewSchema);
