import { IMPORT_MAX_FILE_BYTES, IMPORT_MAX_ROWS } from '@rankone/shared';
import Papa from 'papaparse';

export interface ParsedCsv {
  headers: string[];
  rows: Record<string, string>[];
  /** Non-fatal problems worth showing (e.g. characters that didn't decode). */
  warnings: string[];
}

/** A problem with the file itself; the message is written for the user. */
export class CsvError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CsvError';
  }
}

const mb = (bytes: number) => `${Math.round(bytes / (1024 * 1024))} MB`;

/** Parses CSV text with a header row. The delimiter (comma, semicolon, tab, …) is detected. */
export function parseCsvText(text: string): ParsedCsv {
  const clean = text.replace(/^\uFEFF/, '');
  const result = Papa.parse<Record<string, unknown>>(clean, {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: (header) => header.replace(/^\uFEFF/, '').trim(),
  });
  const headers = result.meta.fields ?? [];
  if (!headers.length || headers.every((h) => !h)) {
    throw new CsvError("We couldn't find column names. The first row should name each column.");
  }
  const rows = result.data.map((record) => {
    const row: Record<string, string> = {};
    for (const header of headers) {
      const value = record[header];
      row[header] = typeof value === 'string' ? value : '';
    }
    return row;
  });
  const warnings: string[] = [];
  if (clean.includes('\uFFFD')) {
    warnings.push(
      "Some characters couldn't be read. If names look wrong, save the file as “CSV UTF-8” and try again.",
    );
  }
  return { headers, rows, warnings };
}

/** Reads and checks a CSV file chosen by the user. Throws CsvError with a friendly message. */
export async function readCsvFile(file: File): Promise<ParsedCsv> {
  if (file.size === 0) throw new CsvError('This file is empty.');
  if (file.size > IMPORT_MAX_FILE_BYTES) {
    throw new CsvError(
      `This file is larger than ${mb(IMPORT_MAX_FILE_BYTES)}. Split it and import each part.`,
    );
  }
  const text = await file.text();
  // Spreadsheets saved in their own format start with a zip ("PK") or OLE header.
  if (text.startsWith('PK') || text.includes('\u0000')) {
    throw new CsvError('This looks like a spreadsheet file, not a CSV. Save it as CSV first.');
  }
  if (!text.trim()) throw new CsvError('This file is empty.');
  const parsed = parseCsvText(text);
  if (!parsed.rows.length) throw new CsvError('This file has column names but no rows.');
  if (parsed.rows.length > IMPORT_MAX_ROWS) {
    throw new CsvError(
      `This file has ${parsed.rows.length.toLocaleString('en-US')} rows. Import at most ${IMPORT_MAX_ROWS.toLocaleString('en-US')} at a time: split the file and import each part.`,
    );
  }
  return parsed;
}
