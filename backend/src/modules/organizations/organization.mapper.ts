import {
  DEFAULT_LOST_REASONS,
  DEFAULT_WON_REASONS,
  type DealSettings,
  type OrganizationDTO,
} from '@rankone/shared';
import type { OrganizationDoc } from './organization.model.js';

/** Deal settings with defaults for workspaces created before deals existed. */
export function toDealSettings(stored: Partial<DealSettings> | null | undefined): DealSettings {
  return {
    lostReasons: [...(stored?.lostReasons ?? DEFAULT_LOST_REASONS)],
    wonReasons: [...(stored?.wonReasons ?? DEFAULT_WON_REASONS)],
    requireLostReason: stored?.requireLostReason ?? true,
  };
}

export function toOrganizationDTO(org: OrganizationDoc): OrganizationDTO {
  return {
    id: String(org._id),
    name: org.name,
    slug: org.slug,
    plan: org.plan,
    timezone: org.timezone,
    currency: org.currency,
    leadStatuses: org.leadStatuses.map(({ key, label, color, category }) => ({
      key,
      label,
      color,
      category,
    })),
    dealSettings: toDealSettings(org.dealSettings),
    createdAt: org.createdAt.toISOString(),
  };
}
