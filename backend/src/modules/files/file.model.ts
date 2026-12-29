import { model, Schema, type Types } from 'mongoose';
import { FILE_CATEGORIES, RELATED_TYPES, type FileCategory, type RelatedType } from '@rankone/shared';
import { tenantPlugin } from '../../db/tenantPlugin.js';

/** Metadata for an uploaded file. The bytes live in the storage driver under `storageKey`. */
export interface StoredFileDoc {
  _id: Types.ObjectId;
  orgId: Types.ObjectId;
  parentType: RelatedType;
  parentId: Types.ObjectId;
  /** Display name, sanitised, including the extension. */
  name: string;
  ext: string;
  /** Canonical type for `ext`, confirmed by sniffing the bytes. */
  mimeType: string;
  category: FileCategory;
  size: number;
  sha256: string;
  /** Random key; never derived from the user's file name. */
  storageKey: string;
  storageDriver: 'local' | 's3';
  uploadedBy: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const fileSchema = new Schema<StoredFileDoc>(
  {
    parentType: { type: String, enum: RELATED_TYPES, required: true },
    parentId: { type: Schema.Types.ObjectId, required: true },
    name: { type: String, required: true },
    ext: { type: String, required: true },
    mimeType: { type: String, required: true },
    category: { type: String, enum: FILE_CATEGORIES, required: true },
    size: { type: Number, required: true, min: 0 },
    sha256: { type: String, required: true },
    storageKey: { type: String, required: true },
    storageDriver: { type: String, enum: ['local', 's3'], required: true },
    uploadedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

fileSchema.plugin(tenantPlugin);
fileSchema.index({ orgId: 1, parentType: 1, parentId: 1, createdAt: -1 });
fileSchema.index({ orgId: 1, uploadedBy: 1, createdAt: -1 });
// Covers the storage-usage sum.
fileSchema.index({ orgId: 1, size: 1 });

/** Named StoredFile in code so it never shadows Node's global `File`. */
export const StoredFile = model<StoredFileDoc>('File', fileSchema);
