# Architecture

## Monorepo

| Path              | What                                                                           | Stack                                                                |
| ----------------- | ------------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| `packages/shared` | The contract: permissions, role templates, plan limits, Zod schemas, API types | TypeScript, Zod 4                                                    |
| `backend`         | REST API                                                                       | Node 22, Express 5, Mongoose 9, Zod, jose, argon2, pino              |
| `frontend`        | Web app                                                                        | React 19, Vite 8, Tailwind 4, Motion, TanStack Query, React Router 7 |

npm workspaces link them. `@rankone/shared` exports TypeScript source under the `development` condition (Vite, tsx and Vitest read it live, no build step) and compiled `dist/` otherwise (production Node, Docker).

**Why a shared package:** the web form and the API validate with the _same_ Zod schema, and the UI hides a button with the _same_ permission key the API enforces. Contract drift becomes a type error.

## Backend layout

Feature modules, each with the same layering:

```
src/modules/<feature>/
  <feature>.routes.ts    route → permission guard → endpoint({ body/query/params schemas }, handler)
  <feature>.service.ts   all business logic (no req/res)
  <feature>.model.ts     Mongoose schema + indexes (tenant models use tenantPlugin)
  <feature>.mapper.ts    doc → DTO (explicit allow-list of fields)
```

Cross-cutting access rules live in `src/modules/access/`: `scope.ts` (own/team/org filters for leads, companies, contacts, deals and tasks), `related.ts` (loading the lead, deal, company or contact a task, note or file belongs to, inside the caller's scope; batch visibility checks for search) and `cascade.ts` (deleting a record's tasks, notes and files with it, and clearing deal links to a deleted lead, company or contact). Background work (task reminders) runs in-process with atomic claims, so it is safe with several API instances.

`endpoint()` ([middleware/endpoint.ts](../backend/src/middleware/endpoint.ts)) is the controller layer: it validates input with the shared schemas, gives the handler typed `body`/`query`/`params`/`auth`, and serialises the result (or `204`). Express 5 forwards async errors, so there is no `catchAsync`.

### Request lifecycle

```
requestContext (request id + AsyncLocalStorage)
→ pino-http → helmet → CORS allow-list → compression
→ [webhooks with raw body go here, Phase 6]
→ express.json (6 MB for /v1/imports, 100 KB everywhere else) → cookie-parser → rejectDangerousPayloads
→ /v1: per-IP rate limit → /health, /auth (public parts), /files/content/:token (signed link, no session)
→ authenticate (JWT → cached principal → runs rest of request in tenant context)
→ requirePermission(...) → endpoint (Zod) → service → model (tenantPlugin)
→ notFound → errorHandler ({ status, code, message, fields?, details?, requestId })
```

## Files

Metadata (name, type, size, sha256, parent record, uploader) lives in MongoDB; bytes live behind a small `StorageDriver` interface ([storage/types.ts](../backend/src/modules/files/storage/types.ts)):

- **local** (development, single-server installs): files under `FILE_STORAGE_DIR`, served by the API through `/v1/files/content/:token`. The token is a 5-minute JWT with its own audience and an HMAC-derived key, bound to one file, one workspace and one disposition.
- **s3** (production): any S3-compatible bucket; downloads are presigned GET URLs, so bytes never pass through the API. The AWS SDK is loaded only when this driver is selected.

An upload is streamed by busboy into a temp file while it is hashed and counted. Access to the parent record and the plan's storage quota are checked before the body is read. The finished file's real type is sniffed ([sniff.ts](../backend/src/modules/files/sniff.ts)) and must match its extension before it is moved into storage. Files take their permissions from their parent: seeing a lead's files needs access to that lead; uploading needs edit rights on it; renaming or deleting needs to be the uploader or an editor with org-wide scope.

## Search, import, export and saved views

- **Global search** (`/v1/search`) fans out to every type the caller may view (leads, deals, companies, contacts, tasks, notes, files), each with its own data-scope filter and a 2 s time limit. Notes and files are only returned when their parent record is visible.
- **Import** (`/v1/imports/:resource`): the browser reads the file and maps columns; the API receives JSON rows, so CSV and Excel take the same path on the server. CSV goes through papaparse. An `.xlsx` workbook is read in a Web Worker by a small built-in reader (`features/data-transfer/zip.ts`, `xml.ts`, `xlsx.ts`) with no third-party parser: the platform's `DecompressionStream` unzips it under hard size limits, a forward-only scanner reads the XML without expanding entities, and cells come out as the text Excel shows (dates as ISO dates from the number formats, both date systems, percentages, cached formula results). A title row above the headers is skipped, and each sheet becomes a choice in the wizard. The import template downloads as CSV or as an `.xlsx` with dropdowns for dropdown and checkbox fields. Each row is transformed (names split, labels and numbers parsed), de-duplicated within the file, matched to existing records (email; for companies domain, then name), validated with the same create/update schema as the form, linked to companies, then written in chunks. `dryRun` (the default) returns the exact counts and per-row issues without writing.
- **Export** (`/v1/exports/:resource`) takes the same query string as the list page and streams CSV from a cursor, so 50,000 rows don't sit in memory.
- **Saved views** store a list's query string. They are re-validated against the list schema on save, so a view can never hold a filter the list itself would reject.

