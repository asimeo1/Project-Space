# Package boundaries (Phase 1A)

| Package | Responsibility | May import | Must not import |
|---|---|---|---|
| `packages/branding` | Public brand strings/assets | nothing sensitive | config server, db, secrets |
| `packages/design-tokens` | CSS/JS design tokens | — | server secrets |
| `packages/config` | Env validation; public + server config | zod | browser-only code that embeds secrets |
| `packages/logger` | Structured logs + redaction | — | db |
| `packages/shared` | Shared types/enums | — | secrets |
| `packages/db` | Schema/migrations (Phase 1B+) | shared | web, branding secrets |
| `packages/moderation` | Parsers/filters (Phase 2+) | shared | web auth secrets |
| `apps/web` | Next.js UI | branding, design-tokens, config/**public** only | `loadServerConfig`, db, moderation secrets |
| `apps/api` | NestJS API | config, logger, shared, db (later) | sandbox UGC render |
| `apps/worker` | Background jobs | config, logger, db/moderation (later) | Next.js |
| `apps/sandbox-renderer` | Untrusted HTML host (Phase 4) | logger only (1A) | config secrets, db, admin, auth |

Circular dependencies are forbidden.
