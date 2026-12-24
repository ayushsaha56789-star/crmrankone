import { model, Schema, type Types } from 'mongoose';
import { tenantPlugin } from '../../db/tenantPlugin.js';

export interface InviteDoc {
  _id: Types.ObjectId;
  orgId: Types.ObjectId;
  email: string;
  roleId: Types.ObjectId;
  invitedBy: Types.ObjectId | null;
  tokenHash: string;
  status: 'pending' | 'accepted' | 'revoked';
  expiresAt: Date;
  acceptedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const inviteSchema = new Schema<InviteDoc>(
  {
    email: { type: String, required: true, lowercase: true, trim: true },
    roleId: { type: Schema.Types.ObjectId, ref: 'Role', required: true },
    invitedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    tokenHash: { type: String, required: true, select: false },
    status: { type: String, enum: ['pending', 'accepted', 'revoked'], default: 'pending' },
    expiresAt: { type: Date, required: true },
    acceptedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

inviteSchema.plugin(tenantPlugin);
inviteSchema.index({ tokenHash: 1 }, { unique: true });
// At most one pending invite per email per workspace.
inviteSchema.index({ orgId: 1, email: 1 }, { unique: true, partialFilterExpression: { status: 'pending' } });
inviteSchema.index({ orgId: 1, status: 1, createdAt: -1 });

export const Invite = model<InviteDoc>('Invite', inviteSchema);
