import type { ZodType } from 'zod';
import {
  COMPANY_SIZE_LABELS,
  COMPANY_SIZES,
  companyCreateSchema,
  companyUpdateSchema,
  contactCreateSchema,
  contactUpdateSchema,
  IMPORT_FIELDS,
  importCfField,
  importCfKeyOf,
  LEAD_SOURCE_LABELS,
  LEAD_SOURCES,
  leadCreateSchema,
  leadUpdateSchema,
  validateCustomFields,
  type CompanySize,
  type CustomFieldDTO,
  type CustomFieldShape,
  type CustomFieldValue,
  type ImportResource,
  type LeadSource,
  type LeadStatusDef,
} from '@rankone/shared';

/**
 * Turning raw CSV strings into validated create inputs. Pure functions, so
 * every parsing rule is unit-tested without a database.
 */

export interface FieldIssue {
  field: string | null;
  message: string;
}

export interface TransformedRow {
  /** Candidate input (not yet validated). */
  input: Record<string, unknown>;
  /** Fields that had a value in the CSV. Updates only touch these. */
  provided: Set<string>;
  /** Company to link (leads, contacts), matched by name later. */
  companyName: string | null;
  issues: FieldIssue[];
}

export interface ParseContext {
  leadStatuses: LeadStatusDef[];
  /** Tags added to every row. */
  extraTags: string[];
  /** The resource's custom fields; CSV columns map to them as `cf.<key>`. */
  customFields: CustomFieldDTO[];
}

const FIELD_KEYS: Record<ImportResource, Set<string>> = {
  leads: new Set(IMPORT_FIELDS.leads.map((f) => f.key)),
  companies: new Set(IMPORT_FIELDS.companies.map((f) => f.key)),
  contacts: new Set(IMPORT_FIELDS.contacts.map((f) => f.key)),
};

/** Keys in the submitted rows that aren't import fields (or `cf:<key>` custom fields) for this resource. */
export function unknownFields(
  resource: ImportResource,
  rows: Record<string, string>[],
  customKeys: ReadonlySet<string> = new Set(),
): string[] {
  const unknown = new Set<string>();
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      const custom = importCfKeyOf(key);
      if (custom ? !customKeys.has(custom) : !FIELD_KEYS[resource].has(key)) unknown.add(key);
    }
  }
  return [...unknown];
}

/** "$12,500.00" -> 12500 · "12.500,50" -> 12500.5 · "abc" -> NaN */
export function parseNumber(raw: string): number {
  let v = raw.replace(/[^\d.,-]/g, '');
  if (!/\d/.test(v)) return Number.NaN;
  const lastComma = v.lastIndexOf(',');
  const lastDot = v.lastIndexOf('.');
  if (lastComma > -1 && lastDot > -1) {
    v = lastComma > lastDot ? v.replace(/\./g, '').replace(',', '.') : v.replace(/,/g, '');
  } else if (lastComma > -1) {
    v = /^-?\d{1,3}(,\d{3})+$/.test(v) ? v.replace(/,/g, '') : v.replace(',', '.');
  }
  return Number(v);
}

/** "11-50", "11–50 employees", "35" or "1,200" -> a size bucket, or null. */
export function parseCompanySize(raw: string): CompanySize | null {
  const text = raw.trim().toLowerCase();
  for (const size of COMPANY_SIZES) {
    if (text === size || text === COMPANY_SIZE_LABELS[size].toLowerCase()) return size;
  }
  const compact = text.replace(/[–—]/g, '-').replace(/employees?|people|staff|\s/g, '');
  const range = compact.replace(/,/g, '');
  if ((COMPANY_SIZES as readonly string[]).includes(range)) return range as CompanySize;
  const count = /^(\d+)\+?$/.exec(range)?.[1] ?? /^\d+-(\d+)$/.exec(range)?.[1];
  if (!count) return null;
  const n = Number(count);
  if (n <= 10) return '1-10';
  if (n <= 50) return '11-50';
  if (n <= 200) return '51-200';
  if (n <= 500) return '201-500';
  if (n <= 1000) return '501-1000';
  if (n <= 5000) return '1001-5000';
  return '5001+';
}

/** "Ada Lovelace" -> Ada / Lovelace · "Lovelace, Ada" -> Ada / Lovelace */
export function splitName(full: string): { firstName: string; lastName: string | null } {
  const text = full.replace(/\s+/g, ' ').trim();
  if (text.includes(',')) {
    const [last, first] = text.split(',', 2).map((s) => s.trim());
    if (first && last) return { firstName: first, lastName: last };
  }
  const [first = '', ...rest] = text.split(' ');
  return { firstName: first, lastName: rest.join(' ') || null };
}

export function splitTags(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(/[,;|]/)
    .map((t) => t.trim())
    .filter(Boolean);
}

