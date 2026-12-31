/**
 * Record lists with saved views, custom fields, column layouts and CSV export.
 */
export const DATA_RESOURCES = ['leads', 'companies', 'contacts', 'deals'] as const;
export type DataResource = (typeof DATA_RESOURCES)[number];

export const DATA_RESOURCE_LABELS: Record<DataResource, { singular: string; plural: string }> = {
  leads: { singular: 'lead', plural: 'leads' },
  companies: { singular: 'company', plural: 'companies' },
  contacts: { singular: 'contact', plural: 'contacts' },
  deals: { singular: 'deal', plural: 'deals' },
};

/** Lists that can also be imported from a spreadsheet. */
export const IMPORT_RESOURCES = ['leads', 'companies', 'contacts'] as const;
export type ImportResource = (typeof IMPORT_RESOURCES)[number];

export function isImportResource(resource: DataResource): resource is ImportResource {
  return (IMPORT_RESOURCES as readonly string[]).includes(resource);
}

// ── Saved views ────────────────────────────────────────────────────────────

/** Views one person can save per list. */
export const SAVED_VIEW_MAX_PER_USER = 25;

// ── Import ─────────────────────────────────────────────────────────────────

/** Rows per import request. The web app parses the CSV and sends mapped rows as JSON. */
export const IMPORT_MAX_ROWS = 5000;
/** Largest CSV the web app will read. */
export const IMPORT_MAX_FILE_BYTES = 5 * 1024 * 1024;

export const IMPORT_DUPLICATE_MODES = ['skip', 'update'] as const;
export type ImportDuplicateMode = (typeof IMPORT_DUPLICATE_MODES)[number];

export interface ImportFieldDef {
  key: string;
  label: string;
  /** Lower-case column headers that map to this field automatically. */
  aliases: readonly string[];
  hint?: string;
}

const name = {
  firstName: {
    key: 'firstName',
    label: 'First name',
    aliases: ['first name', 'firstname', 'first', 'given name', 'forename'],
  },
  lastName: {
    key: 'lastName',
    label: 'Last name',
    aliases: ['last name', 'lastname', 'last', 'surname', 'family name'],
  },
  fullName: {
    key: 'fullName',
    label: 'Full name',
    aliases: ['name', 'full name', 'fullname', 'contact name', 'lead name', 'person'],
    hint: 'Split into first and last name',
  },
  email: {
    key: 'email',
    label: 'Email',
    aliases: ['email', 'email address', 'e-mail', 'work email', 'mail', 'business email'],
  },
} as const satisfies Record<string, ImportFieldDef>;

const place = {
  city: { key: 'city', label: 'City', aliases: ['city', 'town', 'location'] },
  country: { key: 'country', label: 'Country', aliases: ['country', 'country name', 'nation'] },
  tags: {
    key: 'tags',
    label: 'Tags',
    aliases: ['tags', 'tag', 'labels', 'label'],
    hint: 'Separate several with commas or semicolons',
  },
  description: {
    key: 'description',
    label: 'Notes',
    aliases: ['description', 'notes', 'note', 'about', 'comments', 'bio'],
  },
} as const satisfies Record<string, ImportFieldDef>;

const linkedin = {
  key: 'linkedinUrl',
  label: 'LinkedIn',
  aliases: ['linkedin', 'linkedin url', 'linkedin profile', 'person linkedin url', 'company linkedin url'],
} as const satisfies ImportFieldDef;

const website = {
  key: 'website',
  label: 'Website',
  aliases: ['website', 'web site', 'url', 'company website', 'site', 'homepage'],
} as const satisfies ImportFieldDef;

