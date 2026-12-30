# Security controls

What is in place today, where it lives, and how it's tested. Report vulnerabilities privately to the maintainers; don't open public issues for them.

## Identity & sessions

| Control                                                                                         | Where                                     | Test                           |
| ----------------------------------------------------------------------------------------------- | ----------------------------------------- | ------------------------------ |
| Argon2id password hashing (19 MiB, t=2), transparent rehash on login                            | `backend/src/lib/password.ts`             | `auth.test.ts`                 |
| Password policy: 10–128 chars, letter + digit (shared with UI)                                  | `packages/shared/src/schemas/common.ts`   | `auth.test.ts`                 |
| Same error for unknown email and wrong password; dummy hash for timing                          | `auth.service.ts › login`                 | `auth.test.ts`                 |
| Account lockout after 5 failures (15 min) + per-email and per-IP throttles                      | `auth.service.ts`, `auth.routes.ts`       | `auth.test.ts`                 |
| Short-lived JWT (15 min, HS256, iss/aud/alg pinned)                                             | `backend/src/lib/jwt.ts`                  | `auth.test.ts` (forged token)  |
| Refresh token: httpOnly, SameSite=Strict, path-scoped cookie; hashed at rest; rotated every use | `auth.service.ts › refresh`, `cookies.ts` | `auth.test.ts`                 |
| Refresh-token reuse detection revokes the session                                               | `auth.service.ts › refresh`               | `auth.test.ts`                 |
| CSRF: custom header + Origin allow-list on cookie endpoints                                     | `middleware/csrf.ts`                      | `auth.test.ts`                 |
| Immediate revocation on logout, deactivation, role change, password change/reset                | `modules/auth/principal.ts`               | `auth.test.ts`, `rbac.test.ts` |
| Single-use, hashed, expiring email tokens (verify 24 h, reset 30 min, invite 7 d)               | `auth.service.ts`, `users.service.ts`     | `auth.test.ts`                 |
| Forgot-password never reveals whether an account exists                                         | `auth.service.ts › forgotPassword`        | `auth.test.ts`                 |
| Max 20 sessions per user; "sign out other devices"                                              | `auth.service.ts`                         | `auth.test.ts`                 |

## Authorization & tenancy

| Control                                                                                                       | Where                                                       | Test                                            |
| ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | ----------------------------------------------- |
| Tenant isolation enforced in the data layer, fail-closed (queries, aggregates, inserts and streaming cursors) | `backend/src/db/tenantPlugin.ts`                            | `tenantIsolation.test.ts`                       |
| Permission checks on every route                                                                              | `middleware/auth.ts › requirePermission`                    | `rbac.test.ts`                                  |
| Data scope (own/team/org); out-of-scope = 404                                                                 | `leads.service.ts › leadScope`                              | `rbac.test.ts`                                  |
| Same data scope for companies, contacts and tasks; notes and files inherit their parent record's access       | `modules/access/scope.ts`, `access/related.ts`              | `companies/contacts/tasks/notes/files.test.ts`  |
| Tasks, notes, files and lead/contact company links can only point at records the caller can see               | `access/related.ts › findVisibleRelated`, `linkableCompany` | `tasks.test.ts`, `contacts.test.ts`             |
| No privilege escalation (can't grant permissions you lack; can't edit yourself; owner protected)              | `roles.service.ts › assertCanGrant`, `users.service.ts`     | `rbac.test.ts`                                  |
| Plan limits and features enforced server-side (402), including storage quota and import size                  | `backend/src/lib/plan.ts`                                   | `rbac.test.ts`, `files.test.ts`, `data.test.ts` |
| Platform-admin impersonation only via `x-org-id`, audited                                                     | `principal.ts`                                              | `tenantIsolation.test.ts`                       |
| Audit log of security and admin events, plus every import and export (who, what, filters) (1-year TTL)        | `modules/audit`                                             | `rbac.test.ts`, `data.test.ts`                  |

