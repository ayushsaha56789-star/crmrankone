import { IMPORT_MAX_FILE_BYTES, IMPORT_MAX_ROWS } from '@rankone/shared';
import Papa from 'papaparse';
import { ImportFileError, tooManyRowsMessage, type ParsedTable } from './spreadsheet';

export const fileTooLargeMessage = () =>
  `This file is larger than ${Math.round(IMPORT_MAX_FILE_BYTES / (1024 * 1024))} MB. Split it and import each part.`;

/** Parses CSV text with a header row. The delimiter (comma, semicolon, tab, …) is detected. */
export function parseCsvText(text: string): ParsedTable {
  const clean = text.replace(/^\uFEFF/, '');
  const result = Papa.parse<Record<string, unknown>>(clean, {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: (header) => header.replace(/^\uFEFF/, '').trim(),
  });
  const headers = result.meta.fields ?? [];
  if (!headers.length || headers.every((h) => !h)) {
    throw new ImportFileError("We couldn't find column names. The first row should name each column.");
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

/** Reads and checks a CSV file chosen by the user. Throws ImportFileError with a friendly message. */
export async function readCsvFile(file: File): Promise<ParsedTable> {
  if (file.size === 0) throw new ImportFileError('This file is empty.');
  if (file.size > IMPORT_MAX_FILE_BYTES) {
    throw new ImportFileError(fileTooLargeMessage());
  }
  const text = await file.text();
  // Spreadsheets saved in their own format start with a zip ("PK") or OLE header.
  if (text.startsWith('PK') || text.includes('\u0000')) {
    throw new ImportFileError(
      'This looks like a spreadsheet, not a CSV. Save it as .xlsx or CSV and try again.',
    );
  }
  if (!text.trim()) throw new ImportFileError('This file is empty.');
  const parsed = parseCsvText(text);
  if (!parsed.rows.length) throw new ImportFileError('This file has column names but no rows.');
  if (parsed.rows.length > IMPORT_MAX_ROWS) {
    throw new ImportFileError(tooManyRowsMessage(parsed.rows.length, IMPORT_MAX_ROWS));
  }
  return parsed;
}
