import { model, Schema, type Types } from 'mongoose';

export type AuthTokenType = 'verify_email' | 'reset_password';

/** Single-use, short-lived tokens sent by email. Stored hashed; consumed atomically. */
export interface AuthTokenDoc {
  _id: Types.ObjectId;
  type: AuthTokenType;
  userId: Types.ObjectId;
  orgId: Types.ObjectId;
  tokenHash: string;
  expiresAt: Date;
  usedAt: Date | null;
  createdAt: Date;
}

const authTokenSchema = new Schema<AuthTokenDoc>(
  {
    type: { type: String, enum: ['verify_email', 'reset_password'], required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    orgId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    tokenHash: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

authTokenSchema.index({ tokenHash: 1 }, { unique: true });
authTokenSchema.index({ userId: 1, type: 1 });
authTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const AuthToken = model<AuthTokenDoc>('AuthToken', authTokenSchema);
