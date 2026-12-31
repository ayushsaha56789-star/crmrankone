/**
 * Reads an .xlsx file off the main thread, so a big workbook never freezes the
 * page, and the work can be stopped (worker.terminate) if it runs too long.
 */
import { ImportFileError, readWorkbookBytes, type ImportSource } from './spreadsheet';

export interface WorkbookRequest {
  buffer: ArrayBuffer;
  maxRows: number;
}

export type WorkbookReply =
  { ok: true; workbook: Omit<ImportSource, 'kind'> } | { ok: false; message: string | null };

// Typed narrowly: the app compiles against the DOM library, not the worker one.
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<WorkbookRequest>) => void) | null;
  postMessage: (message: WorkbookReply) => void;
};

scope.onmessage = async (event: MessageEvent<WorkbookRequest>) => {
  let reply: WorkbookReply;
  try {
    reply = {
      ok: true,
      workbook: await readWorkbookBytes(new Uint8Array(event.data.buffer), event.data.maxRows),
    };
  } catch (err) {
    reply = { ok: false, message: err instanceof ImportFileError ? err.message : null };
  }
  scope.postMessage(reply);
};
