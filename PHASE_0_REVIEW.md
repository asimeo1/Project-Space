# Phase 0 External Architecture Review Package

**Project:** Retro Social Networking Platform (working title unset — see branding config)  
**Package date:** 2026-12-09  
**Repository state:** Phase 0 documentation + monorepo scaffold  
**Phase 1 status:** **PAUSED** — do not implement until external review ACK  

This document accompanies `project-space-phase-0-review.zip`. It distinguishes **implemented**, **scaffolded**, **planned/documented**, and **unresolved** work so reviewers are not misled by a completion summary alone.

---

## Status legend

| Label | Meaning |
|---|---|
| **Implemented** | Working production-grade functionality with persistence and tests |
| **Scaffolded** | Empty/stub packages, placeholders, config shells — not functional features |
| **Documented / Planned** | Specified in `docs/*` for a future phase |
| **Unresolved** | Recorded in `docs/DECISION_REGISTER.md`; must not be treated as approved |

**Current reality:** Almost everything is Documented/Planned or Scaffolded. **No authentication, moderation engine, database migrations, realtime messaging, or Profile Studio implementation exists yet.**

---

## 1. Summary of completed work

### Delivered in Phase 0

| Item | Category | Location |
|---|---|---|
| Curated master specification | Documented | `docs/MASTER_SPECIFICATION.md` |
| Product requirements | Documented | `docs/PRODUCT_REQUIREMENTS.md` |
| System architecture | Documented | `docs/ARCHITECTURE.md` |
| Database schema design (doc only) | Documented | `docs/DATABASE_SCHEMA.md` |
| Design system | Documented | `docs/DESIGN_SYSTEM.md` |
| Profile customisation architecture | Documented | `docs/PROFILE_CUSTOMISATION.md` |
| Moderation policy & engine design | Documented | `docs/MODERATION_POLICY.md` |
| Punishment matrix (provisional) | Documented / Unresolved durations | `docs/PUNISHMENT_MATRIX.md` |
| Child safety architecture | Documented / Unresolved policy gaps | `docs/CHILD_SAFETY.md` |
| Security architecture | Documented | `docs/SECURITY_ARCHITECTURE.md` |
| Admin permissions model | Documented / Proposed | `docs/ADMIN_PERMISSIONS.md` |
| API outline | Documented | `docs/API_SPECIFICATION.md` |
| Implementation roadmap | Documented | `docs/IMPLEMENTATION_ROADMAP.md` |
| Testing strategy | Documented | `docs/TESTING_STRATEGY.md` |
| Decision register | Documented | `docs/DECISION_REGISTER.md` |
| Requirements traceability | Documented | `docs/REQUIREMENTS_TRACEABILITY.md` |
| Development progress board | Documented | `docs/DEVELOPMENT_PROGRESS.md` |
| Cursor agent rules | Scaffolded guidance | `.cursor/rules/*.mdc` |
| Turborepo + pnpm monorepo skeleton | Scaffolded | `apps/*`, `packages/*` |
| Central branding package | Scaffolded | `packages/branding` |
| Design tokens stub | Scaffolded | `packages/design-tokens` |
| Shared types stub | Scaffolded | `packages/shared` |
| DB / moderation package stubs | Scaffolded | `packages/db`, `packages/moderation` |
| Local docker-compose (PG/Redis/MinIO) | Scaffolded | `docker-compose.yml` |
| Env template (no secrets) | Scaffolded | `.env.example` |
| Git repository initialized | Scaffolded | `.git` (excluded from ZIP) |

### Explicitly not completed

- No NestJS/Next.js runtime wiring beyond stubs  
- No Drizzle schema/migration files  
- No CI/CD workflows  
- No automated test execution  
- No Phase 1+ feature code  

---

## 2. Architectural decisions and justifications

