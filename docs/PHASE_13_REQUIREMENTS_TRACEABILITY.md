# Phase 13 Requirements Traceability (Representative Matrix)

**Project:** Project Space · **Branch:** `phase-13-final-platform-assurance` · **Baseline:** `v0.14.0-production-infrastructure` (`1d54e57`), docs tip `ced9f33` · **Prepared:** 2026-12
**Source IDs:** [`REQUIREMENTS_CATALOGUE.md`](REQUIREMENTS_CATALOGUE.md) (187 rows at baseline) · immutable source [`ORIGINAL_MASTER_SPECIFICATION.md`](ORIGINAL_MASTER_SPECIFICATION.md)
**Status:** **Representative, not exhaustive.** Classifications are **assessments from documents and repository inspection**, not test re-execution. Nothing here is a production-readiness claim.

> ## How to read this
>
> - **Representative:** this matrix covers ~55 rows/groups chosen to span every subsystem and every honesty category. It does **not** re-assess all 187 catalogue rows (73 of which are blog/forum category seeds, summarised in §4). The full per-row assessment is **not done** and must not be implied.
> - **Catalogue statuses are quoted as recorded** and are sometimes **stale** (e.g. rows still `P` that later phases delivered). Phase 13 does **not edit** the catalogue; stale rows are listed in §3 for the owner/maintainer to reconcile.
> - **Phase 13 classifications** use the vocabulary below. **A requirement can carry one primary classification plus qualifiers.** "Complete locally" never means production-ready.
> - "Evidence" names components/tests/docs; it is indicative, not a coverage claim.
> - Per the project rules: **do not mark complete because a category exists**; unresolved decisions live only in `DECISION_REGISTER.md`.

## Classification vocabulary

| Class | Meaning |
|---|---|
| **Complete** | Fully satisfied with no external or owner dependency (rare: structural/documentary) |
| **Complete locally** | Implemented and verified on local/CI infrastructure (disposable Postgres, Redis, Mailpit, S3Mock, synthetic providers). **Not** verified on hosted infrastructure |
| **Production-compatible** | Design is believed deployable as-is; hosting/provider behaviour still to be confirmed (used sparingly) |
| **Externally unverified** | Depends on a provider/host/vendor that has not been exercised (payments, email, storage, Redis, moderation/age vendors, CDN) |
| **Partial** | Some required behaviour exists; identified parts are missing or provisional |
| **Missing** | Not implemented |
| **Deferred** | Intentionally postponed with a recorded reason |
| **Blocked** | Cannot proceed without an owner decision, legal input, licence, or external provisioning |

Qualifiers: **[Prov]** policy values Provisional/Unset · **[Ext]** external dependency unverified · **[Own]** owner decision needed.

---

## 1. Matrix

### 1.1 Landing, navigation, identity

