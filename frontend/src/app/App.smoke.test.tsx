import {
  DEFAULT_LEAD_STATUSES,
  PERMISSIONS,
  PLAN_CATALOG,
  type CompanyDTO,
  type ContactDTO,
  type DashboardSummary,
  type FileDTO,
  type LeadDTO,
  type MeResponse,
  type MemberDTO,
  type NoteDTO,
  type RoleDTO,
  type TaskDTO,
  type CustomFieldDTO,
} from '@rankone/shared';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/* Smoke test: boots the real app against a mocked API and visits every screen. */

const now = new Date().toISOString();
const user = {
  id: 'u1'.padEnd(24, '0'),
  email: 'ada@acme.test',
  firstName: 'Ada',
  lastName: 'Lovelace',
  fullName: 'Ada Lovelace',
  title: null,
  phone: null,
  timezone: null,
  status: 'active' as const,
  emailVerified: false,
  isOwner: true,
  isPlatformAdmin: false,
  roleId: 'r1'.padEnd(24, '0'),
  lastLoginAt: now,
  createdAt: now,
};
const role: RoleDTO = {
  id: user.roleId,
  key: 'admin',
  name: 'Admin',
  description: 'Full access',
  permissions: [...PERMISSIONS],
  dataScope: 'org',
  isSystem: true,
  memberCount: 1,
  createdAt: now,
};
const me: MeResponse = {
  user,
  organization: {
    id: 'o1'.padEnd(24, '0'),
    name: 'Acme',
    slug: 'acme',
    plan: 'free',
    timezone: 'UTC',
    currency: 'USD',
    leadStatuses: DEFAULT_LEAD_STATUSES,
    createdAt: now,
  },
  role,
  permissions: [...PERMISSIONS],
  dataScope: 'org',
  limits: PLAN_CATALOG.free.limits,
  impersonating: false,
};
const userRef = { id: user.id, fullName: user.fullName, email: user.email };
const company: CompanyDTO = {
  id: 'c1'.padEnd(24, '0'),
  name: 'Initech',
  domain: 'initech.test',
  website: 'https://initech.test',
  linkedinUrl: null,
  industry: 'Software',
  size: '51-200',
  annualRevenue: 4_500_000,
  phone: null,
  address: null,
  city: 'Austin',
  country: 'USA',
  description: 'Makes TPS report software',
  tags: ['enterprise'],
  owner: userRef,
  leadCount: 1,
  contactCount: 1,
  lastActivityAt: now,
  customFields: { renewal: '2027-01-15' },
  createdBy: userRef,
  createdAt: now,
  updatedAt: now,
};
const lead: LeadDTO = {
  id: 'l1'.padEnd(24, '0'),
  firstName: 'Grace',
  lastName: 'Hopper',
  fullName: 'Grace Hopper',
  email: 'grace@navy.test',
  phone: null,
  title: 'Rear Admiral',
  companyName: 'Initech',
  company: { id: company.id, name: company.name, domain: company.domain },
  website: 'https://navy.test',
  linkedinUrl: null,
  status: 'contacted',
  source: 'manual',
  tags: ['vip'],
  owner: { id: user.id, fullName: user.fullName, email: user.email },
  value: 120000,
  score: 72,
  city: 'Arlington',
  country: 'USA',
  description: 'Compiler pioneer',
  rank: 0,
  lastActivityAt: now,
  customFields: { tier: 'gold', budget: 50000 },
  createdBy: { id: user.id, fullName: user.fullName, email: user.email },
  createdAt: now,
  updatedAt: now,
};
const contact: ContactDTO = {
  id: 'p1'.padEnd(24, '0'),
  firstName: 'Katherine',
  lastName: 'Johnson',
  fullName: 'Katherine Johnson',
  email: 'katherine@initech.test',
  phone: '+1 555 0100',
  mobile: null,
  jobTitle: 'Head of Research',
  department: 'Flight',
  linkedinUrl: null,
  company: { id: company.id, name: company.name, domain: company.domain },
  city: 'Hampton',
  country: 'USA',
  description: 'Computes orbital trajectories by hand',
  tags: ['champion'],
  owner: userRef,
  lastActivityAt: now,
  customFields: { newsletter: true },
  createdBy: userRef,
  createdAt: now,
  updatedAt: now,
};
const file: FileDTO = {
  id: 'f1'.padEnd(24, '0'),
  name: 'Pilot proposal.pdf',
  ext: 'pdf',
  mimeType: 'application/pdf',
  size: 245_760,
  category: 'pdf',
  previewable: true,
  parentType: 'contact',
  parentId: contact.id,
  uploadedBy: userRef,
  createdAt: now,
  updatedAt: now,
  thumbnailUrl: null,
  canRename: true,
  canDelete: true,
};
const summary: DashboardSummary = {
  totals: {
    leads: 1,
    newThisWeek: 1,
    newLastWeek: 0,
    openPipelineValue: 120000,
    converted: 0,
    conversionRate: 0,
  },
  byStatus: [{ status: 'contacted', count: 1, value: 120000 }],
  bySource: [{ source: 'manual', count: 1 }],
  trend: Array.from({ length: 30 }, (_, i) => ({
    date: new Date(Date.now() - (29 - i) * 864e5).toISOString().slice(0, 10),
    count: i % 3,
  })),
  topLeads: [lead],
  recentActivity: [
    {
      id: 'a1',
      type: 'lead.created',
      entityType: 'lead',
      entityId: lead.id,
      entityLabel: lead.fullName,
      actor: { id: user.id, fullName: user.fullName, email: user.email },
      changes: null,
      detail: null,
      createdAt: now,
    },
  ],
};
const task: TaskDTO = {
  id: 't1'.padEnd(24, '0'),
  title: 'Send the pilot proposal',
  description: null,
  type: 'email',
  priority: 'high',
  status: 'open',
  dueAt: new Date(Date.now() + 3_600_000).toISOString(),
  allDay: false,
  remindAt: null,
  reminderSentAt: null,
  assignee: userRef,
  related: { type: 'lead', id: lead.id, label: lead.fullName },
  completedAt: null,
  completedBy: null,
  createdBy: userRef,
  createdAt: now,
  updatedAt: now,
};
const note: NoteDTO = {
  id: 'n1'.padEnd(24, '0'),
  parentType: 'lead',
  parentId: lead.id,
  body: '<p>Prefers <strong>email</strong> over calls</p><img src=x onerror="alert(1)">',
  text: 'Prefers email over calls',
  pinned: true,
  author: userRef,
  editedAt: null,
  createdAt: now,
  updatedAt: now,
  canEdit: true,
  canDelete: true,
};
const fieldBase = { options: [], required: false, helpText: null, createdAt: now, updatedAt: now };
const customFields: CustomFieldDTO[] = [
  {
    ...fieldBase,
    id: 'c1'.padEnd(24, 'f'),
    resource: 'leads',
    key: 'tier',
    label: 'Tier',
    type: 'select',
    options: [
      { key: 'gold', label: 'Gold', color: '#f59e0b' },
      { key: 'silver', label: 'Silver', color: '#64748b' },
    ],
    showInList: true,
    order: 0,
  },
  {
    ...fieldBase,
    id: 'c2'.padEnd(24, 'f'),
    resource: 'leads',
    key: 'budget',
    label: 'Budget',
    type: 'currency',
    helpText: 'Annual budget for the project',
    showInList: false,
    order: 1,
  },
  {
    ...fieldBase,
    id: 'c3'.padEnd(24, 'f'),
    resource: 'companies',
    key: 'renewal',
    label: 'Renewal date',
    type: 'date',
    showInList: true,
    order: 0,
  },
  {
    ...fieldBase,
    id: 'c4'.padEnd(24, 'f'),
    resource: 'contacts',
    key: 'newsletter',
    label: 'Newsletter',
    type: 'checkbox',
    showInList: true,
    order: 0,
  },
];
const page = <T,>(results: T[]) => ({
  results,
  page: 1,
  limit: 25,
  totalPages: 1,
  totalResults: results.length,
});
const member: MemberDTO = { ...user, role: { id: role.id, name: role.name } };

