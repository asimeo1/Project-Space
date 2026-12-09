# Decision Register

Track product/architecture decisions. **Proposed** values are not approved. Do not hardcode proposed values as final in production config without updating status to `Accepted`.

| ID | Topic | Status | Proposed default | Accepted value | Notes |
|---|---|---|---|---|---|
| BRAND-NAME | Platform name | Unset | — | | Central branding config only |
| BRAND-DOMAIN | Domain | Unset | — | | |
| BRAND-LOGO | Logo / visual identity | Unset | — | | |
| STACK-CORE | TS/Node Nest+Next monorepo | Accepted | NestJS + Next.js + PG + Redis | NestJS + Next.js + PG + Redis | Owner confirmed TypeScript/Node direction |
| HOST-PROVIDER | Hosting | Unset | — | | Choose before staging prod-like deploy |
| PAY-PROVIDER | Payments | Accepted | Stripe Billing | Stripe Billing | |
| PAY-PRICE | Subscription pricing | Unset | — | | |
| EMAIL-PROVIDER | Transactional email | Proposed | Postmark | | Alternative vendors require Decision Register update |
| STORAGE | Object storage (production) | Proposed | Cloudflare R2 | | Evaluate later; app must use S3-compatible abstraction |
| STORAGE-LOCALSTACK | Optional LocalStack for AWS emulation | Accepted | Optional only; never mandatory | Optional | Not required for local Compose |
| STORAGE-ABSTRACTION | Provider-independent S3 API client | Accepted | S3-compatible endpoint/creds/buckets | Accepted | S3Mock tests ≠ production certification |
| CDN-WAF | Edge security | Accepted | Cloudflare | Cloudflare | |
| XP-AMOUNTS | XP reward amounts | Unset | — | | Server config |
| XP-LEVELS | Level thresholds | Unset | — | | |
| XP-RANKS | Rank names | Unset | Classic-internet inspired TBD | | Need approval |
| COMMUNITY-LEVEL | Community create unlock | Proposed | Configurable level+trust | | Exact level unset |
| ACHIEVEMENTS | Achievement catalogue | Unset | — | | |
| ASSET-RARITY | Supporter rarity labels | Unset | — | | |
| PUNISH-DURATIONS | Mute/suspend durations | Unset | See PUNISHMENT_MATRIX provisional | | **Launch blocker** |
| PUNISH-ESCALATION | Escalation matrix | Unset | Provisional table only | | **Launch blocker** |
| FILTER-DICTS | Owner filter dictionaries | Unset | Infrastructure first | | Import later |
| MOD-VENDOR | Image moderation vendor | Unset | — | | |
| AI-MODEL | Secondary AI moderator | Unset | Structured output only | | |
| AGE-ASSURANCE-PROVIDER | Age assurance | Unset | DOB + server calc minimum | | May add vendor |
| MSG-ADULT-MINOR | Adult↔minor messaging policy | Unset | No unsolicited adult→minor DM | | **Launch blocker for Phase 8** |
| SHOWCASE-ELIG | Public promo eligibility | Proposed | Consenting adults only | | |
| NEW-MEMBER-WINDOW | New member eligibility window | Proposed | 7 days | | Admin configurable |
| NEW-MEMBER-ROTATION | Rotation interval | Unset | — | | Admin configurable |
| SUB-ASSET-EXPIRY | Exclusive assets after sub ends | Proposed | Keep applied; block new exclusive applies | | |
| RETENTION | Data retention schedules | Unset | — | | Legal |
| LEGAL-REPORT | Authority reporting SOP | Unset | — | | Legal |
| LEGAL-TOS | Terms of service | Unset | — | | Legal |
| LEGAL-PRIVACY | Privacy policy | Unset | — | | Must disclose server-side moderation |
| LEGAL-STANDARDS | Community standards | Unset | — | | |
| STAFF-MATRIX | Final staff permission matrix | Proposed | See ADMIN_PERMISSIONS | | Refine before invites |
| INFRA-BUDGET | Infrastructure budget | Unset | See ARCHITECTURE cost bands | | |
| SECURITY-HARDENING | Extra security emphasis | Accepted | Server-authoritative TS/Node; sandbox UGC; staff MFA; EnforcementGuard all writes | Accepted | Owner request 2026-12-09 |


