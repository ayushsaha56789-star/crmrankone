import { PERMISSIONS, type DataScope, type Permission } from './permissions.js';

export const SYSTEM_ROLE_KEYS = [
  'admin',
  'sales_manager',
  'team_manager',
  'deal_manager',
  'workflow_manager',
  'sales_rep',
] as const;

export type SystemRoleKey = (typeof SYSTEM_ROLE_KEYS)[number];

export interface RoleTemplate {
  key: SystemRoleKey;
  name: string;
  description: string;
  permissions: Permission[];
  dataScope: DataScope;
}

const all = [...PERMISSIONS];
const without = (...excluded: Permission[]) => all.filter((p) => !excluded.includes(p));

/**
 * Roles seeded into every new workspace. They can't be deleted or edited,
 * so every workspace always has a working Admin. Custom roles cover the rest.
 */
export const SYSTEM_ROLES: readonly RoleTemplate[] = [
  {
    key: 'admin',
    name: 'Admin',
    description: 'Full access to the workspace, including billing and security.',
    permissions: all,
    dataScope: 'org',
  },
  {
    key: 'sales_manager',
    name: 'Sales Manager',
    description: 'Runs the sales team: members, settings and reports, without billing.',
    permissions: without('billing:manage'),
    dataScope: 'org',
  },
  {
    key: 'team_manager',
    name: 'Team Manager',
    description: "Leads a team: works their own and their team's leads, deals and campaigns.",
    permissions: [
      'leads:view',
      'leads:create',
      'leads:update',
      'leads:delete',
      'leads:import',
      'leads:export',
      'companies:view',
      'companies:manage',
      'companies:import',
      'companies:export',
      'contacts:view',
      'contacts:manage',
      'contacts:import',
      'contacts:export',
      'deals:view',
      'deals:manage',
      'deals:export',
      'goals:manage',
      'tasks:view',
      'tasks:manage',
      'campaigns:view',
      'campaigns:manage',
      'reports:view',
      'members:view',
      'teams:view',
    ],
    dataScope: 'team',
  },
  {
    key: 'deal_manager',
    name: 'Deal Manager',
    description: 'Focuses on deals and pipelines.',
    permissions: [
      'leads:view',
      'companies:view',
      'contacts:view',
      'deals:view',
      'deals:manage',
      'deals:export',
      'tasks:view',
      'tasks:manage',
      'reports:view',
      'members:view',
    ],
    dataScope: 'own',
  },
  {
    key: 'workflow_manager',
    name: 'Workflow Manager',
    description: 'Focuses on email campaigns and contact lists.',
    permissions: [
      'leads:view',
      'leads:update',
      'companies:view',
      'contacts:view',
      'contacts:manage',
      'contacts:import',
      'tasks:view',
      'tasks:manage',
      'campaigns:view',
      'campaigns:manage',
      'members:view',
    ],
    dataScope: 'own',
  },
  {
    key: 'sales_rep',
    name: 'Sales Rep',
    description: 'Works their own leads, tasks, notes and emails.',
    permissions: [
      'leads:view',
      'leads:create',
      'leads:update',
      'companies:view',
      'companies:manage',
      'contacts:view',
      'contacts:manage',
      'deals:view',
      'deals:manage',
      'tasks:view',
      'tasks:manage',
      'campaigns:view',
      'members:view',
    ],
    dataScope: 'own',
  },
];

export const DEFAULT_MEMBER_ROLE: SystemRoleKey = 'sales_rep';
