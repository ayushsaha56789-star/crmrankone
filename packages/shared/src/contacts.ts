/** Fields the contact list can be sorted by. */
export const CONTACT_SORT_FIELDS = [
  'createdAt',
  'updatedAt',
  'firstName',
  'lastName',
  'email',
  'jobTitle',
  'lastActivityAt',
] as const;
export type ContactSortField = (typeof CONTACT_SORT_FIELDS)[number];