function respond(path: string): unknown {
  if (path === '/v1/auth/refresh') return { accessToken: 'tok', expiresIn: 900 };
  if (path === '/v1/auth/me') return me;
  if (path === '/v1/dashboard/summary') return summary;
  if (path === '/v1/leads') return { results: [lead], page: 1, limit: 25, totalPages: 1, totalResults: 1 };
  if (path === '/v1/leads/board')
    return {
      columns: DEFAULT_LEAD_STATUSES.map((s) => ({
        status: s.key,
        total: s.key === 'contacted' ? 1 : 0,
        totalValue: 0,
        leads: s.key === 'contacted' ? [lead] : [],
      })),
    };
  if (path === '/v1/leads/tags') return ['vip'];
  if (path === `/v1/leads/${lead.id}`) return lead;
  if (path === `/v1/leads/${lead.id}/activity`) return summary.recentActivity;
  if (path === '/v1/companies') return page([company]);
  if (path === '/v1/companies/industries') return ['Software'];
  if (path === `/v1/companies/${company.id}`) return company;
  if (path === `/v1/companies/${company.id}/activity`)
    return [
      {
        ...summary.recentActivity[0],
        id: 'a2',
        type: 'company.created',
        entityType: 'company',
        entityId: company.id,
        entityLabel: company.name,
      },
    ];
  if (path === '/v1/contacts') return page([contact]);
  if (path === '/v1/contacts/tags') return ['champion'];
  if (path === `/v1/contacts/${contact.id}`) return contact;
  if (path === `/v1/contacts/${contact.id}/activity`)
    return [
      {
        ...summary.recentActivity[0],
        id: 'a3',
        type: 'file.uploaded',
        entityType: 'contact',
        entityId: contact.id,
        entityLabel: contact.fullName,
        detail: file.name,
      },
    ];
  if (path === '/v1/files') return page([file]);
  if (path === '/v1/files/usage')
    return { usedBytes: 1_258_291, limitBytes: 1024 ** 3, maxFileBytes: 25 * 1024 ** 2, fileCount: 1 };
  if (path === '/v1/tasks') return page([task]);
  if (path === '/v1/tasks/summary') return { overdue: 0, today: 1, upcoming: 0, noDueDate: 0, open: 1 };
  if (path === '/v1/notes') return page([note]);
  if (path === '/v1/users') return [member];
  if (path === '/v1/users/invites') return [];
  if (path === '/v1/roles') return [role];
  if (path === '/v1/teams') return [];
  if (path === '/v1/auth/sessions')
    return [
      {
        id: 's1',
        browser: 'Chrome',
        os: 'Linux',
        ip: '127.0.0.1',
        createdAt: now,
        lastUsedAt: now,
        current: true,
      },
    ];
  if (path === '/v1/custom-fields') return customFields;
  if (path.startsWith('/v1/custom-fields/') && path.endsWith('/usage'))
    return { records: 1, options: { gold: 1 } };
  const layout = /^\/v1\/list-layouts\/(leads|companies|contacts)$/.exec(path);
  if (layout) return { resource: layout[1], columns: null, updatedAt: null };
  if (path === '/v1/audit-logs')
    return {
      results: [
        {
          id: 'x',
          action: 'auth.login',
          actor: null,
          ip: '1.1.1.1',
          userAgent: null,
          meta: null,
          createdAt: now,
        },
      ],
      page: 1,
      limit: 25,
      totalPages: 1,
      totalResults: 1,
    };
  return undefined;
}

