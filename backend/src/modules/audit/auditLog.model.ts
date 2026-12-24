import { model, Schema, type Types } from 'mongoose';

/**
 * Security/admin audit trail. Not tenant-plugin scoped because some events
 * (failed logins for unknown emails) have no tenant. The audit service always
 * filters reads by the caller's orgId. Kept for one year.
 */
export interface AuditLogDoc {
  _id: Types.ObjectId;
  orgId: Types.ObjectId | null;
  actorId: Types.ObjectId | null;
  action: string;
  ip: string | null;
  userAgent: string | null;
  meta: Record<string, unknown> | null;
  createdAt: Date;
}

const auditLogSchema = new Schema<AuditLogDoc>(
  {
    orgId: { type: Schema.Types.ObjectId, ref: 'Organization', default: null },
    actorId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    action: { type: String, required: true },
    ip: { type: String, default: null },
    userAgent: { type: String, default: null },
    meta: { type: Schema.Types.Mixed, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

auditLogSchema.index({ orgId: 1, createdAt: -1 });
auditLogSchema.index({ orgId: 1, action: 1, createdAt: -1 });
auditLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 365 });

export const AuditLog = model<AuditLogDoc>('AuditLog', auditLogSchema);
