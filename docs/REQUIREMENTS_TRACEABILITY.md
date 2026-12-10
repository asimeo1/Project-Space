# Requirements Traceability Checklist

**Prefer atomic IDs in [`REQUIREMENTS_CATALOGUE.md`](REQUIREMENTS_CATALOGUE.md).**  
Immutable source: [`ORIGINAL_MASTER_SPECIFICATION.md`](ORIGINAL_MASTER_SPECIFICATION.md).  

Map master-spec themes → modules → phases. Update status as work lands. `P` = planned, `I` = in progress, `D` = done, `B` = blocked on decision.

| Spec area | Modules | Phase | Status | Doc |
|---|---|---|---|---|
| Product objective / principles | Branding, all | 0–13 | P | MASTER, PRD |
| Visual identity / design system | design-tokens, web | 0,3,4 | I (Phase 3 classic ~2005 retro chrome, metallic gold/silver/bronze podium tokens & 20 original inline SVG `RetroIcon` icons + Phase 4 global Courier New typography & `.admin-shell` Verdana isolation implemented; final product brand/logo pending `BRAND-*`) | DESIGN_SYSTEM |
| Global navigation | web | 3,4 | D (Phase 3 14-item classic horizontal nav + responsive mobile drawer + quick search + Phase 4 host-outside-sandbox CSS containment verified in Chromium E2E) | DESIGN_SYSTEM |
| Landing page + showcases | web, Leaderboards, Subscriptions | 3,10 | I (Phase 3 exact 6-section order, Top Pro Supporters 5-slot `phase10Pending: true` with zero fake members + `View More` -> `/leaderboards/supporters`, and New Members 3-slot with NO `View More` button verified in Chromium E2E; live Pro Supporters ranking in Phase 10) | PRD |
| Auth & accounts | Identity, Accounts, Security, worker, web | 1 | D (Phase 1C–1G verified incl. Playwright E2E; hosted Supabase untouched; `PUBLIC_REGISTRATION_ENABLED=false`) | AUTHENTICATION_SPECIFICATION, DEVELOPMENT_PROGRESS |
| Password / session security | Identity, Security | 1 | D (Phase 1C–1G verified incl. restricted appeals isolation & browser E2E) | AUTHENTICATION_SPECIFICATION, AUTHENTICATION_THREAT_MODEL |
| Database foundation | packages/db | 1B–6 | D (16 migrations `0000`–`0015`, 101 `app` tables, 0 `public` tables, append-only `moderation_decisions`, least-privilege worker promotion/quality/ranking/expiry/revocation grants with zero access to `post_drafts`/`blog_drafts`, PG 16/17 + hosted `0000`–`0003` upgrade path verified; hosted Supabase remains at `v0.1.0-foundation`) | DATABASE_SCHEMA, DATABASE_OPERATIONS |
| User profiles + contact panel | Profiles, Friends | 3,4 | D (Phase 3 `/u/[username]`, `/profile/edit`, moderated `profile_revisions`, S3 quarantine avatar/banner promotion, plain-text HTML rejection, social handles, protected 8-action `ContactPanel` + Phase 4 host-controlled `"View Standard Profile (Default Layout)"` toggle verified in PG/API/worker/E2E) | PRD, API_SPECIFICATION |
| Friends / blocks / favorites | Friends | 3 | D (Phase 3 advisory-locked friend requests, symmetric friendships, Top Friends 1..8, favorites, atomic bidirectional block severance & adult→minor guard verified in PG/API/E2E) | API_SPECIFICATION |
| Profile Studio | ProfileEditor, ProfileRendering | 4 | D (Phase 4 & Closure `v0.5.0-profile-studio`: `/profile/studio` Visual/CodeMirror 6/Split View, DnD section reordering, per-section typography, gradient builder, pattern scaling, resizable split, draft recovery, recently used assets, bidirectional 4-tier sync, SpaceHey import diagnostics, redacted export, optimistic-locked drafts, version history/restore & non-destructive Reset to Default verified in PG/API/worker/Chromium E2E) | PROFILE_STUDIO_SPECIFICATION, PROFILE_CUSTOMISATION, ASSET_ARCHITECTURE_AND_LICENSING |
| HTML/CSS security + sandbox | ProfileRendering, Moderation | 2,4,5 | D (Phase 4 Closure `2026-12-p4-v2` `parse5` + `css-tree` AST allowlist, escape/unit/function/box-shadow hardening, `.ps-canvas` + per-section containment, zero-privilege `apps/sandbox-renderer` with fail-closed CSP, versioned HMAC key ring, IP rate limiting & atomic revocation verified locally/CI; production separate domain pending `SANDBOX-DOMAIN`) | SANDBOX_THREAT_MODEL, SECURITY_ARCHITECTURE, PROFILE_STUDIO_SPECIFICATION |
| Creative asset library | Assets | 5 | I (Phase 5: 1,285 verified original assets — 1,200 procedural/WebP + 85 starters, 28 categories, 8 curated collections, paginated Studio `AssetBrowserModal`, `/v1/studio/assets/:slug/file` revocation-checked WebP streaming & `/admin/assets` governance verified locally/CI; 70 photorealistic stock backgrounds & 20 self-hosted WOFF2 webfonts honestly deferred pending owner licensing) | ASSET_ARCHITECTURE_AND_LICENSING, COMMUNITY_LAYOUTS_SPECIFICATION, DECISION_REGISTER |
| Layouts library | Layouts, Moderation | 5 | D (Phase 5: 12 Official Launch Layouts, `/layouts`, `/layouts/[slug]` isolated sandbox preview & read-only source, non-destructive One-Click Apply with backup & personal content preservation, `/layouts/mine`, `/layouts/submit` adult-only + personal-data redactor + impersonation scanner + mandatory `pending_human_review`, `/admin/layouts` RBAC+Step-Up MFA governance, anti-gaming `PopularityMetricsWorker` & atomic `SecurityRevocationService`/`SecurityRevocationWorker` fallback verified locally/CI) | COMMUNITY_LAYOUTS_SPECIFICATION, API_SPECIFICATION, ADMIN_PERMISSIONS |
| Home feed / hashtags | Feed, Posts, Comments | 6 | D (Phase 6 `/feed`, `/posts/[id]`, `/tags/[tag]`, `/search` social tabs, authenticated `/` Social Hub, bounded 2-level comments, 4-reaction set, private drafts/saved, `ContentVisibilityPolicyService`, `RemovalPropagationService` & `/admin/content` verified locally/CI) | SOCIAL_FEED_SPECIFICATION, API_SPECIFICATION |
| Blogs — core, discovery, editor, Quality Engine, ranking, fraud | Posts, Moderation, Feed | 6 | D (Phase 6 `/blog` 2-column classic layout, 11-item sidebar, 41 grouped categories, `/blog/new` & `/blog/edit/[id]` TipTap v3 + `parse5` sanitizer, `/blog/[slug]` 13 reader elements, `BlogQualityWorker`, `ScheduledPublicationWorker`, `BlogRankingWorker`, `EngagementFraudWorker` & `REQ-BLOG-023` test suite verified locally/CI) | BLOGS_SPECIFICATION, BLOG_QUALITY_ENGINE_SPECIFICATION |
| Blogs — progression & achievements | Posts, Progression, Achievements | 9 | D (Phase 9 server-authoritative `blog.*` XP rules, all 8 preserved `BLOG-ACHIEVEMENTS`, audited reversals verified locally/CI; provisional rules fail closed outside local/test) | BLOGS_SPECIFICATION, PROGRESSION_SPECIFICATION, DECISION_REGISTER |
| Blogs — administration department | Administration, Posts | 6,11 | D (Phase 6 13-view `/admin/blogs` + `/v1/admin/blogs/*` with `blogs.*` RBAC, Step-Up MFA & `[Editorial Pick]` separation verified locally/CI) | BLOGS_SPECIFICATION, ADMIN_PERMISSIONS |
| Bulletins | Posts | 6 | D (Phase 6 `/bulletins`, `/bulletins/new`, `/bulletins/[id]`, non-destructive `BulletinExpiryWorker`, 2-level replies & `/admin/bulletins` verified locally/CI) | BULLETINS_SPECIFICATION, API_SPECIFICATION |
| Forums | Forums | 7 | P | API |
| Groups / communities | Communities | 8 | P | CHILD_SAFETY, API |
| Messaging realtime | Messaging | 8 | P | ARCHITECTURE |
| Universal link policy | LinkPolicy, Moderation | 2 | D (Phase 2 strict Instagram/TikTok/platform URL parser, IDN/SSRF/shortener/Discord-invite/HTML-CSS extraction & admin allowlist management verified locally/CI) | MODERATION_POLICY, MODERATION_THREAT_MODEL |
| Universal moderation engine | Moderation | 2 | D (Phase 2 centralised gateway, 19 content types, 8-state FSM, revision reassessment, ordinary profanity exemption & fail-closed worker verified locally/CI; future UGC modules integrate in Phases 3–10) | MODERATION_POLICY, MODERATION_THREAT_MODEL |
| Text filtering admin | Moderation, Administration | 2,11 | I (Phase 2 versioned DB dictionaries, rule CRUD, interactive dry-run tester, activation & rollback verified incl. Playwright E2E; production dictionaries pending owner approval) | MODERATION_POLICY, API_SPECIFICATION |
| Image / AI moderation | Moderation, Media | 2 | B (Phase 2 provider-independent interfaces, Zod schemas, prompt-injection isolation, CSAM specialist path & local synthetic adapters verified; real external AI/OCR/malware vendors unconfigured/fail-closed pending owner decision) | MODERATION_POLICY, DECISION_REGISTER |
| Quarantine / removal | Moderation, Media | 2 | D (Phase 2 dual-bucket S3 quarantine isolation, sharp EXIF strip/re-encode, derivative revocation, no-thumbnail admin queue & legal-hold-preserving S3/DB retention purge verified locally/CI; feed/search/realtime propagation wires in Phases 6–8) | MODERATION_POLICY, MODERATION_THREAT_MODEL |
| Central punishments | Enforcement | 1E,2 | I (Phase 1E/1G multi-punishment ledger, precedence, expiration & reversal verified incl. browser E2E; final durations pending `PUNISH-DURATIONS`) | PUNISHMENT_MATRIX, DEVELOPMENT_PROGRESS |
| IP / device / ban evasion | Security | 1E,2 | I (Phase 1E/1G privacy-conscious `account_abuse_signals` + bounded legal-hold retention purge verified; no shared-IP auto-banning or fingerprinting) | SECURITY, AUTHENTICATION_THREAT_MODEL |
| Reporting | Reports | 1E,2,3 | I (Phase 1E/2 moderation cases + Phase 3 confidential `POST /v1/reports` user/profile reporting verified in API & Chromium E2E; future content/layout report surfaces integrate in Phases 5–8) | MODERATION, DATABASE_SCHEMA, API_SPECIFICATION |
| Appeals | Appeals | 1E,2 | I (Phase 1E/1G isolated `restricted_appeals` sessions, independent review & targeted reversal verified incl. browser E2E; content restoration deferred to Phase 3–10) | MODERATION, API_SPECIFICATION |
| Child safety | Accounts, Messaging, Profiles | 1,3,8 | I (Phase 1 age gate/staff guard + Phase 3 server-enforced minor visibility caps, browse/search/showcase exclusion & adult→minor friend-request guard verified; adult↔minor messaging policy & assurance vendor pending owner approval) | CHILD_SAFETY, DECISION_REGISTER |
| XP / levels / ranks | Progression | 9 | D (Phase 9 append-only `xp_ledger`, 50-level curve + grandfathering, 10 ranks, 6 least-privilege workers, `/progression` & 16-view `/admin/progression` verified locally/CI; provisional rules fail closed outside local/test) | PROGRESSION_SPECIFICATION, XP_LEDGER_ARCHITECTURE, PROGRESSION_THREAT_MODEL, DECISION_REGISTER |
| Achievements | Achievements | 9 | D (Phase 9 104 achievements, 114 deterministic CC0-1.0 64×64 PNGs, hidden masking, honest `<100` rate, featured showcase & Studio cosmetic entitlement verified locally/CI) | ACHIEVEMENTS_SPECIFICATION, DECISION_REGISTER |
| Leaderboards | Leaderboards | 9–10 | I (Phase 9 7 live opt-in adult-only community leaderboards with gold/silver/bronze Top 3 & live block/privacy re-filtering verified; Pro Supporters leaderboard remains Phase 10 gated) | LEADERBOARDS_SPECIFICATION, PRD |
| Pro Supporters | Subscriptions, Entitlements | 10 | B | DECISION_REGISTER |
| Admin dashboard departments | Administration | 1F,11 | I (Phase 1F/1G foundational admin portal with 10 functional departments, zero fabricated metrics & browser E2E verified; Phase 2–11 departments deferred) | ADMIN_PERMISSIONS, API_SPECIFICATION |
| Staff / creator RBAC | Administration, Identity | 1 | I (Phase 1D–1G 10 roles, 41 permissions, CLI owner bootstrap, mandatory staff MFA & case-bound investigation grants verified; final permission matrix pending owner approval) | ADMIN_PERMISSIONS, AUTHENTICATION_SPECIFICATION |
| Critical incidents | Incidents | 2,11 | P | MODERATION |
| Central logs | AuditLogging | 1F,2 | I (Phase 1F/1G paginated Security Events & Audit Logs UI/API + PostgreSQL append-only role enforcement verified; cryptographic tamper-evidence & external WORM archival are pre-production gates) | SECURITY, AUTHENTICATION_THREAT_MODEL, PRODUCTION_READINESS_REGISTER |
| Business analytics | Analytics | 11 | P | PRD |
| SEO management | Administration | 11 | P | PRD |
| Notifications | Notifications | 3+,6 | I (Phase 6 `/notifications`, live visibility/block revalidation, zero body leakage & preference toggles verified locally/CI; web push `Unset`) | BULLETINS_SPECIFICATION, API_SPECIFICATION |
| Anti-bot / rate limits | Security, RateLimit | 2 | P | SECURITY |
| DDoS / edge | Infrastructure | 12 | P | ARCHITECTURE |
| Application security SDLC | Security | 1–12 | P | SECURITY |
| Media storage pipeline | Media | 2–3 | D (Phase 2 S3Mock dual-bucket quarantine/approved abstraction, magic-byte check, sharp EXIF strip/WebP derivatives, cross-account visibility & S3/DB retention reconciliation verified locally/CI; production R2/S3 is pre-staging gate) | ARCHITECTURE, MODERATION_POLICY |
| Privacy / GDPR readiness | Accounts, Legal | 12 | B | DECISION_REGISTER |
| Tech architecture | all packages/apps | 0–1 | D | ARCHITECTURE |
| Database design | packages/db | 0–1 | D (Phase 1 foundation complete: 9 migrations `0000`–`0008`, 35 `app` tables; future module tables added in Phases 2–10) | DATABASE_SCHEMA |
| Phase 0 docs + scaffold | docs, .cursor/rules, monorepo | 0 | D | DEVELOPMENT_PROGRESS |
| Realtime systems | Messaging, Notifications | 8 | P | ARCHITECTURE |
| Performance / scale | all | 12 | P | ARCHITECTURE |
| Accessibility | web, ProfileRendering | 3–4 | D (Phase 3 landmarks, skip links, focus rings, keyboard modal/drawer & reduced-motion + Phase 4 Courier New responsive mobile containment & host `"View Standard Profile (Default Layout)"` fallback verified in Chromium E2E) | DESIGN_SYSTEM |
| Testing requirements | CI | 1–13 | P | TESTING_STRATEGY |
| Observability / ops | Infrastructure | 1,12 | P | ARCHITECTURE |
| Launch requirements | all | 13 | P | ROADMAP |

## Coverage rule

When implementing a feature, check this table, implement FE+BE+authz+tests, then set status `D` and note the PR/commit in `DEVELOPMENT_PROGRESS.md`.
