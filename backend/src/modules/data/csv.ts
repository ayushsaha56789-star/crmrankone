/**
 * CSV writing for exports. Cells that a spreadsheet would treat as a formula
 * (=, +, -, @, tab, CR) get a leading apostrophe, so an exported "=HYPERLINK(…)"
 * typed into a lead's name can't run when someone opens the file (CSV injection).
 */
const FORMULA_START = /^[=+\-@\t\r]/;

export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (value instanceof Date) return value.toISOString();
  let text = Array.isArray(value) ? value.join('; ') : String(value);
  if (FORMULA_START.test(text)) text = `'${text}`;
  return /[",\r\n]|^\s|\s$/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function csvRow(values: unknown[]): string {
  return `${values.map(csvCell).join(',')}\r\n`;
}

/** Excel opens UTF-8 CSVs correctly only with a byte-order mark. */
export const CSV_BOM = '\uFEFF';
