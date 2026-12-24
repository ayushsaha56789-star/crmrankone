import { NOTE_ALLOWED_ATTRIBUTES, NOTE_ALLOWED_SCHEMES, NOTE_ALLOWED_TAGS } from '@rankone/shared';
import createDOMPurify, { type Config, type DOMPurify } from 'dompurify';

/**
 * Note HTML is sanitised by the server, and again here before it touches the
 * DOM (defence in depth: a stored-XSS bug would need to beat both).
 * The allow-lists come from the shared package so both sides agree.
 */
const ALLOWED_ATTR = [...new Set(Object.values(NOTE_ALLOWED_ATTRIBUTES).flat())];
const SCHEME_RE = new RegExp(`^(?:${NOTE_ALLOWED_SCHEMES.join('|')}):`, 'i');

const CONFIG: Config = {
  ALLOWED_TAGS: [...NOTE_ALLOWED_TAGS],
  ALLOWED_ATTR,
  ALLOWED_URI_REGEXP: SCHEME_RE,
  ALLOW_DATA_ATTR: false,
  ALLOW_ARIA_ATTR: false,
  KEEP_CONTENT: true,
};

let instance: DOMPurify | null = null;

function purifier(): DOMPurify {
  if (instance) return instance;
  instance = createDOMPurify(window);
  instance.addHook('afterSanitizeAttributes', (node) => {
    if (node.nodeName !== 'A') return;
    const href = node.getAttribute('href');
    if (!href || !SCHEME_RE.test(href)) node.removeAttribute('href');
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noopener noreferrer nofollow');
  });
  return instance;
}

export function sanitizeNoteHtml(html: string): string {
  return purifier().sanitize(html, { ...CONFIG, RETURN_TRUSTED_TYPE: false }) as string;
}

/** Normalises a link typed into the editor; returns null when the scheme isn't allowed. */
export function normaliseLink(input: string): string | null {
  const value = input.trim();
  if (!value) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return SCHEME_RE.test(value) ? value : null;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return `mailto:${value}`;
  return `https://${value}`;
}
