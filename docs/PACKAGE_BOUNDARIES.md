# Package Boundaries

Enforced via **ESLint `no-restricted-imports` rules** (`eslint.config.js`), **transitive workspace dependency-graph tests**, **source import scans**, and **negative ESLint fixture verification** (`packages/db/src/boundary.test.ts`).

| Package | Responsibility | May import | Must not import |
|---|---|---|---|
| `packages/branding` | Public brand strings/assets | nothing sensitive | config server, `@retro-social/db*`, `pg`, `drizzle-orm`, secrets |
| `packages/design-tokens` | CSS/JS design tokens | — | `@retro-social/db*`, `pg`, `drizzle-orm`, server secrets |
| `packages/config` | Env validation; public + server config | zod | browser-only code that embeds secrets |
| `packages/logger` | Structured logs + redaction | — | `@retro-social/db*`, `pg`, `drizzle-orm` |
| `packages/shared` | Shared types/enums | — | `@retro-social/db*`, `pg`, `drizzle-orm`, secrets |
| `packages/db` | Schema/migrations/client/validators (Phase 1B+) | shared | web, sandbox, branding secrets |
| `packages/moderation` | Parsers/filters (Phase 2+) | shared | web auth secrets |
| `apps/web` | Next.js UI | branding, design-tokens, `@retro-social/config/public` only | `@retro-social/config` (server), `@retro-social/db*`, `pg`, `drizzle-orm`, relative `packages/db` paths, moderation secrets |
| `apps/api` | NestJS API | config, logger, shared, `@retro-social/db` + `@retro-social/db/client` | sandbox UGC render; `/test-utils`, `/seed`, `/roles`, `reset-test-db` in production `src/` |
| `apps/worker` | Background jobs | config, logger, `@retro-social/db` + `@retro-social/db/client` (+ moderation later) | Next.js; `/test-utils`, `/seed`, `/roles`, `reset-test-db` in production `src/` |
| `apps/sandbox-renderer` | Untrusted HTML host (Phase 4) | logger only (1A) | `@retro-social/config*`, `@retro-social/db*`, `pg`, `drizzle-orm`, admin, auth |

### Database Export Map (Hardened in P1B-08)

| Export | Contents | Allowed Consumers |
|---|---|---|
| `@retro-social/db` | Pure Drizzle schema definitions, types, identity normalization, deterministic age evaluator, canonical crypto format checks, safe metadata validators | api, worker, tests |
| `@retro-social/db/client` | Pooled Drizzle handle (`createDb`), `checkDatabaseHealth`, `withTransaction`, `consumeAccountToken`, `recordAuditLog`, `recordSecurityEvent`, `enqueueOutboxEvent` | api, worker, migrate/seed/tests only |
| `@retro-social/db/migrate` | Advisory-locked `applyMigrations` runner | CLI / CI only |
| `@retro-social/db/roles` | Local/test PostgreSQL least-privilege role provisioning | local/test scripts & tests only |
| `@retro-social/db/seed` | Fail-closed synthetic development seed | local/test tooling only |
| `@retro-social/db/test-utils` | Fail-closed disposable test DB helpers & allowlisted table truncation | test suites only |

Circular dependencies and relative-path boundary bypasses (`../**/packages/db/**`) are forbidden and tested via automated negative ESLint fixtures.
