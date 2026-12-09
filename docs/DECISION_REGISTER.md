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
| PUBLIC-REGISTRATION | Public registration enablement | Unset | Disabled until age-assurance/legal/defaults approved | | Synthetic accounts OK for local/restricted testing |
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
| AUTH-PASSWORD-POLICY | Password length, composition & Argon2id profile | Proposed | Min 12 chars, max 128 chars / 1024 bytes (no truncation, no composition rules, no routine rotation); Argon2id `m=65536 KiB`, `t=3`, `p=1`, `maxConcurrency=4` | | Benchmarked on Node 22.14.0 (`137.2ms` mean); configurable via env |
| AUTH-USERNAME-POLICY | Username character, length & anti-confusable rules | Proposed | `3`–`32` strict ASCII `[a-zA-Z0-9_]`, alphanumeric start/end, no `__`, pre/post-NFKC check, reserved & staff impersonation blocklist; Unicode allowed in separate `display_name` | | Eliminates Unicode homoglyph username impersonation |
| AUTH-LOGIN-IDENTIFIER | Login identifier policy | Proposed | Support both username and email in single `identifier` field (`@` disambiguates) with uniform errors & dummy Argon2id timing equalization | | Evaluate enumeration tradeoff vs username-only |
| AUTH-SESSION-DURATIONS | Session idle and absolute expiration durations | Proposed | Standard: `7d` idle / `30d` absolute; `restricted_appeals`: `2h` idle / `24h` absolute | | Configurable via env; authoritative PG validation |
| AUTH-REMEMBER-ME | Separate remember-me toggle behaviour | Proposed | Omit separate remember-me toggle in Phase 1C (single `7d/30d` policy) | | Optional `24h` vs `30d` split if owner prefers |
| AUTH-EMAIL-VERIFICATION-POLICY | Email verification requirement before activation | Proposed | Require verified email to transition `pending_verification` -> `active` and unlock standard social surfaces | | Verified via POST-only anti-scanner confirmation |
| ANTIBOT-PROVIDER | Anti-bot verification vendor | Unset | Provider-independent `AntiBotProvider`; Cloudflare Turnstile recommended candidate | | Local test stub strictly blocked outside `APP_ENV=local` |
| AUTH-ACCOUNT-ELIGIBILITY | Login & session rules for restricted/suspended/terminated accounts | Proposed | Block `standard` sessions for `suspended`/`terminated`/`deleted`; define `restricted_appeals` scope for future appeals without ordinary access | | Aligns with `PUNISH-PRECEDENCE` |
| AUTH-TELEMETRY-RETENTION | Retention for auth security events and session records | Unset | `security_events` `365d`; expired/revoked `sessions` `30d`; minimal `device_summary` only (no fingerprinting) | | Coordinate with `RETENTION` legal schedule |
| AUTH-RATE-LIMITS | Rate-limit thresholds and cooldowns across 9 auth controls | Proposed | Per-IP/hr: register `10`, login `30`, forgot `5`, resend `20`, token submit `20`, session create `30`; per-identifier: login `10/15m`, failed-pw `8/15m`, forgot `3/hr`; sensitive change `5/hr`; global `600/min` | | Fail-closed (`503`) on Redis outage; no IP-only permanent bans |
| AUTH-STEP-UP-WINDOW | Recent-authentication requirement for sensitive changes | Proposed | Current password and/or auth within `15 minutes` (`900s`) for password change, email change, and logout-all | | Configurable via `SESSION_STEP_UP_WINDOW_SECONDS` |
| AUTH-UI-FINAL-DESIGN | Final retro visual polish & branding on auth pages | Proposed | ~80% classic ~2005 social chrome / ~20% modern refinement per `DESIGN_SYSTEM.md`; brand strings via `@retro-social/branding` | | Final brand name/logo pending `BRAND-*` |

## Change log

| Date | Change |
|---|---|
| 2026-12-09 | Phase 1C Stage 1C.1: recorded all 12 new `AUTH-*` / `ANTIBOT-PROVIDER` Proposed/Unset decisions with technical defaults alongside existing `EMAIL-PROVIDER`, `AGE-ASSURANCE-PROVIDER`, and `PUBLIC-REGISTRATION` |
| 2026-12-09 | Register created; STACK-CORE, PAY-PROVIDER, CDN-WAF, SECURITY-HARDENING accepted |
| 2026-12-09 | Phase 1A complete locally; LOCAL-OBJECT-STORE=s3mock; Phase 1B paused |
| 2026-12-09 | Phase 1A final verification: security overrides; STORAGE-ABSTRACTION / STORAGE-LOCALSTACK; S3Mock owner-accepted; Blogs addendum gap noted |
| 2026-12-09 | Phase 1A closed; Phase 1B authorised; DEPENDENCY_SECURITY_REMEDIATION_REGISTER gates; BLOGS_SPECIFICATION awaiting owner addendum |
| 2026-12-09 | Phase 1B docs completion: incorporated complete 16-section Blogs specification; added BLOG-* Proposed/Unset entries |
| 2026-12-09 | Phase 1B Revision 1 (audit corrections P1B-01..P1B-11): accepted TOKEN-DIGEST-FORMAT and CI-SECURITY-GATES; preserved all Unset/Proposed product & child-safety gates |
| 2026-12-09 | Phase 0 approved; Phase 1A authorized; AUTH-COOKIE-HOST-ONLY, AUTH-TOKEN-HASH, LOCAL-DEV-HOSTNAMES accepted; PUBLIC-REGISTRATION unset |
| 2026-12-09 | Phase 0 audit revision-1: AUTH-SESSION-MODEL, PUNISH-PRECEDENCE, ADMIN-DENY-DEFAULT, MOD-FAIL-CLOSED accepted; CHILD-DEFAULTS-PROPOSED recorded |
