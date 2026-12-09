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
| Auth & accounts | Identity, Accounts, Security, worker, web | 1 | D (Phase 1C & 1D merged to `main`; Phase 1E/1F complete locally — hosted Supabase untouched) | AUTHENTICATION_SPECIFICATION, DEVELOPMENT_PROGRESS |
| Password / session security | Identity, Security | 1 | D (Phase 1C & 1D merged to `main`; Phase 1E restricted appeals scope isolation verified locally) | AUTHENTICATION_SPECIFICATION, AUTHENTICATION_THREAT_MODEL |
| Database foundation | packages/db | 1B | D (`v0.1.0-foundation`) | DATABASE_SCHEMA, DATABASE_OPERATIONS |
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
| Central punishments | Enforcement | 1E,2 | I (Phase 1E multi-punishment ledger, precedence, expiration & reversal complete locally; final durations pending `PUNISH-DURATIONS`) | PUNISHMENT_MATRIX, DEVELOPMENT_PROGRESS |
| IP / device / ban evasion | Security | 1E,2 | I (Phase 1E privacy-conscious `account_abuse_signals` foundation complete; no shared-IP auto-banning or fingerprinting) | SECURITY, AUTHENTICATION_THREAT_MODEL |
| Reporting | Reports | 1E,2 | I (Phase 1E moderation cases, reports & bounded evidence foundation complete locally) | MODERATION, DATABASE_SCHEMA |
| Appeals | Appeals | 1E,2 | I (Phase 1E isolated `restricted_appeals` sessions, independent review & targeted reversal complete locally; content restoration deferred to Phase 3–10) | MODERATION, API_SPECIFICATION |
| Child safety | Accounts, Messaging, Profiles | 1,3,8 | B (Phase 1E age-eligibility staff-assignment guard & case-scoped evidence boundary verified; adult↔minor policy pending owner approval) | CHILD_SAFETY |
| XP / levels / ranks | Progression | 9 | B | DECISION_REGISTER |
| Achievements | Achievements | 9 | B | DECISION_REGISTER |
| Leaderboards | Leaderboards | 9–10 | P | PRD |
| Pro Supporters | Subscriptions, Entitlements | 10 | B | DECISION_REGISTER |
| Admin dashboard departments | Administration | 1F,11 | I (Phase 1F foundational admin portal with 10 functional departments & zero fabricated metrics verified locally) | ADMIN_PERMISSIONS, API_SPECIFICATION |
| Staff / creator RBAC | Administration, Identity | 1 | D (Phase 1D merged to `main` `9429d13`; Phase 1E/1F admin portal integration complete locally; matrix pending owner approval) | ADMIN_PERMISSIONS, AUTHENTICATION_SPECIFICATION |
| Critical incidents | Incidents | 2,11 | P | MODERATION |
| Central logs | AuditLogging | 1F,2 | I (Phase 1F paginated Security Events & Audit Logs UI/API + PostgreSQL append-only role enforcement verified locally) | SECURITY, AUTHENTICATION_THREAT_MODEL |
| Business analytics | Analytics | 11 | P | PRD |
| SEO management | Administration | 11 | P | PRD |
| Notifications | Notifications | 3+ | P | API |
| Anti-bot / rate limits | Security, RateLimit | 2 | P | SECURITY |
| DDoS / edge | Infrastructure | 12 | P | ARCHITECTURE |
| Application security SDLC | Security | 1–12 | P | SECURITY |
| Media storage pipeline | Media | 2–3 | P | ARCHITECTURE |
| Privacy / GDPR readiness | Accounts, Legal | 12 | B | DECISION_REGISTER |
| Tech architecture | all packages/apps | 0–1 | D | ARCHITECTURE |
| Database design | packages/db | 0–1 | P | DATABASE_SCHEMA |
| Phase 0 docs + scaffold | docs, .cursor/rules, monorepo | 0 | D | DEVELOPMENT_PROGRESS |
| Realtime systems | Messaging, Notifications | 8 | P | ARCHITECTURE |
| Performance / scale | all | 12 | P | ARCHITECTURE |
| Accessibility | web, ProfileRendering | 3–4 | P | DESIGN_SYSTEM |
| Testing requirements | CI | 1–13 | P | TESTING_STRATEGY |
| Observability / ops | Infrastructure | 1,12 | P | ARCHITECTURE |
| Launch requirements | all | 13 | P | ROADMAP |

## Coverage rule

When implementing a feature, check this table, implement FE+BE+authz+tests, then set status `D` and note the PR/commit in `DEVELOPMENT_PROGRESS.md`.
