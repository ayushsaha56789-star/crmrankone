import {
  DATA_RESOURCE_LABELS,
  guessImportField,
  IMPORT_FIELDS,
  IMPORT_MAX_ROWS,
  IMPORT_REQUIRED,
  importCfField,
  importCfKeyOf,
  type CustomFieldDTO,
  type DataResource,
  type ImportResource,
  type ImportFieldDef,
  type Permission,
} from '@rankone/shared';
import { buildXlsxTemplate, type XlsxTemplateColumn } from './xlsx-write';

/**
 * The field each CSV column maps to (by column index), or null for "Don't import".
 * Custom fields are `cf:<key>` (importCfField), the key the import API takes.
 */
export type ColumnMapping = (string | null)[];

/** The parts of a custom field definition the import mapping needs. */
export type ImportCustomField = Pick<
  CustomFieldDTO,
  'key' | 'label' | 'type' | 'options' | 'required' | 'resource' | 'order'
>;

/** A field a column can be imported as, built-in or custom. */
export interface ImportFieldChoice {
  key: string;
  label: string;
  hint?: string;
  custom: boolean;
  /** Custom fields new records must have. */
  required: boolean;
}

export const IMPORT_PERMISSIONS: Record<ImportResource, Permission> = {
  leads: 'leads:import',
  companies: 'companies:import',
  contacts: 'contacts:import',
};

export const EXPORT_PERMISSIONS: Record<DataResource, Permission> = {
  leads: 'leads:export',
  companies: 'companies:export',
  contacts: 'contacts:export',
  deals: 'deals:export',
};

/** Caches an import (or a change to the records) can affect. */
export const IMPORT_INVALIDATES = [
  ['leads'],
  ['companies'],
  ['contacts'],
  ['deals'],
  ['dashboard'],
  ['search'],
] as const;

/** Longest cell the API accepts. */
export const IMPORT_MAX_CELL = 5000;

export function importFields(resource: ImportResource): readonly ImportFieldDef[] {
  return IMPORT_FIELDS[resource] as readonly ImportFieldDef[];
}

const ownFields = (resource: ImportResource, fields: readonly ImportCustomField[]) =>
  fields.filter((f) => f.resource === resource).sort((a, b) => a.order - b.order);

/** How the API reads a custom field's cells, shown under the mapping dropdown. */
export function customImportHint(field: Pick<ImportCustomField, 'type' | 'options'>): string | undefined {
  switch (field.type) {
    case 'number':
      return 'A number, e.g. 1200.5';
    case 'currency':
      return 'An amount, e.g. 1,200.50 or $1,200.50';
    case 'date':
      return 'A date as YYYY-MM-DD';
    case 'checkbox':
      return 'yes / no, true / false or 1 / 0';
    case 'select': {
      const names = field.options.slice(0, 4).map((o) => o.label);
      const more = field.options.length > names.length ? ', …' : '';
      return names.length ? `One of: ${names.join(', ')}${more}` : undefined;
    }
    case 'multiselect':
      return 'Options separated by , ; or |';
    case 'url':
      return 'A web address';
    case 'email':
      return 'An email address';
    default:
      return undefined;
  }
}

/** The resource's custom fields as import targets (`cf:<key>`), in field order. */
export function customImportFields(
  resource: ImportResource,
  fields: readonly ImportCustomField[],
): ImportFieldChoice[] {
  return ownFields(resource, fields).map((f) => ({
    key: importCfField(f.key),
    label: f.label,
    hint: customImportHint(f),
    custom: true,
    required: f.required,
  }));
}

export function fieldLabel(
  resource: ImportResource,
  key: string | null,
  fields: readonly ImportCustomField[] = [],
): string {
  if (!key) return 'Whole row';
  const cf = importCfKeyOf(key);
  if (cf) return fields.find((f) => f.key === cf && f.resource === resource)?.label ?? cf;
  return importFields(resource).find((f) => f.key === key)?.label ?? key;
}

export const columnName = (header: string, index: number) => header.trim() || `Column ${index + 1}`;

/** Header and label comparison that ignores case, spaces, punctuation and accents. */
export function headerKey(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/^cf[.:]/, '')
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Guesses a field for every column; each field is used at most once. Built-in
 * fields are matched first (for every column), then the columns still free are
 * matched to custom fields by label, then by key ("Renewal date",
 * "renewal_date" and "RENEWAL-DATE" all find the "Renewal date" field).
 */
