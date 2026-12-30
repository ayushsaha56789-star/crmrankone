import { model, Schema, type Types } from 'mongoose';
import { DATA_RESOURCES, type DataResource } from '@rankone/shared';
import { tenantPlugin } from '../../db/tenantPlugin.js';

/** One person's chosen columns (and their order) for one list. No document means the defaults. */
export interface ListLayoutDoc {
  _id: Types.ObjectId;
  orgId: Types.ObjectId;
  userId: Types.ObjectId;
  resource: DataResource;
  columns: string[];
  createdAt: Date;
  updatedAt: Date;
}

const listLayoutSchema = new Schema<ListLayoutDoc>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    resource: { type: String, enum: DATA_RESOURCES, required: true },
    columns: { type: [String], default: [] },
  },
  { timestamps: true },
);

listLayoutSchema.plugin(tenantPlugin);
listLayoutSchema.index({ orgId: 1, userId: 1, resource: 1 }, { unique: true });

export const ListLayout = model<ListLayoutDoc>('ListLayout', listLayoutSchema);