const normaliseKey = (v: string) =>
  v
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');

export function matchStatus(raw: string, statuses: LeadStatusDef[]): string | null {
  const key = normaliseKey(raw);
  const label = raw.trim().toLowerCase();
  return statuses.find((s) => s.key === key || s.label.toLowerCase() === label)?.key ?? null;
}

export function matchSource(raw: string): LeadSource | null {
  const key = normaliseKey(raw);
  const label = raw.trim().toLowerCase();
  return LEAD_SOURCES.find((s) => s === key || LEAD_SOURCE_LABELS[s].toLowerCase() === label) ?? null;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function isoDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null;
  }
  return date.toISOString().slice(0, 10);
}

/**
 * "2026-03-12", "2026/03/12", "2026-03-12T09:00:00Z", "12 Mar 2026" or
 * "March 12, 2026" -> "2026-03-12". Day/month-first numbers ("03/12/2026") are
 * ambiguous between countries, so they're refused rather than guessed.
 */
export function parseDateCell(raw: string): string | null {
  const text = raw.trim().toLowerCase();
  const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[t\s].*)?$/.exec(text);
  if (iso) return isoDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const month = (name: string) => MONTHS.indexOf(name.slice(0, 3)) + 1;
  const dayFirst = /^(\d{1,2})(?:st|nd|rd|th)?[\s-]+([a-z]{3,9})\.?,?[\s-]+(\d{4})$/.exec(text);
  if (dayFirst && month(dayFirst[2]!) > 0) {
    return isoDate(Number(dayFirst[3]), month(dayFirst[2]!), Number(dayFirst[1]));
  }
  const monthFirst = /^([a-z]{3,9})\.?[\s-]+(\d{1,2})(?:st|nd|rd|th)?,?[\s-]+(\d{4})$/.exec(text);
  if (monthFirst && month(monthFirst[1]!) > 0) {
    return isoDate(Number(monthFirst[3]), month(monthFirst[1]!), Number(monthFirst[2]));
  }
  return null;
}

const TRUE_WORDS = new Set(['yes', 'y', 'true', '1', 'x', 'checked', 'on', '✓', '✔']);
const FALSE_WORDS = new Set(['no', 'n', 'false', '0', 'unchecked', 'off', '-']);

/** One CSV cell for a custom field -> its stored form, or a readable problem. */
export function parseCustomCell(
  def: Pick<CustomFieldShape, 'label' | 'type' | 'options'>,
  raw: string,
): { value: CustomFieldValue } | { error: string } {
  const text = raw.trim();
  const quoted = `"${text.slice(0, 40)}"`;
  const option = (cell: string) => {
    const wanted = cell.trim().toLowerCase();
    return def.options.find((o) => o.key === wanted || o.label.toLowerCase() === wanted)?.key;
  };
  switch (def.type) {
    case 'number':
    case 'currency': {
      const n = parseNumber(text);
      return Number.isNaN(n) ? { error: `${quoted} isn't a number` } : { value: n };
    }
    case 'date': {
      const date = parseDateCell(text);
      return date ? { value: date } : { error: `${quoted} isn't a date (use YYYY-MM-DD)` };
    }
    case 'checkbox': {
      const word = text.toLowerCase();
      if (TRUE_WORDS.has(word)) return { value: true };
      if (FALSE_WORDS.has(word)) return { value: false };
      return { error: `${quoted} isn't yes or no` };
    }
    case 'select': {
      const key = option(text);
      return key ? { value: key } : { error: `${quoted} isn't an option of ${def.label}` };
    }
    case 'multiselect': {
      const parts = text
        .split(/[,;|]/)
        .map((p) => p.trim())
        .filter(Boolean);
      const keys: string[] = [];
      for (const part of parts) {
        const key = option(part);
        if (!key) return { error: `"${part.slice(0, 40)}" isn't an option of ${def.label}` };
        if (!keys.includes(key)) keys.push(key);
      }
      return { value: keys };
    }
    default:
      return { value: text };
  }
}

/** Trims every cell and drops empty ones. */
function clean(row: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(row)) {
    const v = value.trim();
    if (v) out[key] = v;
  }
  return out;
}

function names(row: Record<string, string>, input: Record<string, unknown>) {
  const split = row.fullName ? splitName(row.fullName) : null;
  const firstName = row.firstName ?? split?.firstName;
  const lastName = row.lastName ?? (row.firstName ? undefined : (split?.lastName ?? undefined));
  if (firstName) input.firstName = firstName;
  if (lastName) input.lastName = lastName;
}

const copy = (row: Record<string, string>, input: Record<string, unknown>, keys: string[]) => {
  for (const key of keys) if (row[key] !== undefined) input[key] = row[key];
};

