import type { CompanyDTO, ContactDTO, LeadDTO } from '@rankone/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  RECENT_MAX,
  recentCompany,
  recentContact,
  recentLead,
  useRecentStore,
  type RecentEntry,
} from './recent-store';

const USER = 'u'.repeat(24);
const id = (n: number) => n.toString(16).padStart(24, '0');
const entry = (n: number, patch: Partial<RecentEntry> = {}): RecentEntry => ({
  type: 'lead',
  id: id(n),
  title: `Lead ${n}`,
  subtitle: null,
  domain: null,
  ...patch,
});

const stored = () => JSON.parse(localStorage.getItem(`rankone-recent:${USER}`) ?? 'null') as unknown;

describe('recent records store', () => {
  beforeEach(() => {
    localStorage.clear();
    useRecentStore.setState({ byUser: {} });
  });

  it('puts the newest first, de-duplicates and keeps at most 8', () => {
    const { add } = useRecentStore.getState();
    for (let i = 1; i <= RECENT_MAX + 2; i++) add(USER, entry(i));
    add(USER, entry(5, { title: 'Lead 5 renamed' }));
    const items = useRecentStore.getState().byUser[USER]!;
    expect(items).toHaveLength(RECENT_MAX);
    expect(items[0]).toMatchObject({ id: id(5), title: 'Lead 5 renamed' });
    expect(items.filter((e) => e.id === id(5))).toHaveLength(1);
    expect(items.map((e) => e.id)).not.toContain(id(1));
  });

  it('persists per user and hydrates from storage', () => {
    useRecentStore.getState().add(USER, entry(1, { type: 'company', domain: 'acme.com' }));
    expect(stored()).toEqual([entry(1, { type: 'company', domain: 'acme.com' })]);
    useRecentStore.setState({ byUser: {} });
    useRecentStore.getState().hydrate(USER);
    expect(useRecentStore.getState().byUser[USER]).toEqual([
      entry(1, { type: 'company', domain: 'acme.com' }),
    ]);
    expect(localStorage.getItem(`rankone-recent:${'v'.repeat(24)}`)).toBeNull();
  });

  it('ignores corrupted or tampered storage', () => {
    localStorage.setItem(
      `rankone-recent:${USER}`,
      JSON.stringify([
        entry(1),
        { type: 'lead', id: '../../settings', title: 'Bad id' },
        { type: 'invoice', id: id(2), title: 'Unknown type' },
        { type: 'lead', id: id(3), title: '' },
        'nope',
      ]),
    );
    useRecentStore.getState().hydrate(USER);
    expect(useRecentStore.getState().byUser[USER]).toEqual([entry(1)]);

    localStorage.setItem(`rankone-recent:${USER}`, '{not json');
    useRecentStore.setState({ byUser: {} });
    useRecentStore.getState().hydrate(USER);
    expect(useRecentStore.getState().byUser[USER]).toEqual([]);
  });

  it('removes and clears entries', () => {
    const { add, remove, clear } = useRecentStore.getState();
    add(USER, entry(1));
    add(USER, entry(2));
    remove(USER, 'lead', id(1));
    expect(useRecentStore.getState().byUser[USER]!.map((e) => e.id)).toEqual([id(2)]);
    clear(USER);
    expect(useRecentStore.getState().byUser[USER]).toEqual([]);
    expect(stored()).toEqual([]);
  });
});

describe('recent entries from detail pages', () => {
  it('uses the same subtitles as search hits, falling back to email or domain', () => {
    const lead = { id: id(1), fullName: 'Ada Lovelace', title: 'CTO', companyName: 'Acme', email: 'a@x.io' };
    expect(recentLead(lead as LeadDTO)).toEqual({
      type: 'lead',
      id: id(1),
      title: 'Ada Lovelace',
      subtitle: 'CTO · Acme',
      domain: null,
    });
    expect(recentLead({ ...lead, title: null, companyName: null } as unknown as LeadDTO).subtitle).toBe(
      'a@x.io',
    );

    const company = { id: id(2), name: 'Acme', industry: null, city: null, domain: 'acme.io' };
    expect(recentCompany(company as unknown as CompanyDTO)).toMatchObject({
      subtitle: 'acme.io',
      domain: 'acme.io',
    });

    const contact = {
      id: id(3),
      fullName: 'Grace H',
      jobTitle: 'CFO',
      company: { name: 'Acme' },
      email: null,
    };
    expect(recentContact(contact as unknown as ContactDTO).subtitle).toBe('CFO · Acme');
  });
});
