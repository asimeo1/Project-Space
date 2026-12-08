# Project Space (internal codename)

Production-oriented retro social platform foundation. **Public branding undecided.**

**Current milestone:** Phase **1A — Engineering Foundation** (complete pending owner ACK).  
**Phase 1B+:** paused until explicit approval.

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
```

## Commands

| Command | Purpose |
|---|---|
| `pnpm dev` | Start web, api, worker, sandbox (parallel) |
| `pnpm build` | Production builds |
| `pnpm test` | Unit/smoke tests |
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

## Architecture notes (1A)

- Same-origin `/api` rewrite from Next.js → NestJS (host-only cookie ready)
- Public registration **disabled**
- Sandbox security **not** implemented (Phase 4)
- Auth endpoints **not** implemented (Phase 1C)
- Local object storage uses **adobe/s3mock** (accepted for local Compose). LocalStack remains optional. Production provider (`STORAGE`) still Proposed — use an S3-compatible abstraction; S3Mock tests do not certify production storage.
- Dependency security review: `docs/PHASE_1A_SECURITY_REVIEW.md`

See `docs/` especially `AUTHENTICATION_ARCHITECTURE.md`, `PACKAGE_BOUNDARIES.md`, `PHASE_1A_COMPLETION_REPORT.md`.