## Input & output

| Control                                                                                                   | Where                                            | Test                            |
| --------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | ------------------------------- |
| Strict Zod schemas: unknown keys rejected, types coerced, lengths capped                                  | `packages/shared/src/schemas`                    | all suites                      |
| NoSQL operator / prototype-pollution keys rejected in bodies                                              | `middleware/sanitize.ts`                         | `security.test.ts`              |
| `simple` query parser: no nested objects from query strings                                               | `app.ts`                                         | `security.test.ts`              |
| Regex input escaped before search; global search has a 2 s server time limit                              | `lib/http.ts › escapeRegex`, `search.service.ts` | `leads.test.ts`, `data.test.ts` |
| `$literal` for user values inside aggregation-pipeline updates                                            | `leads.service.ts › bulkLeads`                   | `leads.test.ts`                 |
| Only http(s) URLs stored (no `javascript:` links)                                                         | `schemas/common.ts › optionalHttpUrl`            | `leads.test.ts`                 |
| Rich text (notes) sanitised server-side against a shared allow-list, and again in the browser (DOMPurify) | `lib/richText.ts`, `NOTE_ALLOWED_TAGS`           | `notes.test.ts`                 |
| Reminder emails HTML-escaped; no header injection via task titles                                         | `tasks/reminders.ts`                             | `tasks.test.ts`                 |
| `<`/`>` refused in names; emails HTML-escaped                                                             | schemas, `auth/emails.ts`                        | —                               |
| Explicit DTO mappers; hashes are `select: false`                                                          | `*.mapper.ts`, models                            | `security.test.ts`              |
| 100 KB body limit (6 MB only on `/v1/imports`); consistent error bodies, no stack traces outside dev      | `app.ts`, `middleware/error.ts`                  | `security.test.ts`              |

## Files, import & export

| Control                                                                                                                                                                                           | Where                                                    | Test                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------- |
| Uploads streamed to a temp file (never buffered in memory); one file, no extra fields; size cap per file (`FILE_MAX_SIZE_MB`)                                                                     | `files/upload.ts`                                        | `files.test.ts`                       |
| Access and storage quota checked **before** the body is read; early refusals close the connection                                                                                                 | `files.service.ts › uploadFile`                          | `files.test.ts`                       |
| Extension allow-list (no SVG, HTML, scripts or macro-enabled Office files) **and** content sniffing: the bytes must match the extension; text types must contain no binary signature or NUL bytes | `packages/shared/src/files.ts`, `files/sniff.ts`         | `files.test.ts`                       |
| File names cleaned: path parts, control and bidi-override characters stripped, length capped; the extension can't be changed on rename                                                            | `files.service.ts › cleanFileName`, `schemas/files.ts`   | `files.test.ts`                       |
| Random storage keys (`<org>/<yyyy>/<mm>/<uuid>`); local driver checks path containment and never overwrites                                                                                       | `files/storage/local.ts`                                 | `files.test.ts`                       |
| Downloads only through short-lived signed links (5 min; thumbnails 15 min): HMAC-derived key, own JWT audience, bound to file + workspace; S3 uses presigned URLs                                 | `files/fileTokens.ts`, `storage/s3.ts`                   | `files.test.ts`                       |
| File responses: `nosniff`, `CSP default-src 'none'; sandbox`, CORP same-origin, `Content-Disposition` RFC 6266; only images and PDFs ever open inline                                             | `files/content.routes.ts`, `lib/contentDisposition.ts`   | `files.test.ts`                       |
| Deleting a record deletes its files' bytes, not just the metadata                                                                                                                                 | `access/cascade.ts`, `files.service.ts › deleteFilesFor` | `files.test.ts`, `contacts.test.ts`   |
| Imports: separate permission, 5,000 rows, unknown columns rejected, every row validated with the same schema as the form; dry run by default                                                      | `data/import.service.ts`, `data/importParse.ts`          | `data.test.ts`, `importParse.test.ts` |
| Exports: separate permission, caller's data scope applied, 50,000-row cap, 10 per user per hour                                                                                                   | `data/export.service.ts`, `data.routes.ts`               | `data.test.ts`                        |
| CSV injection: cells starting with `=`, `+`, `-`, `@`, tab or CR are prefixed with `'`                                                                                                            | `data/csv.ts`                                            | `importParse.test.ts`, `data.test.ts` |
| Saved views store only a query string that passes the list schema; shared views editable only by the owner or `settings:manage`                                                                   | `views/views.service.ts`                                 | `data.test.ts`                        |