| Decision | Status | Justification |
|---|---|---|
| TypeScript everywhere | Accepted | Shared types across web/API/workers; safer refactors for large surface area |
| Node.js backend | Accepted | Owner preference for strong server-side security model vs static HTML sites |
| Next.js (App Router) for public + admin UI | Accepted | SSR/SEO for landing; route groups for admin; React ecosystem |
| NestJS modular monolith API + workers | Accepted | Clear modules, guards, DI, WebSockets; avoid premature microservices |
| Separate `apps/sandbox-renderer` | Accepted | Isolates untrusted profile/layout HTML/CSS from privileged origins |
| PostgreSQL + Drizzle | Accepted | Relational integrity for friendships, punishments, entitlements; typed migrations |
| Redis | Accepted | Rate limits, queues (BullMQ), Socket.IO fanout, session metadata |
| Turborepo + pnpm | Accepted | Solo/small-team monorepo velocity |
| MinIO local / R2 proposed prod | Proposed storage | Quarantine → approved object pipeline |
| Cloudflare CDN + WAF | Accepted | DDoS, WAF, origin shielding |
| Stripe Billing | Accepted | Subscriptions without storing card data |
| Socket.IO + Redis adapter | Planned | Messaging + restriction events; REST remains source of truth after reconnect |
| HTML/CSS parsers (`parse5`, `csstree`) allowlists | Planned | Deterministic UGC validation — not regex-only or AI-only |
| Server-authoritative EnforcementGuard | Accepted | Mute/suspend/terminate cannot be bypassed by frontend |
| Mandatory staff MFA | Accepted | Privileged access hardening |
| No E2EE messaging claim | Accepted | Server-side moderation requires access; privacy policy must disclose |

---

## 3. Outstanding product decisions

Full list: `docs/DECISION_REGISTER.md`.

### Launch / safety blockers (must resolve before relevant public features)

| ID | Topic |
|---|---|
| PUNISH-DURATIONS | Mute/suspend durations |
| PUNISH-ESCALATION | Escalation matrix |
| MSG-ADULT-MINOR | Adult ↔ minor messaging policy (Phase 8 blocker) |
| AGE-ASSURANCE-PROVIDER | Beyond DOB + server calc (if required by jurisdiction) |
| LEGAL-TOS / LEGAL-PRIVACY / LEGAL-STANDARDS | Legal documents |
| LEGAL-REPORT | Authority reporting SOP |
| RETENTION | Data retention schedules |
| MOD-VENDOR / AI-MODEL | Image + secondary AI providers |
| FILTER-DICTS | Owner-provided filter dictionaries (infra first; content later) |

### Product / brand / commercial (can proceed on architecture; block public branding/monetisation)

| ID | Topic |
|---|---|
| BRAND-NAME / DOMAIN / LOGO | Platform identity |
| PAY-PRICE | Subscription pricing |
| XP-AMOUNTS / LEVELS / RANKS | Progression config |
| COMMUNITY-LEVEL | Community creation unlock |
| ACHIEVEMENTS / ASSET-RARITY | Catalogues |
| SHOWCASE-ELIG / NEW-MEMBER-* | Landing showcase rules |
| SUB-ASSET-EXPIRY | Exclusive cosmetics after expiry |
| HOST-PROVIDER / INFRA-BUDGET | Hosting & budget |
| STAFF-MATRIX | Final permission matrix refinement |
| EMAIL-PROVIDER / STORAGE | Vendor finals |

### Provisional defaults (explicitly not final)

- 7-day new-member window  
- Adult-only public showcases  
- Community create gated by configurable level + trust  
- Exclusive cosmetics remain visible after sub expiry but cannot newly apply exclusive set  

---

## 4. Known architectural limitations

1. **`docs/MASTER_SPECIFICATION.md` is curated**, not a verbatim dump of the original ~58-section owner prompt. Detail lives across department docs. Auditors must cross-check against the original master specification for omissions.
2. **`docs/API_SPECIFICATION.md` is an outline**, expanded per phase — not a complete OpenAPI contract.
3. **Database exists as documentation only** — no `packages/db` Drizzle tables/migrations yet.
4. **No CI/CD** — no GitHub Actions / equivalent in repo.
5. **Admin dashboard** is specified as 30 departments; only a basic shell is planned for Phase 1; full departments Phase 11.
6. **Punishment durations unset** — engine design exists; production policy incomplete.
7. **Adult↔minor messaging policy unset** — child-safety defaults documented; communication policy is a Phase 8 launch blocker.
8. **Moderation/AI vendors unset** — pipeline architecture documented; provider integration blocked on Decision Register.
9. **Forum category list** from original spec is referenced in product intent but seed data/admin configurability planned for Phase 7 — confirm auditor expectation that categories are admin-configurable (yes per roadmap).
10. **SpaceHey layout import** promised as best-effort compatibility layer, not universal compatibility — must not overclaim.
11. **Cursor model knowledge cutoff** cannot be changed from within this repository/session; use Decision Register + docs as persistent memory across chats.
12. **Scaffold `apps/web` page** is a Phase 0 placeholder, not a production landing page.

