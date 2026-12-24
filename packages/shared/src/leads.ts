export const LEAD_STATUS_CATEGORIES = ['open', 'won', 'lost'] as const;
export type LeadStatusCategory = (typeof LEAD_STATUS_CATEGORIES)[number];

export interface LeadStatusDef {
  key: string;
  label: string;
  color: string;
  category: LeadStatusCategory;
}

/** Seeded into each new workspace; admins can rename, recolour and reorder them. */
export const DEFAULT_LEAD_STATUSES: LeadStatusDef[] = [
  { key: 'new', label: 'New', color: '#6366f1', category: 'open' },
  { key: 'contacted', label: 'Contacted', color: '#0ea5e9', category: 'open' },
  { key: 'engaged', label: 'Engaged', color: '#14b8a6', category: 'open' },
  { key: 'qualified', label: 'Qualified', color: '#8b5cf6', category: 'open' },
  { key: 'nurturing', label: 'Nurturing', color: '#f59e0b', category: 'open' },
  { key: 'converted', label: 'Converted', color: '#10b981', category: 'won' },
  { key: 'unqualified', label: 'Unqualified', color: '#ef4444', category: 'lost' },
];

export const LEAD_SOURCES = [
  'manual',
  'import',
  'linkedin',
  'website',
  'referral',
  'event',
  'ai_assistant',
  'other',
] as const;
export type LeadSource = (typeof LEAD_SOURCES)[number];

export const LEAD_SOURCE_LABELS: Record<LeadSource, string> = {
  manual: 'Manual',
  import: 'Import',
  linkedin: 'LinkedIn',
  website: 'Website',
  referral: 'Referral',
  event: 'Event',
  ai_assistant: 'AI assistant',
  other: 'Other',
};

/** Fields the lead list can be sorted by. Anything else is rejected by validation. */
export const LEAD_SORT_FIELDS = [
  'createdAt',
  'updatedAt',
  'firstName',
  'lastName',
  'companyName',
  'value',
  'score',
  'status',
  'lastActivityAt',
] as const;
export type LeadSortField = (typeof LEAD_SORT_FIELDS)[number];
