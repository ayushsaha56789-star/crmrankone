import type { CompanyDTO, CompanyRef } from '@rankone/shared';
import { toUserRef } from '../users/user.mapper.js';
import type { CompanyDoc } from './company.model.js';

/** A company with ownerId/createdBy populated (or null). */
export type PopulatedCompany = Omit<CompanyDoc, 'ownerId' | 'createdBy'> & {
  ownerId: unknown;
  createdBy: unknown;
};

export function toCompanyDTO(
  company: PopulatedCompany,
  counts: { leads: number; contacts: number },
): CompanyDTO {
  return {
    id: String(company._id),
    name: company.name,
    domain: company.domain ?? null,
    website: company.website ?? null,
    linkedinUrl: company.linkedinUrl ?? null,
    industry: company.industry ?? null,
    size: company.size ?? null,
    annualRevenue: company.annualRevenue ?? null,
    phone: company.phone ?? null,
    address: company.address ?? null,
    city: company.city ?? null,
    country: company.country ?? null,
    description: company.description ?? null,
    customFields: { ...(company.customFields ?? {}) },
    tags: company.tags ?? [],
    owner: toUserRef(company.ownerId),
    leadCount: counts.leads,
    contactCount: counts.contacts,
    lastActivityAt: company.lastActivityAt ? company.lastActivityAt.toISOString() : null,
    createdBy: toUserRef(company.createdBy),
    createdAt: company.createdAt.toISOString(),
    updatedAt: company.updatedAt.toISOString(),
  };
}

/** Maps a populated company reference (or anything else) to a CompanyRef. */
export function toCompanyRef(value: unknown): CompanyRef | null {
  if (!value || typeof value !== 'object' || !('name' in value)) return null;
  const c = value as { _id: unknown; name: string; domain?: string | null };
  return { id: String(c._id), name: c.name, domain: c.domain ?? null };
}