## Custom fields & list layouts

| Control                                                                                                                                                                   | Where                                            | Test                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | --------------------------------------------- |
| Only `settings:manage` defines fields; plan cap per record type (402) plus a hard cap of 100                                                                              | `customFields.routes.ts`, `lib/plan.ts`          | `customFields.test.ts`                        |
| Field and option keys restricted to `[a-z][a-z0-9_]{0,39}` (no `constructor`/`prototype`), so a key can never be a Mongo operator or a dotted path                        | `schemas/customFields.ts`                        | `customFields.test.ts`                        |
| Every value checked against its definition on create, update and import (type, options, http(s)-only links, emails, dates, lengths); unknown keys refused                 | `shared/customFields.ts › validateCustomFields`  | `customFields.test.ts`, `importParse.test.ts` |
| Values written key by key with atomic `$set`/`$unset` (no lost updates between people editing different fields; the schema has no default that would `$unset` the object) | `customFields/values.ts › customFieldUpdate`     | `customFields.test.ts` (concurrent edits)     |
| List filters on custom fields are parsed and checked per type; text matching is regex-escaped; scope still applies                                                        | `customFields/values.ts › customFieldListFilter` | `customFields.test.ts`                        |
| Removing an option or a field clears its values from every record (no orphaned data), and is audited                                                                      | `customFields.service.ts`                        | `customFields.test.ts`                        |
| Definitions and layouts are tenant-scoped like everything else; another workspace's field ids are 404 and its keys are unknown                                            | `tenantPlugin.ts`                                | `tenantIsolation.test.ts`                     |
| Layouts are per person (never shared), need the list's view permission, and accept only known columns                                                                     | `listLayouts.service.ts`                         | `customFields.test.ts`                        |

## Transport & platform

| Control                                                                                                       | Where                                      |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| Helmet: CSP `default-src 'none'`, frame-ancestors none, no-referrer, HSTS in production                       | `app.ts`                                   |
| CORS allow-list with credentials                                                                              | `app.ts`, `CORS_ORIGINS`                   |
| Web app served with a strict CSP (`script-src 'self'`, no framing), nosniff, COOP, Permissions-Policy         | `frontend/nginx/security-headers.conf`     |
| `Cache-Control: no-store` on every API response                                                               | `app.ts`                                   |
| Config validated at boot; production refuses to start without Redis, encryption key, https and secure cookies | `config/env.ts`                            |
| Secrets/tokens redacted from logs, including signed file-link tokens in URLs                                  | `config/logger.ts`, `app.ts`               |
| AES-256-GCM helper for third-party API keys at rest                                                           | `lib/crypto.ts`                            |
| Containers run as non-root with health checks; secrets only via env                                           | `backend/Dockerfile`, `docker-compose.yml` |

## Known gaps (tracked in the roadmap)

- MFA (TOTP / passkeys) and SSO (Google/Microsoft OIDC).
- HTML sanitisation for outgoing emails (arrives with Email, Phase 4). Notes are already sanitised.
- Malware scanning of uploads (e.g. ClamAV or S3 + GuardDuty). Uploads are type-checked and never served inline except images and PDFs, but are not virus-scanned yet.
- Webhook signature verification (Stripe, SES) arrives with those integrations.
- Container image scanning in CI (Trivy). Dependabot already opens weekly dependency PRs.
