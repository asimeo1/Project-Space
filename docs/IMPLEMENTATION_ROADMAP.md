# Implementation Roadmap

## Priority order

1. Foundation & architecture  
2. Security & moderation  
3. Retro website & profiles  
4. Creative ecosystem  
5. Social networking  
6. Progression & monetisation  
7. Production readiness  

## Phases & completion criteria

### Phase 0 — Planning (current)
**Deliverables:** `docs/*`, `.cursor/rules/*`, Decision Register, traceability, monorepo skeleton, git.  
**Done when:** Docs reviewed; stack recorded; no Phase 1 feature coding until owner ACK.

### Phase 1 — Foundation
See detailed plan: [`PHASE_1_IMPLEMENTATION_PLAN.md`](PHASE_1_IMPLEMENTATION_PLAN.md) (milestones **1A–1G**).  
Includes: lockfile+CI first, opaque sessions, age eligibility, minor defaults, auth rate limits, deny-by-default RBAC, owner bootstrap CLI, admin shell, security logging.  
**Done when:** All Phase 1 acceptance criteria in that plan pass; owner ACK.  
**Paused** until Phase 0 revision-1 audit ACK.

### Phase 2 — Safety infrastructure
Moderation engine, filter admin, content states, quarantine, reports, punishments, appeals, audit, anti-bot/rate limits.  
**Done when:** Mute blocks API writes; quarantine hides media URLs; appeals work; staff actions audited. **No public UGC before this.**

### Phase 3 — Public site & profiles
Branding config, landing structure, nav, profiles, contact panel, friends, privacy, age gates.  
**Done when:** Profile CRUD + friends/blocks; report/block unhideable; minor protective defaults enforced.

### Phase 4 — Profile Studio
Document model, visual+code editors, sandbox renderer, validation, versioning.  
**Done when:** Unsafe JS/CSS blocked; draft ≠ public; visual↔code sync; sandbox escape tests pass. *(Merged to `main` at `v0.5.0-profile-studio` after Phase 4 Security & Functional Closure.)*

### Phase 5 — Creative ecosystem
Asset library (1,285 verified original assets + 8 curated collections), 12 Official Launch Layouts, community layouts submit/review/list/apply, read-only view source, admin asset & layout governance tools, atomic Step-Up MFA security revocation & Standard Profile fallback.  
**Done when:** Compromised layout/asset quarantine + fallback path tested. *(Merged to `main` at `v0.6.0-creative-ecosystem` after Phase 5 Closure & Phase 4 Reconciliation.)*

### Phase 6 — Social content
Chronological feed, posts, comments, reactions, hashtags, search, **Blogs subsystem** (classic two-column UI, 7 discovery surfaces, 41 proposed categories, TipTap v3 rich-text editor + `parse5` allowlist, Blog Quality Engine, organic/personalised ranking engine, engagement fraud detection, universal moderation integration, 13-view `/admin/blogs` governance portal, and `REQ-BLOG-023` test suite — per [`BLOGS_SPECIFICATION.md`](BLOGS_SPECIFICATION.md) & [`BLOG_QUALITY_ENGINE_SPECIFICATION.md`](BLOG_QUALITY_ENGINE_SPECIFICATION.md)), bulletins, and privacy-safe notifications.  
**Done when:** Privacy enforced across feed/search/caches/previews/API; universal moderation + quality-outage fallback integrated; all Phase 6 `REQ-BLOG-*` acceptance criteria verified. *(Implemented on `phase-6-social-feed-blogs-bulletins`; awaiting owner review & merge gate.)*

### Phase 7 — Forums
Configurable categories, topics, replies, quotes, signatures, admin.  
**Done when:** Quote redaction on removal works.

### Phase 8 — Messaging & communities
Realtime DM/groups, investigation UI, communities + unlocks, minor messaging policy.  
**Done when:** Restriction events deny writes; adult→minor policy gated; investigation audited.

### Phase 9 — Progression
XP ledger, levels, ranks, achievements, general leaderboard, anti-farm, plus **Blogs progression & proposed blog achievements** (`REQ-BLOG-019`; audited XP reversal; never reward publication count alone).  
**Done when:** Client cannot grant XP; idempotent events; blog XP farming prevented.

### Phase 10 — Pro Supporters
Stripe, entitlements, exclusive assets, supporter leaderboard, landing showcases, watch-only crypto, 14-layer verification engine.  
**Done when:** Rank by level/XP only; ineligible excluded; free creative path intact; Pro Supporter payments do not boost organic blog rankings.  
**Status:** Merged to `main` as **implementation-complete** (`v0.12.0-payments-implementation-complete`). Production activation pending; `FINANCE-PRODUCTION-ACTIVATION-GATE` Unset; external validation milestone outstanding; all live methods fail-closed.

