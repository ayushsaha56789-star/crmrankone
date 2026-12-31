# RankOne CRM — REST API (v1)

Base path: `/v1`. All request and response types live in [`packages/shared`](../packages/shared/src) (`@rankone/shared`), so the API and the web app share one contract.

## Conventions

| Topic       | Rule                                                                                                                                                                                                 |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Format      | JSON only. Bodies are capped at 100 KB. Unknown body keys are rejected (`400 VALIDATION_ERROR`).                                                                                                     |
| IDs         | 24-char hex strings, exposed as `id` (never `_id`). Dates are ISO-8601 strings.                                                                                                                      |
| Lists       | `?page=1&limit=25&sortBy=field:asc\|desc&q=search` → `Paginated<T>` = `{ results, page, limit, totalPages, totalResults }`. Multi-value filters are comma separated: `?status=new,qualified`.        |
| Errors      | `ApiErrorBody` = `{ status, code, message, fields?, details?, requestId }`. Switch on `code` (see `ERROR_CODES`), never on `message`. `fields` maps a field path to messages for `VALIDATION_ERROR`. |
| Quotas      | `402` with `code: SUBSCRIPTION_LIMIT_REACHED` or `FEATURE_NOT_IN_PLAN` → show the upgrade dialog. `details` has `{ limit, current, plan }` or `{ feature, plan }`.                                   |
| Rate limits | `429 RATE_LIMITED` with a `Retry-After` header (seconds).                                                                                                                                            |
| Caching     | Every `/v1` response is `Cache-Control: no-store`.                                                                                                                                                   |
| Tracing     | Every response has `X-Request-Id`; error bodies repeat it as `requestId`.                                                                                                                            |

## Authentication model

- **Access token**: short-lived JWT (15 min), returned in the JSON body. The web app keeps it **in memory only** (never localStorage) and sends `Authorization: Bearer <token>`.
- **Refresh token**: opaque, rotated on every use, stored server-side as a hash. Sent only as an `httpOnly`, `SameSite=Strict` cookie scoped to `/v1/auth`. JavaScript never sees it.
- **CSRF**: cookie-authenticated calls (`POST /auth/refresh`, `POST /auth/logout`) must send the header `x-rankone-csrf: 1` (`CSRF_HEADER`). Requests from origins outside the allow-list are rejected.
- **Refresh flow (client)**:
  1. Before the token expires (≈60 s early), or after a `401 TOKEN_EXPIRED`, call `POST /auth/refresh` with `credentials: 'include'`.
  2. Run only **one** refresh at a time (single-flight promise; across tabs use `navigator.locks` when available). Queue other requests behind it and replay them.
  3. `401 REFRESH_RACE` means another tab rotated the token a moment ago: wait ~300 ms and retry the refresh once.
  4. `401 SESSION_REVOKED` / `UNAUTHORIZED` from refresh → clear state and go to `/login`.
- **Reuse detection**: presenting an old refresh token revokes that whole session (stolen-token protection).
- **On app load**: call `POST /auth/refresh`; if it succeeds, call `GET /auth/me`. If it fails, the user is logged out.
- **Platform admin**: may send `x-org-id: <orgId>` (`ORG_OVERRIDE_HEADER`) to act inside another workspace; `me.impersonating` is then `true`.

## Endpoints

`Auth` column: — = public, ✓ = signed in, otherwise the permission required.

### Health

| Method | Path            | Auth | Response                                                      |
| ------ | --------------- | ---- | ------------------------------------------------------------- |
| GET    | `/health`       | —    | `HealthResponse` (liveness)                                   |
| GET    | `/health/ready` | —    | `HealthResponse` with `checks` (DB, cache); 503 when degraded |

### Auth & session (`/auth`)