| AUTH-SESSION-MODEL | Browser session architecture | Accepted | Opaque server-managed sessions | Opaque server-managed sessions | No browser JWT/refresh in Phase 1 |
| SANDBOX-DOMAIN | Sandbox on separate registrable domain | Proposed | Separate eTLD+1 from auth app | | P0-06 |
| PUNISH-PRECEDENCE | Punishment precedence model | Accepted | Terminate>Suspend>Emergency>Mute>Warn>Normal | Accepted | Overlaps + independent reversal |
| ADMIN-DENY-DEFAULT | Deny-by-default granular permissions | Accepted | Permission keys + bundles | Accepted | P0-04 |
| MOD-FAIL-CLOSED | Mandatory moderation fail-closed | Accepted | Pending/quarantine on provider failure | Accepted | P0-07 |
| CHILD-DEFAULTS-PROPOSED | Minor protective defaults table | Proposed | No showcase/index/unsolicited adult DM/etc. | | Not final law |


| AUTH-COOKIE-HOST-ONLY | Host-only auth cookies / no shared Domain | Accepted | Host-only + __Host- in secure contexts; same-origin /api preferred | Accepted | No default Cookie Domain=.example.com |
| AUTH-TOKEN-HASH | Session token storage | Accepted | ≥256-bit random; store hash only; separate DB id | Accepted | Mandatory hashing |
| PUBLIC-REGISTRATION | Public registration enablement | Unset | Disabled everywhere by default (`PUBLIC_REGISTRATION_ENABLED=false`); rejected in both `staging` and `production` config; isolated local/test opt-in only until age-assurance/legal/defaults approved | | Synthetic accounts & isolated local registration tests OK for local/CI only |
| LOCAL-DEV-HOSTNAMES | Dev hostnames for cookie isolation | Accepted | app.project-space.local + sandbox.project-space.local | Accepted | Ports alone insufficient |