export const IMPORT_FIELDS = {
  leads: [
    name.firstName,
    name.lastName,
    name.fullName,
    name.email,
    {
      key: 'phone',
      label: 'Phone',
      aliases: ['phone', 'phone number', 'telephone', 'tel', 'mobile', 'mobile phone', 'cell'],
    },
    { key: 'title', label: 'Job title', aliases: ['title', 'job title', 'position', 'role', 'designation'] },
    {
      key: 'companyName',
      label: 'Company',
      aliases: [
        'company',
        'company name',
        'organization',
        'organisation',
        'account',
        'account name',
        'employer',
      ],
      hint: 'Linked to an existing company with the same name',
    },
    website,
    linkedin,
    {
      key: 'status',
      label: 'Status',
      aliases: ['status', 'lead status', 'stage'],
      hint: 'A status name from your workspace',
    },
    { key: 'source', label: 'Source', aliases: ['source', 'lead source', 'channel', 'origin'] },
    {
      key: 'value',
      label: 'Deal value',
      aliases: ['value', 'deal value', 'amount', 'deal size', 'potential'],
    },
    place.tags,
    place.city,
    place.country,
    place.description,
  ],
  companies: [
    {
      key: 'name',
      label: 'Company name',
      aliases: ['name', 'company', 'company name', 'organization', 'organisation', 'account', 'account name'],
    },
    { key: 'domain', label: 'Domain', aliases: ['domain', 'company domain', 'email domain'] },
    website,
    linkedin,
    { key: 'industry', label: 'Industry', aliases: ['industry', 'sector', 'vertical'] },
    {
      key: 'size',
      label: 'Company size',
      aliases: ['size', 'company size', 'employees', 'employee count', 'headcount', 'number of employees'],
      hint: 'A range like 11-50, or a number of employees',
    },
    {
      key: 'annualRevenue',
      label: 'Annual revenue',
      aliases: ['annual revenue', 'revenue', 'turnover', 'arr'],
    },
    { key: 'phone', label: 'Phone', aliases: ['phone', 'phone number', 'telephone', 'tel', 'company phone'] },
    { key: 'address', label: 'Address', aliases: ['address', 'street', 'street address', 'address line 1'] },
    place.city,
    place.country,
    place.tags,
    place.description,
  ],
  contacts: [
    name.firstName,
    name.lastName,
    name.fullName,
    name.email,
    { key: 'phone', label: 'Phone', aliases: ['phone', 'phone number', 'telephone', 'tel', 'work phone'] },
    { key: 'mobile', label: 'Mobile', aliases: ['mobile', 'mobile phone', 'cell', 'cell phone'] },
    {
      key: 'jobTitle',
      label: 'Job title',
      aliases: ['title', 'job title', 'position', 'role', 'designation'],
    },
    { key: 'department', label: 'Department', aliases: ['department', 'team', 'division', 'function'] },
    {
      key: 'companyName',
      label: 'Company',
      aliases: [
        'company',
        'company name',
        'organization',
        'organisation',
        'account',
        'account name',
        'employer',
      ],
      hint: 'Linked to an existing company with the same name',
    },
    linkedin,
    place.city,
    place.country,
    place.tags,
    place.description,
  ],
} as const satisfies Record<ImportResource, readonly ImportFieldDef[]>;

export type ImportFieldKey<R extends ImportResource> = (typeof IMPORT_FIELDS)[R][number]['key'];

/**
 * Import rows name a custom field `cf:<key>`. (Elsewhere it's `cf.<key>`, but
 * request bodies can't have dotted keys: the API rejects them as a NoSQL-injection guard.)
 */
export const IMPORT_CF_PREFIX = 'cf:';
export const importCfField = (key: string) => `${IMPORT_CF_PREFIX}${key}`;
/** "cf:tier" -> "tier"; null for built-in fields. */
export function importCfKeyOf(field: string): string | null {
  if (!field.startsWith(IMPORT_CF_PREFIX)) return null;
  const key = field.slice(IMPORT_CF_PREFIX.length);
  return /^[a-z][a-z0-9_]{0,39}$/.test(key) ? key : null;
}

/** At least one field of each group must be mapped (e.g. a first name or a full name). */
export const IMPORT_REQUIRED: Record<ImportResource, readonly (readonly string[])[]> = {
  leads: [['firstName', 'fullName']],
  companies: [['name']],
  contacts: [['firstName', 'fullName']],
};

/** How an imported row is matched to an existing record. */
export const IMPORT_MATCH_LABEL: Record<ImportResource, string> = {
  leads: 'email',
  companies: 'domain or name',
  contacts: 'email',
};

/**
 * Picks the field for a CSV header ("E-mail Address" -> "email"), or null.
 * Exact alias matches win; `used` keys are skipped so two columns never map to one field.
 */
export function guessImportField(
  resource: ImportResource,
  header: string,
  used: ReadonlySet<string> = new Set(),
): string | null {
  const norm = header
    .toLowerCase()
    .replace(/[_\-.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!norm) return null;
  const fields = IMPORT_FIELDS[resource] as readonly ImportFieldDef[];
  for (const field of fields) {
    if (used.has(field.key)) continue;
    if (field.key.toLowerCase() === norm.replace(/ /g, '') || field.aliases.includes(norm)) return field.key;
  }
  return null;
}

// ── Export ─────────────────────────────────────────────────────────────────

/** Rows per CSV export. Narrow the filters for more. */
export const EXPORT_MAX_ROWS = 50_000;

// ── Search ─────────────────────────────────────────────────────────────────

export const SEARCH_TYPES = ['lead', 'deal', 'company', 'contact', 'task', 'note', 'file'] as const;
export type SearchType = (typeof SEARCH_TYPES)[number];

export const SEARCH_TYPE_LABELS: Record<SearchType, string> = {
  lead: 'Leads',
  deal: 'Deals',
  company: 'Companies',
  contact: 'Contacts',
  task: 'Tasks',
  note: 'Notes',
  file: 'Files',
};
