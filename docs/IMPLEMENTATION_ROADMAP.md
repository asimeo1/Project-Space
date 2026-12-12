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
**Status:** **Implementation verified on branch** (`phase-11-admin-expansion`, tip `bbab919`, remote CI `48926467223` 6/6; code tip `1992244`) — local/CI migration `0025` (221 `app` tables); NestJS admin APIs + Verdana UI delivered; acceptance report in `docs/PHASE_11_ACCEPTANCE_REPORT.md`; **awaiting owner acceptance before merge**. Not on `main`; hosted Supabase untouched; `FINANCE-PRODUCTION-ACTIVATION-GATE` remains Unset.  
**Plan / acceptance:** [`PHASE_11_IMPLEMENTATION_PLAN.md`](PHASE_11_IMPLEMENTATION_PLAN.md) · [`PHASE_11_ACCEPTANCE_REPORT.md`](PHASE_11_ACCEPTANCE_REPORT.md) (draft).

### Phase 12 — Hardening
WAF, load/security/privacy/child-safety/legal reviews, backup restore drill.  
**Done when:** Written go/no-go checklist signed.

### Phase 13 — Controlled launch
Internal → alpha → moderated beta → gradual public.  
**Done when:** Safety eval passed; monitoring live.

## Working agreements

- Do not implement placeholder buttons as “complete” security/moderation.
- Every feature needs FE + BE + authz + validation + persistence + errors + tests.
- Update `DEVELOPMENT_PROGRESS.md` and traceability as phases complete.
- Record decisions in `DECISION_REGISTER.md` — never silently finalize unset values.
