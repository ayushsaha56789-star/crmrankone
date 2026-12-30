import type { LeadDTO } from '@rankone/shared';
import { toCompanyRef } from '../companies/company.mapper.js';
import { fullName, toUserRef } from '../users/user.mapper.js';
import type { LeadDoc } from './lead.model.js';

/** A lead with ownerId/createdBy/companyId populated (or null). */
export type PopulatedLead = Omit<LeadDoc, 'ownerId' | 'createdBy' | 'companyId'> & {
  ownerId: unknown;
  createdBy: unknown;
  companyId: unknown;
};

const USER_REF = 'firstName lastName email';

/** Pass to `.populate()` on any lead query whose results go through toLeadDTO. */
export const LEAD_POPULATE = [
  { path: 'ownerId', select: USER_REF },
  { path: 'createdBy', select: USER_REF },
  { path: 'companyId', select: 'name domain' },
];

export function toLeadDTO(lead: PopulatedLead): LeadDTO {
  return {
    id: String(lead._id),
    firstName: lead.firstName,
    lastName: lead.lastName ?? null,
    fullName: fullName(lead),
    email: lead.email ?? null,
    phone: lead.phone ?? null,
    title: lead.title ?? null,
    companyName: lead.companyName ?? null,
    company: toCompanyRef(lead.companyId),
    website: lead.website ?? null,
    linkedinUrl: lead.linkedinUrl ?? null,
    status: lead.status,
    source: lead.source,
    tags: lead.tags ?? [],
    owner: toUserRef(lead.ownerId),
    value: lead.value ?? null,
    score: lead.score ?? 0,
    city: lead.city ?? null,
    country: lead.country ?? null,
    description: lead.description ?? null,
    customFields: { ...(lead.customFields ?? {}) },
    rank: lead.rank,
    lastActivityAt: lead.lastActivityAt ? lead.lastActivityAt.toISOString() : null,
    createdBy: toUserRef(lead.createdBy),
    createdAt: lead.createdAt.toISOString(),
    updatedAt: lead.updatedAt.toISOString(),
  };
}
