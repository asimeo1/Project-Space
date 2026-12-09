# Requirements Traceability Checklist

**Prefer atomic IDs in [`REQUIREMENTS_CATALOGUE.md`](REQUIREMENTS_CATALOGUE.md).**  
Immutable source: [`ORIGINAL_MASTER_SPECIFICATION.md`](ORIGINAL_MASTER_SPECIFICATION.md).  

Map master-spec themes → modules → phases. Update status as work lands. `P` = planned, `I` = in progress, `D` = done, `B` = blocked on decision.

| Spec area | Modules | Phase | Status | Doc |
|---|---|---|---|---|
| Product objective / principles | Branding, all | 0–13 | P | MASTER, PRD |
| Visual identity / design system | design-tokens, web | 0,3 | P | DESIGN_SYSTEM |
| Global navigation | web | 3 | P | DESIGN_SYSTEM |
| Landing page + showcases | web, Leaderboards, Subscriptions | 3,10 | P | PRD |
| Auth & accounts | Identity, Accounts, Security, worker, web | 1 | D (Phase 1C–1G verified incl. Playwright E2E; hosted Supabase untouched; `PUBLIC_REGISTRATION_ENABLED=false`) | AUTHENTICATION_SPECIFICATION, DEVELOPMENT_PROGRESS |
| Password / session security | Identity, Security | 1 | D (Phase 1C–1G verified incl. restricted appeals isolation & browser E2E) | AUTHENTICATION_SPECIFICATION, AUTHENTICATION_THREAT_MODEL |
| Database foundation | packages/db | 1B–1G | D (9 migrations `0000`–`0008`, 35 `app` tables, 0 `public` tables, PG 16/17 + hosted `0000`–`0003` upgrade path verified; hosted Supabase remains at `v0.1.0-foundation`) | DATABASE_SCHEMA, DATABASE_OPERATIONS |
| User profiles + contact panel | Profiles, Friends | 3 | P | PRD |
| Friends / blocks / favorites | Friends | 3 | P | API |
| Profile Studio | ProfileEditor, ProfileRendering | 4 | P | PROFILE_CUSTOMISATION |
| HTML/CSS security + sandbox | ProfileRendering, Moderation | 2,4 | P | SECURITY, PROFILE |
| Creative asset library | Assets | 5 | P | PRD |
| Layouts library | Layouts, Moderation | 5 | P | PROFILE |
| Home feed / hashtags | Feed, Posts, Comments | 6 | P | API |
| Blogs — core, discovery, editor, Quality Engine, ranking, fraud | Posts, Moderation, Feed | 6 | P | BLOGS_SPECIFICATION |
| Blogs — progression & achievements | Posts, Progression, Achievements | 9 | B | BLOGS_SPECIFICATION, DECISION_REGISTER |
| Blogs — administration department | Administration, Posts | 11 | P | BLOGS_SPECIFICATION, ADMIN_PERMISSIONS |
| Bulletins | Posts | 6 | P | API |
| Forums | Forums | 7 | P | API |
| Groups / communities | Communities | 8 | P | CHILD_SAFETY, API |
| Messaging realtime | Messaging | 8 | P | ARCHITECTURE |
| Universal link policy | LinkPolicy, Moderation | 2 | P | MODERATION |
| Universal moderation engine | Moderation | 2 | P | MODERATION |
| Text filtering admin | Moderation, Administration | 2,11 | P | MODERATION |
| Image / AI moderation | Moderation, Media | 2 | B | DECISION_REGISTER |
| Quarantine / removal | Moderation, Media | 2 | P | MODERATION |
| Central punishments | Enforcement | 1E,2 | I (Phase 1E/1G multi-punishment ledger, precedence, expiration & reversal verified incl. browser E2E; final durations pending `PUNISH-DURATIONS`) | PUNISHMENT_MATRIX, DEVELOPMENT_PROGRESS |
| IP / device / ban evasion | Security | 1E,2 | I (Phase 1E/1G privacy-conscious `account_abuse_signals` + bounded legal-hold retention purge verified; no shared-IP auto-banning or fingerprinting) | SECURITY, AUTHENTICATION_THREAT_MODEL |
| Reporting | Reports | 1E,2 | I (Phase 1E/1G moderation cases, reports & bounded legal-hold evidence foundation verified; future UGC surfaces integrate in Phase 2+) | MODERATION, DATABASE_SCHEMA |
| Appeals | Appeals | 1E,2 | I (Phase 1E/1G isolated `restricted_appeals` sessions, independent review & targeted reversal verified incl. browser E2E; content restoration deferred to Phase 3–10) | MODERATION, API_SPECIFICATION |
| Child safety | Accounts, Messaging, Profiles | 1,3,8 | B (Phase 1E/1G age-eligibility staff-assignment guard & case-scoped evidence boundary verified; adult↔minor policy & assurance vendor pending owner approval) | CHILD_SAFETY |
| XP / levels / ranks | Progression | 9 | B | DECISION_REGISTER |
| Achievements | Achievements | 9 | B | DECISION_REGISTER |
| Leaderboards | Leaderboards | 9–10 | P | PRD |
| Pro Supporters | Subscriptions, Entitlements | 10 | B | DECISION_REGISTER |
| Admin dashboard departments | Administration | 1F,11 | I (Phase 1F/1G foundational admin portal with 10 functional departments, zero fabricated metrics & browser E2E verified; Phase 2–11 departments deferred) | ADMIN_PERMISSIONS, API_SPECIFICATION |
| Staff / creator RBAC | Administration, Identity | 1 | I (Phase 1D–1G 10 roles, 41 permissions, CLI owner bootstrap, mandatory staff MFA & case-bound investigation grants verified; final permission matrix pending owner approval) | ADMIN_PERMISSIONS, AUTHENTICATION_SPECIFICATION |
| Critical incidents | Incidents | 2,11 | P | MODERATION |
| Central logs | AuditLogging | 1F,2 | I (Phase 1F/1G paginated Security Events & Audit Logs UI/API + PostgreSQL append-only role enforcement verified; cryptographic tamper-evidence & external WORM archival are pre-production gates) | SECURITY, AUTHENTICATION_THREAT_MODEL, PRODUCTION_READINESS_REGISTER |
| Business analytics | Analytics | 11 | P | PRD |
| SEO management | Administration | 11 | P | PRD |
| Notifications | Notifications | 3+ | P | API |
| Anti-bot / rate limits | Security, RateLimit | 2 | P | SECURITY |
| DDoS / edge | Infrastructure | 12 | P | ARCHITECTURE |
| Application security SDLC | Security | 1–12 | P | SECURITY |
| Media storage pipeline | Media | 2–3 | P | ARCHITECTURE |
| Privacy / GDPR readiness | Accounts, Legal | 12 | B | DECISION_REGISTER |
| Tech architecture | all packages/apps | 0–1 | D | ARCHITECTURE |
| Database design | packages/db | 0–1 | D (Phase 1 foundation complete: 9 migrations `0000`–`0008`, 35 `app` tables; future module tables added in Phases 2–10) | DATABASE_SCHEMA |
| Phase 0 docs + scaffold | docs, .cursor/rules, monorepo | 0 | D | DEVELOPMENT_PROGRESS |
| Realtime systems | Messaging, Notifications | 8 | P | ARCHITECTURE |
| Performance / scale | all | 12 | P | ARCHITECTURE |
| Accessibility | web, ProfileRendering | 3–4 | P | DESIGN_SYSTEM |
| Testing requirements | CI | 1–13 | P | TESTING_STRATEGY |
| Observability / ops | Infrastructure | 1,12 | P | ARCHITECTURE |
| Launch requirements | all | 13 | P | ROADMAP |

## Coverage rule

When implementing a feature, check this table, implement FE+BE+authz+tests, then set status `D` and note the PR/commit in `DEVELOPMENT_PROGRESS.md`.