const errors: string[] = [];

beforeAll(() => {
  // happy-dom's Web Animations API is incomplete; render animations instantly instead.
  MotionGlobalConfig.skipAnimations = true;
  Reflect.deleteProperty(Element.prototype, 'animate');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const path = new URL(String(input), 'http://localhost').pathname;
      const body = respond(path);
      if (body === undefined)
        return new Response(JSON.stringify({ status: 404, code: 'NOT_FOUND', message: path }), {
          status: 404,
        });
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }),
  );
  vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    errors.push(args.map(String).join(' '));
  });
});

afterAll(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('app smoke', () => {
  it('boots, restores the session and renders every main screen', async () => {
    const { App } = await import('./App');
    const { router } = await import('./router');
    render(<App />);

    expect(await screen.findByText('Total leads', {}, { timeout: 4000 })).toBeTruthy();
    expect(screen.getByText(/Confirm/)).toBeTruthy(); // unverified-email banner

    const visit = async (path: string, text: string | RegExp) => {
      await act(async () => {
        await router.navigate(path);
      });
      expect(await screen.findAllByText(text, {}, { timeout: 4000 })).not.toHaveLength(0);
    };

    await visit('/leads', 'Grace Hopper');
    // Custom fields marked "show in list" are default columns, rendered with their values.
    expect(await screen.findByRole('columnheader', { name: 'Tier' })).toBeTruthy();
    expect(screen.getAllByText('Gold')).not.toHaveLength(0);
    expect(screen.queryByRole('columnheader', { name: 'Budget' })).toBeNull();
    expect(screen.getByRole('button', { name: /^Columns/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Custom field' })).toBeTruthy();
    await visit('/leads?view=board', 'Drop leads here');
    await visit(`/leads/${lead.id}`, 'Compiler pioneer');
    await visit(`/leads/${lead.id}?tab=activity`, /created/);
    await visit(`/leads/${lead.id}?tab=tasks`, 'Send the pilot proposal');
    await visit(`/leads/${lead.id}?tab=notes`, 'email');
    expect(document.querySelector('img')).toBeNull(); // note HTML is sanitised before rendering
    await visit('/companies', 'initech.test');
    expect(await screen.findByRole('columnheader', { name: /Renewal date/ })).toBeTruthy();
    await visit(`/companies/${company.id}`, 'Makes TPS report software');
    await visit(`/companies/${company.id}?tab=people`, 'Grace Hopper');
    expect(screen.getAllByText('Katherine Johnson')).not.toHaveLength(0);
    await visit(`/companies/${company.id}?tab=files`, 'Pilot proposal.pdf');
    await visit(`/companies/${company.id}?tab=activity`, /added the company/);
    await visit('/contacts', 'Katherine Johnson');
    expect(await screen.findByRole('columnheader', { name: /Newsletter/ })).toBeTruthy();
    await visit(`/contacts/${contact.id}`, 'Computes orbital trajectories by hand');
    await visit(`/contacts/${contact.id}?tab=files`, 'Pilot proposal.pdf');
    await visit(`/contacts/${contact.id}?tab=activity`, /uploaded/);
    await visit(`/leads/${lead.id}?tab=files`, 'Pilot proposal.pdf');
    await visit('/tasks', 'Send the pilot proposal');
    await visit('/settings/profile', 'How you appear to your teammates.');
    await visit('/settings/security', 'Active sessions');
    await visit('/settings/members', 'People in this workspace and the role each one has.');
    await visit('/settings/roles', 'Built-in roles');
    await visit('/settings/teams', 'No teams yet');
    await visit('/settings/workspace', 'Lead statuses');
    expect(await screen.findByText(/of 1\sGB used/)).toBeTruthy();
    await visit('/settings/fields', 'budget');
    await visit('/settings/audit', 'auth.login');
    await visit('/nope', 'This page took a wrong turn');

    const reactErrors = errors.filter((e) => !/not wrapped in act|width\(0\) and height\(0\)/.test(e));
    expect(reactErrors).toEqual([]);
  }, 30_000);
});
