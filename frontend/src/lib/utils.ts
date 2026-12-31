import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return (first + last).toUpperCase();
}

/** Deterministic hue from a string, so a person always gets the same avatar colour. */
export function hueFrom(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i++) hash = (hash * 31 + value.charCodeAt(i)) | 0;
  return Math.abs(hash) % 360;
}

const currencyFormatters = new Map<string, Intl.NumberFormat>();
export function formatCurrency(value: number, currency = 'USD', compact = false): string {
  const key = `${currency}:${compact}`;
  let fmt = currencyFormatters.get(key);
  if (!fmt) {
    try {
      fmt = new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency,
        notation: compact ? 'compact' : 'standard',
        maximumFractionDigits: compact ? 1 : 0,
      });
    } catch {
      fmt = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
    }
    currencyFormatters.set(key, fmt);
  }
  return fmt.format(value);
}

const numberFormatter = new Intl.NumberFormat();
export const formatNumber = (value: number) => numberFormatter.format(value);

export const formatPercent = (ratio: number, digits = 1) =>
  `${(ratio * 100).toFixed(digits).replace(/\.0+$/, '')}%`;

const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 31_536_000],
  ['month', 2_592_000],
  ['week', 604_800],
  ['day', 86_400],
  ['hour', 3_600],
  ['minute', 60],
];
export function formatRelative(iso: string | null | undefined): string {
  if (!iso) return '—';
  const diffSec = (new Date(iso).getTime() - Date.now()) / 1000;
  for (const [unit, secs] of UNITS) {
    if (Math.abs(diffSec) >= secs) return rtf.format(Math.round(diffSec / secs), unit);
  }
  return 'just now';
}

const dateFmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const dateTimeFmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
/** A calendar day ("2027-03-31", read as that local day) or an instant, as "31 Mar 2027". */
export const formatDate = (iso: string | null | undefined) =>
  iso ? dateFmt.format(new Date(DATE_ONLY.test(iso) ? `${iso}T00:00:00` : iso)) : '—';
export const formatDateTime = (iso: string | null | undefined) =>
  iso ? dateTimeFmt.format(new Date(iso)) : '—';

export function greeting(date = new Date()): string {
  const h = date.getHours();
  if (h < 5) return 'Working late';
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

/** Turns a label into a status key the API accepts: lowercase letters, digits and _. */
export function toKey(label: string): string {
  return (
    label
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 32) || 'status'
  );
}
