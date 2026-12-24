import type { Request } from 'express';
import { Types } from 'mongoose';
import type { AuditLogDTO, Paginated } from '@rankone/shared';
import { logger } from '../../config/logger.js';
import { runAsSystem } from '../../lib/context.js';
import { clientIp, userAgent } from '../../lib/http.js';
import { toUserRef } from '../users/user.mapper.js';
import { AuditLog, type AuditLogDoc } from './auditLog.model.js';

export interface AuditEntry {
  action: string;
  orgId?: string | Types.ObjectId | null;
  actorId?: string | Types.ObjectId | null;
  req?: Request;
  meta?: Record<string, unknown>;
}

/** Records a security/admin event. Never throws: auditing must not break the request. */
export async function audit({ action, orgId, actorId, req, meta }: AuditEntry): Promise<void> {
  try {
    await runAsSystem(() =>
      AuditLog.create({
        action,
        orgId: orgId ?? null,
        actorId: actorId ?? null,
        ip: req ? clientIp(req) : null,
        userAgent: req ? userAgent(req) : null,
        meta: meta ?? null,
      }),
    );
  } catch (err) {
    logger.error({ err, action }, 'Failed to write audit log');
  }
}

function toAuditDTO(doc: AuditLogDoc & { actorId: unknown }): AuditLogDTO {
  return {
    id: String(doc._id),
    action: doc.action,
    actor: toUserRef(doc.actorId),
    ip: doc.ip,
    userAgent: doc.userAgent,
    meta: doc.meta,
    createdAt: doc.createdAt.toISOString(),
  };
}

export async function listAuditLogs(
  orgId: string,
  query: { page: number; limit: number; action?: string | undefined },
): Promise<Paginated<AuditLogDTO>> {
  // AuditLog isn't tenant-plugin scoped, so the org filter here is mandatory.
  const filter = { orgId: new Types.ObjectId(orgId), ...(query.action ? { action: query.action } : {}) };
  const [totalResults, docs] = await Promise.all([
    AuditLog.countDocuments(filter),
    AuditLog.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .populate('actorId', 'firstName lastName email')
      .lean(),
  ]);
  return {
    results: docs.map((d) => toAuditDTO(d as AuditLogDoc & { actorId: unknown })),
    page: query.page,
    limit: query.limit,
    totalPages: Math.max(1, Math.ceil(totalResults / query.limit)),
    totalResults,
  };
}
