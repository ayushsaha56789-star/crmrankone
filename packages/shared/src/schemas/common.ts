import { z } from 'zod';

export const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, 'Email is required')
  .max(254, 'Email is too long')
  .pipe(z.email({ error: 'Enter a valid email address' }));

/**
 * Length beats complexity (NIST 800-63B), but we still require a letter and a
 * digit so trivially weak passwords like "aaaaaaaaaa" are refused.
 */
export const passwordSchema = z
  .string()
  .min(10, 'Use at least 10 characters')
  .max(128, 'Use at most 128 characters')
  .refine((p) => /[A-Za-z]/.test(p) && /\d/.test(p), 'Include at least one letter and one number');

export const personNameSchema = z
  .string()
  .trim()
  .min(1, 'Required')
  .max(60, 'Too long')
  .refine((v) => !/[<>]/.test(v), 'Contains invalid characters');

/** Optional free text: trims, turns '' into null (clears the field on update). */
export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use at most ${max} characters`)
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional();

/**
 * Optional http(s) URL. Adds https:// when the scheme is missing and rejects
 * every other scheme (javascript:, data:, ...) so stored links are safe to render.
 */
export const optionalHttpUrl = z
  .string()
  .trim()
  .max(2048, 'URL is too long')
  .transform((v) => (v === '' ? null : /^https?:\/\//i.test(v) ? v : `https://${v}`))
  .pipe(
    z
      .url({ protocol: /^https?$/, hostname: z.regexes.domain, error: 'Enter a valid web address' })
      .nullable(),
  )
  .nullable()
  .optional();

/** IANA time zone name (e.g. Europe/Berlin), validated by the platform's Intl data. */
export const timeZoneSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .refine((tz) => {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, 'Unknown time zone');

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

/** `a,b,c` in a query string -> ['a','b','c'] (also accepts repeated params). */
export const csvList = <T extends z.ZodType<string, string>>(item: T, max = 50) =>
  z
    .union([z.string(), z.array(z.string())])
    .transform((v) => (Array.isArray(v) ? v : v.split(',')).map((s) => s.trim()).filter(Boolean))
    .pipe(z.array(item).max(max));

export type PaginationQuery = z.infer<typeof paginationQuerySchema>;
