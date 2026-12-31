// No @rankone/shared import here: this module runs in the worker, and the row
// limit is passed in, so the worker bundle stays small.
import { columnName, readXlsx, XlsxError, type SheetRow, type XlsxErrorCode, type XlsxSheet } from './xlsx';

/** A file's rows keyed by column name, ready for mapping. */
export interface ParsedTable {
  headers: string[];
  rows: Record<string, string>[];
  /** Non-fatal problems worth showing (characters that didn't decode, skipped title rows…). */
  warnings: string[];
}

/** One sheet of an uploaded file: its table, or why it can't be imported. */
export interface ImportSheet {
  name: string;
  table: ParsedTable | null;
  error: string | null;
}

/** What an uploaded file turned into. A CSV is a single sheet. */
export interface ImportSource {
  kind: 'csv' | 'xlsx';
  sheets: ImportSheet[];
  /** The sheet to start with. */
  sheet: number;
}

/** A problem with the file itself; the message is written for the user. */
export class ImportFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImportFileError';
  }
}

/** Columns with data that one sheet may have. */
export const SHEET_MAX_COLUMNS = 500;

const EMPTY_SHEET = 'This sheet is empty.';

const count = (n: number) => n.toLocaleString('en-US');

export const tooManyRowsMessage = (rows: number | null, max: number, noun = 'file') =>
  `This ${noun} has ${rows === null ? 'more than ' + count(max) : count(rows)} rows. Import at most ${count(max)} at a time: split it and import each part.`;

export const OLD_EXCEL_MESSAGE =
  'This is an older Excel file (.xls) or a password-protected workbook. In Excel, save it as an Excel Workbook (.xlsx) without a password, or as CSV, and try again.';

const XLSX_MESSAGES: Record<XlsxErrorCode, string> = {
  'not-xlsx': "This file isn't an Excel workbook. Save it as .xlsx or CSV and try again.",
  xlsb: "Excel binary workbooks (.xlsb) can't be read. In Excel, save it as an Excel Workbook (.xlsx) or CSV.",
  ods: "OpenDocument spreadsheets (.ods) can't be read yet. Save it as .xlsx or CSV and try again.",
  corrupt:
    "We couldn't open this workbook; it may be damaged. Open it in Excel, save it again as .xlsx or CSV, and retry.",
  'too-large':
    'This workbook is too large to read here. Save the sheet you need as CSV, or split the workbook.',
  encrypted: 'This workbook is password-protected. Remove the password in Excel, or save it as CSV.',
  'unsupported-browser': "This browser can't read Excel files. Update it, or save the file as CSV.",
};

export const xlsxErrorMessage = (code: XlsxErrorCode) => XLSX_MESSAGES[code];

/**
 * The header row: usually the first row with data, but a title line above the
 * column names ("Leads export, March") is skipped. Only short rows (one or two
 * cells) well narrower than the table count as titles, so a header with a few
 * unnamed columns after it is still the header.
 */
function headerRowIndex(rows: readonly SheetRow[]): number {
  const sample = rows.slice(0, 20);
  const widest = Math.max(...sample.map((r) => r.cells.size));
  let at = 0;
  while (at < Math.min(10, rows.length - 1)) {
    const size = rows[at]!.cells.size;
    if (widest < 3 || size > 2 || size * 2 >= widest) break;
    at++;
  }
  return at;
}

/** Turns a sheet's rows into a table with named columns. Throws ImportFileError. */
export function sheetTable(
  sheet: Pick<XlsxSheet, 'rows' | 'errorCells' | 'truncated'>,
  maxRows: number,
): ParsedTable {
  const { rows } = sheet;
  if (!rows.length) throw new ImportFileError(EMPTY_SHEET);
  const headerAt = headerRowIndex(rows);
  const header = rows[headerAt]!;
  const data = rows.slice(headerAt + 1);
  if (sheet.truncated || data.length > maxRows) {
    throw new ImportFileError(tooManyRowsMessage(sheet.truncated ? null : data.length, maxRows, 'sheet'));
  }
  if (!data.length) throw new ImportFileError('This sheet has column names but no rows.');

  // Every column with a name or any data, in sheet order.
  const used = new Set<number>(header.cells.keys());
  for (const row of data) for (const col of row.cells.keys()) used.add(col);
  if (used.size > SHEET_MAX_COLUMNS) {
    throw new ImportFileError(
      `This sheet has ${count(used.size)} columns with data. Import at most ${SHEET_MAX_COLUMNS}: remove the ones you don't need.`,
    );
  }
  const columns = [...used].sort((a, b) => a - b);
  const taken = new Set<string>();
  const headers = columns.map((col) => {
    const base = (header.cells.get(col) ?? '').replace(/\s+/g, ' ').trim() || `Column ${columnName(col)}`;
    let name = base;
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base} (${n})`;
    taken.add(name.toLowerCase());
    return name;
  });

  const table = data.map((row) => {
    const record: Record<string, string> = {};
    columns.forEach((col, i) => {
      record[headers[i]!] = row.cells.get(col) ?? '';
    });
    return record;
  });

  const warnings: string[] = [];
  if (headerAt > 0) {
    warnings.push(
      `Column names were read from row ${header.index}; the ${headerAt === 1 ? 'row' : `${headerAt} rows`} above ${headerAt === 1 ? 'it was' : 'them were'} skipped.`,
    );
  }
  if (sheet.errorCells > 0) {
    warnings.push(
      `${count(sheet.errorCells)} ${sheet.errorCells === 1 ? 'cell holds an error' : 'cells hold errors'} (like #N/A) and ${sheet.errorCells === 1 ? 'was' : 'were'} read as empty.`,
    );
  }
  return { headers, rows: table, warnings };
}

/**
 * Reads an .xlsx file's bytes into importable sheets (hidden sheets are left
 * out unless nothing else has data). Throws ImportFileError when no sheet can
 * be imported.
 */
export async function readWorkbookBytes(
  bytes: Uint8Array,
  maxRows: number,
): Promise<Omit<ImportSource, 'kind'>> {
  let book;
  try {
    // A little room above the limit for a header and title rows; anything past it is refused anyway.
    book = await readXlsx(bytes, { maxRows: maxRows + 12 });
  } catch (err) {
    throw new ImportFileError(xlsxErrorMessage(err instanceof XlsxError ? err.code : 'corrupt'));
  }
  const toSheet = (sheet: XlsxSheet): ImportSheet => {
    try {
      return { name: sheet.name, table: sheetTable(sheet, maxRows), error: null };
    } catch (err) {
      return {
        name: sheet.name,
        table: null,
        error: err instanceof Error ? err.message : 'Unreadable sheet',
      };
    }
  };
  const all = book.sheets.map((sheet, index) => ({ index, hidden: sheet.hidden, sheet: toSheet(sheet) }));
  const visible = all.filter((s) => !s.hidden);
  const pool = visible.some((s) => s.sheet.table) ? visible : all;
  if (!pool.length) throw new ImportFileError('This workbook has no sheets to import.');

  const usable = pool.filter((s) => s.sheet.table);
  if (!usable.length) {
    const problem = pool.find((s) => s.sheet.error !== EMPTY_SHEET);
    if (!problem) throw new ImportFileError('This workbook is empty.');
    throw new ImportFileError(
      pool.length === 1 ? problem.sheet.error! : `Sheet “${problem.sheet.name}”: ${problem.sheet.error}`,
    );
  }
  const start = pool.findIndex((s) => s.index === book.active && s.sheet.table);
  return {
    sheets: pool.map((s) => s.sheet),
    sheet: start >= 0 ? start : pool.indexOf(usable[0]!),
  };
}