const SCHEMAS: Record<ImportResource, { create: ZodType; update: ZodType }> = {
  leads: { create: leadCreateSchema, update: leadUpdateSchema },
  companies: { create: companyCreateSchema, update: companyUpdateSchema },
  contacts: { create: contactCreateSchema, update: contactUpdateSchema },
};

/** Raw CSV strings -> candidate input. Parsing problems become issues; nothing is validated yet. */
export function transformRow(
  resource: ImportResource,
  raw: Record<string, string>,
  ctx: ParseContext,
): TransformedRow {
  const row = clean(raw);
  const provided = new Set(Object.keys(row));
  if (provided.has('fullName')) provided.add('firstName').add('lastName');
  const issues: FieldIssue[] = [];
  const input: Record<string, unknown> = {};
  const tags = [...splitTags(row.tags), ...ctx.extraTags];
  if (tags.length) input.tags = tags;

  const custom: Record<string, CustomFieldValue> = {};
  for (const def of ctx.customFields) {
    const cell = row[importCfField(def.key)];
    if (cell === undefined) continue;
    const parsed = parseCustomCell(def, cell);
    if ('error' in parsed) issues.push({ field: importCfField(def.key), message: parsed.error });
    else custom[def.key] = parsed.value;
  }
  if (Object.keys(custom).length) input.customFields = custom;

  const number = (field: string) => {
    const value = row[field];
    if (value === undefined) return;
    const n = parseNumber(value);
    if (Number.isNaN(n)) issues.push({ field, message: `"${value.slice(0, 40)}" isn't a number` });
    else input[field] = n;
  };

  let companyName: string | null = null;
  if (resource === 'leads') {
    names(row, input);
    copy(row, input, [
      'email',
      'phone',
      'title',
      'companyName',
      'website',
      'linkedinUrl',
      'city',
      'country',
      'description',
    ]);
    companyName = row.companyName ?? null;
    if (row.status !== undefined) {
      const status = matchStatus(row.status, ctx.leadStatuses);
      if (status) input.status = status;
      else issues.push({ field: 'status', message: `Unknown status "${row.status.slice(0, 40)}"` });
    }
    if (row.source !== undefined) {
      const source = matchSource(row.source);
      if (source) input.source = source;
      else issues.push({ field: 'source', message: `Unknown source "${row.source.slice(0, 40)}"` });
    }
    number('value');
  } else if (resource === 'contacts') {
    names(row, input);
    copy(row, input, [
      'email',
      'phone',
      'mobile',
      'jobTitle',
      'department',
      'linkedinUrl',
      'city',
      'country',
      'description',
    ]);
    companyName = row.companyName ?? null;
  } else {
    copy(row, input, [
      'name',
      'domain',
      'website',
      'linkedinUrl',
      'industry',
      'phone',
      'address',
      'city',
      'country',
      'description',
    ]);
    if (row.size !== undefined) {
      const size = parseCompanySize(row.size);
      if (size) input.size = size;
      else issues.push({ field: 'size', message: `"${row.size.slice(0, 40)}" isn't a company size` });
    }
    number('annualRevenue');
  }
  return { input, provided, companyName, issues };
}

/**
 * Validates a transformed row with the resource's create schema (new record)
 * or update schema (fills in an existing one, so no field is required).
 */
export function validateRow(
  resource: ImportResource,
  input: Record<string, unknown>,
  mode: 'create' | 'update',
  customFields: readonly CustomFieldShape[] = [],
): { data: Record<string, unknown> | null; issues: FieldIssue[] } {
  const candidate =
    mode === 'create' && resource === 'leads' && !input.source ? { ...input, source: 'import' } : input;
  const result = SCHEMAS[resource][mode].safeParse(candidate);
  // Custom field values are checked against their definitions (required fields on new rows).
  const custom = validateCustomFields(
    customFields,
    (candidate.customFields as Record<string, unknown> | undefined) ?? {},
    mode,
  );
  const customIssues = Object.entries(custom.errors).map(([path, messages]) => ({
    field: importCfField(path.slice('customFields.'.length)),
    message: messages[0] ?? 'Invalid value',
  }));
  if (result.success && !customIssues.length) {
    const data = result.data as Record<string, unknown>;
    if (Object.keys(custom.values).length) data.customFields = custom.values;
    else delete data.customFields;
    return { data, issues: [] };
  }
  if (result.success) return { data: null, issues: customIssues };
  const issues = result.error.issues.map((issue) => {
    const field = issue.path.length ? String(issue.path[0]) : null;
    const missing = field && candidate[field] === undefined;
    const message =
      missing && (field === 'firstName' || field === 'name')
        ? `${field === 'name' ? 'Company name' : 'First name'} is empty`
        : issue.message;
    return { field, message };
  });
  return { data: null, issues: [...issues, ...customIssues] };
}