## Custom fields and list layouts

- **Definitions** (`CustomField`, one per workspace, record type and key) live in their own collection and are cached per workspace (5 min, cleared on every change), because each record write, filtered list, import and export reads them.
- **Values** live on the record in `customFields` (a schemaless object keyed by field key). The shared `validateCustomFields` checks them against the definitions in the API and in the browser, so forms and the server report the same errors. Writes go through `customFieldUpdate`: an atomic `$set`/`$unset` of `customFields.<key>` per changed key, run with `updateOne` beside the document save. Two people editing different fields of the same record never overwrite each other. The schema deliberately has no `{}` default: Mongoose would otherwise `$unset` the whole object on unrelated saves of records without values.
- **Lists** filter with `cf=key:op:value` (parsed per type into Mongo conditions) and sort with `sortBy=cf.<key>:dir`. A compound wildcard index (`{ orgId: 1, 'customFields.$**': 1 }`, MongoDB 7+) serves both.
- **Removing** an option or a field clears its values from every record (`updateMany` without touching `updatedAt`) and drops deleted fields from list layouts, so there is never orphaned data.
- **Tokens**: a custom field is `cf.<key>` in sort fields, list columns and activity changes, and `cf:<key>` in import rows (request bodies can't have dotted keys). Activity changes are stored with `cf:` too and mapped back to `cf.`, so no stored field name contains a dot.
- **List layouts** (`ListLayout`, one per person and list) hold column keys in order. `resolveListColumns` (shared) drops deleted custom fields and keeps the name column first; without a layout the defaults are the built-in columns marked `defaultVisible` plus fields marked `showInList`.

## Deals, pipelines and goals

- **Pipelines** (`Pipeline`, a few per workspace) embed their stages: `{ key, label, probability, color, rotDays }`. Stage keys never change once created, so deals, saved views and activity keep pointing at the right stage through renames and reorders. A default pipeline is created at sign-up; workspaces from before Phase 3 get one the first time pipelines are read.
- **Won and lost are a status, not stages.** A deal is `open`, `won` or `lost`, and a closed deal keeps the stage it closed in, so "lost at Negotiation" stays answerable. The board shows open deals only; dropping a card on the Won or Lost zone opens the closing dialog (reason, note) instead of moving it.
- **Probability** is copied from the stage on every stage change unless the deal pins its own (`customProbability`); won is 100 and lost 0. Changing a stage's probability updates the open deals that follow it with one `updateMany`. Weighted value (`value × probability`) is computed, never stored.
- **Board order** reuses the leads approach: a fractional `rank` per deal within its stage, a midpoint on each move and an automatic re-spacing when the gap runs out.
- **Lead → deal** (`deals/convert.service.ts`) checks the new deal first (pipeline, stage, owner, custom fields) without writing, then finds or creates the company and contact, creates the deal and updates the lead, so a refused deal never leaves half-made records behind.
- **Win and loss reasons** live on the organisation (`dealSettings`) next to the lead statuses and are read through the cached org settings.
- **Goals** store only the definition (metric, target, period, assignee, optional pipeline). Progress is one aggregate per goal over the matching records, with period boundaries worked out in the workspace's time zone (`lib/periods.ts`, DST-safe), so it can never drift from the data. Team goals count the records of the team's members and managers.
- **Dashboard**: `/v1/dashboard/deals` builds the deal widgets (totals, stage funnel, forecast, won trend, loss reasons) with a few aggregates scoped like the deal list.

## Built-in roles stay current

System roles are copied into each workspace when it is created. When a release adds permissions (contacts, imports and exports in Phase 2; deal export and goals in Phase 3), `syncSystemRoles()` runs at startup and updates every workspace's built-in roles from the templates in `packages/shared/src/roles.ts`. Custom roles are never touched.

## Multi-tenancy (the most important decision)

Enforced in the **data layer**, so a forgotten filter cannot leak data:

1. `authenticate` runs the rest of the request inside `AsyncLocalStorage` with `{ orgId, userId }`.
2. [`tenantPlugin`](../backend/src/db/tenantPlugin.ts) adds a required, immutable `orgId` and injects it into **every** find, update, delete, count and distinct; prepends `$match` to aggregates; stamps it on inserts; and refuses cross-tenant writes.
3. It **fails closed**: with no tenant in context it throws instead of reading everything. Cross-tenant work (login by email, token lookups) must opt out explicitly with `runAsSystem()`.
4. Hook-added conditions are real `ObjectId`s: query cursors (used for CSV export) don't cast conditions added by middleware, and a string `orgId` would silently match nothing.
5. It blocks the escape hatches: uncorrelated `$lookup` (also inside `$facet`), `$unionWith`, `bulkWrite`, `estimatedDocumentCount`.
6. `runAsSystem()` / `runInTenant()` **await** their callback inside the context. Mongoose queries are lazy, so returning an un-awaited query would otherwise execute outside the context. (A test caught this; the helpers now make it impossible.)
7. [`tests/tenantIsolation.test.ts`](../backend/tests/tenantIsolation.test.ts) proves isolation over HTTP and at the model level.

Data **scope** (own / team / org) is a second, independent filter applied by services (e.g. `leadScope()`); records outside scope are `404`, never `403`, so their existence isn't revealed.

## Auth model

- **Access token**: HS256 JWT, 15 min, `iss`/`aud` checked, carries `sub`, `org`, `sid`. Kept in memory by the web app.
- **Refresh token**: `<sessionId>.<256-bit secret>`, only its SHA-256 is stored. `httpOnly`, `SameSite=Strict`, `Path=/v1/auth` cookie. Rotated on every refresh; the last 10 used hashes are kept, and replaying one revokes the session (theft detection). A two-tab race within 15 s returns `REFRESH_RACE` instead.
- **Principal cache**: each request resolves `session → user → role → org` once per 60 s (Redis in production). Logout, deactivation, role edits and password changes delete the cache entry, so revocation applies on the next request.
- **RBAC**: roles hold permission keys (`leads:view`, …) plus a data scope. Six system roles are seeded per workspace, read-only, and kept in sync with new permissions on startup; custom roles need a paid plan. Nobody can grant a permission they don't hold.

## Conventions for a new module

1. Add schemas and DTO types to `packages/shared` (strict objects, explicit messages).
2. Model: `schema.plugin(tenantPlugin)`; every compound index starts with `orgId`.
3. Service: business rules, scope filter, plan limits (`assertWithinLimit`, `assertFeature`), `recordActivity`/`audit` where relevant.
4. Routes: `requirePermission(...)` + `endpoint({ schemas }, handler)`.
5. Mapper: explicit allow-list → DTO. Never return a raw document.
6. Tests: happy path, validation, permission, scope/tenant isolation.

## Improvements over the original blueprint

| Blueprint                                               | Here                                                            | Why                                                      |
| ------------------------------------------------------- | --------------------------------------------------------------- | -------------------------------------------------------- |
| JavaScript, Joi                                         | TypeScript strict, Zod shared by API and UI                     | One contract, compile-time drift detection               |
| 60 boolean flags per role                               | Permission keys + data scope, shared catalogue                  | Easier to extend, same keys in UI and API                |
| Tenant plugin that allows "all tenants" with no context | Fails closed; explicit `runAsSystem()`                          | Bugs become errors, not leaks                            |
| Refresh token in local storage, bcrypt                  | httpOnly rotating refresh cookie with reuse detection, argon2id | XSS can't steal long-lived tokens; modern hashing        |
| AES-256-CBC for stored keys                             | AES-256-GCM (authenticated)                                     | Tampering is detected                                    |
| Kanban order array on the pipeline doc                  | Fractional `rank` per lead and deal + auto-rebalance            | No write contention on one big document                  |
| Won/lost as pipeline stages, stored goal counters       | Won/lost as a deal status; goal progress computed live          | Closed deals keep their stage; goals can never drift     |
| Express 4 + `catchAsync`                                | Express 5 native async errors, `simple` query parser            | Less boilerplate; no nested-object query injection       |
| Angular 16 + CoreUI                                     | React 19 + Tailwind 4 + Motion                                  | Modern animated UI, same ecosystem as the marketing site |
| Custom fields validated loosely, saved as whole objects | One shared validator (API + UI), key-by-key atomic writes       | Same errors everywhere; no lost concurrent edits         |