---

## 5. Security risks and mitigation plans

| Risk | Severity | Mitigation (planned) | Phase |
|---|---|---|---|
| Profile/layout HTML/CSS XSS, overlay of Report/Block | Critical | Allowlist parsers, sandbox origin, CSP no-script, chrome outside iframe, escape tests | 2, 4 |
| Session theft / fixation | High | HttpOnly Secure cookies, rotation, revoke on punish | 1 |
| Broken access control / IDOR | High | Explicit authz per resource; authz tests | 1+ |
| Client-trusted XP/roles/entitlements | High | Server-only writes; EnforcementGuard | 1, 9, 10 |
| Malicious uploads (SVG, polyglots) | High | Quarantine, re-encode, type sniff, no public URL until approved | 2–3 |
| Link smuggling / phishing via “allowed” domains | High | Proper URL parse + destination validation; minors extra controls | 2 |
| AI prompt injection via UGC | High | UGC untrusted; AI advisory only; deterministic enforcement | 2 |
| Ban evasion / shared IP collateral | Medium–High | Multi-signal risk; no IP-only household terminations; appeals | 1–2 |
| Staff overreach / inbox browsing | High | Case-based investigation, MFA, audit logs | 1–2, 8 |
| Webhook forgery (Stripe) | High | Signature verify + idempotency | 10 |
| DDoS / expensive endpoints | High | Cloudflare WAF, rate limits, origin shield | 2, 12 |
| CSAM mishandling via general AI | Critical | Specialist path only; legal SOP | 2, 12 |
| Secrets in frontend | High | Env/secret manager; branding public fields only | 1 |
| Password exposure in logs/admin | Critical | Argon2id; never log/display passwords | 1 |

---

## 6. Requirements traceability against the original master specification

### Primary map

See `docs/REQUIREMENTS_TRACEABILITY.md` for theme → module → phase → status.

### Department verification matrix (owner review list)

Use this table during external audit. **Doc coverage** ≠ **implemented**.

| Department | Review requirement | Primary docs | Doc coverage | Simplification / audit risk |
|---|---|---|---|---|
| Authentication | Argon2id, session revocation, age assurance | SECURITY_ARCHITECTURE, API, CHILD_SAFETY | Documented | Age assurance beyond DOB unset (AGE-ASSURANCE-PROVIDER). Verify Phase 1 includes DOB server calc + session revoke tests. |
| Database | Account restoration, profile versioning, evidence preservation | DATABASE_SCHEMA, PROFILE_CUSTOMISATION, MODERATION | Documented | No migration files yet. Confirm terminated-state retention, `profile_versions`, `evidence_references` survive Phase 1 schema v1 scoping (may land partially in Phases 1–2). |
| RBAC | Granular owner/admin/mod/staff/creator | ADMIN_PERMISSIONS | Documented (Proposed) | Matrix proposed not final (STAFF-MATRIX). Creator ≠ moderator. |
| Moderation | One universal enforcement engine | MODERATION_POLICY, ARCHITECTURE | Documented | Must verify no per-feature punishment forks appear in later phases. |
| AI moderation | Secondary multimodal + configurable enforcement | MODERATION_POLICY, DECISION_REGISTER | Documented / Unresolved vendor | AI must not execute privileged actions. Vendor/model unset. |
| Punishments | Expiration, immediate enforce, reversal | PUNISHMENT_MATRIX, SECURITY | Documented / Unresolved durations | Durations not approved — engine must be config-driven. |
| Child safety | Dedicated 16–17 safeguards | CHILD_SAFETY | Documented / Unresolved MSG policy | Showcase adult-only is provisional. Adult↔minor DM policy blocker for Phase 8. |
| Profile Studio | Visual ↔ HTML/CSS sync | PROFILE_CUSTOMISATION | Documented | Document model required; string-replace forbidden. Custom-code islands must not silent-delete. |
| Sandbox | Complete UGC isolation | ARCHITECTURE, PROFILE_CUSTOMISATION, SECURITY | Documented + app stub | `apps/sandbox-renderer` exists as stub only. CSP/origin separation is Phase 4 critical path. |
| Security | IP logging, device restrictions, ban evasion | SECURITY_ARCHITECTURE | Documented | Trusted-proxy only; multi-signal; no IP-only auto-terminate. |
| Infrastructure | DDoS, distributed rate limit, anti-bot | ARCHITECTURE, SECURITY | Documented | Cloudflare accepted; exact limits unset; Phase 12 hardening. |
| Privacy | Encryption, restricted access, no data sale | PRODUCT_REQUIREMENTS, SECURITY, LEGAL decisions | Documented / Legal unset | Must disclose server moderation; no E2EE false claim; DPAs later. |
| Administration | Full ops dashboard + audit logs | ADMIN_PERMISSIONS, ROADMAP | Documented | Phased: shell in P1, full depts P11. No fake metrics. |
| Progression | Server-authoritative XP/levels/achievements | ROADMAP, DECISION_REGISTER, DATABASE_SCHEMA | Documented / Config unset | Clients never assign XP; amounts/ranks unset. |
| Subscriptions | Entitlements + supporter rankings | ARCHITECTURE, DECISION_REGISTER, PRD | Documented | Rank by level/XP not spend; Stripe webhooks; asset-after-expiry provisional. |

