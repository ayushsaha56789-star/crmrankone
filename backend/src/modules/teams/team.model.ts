import { model, Schema, type Types } from 'mongoose';
import { tenantPlugin } from '../../db/tenantPlugin.js';

export interface TeamDoc {
  _id: Types.ObjectId;
  orgId: Types.ObjectId;
  name: string;
  description: string | null;
  managerIds: Types.ObjectId[];
  memberIds: Types.ObjectId[];
  createdAt: Date;
  updatedAt: Date;
}

const teamSchema = new Schema<TeamDoc>(
  {
    name: { type: String, required: true, trim: true },
    description: { type: String, default: null },
    managerIds: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    memberIds: [{ type: Schema.Types.ObjectId, ref: 'User' }],
  },
  { timestamps: true },
);

teamSchema.plugin(tenantPlugin);
teamSchema.index({ orgId: 1, name: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });
teamSchema.index({ orgId: 1, managerIds: 1 });
teamSchema.index({ orgId: 1, memberIds: 1 });

export const Team = model<TeamDoc>('Team', teamSchema);
