import {
  RELATED_TYPES,
  type CompanyDTO,
  type ContactDTO,
  type DealDTO,
  type LeadDTO,
  type RelatedType,
} from '@rankone/shared';
import { useEffect } from 'react';
import { create } from 'zustand';
import { isApiError } from './api';
import { useAuth } from './auth-store';

/** A record the user opened recently (shown in ⌘K before they type). */
export interface RecentEntry {
  type: RelatedType;
  id: string;
  title: string;
  subtitle: string | null;
  /** Company domain, for the logo. */
  domain: string | null;
}

export const RECENT_MAX = 8;
const keyFor = (userId: string) => `rankone-recent:${userId}`;
const OBJECT_ID = /^[a-f\d]{24}$/i;
const EMPTY: RecentEntry[] = [];

const optionalText = (value: unknown, max: number): string | null =>
  typeof value === 'string' && value.trim() ? value.slice(0, max) : null;

/** Storage is user-editable: keep only well-formed entries (ids end up in URLs). */
function sanitize(value: unknown): RecentEntry[] {
  if (!Array.isArray(value)) return [];
  const out: RecentEntry[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const e = item as Record<string, unknown>;
    if (!(RELATED_TYPES as readonly unknown[]).includes(e.type)) continue;
    if (typeof e.id !== 'string' || !OBJECT_ID.test(e.id)) continue;
    const title = optionalText(e.title, 200);
    if (!title) continue;
    if (out.some((o) => o.type === e.type && o.id === e.id)) continue;
    out.push({
      type: e.type as RelatedType,
      id: e.id,
      title,
      subtitle: optionalText(e.subtitle, 200),
      domain: optionalText(e.domain, 253),
    });
    if (out.length === RECENT_MAX) break;
  }
  return out;
}

function read(userId: string): RecentEntry[] {
  try {
    const raw = localStorage.getItem(keyFor(userId));
    return raw ? sanitize(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
}

function write(userId: string, entries: RecentEntry[]): void {
  try {
    localStorage.setItem(keyFor(userId), JSON.stringify(entries));
  } catch {
    // Storage full or blocked: recents last for this tab only.
  }
}

interface RecentState {
  byUser: Record<string, RecentEntry[]>;
  hydrate: (userId: string) => void;
  add: (userId: string, entry: RecentEntry) => void;
  remove: (userId: string, type: RelatedType, id: string) => void;
  clear: (userId: string) => void;
}

export const useRecentStore = create<RecentState>()((set, get) => {
  const current = (userId: string) => get().byUser[userId] ?? read(userId);
  const save = (userId: string, entries: RecentEntry[]) => {
    write(userId, entries);
    set((s) => ({ byUser: { ...s.byUser, [userId]: entries } }));
  };
  return {
    byUser: {},
    hydrate: (userId) => {
      if (!get().byUser[userId]) set((s) => ({ byUser: { ...s.byUser, [userId]: read(userId) } }));
    },
    add: (userId, entry) => {
      const [clean] = sanitize([entry]);
      if (!clean) return;
      const rest = current(userId).filter((e) => !(e.type === clean.type && e.id === clean.id));
      save(userId, [clean, ...rest].slice(0, RECENT_MAX));
    },
    remove: (userId, type, id) =>
      save(
        userId,
        current(userId).filter((e) => !(e.type === type && e.id === id)),
      ),
    clear: (userId) => save(userId, []),
  };
});

const currentUserId = () => useAuth.getState().me?.user.id ?? null;

/** Records an entry for the signed-in user (outside React, e.g. when a ⌘K hit is opened). */
export function recordRecent(entry: RecentEntry): void {
  const userId = currentUserId();
  if (userId) useRecentStore.getState().add(userId, entry);
}

/** Drops an entry, e.g. after the record was deleted. */
export function forgetRecent(type: RelatedType, id: string): void {
  const userId = currentUserId();
  if (userId) useRecentStore.getState().remove(userId, type, id);
}

/** The signed-in user's recent records, newest first. */
export function useRecentRecords(): RecentEntry[] {
  const userId = useAuth((s) => s.me?.user.id);
  const entries = useRecentStore((s) => (userId ? s.byUser[userId] : undefined));
  useEffect(() => {
    if (userId) useRecentStore.getState().hydrate(userId);
  }, [userId]);
  return entries ?? EMPTY;
}

/**
 * Detail pages call this with the record they show (null while loading); the
 * entry moves to the top of the recent list whenever its content changes.
 */
export function useTrackRecent(entry: RecentEntry | null): void {
  const userId = useAuth((s) => s.me?.user.id);
  const key = entry ? JSON.stringify(entry) : null;
  useEffect(() => {
    if (!userId || !key) return;
    useRecentStore.getState().add(userId, JSON.parse(key) as RecentEntry);
  }, [userId, key]);
}

const join = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(' · ') || null;

/* Entries for the detail pages, with the same subtitles as the server's search hits. */
export const recentLead = (lead: LeadDTO): RecentEntry => ({
  type: 'lead',
  id: lead.id,
  title: lead.fullName,
  subtitle: join(lead.title, lead.companyName) ?? lead.email,
  domain: null,
});

export const recentCompany = (company: CompanyDTO): RecentEntry => ({
  type: 'company',
  id: company.id,
  title: company.name,
  subtitle: join(company.industry, company.city) ?? company.domain,
  domain: company.domain,
});

export const recentContact = (contact: ContactDTO): RecentEntry => ({
  type: 'contact',
  id: contact.id,
  title: contact.fullName,
  subtitle: join(contact.jobTitle, contact.company?.name) ?? contact.email,
  domain: null,
});

export const recentDeal = (deal: DealDTO): RecentEntry => ({
  type: 'deal',
  id: deal.id,
  title: deal.title,
  subtitle: join(deal.company?.name, deal.status === 'open' ? null : deal.status === 'won' ? 'Won' : 'Lost'),
  domain: deal.company?.domain ?? null,
});

/** Drops a recent entry whose record turned out to be gone (deleted by someone else). */
export function useForgetIfMissing(type: RelatedType, id: string | undefined, error: unknown): void {
  const missing = Boolean(id) && isApiError(error) && error.status === 404;
  useEffect(() => {
    if (missing && id) forgetRecent(type, id);
  }, [missing, type, id]);
}
