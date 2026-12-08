# Package boundaries (Phase 1A)

| Package | Responsibility | May import | Must not import |
|---|---|---|---|
| `packages/branding` | Public brand strings/assets | nothing sensitive | config server, db, secrets |
| `packages/design-tokens` | CSS/JS design tokens | — | server secrets |
| `packages/config` | Env validation; public + server config | zod | browser-only code that embeds secrets |
| `packages/logger` | Structured logs + redaction | — | db |
| `packages/shared` | Shared types/enums | — | secrets |
| `packages/db` | Schema/migrations/client (Phase 1B+) | shared | web, sandbox, branding secrets |
| `packages/moderation` | Parsers/filters (Phase 2+) | shared | web auth secrets |
| `apps/web` | Next.js UI | branding, design-tokens, config/**public** only | `loadServerConfig`, `@retro-social/db/client`, moderation secrets |
| `apps/api` | NestJS API | config, logger, shared, `@retro-social/db` (+ `/client` when wiring) | sandbox UGC render |
| `apps/worker` | Background jobs | config, logger, db (+ moderation later) | Next.js |
| `apps/sandbox-renderer` | Untrusted HTML host (Phase 4) | logger only (1A) | config secrets, db, admin, auth |

### Database export map

| Export | Contents | Consumers |
|---|---|---|
| `@retro-social/db` | Schema types + pure helpers | api/worker/tests |
| `@retro-social/db/client` | Pool + Drizzle handle | api/worker/migrate/seed/tests only |
| `@retro-social/db/migrate` | Migration runner | CLI/CI |
| `@retro-social/db/seed` | Synthetic dev seed | local tooling |

Circular dependencies are forbidden.
