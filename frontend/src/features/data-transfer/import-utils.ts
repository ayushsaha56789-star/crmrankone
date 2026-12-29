import {
  DATA_RESOURCE_LABELS,
  guessImportField,
  IMPORT_FIELDS,
  IMPORT_REQUIRED,
  type DataResource,
  type ImportFieldDef,
  type Permission,
} from '@rankone/shared';

/** The field each CSV column maps to (by column index), or null for "Don't import". */
export type ColumnMapping = (string | null)[];

export const DATA_PERMISSIONS: Record<DataResource, { import: Permission; export: Permission }> = {
  leads: { import: 'leads:import', export: 'leads:export' },
  companies: { import: 'companies:import', export: 'companies:export' },
  contacts: { import: 'contacts:import', export: 'contacts:export' },
};

/** Caches an import (or a change to the records) can affect. */
export const IMPORT_INVALIDATES = [
  ['leads'],
  ['companies'],
  ['contacts'],
  ['dashboard'],
  ['search'],
] as const;

/** Longest cell the API accepts. */
export const IMPORT_MAX_CELL = 5000;

export function importFields(resource: DataResource): readonly ImportFieldDef[] {
  return IMPORT_FIELDS[resource] as readonly ImportFieldDef[];
}

export function fieldLabel(resource: DataResource, key: string | null): string {
  if (!key) return 'Whole row';
  return importFields(resource).find((f) => f.key === key)?.label ?? key;
}

export const columnName = (header: string, index: number) => header.trim() || `Column ${index + 1}`;

/** Guesses a field for every column, in order; each field is used at most once. */
export function autoMap(resource: DataResource, headers: readonly string[]): ColumnMapping {
  const used = new Set<string>();
  return headers.map((header) => {
    const key = guessImportField(resource, header, used);
    if (key) used.add(key);
    return key;
  });
}

/** Maps `column` to `key`, taking the field away from any other column that had it. */
export function assignField(mapping: ColumnMapping, column: number, key: string | null): ColumnMapping {
  return mapping.map((current, i) => {
    if (i === column) return key;
    return key !== null && current === key ? null : current;
  });
}

/** Required groups not yet covered, as labels ("First name or Full name"). */
export function missingRequired(resource: DataResource, mapping: ColumnMapping): string[] {
  const mapped = new Set(mapping.filter((k): k is string => k !== null));
  return IMPORT_REQUIRED[resource]
    .filter((group) => !group.some((key) => mapped.has(key)))
    .map((group) => group.map((key) => fieldLabel(resource, key)).join(' or '));
}

/**
 * Turns parsed CSV records into the API's rows: mapped field keys only, raw
 * trimmed strings, empty cells left out. Row order (and so row numbers) is kept.
 */
export function buildRows(
  records: readonly Record<string, string | undefined>[],
  headers: readonly string[],
  mapping: ColumnMapping,
): Record<string, string>[] {
  return records.map((record) => {
    const row: Record<string, string> = {};
    headers.forEach((header, i) => {
      const key = mapping[i];
      if (!key) return;
      const value = (record[header] ?? '').trim();
      if (value !== '') row[key] = value;
    });
    return row;
  });
}

/** The first cell longer than the API accepts, as a 1-based row number and field, or null. */
export function findOversizedCell(
  rows: readonly Record<string, string>[],
): { row: number; field: string } | null {
  for (let i = 0; i < rows.length; i++) {
    for (const [field, value] of Object.entries(rows[i]!)) {
      if (value.length > IMPORT_MAX_CELL) return { row: i + 1, field };
    }
  }
  return null;
}

/** First distinct non-empty values of a column, for the mapping preview. */
export function sampleValues(
  records: readonly Record<string, string | undefined>[],
  header: string,
  max = 3,
): string[] {
  const out: string[] = [];
  for (const record of records) {
    const value = (record[header] ?? '').trim();
    if (value && !out.includes(value)) out.push(value.length > 60 ? `${value.slice(0, 57)}…` : value);
    if (out.length === max) break;
  }
  return out;
}

/** One CSV cell, quoted when needed (RFC 4180). */
export function csvCell(value: string): string {
  return /[",\r\n]|^\s|\s$/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export const csvLine = (cells: readonly string[]) => cells.map(csvCell).join(',');

/**
 * Header row people can fill in. Labels map straight back to their fields, so
 * a filled-in template needs no manual mapping. "Full name" is left out: the
 * template has separate first and last name columns.
 */
export function templateCsv(resource: DataResource): string {
  const labels = importFields(resource)
    .filter((f) => f.key !== 'fullName')
    .map((f) => f.label);
  return `${csvLine(labels)}\r\n`;
}

export const templateFilename = (resource: DataResource) =>
  `${DATA_RESOURCE_LABELS[resource].plural}-import-template.csv`;
