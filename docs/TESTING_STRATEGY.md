# Testing Strategy

## Stack

| Layer | Tool |
|---|---|
| Unit / integration | Vitest |
| API contract | Supertest / Nest testing + OpenAPI |
| E2E | Playwright |
| A11y | axe + Playwright |
| Load | k6 |
| Security | targeted suites + dependency scanning |

## Pyramid

1. Unit: parsers, link policy, XP calc, entitlement checks, normalisation  
2. Integration: DB + Redis + enforcement + moderation pipeline  
3. E2E: critical user journeys on web  
4. Load: auth, search, upload, realtime  
5. Manual: T&S tooling UX, legal review checklists  

## Mandatory safety scenarios (CI gates)

A feature is not complete until relevant cases pass:

1. Muted user cannot post via direct API  
2. Suspended user cannot use existing session  
3. Terminated user cannot access normal functionality  
4. Punishments expire correctly  
5. Admins can reverse wrongful punishments  
6. Appeals remain accessible under restriction  
7. Removed messages disappear from authorized views  
8. Removed images not retrievable via ordinary media URLs  
9. Quarantined content absent from search  
10. Quoted harmful content removed/redacted  
11. Profile CSS cannot hide report controls  
12. Profile code cannot access authentication data  
13. Malicious layout code cannot execute  
14. Unapproved links rejected  
15. Allowed domains cannot be impersonated via misleading URLs  
16. Unauthorized users cannot access private conversations  
17. Staff cannot access data outside permissions  
18. Passwords never appear in logs or admin UI  
19. AI moderation failure does not silently publish high-risk pending content  
20. Duplicate moderation events do not duplicate punishments  
21. XP cannot be assigned by the client  
22. Subscription webhooks cannot be forged  
23. Shared IP alone does not auto-terminate innocents  
24. Minor protective defaults applied; adult→minor gates enforced when policy set  

## Phase expectations

| Phase | Minimum tests |
|---|---|
| 1 | Auth flows, session revoke, RBAC deny, migrations |
| 2 | Enforcement matrix, quarantine URLs, filter dry-run |
| 3 | Privacy matrix, block/friend rules, report visibility |
| 4 | Parser allowlist, sandbox CSP, editor sync |
| 5 | Layout apply backup, compromise revoke |
| 6–8 | Visibility, realtime authz, redaction |
| 9–10 | XP idempotency, Stripe signature, leaderboard eligibility |
| 12 | Load + backup restore drill evidence |

## Environments

- Local: Docker dependencies  
- CI: ephemeral Postgres/Redis  
- Staging: production-like security headers and WAF monitor mode  

## Definition of done

Code + tests + docs/traceability update + no known open critical safety bugs for that surface.

## Phase 1 CI requirements (P0-12)

CI must exist **before** substantial auth implementation completes (milestone 1A first):

- Committed lockfile + frozen install  
- Typecheck, lint  
- Unit + integration tests  
- Database migration tests  
- Authorization tests  
- Dependency vulnerability scanning  
- Secret scanning  
- Production build verification  

### Additional Phase 1 acceptance tests

- Invalid authentication attempts  
- Expired sessions  
- Revoked sessions  
- Password reset token reuse rejected  
- Email verification token reuse rejected  
- CSRF protection on state-changing cookie auth  
- Account enumeration resistance  
- Unauthorized role assignment denied  
- Staff MFA enforcement  
- Owner bootstrap security (no public admin register)  
- Under-16 registration rejection  
- Protective minor account defaults  
- Trusted proxy IP handling  
- Sensitive information redaction from logs  

### Phase 5 Asset Library & Community Layouts verification suite

- Asset generator integrity & WCAG AA palette verification (`scripts/generate-phase5-assets.mjs` + `scripts/generate-asset-contact-sheet.mjs`: 1,200 unique SHA-256 hashes, 0 external URLs, 960 WebP objects synced to S3Mock)
- Database migration `0013` & least-privilege runtime role enforcement (`packages/db/src/foundation.integration.test.ts` on PG 16 & PG 17)
- Community Layouts & Asset Governance API integration tests (`apps/api/src/layouts/phase5-layouts.integration.test.ts`: paginated discovery, WebP streaming & immediate `404` on revoke, adult-only submission gate, impersonation rejection, personal-data redaction, mandatory `pending_human_review`, staff approval, One-Click Apply backup/merge/deduplication, atomic Step-Up MFA revocation fallback)
- Worker integration tests (`apps/worker/src/phase5-workers.integration.test.ts`: `PopularityMetricsWorker` 50/35/15 formula & `SecurityRevocationWorker` blast-radius propagation under `retro_worker_runtime`)
- Bounded local catalogue benchmarks (`scripts/benchmark-phase5-catalogue.mjs`)
- Headless Chromium E2E spec (`apps/web/e2e/phase5-assets-layouts.spec.ts`)

