import type { ContactDTO } from '@rankone/shared';
import { toCompanyRef } from '../companies/company.mapper.js';
import { fullName, toUserRef } from '../users/user.mapper.js';
import type { ContactDoc } from './contact.model.js';

/** A contact with ownerId/createdBy/companyId populated (or null). */
export type PopulatedContact = Omit<ContactDoc, 'ownerId' | 'createdBy' | 'companyId'> & {
  ownerId: unknown;
  createdBy: unknown;
  companyId: unknown;
};

const USER_REF = 'firstName lastName email';

export const CONTACT_POPULATE = [
  { path: 'ownerId', select: USER_REF },
  { path: 'createdBy', select: USER_REF },
  { path: 'companyId', select: 'name domain' },
];

export function toContactDTO(contact: PopulatedContact): ContactDTO {
  return {
    id: String(contact._id),
    firstName: contact.firstName,
    lastName: contact.lastName ?? null,
    fullName: fullName(contact),
    email: contact.email ?? null,
    phone: contact.phone ?? null,
    mobile: contact.mobile ?? null,
    jobTitle: contact.jobTitle ?? null,
    department: contact.department ?? null,
    linkedinUrl: contact.linkedinUrl ?? null,
    company: toCompanyRef(contact.companyId),
    city: contact.city ?? null,
    country: contact.country ?? null,
    description: contact.description ?? null,
    customFields: { ...(contact.customFields ?? {}) },
    tags: contact.tags ?? [],
    owner: toUserRef(contact.ownerId),
    lastActivityAt: contact.lastActivityAt ? contact.lastActivityAt.toISOString() : null,
    createdBy: toUserRef(contact.createdBy),
    createdAt: contact.createdAt.toISOString(),
    updatedAt: contact.updatedAt.toISOString(),
  };
}