| Method | Path                        | Auth                 | Body                  | Response                                                                                                                                  |
| ------ | --------------------------- | -------------------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/auth/register`            | —                    | `RegisterInput`       | `201 AuthResponse` + refresh cookie. Creates the workspace (Free plan), seeds system roles and statuses; the user is its Admin and owner. |
| POST   | `/auth/login`               | —                    | `LoginInput`          | `200 AuthResponse` + cookie. `401 UNAUTHORIZED` (generic message), `423 ACCOUNT_LOCKED`, `403 ACCOUNT_DISABLED`, `429`                    |
| POST   | `/auth/refresh`             | cookie + CSRF header | —                     | `RefreshResponse` + rotated cookie                                                                                                        |
| POST   | `/auth/logout`              | cookie + CSRF header | —                     | `204`, cookie cleared                                                                                                                     |
| GET    | `/auth/me`                  | ✓                    | —                     | `MeResponse`                                                                                                                              |
| POST   | `/auth/forgot-password`     | —                    | `ForgotPasswordInput` | `202` always (no account enumeration)                                                                                                     |
| POST   | `/auth/reset-password`      | —                    | `ResetPasswordInput`  | `204`. Revokes every session of the user.                                                                                                 |
| POST   | `/auth/verify-email`        | —                    | `{ token }`           | `204`                                                                                                                                     |
| POST   | `/auth/resend-verification` | ✓                    | —                     | `202`                                                                                                                                     |
| POST   | `/auth/change-password`     | ✓                    | `ChangePasswordInput` | `204`. Revokes all _other_ sessions.                                                                                                      |
| GET    | `/auth/sessions`            | ✓                    | —                     | `SessionDTO[]` (newest first, `current` flags this device)                                                                                |
| DELETE | `/auth/sessions/:id`        | ✓                    | —                     | `204`                                                                                                                                     |
| DELETE | `/auth/sessions`            | ✓                    | —                     | `204`, signs out every _other_ device                                                                                                     |
| GET    | `/auth/invites/:token`      | —                    | —                     | `InvitePreview`                                                                                                                           |
| POST   | `/auth/accept-invite`       | —                    | `AcceptInviteInput`   | `201 AuthResponse` + cookie                                                                                                               |

### Members & invites (`/users`)

| Method | Path                        | Auth                              | Body / Query                     | Response                                                                           |
| ------ | --------------------------- | --------------------------------- | -------------------------------- | ---------------------------------------------------------------------------------- |
| GET    | `/users`                    | `members:view`                    | `?q=&status=active\|deactivated` | `MemberDTO[]`                                                                      |
| PATCH  | `/users/me`                 | ✓                                 | `UpdateProfileInput`             | `UserDTO`                                                                          |
| PATCH  | `/users/:id`                | `members:manage`                  | `UpdateMemberInput`              | `MemberDTO`. The owner can't be demoted or deactivated; you can't change yourself. |
| GET    | `/users/invites`            | `members:manage`                  | —                                | `InviteDTO[]` (pending)                                                            |
| POST   | `/users/invites`            | `members:manage` + verified email | `InviteMemberInput`              | `201 InviteDTO`. `402` when the plan's user limit is reached.                      |
| POST   | `/users/invites/:id/resend` | `members:manage`                  | —                                | `InviteDTO`                                                                        |
| DELETE | `/users/invites/:id`        | `members:manage`                  | —                                | `204`                                                                              |

### Roles (`/roles`)

| Method | Path         | Auth                                        | Body                 | Response                                       |
| ------ | ------------ | ------------------------------------------- | -------------------- | ---------------------------------------------- |
| GET    | `/roles`     | `members:view`                              | —                    | `RoleDTO[]` with `memberCount`                 |
| POST   | `/roles`     | `roles:manage` + plan feature `customRoles` | `RoleInput`          | `201 RoleDTO`                                  |
| PATCH  | `/roles/:id` | `roles:manage`                              | `Partial<RoleInput>` | `RoleDTO`. System roles are read-only (`403`). |
| DELETE | `/roles/:id` | `roles:manage`                              | —                    | `204`. `409` if members still use it.          |

### Teams (`/teams`)

Teams power the `team` data scope: a team-scoped user sees their own records plus those of everyone in any team they manage or belong to.

| Method | Path         | Auth                                  | Body                                                          | Response      |
| ------ | ------------ | ------------------------------------- | ------------------------------------------------------------- | ------------- |
| GET    | `/teams`     | `teams:view`                          | —                                                             | `TeamDTO[]`   |
| POST   | `/teams`     | `teams:manage` + plan feature `teams` | `TeamInput` (`name, description?, managerIds[], memberIds[]`) | `201 TeamDTO` |
| PATCH  | `/teams/:id` | `teams:manage` + plan feature `teams` | `Partial<TeamInput>` (omitted lists are left unchanged)       | `TeamDTO`     |
| DELETE | `/teams/:id` | `teams:manage`                        | —                                                             | `204`         |

### Organization (`/organization`)

| Method | Path            | Auth              | Body                                                                             | Response          |
| ------ | --------------- | ----------------- | -------------------------------------------------------------------------------- | ----------------- |
| GET    | `/organization` | ✓                 | —                                                                                | `OrganizationDTO` |
| PATCH  | `/organization` | `settings:manage` | `UpdateOrganizationInput` (name, timezone, currency, leadStatuses, dealSettings) | `OrganizationDTO` |

### Audit log (`/audit-logs`)

| Method | Path          | Auth         | Query                 | Response                 |
| ------ | ------------- | ------------ | --------------------- | ------------------------ |
| GET    | `/audit-logs` | `audit:view` | `?page&limit&action=` | `Paginated<AuditLogDTO>` |

### Leads (`/leads`)

All lead reads are limited by the caller's **data scope** (`own` / `team` / `org`). A lead outside scope is a `404`, never a `403`.

| Method | Path                  | Auth                                       | Body / Query                                                                                                         | Response                                                                               |
| ------ | --------------------- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| GET    | `/leads`              | `leads:view`                               | `LeadListQuery`: `page, limit, sortBy, q, status, source, ownerId (id or 'unassigned'), tag, createdFrom, createdTo` | `Paginated<LeadDTO>`                                                                   |
| GET    | `/leads/board`        | `leads:view`                               | `q, ownerId, source, tag, perColumn`                                                                                 | `LeadBoardResponse` (one column per org status, in order, cards sorted by `rank`)      |
| GET    | `/leads/tags`         | `leads:view`                               | —                                                                                                                    | `string[]` (tags in use, for filters)                                                  |
| POST   | `/leads`              | `leads:create`                             | `LeadCreateInput`                                                                                                    | `201 LeadDTO`. `409` duplicate email in the workspace. `402` at the plan's lead limit. |
| POST   | `/leads/bulk`         | `leads:update` (`leads:delete` for delete) | `LeadBulkInput`                                                                                                      | `BulkResult`                                                                           |
| GET    | `/leads/:id`          | `leads:view`                               | —                                                                                                                    | `LeadDTO`                                                                              |
| PATCH  | `/leads/:id`          | `leads:update`                             | `LeadUpdateInput`                                                                                                    | `LeadDTO`                                                                              |
| PATCH  | `/leads/:id/move`     | `leads:update`                             | `LeadMoveInput` (`status`, `afterId` = card above, `beforeId` = card below)                                          | `LeadDTO`                                                                              |
| DELETE | `/leads/:id`          | `leads:delete`                             | —                                                                                                                    | `204`                                                                                  |
| GET    | `/leads/:id/activity` | `leads:view`                               | —                                                                                                                    | `ActivityDTO[]` (newest first, max 100)                                                |
| POST   | `/leads/:id/convert`  | `leads:update` + `deals:manage`            | `LeadConvertInput`                                                                                                   | `201 LeadConvertResult`. See [Lead → deal](#lead--deal).                               |

**Custom fields** (leads, companies, contacts and deals alike): records carry `customFields`, create/update accept it (see [Custom fields](#custom-fields-custom-fields)), lists sort by `sortBy=cf.<key>:asc|desc` and filter with `cf`: up to 10 comma-separated `key:op[:value]` filters (`formatCfFilter` / `parseCfFilter`; the value is URI-encoded). Operators per type are in `CF_FILTER_OPS_BY_TYPE`: `in` (option keys separated by `|`), `gte` / `lte` / `eq` (numbers or `YYYY-MM-DD`; `eq` on a checkbox takes `true` / `false`), `contains` (case-insensitive), `set`, `empty`. Filters on deleted fields are ignored so saved views keep working; malformed ones are `400` on `cf`. The lead board accepts `cf` too.

Leads also accept `companyId` (create/update) and filter by `companyId` (list). Linking a company copies its name into `companyName` and keeps it in sync on renames; typing a different `companyName` on a linked lead unlinks it. The company must be one the caller can see (`companies:view` + scope), otherwise `400` on `companyId`. Deleting a lead deletes its notes and tasks; deals converted from it stay, without the link.

### Companies (`/companies`)

Scoped like leads (owner or creator in the caller's data scope); out of scope is `404`.

| Method | Path                      | Auth               | Body / Query                                                               | Response                                                                                                  |
| ------ | ------------------------- | ------------------ | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| GET    | `/companies`              | `companies:view`   | `CompanyListQuery`: `page, limit, sortBy, q, industry, size, ownerId, tag` | `Paginated<CompanyDTO>` (`leadCount` counts only leads the caller can see)                                |
| GET    | `/companies/industries`   | `companies:view`   | —                                                                          | `string[]` (industries in use)                                                                            |
| POST   | `/companies`              | `companies:manage` | `CompanyCreateInput` (`domain` is filled from `website` when empty)        | `201 CompanyDTO`. `409` (`details.field = 'domain'`) when the domain exists in the workspace.             |
| GET    | `/companies/:id`          | `companies:view`   | —                                                                          | `CompanyDTO`                                                                                              |
| PATCH  | `/companies/:id`          | `companies:manage` | `CompanyUpdateInput`                                                       | `CompanyDTO`. Renames update linked leads' `companyName`.                                                 |
| DELETE | `/companies/:id`          | `companies:manage` | —                                                                          | `204`. Linked leads are unlinked (they keep the name as text); the company's notes and tasks are deleted. |
| GET    | `/companies/:id/activity` | `companies:view`   | —                                                                          | `ActivityDTO[]`                                                                                           |

People at a company: `GET /leads?companyId=<id>` and `GET /contacts?companyId=<id>`. `CompanyDTO.contactCount` counts contacts the caller can see. Deleting a company also unlinks its contacts and deals (deals keep their history).

### Tasks (`/tasks`)

A task is visible when its assignee or creator is in the caller's data scope. `related` (a lead, deal, company or contact) must be visible to the caller.

| Method | Path             | Auth           | Body / Query                                                                                                                                                                      | Response                                                                               |
| ------ | ---------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| GET    | `/tasks`         | `tasks:view`   | `TaskListQuery`: `status (open·done·all), assignee (ids, me, unassigned), type, priority, relatedType, relatedId, due (overdue·none·any), dueFrom, dueTo, q, sortBy, page, limit` | `Paginated<TaskDTO>`; `sortBy=dueAt:asc` (default) puts undated tasks last             |
| GET    | `/tasks/summary` | `tasks:view`   | `dayEnd` = end of the user's local today                                                                                                                                          | `TaskSummary` for open tasks assigned to the caller                                    |
| POST   | `/tasks`         | `tasks:manage` | `TaskCreateInput` (assignee defaults to the caller)                                                                                                                               | `201 TaskDTO`. `400` on `related` / `assigneeId` / `remindAt` (must be in the future). |
| GET    | `/tasks/:id`     | `tasks:view`   | —                                                                                                                                                                                 | `TaskDTO`                                                                              |
| PATCH  | `/tasks/:id`     | `tasks:manage` | `TaskUpdateInput`, incl. `status: 'done' \| 'open'`                                                                                                                               | `TaskDTO`. A new `remindAt` re-arms the reminder.                                      |
| DELETE | `/tasks/:id`     | `tasks:manage` | —                                                                                                                                                                                 | `204`                                                                                  |

`dueFrom`/`dueTo` are half-open (`dueFrom <= dueAt < dueTo`). All-day tasks store the end of the chosen local day. **Reminders:** a loop in every API instance emails the assignee (or creator) when `remindAt` passes. Each task is claimed atomically, so a reminder goes out once even with several instances; failures are retried up to 3 times.

### Notes (`/notes`)

Notes live on a lead, deal, company or contact and inherit its access: reading needs the parent's view permission and scope; writing needs `leads:update` / `deals:manage` / `companies:manage` / `contacts:manage`. Only the author can edit the body; the author or an org-scoped editor can delete. Notes on records you can't see are `404`.

| Method | Path         | Body / Query                                             | Response                                                                 |
| ------ | ------------ | -------------------------------------------------------- | ------------------------------------------------------------------------ |
| GET    | `/notes`     | `parentType, parentId, page, limit`                      | `Paginated<NoteDTO>` (pinned first, newest first; `canEdit`/`canDelete`) |
| POST   | `/notes`     | `NoteCreateInput` (`parentType, parentId, body, pinned`) | `201 NoteDTO`                                                            |
| PATCH  | `/notes/:id` | `{ body?, pinned? }`                                     | `NoteDTO` (`editedAt` set on body edits)                                 |
| DELETE | `/notes/:id` | —                                                        | `204`                                                                    |

`body` is HTML from the editor; the server sanitises it against `NOTE_ALLOWED_TAGS` (scripts, event handlers, styles and non-http(s)/mailto links are removed; links get `target="_blank" rel="noopener noreferrer nofollow"`) and stores a plain-text copy in `text`.

### Contacts (`/contacts`)

People you work with at a company who aren't leads you're selling to (a CFO, an assistant, a technical evaluator). Scoped like companies (owner or creator in the caller's data scope); out of scope is `404`. Tasks, notes and files attach to contacts with `type`/`parentType` `contact`.

| Method | Path                     | Auth              | Body / Query                                                                                               | Response                                                                                                                      |
| ------ | ------------------------ | ----------------- | ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/contacts`              | `contacts:view`   | `ContactListQuery`: `page, limit, sortBy, q, companyId (ids or 'none'), ownerId (id or 'unassigned'), tag` | `Paginated<ContactDTO>`                                                                                                       |
| GET    | `/contacts/tags`         | `contacts:view`   | —                                                                                                          | `string[]` (tags in use)                                                                                                      |
| POST   | `/contacts`              | `contacts:manage` | `ContactCreateInput`                                                                                       | `201 ContactDTO`. `409` (`details.field = 'email'`) when the email exists. `400` on `companyId` if the company isn't visible. |
| GET    | `/contacts/:id`          | `contacts:view`   | —                                                                                                          | `ContactDTO`                                                                                                                  |
| PATCH  | `/contacts/:id`          | `contacts:manage` | `ContactUpdateInput`                                                                                       | `ContactDTO`                                                                                                                  |
| DELETE | `/contacts/:id`          | `contacts:manage` | —                                                                                                          | `204`. Deletes the contact's tasks, notes and files.                                                                          |
| GET    | `/contacts/:id/activity` | `contacts:view`   | —                                                                                                          | `ActivityDTO[]`                                                                                                               |