### Phase 6 Social Feed, Blogs, Bulletins & Governance verification suite

- Blog HTML sanitizer (`parse5` XSS/link/media allowlist), hashtag NFKC normalizer, and Blog Quality Engine unit tests (`packages/moderation/src/blogs/*.test.ts`: spam/duplicate/entropy/burst rejection, prompt-injection isolation, provider-outage fail-closed behavior, and fairness fixtures for short poetry, personal diaries, slang, and non-native writing)
- Database migration `0015` (32 new `app` tables -> 101 total, 41 blog categories seed, least-privilege role enforcement on PG 16 & PG 17)
- Social/Blogs/Bulletins/Notifications/Admin API integration tests (`apps/api/src/social/phase6-social.integration.test.ts`: posts/drafts/reactions/saved/2-level comments/hashtags/search, privacy+minor+block+parent-inherited media matrix, all 19 `REQ-BLOG-023` mandatory blog scenarios, bulletins+notifications live revalidation, and 13-view Blogs Admin RBAC + Step-Up MFA)
- Worker integration tests (`apps/worker/src/phase6-workers.integration.test.ts`: `BlogQualityWorker`, `ScheduledPublicationWorker` including `schedule_blocked_enforcement`, `BlogRankingWorker`, `EngagementFraudWorker`, `BulletinExpiryWorker`, and `retro_worker_runtime` permission-denied boundary on `post_drafts`/`blog_drafts`)
- Bounded local workstation benchmarks (`scripts/benchmark-phase6-social.mjs` — explicitly local workstation baselines only)
- Headless Chromium E2E spec (`apps/web/e2e/phase6-social-blogs-bulletins.spec.ts` desktop + `390x844` mobile, zero external requests, Courier New vs Verdana `.admin-shell` isolation)

### Phase 9 Trust, XP, Levels, Ranks, Achievements & Leaderboards verification suite

- Shared deterministic progression math unit tests (`packages/shared/src/progression.test.ts`: level curve, grandfathering, rarity bonuses, `<100` completion-rate suppression, deterministic tie-breakers)
- Database migration `0020` & least-privilege role enforcement (`packages/db/src/*.integration.test.ts` on PG 16 & PG 17: 21 migrations, 166 `app` tables, 0 `public` tables, append-only `xp_ledger` & `progression_admin_actions`)
- Progression API integration tests (`apps/api/src/progression/phase9-progression.integration.test.ts`: server-authoritative awards, idempotency, cooldown/daily caps, 48h pending hold release & void, moderation & `<24h` anti-churn reversals, zero-XP private messages/reports, 104 achievements + all 8 `BLOG-ACHIEVEMENTS` + hidden masking + `<100` honest rate + 64×64 PNG streaming + featured ownership/slot cap, host-controlled `/u/[username]` visibility/block checks, live `community.create` gate + non-deletion on level drop, 7 opt-in adult-only leaderboards + live block filtering, Admin RBAC/Step-Up MFA/anti-self-award/`±5000` cap/grandfathering/reconciliation, and `StudioAssetsService` achievement entitlement with fail-closed `pro_supporter`)
- Worker integration tests (`apps/worker/src/phase9-workers.integration.test.ts`: all 6 workers under `retro_worker_runtime`, permission-denied verification on `message_bodies`/`message_drafts`, shared-IP non-auto-punish)
- Bounded local workstation benchmarks (`scripts/benchmark-phase9-progression.mjs`)
- Headless Chromium E2E spec (`apps/web/e2e/phase9-trust-progression.spec.ts`: `/progression`, `/achievements`, `/achievements/[slug]`, `/leaderboards`, host-controlled `/u/[username]`, `/groups/new` checklist, and `/admin/progression` denial for non-staff)

Do not claim tests passed unless executed.