| REQ | Requirement (short) | Catalogue status as recorded | **Phase 13 class** | Evidence (indicative) | Remaining gap |
|---|---|---|---|---|---|
| REQ-LAND-001 | Landing order: nav, Top Pro Supporters, welcome, New Members, info, footer | I | **Complete locally** | `apps/web/src/app/page.tsx`; Chromium E2E landing-order | Hosted rendering unverified |
| REQ-LAND-002 | Top Pro Supporters: exactly five eligible when ≥5 exist; never fabricate | P *(stale)* | **Complete locally** · **[Ext]** | PRR #29: live Phase 10 adult opt-in rankings, zero fabricated supporters; `LeaderboardsService`, `SupporterLeaderboardWorker` | No real supporters exist until payments are activated (gate Unset); correct behaviour is an empty/short list |
| REQ-LAND-008 | New Members eligibility predicate | I | **Complete locally** · **[Prov]** | `DiscoveryService`; `phase3-profiles.integration.test.ts` | `NEW-MEMBER-WINDOW`, `NEW-MEMBER-ROTATION` Proposed |
| REQ-NAV-001 | 14-item classic nav incl. Invite | D | **Partial** | Nav present (Phase 3 E2E) | `/invite` is a placeholder with a stale phase label (`FINAL_SECURITY_AUDIT.md` SA-002); becomes Complete locally if controlled-invite UX lands (WS-P) |
| REQ-NAV-002 | Global nav immune to user CSS/HTML | D | **Complete locally** | `.ps-canvas` scoping, `sandbox=""` iframe; Chromium adversarial E2E | — |
| REQ-AUTH-001 | Register/login/verify/recover/sessions | D | **Complete locally** · **[Ext]** | `apps/api/src/auth/*`; auth integration + Playwright E2E | Email delivery provider unverified (Resend Proposed) |
| REQ-AUTH-002 | Optional user 2FA; mandatory staff MFA | D | **Complete locally** · **[Ext]** | `mfa.service.ts`; RBAC/MFA tests | KMS for MFA keys Unset (`MFA-KMS-PROVIDER`); unconfigured KMS fails closed in staging/prod |
| REQ-AUTH-003 | Argon2id; never plaintext | D | **Complete locally** | `password.service.ts`; `crypto-format.ts` | Production CPU sizing unverified (PRR #25) |
| REQ-AUTH-004 | Secure session cookies/revocation/fixation protection | D | **Complete locally** · **[Ext]** | `session.service.ts`, `cookie.service.ts`, `csrf.service.ts` | Vercel↔API cookie/CSRF/IP behaviour **unverified** (R-01) |
| REQ-AUTH-005 | Strictly 16+ with server-side age assurance beyond checkbox | I | **Partial** · **[Own]** · **[Ext]** | `packages/db/src/age.ts`; `AgeAssuranceProvider` (DOB-only never `verified`) | Vendor verification **Missing/Blocked** (`AGE-ASSURANCE-PROVIDER` Unset); see `AGE_ASSURANCE_ARCHITECTURE.md` |
| REQ-AUTH-105 | Redis Lua sliding-window limiter, fail-closed | D | **Complete locally** · **[Ext]** | `rate-limit.service.ts`; unit + integration tests | Managed Redis Lua/TLS behaviour unverified |
| REQ-AUTH-106 | Provider-independent AntiBot/Email/AgeAssurance/MFA boundaries | D | **Complete locally** · **[Ext]** | `apps/api/src/auth/providers/*` | No live provider activated |
| REQ-AUTH-108 | Registration pipeline w/ 16+ gate, consent, race handling | D | **Complete locally** | `registration.service.ts` | Public registration remains **Blocked** (`PUBLIC-REGISTRATION` Unset); invite-only path per WS-P |

### 1.2 Profiles, studio, sandbox, assets, layouts

| REQ | Requirement | Catalogue | **Phase 13 class** | Evidence | Gap |
|---|---|---|---|---|---|
| REQ-PROF-001/002 | Core profile fields; contact panel | I | **Complete locally** *(catalogue row not updated)* | Phase 3: `profile.service.ts`, web `/u/[username]`; Chromium E2E | Mobile/a11y baseline only (WS-N) |
| REQ-PROF-003 | Report/Block cannot be removed by CSS | D | **Complete locally** | Protected host sections outside sandbox | — |
| REQ-FRND-001 | Friends/blocks/favorites/top friends | D | **Complete locally** | `social-graph.service.ts`; advisory-locked tests | — |
| REQ-STUD-001…005 | Visual+code editor, protected sections, DnD, sync, autosave/versioning | D | **Complete locally** | `studio.service.ts`; `phase4-studio.integration.test.ts`, `portfolio-studio-v2.integration.test.ts` | — |
| REQ-DOC-001 / REQ-HTML-001/002 | Structured doc; block JS/forms/iframes; publish pipeline | D | **Complete locally** | `html-css-sanitizer.ts`, `module-css-compiler.ts`; adversarial E2E | Adversarial corpus extension planned (WS-B) |
| REQ-SAND-001 | Isolated sandbox origin; strict CSP; no auth cookies | D | **Complete locally** · **[Own]** · **[Ext]** | `apps/sandbox-renderer`; boundary tests | **Blocked:** `SANDBOX-DOMAIN` (separate eTLD+1) Unset; production isolation unverified |
| REQ-ASSET-001 | Public asset library | I | **Partial** · **[Own]** | 1,285 original assets, S3Mock streaming | 70 photorealistic backgrounds and 20 WOFF2 fonts **Deferred/Blocked** on licensing (`ASSET-PHOTOREAL-LICENSING`, `ASSET-WOFF2-LICENSING`); hosted bucket **[Ext]** |
| REQ-ASSET-002 | Exclusive supporter assets (free path complete) | I | **Partial** | Entitlement gate shipped; all launch assets free | Pro tiers provisional (`ASSET-ENTITLEMENT-TIERS`) |
| REQ-LAY-001…004 | Layout library, apply, view-source/import, review/revocation | I/D | **Complete locally** | `/layouts`, `community-layouts.service.ts`, `SecurityRevocationWorker` | Final layout policies Proposed (`LAYOUTS-*`) |

### 1.3 Social content

| REQ | Requirement | Catalogue | **Phase 13 class** | Evidence | Gap |
|---|---|---|---|---|---|
| REQ-FEED-001 | Chronological feed, posts, reactions, comments | D | **Complete locally** · **[Prov]** | `social-feed.service.ts`; `phase6-social.integration.test.ts` | Animated GIF policy Proposed/blocked; `FEED-*` provisional |
| REQ-BLOG-001…005, 014…018, 020…023 | Blog product, discovery, editor, visibility, admin | D | **Complete locally** | `blogs.service.ts`, `quality-engine.ts`; Phase 6 tests | — |
| REQ-BLOG-006…013 | Quality engine, ranking, fraud, privacy-conscious tracking | D | **Complete locally** · **[Prov]** · **[Ext]** | `BlogQualityWorker`, `BlogRankingWorker`, `EngagementFraudWorker` | Weights/thresholds **Provisional**; external AI provider **Missing** (unconfigured fails closed) |
| REQ-BLOG-024 | Weights/thresholds documented as proposed | D | **Complete** (documentary) | Decision Register | Ratification `[Own]` |
| REQ-BULL-001 | Bulletins with expiry | D | **Complete locally** | `bulletins-notifications.service.ts`, `BulletinExpiryWorker` | — |
| REQ-FORUM-001 (+ REQ-FORUM-CAT-001…032) | Classic forums | D | **Complete locally** | `forums.service.ts`; `phase7-forums.integration.test.ts` | Category seeds verified locally only |
| REQ-COMM-001 | Communities with level/trust unlock | D | **Complete locally** · **[Prov]** · **[Own]** | `communities.service.ts`, `TrustEligibilityService` | `COMMUNITY-LEVEL` not approved for prod |
| REQ-MSG-001 | Realtime DM/groups; moderated; no false E2EE | V *(non-legend status)* | **Complete locally** · **[Ext]** | `messaging.service.ts`, `realtime.gateway.ts`; Phase 8 tests | Multi-instance realtime on managed Redis unverified; adult↔minor policy Proposed; **no E2EE claimed** |
| REQ-NOTIF-001 | Notifications + email + optional web push | I | **Partial** | `/notifications`; preferences | Web push Unset; email provider **[Ext]** |

### 1.4 Safety and moderation

| REQ | Requirement | Catalogue | **Phase 13 class** | Evidence | Gap |
|---|---|---|---|---|---|
| REQ-LINK-001 | Strict link allowlist | D | **Complete locally** | `link-policy.ts` | Allowlist content Provisional |
| REQ-MOD-001 | Universal moderation engine, 19 content types | D | **Complete locally** | `pipeline.ts`, gateway, worker | — |
| REQ-MOD-002 | Versioned filter dictionaries, dry-run, rollback | I | **Partial** · **[Own]** | DB dictionaries, admin tester | **Production dictionaries not approved** (`MOD-FILTER-DICTIONARIES` Unset); no EN/BG/JA production lists |
| REQ-MOD-003 | Image/OCR/secondary AI + CSAM specialist | I | **Blocked** · **[Ext]** | Interfaces, Zod validation, synthetic adapters | No vendor selected/configured; fail-closed; CSAM hash-matching legal path Unset |
| REQ-MOD-004 | Quarantine, revoke URLs, evidence preserved | D | **Complete locally** · **[Ext]** | `media-quarantine.service.ts`, `RemovalPropagationService` | Hosted bucket behaviour unverified |
| REQ-MOD-005 | Fail-closed moderation; retries; DLQ; kill-switch | D | **Complete locally** | `ModerationJobProcessor`; integration tests | Alert delivery **Blocked** (monitoring) |
| REQ-MEDIA-001 | Quarantine media pipeline; EXIF strip | D | **Complete locally** · **[Ext]** | `media.ts`; sharp re-encode; S3Mock | R2 compatibility unverified; **AV scanner unconfigured → fail-closed** |
| REQ-PUN-001 | Central punishments | I | **Partial** · **[Prov]** | `account-enforcement.service.ts` | Durations/escalation Unset |
| REQ-PUN-002 | Overlap precedence; independent reversal | D | **Complete locally** | Safety integration tests | — |
| REQ-REP-001 | Reporting with protected reporter | I | **Partial** | Phase 1E/2/3 user/profile + cases | Not all surfaces confirmed; reporter protection verified locally only |
| REQ-APL-001/002 | Appeals; reinstatement preserves data | I | **Partial** | `appeals.service.ts`, restricted session scope | Content restoration across all surfaces partially deferred per register |
| REQ-CHILD-001/002 | 16+; minor protections; adult↔minor restrictions | V | **Partial** · **[Own]** · **[Ext]** | Fail-closed defaults; minor guards; staff age guard | `MSG-ADULT-MINOR`, `CHILD-DEFAULTS-PROPOSED` Proposed; no verified age vendor; legal reporting SOP Unset |

### 1.5 Progression, leaderboards, payments

| REQ | Requirement | Catalogue | **Phase 13 class** | Evidence | Gap |
|---|---|---|---|---|---|
| REQ-PROG-001 | Server-side idempotent XP ledger, levels, ranks | D | **Complete locally** · **[Prov]** · **[Own]** | `progression-ledger.service.ts`; Phase 9 tests | Provisional rules fail closed in staging/prod until ratified |
| REQ-LEAD-001 | General leaderboard by level+XP | D | **Complete locally** | `leaderboards.service.ts` | Opt-in/adult-only privacy policy Provisional |
| REQ-LEAD-002 | Pro Supporters leaderboard (eligible only; not spend-ranked) | P *(stale)* | **Complete locally** · **[Ext]** | Phase 10 supporter leaderboard (PRR #29) | No real data until finance gate; catalogue row stale |
| REQ-SUB-001 | Pro Supporter entitlements (cosmetic/showcase only) | P *(stale; spec text names Stripe)* | **Complete locally** · **Externally unverified** · **Blocked** | Phase 10 engines (6 adapters, 14-layer verification), ledger | **All live methods Disabled/fail-closed**; `FINANCE-PRODUCTION-ACTIVATION-GATE` **Unset**; 10 external validation gates **Pending**; price $5 **Provisional** |

### 1.6 Administration, security, operations

| REQ | Requirement | Catalogue | **Phase 13 class** | Evidence | Gap |
|---|---|---|---|---|---|
| REQ-ADM-001 | Admin departments | I | **Complete locally** · **[Prov]** | `/admin/*` (Phase 1–12); Phase 11 modules | Staff matrix Proposed; no production data/metrics |
| REQ-RBAC-001 | Deny-by-default granular permissions | I | **Complete locally** · **[Own]** | `rbac.service.ts`; `phase1d-rbac-mfa*.test.ts`; authz index | `STAFF-MATRIX` bundles Proposed |
| REQ-AN-001 | Business analytics | P *(stale)* | **Partial** | `admin/phase11/analytics.*` | Reflects only real stored data; none in production; definitions need owner review |
| REQ-SEO-001 | SEO admin | P *(stale)* | **Partial** | `admin/phase11/seo-admin.*` | Public rendering/indexing in production unverified |
| REQ-SEC-001 | IP logging, device signals, ban-evasion, anti-bot | I | **Partial** · **[Ext]** | `client-ip.ts`, `abuse-signals.service.ts`, `AntiBotProvider` | Anti-bot vendor Unset; no shared-IP auto-ban by design |
| REQ-SEC-002 | CDN/WAF/DDoS; secrets management | P | **Blocked** · **[Ext]** | `CDN-WAF` Accepted; runbook `DDOS_AND_EDGE_ABUSE.md` | Cloudflare not activated; secrets store/KMS not provisioned |
| REQ-PRIV-001 | No data sale; accurate privacy disclosures; deletion/export | P | **Partial / Missing** · **[Own]** | Consent tables (`legal_policies`, `legal_consent_records`); retention worker | **No published Privacy Policy** (`LEGAL-PRIVACY` Unset); deletion/export completeness to be confirmed in WS-O |
| REQ-RT-001 | Realtime auth on connect/join/send; immediate revoke | V | **Complete locally** · **[Ext]** | `realtime.gateway.ts`; `phase8-realtime-review.integration.test.ts` | Multi-instance revocation regression (WS-J) pending |
| REQ-A11Y-001 | Accessibility | I | **Partial** | WCAG-AA contrast audit for themes; auth UI tests | No full audit; screen-reader/manual testing not recorded |
| REQ-TEST-001 | CI: typecheck, lint, tests, authz, vuln/secret scan | I | **Complete locally** | `.github/workflows/ci.yml` (PG 16/17, Redis, Mailpit, Playwright; dependency gate; Gitleaks) | SBOM, DAST, independent review **Missing** |
| REQ-OPS-001 | Observability, backups tested, incident response, rollback | P *(stale)* | **Partial** · **Blocked** | Phase 12 foundations; local restore drill; runbook drafts | No external monitoring/paging; hosted restore unverified; runbooks unratified |
| REQ-BRAND-001 | Central branding; no hard-coded placeholder name | D | **Complete locally** | `@retro-social/branding`; `branding.boundary.test.ts` | Name/domain/logo Unset `[Own]` |
| REQ-STACK-001 | TS/Node modular monolith; Next+Nest+workers+sandbox; PG/Redis/S3/CF/Stripe | D | **Complete** (structure) · **[Ext]** | Repo layout; Dockerfiles | Stripe/Cloudflare/hosting unverified |

---

## 2. Cross-cutting capabilities without atomic catalogue IDs

The catalogue contains **no atomic `REQ-*` rows** for several delivered areas; they are tracked via PRR capability matrices and phase reports instead. Phase 13 records this as a **traceability gap** (documentation), not a functional gap.

| Area | Where it is tracked today | Phase 13 class (area-level) |
|---|---|---|
| Global theme engine (12 themes / 49 environments), appearance isolation (Phase 9.5) | PRR "Phase 9.5 Capability Classification Matrix"; `0021` | **Complete locally** |
| Modular personal websites, portfolios, guestbook (Phase 9.5 ext.) | PRR matrix; `0022` | **Complete locally**; AV production publication **Blocked/fail-closed** |
| Payments, ledger, crypto watch-only, Discord, finance admin (Phase 10) | PRR #35 + matrices; `0023`/`0024` | **Complete locally** · **Externally unverified** · **Blocked** (gate Unset) |
| Admin expansion (Phase 11) | `PHASE_11_ACCEPTANCE_REPORT.md`; `0025` | **Complete locally / Partial** |
| Production-infrastructure foundations (Phase 12) | `PHASE_12_ACCEPTANCE_REPORT.md`; `0026` | **Partial** (external sinks/paging/WORM absent) |
| Invite-only registration (Phase 13) | `CONTROLLED_LAUNCH_PLAN.md` | **Per acceptance report**; not present at baseline |

**Recommendation to maintainers:** add atomic IDs for these areas (themes, portfolios, payments, finance admin, ops console, invite-only onboarding) to the catalogue so future audits are row-by-row.

## 3. Catalogue rows whose recorded status appears stale (for reconciliation, not edited here)

| REQ | Recorded | Evidence suggests |
|---|---|---|
| REQ-LAND-002, REQ-LEAD-002 | P | Delivered locally in Phase 10 (live opt-in supporter ranking; PRR #29) |
| REQ-SUB-001 | P | Phase 10 implementation-complete (not production-activated) |
| REQ-AN-001, REQ-SEO-001 | P | Phase 11 modules exist (`analytics.*`, `seo-admin.*`) |
| REQ-OPS-001 | P | Phase 12 foundations delivered (still Partial) |
| REQ-MSG-001, REQ-CHILD-001/002, REQ-RT-001 | `V` (not defined in the catalogue legend) | Messaging/realtime delivered in Phase 8; `V` should be mapped to the D/I/P/B legend |
| `REQUIREMENTS_TRACEABILITY.md` rows "Forums — P", "Groups — P", "Messaging realtime — P" | P | Delivered locally in Phases 7–8 (`0017`–`0019`) |

## 4. Category seed rows (73) — summarised, not individually assessed

| Group | Rows | Recorded | Phase 13 class |
|---|---|---|---|
| `REQ-FORUM-CAT-001…032` | 32 | D (Phase 7 local/CI verified) | **Complete locally** (seed data; hosted seeding not applied) |
| `REQ-BLOG-CAT-001…041` | 41 | mixed `P`/`D` per row | **Complete locally** per Phase 6 (all 41 canonical categories seeded; `#41` staff-only); individual rows left as recorded — **not re-verified here** |

## 5. Summary of honest outcomes in this sample

| Class | Where it applies in this matrix |
|---|---|
| **Complete locally** | The majority — local/CI only; **no row is "production verified"** |
| **Externally unverified** | Email, KMS, Redis, storage, payments, CDN, sandbox domain, hosting topology |
| **Partial** | Age assurance, navigation (Invite), dictionaries, punishments, reporting/appeals, analytics, SEO, privacy, a11y, ops |
| **Blocked** | AI/image moderation vendors, CDN/WAF activation, finance activation, public registration, licensed assets, sandbox domain |
| **Missing** | Published legal docs, SBOM/DAST, external monitoring/paging, WORM archive |
| **Deferred** | Audio/video production pipeline (images-first Proposed), 70 photorealistic assets/20 WOFF2 fonts |

## 6. Method and limitations

1. Sources: `REQUIREMENTS_CATALOGUE.md`, `REQUIREMENTS_TRACEABILITY.md`, `PRODUCTION_READINESS_REGISTER.md`, `DECISION_REGISTER.md`, phase reports, and repository paths named in the evidence column.
2. **No tests were re-run to produce this matrix**; "Complete locally" reflects documented local/CI verification at the baseline.
3. Where docs conflict, the stricter/more conservative classification is used and the conflict is listed in §3.
4. The full 187-row audit and any per-requirement closure belong to WS-A and are **not complete** by virtue of this document; `PHASE_13_ACCEPTANCE_REPORT.md` is the authority for what was actually closed.
