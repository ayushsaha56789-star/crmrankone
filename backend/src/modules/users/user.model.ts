import { model, Schema, type Types } from 'mongoose';
import { tenantPlugin } from '../../db/tenantPlugin.js';

export interface UserDoc {
  _id: Types.ObjectId;
  orgId: Types.ObjectId;
  email: string;
  firstName: string;
  lastName: string;
  passwordHash: string;
  roleId: Types.ObjectId;
  status: 'active' | 'deactivated';
  isOwner: boolean;
  isPlatformAdmin: boolean;
  emailVerifiedAt: Date | null;
  title: string | null;
  phone: string | null;
  timezone: string | null;
  lastLoginAt: Date | null;
  failedLoginCount: number;
  lockedUntil: Date | null;
  passwordChangedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<UserDoc>(
  {
    email: { type: String, required: true, lowercase: true, trim: true },
    firstName: { type: String, required: true, trim: true },
    lastName: { type: String, required: true, trim: true },
    // select:false: the hash is only loaded when a query asks for it explicitly.
    passwordHash: { type: String, required: true, select: false },
    roleId: { type: Schema.Types.ObjectId, ref: 'Role', required: true },
    status: { type: String, enum: ['active', 'deactivated'], default: 'active' },
    isOwner: { type: Boolean, default: false },
    isPlatformAdmin: { type: Boolean, default: false },
    emailVerifiedAt: { type: Date, default: null },
    title: { type: String, default: null },
    phone: { type: String, default: null },
    timezone: { type: String, default: null },
    lastLoginAt: { type: Date, default: null },
    failedLoginCount: { type: Number, default: 0, select: false },
    lockedUntil: { type: Date, default: null, select: false },
    passwordChangedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

userSchema.plugin(tenantPlugin);
// One account per email across the platform (login is by email).
userSchema.index({ email: 1 }, { unique: true });
userSchema.index({ orgId: 1, status: 1, firstName: 1 });
userSchema.index({ orgId: 1, roleId: 1 });

export const User = model<UserDoc>('User', userSchema);
