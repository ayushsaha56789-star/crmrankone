import type { Request } from 'express';
import type { z } from 'zod';
import type { DealSettings, LeadStatusDef, OrganizationDTO, updateOrganizationSchema } from '@rankone/shared';
import { cache } from '../../lib/cache.js';
import { runAsSystem } from '../../lib/context.js';
import { ApiError } from '../../lib/errors.js';
import { audit } from '../audit/audit.service.js';
import type { Principal } from '../auth/principal.js';
import { Lead } from '../leads/lead.model.js';
import { toOrganizationDTO } from './organization.mapper.js';
import { Organization } from './organization.model.js';

type UpdateOrganization = z.output<typeof updateOrganizationSchema>;

const settingsKey = (orgId: string) => `org-settings:${orgId}`;

export interface OrgSettings {
  name: string;
  plan: OrganizationDTO['plan'];
  timezone: string;
  currency: string;
  leadStatuses: LeadStatusDef[];
  dealSettings: DealSettings;
}

/** Workspace settings used on hot paths (status validation, dashboards). Cached for 5 minutes. */
export async function getOrgSettings(orgId: string): Promise<OrgSettings> {
  const cached = await cache().get<OrgSettings>(settingsKey(orgId));
  if (cached) return cached;
  const org = await getOrganization(orgId);
  const settings: OrgSettings = {
    name: org.name,
    plan: org.plan,
    timezone: org.timezone,
    currency: org.currency,
    leadStatuses: org.leadStatuses,
    dealSettings: org.dealSettings,
  };
  await cache().set(settingsKey(orgId), settings, 300);
  return settings;
}

export async function getOrganization(orgId: string): Promise<OrganizationDTO> {
  const org = await runAsSystem(() => Organization.findById(orgId).lean());
  if (!org) throw ApiError.notFound('Organization');
  return toOrganizationDTO(org);
}

export async function updateOrganization(
  principal: Principal,
  input: UpdateOrganization,
  req: Request,
): Promise<OrganizationDTO> {
  if (input.leadStatuses) {
    const current = await getOrgSettings(principal.orgId);
    const kept = new Set(input.leadStatuses.map((s) => s.key));
    const removed = current.leadStatuses.filter((s) => !kept.has(s.key));
    if (removed.length) {
      const inUse = await Lead.aggregate<{ _id: string; count: number }>([
        { $match: { status: { $in: removed.map((s) => s.key) } } },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]);
      if (inUse.length) {
        const labels = inUse.map((u) => current.leadStatuses.find((s) => s.key === u._id)?.label ?? u._id);
        throw ApiError.conflict(
          `Move leads out of ${labels.map((l) => `"${l}"`).join(', ')} before removing it.`,
          {
            statuses: inUse,
          },
        );
      }
    }
  }
  // Deal settings change key by key, so saving the reasons never resets the toggle.
  const { dealSettings, ...rest } = input;
  const $set: Record<string, unknown> = { ...rest };
  for (const [key, value] of Object.entries(dealSettings ?? {})) $set[`dealSettings.${key}`] = value;
  const org = await runAsSystem(() =>
    Organization.findByIdAndUpdate(
      principal.orgId,
      { $set },
      { returnDocument: 'after', runValidators: true },
    ).lean(),
  );
  if (!org) throw ApiError.notFound('Organization');
  await cache().del(settingsKey(principal.orgId));
  await audit({
    action: 'organization.updated',
    orgId: principal.orgId,
    actorId: principal.userId,
    req,
    meta: { changes: Object.keys(input) },
  });
  return toOrganizationDTO(org);
}
