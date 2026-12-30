import { model, Schema, type Types } from 'mongoose';
import {
  CUSTOM_FIELD_TYPES,
  DATA_RESOURCES,
  type CustomFieldOption,
  type CustomFieldType,
  type DataResource,
} from '@rankone/shared';
import { tenantPlugin } from '../../db/tenantPlugin.js';

/** A workspace-defined field on leads, companies or contacts. Values live on the records. */
export interface CustomFieldDoc {
  _id: Types.ObjectId;
  orgId: Types.ObjectId;
  resource: DataResource;
  /** Where values are stored on records (`customFields.<key>`). Fixed once created. */
  key: string;
  label: string;
  type: CustomFieldType;
  options: CustomFieldOption[];
  required: boolean;
  helpText: string | null;
  showInList: boolean;
  order: number;
  createdBy: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const optionSchema = new Schema<CustomFieldOption>(
  {
    key: { type: String, required: true },
    label: { type: String, required: true },
    color: { type: String, required: true },
  },
  { _id: false },
);

const customFieldSchema = new Schema<CustomFieldDoc>(
  {
    resource: { type: String, enum: DATA_RESOURCES, required: true },
    key: { type: String, required: true },
    label: { type: String, required: true, trim: true },
    type: { type: String, enum: CUSTOM_FIELD_TYPES, required: true },
    options: { type: [optionSchema], default: [] },
    required: { type: Boolean, default: false },
    helpText: { type: String, default: null },
    showInList: { type: Boolean, default: false },
    order: { type: Number, default: 0 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

customFieldSchema.plugin(tenantPlugin);
customFieldSchema.index({ orgId: 1, resource: 1, key: 1 }, { unique: true });
customFieldSchema.index({ orgId: 1, resource: 1, order: 1 });

export const CustomField = model<CustomFieldDoc>('CustomField', customFieldSchema);
