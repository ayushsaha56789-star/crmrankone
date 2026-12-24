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

| Method | Path            | Auth              | Body                                                               | Response          |
| ------ | --------------- | ----------------- | ------------------------------------------------------------------ | ----------------- |
| GET    | `/organization` | ✓                 | —                                                                  | `OrganizationDTO` |
| PATCH  | `/organization` | `settings:manage` | `UpdateOrganizationInput` (name, timezone, currency, leadStatuses) | `OrganizationDTO` |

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

Leads also accept `companyId` (create/update) and filter by `companyId` (list). Linking a company copies its name into `companyName` and keeps it in sync on renames; typing a different `companyName` on a linked lead unlinks it. The company must be one the caller can see (`companies:view` + scope), otherwise `400` on `companyId`. Deleting a lead deletes its notes and tasks.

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

People at a company: `GET /leads?companyId=<id>`.

### Tasks (`/tasks`)

A task is visible when its assignee or creator is in the caller's data scope. `related` (a lead or company) must be visible to the caller.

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

Notes live on a lead or a company and inherit its access: reading needs the parent's view permission and scope; writing needs `leads:update` / `companies:manage`. Only the author can edit the body; the author or an org-scoped editor can delete. Notes on records you can't see are `404`.

| Method | Path         | Body / Query                                             | Response                                                                 |
| ------ | ------------ | -------------------------------------------------------- | ------------------------------------------------------------------------ |
| GET    | `/notes`     | `parentType, parentId, page, limit`                      | `Paginated<NoteDTO>` (pinned first, newest first; `canEdit`/`canDelete`) |
| POST   | `/notes`     | `NoteCreateInput` (`parentType, parentId, body, pinned`) | `201 NoteDTO`                                                            |
| PATCH  | `/notes/:id` | `{ body?, pinned? }`                                     | `NoteDTO` (`editedAt` set on body edits)                                 |
| DELETE | `/notes/:id` | —                                                        | `204`                                                                    |

`body` is HTML from the editor; the server sanitises it against `NOTE_ALLOWED_TAGS` (scripts, event handlers, styles and non-http(s)/mailto links are removed; links get `target="_blank" rel="noopener noreferrer nofollow"`) and stores a plain-text copy in `text`.

### Dashboard (`/dashboard`)

| Method | Path                 | Auth         | Response                               |
| ------ | -------------------- | ------------ | -------------------------------------- |
| GET    | `/dashboard/summary` | `leads:view` | `DashboardSummary` (scoped like leads) |
