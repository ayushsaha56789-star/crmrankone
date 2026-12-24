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

| Control                                                                                          | Where                                                   | Test                                 |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------- | ------------------------------------ |
| Tenant isolation enforced in the data layer, fail-closed                                         | `backend/src/db/tenantPlugin.ts`                        | `tenantIsolation.test.ts`            |
| Permission checks on every route                                                                 | `middleware/auth.ts › requirePermission`                | `rbac.test.ts`                       |
| Data scope (own/team/org); out-of-scope = 404                                                    | `leads.service.ts › leadScope`                          | `rbac.test.ts`                       |
| Same data scope for companies and tasks; notes inherit their parent's access                     | `modules/access/scope.ts`, `access/related.ts`          | `companies/tasks/notes.test.ts`      |
| Tasks/notes/lead links can only point at records the caller can see                              | `access/related.ts › findVisibleRelated`                | `tasks.test.ts`, `companies.test.ts` |
| No privilege escalation (can't grant permissions you lack; can't edit yourself; owner protected) | `roles.service.ts › assertCanGrant`, `users.service.ts` | `rbac.test.ts`                       |
| Plan limits and features enforced server-side (402)                                              | `backend/src/lib/plan.ts`                               | `rbac.test.ts`                       |
| Platform-admin impersonation only via `x-org-id`, audited                                        | `principal.ts`                                          | `tenantIsolation.test.ts`            |
| Audit log of security and admin events (1-year TTL)                                              | `modules/audit`                                         | `rbac.test.ts`                       |

## Input & output

| Control                                                                                                   | Where                                  | Test               |
| --------------------------------------------------------------------------------------------------------- | -------------------------------------- | ------------------ |
| Strict Zod schemas: unknown keys rejected, types coerced, lengths capped                                  | `packages/shared/src/schemas`          | all suites         |
| NoSQL operator / prototype-pollution keys rejected in bodies                                              | `middleware/sanitize.ts`               | `security.test.ts` |
| `simple` query parser: no nested objects from query strings                                               | `app.ts`                               | `security.test.ts` |
| Regex input escaped before search                                                                         | `lib/http.ts › escapeRegex`            | `leads.test.ts`    |
| `$literal` for user values inside aggregation-pipeline updates                                            | `leads.service.ts › bulkLeads`         | `leads.test.ts`    |
| Only http(s) URLs stored (no `javascript:` links)                                                         | `schemas/common.ts › optionalHttpUrl`  | `leads.test.ts`    |
| Rich text (notes) sanitised server-side against a shared allow-list, and again in the browser (DOMPurify) | `lib/richText.ts`, `NOTE_ALLOWED_TAGS` | `notes.test.ts`    |
| Reminder emails HTML-escaped; no header injection via task titles                                         | `tasks/reminders.ts`                   | `tasks.test.ts`    |
| `<`/`>` refused in names; emails HTML-escaped                                                             | schemas, `auth/emails.ts`              | —                  |
| Explicit DTO mappers; hashes are `select: false`                                                          | `*.mapper.ts`, models                  | `security.test.ts` |
| 100 KB body limit; consistent error bodies, no stack traces outside dev                                   | `app.ts`, `middleware/error.ts`        | `security.test.ts` |

## Transport & platform

| Control                                                                                                       | Where                                      |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| Helmet: CSP `default-src 'none'`, frame-ancestors none, no-referrer, HSTS in production                       | `app.ts`                                   |
| CORS allow-list with credentials                                                                              | `app.ts`, `CORS_ORIGINS`                   |
| Web app served with a strict CSP (`script-src 'self'`, no framing), nosniff, COOP, Permissions-Policy         | `frontend/nginx/security-headers.conf`     |
| `Cache-Control: no-store` on every API response                                                               | `app.ts`                                   |
| Config validated at boot; production refuses to start without Redis, encryption key, https and secure cookies | `config/env.ts`                            |
| Secrets/tokens redacted from logs                                                                             | `config/logger.ts`                         |
| AES-256-GCM helper for third-party API keys at rest                                                           | `lib/crypto.ts`                            |
| Containers run as non-root with health checks; secrets only via env                                           | `backend/Dockerfile`, `docker-compose.yml` |

## Known gaps (tracked in the roadmap)

- MFA (TOTP / passkeys) and SSO (Google/Microsoft OIDC).
- HTML sanitisation for rich-text notes and emails (arrives with Notes/Email, Phase 2/4).
- Webhook signature verification (Stripe, SES) arrives with those integrations.
- Container image scanning in CI (Trivy). Dependabot already opens weekly dependency PRs.