### Original master-spec themes expected to remain in scope

Identity, profiles, contact panel, friends, Profile Studio, layouts, assets, feed, blogs, bulletins, forums, groups, messaging, link policy, universal moderation, filters, image/AI moderation, quarantine, punishments, IP/device security, reports, appeals, child safety, XP/achievements/leaderboards, Pro Supporters, admin departments, analytics, SEO, notifications, anti-bot, rate limits, DDoS, app security, media pipeline, privacy, realtime, performance, accessibility, testing, observability, phased launch.

---

## 7. Requirements modified, deferred, or omitted

### Modified (intentional, documented)

| Item | Change | Reason |
|---|---|---|
| Master spec packaging | Split into department docs + curated MASTER_SPEC | Maintainability across Cursor sessions |
| Admin UI visual language | May prioritise operational density over public retro chrome | Spec allows this |
| Hosting provider | Left unset (Fly/Render proposed) | Owner budget/hosting decision |

### Deferred (by phase — not omitted)

| Item | Deferred to |
|---|---|
| Full Nest/Next runtime, auth, schema migrations, CI | Phase 1 |
| Universal moderation runtime, quarantine, reports, punishments, appeals | Phase 2 |
| Landing, profiles, friends | Phase 3 |
| Profile Studio + sandbox hardening | Phase 4 |
| Assets + layouts ecosystem | Phase 5 |
| Feed/blogs/bulletins | Phase 6 |
| Forums | Phase 7 |
| Messaging + communities + investigation UI | Phase 8 |
| XP/achievements/leaderboards | Phase 9 |
| Stripe + showcases | Phase 10 |
| Full admin departments | Phase 11 |
| Legal/WAF load/backup drills | Phase 12 |
| Public launch | Phase 13 |

### Provisional (must not be treated as approved product law)

- Punishment duration table numbers  
- 7-day new-member window  
- Adult-only showcases  
- Exclusive asset post-expiry behaviour  
- Exact community creation level  
- Rank names / XP amounts  

### Omitted from Phase 0 docs? (auditor checklist)

The following were in the original master specification and are **intended to remain in scope** but may appear only lightly in curated docs — auditors should confirm each is still represented in traceability and not silently dropped:

1. Full landing-page section order and Top Pro Supporters / New Members eligibility rules — summarised in PRD; detail should be expanded before Phase 3/10.  
2. Exact initial forum category tree — deferred to Phase 7 seed + admin config (spec said configurable).  
3. Complete list of admin departments (30) — listed in ADMIN_PERMISSIONS; implementation phased.  
4. Mandatory safety test scenarios (§53.1 style) — present in TESTING_STRATEGY.  
5. Observability/OpenTelemetry — mentioned in ARCHITECTURE; detail thin — expand in Phase 1/12.  
6. Compatibility layer for SpaceHey-like layout import — PROFILE_CUSTOMISATION / roadmap Phase 5; “not universal” disclaimer required.  
7. Instant Message vs Send Message contact actions — product surface in PRD/profiles; realtime IM maps to messaging Phase 8.  
8. Web push notifications — mentioned at high level; detailed design deferred with Notifications module.  
9. Weekly/monthly XP leaderboards (optional) — noted as optional in original; lifetime primary; Decision Register if pursued.  
10. SEO department — roadmap Phase 11; not designed in depth in Phase 0.

