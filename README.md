# Retro Social Network

Production-grade, 16+ retro social networking platform (TypeScript + Node.js).

**Phase 0 complete locally:** architecture docs, Cursor rules, and monorepo scaffold.  
**Do not start Phase 1 feature work until the owner reviews and acknowledges the docs.**

## Stack

| Layer | Technology |
|---|---|
| Web / Admin | Next.js + React + TypeScript |
| API | NestJS (Node.js) |
| Workers | NestJS + BullMQ |
| Database | PostgreSQL + Drizzle |
| Cache / queues | Redis |
| Object storage | S3-compatible (R2 / MinIO local) |
| Edge | Cloudflare CDN + WAF |
| Payments | Stripe Billing |

Security is enforced in TypeScript/Node services. Profile HTML/CSS is sandboxed untrusted content — not the application security model.

## Documentation

Start here: [`docs/MASTER_SPECIFICATION.md`](docs/MASTER_SPECIFICATION.md)

| Doc | Purpose |
|---|---|
| [PRODUCT_REQUIREMENTS.md](docs/PRODUCT_REQUIREMENTS.md) | PRD |
| [ARCHITECTURE.md](docs/ARCHITECTURE.md) | System design |
| [DATABASE_SCHEMA.md](docs/DATABASE_SCHEMA.md) | Schema plan |
| [DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md) | Retro UI system |
| [PROFILE_CUSTOMISATION.md](docs/PROFILE_CUSTOMISATION.md) | Studio + sandbox |
| [MODERATION_POLICY.md](docs/MODERATION_POLICY.md) | Universal moderation |
| [PUNISHMENT_MATRIX.md](docs/PUNISHMENT_MATRIX.md) | Enforcement (provisional) |
| [CHILD_SAFETY.md](docs/CHILD_SAFETY.md) | 16–17 protections |
| [SECURITY_ARCHITECTURE.md](docs/SECURITY_ARCHITECTURE.md) | Threat model & controls |
| [ADMIN_PERMISSIONS.md](docs/ADMIN_PERMISSIONS.md) | RBAC |
| [API_SPECIFICATION.md](docs/API_SPECIFICATION.md) | API outline |
| [IMPLEMENTATION_ROADMAP.md](docs/IMPLEMENTATION_ROADMAP.md) | Phases |
| [TESTING_STRATEGY.md](docs/TESTING_STRATEGY.md) | Test gates |
| [DECISION_REGISTER.md](docs/DECISION_REGISTER.md) | Unresolved decisions |
| [DEVELOPMENT_PROGRESS.md](docs/DEVELOPMENT_PROGRESS.md) | Status board |
| [REQUIREMENTS_TRACEABILITY.md](docs/REQUIREMENTS_TRACEABILITY.md) | Spec → phase map |

## Repository layout

```
apps/web                 Next.js public site + admin UI
apps/api                 NestJS modular monolith API
apps/worker              Background jobs
apps/sandbox-renderer    Untrusted profile/layout host
packages/branding        Central branding config (no hardcoded names)
packages/design-tokens   Retro design tokens
packages/shared          Shared types
packages/db              Drizzle schema (Phase 1)
packages/moderation      Parsers / filters (Phase 2)
packages/config          Env helpers
docs/                    Persistent specifications
.cursor/rules/           Cursor agent rules
```

## Local setup (after Phase 0 review)

```bash
pnpm install
docker compose up -d   # Postgres, Redis, MinIO
```

Copy `.env.example` → `.env` and set branding env vars when the name is decided.

## Branding

Never hardcode a temporary product name in components. Use `@retro-social/branding` / `BRAND_*` env vars / future `branding_config` table.
