import type { OrganizationDTO } from '@rankone/shared';
import type { OrganizationDoc } from './organization.model.js';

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
    createdAt: org.createdAt.toISOString(),
  };
}