**No intentional permanent deletion** of core safety, sandbox, universal moderation, or 16+ requirements was made.

---

## 8. Dependencies between implementation phases

```mermaid
flowchart LR
  P0[Phase0_Docs] --> P1[Phase1_Foundation]
  P1 --> P2[Phase2_Safety]
  P2 --> P3[Phase3_Profiles]
  P3 --> P4[Phase4_Studio]
  P4 --> P5[Phase5_LayoutsAssets]
  P2 --> P6[Phase6_Social]
  P2 --> P7[Phase7_Forums]
  P2 --> P8[Phase8_MsgCommunities]
  P3 --> P8
  P1 --> P9[Phase9_Progression]
  P9 --> P10[Phase10_ProSupporters]
  P2 --> P11[Phase11_Admin]
  P10 --> P11
  P11 --> P12[Phase12_Hardening]
  P12 --> P13[Phase13_Launch]
```

**Hard rules**

1. No public UGC, messaging, or communities before Phase 2 safety is operational.  
2. Phase 8 messaging requires MSG-ADULT-MINOR decision.  
3. Phase 10 showcases require SHOWCASE-ELIG confirmation and working progression/subscriptions.  
4. Phase 13 blocked on legal, child-safety review, backup restore drill, WAF, staff MFA.  

---

## 9. Phase 1 implementation plan

**Do not start until owner/external review ACK.**

### Objectives

Wire the TypeScript/Node monorepo into a runnable foundation with real auth and schema — still **no** public social UGC.

### Workstreams

1. **Tooling:** Install dependencies; configure NestJS `apps/api`, Next.js `apps/web`, worker bootstrap; shared TS project references; ESLint/Prettier; Vitest.  
2. **Data:** Implement Drizzle schema v1 for identity/security/RBAC/sessions/security_events/branding_config/platform_settings (+ minimal profile stub if needed); migrations; docker-compose integration.  
3. **Identity:** Register (username, display name, email, password, DOB, terms), login/logout, email verification hooks, password reset, Argon2id, session + refresh rotation, device/session list + revoke.  
4. **Age:** Server-side 16+ check; persist `age_band`; reject underage.  
5. **RBAC:** Seed roles/permissions; staff invite flow skeleton; **mandatory MFA path for staff**.  
6. **Enforcement stub:** Account status field + EnforcementGuard denying suspended/terminated normal access (full mute matrix expands Phase 2).  
7. **Security logging:** Trusted-proxy IP capture; security_events writes for auth outcomes.  
8. **Admin shell:** Authenticated `/admin` route group; overview placeholder using **real** counts only (zeros OK); audit log writer for admin actions.  
9. **CI:** Lint, typecheck, unit/integration tests, migration test on ephemeral Postgres.  
10. **Staging env:** Document deploy path; no production launch.  

### Explicitly out of Phase 1

Profile Studio, sandbox hardening, public feed, messaging, full moderation engine, Stripe, XP economy.

---

## 10. Phase 1 acceptance criteria

Phase 1 is complete only when all of the following are true:

1. User can register, verify email (or staged provider), log in, log out.  
2. Passwords stored only as Argon2id (or approved equivalent); never returned by API or shown in admin.  
3. Password reset works with single-use tokens.  
4. Sessions are HttpOnly Secure cookies (as applicable); user can list/revoke sessions.  
5. Suspended/terminated accounts cannot use existing sessions (revoke + guard).  
6. Under-16 registration rejected server-side.  
7. Staff role requires MFA enrollment before privileged admin routes.  
8. RBAC denies unauthorized admin routes in automated tests.  
9. Drizzle migrations apply cleanly on empty DB; CI migration test green.  
10. Security events record login failures/successes with non-spoofable IP strategy.  
11. Branding read from `@retro-social/branding` / config — no hardcoded product name sprawl.  
12. No fake moderation or fabricated analytics.  
13. `docs/DEVELOPMENT_PROGRESS.md` and traceability updated.  
14. Owner can run `docker compose up` + documented `pnpm` scripts for local API/web.  

---

## 11. Current validation and test results