### Phase 11 — Admin expansion
Full departments including critical incidents, conversation investigations, creator accounts, filtering depth, analytics, SEO, billing **read/ops** views, notifications admin, platform config, central logs; Blogs admin gap closure (`REQ-BLOG-021`).  
**Done when:** Permission-scoped data; no fabricated metrics; private content inspection properly restricted.  
**Status:** **Merged to `main`** as `v0.13.0-admin-expansion` (release `c9fdf57`, CI `48938385098` 6/6; merge `906baf8` from verified `8a0fcb2`). Local/CI migration `0025` (221 `app` tables); NestJS admin APIs + Verdana UI; Partial retained for platform config/central logs. Hosted Supabase untouched; `FINANCE-PRODUCTION-ACTIVATION-GATE` remains Unset.  
**Plan / acceptance:** [`PHASE_11_IMPLEMENTATION_PLAN.md`](PHASE_11_IMPLEMENTATION_PLAN.md) · [`PHASE_11_ACCEPTANCE_REPORT.md`](PHASE_11_ACCEPTANCE_REPORT.md).

### Phase 12 — Hardening
WAF, load/security/privacy/child-safety/legal reviews, backup restore drill.  
**Done when:** Written go/no-go checklist signed.  
**Status:** **Merged to `main`** as `v0.14.0-production-infrastructure` (merge/release `1d54e57`, CI [`48955351709`](https://github.com/asimeo1/Project-Space/actions/runs/48955351709) **6/6**; feature `6e15ee8`; ancestry reconcile `c1a1e45`). Delivered: containerization + production-like rehearsal, staging/production fail-closed config guards, ops console (`/admin/{logs,infrastructure,readiness}` + maintenance flags with fail-closed request-path enforcement for registration, uploads and invoice creation), migration `0026` (224 `app` tables), runbooks, backup/restore drill and load-test harnesses, owner decision package and cost model. **Not done (still Blockers / Unset):** hosted migration, any purchase/deploy, external monitoring/alerting, production-equivalent load test, ratified runbooks/go-no-go sign-off, finance activation, public registration. Hosted Supabase untouched. Local rehearsal is **not** live production readiness.  
**Plan / acceptance:** [`PHASE_12_IMPLEMENTATION_PLAN.md`](PHASE_12_IMPLEMENTATION_PLAN.md) · [`PHASE_12_ACCEPTANCE_REPORT.md`](PHASE_12_ACCEPTANCE_REPORT.md) · **Owner decisions (Proposed only):** [`OWNER_DECISION_PACKAGE_PHASE_12.md`](OWNER_DECISION_PACKAGE_PHASE_12.md).

### Phase 13 — Final platform assurance & controlled launch preparation
Internal → alpha → moderated beta → gradual public (architecture prepared; stages not auto-advanced).  
**Done when:** Safety eval passed; monitoring live; owner-authorized activation gates recorded.  
**Status:** **Implementation-complete on branch** `phase-13-final-platform-assurance` tip `40980c7` (baseline `ced9f33` / `v0.14.0-production-infrastructure`; remote CI `48967039029` **6/6**; **not merged, not tagged, not deployed**). Local deliverables: audit/security/algorithm docs, Resend adapter, invite-only registration (`0027`, 227 `app` tables), age-assurance architecture, Vercel + Fly samples, Supabase migrate rehearsal docs, budget/activation/launch packages. Hosted Supabase untouched; finance/public-reg Unset. Local/remote CI ≠ production readiness.  
**Plan / acceptance:** [`PHASE_13_IMPLEMENTATION_PLAN.md`](PHASE_13_IMPLEMENTATION_PLAN.md) · [`PHASE_13_ACCEPTANCE_REPORT.md`](PHASE_13_ACCEPTANCE_REPORT.md) · [`OWNER_DECISION_PACKAGE_PHASE_13.md`](OWNER_DECISION_PACKAGE_PHASE_13.md).

## Working agreements

- Do not implement placeholder buttons as “complete” security/moderation.
- Every feature needs FE + BE + authz + validation + persistence + errors + tests.
- Update `DEVELOPMENT_PROGRESS.md` and traceability as phases complete.
- Record decisions in `DECISION_REGISTER.md` — never silently finalize unset values.