export function autoMap(
  resource: ImportResource,
  headers: readonly string[],
  fields: readonly ImportCustomField[] = [],
): ColumnMapping {
  const used = new Set<string>();
  const mapping = headers.map((header) => {
    const key = guessImportField(resource, header, used);
    if (key) used.add(key);
    return key;
  });
  const own = ownFields(resource, fields);
  if (!own.length) return mapping;
  return mapping.map((key, i) => {
    if (key) return key;
    const wanted = headerKey(headers[i] ?? '');
    if (!wanted) return null;
    const free = own.filter((f) => !used.has(importCfField(f.key)));
    const match =
      free.find((f) => headerKey(f.label) === wanted) ?? free.find((f) => headerKey(f.key) === wanted);
    if (!match) return null;
    const token = importCfField(match.key);
    used.add(token);
    return token;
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
export function missingRequired(resource: ImportResource, mapping: ColumnMapping): string[] {
  const mapped = new Set(mapping.filter((k): k is string => k !== null));
  return IMPORT_REQUIRED[resource]
    .filter((group) => !group.some((key) => mapped.has(key)))
    .map((group) => group.map((key) => fieldLabel(resource, key)).join(' or '));
}

/**
 * Required custom fields, each with whether a column is mapped to it. New
 * records need a value; updates to existing ones don't, so these don't block
 * the import the way the built-in requirements do.
 */
export function requiredCustomFields(
  resource: ImportResource,
  mapping: ColumnMapping,
  fields: readonly ImportCustomField[],
): { key: string; label: string; mapped: boolean }[] {
  const mapped = new Set(mapping);
  return ownFields(resource, fields)
    .filter((f) => f.required)
    .map((f) => ({ key: importCfField(f.key), label: f.label, mapped: mapped.has(importCfField(f.key)) }));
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
 * template has separate first and last name columns. The workspace's custom
 * fields come last, by label.
 */
/** A template column: a built-in field (`field` null) or a custom field. */
export interface TemplateColumn {
  label: string;
  hint?: string;
  field: ImportCustomField | null;
}

/** The columns of a blank import template, in import order. */
export function templateColumns(
  resource: ImportResource,
  fields: readonly ImportCustomField[] = [],
): TemplateColumn[] {
  return [
    ...importFields(resource)
      .filter((f) => f.key !== 'fullName')
      .map((f) => ({ label: f.label, hint: f.hint, field: null })),
    // A label that reads as a built-in column would map there instead, so it's left out.
    ...ownFields(resource, fields)
      .filter((f) => guessImportField(resource, f.label) === null)
      .map((f) => ({ label: f.label, hint: customImportHint(f), field: f })),
  ];
}

export function templateCsv(resource: ImportResource, fields: readonly ImportCustomField[] = []): string {
  return `${csvLine(templateColumns(resource, fields).map((c) => c.label))}\r\n`;
}

/**
 * The same template as an Excel workbook: dropdowns for dropdown and checkbox
 * fields, date-formatted date columns, and each column's hint on selection.
 */
export function templateXlsx(
  resource: ImportResource,
  fields: readonly ImportCustomField[] = [],
): Uint8Array {
  const { plural } = DATA_RESOURCE_LABELS[resource];
  const sentence = (text: string) => (/[.…!?]$/.test(text) ? text : `${text}.`);
  const columns: XlsxTemplateColumn[] = templateColumns(resource, fields).map(({ label, hint, field }) => {
    const required = field?.required ? `Required for new ${plural}.` : '';
    // The dropdown only offers Yes and No, so the hint shouldn't promise more.
    const shown = field?.type === 'checkbox' ? 'Yes or No' : hint;
    const text = [required, shown ? sentence(shown) : ''].filter(Boolean).join(' ');
    return {
      header: label,
      hint: text || undefined,
      choices:
        field?.type === 'select'
          ? field.options.map((o) => o.label)
          : field?.type === 'checkbox'
            ? ['Yes', 'No']
            : undefined,
      date: field?.type === 'date',
    };
  });
  return buildXlsxTemplate(plural.charAt(0).toUpperCase() + plural.slice(1), columns, {
    rows: IMPORT_MAX_ROWS,
  });
}

export const templateFilename = (resource: ImportResource, kind: 'csv' | 'xlsx' = 'csv') =>
  `${DATA_RESOURCE_LABELS[resource].plural}-import-template.${kind}`;
