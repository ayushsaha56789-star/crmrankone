/**
 * The only HTML a note may contain. The server sanitises against this list
 * (authoritative) and the web app sanitises again before rendering.
 */
export const NOTE_ALLOWED_TAGS = [
  'p',
  'br',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'h2',
  'h3',
  'blockquote',
  'ul',
  'ol',
  'li',
  'a',
  'code',
  'pre',
  'hr',
] as const;

/** Attributes allowed per tag. Links are forced to open safely in a new tab. */
export const NOTE_ALLOWED_ATTRIBUTES: Record<string, readonly string[]> = {
  a: ['href', 'target', 'rel'],
};

/** URL schemes a note link may use. */
export const NOTE_ALLOWED_SCHEMES = ['http', 'https', 'mailto'] as const;

/** Upper bound for a note's HTML before sanitising (fits comfortably in the 100 kB JSON limit). */
export const NOTE_MAX_HTML_LENGTH = 50_000;
