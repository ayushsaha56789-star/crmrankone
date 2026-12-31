# Roadmap

Built in phases, following the CRM blueprint. ✅ done · 🟡 in progress · ⬜ planned

## Phase 0 — Skeleton ✅

- ✅ npm-workspaces monorepo: `packages/shared`, `backend`, `frontend`
- ✅ Express 5 + TypeScript API: feature modules, typed `endpoint()` controllers, consistent errors, request ids, structured logs
- ✅ Mongo without Docker for local dev (`npm run db`), docker-compose for the full stack (Mongo, Redis, Mailpit, API, web)
- ✅ React 19 + Vite + Tailwind 4 + Motion app shell, design tokens, light/dark themes
- ✅ ESLint (flat config) + Prettier, GitHub Actions CI (lint, typecheck, tests, builds, Docker images)

## Phase 1 — Tenancy & auth ✅

- ✅ Organization, User, Role (permission keys + data scope), Team, Invite, Session, AuthToken, AuditLog models
- ✅ Register (creates workspace on Free plan + 6 system roles), login, rotating refresh cookie with reuse detection, logout
- ✅ Email verification, forgot/reset password, change password, active sessions & sign-out-others
- ✅ Invites (email, preview, accept), member role changes and deactivation with instant revocation
- ✅ Fail-closed tenant plugin + isolation tests; RBAC guards; plan limits (402); audit log
- ✅ Web: auth screens, single-flight token refresh, route/permission guards, settings (profile, security, members, teams, roles, workspace, audit)

## Phase 2 — Core CRM ✅

- ✅ Leads: CRUD, search, URL-synced filters, sort, pagination, bulk actions, kanban board with drag & drop, activity timeline
- ✅ Configurable lead statuses per workspace
- ✅ Dashboard: KPIs, 30-day trend, status/source breakdowns, top leads, recent activity
- ✅ Companies: CRUD, domain de-duplication, search and filters, lead ↔ company links (names kept in sync), detail page with people, tasks, notes and activity
- ✅ Tasks: types, priorities, due dates (incl. all-day), assignees, links to leads/companies, email reminders (sent once, retried), My tasks view with overdue/today/upcoming buckets
- ✅ Notes: sanitised rich text on leads, companies and contacts, pinning, author-only edits
- ✅ Contacts: the people at each company (beyond leads), unique emails, company links, tasks, notes, files and activity
- ✅ Files on leads, companies and contacts: streamed uploads, content-type sniffing, local or S3 storage, short-lived signed links, image thumbnails and PDF preview, plan storage quota
- ✅ Global search (⌘K) across leads, companies, contacts, tasks, notes and files, with recent records
- ✅ CSV import for leads, companies and contacts: column auto-mapping, dry-run preview with per-row issues, skip or update duplicates, company auto-linking
- ✅ CSV export of any filtered list (formula-safe, audited)
- ✅ Saved views (private or shared with the team) on leads, companies and contacts
- ✅ Excel (.xlsx) import: any sheet of a workbook, read in the browser with dates, numbers and percentages as Excel shows them; Excel import template with dropdowns for dropdown and checkbox fields
- ✅ Custom fields on leads, companies and contacts: 11 types (text, long text, number, currency, date, checkbox, dropdown, multi-select, link, email, phone), required fields, help text, drag-to-reorder; values on forms, inline-editable on records, in the timeline, filters, sorting, CSV import and export
- ✅ Per-user column layouts: pick, hide and reorder columns (built-in and custom) on every list, saved to the account

## Phase 3 — Deals ✅

- ✅ Pipelines: several per workspace (plan limit), stages with probability, colour and a "rotting after N days" threshold; drag-to-reorder stage editor; default pipeline seeded for every workspace
- ✅ Deals: value, probability (follows the stage or pinned), weighted value, expected close date, owner, tags, links to a lead, company and contact, custom fields, description
- ✅ Deal board with drag & drop between stages, per-stage count, value and weighted value, Won/Lost drop zones; list view with filters, saved views, column layouts, bulk actions and CSV export
- ✅ Won/lost as a status with workspace reasons (lost reason optionally required) and a closing note; reopen; confetti on a win
- ✅ Deal page: stage tracker, timeline, tasks, notes, files, forecast; deals on lead, company and contact pages
- ✅ Lead → deal conversion: one step that can also create the company and contact and update the lead's status
- ✅ Goals: revenue won, deals won/created, leads created, tasks completed, monthly/quarterly/yearly or custom, for the workspace, a team or a person, with live progress and pace (on track / behind)
- ✅ Dashboard widgets: pipeline value, weighted forecast, win rate, average deal size and sales cycle, stage funnel, six-month forecast and won trend, loss reasons, goals
- ✅ Deals in ⌘K search, the command palette, the activity feed and the task/note/file pickers
- ⬜ Follow-up: deal import from CSV/Excel

## Phase 4 — Email ⬜

Mailbox OAuth (Google first), send from a lead, templates/signatures/snippets, open/click tracking, unsubscribe, SES bounce webhook, background jobs.

## Phase 5 — Automation ⬜

Multi-step campaigns (sequences, schedules, threading), recurring emails, segments, engagement score with decay.

## Phase 6 — Monetisation ⬜

Stripe plans/subscriptions/webhooks (raw-body route slot is ready), upgrade flows, Super Admin console.

## Phase 7 — AI ⬜

Provider router (Claude / OpenAI), metered credits (reserve → consume → release), AI email writer, lead summaries, ICP builder and scoring.

## Phase 8 — Reporting ⬜

Config-driven reports, exports, scheduled report emails.

## Phase 9 — Reach ⬜

Mobile app (Expo, client generated from OpenAPI), Chrome extension (LinkedIn capture), MCP server + OAuth, Twilio calls, contracts & invoices, form builder.

## Security backlog

MFA (TOTP/passkeys), SSO, container image scanning in CI (Dependabot is on), per-tenant encryption keys for integrations, malware scanning of uploads.
