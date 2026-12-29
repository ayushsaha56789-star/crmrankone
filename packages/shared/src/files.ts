export const FILE_CATEGORIES = [
  'image',
  'pdf',
  'document',
  'spreadsheet',
  'presentation',
  'archive',
  'text',
] as const;
export type FileCategory = (typeof FILE_CATEGORIES)[number];

export interface FileTypeDef {
  /** Canonical MIME type. The server stores and serves this, never the browser's guess. */
  mime: string;
  category: FileCategory;
  /**
   * What content sniffing must report for the bytes (file-type `ext` values).
   * `null` means a plain-text format with no magic bytes: it must be valid UTF-8 text.
   */
  detect: readonly string[] | null;
  /** Safe to show inline (raster images and PDFs). Everything else is download-only. */
  inline: boolean;
}

/**
 * Allow-list of uploadable files, keyed by lower-case extension. Formats that can
 * run script in a browser (HTML, SVG, XML) or carry macros (docm, xlsm) are
 * deliberately missing.
 */
export const FILE_TYPES = {
  png: { mime: 'image/png', category: 'image', detect: ['png'], inline: true },
  jpg: { mime: 'image/jpeg', category: 'image', detect: ['jpg'], inline: true },
  jpeg: { mime: 'image/jpeg', category: 'image', detect: ['jpg'], inline: true },
  gif: { mime: 'image/gif', category: 'image', detect: ['gif'], inline: true },
  webp: { mime: 'image/webp', category: 'image', detect: ['webp'], inline: true },
  avif: { mime: 'image/avif', category: 'image', detect: ['avif'], inline: true },
  pdf: { mime: 'application/pdf', category: 'pdf', detect: ['pdf'], inline: true },
  doc: { mime: 'application/msword', category: 'document', detect: ['cfb'], inline: false },
  docx: {
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    category: 'document',
    detect: ['docx'],
    inline: false,
  },
  odt: {
    mime: 'application/vnd.oasis.opendocument.text',
    category: 'document',
    detect: ['odt'],
    inline: false,
  },
  rtf: { mime: 'application/rtf', category: 'document', detect: ['rtf'], inline: false },
  xls: { mime: 'application/vnd.ms-excel', category: 'spreadsheet', detect: ['cfb'], inline: false },
  xlsx: {
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    category: 'spreadsheet',
    detect: ['xlsx'],
    inline: false,
  },
  ods: {
    mime: 'application/vnd.oasis.opendocument.spreadsheet',
    category: 'spreadsheet',
    detect: ['ods'],
    inline: false,
  },
  csv: { mime: 'text/csv', category: 'spreadsheet', detect: null, inline: false },
  ppt: { mime: 'application/vnd.ms-powerpoint', category: 'presentation', detect: ['cfb'], inline: false },
  pptx: {
    mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    category: 'presentation',
    detect: ['pptx'],
    inline: false,
  },
  odp: {
    mime: 'application/vnd.oasis.opendocument.presentation',
    category: 'presentation',
    detect: ['odp'],
    inline: false,
  },
  zip: { mime: 'application/zip', category: 'archive', detect: ['zip'], inline: false },
  txt: { mime: 'text/plain', category: 'text', detect: null, inline: false },
  md: { mime: 'text/markdown', category: 'text', detect: null, inline: false },
} as const satisfies Record<string, FileTypeDef>;

export type FileExtension = keyof typeof FILE_TYPES;

export const FILE_CATEGORY_LABELS: Record<FileCategory, string> = {
  image: 'Image',
  pdf: 'PDF',
  document: 'Document',
  spreadsheet: 'Spreadsheet',
  presentation: 'Presentation',
  archive: 'Archive',
  text: 'Text',
};

/** For `<input type="file" accept>`. The server enforces the real check. */
export const FILE_ACCEPT = Object.keys(FILE_TYPES)
  .map((ext) => `.${ext}`)
  .join(',');

/** Default per-file limit; the API reports the configured value in StorageUsage.maxFileBytes. */
export const DEFAULT_MAX_FILE_MB = 25;
export const FILE_NAME_MAX_LENGTH = 200;

/** Lower-case extension without the dot ("Report.PDF" -> "pdf"), or '' if there is none. */
export function fileExtension(name: string): string {
  const dot = name.lastIndexOf('.');
  if (dot <= 0 || dot === name.length - 1) return '';
  return name.slice(dot + 1).toLowerCase();
}

export function fileTypeFor(name: string): (FileTypeDef & { ext: FileExtension }) | null {
  const ext = fileExtension(name);
  if (!Object.hasOwn(FILE_TYPES, ext)) return null;
  return { ext: ext as FileExtension, ...FILE_TYPES[ext as FileExtension] };
}
