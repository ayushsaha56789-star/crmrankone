/**
 * `Content-Disposition` with an ASCII fallback and an RFC 5987 UTF-8 name, so
 * "Résumé – 2026.pdf" survives every browser and quotes can't break the header.
 */
export function contentDisposition(type: 'attachment' | 'inline', filename: string): string {
  const fallback =
    filename
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\x20-\x7e]/g, '_')
      .replace(/["\\]/g, '_')
      .trim() || 'download';
  const encoded = encodeURIComponent(filename).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${type}; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}
