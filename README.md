# Project Space (internal codename)

Production-oriented retro social platform foundation. **Public branding undecided.**

**Current milestone:** Phase **1B — Database Foundation** (feature branch).  
**Phase 1A:** approved. **Phase 1C+:** require explicit owner approval.

## Prerequisites

- Node.js `>=22.14.0 <23` (see `.nvmrc`)
- pnpm `9.15.0` (via Corepack)
- Docker + Docker Compose

```bash
nvm install 22.14.0 && nvm use
corepack enable && corepack prepare pnpm@9.15.0 --activate
```

## Setup

```bash
cp .env.example .env
# Optional cookie-isolation hosts (ports alone are insufficient):
#   127.0.0.1 app.project-space.local
#   127.0.0.1 sandbox.project-space.local

pnpm install --frozen-lockfile
pnpm infra:up
pnpm infra:health
# Optional: apply migrations to local Postgres
export DATABASE_URL=postgres://retrosocial_dev:local_dev_only_change_me@127.0.0.1:5433/retrosocial_dev
pnpm db:migrate
pnpm db:seed:dev
```

## Commands

| Command | Purpose |
|---|---|
| `pnpm dev` | Start web, api, worker, sandbox (parallel) |
| `pnpm build` | Production builds |
| `pnpm test` | Unit/smoke tests |
| `pnpm test:db:integration` | Postgres integration tests (test DB URL required) |
| `pnpm db:generate` / `db:migrate` / `db:status` / `db:seed:dev` | Database tooling |
| `pnpm db:reset:test:destructive` | **DESTRUCTIVE** — reset disposable test DB |
| `pnpm typecheck` | TypeScript |
| `pnpm lint` | ESLint |
| `pnpm format:check` | Prettier |
| `pnpm infra:up` / `infra:down` / `infra:logs` / `infra:health` | Docker services |
| `pnpm infra:reset:destructive` | **DESTRUCTIVE** — deletes local Docker volumes |

Default local ports (loopback only for datastores):

| Service | Address |
|---|---|
| Web | `http://127.0.0.1:3000` (prefer `app.project-space.local:3000`) |
| API | `http://127.0.0.1:3001` (also via web `/api` rewrite) |
| Sandbox | `http://127.0.0.1:3005` (prefer `sandbox.project-space.local:3005`) |
| Postgres | `127.0.0.1:5433` |
| Redis | `127.0.0.1:6379` (password required) |
| S3Mock | `127.0.0.1:9090` |

## Architecture notes

- Same-origin `/api` rewrite from Next.js → NestJS (host-only cookie ready)
- Public registration **disabled**; public deployment **not** authorised
- Sandbox security **not** implemented (Phase 4)
- Auth endpoints **not** implemented (Phase 1C) — schemas only in 1B
- Database: Drizzle + PostgreSQL in `@retro-social/db` — see `docs/DATABASE_OPERATIONS.md`
- Local object storage: **adobe/s3mock** (dev). Production `STORAGE` still Proposed
- Dependency security: `docs/DEPENDENCY_SECURITY_REMEDIATION_REGISTER.md`
- Blogs: `docs/BLOGS_SPECIFICATION.md` (complete 16-section requirements addendum; planned Phases 6, 9, 11 — not implemented in Phase 1B)

See `docs/` especially `DATABASE_SCHEMA.md`, `AUTHENTICATION_ARCHITECTURE.md`, `PACKAGE_BOUNDARIES.md`.
