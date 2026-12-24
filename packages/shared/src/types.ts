import type { LeadSource, LeadStatusDef } from './leads.js';
import type { DataScope, Permission } from './permissions.js';
import type { Plan, PlanLimits } from './plans.js';
import type { SystemRoleKey } from './roles.js';

/** Machine-readable error codes. The UI switches on these, never on messages. */
export const ERROR_CODES = [
  'VALIDATION_ERROR',
  'BAD_REQUEST',
  'UNAUTHORIZED',
  'TOKEN_EXPIRED',
  'SESSION_REVOKED',
  'REFRESH_RACE',
  'FORBIDDEN',
  'CSRF_REJECTED',
  'NOT_FOUND',
  'CONFLICT',
  'ACCOUNT_LOCKED',
  'ACCOUNT_DISABLED',
  'RATE_LIMITED',
  'SUBSCRIPTION_LIMIT_REACHED',
  'FEATURE_NOT_IN_PLAN',
  'PAYLOAD_TOO_LARGE',
  'SERVICE_UNAVAILABLE',
  'INTERNAL',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export interface ApiErrorBody {
  status: number;
  code: ErrorCode;
  message: string;
  /** Field errors for VALIDATION_ERROR: { "email": ["Enter a valid email address"] } */
  fields?: Record<string, string[]>;
  details?: Record<string, unknown>;
  requestId?: string;
}

/** Header the web app sends on cookie-authenticated calls (refresh/logout) as CSRF defence. */
export const CSRF_HEADER = 'x-rankone-csrf';
/** Header a platform admin sends to act inside another workspace. */
export const ORG_OVERRIDE_HEADER = 'x-org-id';

export interface Paginated<T> {
  results: T[];
  page: number;
  limit: number;
  totalPages: number;
  totalResults: number;
}

export type UserStatus = 'active' | 'deactivated';

export interface UserRef {
  id: string;
  fullName: string;
  email: string;
}

export interface UserDTO {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  fullName: string;
  title: string | null;
  phone: string | null;
  timezone: string | null;
  status: UserStatus;
  emailVerified: boolean;
  isOwner: boolean;
  isPlatformAdmin: boolean;
  roleId: string;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface MemberDTO extends UserDTO {
  role: { id: string; name: string };
}

export interface RoleDTO {
  id: string;
  key: SystemRoleKey | null;
  name: string;
  description: string | null;
  permissions: Permission[];
  dataScope: DataScope;
  isSystem: boolean;
  memberCount?: number;
  createdAt: string;
}

export interface TeamDTO {
  id: string;
  name: string;
  description: string | null;
  managers: UserRef[];
  members: UserRef[];
  createdAt: string;
}

export interface OrganizationDTO {
  id: string;
  name: string;
  slug: string;
  plan: Plan;
  timezone: string;
  currency: string;
  leadStatuses: LeadStatusDef[];
  createdAt: string;
}

export interface MeResponse {
  user: UserDTO;
  organization: OrganizationDTO;
  role: RoleDTO;
  permissions: Permission[];
  dataScope: DataScope;
  limits: PlanLimits;
  /** True when a platform admin is acting inside another workspace. */
  impersonating: boolean;
}

export interface AuthResponse {
  accessToken: string;
  /** Seconds until the access token expires. */
  expiresIn: number;
  me: MeResponse;
}

export interface RefreshResponse {
  accessToken: string;
  expiresIn: number;
}

export interface SessionDTO {
  id: string;
  browser: string;
  os: string;
  ip: string | null;
  createdAt: string;
  lastUsedAt: string;
  current: boolean;
}

export interface InviteDTO {
  id: string;
  email: string;
  role: { id: string; name: string };
  invitedBy: UserRef | null;
  expiresAt: string;
  createdAt: string;
}

export interface InvitePreview {
  email: string;
  organizationName: string;
  invitedBy: string | null;
  roleName: string;
}

export interface LeadDTO {
  id: string;
  firstName: string;
  lastName: string | null;
  fullName: string;
  email: string | null;
  phone: string | null;
  title: string | null;
  companyName: string | null;
  website: string | null;
  linkedinUrl: string | null;
  status: string;
  source: LeadSource;
  tags: string[];
  owner: UserRef | null;
  value: number | null;
  score: number;
  city: string | null;
  country: string | null;
  description: string | null;
  rank: number;
  lastActivityAt: string | null;
  createdBy: UserRef | null;
  createdAt: string;
  updatedAt: string;
}

export interface LeadBoardColumn {
  status: string;
  total: number;
  totalValue: number;
  leads: LeadDTO[];
}

export interface LeadBoardResponse {
  columns: LeadBoardColumn[];
}

export interface BulkResult {
  matched: number;
  modified: number;
}

export type ActivityType =
  | 'lead.created'
  | 'lead.updated'
  | 'lead.status_changed'
  | 'lead.assigned'
  | 'lead.deleted'
  | 'member.invited'
  | 'member.joined';

export interface ActivityDTO {
  id: string;
  type: ActivityType;
  entityType: 'lead' | 'member';
  entityId: string;
  entityLabel: string | null;
  actor: UserRef | null;
  changes: Record<string, { from: unknown; to: unknown }> | null;
  createdAt: string;
}

export interface AuditLogDTO {
  id: string;
  action: string;
  actor: UserRef | null;
  ip: string | null;
  userAgent: string | null;
  meta: Record<string, unknown> | null;
  createdAt: string;
}

export interface DashboardSummary {
  totals: {
    leads: number;
    newThisWeek: number;
    newLastWeek: number;
    openPipelineValue: number;
    converted: number;
    conversionRate: number;
  };
  byStatus: { status: string; count: number; value: number }[];
  bySource: { source: LeadSource; count: number }[];
  trend: { date: string; count: number }[];
  topLeads: LeadDTO[];
  recentActivity: ActivityDTO[];
}

export interface HealthResponse {
  status: 'ok' | 'degraded';
  uptime: number;
  version: string;
  checks?: Record<string, 'up' | 'down'>;
}
