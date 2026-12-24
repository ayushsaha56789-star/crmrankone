import { model, Schema, type Types } from 'mongoose';

/**
 * One row per signed-in device. The refresh token is `<sessionId>.<secret>`;
 * only SHA-256(secret) is stored. Each refresh rotates the secret and keeps the
 * last few used hashes: presenting one again means the token was copied, so the
 * whole session is revoked (unless it's a two-tab race within a few seconds).
 * Not tenant-scoped: only the auth service touches sessions, always by id/userId.
 */
export interface SessionDoc {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  orgId: Types.ObjectId;
  tokenHash: string;
  usedTokenHashes: string[];
  rotatedAt: Date | null;
  expiresAt: Date;
  revokedAt: Date | null;
  revokedReason: string | null;
  ip: string | null;
  userAgent: string;
  lastUsedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const sessionSchema = new Schema<SessionDoc>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    orgId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    tokenHash: { type: String, required: true },
    usedTokenHashes: { type: [String], default: [] },
    rotatedAt: { type: Date, default: null },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    revokedReason: { type: String, default: null },
    ip: { type: String, default: null },
    userAgent: { type: String, default: '' },
    lastUsedAt: { type: Date, default: () => new Date() },
  },
  { timestamps: true },
);

sessionSchema.index({ userId: 1, revokedAt: 1, lastUsedAt: -1 });
// MongoDB deletes expired sessions automatically.
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const Session = model<SessionDoc>('Session', sessionSchema);
