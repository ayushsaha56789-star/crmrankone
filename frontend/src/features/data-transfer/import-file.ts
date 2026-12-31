import { IMPORT_MAX_FILE_BYTES, IMPORT_MAX_ROWS } from '@rankone/shared';
import { fileTooLargeMessage, readCsvFile } from './csv';
import {
  ImportFileError,
  OLD_EXCEL_MESSAGE,
  readWorkbookBytes,
  xlsxErrorMessage,
  type ImportSource,
} from './spreadsheet';
import type { WorkbookReply, WorkbookRequest } from './spreadsheet.worker';
import { looksLikeZip } from './zip';

/** What the file picker offers. Old .xls isn't listed: it can't be read (a dropped one gets a clear message). */
export const IMPORT_ACCEPT = [
  '.csv',
  '.tsv',
  '.txt',
  '.xlsx',
  '.xlsm',
  'text/csv',
  'text/tab-separated-values',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel.sheet.macroEnabled.12',
].join(',');

/** Longest a workbook may take to read before we give up. */
const WORKBOOK_TIMEOUT_MS = 30_000;

const isOle = (head: Uint8Array) =>
  head.length >= 8 && [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1].every((byte, i) => head[i] === byte);

/** Reads the workbook in a worker; inline where workers don't exist (tests, very old browsers). */
async function readWorkbook(file: File): Promise<Omit<ImportSource, 'kind'>> {
  const buffer = await file.arrayBuffer();
  if (typeof Worker === 'undefined') return readWorkbookBytes(new Uint8Array(buffer), IMPORT_MAX_ROWS);
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./spreadsheet.worker.ts', import.meta.url), { type: 'module' });
    const finish = () => {
      clearTimeout(timer);
      worker.terminate();
    };
    const timer = setTimeout(() => {
      finish();
      reject(new ImportFileError(xlsxErrorMessage('too-large')));
    }, WORKBOOK_TIMEOUT_MS);
    worker.onmessage = (event: MessageEvent<WorkbookReply>) => {
      finish();
      if (event.data.ok) resolve(event.data.workbook);
      else reject(new ImportFileError(event.data.message ?? xlsxErrorMessage('corrupt')));
    };
    worker.onerror = (event) => {
      event.preventDefault();
      finish();
      reject(new ImportFileError(xlsxErrorMessage('corrupt')));
    };
    // Transferred, not copied: the bytes move to the worker.
    worker.postMessage({ buffer, maxRows: IMPORT_MAX_ROWS } satisfies WorkbookRequest, [buffer]);
  });
}

/**
 * Reads a file chosen for import: a CSV/TSV, or an Excel workbook (.xlsx),
 * told apart by their first bytes rather than the name. Throws ImportFileError
 * with a message for the user.
 */
export async function readImportFile(file: File): Promise<ImportSource> {
  if (file.size === 0) throw new ImportFileError('This file is empty.');
  if (file.size > IMPORT_MAX_FILE_BYTES) throw new ImportFileError(fileTooLargeMessage());
  const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  if (looksLikeZip(head)) return { kind: 'xlsx', ...(await readWorkbook(file)) };
  if (isOle(head)) throw new ImportFileError(OLD_EXCEL_MESSAGE);
  if (/\.xls[xmb]?$/i.test(file.name)) {
    throw new ImportFileError(
      "This file is named like an Excel workbook but isn't one. Open it in Excel and save it as .xlsx or CSV.",
    );
  }
  const table = await readCsvFile(file);
  return { kind: 'csv', sheets: [{ name: file.name, table, error: null }], sheet: 0 };
}
