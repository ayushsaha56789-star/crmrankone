import type { CompanySize } from './companies.js';
import type { CustomFieldValues } from './customFields.js';
import type { DataResource, SearchType } from './data.js';
import type { FileCategory } from './files.js';
import type { LeadSource, LeadStatusDef } from './leads.js';
import type { DataScope, Permission } from './permissions.js';
import type { Plan, PlanLimits } from './plans.js';
import type { SystemRoleKey } from './roles.js';
import type { RelatedType, TaskPriority, TaskStatus, TaskType } from './tasks.js';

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
  'UNSUPPORTED_FILE_TYPE',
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
  /** The linked company record, when there is one (companyName then mirrors its name). */
  company: CompanyRef | null;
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
  /** Values of the workspace's custom fields. Empty fields are left out. */
  customFields: CustomFieldValues;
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
  | 'company.created'
  | 'company.updated'
  | 'company.deleted'
  | 'contact.created'
  | 'contact.updated'
  | 'contact.deleted'
  | 'file.uploaded'
  | 'file.deleted'
  | 'task.created'
  | 'task.completed'
  | 'note.added'
  | 'member.invited'
  | 'member.joined';

export type ActivityEntityType = 'lead' | 'company' | 'contact' | 'member';

export interface ActivityDTO {
  id: string;
  type: ActivityType;
  entityType: ActivityEntityType;
  entityId: string;
  entityLabel: string | null;
  actor: UserRef | null;
  changes: Record<string, { from: unknown; to: unknown }> | null;
  /** Short context for task/note/file entries: the task title, the start of the note or the file name. */
  detail: string | null;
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

export interface CompanyRef {
  id: string;
  name: string;
  domain: string | null;
}

export interface CompanyDTO {
  id: string;
  name: string;
  domain: string | null;
  website: string | null;
  linkedinUrl: string | null;
  industry: string | null;
  size: CompanySize | null;
  annualRevenue: number | null;
  phone: string | null;
  address: string | null;
  city: string | null;
  country: string | null;
  description: string | null;
  tags: string[];
  owner: UserRef | null;
  /** Leads linked to this company that the caller can see. */
  leadCount: number;
  /** Contacts at this company that the caller can see. */
  contactCount: number;
  lastActivityAt: string | null;
  /** Values of the workspace's custom fields. Empty fields are left out. */
  customFields: CustomFieldValues;
  createdBy: UserRef | null;
  createdAt: string;
  updatedAt: string;
}

/** A lead, company or contact a task, note or file belongs to. */
export interface RelatedRef {
  type: RelatedType;
  id: string;
  /** Person's full name or company name ("Deleted record" if it no longer exists). */
  label: string;
}

export interface ContactDTO {
  id: string;
  firstName: string;
  lastName: string | null;
  fullName: string;
  email: string | null;
  phone: string | null;
  mobile: string | null;
  jobTitle: string | null;
  department: string | null;
  linkedinUrl: string | null;
  company: CompanyRef | null;
  city: string | null;
  country: string | null;
  description: string | null;
  tags: string[];
  owner: UserRef | null;
  lastActivityAt: string | null;
  /** Values of the workspace's custom fields. Empty fields are left out. */
  customFields: CustomFieldValues;
  createdBy: UserRef | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaskDTO {
  id: string;
  title: string;
  description: string | null;
  type: TaskType;
  priority: TaskPriority;
  status: TaskStatus;
  dueAt: string | null;
  allDay: boolean;
  remindAt: string | null;
  reminderSentAt: string | null;
  assignee: UserRef | null;
  related: RelatedRef | null;
  completedAt: string | null;
  completedBy: UserRef | null;
  createdBy: UserRef | null;
  createdAt: string;
  updatedAt: string;
}

/** Open tasks assigned to the caller, bucketed by due date. */
export interface TaskSummary {
  overdue: number;
  today: number;
  upcoming: number;
  noDueDate: number;
  open: number;
}

export interface NoteDTO {
  id: string;
  parentType: RelatedType;
  parentId: string;
  /** Sanitised HTML (see NOTE_ALLOWED_TAGS). Sanitise again before rendering. */
  body: string;
  /** Plain-text version, for previews and search. */
  text: string;
  pinned: boolean;
  author: UserRef | null;
  editedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** Whether the caller may edit the body (authors only). */
  canEdit: boolean;
  /** Whether the caller may delete it (the author, or an org-wide editor). */
  canDelete: boolean;
}

export interface FileDTO {
  id: string;
  /** Display name including the extension ("Proposal v2.pdf"). */
  name: string;
  ext: string;
  /** The type detected from the file's bytes, not the browser's guess. */
  mimeType: string;
  size: number;
  category: FileCategory;
  /** Images and PDFs can be shown inline; everything else downloads. */
  previewable: boolean;
  parentType: RelatedType;
  parentId: string;
  uploadedBy: UserRef | null;
  createdAt: string;
  updatedAt: string;
  /** Short-lived signed URL for a thumbnail (images only), otherwise null. */
  thumbnailUrl: string | null;
  canRename: boolean;
  canDelete: boolean;
}

/** A short-lived signed link to a file's bytes. Open it, put it in an <img>, or let it download. */
export interface FileUrlResponse {
  url: string;
  expiresAt: string;
}

export interface StorageUsage {
  usedBytes: number;
  /** Null when the plan has no storage limit. */
  limitBytes: number | null;
  /** Largest single upload the API accepts. */
  maxFileBytes: number;
  fileCount: number;
}

export interface SearchHit {
  type: SearchType;
  id: string;
  title: string;
  /** Second line: email, job title, company, due date or an excerpt. */
  subtitle: string | null;
  /** For tasks, notes and files: the record they belong to (open that to show the hit). */
  parent: RelatedRef | null;
  /** Company domain, for the logo. */
  domain: string | null;
}

export interface SearchResponse {
  query: string;
  /** Only types with hits, in SEARCH_TYPES order. */
  groups: { type: SearchType; hits: SearchHit[] }[];
}

export interface SavedViewDTO {
  id: string;
  resource: DataResource;
  name: string;
  /** URL query string of the list ("status=new&sortBy=value:desc"). */
  query: string;
  shared: boolean;
  owner: UserRef | null;
  /** The owner, or a workspace admin for shared views. */
  canEdit: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ImportRowIssue {
  /** 1-based position in the submitted rows (the first data row of the CSV is 1). */
  row: number;
  /** The field at fault, or null for a whole-row problem. */
  field: string | null;
  message: string;
}

export interface ImportResult {
  dryRun: boolean;
  total: number;
  /** On a dry run: what would happen. */
  created: number;
  updated: number;
  skipped: number;
  failed: number;
  /** Problems with individual rows (at most 200). Rows with an issue are skipped or failed. */
  issues: ImportRowIssue[];
  /** Whole-import notes, e.g. a plan limit that would be exceeded. */
  warnings: string[];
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