### Pipelines (`/pipelines`)

A pipeline is the ordered list of stages a deal moves through. Every workspace has a default pipeline with the standard stages (`DEFAULT_DEAL_STAGES`: Qualified, Discovery, Proposal sent, Negotiation, Verbal commit), created at sign-up and, for older workspaces, on first use. **Won and lost aren't stages**: they are the deal's `status`, so a closed deal keeps the stage it closed in.

| Method | Path             | Auth              | Body                                                                     | Response                                                                           |
| ------ | ---------------- | ----------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| GET    | `/pipelines`     | `deals:view`      | —                                                                        | `PipelineDTO[]`, default first                                                     |
| POST   | `/pipelines`     | `settings:manage` | `PipelineCreateInput` `{ name, stages? }` (default: the standard stages) | `201 PipelineDTO`. `402` at the plan's `maxPipelines`; `409` at 50.                |
| PATCH  | `/pipelines/:id` | `settings:manage` | `PipelineUpdateInput` `{ name?, stages?, isDefault?: true }`             | `PipelineDTO`. `409` when a removed stage still has open deals (`details.stages`). |
| DELETE | `/pipelines/:id` | `settings:manage` | —                                                                        | `204`. `409` for the default pipeline, or while it has deals (`details.deals`).    |

- A stage is `{ key, label, probability (0–100), color (#rrggbb), rotDays (1–365 or null) }`; up to 20 per pipeline. Keys are fixed: send an existing stage's `key` to rename, recolour or reorder it. Closed deals may keep a removed stage.
- Changing a stage's probability updates the open deals in it that follow their stage (not ones with their own probability).
- `rotDays`: an open deal with no activity for longer than that is flagged as rotting (on the board and deal page, and counted on the deal dashboard).
- Changes write `pipeline.created|updated|deleted` audit entries.