| Check | Result |
|---|---|
| Unit tests | **Not run** — no test suite implemented yet |
| Integration tests | **Not run** |
| E2E tests | **Not run** |
| Load tests | **Not run** |
| Security escape tests | **Not run** |
| `pnpm install` / build | **Not validated in Phase 0** (manifests present; apps are stubs) |
| CI pipeline | **Absent** |

**There are no passing production test results to report.** Any claim that Phase 0 “proves” security or moderation would be false.

---

## 12. Estimated infrastructure costs

Order-of-magnitude USD/month (from architecture planning; **INFRA-BUDGET unset**):

| Stage | DAU | Est. monthly |
|---|---|---|
| Dev/staging | — | $40–120 |
| Early public | ~1k | $150–400 |
| Growth | ~10k | $800–2.5k |
| Scale | ~100k | $5k–20k+ |

Largest variables: moderation/AI APIs, media egress/CDN, database HA. Budget must be approved before public launch spending.

---

## 13. External services and accounts eventually required

| Service | Purpose | Timing |
|---|---|---|
| Cloudflare | CDN, WAF, DDoS, DNS, optional R2/Access | Staging → prod (Phase 12 critical) |
| Hosting (unset) | API/web/worker compute | Phase 1 staging onward |
| PostgreSQL host | Primary DB | Phase 1 |
| Redis host | Cache/queues/realtime | Phase 1 |
| Object storage (R2 or S3) | Media quarantine/approved | Phase 2–3 |
| Transactional email (Postmark proposed) | Verify/reset/punishment mail | Phase 1 |
| Stripe | Pro Supporter billing | Phase 10 |
| Image moderation vendor | Primary visual classifiers | Phase 2 |
| Secondary AI provider | Uncertain/report analysis | Phase 2 |
| Age-assurance vendor | If required beyond DOB | Before launch as legally needed |
| Observability (Grafana cloud or equiv.) | Traces/logs/metrics | Phase 1–12 |
| Domain registrar + DNS | Public brand | When BRAND-DOMAIN set |
| Legal counsel | ToS/Privacy/child-safety SOP | Phase 12 blocker |
| CSAM specialist reporting channel | Legal obligation path | Phase 2/12 |

Local-only today: Docker Postgres, Redis, MinIO (no cloud accounts required for doc review).

---

## 14. Decisions requiring owner approval

Before or during early phases, owner must approve or explicitly defer:

1. Proceed to Phase 1 after this package audit (ACK).  
2. Punishment durations + escalation matrix.  
3. Adult ↔ minor messaging policy.  
4. Public showcase eligibility (minors).  
5. Final staff permission matrix refinements.  
6. Platform name, domain, logo, slogan.  
7. Subscription pricing.  
8. Hosting provider + infra budget.  
9. Email, storage, moderation, AI, age-assurance vendors.  
10. XP/level/rank/achievement configuration.  
11. Legal documents and retention schedules.  
12. Exclusive asset behaviour after subscription expiry.  

---

## Appendix A — Package contents inventory

Included in `project-space-phase-0-review.zip`:

- `PHASE_0_REVIEW.md` (this file)  
- `REPO_TREE.txt`  
- `docs/` (entire)  
- `.cursor/rules/` (entire)  
- Root manifests: `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `tsconfig.base.json`, `docker-compose.yml`, `.env.example`, `.gitignore`, `README.md`  
- All `apps/*/package.json`, `apps/*/tsconfig.json`, scaffold sources  
- All `packages/**` manifests, tsconfigs, and source stubs including branding  

Excluded: `.git/`, `node_modules/`, build outputs, real `.env`, secrets, credentials, this ZIP nested inside itself.

---

## Appendix B — Development approval status

| Phase | Status |
|---|---|
| Phase 0 — Architecture & Planning | Documentation + scaffold complete; **external review in progress** |
| External architecture review | **Awaiting auditor feedback on this package** |
| Phase 1 — Foundation | **Paused** |
| Phase 2 — Safety Infrastructure | Not started |
| Phases 3–13 | Not started |

---

## Appendix C — How to audit efficiently

1. Read this file end-to-end.  
2. Open `docs/DECISION_REGISTER.md` and mark concerns.  
3. For each row in §6 department matrix, open the cited doc and check against the original master specification.  
4. Skim `REPO_TREE.txt` to confirm sandbox is a separate app and no hidden feature code claims exist.  
5. Produce a correction prompt for any missing/weak requirements **before** Phase 1 ACK.  

**Remain paused before Phase 1 until external review is complete.**
