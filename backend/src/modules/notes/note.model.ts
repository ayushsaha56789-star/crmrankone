import { model, Schema, type Types } from 'mongoose';
import { RELATED_TYPES, type RelatedType } from '@rankone/shared';
import { tenantPlugin } from '../../db/tenantPlugin.js';

export interface NoteDoc {
  _id: Types.ObjectId;
  orgId: Types.ObjectId;
  parentType: RelatedType;
  parentId: Types.ObjectId;
  /** Sanitised HTML. Never store unsanitised input here. */
  body: string;
  /** Plain-text version for previews, activity and search. */
  text: string;
  pinned: boolean;
  authorId: Types.ObjectId | null;
  editedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const noteSchema = new Schema<NoteDoc>(
  {
    parentType: { type: String, enum: RELATED_TYPES, required: true },
    parentId: { type: Schema.Types.ObjectId, required: true },
    body: { type: String, required: true },
    text: { type: String, default: '' },
    pinned: { type: Boolean, default: false },
    authorId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    editedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

noteSchema.plugin(tenantPlugin);
noteSchema.index({ orgId: 1, parentType: 1, parentId: 1, pinned: -1, createdAt: -1 });
noteSchema.index({ orgId: 1, authorId: 1, createdAt: -1 });

export const Note = model<NoteDoc>('Note', noteSchema);
