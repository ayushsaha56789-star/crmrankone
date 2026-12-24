# RankOne CRM

A multi-tenant B2B sales CRM: capture leads and companies, qualify them, follow up with tasks and notes, and close, with a fast, animated web app and a security-first API.

> Built in phases. See [ROADMAP.md](ROADMAP.md) for what's done and what's next.

|            |                                                                                           |
| ---------- | ----------------------------------------------------------------------------------------- |
| **Web**    | React 19, Vite 8, Tailwind CSS 4, Motion, TanStack Query, React Router 7                  |
| **API**    | Node 22, Express 5, MongoDB (Mongoose 9), Zod 4, argon2id, JWT + rotating refresh cookies |
| **Shared** | `@rankone/shared`: permissions, roles, plan limits, validation schemas, API types         |
| **Ops**    | Docker, docker-compose, GitHub Actions CI                                                 |

## Quick start (no Docker needed)

Requirements: **Node 22.12+** (`nvm use` reads `.nvmrc`).

```bash
npm install                 # installs every workspace (downloads a local MongoDB binary once)
cp backend/.env.example backend/.env   # then set JWT_ACCESS_SECRET (32+ random chars)

npm run db                  # terminal 1: local MongoDB on 127.0.0.1:27017, data in backend/.data
npm run seed -w backend     # once: demo workspace (leads, companies, tasks, notes)
npm run dev                 # terminal 2: API on :4000 + web on :5173
```

Open http://localhost:5173 and sign in with **demo@rankone.dev / Demo-pass-2026**, or create your own workspace.

Without SMTP configured, emails (verification, password reset, invites) are printed in the API terminal, so you can click the links from there.

### With Docker

```bash
cp .env.example .env        # set JWT_ACCESS_SECRET and ENCRYPTION_KEY
docker compose up --build   # web on http://localhost:8080, captured emails on http://localhost:8025
```

## Scripts

| Command                                                 | What it does                                       |
| ------------------------------------------------------- | -------------------------------------------------- |
| `npm run dev`                                           | API (watch mode) and web app together              |
| `npm run db`                                            | Local MongoDB without Docker                       |
| `npm run seed -w backend`                               | Reset and seed the demo workspace                  |
| `npm test`                                              | Backend (Vitest + real MongoDB) and frontend tests |
| `npm run lint` / `npm run typecheck` / `npm run format` | Quality gates (also run in CI)                     |
| `npm run build`                                         | Build shared → API → web                           |

## Repository layout

```
packages/shared   The contract: permissions, roles, plans, Zod schemas, DTO types
backend           REST API (src/modules/<feature>/{routes,service,model,mapper}.ts)
frontend          Web app
docs              API.md · ARCHITECTURE.md · SECURITY.md
.github           CI workflow
```

## Documentation

- [docs/API.md](docs/API.md): every endpoint, auth flow, error format
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how tenancy, auth and modules work, and conventions for new modules
- [docs/SECURITY.md](docs/SECURITY.md): security controls, where they live and how they're tested

## Working on the code

- Branch from `develop` as `feature/<name>` and open a PR into `develop`; `develop` → `production` for releases.
- A new feature module follows the checklist in [ARCHITECTURE.md](docs/ARCHITECTURE.md#conventions-for-a-new-module): shared schema → tenant model with `orgId`-first indexes → service → guarded routes → explicit mapper → tests.
- Never commit secrets: `.env` files are git-ignored; production reads secrets from the environment.
