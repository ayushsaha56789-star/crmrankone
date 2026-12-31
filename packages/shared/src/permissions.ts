/**
 * Permission catalogue. A role is a set of these keys plus a data scope.
 * Keys are `<resource>:<action>` so they read well in code and in the audit log.
 */
export const PERMISSIONS = [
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
  'members:manage',
  'roles:manage',
  'teams:view',
  'teams:manage',
  'settings:manage',
  'billing:manage',
  'audit:view',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

/**
 * Which records a user can see, independent of what they can do.
 * - own:  records they own or created
 * - team: their own records plus those of people in their teams
 * - org:  every record in the organization
 */
export const DATA_SCOPES = ['own', 'team', 'org'] as const;
export type DataScope = (typeof DATA_SCOPES)[number];

export interface PermissionItem {
  key: Permission;
  label: string;
  description: string;
}

export interface PermissionGroup {
  key: string;
  label: string;
  items: PermissionItem[];
}

/** Human-readable catalogue, used by the role editor UI. */
export const PERMISSION_GROUPS: PermissionGroup[] = [
  {
    key: 'leads',
    label: 'Leads',
    items: [
      { key: 'leads:view', label: 'View leads', description: 'See leads within the role data scope' },
      { key: 'leads:create', label: 'Create leads', description: 'Add new leads by hand' },
      { key: 'leads:update', label: 'Edit leads', description: 'Change lead details, status and owner' },
      { key: 'leads:delete', label: 'Delete leads', description: 'Permanently remove leads' },
      { key: 'leads:import', label: 'Import leads', description: 'Bulk upload leads from CSV or Excel' },
      { key: 'leads:export', label: 'Export leads', description: 'Download lead data' },
    ],
  },
  {
    key: 'companies',
    label: 'Companies',
    items: [
      { key: 'companies:view', label: 'View companies', description: 'See company records' },
      {
        key: 'companies:manage',
        label: 'Manage companies',
        description: 'Create, edit and delete companies',
      },
      { key: 'companies:import', label: 'Import companies', description: 'Bulk upload companies from CSV' },
      { key: 'companies:export', label: 'Export companies', description: 'Download company data' },
    ],
  },
  {
    key: 'contacts',
    label: 'Contacts',
    items: [
      {
        key: 'contacts:view',
        label: 'View contacts',
        description: 'See contacts within the role data scope',
      },
      {
        key: 'contacts:manage',
        label: 'Manage contacts',
        description: 'Create, edit and delete contacts',
      },
      { key: 'contacts:import', label: 'Import contacts', description: 'Bulk upload contacts from CSV' },
      { key: 'contacts:export', label: 'Export contacts', description: 'Download contact data' },
    ],
  },
  {
    key: 'deals',
    label: 'Deals',
    items: [
      { key: 'deals:view', label: 'View deals', description: 'See deals and the deal pipeline' },
      { key: 'deals:manage', label: 'Manage deals', description: 'Create, move, win or lose deals' },
      { key: 'deals:export', label: 'Export deals', description: 'Download deal data' },
    ],
  },
  {
    key: 'goals',
    label: 'Goals',
    items: [
      {
        key: 'goals:manage',
        label: 'Set goals for others',
        description: 'Set goals for the workspace, teams and teammates in the role data scope',
      },
    ],
  },
  {
    key: 'tasks',
    label: 'Tasks',
    items: [
      { key: 'tasks:view', label: 'View tasks', description: 'See tasks' },
      { key: 'tasks:manage', label: 'Manage tasks', description: 'Create, assign and complete tasks' },
    ],
  },
  {
    key: 'campaigns',
    label: 'Email campaigns',
    items: [
      { key: 'campaigns:view', label: 'View campaigns', description: 'See campaigns and their results' },
      { key: 'campaigns:manage', label: 'Manage campaigns', description: 'Build, start and stop campaigns' },
    ],
  },
  {
    key: 'reports',
    label: 'Reports',
    items: [{ key: 'reports:view', label: 'View reports', description: 'Open dashboards and reports' }],
  },
  {
    key: 'workspace',
    label: 'Workspace administration',
    items: [
      { key: 'members:view', label: 'View members', description: 'See who is in the workspace' },
      { key: 'members:manage', label: 'Manage members', description: 'Invite, deactivate and change roles' },
      { key: 'roles:manage', label: 'Manage roles', description: 'Create and edit custom roles' },
      { key: 'teams:view', label: 'View teams', description: 'See teams and their members' },
      { key: 'teams:manage', label: 'Manage teams', description: 'Create teams and set managers' },
      {
        key: 'settings:manage',
        label: 'Manage settings',
        description: 'Workspace name, statuses, pipelines, custom fields and defaults',
      },
      { key: 'billing:manage', label: 'Manage billing', description: 'Plans, payment methods and invoices' },
      { key: 'audit:view', label: 'View audit log', description: 'See security and admin events' },
    ],
  },
];

export function isPermission(value: string): value is Permission {
  return (PERMISSIONS as readonly string[]).includes(value);
}