| LOCAL-OBJECT-STORE | Local S3-compatible service | Accepted | adobe/s3mock:3.12.0 for local | adobe/s3mock:3.12.0 | Owner accepted for local; MinIO not currently necessary; revisit if needed |
| PHASE0-APPROVAL | Phase 0 architecture approval | Accepted | Approved 2026-12-09 | Approved | Phase 1A authorized only |
| BLOG-QUALITY-WEIGHTS | Blog Quality Engine signal weights | Proposed | Substance 25%, Coherence 15%, Originality 15%, Category relevance 10%, Title consistency 10%, Content value 15%, Spam-free 10% (sum 100%) | | Configurable defaults; not immutable production thresholds |
| BLOG-RANKING-WEIGHTS | Blog organic ranking signal weights | Proposed | Content quality 35%, Genuine engagement 25%, Reading satisfaction 15%, Recency 10%, Author reliability 10%, New author discovery 5% (sum 100%) | | Versioned, auditable; Pro Supporter payments must not boost organic rank |
| BLOG-AI-THRESHOLDS | Blog Quality Engine AI cutoffs & outage fallback policy | Unset | Deterministic-first; structured signals/confidence/reasons; unassessed excluded from quality-ranked discovery | | Never expose internal anti-abuse thresholds to users |
| BLOG-CATEGORIES-CATALOGUE | Initial 41 blog categories across 6 groups | Proposed | 41 categories in `BLOGS_SPECIFICATION.md` §8; #41 Official Announcements staff-restricted; no SpaceHey category | | Centrally managed and admin-configurable |
| BLOG-ACHIEVEMENTS | Blog achievement thresholds and rewards | Proposed | 8 proposed titles (First Chapter, Storyteller, The Writer, Reader's Favourite, Conversation Starter, The Archivist, Rising Author, Featured Writer) | | Exact thresholds and rewards Unset |
| BLOG-XP-RULES | Eligible blog XP awards & anti-farm caps | Unset | Legitimate eligible activity only; never publication count alone; audited reversal | | Server-authoritative (Phase 9) |
| BLOG-FOR-YOU-SIGNALS | Personalised `For You` blog recommendation weights | Unset | Separate from global Top Entries; user recommendation controls + chronological alternatives | | Privacy-conscious signals only |
| TOKEN-DIGEST-FORMAT | Canonical stored token digest format | Accepted | 64-char lowercase hex SHA-256 (`^[0-9a-f]{64}$`) | 64-char lowercase hex SHA-256 | Enforced via PostgreSQL CHECK constraints & `crypto-format.ts` (P1B-06) |
| CI-SECURITY-GATES | Mandatory CI secret scan & dependency audit baseline | Accepted | Pinned Gitleaks v8.28.0 (SHA-256) + expiring advisory baseline + SHA-pinned Actions | Accepted | Fails closed on leaks, expired exceptions, or unapproved high/critical (P1B-10) |
| AUTH-PASSWORD-POLICY | Password length, composition & Argon2id profile | Proposed | Min 15 Unicode codepoints (new credentials; existing shorter hashes remain verifiable), max 128 chars / 1024 bytes (no silent truncation, no mandatory symbols/numbers/uppercase, no routine rotation, password-manager compatible); Argon2id `m=65536 KiB`, `t=3`, `p=1`, `maxConcurrency=4`, verify caps `m<=131072 KiB, t<=6, p<=4` | | Benchmarked on Node 22.14.0 (`137.2ms` mean); Argon2id default remains subject to realistic Linux deployment benchmarks; awaiting owner confirmation |
| AUTH-USERNAME-POLICY | Username character, length & anti-confusable rules | Proposed | `3`–`32` strict ASCII `[a-zA-Z0-9_]`, alphanumeric start/end, no `__`, pre/post-NFKC check, reserved & staff impersonation blocklist; Unicode supported in separate `display_name` | | Eliminates Unicode homoglyph username impersonation; awaiting owner confirmation |
| AUTH-LOGIN-IDENTIFIER | Login identifier policy | Proposed | Support both username and email in single `identifier` field (`@` disambiguates) with uniform errors & dummy Argon2id timing equalization | | Awaiting owner confirmation |
| AUTH-SESSION-DURATIONS | Session idle and absolute expiration durations | Proposed | Standard: `7 days` idle / `30 days` absolute; `restricted_appeals`: `2h` idle / `24h` absolute | | Configurable via env; authoritative PG validation; awaiting owner confirmation |
| AUTH-REMEMBER-ME | Separate remember-me toggle behaviour | Proposed | No separate remember-me toggle initially (single `7d/30d` policy) | | Awaiting owner confirmation |
| AUTH-EMAIL-VERIFICATION-POLICY | Email verification requirement before activation | Proposed | Mandatory before normal account activation (`pending_verification` -> `active`) | | Verified via POST-only anti-scanner confirmation; awaiting owner confirmation |
| ANTIBOT-PROVIDER | Anti-bot verification vendor | Unset | Provider-independent `AntiBotProvider`; Cloudflare Turnstile recommended candidate | | Unresolved until explicitly approved; local test stub hard-blocked outside `APP_ENV=local` |
| AUTH-ACCOUNT-ELIGIBILITY | Login & session rules for restricted/suspended/terminated accounts | Proposed | Suspended: restricted appeal access only (when implemented); Terminated: no ordinary platform access; `deleted` blocked | | Aligns with `PUNISH-PRECEDENCE`; awaiting owner confirmation |
| AUTH-TELEMETRY-RETENTION | Retention for auth security events and session records | Unset | Proposed `security_events` `365 days`; expired/revoked `sessions` `30 days`; minimal `device_summary` only (no fingerprinting) | | Provisional pending privacy and legal review (`RETENTION`) |
| AUTH-RATE-LIMITS | Rate-limit thresholds and cooldowns across 9 auth controls | Proposed | Starting thresholds (configurable): register `10/hr` IP; login `30/hr` IP & `10/15m` identifier; failed passwords `8/15m` identifier; recovery `5/hr` IP & `3/hr` identifier; email verify resend `20/hr` IP; verification token submits `20/hr` IP; session creation `30/hr` IP; sensitive changes `5/hr` account; global `600/min` | | Configurable starting thresholds subject to tuning; HMAC-keyed pseudonymised Redis keys; fail-closed (`503`) on outage; awaiting owner confirmation |
| AUTH-STEP-UP-WINDOW | Recent-authentication requirement for sensitive changes | Proposed | `15 minutes` (`900s`) recent authentication window + current password for sensitive changes | | Configurable via `SESSION_STEP_UP_WINDOW_SECONDS`; awaiting owner confirmation |
| AUTH-UI-FINAL-DESIGN | Final retro visual polish & branding on auth pages | Proposed | `80%` classic ~2005 social chrome / `20%` modern refinement per `DESIGN_SYSTEM.md`; brand strings via `@retro-social/branding` | | Final brand name/logo pending `BRAND-*`; awaiting owner confirmation |
| STAFF-SESSION-DURATIONS | Stricter staff-tier session idle, absolute, and step-up durations | Proposed | Staff idle `30 minutes` (`1800s`), staff absolute `8 hours` (`28800s`), staff MFA step-up window `10 minutes` (`600s`); MFA challenge `5 minutes` (`300s`), max `5` attempts, TOTP window `±1` step (`30s`), `10` single-use recovery codes | | Configurable via env; strictly shorter than standard `7d/30d` user sessions; awaiting owner approval |
| MFA-KMS-PROVIDER | Production KMS & key-management provider for TOTP secret encryption | Unset | Isolated `LocalVersionedMfaKeyProvider` (AES-256-GCM + versioned key ring + AAD) permitted strictly when `APP_ENV=local`; `UnconfiguredKmsMfaKeyProvider` fails closed (`503`) in `staging`/`production` | | Production KMS vendor, HSM/envelope policy & rotation cadence require explicit owner approval |
| RBAC-DEFAULT-PERMISSION-MATRIX | Conservative proposed default permission bundles across 10 master-spec roles | Proposed | 10 roles (`owner`, `super_admin`, `admin`, `trust_safety_lead`, `moderator`, `support_agent`, `business_analyst`, `content_manager`, `official_creator`, `user`), 41 explicit granular permissions (zero wildcards), ordinary staff denied role-assignment/grant-management/unrestricted investigation scopes; case-based `investigation_access_grants` mandatory even for `owner` | | Tracked alongside `STAFF-MATRIX`; awaiting owner confirmation before production admin launch |
| SAFETY-EVIDENCE-RETENTION | Moderation evidence retention windows & legal reporting SOP | Unset | Proposed bounded local defaults `1..90` days (default `30` days; permanent retention by default strictly prohibited); legal hold preservation + local `RetentionPurgeWorker` implemented; `RETENTION_PURGE_ENABLED` hard-blocked outside `APP_ENV=local` | | Final retention periods & authority reporting procedures subject to legal/policy review (`RETENTION`, `LEGAL-REPORT`) |
| ABUSE-SIGNAL-RETENTION | Account abuse & evasion signal retention and escalation policy | Unset | Proposed bounded retention `1..90` days; legal hold preservation + local `RetentionPurgeWorker` implemented; explicit prohibition on shared-IP-only auto-bans and invasive browser fingerprinting | | Pending owner policy approval before automated evasion workflows |
| OUTBOX-KMS-PROVIDER | Production KMS & key-rotation policy for transactional outbox email encryption | Unset | Separated v2 AES-256-GCM key ring (`OUTBOX_ENCRYPTION_KEYS` + `OUTBOX_ACTIVE_KEY_VERSION`, distinct from `SESSION_SECRET` and `MFA_ENCRYPTION_KEYS`); `local_key_ring` hard-blocked outside `APP_ENV=local`; `kms_unconfigured` fails closed in staging/production | | Tracked in `PRODUCTION_READINESS_REGISTER.md` #13; production KMS vendor & rotation cadence require explicit owner approval |
| MOD-AI-PROVIDER | Production secondary AI moderation vendor, model versions & DPA | Unset | Provider-independent `SecondaryAiModerationProvider` interface + strict Zod response validation + prompt-injection envelope implemented; `synthetic_local_adapter` hard-blocked outside `APP_ENV=local`; `unconfigured_fail_closed` default in staging/production | | Do not activate paid AI services without owner approval; suspected CSAM bypasses general-purpose AI completely |
| MOD-OCR-IMAGE-MALWARE | Production OCR, image classifier, CSAM specialist hash-matching & malware-scanning vendors | Unset | Provider-independent interfaces (`OcrProvider`, `ImageModerationProvider`, `MalwareScanProvider`) + local synthetic test adapters implemented; fail closed when unconfigured | | Requires vendor selection, specialist CSAM reporting integration (`LEGAL-REPORT`), and privacy review |
| MOD-FILTER-DICTIONARIES | Production text-filter dictionary content & review governance | Unset | DB-backed versioned dictionary lifecycle (`draft`/`active`/`archived`/`rolled_back`), interactive dry-run tester, step-up MFA activation/rollback & ordinary-profanity protection CHECK implemented; local synthetic baseline used only when `APP_ENV=local` | | Never activate unapproved production dictionaries; ordinary profanity (`shit`, `fuck`, `bitch`) must remain non-punishable without targeting abuse |
| MEDIA-RETENTION-WINDOWS | Production quarantine & rejected media retention windows and complex-format (GIF/SVG/animated WebP) security policy | Unset | Configurable local default (`30` days), legal preservation holds (`legal_hold = true` never purged), S3/DB deletion reconciliation implemented; SVG/GIF/animated WebP conservatively rejected until security policies are approved | | Final retention windows subject to legal/privacy review (`RETENTION`, `SAFETY-EVIDENCE-RETENTION`) |
| PROFILE-TOP-FRIENDS-LIMIT | Maximum featured Top Friends slots on standard profiles | Proposed | `8` slots (`position 1..8`) | | Classic 8-slot Top Friends grid implemented in Phase 3 (`app.featured_friends`); configurable pending owner confirmation |
| PROFILE-DEFAULT-VISIBILITY | Default profile visibility and directory discovery for newly created accounts | Proposed | Fail-closed protective defaults (`friends_only`, `discoverable_in_browse = false`, `discoverable_in_search = false`, `show_online_status = false`, `show_last_online = false`, `show_view_counter = false`, `friend_request_policy = 'everyone'` for adults / restricted for minors); verified adults may opt into `'public'` | | Protects minors and privacy by default (`CHILD-DEFAULTS-PROPOSED`); awaiting owner confirmation |
| PROFILE-ADULT-MINOR-FRIENDS | Adult↔minor friend request policy | Proposed | Fail-closed: block unsolicited adult→minor friend requests (`403 FRIEND_REQUEST_MINOR_PROTECTED`) | | Enforced server-side in `ProfileVisibilityPolicyService` + `SocialGraphService` pending final owner/legal policy (`MSG-ADULT-MINOR`) |
| PROFILE-NEW-MEMBER-COMPLETION | Criteria defining a completed profile eligible for New Members homepage showcase | Proposed | Active verified adult account (`allowAdultCapabilities = true`), `profile_visibility = 'public'`, `discoverable_in_browse = true`, `allow_public_showcase = true`, approved non-default avatar, approved non-empty bio, and at least one approved profile field/section (`profile_completed_at IS NOT NULL`) within configurable `NEW-MEMBER-WINDOW` (default 7 days) | | Aligns with `REQ-LAND-008`, `SHOWCASE-ELIG`, and `NEW-MEMBER-WINDOW`; never fabricates placeholder members |

## Change log

| Date | Change |
|---|---|
| 2026-12-10 | Phase 2 Closure (`v0.3.0-universal-moderation`, `main` commit `292818cf`, CI `48375442804`) + Phase 3 (Public Platform & Standard Profiles): added `PROFILE-TOP-FRIENDS-LIMIT`, `PROFILE-DEFAULT-VISIBILITY`, `PROFILE-ADULT-MINOR-FRIENDS`, and `PROFILE-NEW-MEMBER-COMPLETION` (`Proposed`); implemented forward migration `0010_phase3_profiles_and_social.sql` (local/CI only; hosted Supabase untouched; 11 migrations, 53 `app` tables), NestJS profile/social/discovery/report modules wired into Phase 2 moderation/media quarantine, worker profile revision/media promotion, and classic ~2005 retro public web UI (`/` 6-section homepage, `/u/[username]`, `/profile/edit`, `/friends`, `/favorites`, `/browse`, `/search`, `/about`, and honest future-phase destination pages). |
| 2026-12-10 | Phase 2 (Universal Safety & Moderation Infrastructure): added `MOD-AI-PROVIDER`, `MOD-OCR-IMAGE-MALWARE`, `MOD-FILTER-DICTIONARIES`, and `MEDIA-RETENTION-WINDOWS` (`Unset`); implemented forward migration `0009_phase2_universal_moderation.sql` (local/CI only; hosted Supabase untouched; 10 migrations, 44 `app` tables), `@retro-social/moderation`, API gateway/media/admin endpoints, least-privilege worker moderation & media retention reconciliation, and `/admin/moderation*` portal. |
| 2026-12-10 | Phase 1G (Final Foundation Security Audit & Foundation Closure): added `OUTBOX-KMS-PROVIDER` (`Unset`), updated `SAFETY-EVIDENCE-RETENTION`/`ABUSE-SIGNAL-RETENTION` to record local legal-hold-preserving `RetentionPurgeWorker` (`0008_phase1g_retention_purge_and_grants.sql`, local/CI only; hosted Supabase untouched), authored `docs/PRODUCTION_READINESS_REGISTER.md` (27 classified pre-production gates), reconciled `REQUIREMENTS_CATALOGUE.md` and `REQUIREMENTS_TRACEABILITY.md` to eliminate overstated claims (e.g., DB append-only vs tamper-proof audit, at-least-once email delivery), and preserved all `Unset`/`Proposed` owner decisions without inventing finals. |
| 2026-12-09 | Phase 1D Closure + Phase 1E & 1F (Account Safety Infrastructure & Administration Foundation): merged Phase 1D into `main` (`9429d13d837e4a5dab4fd7d2d2d9661a766a0630`, CI `48328295166`); implemented local forward migration `0007_phase1e_account_safety.sql` (hosted Supabase untouched); recorded `SAFETY-EVIDENCE-RETENTION` and `ABUSE-SIGNAL-RETENTION` as `Unset`, and preserved `PUNISH-DURATIONS`, `PUNISH-ESCALATION`, `MSG-ADULT-MINOR`, `AGE-ASSURANCE-PROVIDER`, `RETENTION`, and `LEGAL-REPORT` as configurable proposed/unset items pending owner approval. |
| 2026-12-09 | Phase 1D (RBAC, Secure CLI Owner Bootstrap & Mandatory Staff MFA): recorded `STAFF-SESSION-DURATIONS`, `MFA-KMS-PROVIDER`, and `RBAC-DEFAULT-PERMISSION-MATRIX` as `Proposed`/`Unset` requiring owner approval; local forward migration `0006_phase1d_rbac_mfa.sql` applied locally/CI only (hosted Supabase untouched). |
| 2026-12-09 | Phase 1C Closure & Merge: merged `phase-1c-authentication` into `main` (`16112388039ea1252e33bfea10e91f0203a5d822`, CI `48313309644` green) after resolving final self-review defects (browser URL token scrubbing + worker crash-recovery processing lease). |
| 2026-12-09 | Phase 1C Stage 1C.2: implemented registration, login, centralised account eligibility, persistent PostgreSQL sessions (`0004_phase1c2_auth_sessions.sql` local-only), and HTTP security enforcement using the provisional local defaults; hardened `PUBLIC-REGISTRATION` gate to reject `true` in both `staging` and `production`. All `Proposed` / `Unset` working defaults, provider selections, retention schedules, and production resource limits remain unconfirmed pending owner approval. |
| 2026-12-09 | Phase 1C Stage 1C.1 Revision 1 (Targeted Security Hardening): updated `AUTH-PASSWORD-POLICY` proposed default to `15` chars min (subject to Linux Argon2id benchmarks), clarified configurable starting rate-limit thresholds, preserved all proposed product/vendor/retention items as `Proposed`/`Unset` pending owner confirmation |
| 2026-12-09 | Phase 1C Stage 1C.1: recorded all 12 new `AUTH-*` / `ANTIBOT-PROVIDER` Proposed/Unset decisions with technical defaults alongside existing `EMAIL-PROVIDER`, `AGE-ASSURANCE-PROVIDER`, and `PUBLIC-REGISTRATION` |
| 2026-12-09 | Register created; STACK-CORE, PAY-PROVIDER, CDN-WAF, SECURITY-HARDENING accepted |
| 2026-12-09 | Phase 1A complete locally; LOCAL-OBJECT-STORE=s3mock; Phase 1B paused |
| 2026-12-09 | Phase 1A final verification: security overrides; STORAGE-ABSTRACTION / STORAGE-LOCALSTACK; S3Mock owner-accepted; Blogs addendum gap noted |
| 2026-12-09 | Phase 1A closed; Phase 1B authorised; DEPENDENCY_SECURITY_REMEDIATION_REGISTER gates; BLOGS_SPECIFICATION awaiting owner addendum |
| 2026-12-09 | Phase 1B docs completion: incorporated complete 16-section Blogs specification; added BLOG-* Proposed/Unset entries |
| 2026-12-09 | Phase 1B Revision 1 (audit corrections P1B-01..P1B-11): accepted TOKEN-DIGEST-FORMAT and CI-SECURITY-GATES; preserved all Unset/Proposed product & child-safety gates |
| 2026-12-09 | Phase 0 approved; Phase 1A authorized; AUTH-COOKIE-HOST-ONLY, AUTH-TOKEN-HASH, LOCAL-DEV-HOSTNAMES accepted; PUBLIC-REGISTRATION unset |
| 2026-12-09 | Phase 0 audit revision-1: AUTH-SESSION-MODEL, PUNISH-PRECEDENCE, ADMIN-DENY-DEFAULT, MOD-FAIL-CLOSED accepted; CHILD-DEFAULTS-PROPOSED recorded |