**Win and loss reasons** live in the workspace: `PATCH /organization` with `dealSettings: { lostReasons?, wonReasons?, requireLostReason? }` (up to 30 reasons of 120 characters each; only the keys sent change).

### Deals (`/deals`)

Scoped like companies: a deal is visible when its owner or creator is in the caller's data scope; out of scope is `404`. Tasks, notes and files attach to deals with `type`/`parentType` `deal`.

| Method | Path                  | Auth           | Body / Query                                                                                                                                                                                           | Response                                                                                                           |
| ------ | --------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| GET    | `/deals`              | `deals:view`   | `DealListQuery`: `page, limit, sortBy, q, pipelineId, stage, status (open·won·lost), ownerId (ids or 'unassigned'), tag, companyId, contactId, leadId, closeFrom, closeTo, createdFrom, createdTo, cf` | `Paginated<DealDTO>`                                                                                               |
| GET    | `/deals/board`        | `deals:view`   | `pipelineId` (default: the default pipeline), `q, ownerId, tag, closeFrom, closeTo, cf, perColumn`                                                                                                     | `DealBoardResponse`: open deals, one column per stage with count, value and weighted value, cards sorted by `rank` |
| GET    | `/deals/tags`         | `deals:view`   | —                                                                                                                                                                                                      | `string[]`                                                                                                         |
| POST   | `/deals`              | `deals:manage` | `DealCreateInput`                                                                                                                                                                                      | `201 DealDTO`                                                                                                      |
| POST   | `/deals/bulk`         | `deals:manage` | `DealBulkInput`: `delete`, `assign`, `stage` (open deals only, any pipeline), `addTags`, `removeTags`; up to 500 ids                                                                                   | `BulkResult`                                                                                                       |
| GET    | `/deals/:id`          | `deals:view`   | —                                                                                                                                                                                                      | `DealDTO`                                                                                                          |
| PATCH  | `/deals/:id`          | `deals:manage` | `DealUpdateInput`                                                                                                                                                                                      | `DealDTO`                                                                                                          |
| PATCH  | `/deals/:id/move`     | `deals:manage` | `DealMoveInput` (`stage`, `afterId` = card above, `beforeId` = card below)                                                                                                                             | `DealDTO`. `409` for closed deals (reopen first).                                                                  |
| DELETE | `/deals/:id`          | `deals:manage` | —                                                                                                                                                                                                      | `204`. Deletes the deal's tasks, notes and files.                                                                  |
| GET    | `/deals/:id/activity` | `deals:view`   | —                                                                                                                                                                                                      | `ActivityDTO[]`                                                                                                    |

