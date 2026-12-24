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

Cross-cutting access rules live in `src/modules/access/`: `scope.ts` (own/team/org filters for leads, companies and tasks), `related.ts` (loading the lead or company a task/note belongs to, inside the caller's scope) and `cascade.ts` (deleting a record's notes and tasks with it). Background work (task reminders) runs in-process with atomic claims, so it is safe with several API instances.

`endpoint()` ([middleware/endpoint.ts](../backend/src/middleware/endpoint.ts)) is the controller layer: it validates input with the shared schemas, gives the handler typed `body`/`query`/`params`/`auth`, and serialises the result (or `204`). Express 5 forwards async errors, so there is no `catchAsync`.

### Request lifecycle

```
requestContext (request id + AsyncLocalStorage)
→ pino-http → helmet → CORS allow-list → compression
→ [webhooks with raw body go here, Phase 6]
→ express.json (100 KB) → cookie-parser → rejectDangerousPayloads
→ /v1: per-IP rate limit → /health, /auth (public parts)
→ authenticate (JWT → cached principal → runs rest of request in tenant context)
→ requirePermission(...) → endpoint (Zod) → service → model (tenantPlugin)
→ notFound → errorHandler ({ status, code, message, fields?, details?, requestId })
```

## Multi-tenancy (the most important decision)

Enforced in the **data layer**, so a forgotten filter cannot leak data:

1. `authenticate` runs the rest of the request inside `AsyncLocalStorage` with `{ orgId, userId }`.
2. [`tenantPlugin`](../backend/src/db/tenantPlugin.ts) adds a required, immutable `orgId` and injects it into **every** find, update, delete, count and distinct; prepends `$match` to aggregates; stamps it on inserts; and refuses cross-tenant writes.
3. It **fails closed**: with no tenant in context it throws instead of reading everything. Cross-tenant work (login by email, token lookups) must opt out explicitly with `runAsSystem()`.
4. It blocks the escape hatches: uncorrelated `$lookup` (also inside `$facet`), `$unionWith`, `bulkWrite`, `estimatedDocumentCount`.
5. `runAsSystem()` / `runInTenant()` **await** their callback inside the context. Mongoose queries are lazy, so returning an un-awaited query would otherwise execute outside the context. (A test caught this; the helpers now make it impossible.)
6. [`tests/tenantIsolation.test.ts`](../backend/tests/tenantIsolation.test.ts) proves isolation over HTTP and at the model level.

Data **scope** (own / team / org) is a second, independent filter applied by services (e.g. `leadScope()`); records outside scope are `404`, never `403`, so their existence isn't revealed.

## Auth model

- **Access token**: HS256 JWT, 15 min, `iss`/`aud` checked, carries `sub`, `org`, `sid`. Kept in memory by the web app.
- **Refresh token**: `<sessionId>.<256-bit secret>`, only its SHA-256 is stored. `httpOnly`, `SameSite=Strict`, `Path=/v1/auth` cookie. Rotated on every refresh; the last 10 used hashes are kept, and replaying one revokes the session (theft detection). A two-tab race within 15 s returns `REFRESH_RACE` instead.
- **Principal cache**: each request resolves `session → user → role → org` once per 60 s (Redis in production). Logout, deactivation, role edits and password changes delete the cache entry, so revocation applies on the next request.
- **RBAC**: roles hold permission keys (`leads:view`, …) plus a data scope. Six system roles are seeded per workspace and are read-only; custom roles need a paid plan. Nobody can grant a permission they don't hold.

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
| Kanban order array on the pipeline doc                  | Fractional `rank` per lead + auto-rebalance                     | No write contention on one big document                  |
| Express 4 + `catchAsync`                                | Express 5 native async errors, `simple` query parser            | Less boilerplate; no nested-object query injection       |
| Angular 16 + CoreUI                                     | React 19 + Tailwind 4 + Motion                                  | Modern animated UI, same ecosystem as the marketing site |
