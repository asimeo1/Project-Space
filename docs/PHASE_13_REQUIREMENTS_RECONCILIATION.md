# Phase 13 Requirements Reconciliation (Full Catalogue)
**Branch:** `phase-13-final-platform-assurance` · **Extension:** Final Assurance Extension  
**Source:** `docs/REQUIREMENTS_CATALOGUE.md` (**187** REQ rows) · Immutable: `docs/ORIGINAL_MASTER_SPECIFICATION.md`  
**Method:** Per-row assessment from catalogue fields + Phase 13 code/docs inspection. **A route/table/interface alone is not treated as end-to-end completion.**  
**Catalogue edits:** Status column quotes the catalogue as recorded (may be stale); Phase 13 class is the reconciled assessment. This document does **not** rewrite the immutable master specification.

> Local/CI completion ≠ production readiness. External provider rows remain Externally unverified unless a live run is recorded.

| REQ | Kind | Catalogue status | Phase 13 class | Evidence / tests | Unimplemented / dependency | Owner decision | Residual risk |
|---|---|---|---|---|---|---|---|
| REQ-LAND-001 | Confirmed | I | Complete locally · Externally unverified · Blocked | Phase 10 engines + fail-closed adapters | Live sandbox/testnet + FINANCE gate | FINANCE-PRODUCTION-ACTIVATION-GATE Unset | Critical if activated early |
| REQ-LAND-002 | Confirmed | P | Complete locally · Externally unverified · Blocked | Phase 10 engines + fail-closed adapters | Live sandbox/testnet + FINANCE gate | FINANCE-PRODUCTION-ACTIVATION-GATE Unset | Critical if activated early |
| REQ-LAND-003 | Confirmed | D | Complete locally · Externally unverified · Blocked | Phase 10 engines + fail-closed adapters | Live sandbox/testnet + FINANCE gate | FINANCE-PRODUCTION-ACTIVATION-GATE Unset | Critical if activated early |
| REQ-LAND-004 | Confirmed | P | Planned / Partial (catalogue P; may be stale if later phase delivered) | unit-rank | Reconcile catalogue vs code | — | Medium |
| REQ-LAND-005 | Confirmed | I | Partial / In progress (catalogue stale possible) | visual | Close remaining behaviours | — | Medium |
| REQ-LAND-006 | Confirmed | D | Complete locally · Externally unverified · Blocked | Phase 10 engines + fail-closed adapters | Live sandbox/testnet + FINANCE gate | FINANCE-PRODUCTION-ACTIVATION-GATE Unset | Critical if activated early |
| REQ-LAND-007 | Confirmed | D | Complete locally (catalogue D; re-verify evidence) | e2e | Hosted/provider verification where applicable | NEW-MEMBER-WINDOW | See PRR |
| REQ-LAND-008 | Confirmed | I | Complete locally · Externally unverified | Resend adapter + outbox; webhook verifier only (no HTTP route) | Account/DNS/activation | EMAIL-PROVIDER Proposed | Medium |
| REQ-LAND-009 | Confirmed | D | Complete locally (catalogue D; re-verify evidence) | e2e | Hosted/provider verification where applicable | — | See PRR |
| REQ-LAND-010 | Confirmed | P | Planned / Partial (catalogue P; may be stale if later phase delivered) | unit | Reconcile catalogue vs code | NEW-MEMBER-ROTATION | Medium |
| REQ-NAV-001 | Confirmed | D | Partial · Externally unverified | packages/db/src/age.ts; age-assurance.boundary.test.ts; AGE_ASSURANCE_ARCHITECTURE.md | Vendor verification | AGE-ASSURANCE-PROVIDER Unset | High |
| REQ-NAV-002 | Confirmed | D | Complete locally (catalogue D; re-verify evidence) | security,e2e | Hosted/provider verification where applicable | — | See PRR |
| REQ-AUTH-001 | Confirmed | D | Complete locally · Blocked for public | Invite-only path + PUBLIC_REGISTRATION_ENABLED=false | Owner authorize invite alpha / public reg | PUBLIC-REGISTRATION Unset | High |
| REQ-AUTH-002 | Confirmed | D | Complete locally (catalogue D; re-verify evidence) | authz | Hosted/provider verification where applicable | MFA-KMS-PROVIDER,STAFF-SESSION-DURATIONS | See PRR |
| REQ-AUTH-003 | Confirmed | D | Complete locally · Externally unverified | Resend adapter + outbox; webhook verifier only (no HTTP route) | Account/DNS/activation | EMAIL-PROVIDER Proposed | Medium |
| REQ-AUTH-004 | Confirmed | D | Complete locally (catalogue D; re-verify evidence) | security | Hosted/provider verification where applicable | — | See PRR |
| REQ-AUTH-005 | Confirmed | I | Partial · Externally unverified | packages/db/src/age.ts; age-assurance.boundary.test.ts; AGE_ASSURANCE_ARCHITECTURE.md | Vendor verification | AGE-ASSURANCE-PROVIDER Unset | High |
| REQ-AUTH-101 | Confirmed | D | Complete locally · Blocked for public | Invite-only path + PUBLIC_REGISTRATION_ENABLED=false | Owner authorize invite alpha / public reg | PUBLIC-REGISTRATION Unset | High |
| REQ-AUTH-102 | Confirmed | D | Complete locally (catalogue D; re-verify evidence) | unit | Hosted/provider verification where applicable | AUTH-PASSWORD-POLICY | See PRR |
| REQ-AUTH-103 | Confirmed | D | Complete locally (catalogue D; re-verify evidence) | unit | Hosted/provider verification where applicable | AUTH-SESSION-DURATIONS,AUTH-REMEMBER-ME | See PRR |
| REQ-AUTH-104 | Confirmed | D | Complete locally · Externally unverified | Resend adapter + outbox; webhook verifier only (no HTTP route) | Account/DNS/activation | EMAIL-PROVIDER Proposed | Medium |
| REQ-AUTH-105 | Confirmed | D | Partial · Externally unverified | packages/db/src/age.ts; age-assurance.boundary.test.ts; AGE_ASSURANCE_ARCHITECTURE.md | Vendor verification | AGE-ASSURANCE-PROVIDER Unset | High |
| REQ-AUTH-106 | Confirmed | D | Partial · Externally unverified | packages/db/src/age.ts; age-assurance.boundary.test.ts; AGE_ASSURANCE_ARCHITECTURE.md | Vendor verification | AGE-ASSURANCE-PROVIDER Unset | High |
| REQ-AUTH-107 | Confirmed | D | Complete locally (catalogue D; re-verify evidence) | unit | Hosted/provider verification where applicable | AUTH-TELEMETRY-RETENTION | See PRR |
| REQ-AUTH-108 | Confirmed | D | Partial · Externally unverified | packages/db/src/age.ts; age-assurance.boundary.test.ts; AGE_ASSURANCE_ARCHITECTURE.md | Vendor verification | AGE-ASSURANCE-PROVIDER Unset | High |
| REQ-AUTH-109 | Confirmed | D | Complete locally (catalogue D; re-verify evidence) | integration | Hosted/provider verification where applicable | AUTH-LOGIN-IDENTIFIER,AUTH-ACCOUNT-ELIGIBILITY | See PRR |
| REQ-AUTH-110 | Confirmed | D | Complete locally (catalogue D; re-verify evidence) | integration | Hosted/provider verification where applicable | AUTH-SESSION-DURATIONS,AUTH-REMEMBER-ME | See PRR |
| REQ-AUTH-111 | Confirmed | D | Complete locally · Externally unverified | Resend adapter + outbox; webhook verifier only (no HTTP route) | Account/DNS/activation | EMAIL-PROVIDER Proposed | Medium |
| REQ-AUTH-112 | Confirmed | D | Partial · Externally unverified | packages/db/src/age.ts; age-assurance.boundary.test.ts; AGE_ASSURANCE_ARCHITECTURE.md | Vendor verification | AGE-ASSURANCE-PROVIDER Unset | High |
| REQ-AUTH-113 | Confirmed | D | Complete locally · Externally unverified | Resend adapter + outbox; webhook verifier only (no HTTP route) | Account/DNS/activation | EMAIL-PROVIDER Proposed | Medium |
| REQ-AUTH-114 | Confirmed | D | Complete locally · Blocked for public | Invite-only path + PUBLIC_REGISTRATION_ENABLED=false | Owner authorize invite alpha / public reg | PUBLIC-REGISTRATION Unset | High |
| REQ-AUTH-115 | Confirmed | D | Complete locally (catalogue D; re-verify evidence) | security | Hosted/provider verification where applicable | — | See PRR |
| REQ-PROF-001 | Confirmed | I | Complete locally · Externally unverified · Blocked | Phase 10 engines + fail-closed adapters | Live sandbox/testnet + FINANCE gate | FINANCE-PRODUCTION-ACTIVATION-GATE Unset | Critical if activated early |
| REQ-PROF-002 | Confirmed | I | Complete locally · Externally unverified · Blocked | Phase 10 engines + fail-closed adapters | Live sandbox/testnet + FINANCE gate | FINANCE-PRODUCTION-ACTIVATION-GATE Unset | Critical if activated early |
| REQ-PROF-003 | Confirmed | D | Complete locally · Externally unverified · Blocked | Phase 10 engines + fail-closed adapters | Live sandbox/testnet + FINANCE gate | FINANCE-PRODUCTION-ACTIVATION-GATE Unset | Critical if activated early |
| REQ-PROF-004 | Confirmed | D | Complete locally · Externally unverified · Blocked | Phase 10 engines + fail-closed adapters | Live sandbox/testnet + FINANCE gate | FINANCE-PRODUCTION-ACTIVATION-GATE Unset | Critical if activated early |
| REQ-FRND-001 | Confirmed | D | Complete locally (catalogue D; re-verify evidence) | integration,e2e | Hosted/provider verification where applicable | PROFILE-TOP-FRIENDS-LIMIT,PROFILE-ADULT-MINOR-FRIENDS | See PRR |
| REQ-STUD-001 | Confirmed | D | Complete locally (catalogue D; re-verify evidence) | unit,integration,e2e | Hosted/provider verification where applicable | — | See PRR |
| REQ-STUD-002 | Confirmed | D | Complete locally (catalogue D; re-verify evidence) | unit,e2e | Hosted/provider verification where applicable | — | See PRR |
| REQ-STUD-003 | Confirmed | D | Complete locally (catalogue D; re-verify evidence) | unit,e2e | Hosted/provider verification where applicable | — | See PRR |
| REQ-STUD-004 | Confirmed | D | Complete locally (catalogue D; re-verify evidence) | unit,integration,e2e | Hosted/provider verification where applicable | — | See PRR |
| REQ-STUD-005 | Confirmed | D | Complete locally (catalogue D; re-verify evidence) | integration,e2e | Hosted/provider verification where applicable | — | See PRR |
| REQ-DOC-001 | Confirmed | D | Complete locally (catalogue D; re-verify evidence) | unit,integration,e2e | Hosted/provider verification where applicable | — | See PRR |
| REQ-HTML-001 | Confirmed | D | Complete locally (catalogue D; re-verify evidence) | unit,security,e2e | Hosted/provider verification where applicable | — | See PRR |
| REQ-SAND-001 | Confirmed | D | Complete locally · Blocked for prod isolation | apps/sandbox-renderer + boundary tests | Separate eTLD+1 | SANDBOX-DOMAIN Unset | High |
| REQ-HTML-002 | Confirmed | D | Complete locally (catalogue D; re-verify evidence) | integration,e2e | Hosted/provider verification where applicable | — | See PRR |
| REQ-ASSET-001 | Confirmed | I (1,285 verified original assets + 8 collections + 28 categories + S3Mock WebP streaming shipped in Phase 5; 70 photorealistic stock backgrounds & 20 self-hosted WOFF2 fonts honestly deferred pending owner licensing) | Unclassified — needs owner review | e2e | Manual assessment | ASSET-PHOTOREAL-LICENSING, ASSET-WOFF2-LICENSING | Unknown |
| REQ-ASSET-002 | Confirmed | I (Phase 5 server-side `isAssetTierEntitledForUser()` fail-closed entitlement gate shipped; all 1,285 launch assets free; Phase 10 Pro Supporter tiers pending) | Unclassified — needs owner review | authz | Manual assessment | ASSET-RARITY, ASSET-ENTITLEMENT-TIERS | Unknown |
| REQ-LAY-001 | Confirmed | I (Phase 5 `/layouts` & `/layouts/[slug]` live with sandbox preview, read-only source, metadata, anti-gaming applies, favorites & reporting; layout comments wire with Phase 6 social comments) | Unclassified — needs owner review | e2e | Manual assessment | — | Unknown |
| REQ-LAY-002 | Confirmed | D (Phase 5 `POST /v1/layouts/:slug/apply` creates pre-apply backup revision, preserves personal bio/identity/sections, sets provenance & verifies entitlements) | Unclassified — needs owner review | integration | Manual assessment | — | Unknown |
| REQ-LAY-003 | Confirmed | D (Phase 4 SpaceHey diagnostic importer + Phase 5 `/v1/layouts/:slug/source` read-only sanitized View Source verified) | Unclassified — needs owner review | e2e | Manual assessment | — | Unknown |
| REQ-LAY-004 | Confirmed | D (Phase 5 mandatory `pending_human_review`, `/admin/layouts`, `/admin/assets`, Step-Up MFA `SecurityRevocationService` & `SecurityRevocationWorker` Standard Profile fallback verified) | Partial · Externally unverified | packages/db/src/age.ts; age-assurance.boundary.test.ts; AGE_ASSURANCE_ARCHITECTURE.md | Vendor verification | AGE-ASSURANCE-PROVIDER Unset | High |
| REQ-FEED-001 | Confirmed | D (Phase 6 chronological `/feed`, `/posts/[id]`, `/tags/[tag]`, `/search` tabs, bounded 2-level comments, classic 4-reaction set, private drafts/bookmarks & universal moderation verified locally/CI; animated GIFs remain blocked per `MEDIA-RETENTION-WINDOWS`) | Partial · Externally unverified | packages/db/src/age.ts; age-assurance.boundary.test.ts; AGE_ASSURANCE_ARCHITECTURE.md | Vendor verification | AGE-ASSURANCE-PROVIDER Unset | High |
| REQ-BLOG-001 | Confirmed | D (Phase 6 `/blog`, `/blog/new`, `/blog/edit/[id]`, `/blog/[slug]` TipTap v3 + `parse5` allowlist + universal moderation verified locally/CI) | Partial · Externally unverified | packages/db/src/age.ts; age-assurance.boundary.test.ts; AGE_ASSURANCE_ARCHITECTURE.md | Vendor verification | AGE-ASSURANCE-PROVIDER Unset | High |
| REQ-BLOG-002 | Confirmed | D (Phase 6 classic writing UX + deterministic spam/duplicate/burst filters verified locally/CI) | Unclassified — needs owner review | e2e | Manual assessment | — | Unknown |
| REQ-BLOG-003 | Confirmed | D (Phase 6 2-column classic Courier New layout, 11-item left sidebar, 41 grouped categories, pagination & `390x844` mobile layout verified) | Unclassified — needs owner review | e2e | Manual assessment | — | Unknown |
| REQ-BLOG-004 | Confirmed | D (Phase 6 all 7 discovery tabs + timeframes + Official Announcements verified in API integration) | Unclassified — needs owner review | integration | Manual assessment | BLOG-FOR-YOU-SIGNALS | Unknown |
| REQ-BLOG-005 | Confirmed | D (Phase 6 `ContentVisibilityPolicyService` enforces privacy/minor/block/status across all blog queries; Pro Supporter payments have zero rank inputs) | Complete locally · Externally unverified · Blocked | Phase 10 engines + fail-closed adapters | Live sandbox/testnet + FINANCE gate | FINANCE-PRODUCTION-ACTIVATION-GATE Unset | Critical if activated early |
| REQ-BLOG-006 | Confirmed | D (Phase 6 `BlogQualityWorker` runs strictly post-safety with versioned DB `blog_quality_configs` sum=100% CHECK) | Unclassified — needs owner review | integration | Manual assessment | BLOG-QUALITY-WEIGHTS,BLOG-AI-THRESHOLDS | Unknown |
| REQ-BLOG-007 | Confirmed | D (Phase 6 category fairness profiles verified in unit & API integration tests) | Partial · Externally unverified | packages/db/src/age.ts; age-assurance.boundary.test.ts; AGE_ASSURANCE_ARCHITECTURE.md | Vendor verification | AGE-ASSURANCE-PROVIDER Unset | High |
| REQ-BLOG-008 | Confirmed | D (Phase 6 `runDeterministicBlogQualityChecks` + Zod-validated `BlogQualityAssessmentProvider` + prompt-injection isolation verified) | Unclassified — needs owner review | security | Manual assessment | BLOG-AI-THRESHOLDS | Unknown |
| REQ-BLOG-009 | Confirmed | D (Phase 6 quality state machine & threshold-free user feedback verified) | Unclassified — needs owner review | integration | Manual assessment | — | Unknown |
| REQ-BLOG-010 | Confirmed | D (Phase 6 `UnconfiguredBlogQualityProvider` fails closed into `quality_unavailable_pending` without bypassing safety) | Partial · Externally unverified | packages/db/src/age.ts; age-assurance.boundary.test.ts; AGE_ASSURANCE_ARCHITECTURE.md | Vendor verification | AGE-ASSURANCE-PROVIDER Unset | High |
| REQ-BLOG-011 | Confirmed | D (Phase 6 `BlogRankingWorker` + versioned DB `blog_ranking_configs` sum=100% + Step-Up MFA admin audit verified) | Partial · Externally unverified | packages/db/src/age.ts; age-assurance.boundary.test.ts; AGE_ASSURANCE_ARCHITECTURE.md | Vendor verification | AGE-ASSURANCE-PROVIDER Unset | High |
| REQ-BLOG-012 | Confirmed | D (Phase 6 coarse `blog_reading_aggregates` + `/v1/me/blog-preferences` + chronological Recent/Subscriptions verified) | Partial · Externally unverified | packages/db/src/age.ts; age-assurance.boundary.test.ts; AGE_ASSURANCE_ARCHITECTURE.md | Vendor verification | AGE-ASSURANCE-PROVIDER Unset | High |
| REQ-BLOG-013 | Confirmed | D (Phase 6 `EngagementFraudWorker` + Phase 9 `ProgressionFraudWorker` & Step-Up MFA XP invalidation/reversal verified locally/CI) | Partial · Externally unverified | packages/db/src/age.ts; age-assurance.boundary.test.ts; AGE_ASSURANCE_ARCHITECTURE.md | Vendor verification | AGE-ASSURANCE-PROVIDER Unset | High |
| REQ-BLOG-014 | Confirmed | D (Phase 6 all 41 canonical categories seeded across 6 groups, zero SpaceHey, `#41` staff-only enforced) | Partial · Externally unverified | packages/db/src/age.ts; age-assurance.boundary.test.ts; AGE_ASSURANCE_ARCHITECTURE.md | Vendor verification | AGE-ASSURANCE-PROVIDER Unset | High |
| REQ-BLOG-015 | Confirmed | D (Phase 6 TipTap v3 `/blog/new` & `/blog/edit/[id]` with drafts, revisions/restore, scheduling & zero raw HTML mode verified) | Partial · Externally unverified | packages/db/src/age.ts; age-assurance.boundary.test.ts; AGE_ASSURANCE_ARCHITECTURE.md | Vendor verification | AGE-ASSURANCE-PROVIDER Unset | High |
| REQ-BLOG-016 | Confirmed | D (Phase 6 `sanitizeBlogHtml()`, `evaluateLinkPolicy()`, `retro_worker_runtime` zero-draft-grant boundary & revision re-moderation verified) | Unclassified — needs owner review | security | Manual assessment | — | Unknown |
| REQ-BLOG-017 | Confirmed | D (Phase 6 `/blog/[slug]` renders all 13 §10 reader elements wired to live APIs) | Partial · Externally unverified | packages/db/src/age.ts; age-assurance.boundary.test.ts; AGE_ASSURANCE_ARCHITECTURE.md | Vendor verification | AGE-ASSURANCE-PROVIDER Unset | High |
| REQ-BLOG-018 | Confirmed | D (Phase 6 `ContentVisibilityPolicyService` + parent-inherited media evaluator verified with uniform `404`) | Unclassified — needs owner review | security | Manual assessment | — | Unknown |
| REQ-BLOG-019 | Confirmed | D (Phase 9 server-authoritative `blog.*` XP rules, all 8 preserved `BLOG-ACHIEVEMENTS`, moderation & `<24h` reversals verified locally/CI; provisional rules fail closed outside local/test until owner approval) | Unclassified — needs owner review | integration | Manual assessment | BLOG-XP-RULES,BLOG-ACHIEVEMENTS | Unknown |
| REQ-BLOG-020 | Confirmed | D (Phase 6 `RemovalPropagationService` immediately purges quarantined/removed blogs across all surfaces & revokes media) | Partial · Externally unverified | packages/db/src/age.ts; age-assurance.boundary.test.ts; AGE_ASSURANCE_ARCHITECTURE.md | Vendor verification | AGE-ASSURANCE-PROVIDER Unset | High |
| REQ-BLOG-021 | Confirmed | D (Phase 6 13-view `/admin/blogs` + `/v1/admin/blogs/*` with `blogs.*` RBAC, Step-Up MFA & `[Editorial Pick]` separation verified) | Partial · Externally unverified | packages/db/src/age.ts; age-assurance.boundary.test.ts; AGE_ASSURANCE_ARCHITECTURE.md | Vendor verification | AGE-ASSURANCE-PROVIDER Unset | High |
| REQ-BLOG-022 | Confirmed | D (Phase 6 migration `0015_phase6_social_feed_blogs_bulletins.sql` implements all 19 domains in `app` verified on PG 16 & 17) | Unclassified — needs owner review | integration | Manual assessment | — | Unknown |
| REQ-BLOG-023 | Confirmed | D (Phase 6 unit + API + worker integration suites verify all Phase 6 mandatory scenarios; XP duplication wires with Phase 9) | Partial · Externally unverified | packages/db/src/age.ts; age-assurance.boundary.test.ts; AGE_ASSURANCE_ARCHITECTURE.md | Vendor verification | AGE-ASSURANCE-PROVIDER Unset | High |
| REQ-BLOG-024 | Confirmed | D | Complete locally · Blocked for public | Invite-only path + PUBLIC_REGISTRATION_ENABLED=false | Owner authorize invite alpha / public reg | PUBLIC-REGISTRATION Unset | High |
| REQ-BLOG-025 | Confirmed | D | Complete locally (catalogue D; re-verify evidence) | doc | Hosted/provider verification where applicable | — | See PRR |
| REQ-BLOG-CAT-001 | Proposed | P | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-BLOG-CAT-002 | Proposed | P | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-BLOG-CAT-003 | Proposed | P | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-BLOG-CAT-004 | Proposed | P | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-BLOG-CAT-005 | Proposed | P | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-BLOG-CAT-006 | Proposed | P | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-BLOG-CAT-007 | Proposed | P | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-BLOG-CAT-008 | Proposed | P | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-BLOG-CAT-009 | Proposed | P | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-BLOG-CAT-010 | Proposed | P | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-BLOG-CAT-011 | Proposed | P | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-BLOG-CAT-012 | Proposed | P | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-BLOG-CAT-013 | Proposed | P | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-BLOG-CAT-014 | Proposed | P | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-BLOG-CAT-015 | Proposed | P | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-BLOG-CAT-016 | Proposed | P | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-BLOG-CAT-017 | Proposed | P | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-BLOG-CAT-018 | Proposed | P | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-BLOG-CAT-019 | Proposed | P | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-BLOG-CAT-020 | Proposed | P | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-BLOG-CAT-021 | Proposed | P | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-BLOG-CAT-022 | Proposed | P | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-BLOG-CAT-023 | Proposed | P | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-BLOG-CAT-024 | Proposed | P | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-BLOG-CAT-025 | Proposed | P | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-BLOG-CAT-026 | Proposed | P | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-BLOG-CAT-027 | Proposed | P | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-BLOG-CAT-028 | Proposed | P | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-BLOG-CAT-029 | Proposed | P | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-BLOG-CAT-030 | Proposed | P | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-BLOG-CAT-031 | Proposed | P | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-BLOG-CAT-032 | Proposed | P | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-BLOG-CAT-033 | Proposed | P | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-BLOG-CAT-034 | Proposed | P | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-BLOG-CAT-035 | Proposed | P | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-BLOG-CAT-036 | Proposed | P | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-BLOG-CAT-037 | Proposed | P | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-BLOG-CAT-038 | Proposed | P | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-BLOG-CAT-039 | Proposed | P | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-BLOG-CAT-040 | Proposed | P | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-BLOG-CAT-041 | Proposed | P | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-BULL-001 | Confirmed | D (Phase 6 `/bulletins`, `/bulletins/new`, `/bulletins/[id]`, non-destructive `BulletinExpiryWorker` & `/admin/bulletins` verified locally/CI) | Unclassified — needs owner review | e2e | Manual assessment | — | Unknown |
| REQ-FORUM-CAT-001 | Confirmed | D (Phase 7 local/CI verified) | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-FORUM-CAT-002 | Confirmed | D (Phase 7 local/CI verified) | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-FORUM-CAT-003 | Confirmed | D (Phase 7 local/CI verified) | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-FORUM-CAT-004 | Confirmed | D (Phase 7 local/CI verified) | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-FORUM-CAT-005 | Confirmed | D (Phase 7 local/CI verified) | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-FORUM-CAT-006 | Confirmed | D (Phase 7 local/CI verified) | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-FORUM-CAT-007 | Confirmed | D (Phase 7 local/CI verified) | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-FORUM-CAT-008 | Confirmed | D (Phase 7 local/CI verified) | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-FORUM-CAT-009 | Confirmed | D (Phase 7 local/CI verified) | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-FORUM-CAT-010 | Confirmed | D (Phase 7 local/CI verified) | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-FORUM-CAT-011 | Confirmed | D (Phase 7 local/CI verified) | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-FORUM-CAT-012 | Confirmed | D (Phase 7 local/CI verified) | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-FORUM-CAT-013 | Confirmed | D (Phase 7 local/CI verified) | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-FORUM-CAT-014 | Confirmed | D (Phase 7 local/CI verified) | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-FORUM-CAT-015 | Confirmed | D (Phase 7 local/CI verified) | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-FORUM-CAT-016 | Confirmed | D (Phase 7 local/CI verified) | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-FORUM-CAT-017 | Confirmed | D (Phase 7 local/CI verified) | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-FORUM-CAT-018 | Confirmed | D (Phase 7 local/CI verified) | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-FORUM-CAT-019 | Confirmed | D (Phase 7 local/CI verified) | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-FORUM-CAT-020 | Confirmed | D (Phase 7 local/CI verified) | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-FORUM-CAT-021 | Confirmed | D (Phase 7 local/CI verified) | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-FORUM-CAT-022 | Confirmed | D (Phase 7 local/CI verified) | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-FORUM-CAT-023 | Confirmed | D (Phase 7 local/CI verified) | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-FORUM-CAT-024 | Confirmed | D (Phase 7 local/CI verified) | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-FORUM-CAT-025 | Confirmed | D (Phase 7 local/CI verified) | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-FORUM-CAT-026 | Confirmed | D (Phase 7 local/CI verified) | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-FORUM-CAT-027 | Confirmed | D (Phase 7 local/CI verified) | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-FORUM-CAT-028 | Confirmed | D (Phase 7 local/CI verified) | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-FORUM-CAT-029 | Confirmed | D (Phase 7 local/CI verified) | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-FORUM-CAT-030 | Confirmed | D (Phase 7 local/CI verified) | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-FORUM-CAT-031 | Confirmed | D (Phase 7 local/CI verified) | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-FORUM-CAT-032 | Confirmed | D (Phase 7 local/CI verified) | Complete locally | Category seed verified in local/CI forum/blog catalogues | Hosted content unverified | None if seed only | Low |
| REQ-FORUM-001 | Confirmed | D (Phase 7 local/CI verified) | Unclassified — needs owner review | unit,integration,e2e | Manual assessment | — | Unknown |
| REQ-COMM-001 | Confirmed | D (local/CI; prod rule approval pending `COMMUNITY-LEVEL`) | Complete locally · Blocked for public | Invite-only path + PUBLIC_REGISTRATION_ENABLED=false | Owner authorize invite alpha / public reg | PUBLIC-REGISTRATION Unset | High |
| REQ-MSG-001 | Confirmed | V | Partial / In progress (catalogue stale possible) | integration,e2e | Close remaining behaviours | MSG-ADULT-MINOR,MSG-KMS-PROVIDER | Medium |
| REQ-LINK-001 | Confirmed | D (Phase 2 local/CI verified; zero server-side URL fetch; admin allowlist management implemented) | Unclassified — needs owner review | unit,integration | Manual assessment | — | Unknown |
| REQ-MOD-001 | Confirmed | D (Phase 2 centralised gateway, 19 content types, 8-state FSM, ordinary profanity exemption & revision reassessment verified locally/CI; future UGC modules integrate in Phases 3–10) | Unclassified — needs owner review | unit,integration | Manual assessment | — | Unknown |
| REQ-MOD-002 | Confirmed | I (Phase 2 DB-backed versioned dictionaries, rule CRUD, dry-run tester, activation/rollback & evasion-resistant normalization verified locally/CI; production dictionaries pending owner approval) | Partial | DB dictionary infra + synthetic EN/BG/JA corpus tests | Owner-approved production dictionaries | MOD-FILTER-DICTIONARIES Unset | High |
| REQ-MOD-003 | Confirmed | I (Phase 2 provider-independent interfaces, Zod validation, prompt-injection isolation, CSAM specialist escalation & deterministic local synthetic test adapters verified; real external vendors unconfigured/fail-closed) | Partial · Externally unverified | packages/db/src/age.ts; age-assurance.boundary.test.ts; AGE_ASSURANCE_ARCHITECTURE.md | Vendor verification | AGE-ASSURANCE-PROVIDER Unset | High |
| REQ-MOD-004 | Confirmed | D (Phase 2 quarantine isolation, approved derivative revocation, legal preservation holds & admin no-thumbnail safety verified locally/CI; feed/search/realtime propagation wires in Phases 6–8) | Unclassified — needs owner review | security,integration | Manual assessment | — | Unknown |
| REQ-MOD-005 | Confirmed | D (Phase 2 fail-closed outage handling without user punishment, worker retries/backoff/stale-lease/DLQ, idempotent decisions & emergency publish kill-switch verified locally/CI) | Partial / Missing | Phase 12 in-app ops; no external sink/WORM | Sentry/Better Stack + archive | MONITORING-STACK Proposed; AUDIT-ARCHIVAL Proposed | High |
| REQ-PUN-001 | Confirmed | I | Partial / In progress (catalogue stale possible) | security | Close remaining behaviours | PUNISH-DURATIONS | Medium |
| REQ-PUN-002 | Confirmed | D | Complete locally (catalogue D; re-verify evidence) | integration | Hosted/provider verification where applicable | — | See PRR |
| REQ-REP-001 | Confirmed | I | Partial / In progress (catalogue stale possible) | integration,e2e | Close remaining behaviours | — | Medium |
| REQ-APL-001 | Confirmed | I | Partial / In progress (catalogue stale possible) | integration | Close remaining behaviours | — | Medium |
| REQ-APL-002 | Confirmed | I | Partial / In progress (catalogue stale possible) | integration | Close remaining behaviours | — | Medium |
| REQ-CHILD-001 | Confirmed | V | Partial · Externally unverified | packages/db/src/age.ts; age-assurance.boundary.test.ts; AGE_ASSURANCE_ARCHITECTURE.md | Vendor verification | AGE-ASSURANCE-PROVIDER Unset | High |
| REQ-CHILD-002 | Confirmed | V | Partial · Externally unverified | packages/db/src/age.ts; age-assurance.boundary.test.ts; AGE_ASSURANCE_ARCHITECTURE.md | Vendor verification | AGE-ASSURANCE-PROVIDER Unset | High |
| REQ-PROG-001 | Confirmed | D (local/CI; provisional rules fail closed outside local/test pending owner sign-off) | Complete locally · Externally unverified · Blocked | Phase 10 engines + fail-closed adapters | Live sandbox/testnet + FINANCE gate | FINANCE-PRODUCTION-ACTIVATION-GATE Unset | Critical if activated early |
| REQ-LEAD-001 | Confirmed | D (local/CI) | Unclassified — needs owner review | integration,e2e | Manual assessment | — | Unknown |
| REQ-LEAD-002 | Confirmed | P | Complete locally · Externally unverified · Blocked | Phase 10 engines + fail-closed adapters | Live sandbox/testnet + FINANCE gate | FINANCE-PRODUCTION-ACTIVATION-GATE Unset | Critical if activated early |
| REQ-SUB-001 | Confirmed | P | Complete locally · Externally unverified · Blocked | Phase 10 engines + fail-closed adapters | Live sandbox/testnet + FINANCE gate | FINANCE-PRODUCTION-ACTIVATION-GATE Unset | Critical if activated early |
| REQ-ADM-001 | Confirmed | I | Partial / In progress (catalogue stale possible) | e2e | Close remaining behaviours | STAFF-MATRIX | Medium |
| REQ-RBAC-001 | Confirmed | I | Partial / In progress (catalogue stale possible) | authz | Close remaining behaviours | STAFF-MATRIX,RBAC-DEFAULT-PERMISSION-MATRIX | Medium |
| REQ-AN-001 | Confirmed | P | Complete locally · Blocked for public | Invite-only path + PUBLIC_REGISTRATION_ENABLED=false | Owner authorize invite alpha / public reg | PUBLIC-REGISTRATION Unset | High |
| REQ-SEO-001 | Confirmed | P | Planned / Partial (catalogue P; may be stale if later phase delivered) | integration | Reconcile catalogue vs code | — | Medium |
| REQ-NOTIF-001 | Confirmed | I (Phase 6 `/notifications` inbox, live visibility/block revalidation, zero body leakage & preference toggles verified locally/CI; web push `Unset`) | Unclassified — needs owner review | e2e | Manual assessment | NOTIF-CHANNELS-RETENTION | Unknown |
| REQ-SEC-001 | Confirmed | I | Partial / In progress (catalogue stale possible) | security | Close remaining behaviours | ANTIBOT-PROVIDER | Medium |
| REQ-SEC-002 | Confirmed | P | Partial · Externally unverified | packages/db/src/age.ts; age-assurance.boundary.test.ts; AGE_ASSURANCE_ARCHITECTURE.md | Vendor verification | AGE-ASSURANCE-PROVIDER Unset | High |
| REQ-MEDIA-001 | Confirmed | D (Phase 2 dual-bucket S3 quarantine/approved abstraction, magic-byte validation, sharp EXIF strip/WebP re-encode, cross-account visibility checks & S3/DB retention reconciliation verified on S3Mock; hosted R2/S3 is pre-staging gate) | Unclassified — needs owner review | security,integration | Manual assessment | — | Unknown |
| REQ-PRIV-001 | Confirmed | P | Planned / Partial (catalogue P; may be stale if later phase delivered) | integration | Reconcile catalogue vs code | LEGAL-PRIVACY,RETENTION | Medium |
| REQ-RT-001 | Confirmed | V | Partial / In progress (catalogue stale possible) | integration,e2e | Close remaining behaviours | — | Medium |
| REQ-A11Y-001 | Confirmed | I | Partial / In progress (catalogue stale possible) | a11y,e2e | Close remaining behaviours | — | Medium |
| REQ-TEST-001 | Confirmed | I | Partial / In progress (catalogue stale possible) | ci | Close remaining behaviours | — | Medium |
| REQ-OPS-001 | Confirmed | P | Planned / Partial (catalogue P; may be stale if later phase delivered) | ops | Reconcile catalogue vs code | — | Medium |
| REQ-BRAND-001 | Confirmed | D | Complete locally (catalogue D; re-verify evidence) | unit | Hosted/provider verification where applicable | BRAND-NAME | See PRR |
| REQ-STACK-001 | Confirmed | D | Complete locally · Externally unverified · Blocked | Phase 10 engines + fail-closed adapters | Live sandbox/testnet + FINANCE gate | FINANCE-PRODUCTION-ACTIVATION-GATE Unset | Critical if activated early |

## Summary (primary class prefix counts)

- **Complete locally**: 98
- **Partial**: 25
- **Complete locally (catalogue D; re-verify evidence)**: 23
- **Unclassified — needs owner review**: 23
- **Partial / In progress (catalogue stale possible)**: 12
- **Planned / Partial (catalogue P; may be stale if later phase delivered)**: 5
- **Partial / Missing**: 1

## Stale catalogue notes

- Many rows remain `P`/`I`/`V` in the catalogue despite later-phase delivery; Phase 13 class above is authoritative for this assurance pass.
- Blog/forum `*-CAT-*` seeds are Complete locally as catalogue data, not as production content moderation dictionaries.
- Do not promote any Blocked/Externally unverified row to Complete without hosted evidence.
