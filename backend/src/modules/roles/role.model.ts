import { model, Schema, type Types } from 'mongoose';
import {
  DATA_SCOPES,
  PERMISSIONS,
  SYSTEM_ROLE_KEYS,
  type DataScope,
  type Permission,
  type SystemRoleKey,
} from '@rankone/shared';
import { tenantPlugin } from '../../db/tenantPlugin.js';

export interface RoleDoc {
  _id: Types.ObjectId;
  orgId: Types.ObjectId;
  key: SystemRoleKey | null;
  name: string;
  description: string | null;
  permissions: Permission[];
  dataScope: DataScope;
  isSystem: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const roleSchema = new Schema<RoleDoc>(
  {
    key: { type: String, enum: [...SYSTEM_ROLE_KEYS, null], default: null },
    name: { type: String, required: true, trim: true },
    description: { type: String, default: null },
    permissions: { type: [{ type: String, enum: PERMISSIONS }], default: [] },
    dataScope: { type: String, enum: DATA_SCOPES, default: 'own' },
    isSystem: { type: Boolean, default: false },
  },
  { timestamps: true },
);

roleSchema.plugin(tenantPlugin);
roleSchema.index({ orgId: 1, name: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });
roleSchema.index({ orgId: 1, key: 1 });

export const Role = model<RoleDoc>('Role', roleSchema);