- **Placement.** `pipelineId` defaults to the default pipeline and `stage` to its first stage; a stage must belong to the pipeline (`400` on `stage`). Moving to another pipeline is a `PATCH` with both.
- **Probability** follows the stage. Sending `probability` pins the deal's own; `null` hands it back to the stage. Won deals are 100, lost deals 0. `weightedValue` = `value × probability / 100`.
- **Closing.** `PATCH` with `status: 'won' | 'lost'`, an optional `wonReason` / `lostReason` and `closeNote`. When the workspace sets `requireLostReason`, losing without a reason is `400` on `lostReason`. `status: 'open'` reopens: reasons and the note are cleared, the deal goes to the top of its stage and follows the stage's probability again.
- **Links.** `leadId`, `companyId` and `contactId` must be records the caller can see (`400` on the field). On create, a contact's or lead's company fills in `companyId` when none is given. Deleting a linked lead, company or contact clears the link; the deal stays.
- `expectedCloseDate` is a calendar date (`YYYY-MM-DD`). `DealDTO` also carries `weightedValue`, `stageEnteredAt`, `lastActivityAt`, `closedAt` and the linked `lead`, `company` and `contact` with their names.
- The timeline records `deal.created`, `deal.updated`, `deal.stage_changed`, `deal.assigned`, `deal.won`, `deal.lost` and `deal.reopened`.

### Lead → deal

`POST /leads/:id/convert` turns a qualified lead into a deal in one step:

- `deal`: `title`, `value`, `pipelineId`, `stage`, `expectedCloseDate`, `ownerId`, `customFields` (as on create). The deal is checked before anything is written, so a bad deal never leaves a half-made company or contact behind.
- `createCompany: true` links the company with the lead's company name, creating it when none exists (needs `companies:manage`, else `403`). `createContact: true` does the same for the person, matched by email (needs `contacts:manage`); an existing contact with that email that the caller can't see is `409` (`details.field = 'createContact'`).
- `leadStatus`: the lead's new status (default: the workspace's first "won" status, if any).
- Response `LeadConvertResult` `{ lead, deal, company, contact }`. The lead's timeline gets `lead.converted` with the new deal's id. A lead can be converted more than once (one deal per opportunity).

### Goals (`/goals`)

A target for a number the CRM already tracks, over a period, for the workspace, a team or one person. Progress is computed live from the records (in the workspace's time zone), so it never drifts.

| Method | Path         | Auth          | Body              | Response                         |
| ------ | ------------ | ------------- | ----------------- | -------------------------------- |
| GET    | `/goals`     | ✓             | —                 | `GoalDTO[]` with live `progress` |
| POST   | `/goals`     | ✓ (see below) | `GoalCreateInput` | `201 GoalDTO`                    |
| GET    | `/goals/:id` | ✓             | —                 | `GoalDTO`                        |
| PATCH  | `/goals/:id` | ✓ (see below) | `GoalUpdateInput` | `GoalDTO`                        |
| DELETE | `/goals/:id` | ✓ (see below) | —                 | `204`                            |

- `metric` (`GOAL_METRICS`): `won_value`, `won_deals`, `new_deals` (deal metrics can be narrowed with `pipelineId`), `new_leads`, `completed_tasks`. Progress counts the records the assignee owns (for tasks: completed), or every record for workspace goals.
- `period`: `month`, `quarter` and `year` repeat (progress is always for the current one); `custom` needs `startDate` and `endDate` (inclusive).
- `assignee`: `{ type: 'workspace' | 'team' | 'user', id }` (`id` is `null` for the workspace).
- **Who sees what**: workspace goals, goals of your teams, your own, and goals of people in your data scope. **Who sets what**: anyone can set their own goals; goals for others need `goals:manage` and reach: the workspace needs the org scope, a team needs the org scope or managing that team, a person must be in your data scope. `GoalDTO.canEdit` says whether the caller may change it.
- `progress.status` (`GOAL_STATUSES`): `achieved`; `on_track` while progress keeps pace with the time gone (5% leeway); `behind`; `missed` and `upcoming` for custom periods. Up to 100 goals per workspace.

### Files (`/files`)

Files live on a lead, deal, company or contact and inherit its access like notes: listing and downloading need the parent's view permission and scope; uploading needs the parent's edit permission (`leads:update` / `deals:manage` / `companies:manage` / `contacts:manage`); renaming and deleting are for the uploader, or an org-scoped editor.

| Method | Path                    | Auth       | Body / Query                                                                             | Response                                                                                |
| ------ | ----------------------- | ---------- | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| GET    | `/files`                | ✓          | `parentType, parentId, page, limit (default 50)`                                         | `Paginated<FileDTO>` newest first. Images carry a signed `thumbnailUrl` (valid 15 min). |
| GET    | `/files/usage`          | ✓          | —                                                                                        | `StorageUsage` (`usedBytes`, `limitBytes`, `maxFileBytes`, `fileCount`)                 |
| POST   | `/files`                | ✓          | Query `parentType, parentId`. Body `multipart/form-data` with **one** part named `file`. | `201 FileDTO`. See upload errors below.                                                 |
| GET    | `/files/:id/url`        | ✓          | `disposition = attachment (default) \| inline` (inline: images and PDFs only)            | `FileUrlResponse` `{ url, expiresAt }` (valid 5 min)                                    |
| PATCH  | `/files/:id`            | ✓          | `FileUpdateInput` `{ name }`: the new name **without** extension                         | `FileDTO` (the extension never changes)                                                 |
| DELETE | `/files/:id`            | ✓          | —                                                                                        | `204` (the stored bytes are removed too)                                                |
| GET    | `/files/content/:token` | — (signed) | Served by the local storage driver only                                                  | The bytes, with `Content-Disposition`, `nosniff` and a sandboxing CSP                   |

**Uploads.** One file per request; send several requests for several files (the web app runs 3 at a time and shows progress with `XMLHttpRequest`). The parent is in the query string so access, the plan's storage quota and the declared `Content-Length` are checked **before** the body is read. Errors: `404` parent not visible · `403` no edit permission · `413 PAYLOAD_TOO_LARGE` over `maxFileBytes` · `415 UNSUPPORTED_FILE_TYPE` extension not in `FILE_TYPES`, or the bytes don't match the extension (a `.png` that is really HTML) · `402 SUBSCRIPTION_LIMIT_REACHED` storage quota (`details.resource = 'maxStorageMb'`) · `429` more than 60 uploads per 15 minutes.

**Downloads.** Ask for a signed URL, then navigate to it (`attachment` downloads without leaving the page), open it in a new tab (`inline` PDFs) or use it as an `<img src>`. With S3 the URL is a presigned S3 link; with local storage it is `/v1/files/content/<token>`. Signed URLs are bearer links: anyone holding one can fetch the file until it expires, so they are short-lived and never logged.

### Custom fields (`/custom-fields`)

Workspace-defined fields on leads, companies, contacts and deals. A definition describes the field; records store values in `customFields` keyed by the field's `key`.

| Method | Path                       | Auth              | Body / Query                                                                                          | Response                                                                                                                  |
| ------ | -------------------------- | ----------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/custom-fields`           | ✓ (any member)    | `resource` (optional)                                                                                 | `CustomFieldDTO[]`, by record type then `order`                                                                           |
| POST   | `/custom-fields`           | `settings:manage` | `CustomFieldCreateInput` `{ resource, label, key?, type, options?, required, helpText?, showInList }` | `201 CustomFieldDTO`. `409` key taken (`details.field = 'key'`). `402` at the plan's `maxCustomFields` (per record type). |
| PUT    | `/custom-fields/order`     | `settings:manage` | `{ resource, ids }`: every field of that type, top to bottom                                          | `CustomFieldDTO[]` of that type                                                                                           |
| GET    | `/custom-fields/:id/usage` | `settings:manage` | —                                                                                                     | `{ records, options: { [optionKey]: count } }` across the workspace                                                       |
| PATCH  | `/custom-fields/:id`       | `settings:manage` | `CustomFieldUpdateInput` `{ label?, options?, required?, helpText?, showInList? }`                    | `CustomFieldDTO`                                                                                                          |
| DELETE | `/custom-fields/:id`       | `settings:manage` | —                                                                                                     | `204`                                                                                                                     |

- Types: `text`, `textarea`, `number`, `currency`, `date`, `checkbox`, `select`, `multiselect`, `url`, `email`, `phone` (`CUSTOM_FIELD_TYPE_INFO`). The `key` (made from the label when omitted), `type` and record type are fixed once created. A checkbox can't be required.
- Dropdown options are `{ key, label, color }`. New options get a key from their label; send an existing option's `key` to keep it (renaming keeps the stored values). Removing an option clears it from every record; deleting a field clears its values from every record and drops it from list layouts.
- Stored values: text/long text/link/email/phone are strings (links are http(s) only), number/currency are numbers, date is `YYYY-MM-DD`, checkbox is a boolean, dropdown is an option key, multi-select is option keys. Empty values aren't stored.
- Values on records: `POST`/`PATCH` of a lead, company, contact or deal accept `customFields: { [key]: value | null }`. On PATCH only the keys sent change and `null` clears. Each value is checked against its definition (`validateCustomFields`); problems are `400` with `fields['customFields.<key>']`. Required fields need a value on create and can't be cleared. Unknown keys are `400`. Writes are key-by-key (`$set customFields.<key>`), so people editing different fields at once never overwrite each other.
- Changes show on the record's timeline as `changes['cf.<key>'] = { from, to }`. Definition changes write `custom_field.created|updated|deleted` audit entries.

### List layouts (`/list-layouts`)

Each person's columns (and their order) for the lead, company, contact and deal tables. Columns are built-in keys from `LIST_COLUMNS` or custom fields as `cf.<key>`.

| Method | Path                      | Auth                       | Body                    | Response                                                         |
| ------ | ------------------------- | -------------------------- | ----------------------- | ---------------------------------------------------------------- |
| GET    | `/list-layouts/:resource` | the list's view permission | —                       | `ListLayoutDTO` (`columns: null` while the person uses defaults) |
| PUT    | `/list-layouts/:resource` | the list's view permission | `{ columns: string[] }` | `ListLayoutDTO`. Unknown columns are `400`.                      |
| DELETE | `/list-layouts/:resource` | the list's view permission | —                       | `204` (back to the defaults)                                     |

Defaults are the built-in columns marked `defaultVisible` plus custom fields with `showInList`. The record's name column is always first. Use `resolveListColumns` to turn a saved layout into the columns to render.

### Search (`/search`)

| Method | Path      | Auth | Query                                                                                                                    | Response                                                                                  |
| ------ | --------- | ---- | ------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| GET    | `/search` | ✓    | `q` (2–100 chars), `types` (`lead,deal,company,contact,task,note,file`; default all), `limit` per type (1–10, default 5) | `SearchResponse` `{ query, groups: [{ type, hits: SearchHit[] }] }`, only types with hits |

Every word of `q` must match. Each type is searched only when the caller holds its view permission, and only within their data scope; notes and files only when their parent record is visible. Hits for tasks, notes and files carry `parent` (open that record: `?tab=notes` / `?tab=files`).

### Saved views (`/views`)

Named filter sets for the lead, company, contact and deal lists, shown as tabs. A view stores the list's URL query string; the API checks it against the list's filter schema. Private views belong to their owner; **shared** views appear for everyone in the workspace (each person still sees only the records their scope allows).

| Method | Path         | Auth                                         | Body / Query                                               | Response                                                               |
| ------ | ------------ | -------------------------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------- |
| GET    | `/views`     | ✓ (+ the list's view permission)             | `resource = leads \| companies \| contacts \| deals`       | `SavedViewDTO[]`: the caller's views, then shared ones                 |
| POST   | `/views`     | ✓ (+ view permission)                        | `SavedViewCreateInput` `{ resource, name, query, shared }` | `201 SavedViewDTO`. `400` invalid filters. `409` at 25 views per list. |
| PATCH  | `/views/:id` | owner, or `settings:manage` for shared views | `SavedViewUpdateInput`                                     | `SavedViewDTO`                                                         |
| DELETE | `/views/:id` | owner, or `settings:manage` for shared views | —                                                          | `204`                                                                  |

### Import (`/imports`)

The web app reads the file (CSV/TSV, or an Excel `.xlsx` workbook: one sheet at a time, read in the browser), lets the user map columns to fields (`IMPORT_FIELDS`, auto-guessed with `guessImportField`), then posts mapped rows. Leads, companies and contacts can be imported (`IMPORT_RESOURCES`); deals can be exported but not imported yet. **Always send a dry run first** (`dryRun: true`, the default): it validates every row and reports what would happen without writing anything. Then send the same body with `dryRun: false`.

| Method | Path                 | Auth                                                                                  | Body                 | Response       |
| ------ | -------------------- | ------------------------------------------------------------------------------------- | -------------------- | -------------- |
| POST   | `/imports/:resource` | `leads:import` / `companies:import` / `contacts:import` (+ plan feature `dataImport`) | `ImportRequestInput` | `ImportResult` |

- `rows`: up to 5,000 objects of raw strings keyed by field (`{ "fullName": "Ada Lovelace", "email": "ada@x.io", "tags": "vip; london" }`). Unknown keys are `400`. Body limit for this route: 6 MB.
- Parsing: empty cells are ignored; `fullName` is split when `firstName` is empty; tags split on `,` `;` `|`; numbers accept `$12,500`; lead `status` and `source` accept a key or a label (case-insensitive); company `size` accepts a range (`11-50`) or a head count (`35`); `companyName` (leads, contacts) links to an existing visible company with the same name.
- Duplicates are matched by email (leads, contacts) or by domain, then exact name (companies), both against existing records and earlier rows of the same file. `duplicates: 'skip'` (default) leaves existing records alone; `'update'` fills in the mapped fields on records the caller can edit.
- `ownerId` sets the owner of created records (default: the importer); `tags` are added to every imported record.
- `issues` lists per-row problems (row numbers are 1-based data rows). The lead plan limit is checked for the whole import: a dry run reports it in `warnings`, a real run answers `402`.
- Custom fields are mapped as `cf:<key>` (`importCfField`; request bodies can't have dotted keys) and parsed by type: numbers like `$1,200.50`, dates `YYYY-MM-DD`, `12 Mar 2026` or `March 12, 2026` (day/month-first numbers are refused as ambiguous), checkboxes `yes/no/true/false/1/0`, dropdowns by option label or key, multi-select split on `,` `;` `|`. Issues name the field as `cf:<key>`. Required custom fields must be in every new row; updates change only the custom fields in the file.
- Each real import writes one `data.imported` audit entry with the counts.

### Export (`/exports`)

| Method | Path                 | Auth                                                                     | Query                                               | Response                                                       |
| ------ | -------------------- | ------------------------------------------------------------------------ | --------------------------------------------------- | -------------------------------------------------------------- |
| GET    | `/exports/:resource` | `leads:export` / `companies:export` / `contacts:export` / `deals:export` | The list's filters and `sortBy` (no `page`/`limit`) | `text/csv` attachment (`leads-2026-12-29.csv`), UTF-8 with BOM |

Custom fields follow the built-in columns, headed by their label (`(custom)` is added when it clashes with a built-in header), with option labels and `Yes`/`No`, so the file imports back. At most 50,000 rows, within the caller's data scope. Cells that start with `=`, `+`, `-`, `@`, tab or carriage return are prefixed with `'` so spreadsheets don't run them as formulas (CSV injection). 10 exports per user per hour; each export writes a `data.exported` audit entry. The web app downloads it with `fetch` (bearer token) and saves the blob.

### Dashboard (`/dashboard`)

| Method | Path                 | Auth         | Response                               |
| ------ | -------------------- | ------------ | -------------------------------------- |
| GET    | `/dashboard/summary` | `leads:view` | `DashboardSummary` (scoped like leads) |
| GET    | `/dashboard/deals`   | `deals:view` | `DealDashboard` (scoped like deals)    |

`DealDashboard`: open count, open and weighted value, won this month and last month, win rate, average won value and sales cycle (last 90 days), rotting and overdue counts; open deals of the default pipeline by stage; a six-month forecast by expected close month; six months of won revenue; lost reasons of the last 90 days. Months follow the workspace's time zone.
