# Algorithm Registry

**Project:** Project Space · **Baseline:** `v0.14.0-production-infrastructure` (`1d54e57`), docs tip `ced9f33` · **Branch:** `phase-13-final-platform-assurance`
**Purpose:** a stable-ID inventory of the algorithms whose failure would be security-, safety-, money-, privacy- or integrity-relevant, each pointing to the **real implementation path**. Companion: [`ALGORITHM_ASSURANCE_REPORT.md`](ALGORITHM_ASSURANCE_REPORT.md).

> ## Honesty rules
>
> - **This registry lists what exists.** It does not invent ML models, scoring systems, or vendor behaviour. Where an algorithm is a deterministic rule, it is labelled deterministic.
> - **Provisional ≠ Accepted.** XP amounts, level curve, rank names, blog-quality weights/thresholds, ranking weights, Pro price, punishment durations and similar values are **provisional** (see `docs/DECISION_REGISTER.md`). Nothing here promotes them.
> - Paths are repository-relative and were checked to exist at the baseline above. Symbols are named where they were confirmed by search; if a symbol is renamed later, the **path** is the authority.
> - A "Class" of `Safety`, `Money`, `Security`, `Privacy` or `Integrity` indicates why the algorithm is critical, not that it is formally verified.
> - Version identifiers quoted (e.g. `p10-ver-engine-v2`, `phase12-log-redaction-v1`) are those present in code.

## Field definitions

| Field | Meaning |
|---|---|
| **ID** | `ALG-<AREA>-NNN`, never reused |
| **Class** | Why it is critical |
| **Determinism** | `Deterministic` (pure function of inputs + versioned config), `Stateful` (depends on DB/Redis state), `External` (depends on a provider) |
| **Failure mode** | Required behaviour when inputs/dependencies are bad: *fail-closed* (deny/hold/503) vs *fail-open* (never acceptable for the listed ones) |
| **Config/versioning** | Where tunables live; whether policy is versioned |
| **Policy status** | `Fixed` (structural/security invariant), `Provisional` (owner decision pending), `Unset` |

---

## 1. Authentication, sessions and request security (`ALG-AUTH`)

| ID | Algorithm | Path(s) | Class | Determinism | Failure mode | Config / versioning | Policy status |
|---|---|---|---|---|---|---|---|
| ALG-AUTH-001 | Argon2id hashing with strict pre-verify PHC bounds, bounded concurrency semaphore, bounded queue wait | `apps/api/src/auth/password.service.ts` (`ARGON2_VERIFY_BOUNDS`, `PasswordHashOverloadError`) | Security | Deterministic (bounds) + Stateful (queue) | Reject out-of-bounds PHC; overload → explicit error (no unbounded CPU) | Bounds constants in code; storage format check in `packages/db/src/crypto-format.ts` | Fixed (cost parameters sizing needs production load test — PRR #25) |
| ALG-AUTH-002 | Opaque token generation (≥256-bit) + SHA-256 digest storage | `apps/api/src/auth/token.service.ts` (`MIN_TOKEN_ENTROPY_BYTES`), `packages/db/src/crypto-format.ts` (`hashTokenSha256`, `assertCanonicalTokenDigest`) | Security | Deterministic (digest) | Non-canonical digest rejected | Code constants | Fixed |
| ALG-AUTH-003 | Session lifecycle: create, validate, idle/absolute expiry, rotate, revoke, live eligibility snapshot | `apps/api/src/auth/session.service.ts` (`SessionService`, `loadLiveAccountEligibilitySnapshot`) | Security | Stateful (PostgreSQL authoritative) | Invalid/expired/ineligible → unauthenticated | Expiry schedule in `token.service.ts` | Fixed structure; durations `STAFF-SESSION-DURATIONS` open |
| ALG-AUTH-004 | Same-origin / CSRF decision (strict Origin + Fetch-Metadata + HMAC) | `apps/api/src/auth/csrf.service.ts` (`CsrfService`) | Security | Deterministic | Missing/mismatched origin → reject | Allowed-origin config | Fixed (**re-verify for Vercel↔API cross-origin topology, see Security Audit**) |
| ALG-AUTH-005 | Safe redirect sanitisation | `apps/api/src/auth/redirect.ts` (`sanitizeSafeRedirectPath`) | Security | Deterministic | Unsafe path → default | None | Fixed |
| ALG-AUTH-006 | Trusted client-IP / approximate-country resolution (proxy trust list) | `apps/api/src/auth/client-ip.ts` (`resolveTrustedClientIp`, `resolveTrustedCountryApprox`) | Security | Deterministic | Untrusted proxy header ignored | Trusted-proxy config | Fixed (**depends on hosting provider proxy headers — re-verify when `HOST-PROVIDER` decided**) |
| ALG-AUTH-007 | Redis Lua sliding-window rate limiter; HMAC-pseudonymised keys; global-before-identifier ordering | `apps/api/src/auth/rate-limit.service.ts` (`validateRateLimitBucket`, `RateLimitUnavailableError`) | Security | Stateful (Redis) | **Fail-closed `503`** when Redis unavailable or response malformed | Bucket definitions in code; `RATE_LIMIT_KEY_SECRET` | Fixed; thresholds tunable |
| ALG-AUTH-008 | TOTP MFA enrolment/verify, recovery codes, challenge lifecycle; versioned key envelope | `apps/api/src/auth/mfa.service.ts`, `apps/api/src/auth/mfa-key-provider.ts` | Security | Stateful | `UnconfiguredKmsMfaKeyProvider` fails closed in staging/prod | `mfa_factors.key_version`; `MFA_ENCRYPTION_KEYS` | Fixed; KMS `Unset` |
| ALG-AUTH-009 | Identity policy: username NFKC/ASCII anti-confusable, reserved/impersonation blocklist, email canonicalisation | `apps/api/src/auth/identity-policy.ts`, `packages/db/src/identity.ts` | Security | Deterministic | Reject | Blocklists in code | Fixed |
| ALG-AUTH-010 | Password recovery / email verification token flow (single-use, hashed, short-lived, purpose-bound) | `apps/api/src/auth/password-recovery.service.ts`, `apps/api/src/auth/email-verification.service.ts`, `apps/api/src/auth/account-security.service.ts` | Security | Stateful | Replay/purpose confusion → reject; recovery revokes all sessions | Token TTL in code | Fixed |
| ALG-AUTH-011 | Account eligibility evaluator (status, restrictions, age) | `apps/api/src/auth/account-eligibility.service.ts` | Safety | Stateful | Ineligible → deny | Status model | Fixed |
| ALG-AUTH-012 | RBAC deny-by-default permission resolution + case-based grants | `apps/api/src/rbac/rbac.service.ts`, `apps/api/src/rbac/rbac.guard.ts`, `packages/db/src/rbac-catalogue.ts` | Security | Stateful | Missing permission → 403 | 10 roles / 41+ permissions catalogue; bundles **Proposed** (`STAFF-MATRIX`) | Fixed mechanism; bundles Provisional |
| ALG-AUTH-013 | Registration pipeline (age gate, consent, duplicate race, maintenance lock) | `apps/api/src/auth/registration.service.ts`, `apps/api/src/admin/phase12/maintenance-gate.ts` | Safety | Stateful | `PUBLIC_REGISTRATION_ENABLED=false` default; hard-rejected `true` in staging/prod by config | `packages/config/src/server.ts` | Fixed; `PUBLIC-REGISTRATION` **Unset** |

## 2. Age and child safety (`ALG-AGE`)

| ID | Algorithm | Path(s) | Class | Determinism | Failure mode | Config / versioning | Policy status |
|---|---|---|---|---|---|---|---|
| ALG-AGE-001 | Server-side age evaluation from DOB (calendar-aware): `eligible_16_plus` / `rejected_underage` / `unresolved`; bands `underage`/`minor_16_17`/`adult`/`unknown` | `packages/db/src/age.ts` (`EvaluatedAgeState`, `AgeBand`), `packages/db/src/age.test.ts` | Safety | Deterministic | Unknown/unresolved → restricted (adult capabilities denied) | Restriction keys `AGE_RESTRICTION_KEYS` | Fixed (16+ minimum is a spec requirement) |
| ALG-AGE-002 | Age-assurance provider boundary: DOB-only provider never yields `verified`; local stub blocked outside local | `apps/api/src/auth/providers/security-boundaries.ts` (`DobOnlyAgeAssuranceProvider`, `LocalTestAgeAssuranceStub`) | Safety | Deterministic | No vendor → `self_declared`; adult features stay restricted | Statuses: `self_declared`/`pending_vendor`/`verified`/`failed`/`manual_review` (`packages/shared/src/index.ts`) | `AGE-ASSURANCE-PROVIDER` **Unset** |
| ALG-AGE-003 | Adult↔minor profile/friend/messaging gating | `apps/api/src/profiles/profile-visibility.service.ts` (`ProfileVisibilityPolicyService`, `canonicalPair`), `apps/api/src/profiles/social-graph.service.ts`, `apps/api/src/messaging/messaging-policy.service.ts` (`MessagingPolicyService`) | Safety | Stateful | Fail-closed minor protections (e.g. `403 FRIEND_REQUEST_MINOR_PROTECTED`) | Policy IDs `MSG-ADULT-MINOR` etc. **Proposed** | Provisional |

## 3. Moderation and safety enforcement (`ALG-MOD`)

| ID | Algorithm | Path(s) | Class | Determinism | Failure mode | Config / versioning | Policy status |
|---|---|---|---|---|---|---|---|
| ALG-MOD-001 | Universal moderation pipeline (deterministic prefilters → providers → outcome; 19 content types; state machine) | `packages/moderation/src/pipeline.ts` (`runUniversalModerationPipeline`), `apps/api/src/moderation/moderation-gateway.service.ts`, `apps/worker/src/moderation-processor.ts` (`ModerationJobProcessor`) | Safety | Deterministic prefilters + External providers | Provider unconfigured → `unconfigured_fail_closed` (staging/prod); never auto-approve | `MODERATION_PROVIDER_MODE`; decisions append-only | Fixed mechanism; vendors **Unset** |
| ALG-MOD-002 | Text filter: normalisation, versioned DB dictionaries, match strategies (`exact_word`/`phrase`/`contextual`), caps (65,536 chars, 500 rules, 200-char patterns), ordinary-profanity exemption | `packages/moderation/src/text-filter.ts` | Safety | Deterministic (versioned rules) | Over-cap input rejected/bounded | Dictionary versions in DB; activation & rollback | Dictionaries **Unset** (`MOD-FILTER-DICTIONARIES`) |
| ALG-MOD-003 | Universal link policy: strict URL parse, IDN/SSRF/shortener/Discord-invite handling, allowlist | `packages/moderation/src/link-policy.ts` (`evaluateSingleUrl`, `extractLinkCandidates`, `evaluateLinkPolicy`) | Security | Deterministic | Unknown/unsafe URL → reject/flag | `DEFAULT_LINK_ALLOWLIST_ENTRIES` + admin allowlist | Fixed; allowlist content Provisional |
| ALG-MOD-004 | Media sanitisation: magic-byte format detection, MIME allowlist (JPEG/PNG/WebP), re-encode/EXIF strip, size limits | `packages/moderation/src/media.ts` (`detectMagicBytesFormat`, `MEDIA_SECURITY_LIMITS`), `apps/api/src/moderation/media-quarantine.service.ts` | Safety | Deterministic | Mismatch/oversize → reject; quarantine bucket isolation | Limits in code | Fixed; malware scanner vendor **Unset** (fail-closed) |
| ALG-MOD-005 | Violation → severity/enforcement/capability policy catalogue | `apps/api/src/safety/moderation-policy.ts` (`VIOLATION_POLICY_CATALOGUE`) | Safety | Deterministic | Unknown category → review | Catalogue in code | Durations/escalation **Unset** (`PUNISH-DURATIONS`, `PUNISH-ESCALATION`) |
| ALG-MOD-006 | Multi-punishment precedence engine; live eligibility effect | `apps/api/src/safety/account-enforcement.service.ts` (`AccountEnforcementService`) | Safety | Stateful | Highest-restriction wins; reversals audited | Config durations | Provisional |
| ALG-MOD-007 | Moderation cases, appeals (isolated `restricted_appeals` session scope), independent review | `apps/api/src/safety/moderation-case.service.ts`, `apps/api/src/safety/appeals.service.ts`, `apps/api/src/auth/token.service.ts` (`SessionScope`) | Safety | Stateful | Reviewer ≠ original actor | Policy tables | Provisional |
| ALG-MOD-008 | Abuse signals (privacy-conscious; no shared-IP auto-ban; no fingerprinting) | `apps/api/src/safety/abuse-signals.service.ts` | Privacy | Stateful | Signals inform review, never auto-terminate | Retention `ABUSE-SIGNAL-RETENTION` **Unset** | Provisional |
| ALG-MOD-009 | Removal propagation (quarantine → feed/search/realtime cut-off) | `apps/api/src/social/removal-propagation.service.ts`, `apps/api/src/social/content-visibility.service.ts` | Safety | Stateful | Hidden content never served | Status model | Fixed |
| ALG-MOD-010 | Retention purge (bounded batches, legal-hold preservation, audited deletes) | `apps/worker/src/retention-purge.ts` (`RetentionPurgeWorker`) | Privacy | Stateful | `legal_hold=true` never deleted; hard-blocked in staging/prod (`RETENTION_PURGE_ENABLED`) | Retention windows **Unset** | Provisional |

## 4. Profile Studio, content sanitisation and sandbox (`ALG-SBX`)

| ID | Algorithm | Path(s) | Class | Determinism | Failure mode | Config / versioning | Policy status |
|---|---|---|---|---|---|---|---|
| ALG-SBX-001 | Studio HTML sanitiser (`parse5` allowlist) and CSS sanitiser (`css-tree` AST allowlist) | `packages/moderation/src/studio/html-css-sanitizer.ts` (`sanitizeStudioHtml`, `sanitizeStudioCss`), `packages/moderation/src/studio/security-policy.ts` | Security | Deterministic (policy version e.g. `2026-12-p4-v2`) | Disallowed construct stripped/rejected with diagnostics | Versioned policy | Fixed |
| ALG-SBX-002 | Canonical module CSS compiler: scope to `[data-ps-module]`/`.ps-part-*`, complexity caps (65,536 B, 250 rules, 8 selectors/rule, 40 decl/rule), escape and nested-function blocking | `packages/moderation/src/studio/module-css-compiler.ts` (`compileCanonicalModuleCss`, `sanitizeBoundedPartStyle`, `generateCanonicalModuleCss`) | Security | Deterministic | Over-cap/unsafe → diagnostics, not injected | Caps in code | Fixed |
| ALG-SBX-003 | Layout / community-layout / community-theme validation | `packages/moderation/src/studio/layout-engine.ts`, `community-layout-validator.ts`, `packages/moderation/src/communities/community-theme-validator.ts` | Security | Deterministic | Reject | Code | Fixed |
| ALG-SBX-004 | Sandbox bundle signing (versioned HMAC keys) and fail-closed CSP renderer | `apps/sandbox-renderer/src/render.ts` (`signSandboxBundleRequest`, `createSandboxHandler`), `apps/sandbox-renderer/src/server.ts` | Security | Deterministic | Bad signature → reject; zero-privilege process | `SANDBOX_RENDER_SIGNING_KEYS` (distinct from `SESSION_SECRET`) | Fixed; separate eTLD+1 `SANDBOX-DOMAIN` **Unset** |
| ALG-SBX-005 | Forum BBCode → safe HTML (depth 6, 500 nodes, 64,000 chars) and reverse | `packages/moderation/src/forums/bbcode-parser.ts` (`bbcodeToSafeHtml`, `htmlToBbcode`), `forum-html-sanitizer.ts` | Security | Deterministic | Over-cap → truncate/reject with diagnostics | Caps in code | Fixed |
| ALG-SBX-006 | Blog HTML sanitiser (128 KiB input, ≤12 inline images, ≤30 links) and 64-bit SimHash near-duplicate fingerprint | `packages/moderation/src/blogs/blog-html-sanitizer.ts` (`computeSimhash64`) | Security / Integrity | Deterministic | Over-cap → reject | Caps in code | Fixed |
| ALG-SBX-007 | Audio/video probing via FFmpeg with argument allowlist (`-protocol_whitelist file,pipe`), canonical path validation, timeouts; fail-closed outside local | `apps/api/src/portfolios/media-transcode.adapter.ts` (`buildFfprobeArgs`, `buildFfmpegDecodeArgs`, `createMediaTranscodeAdapter`) | Security | Deterministic args + External binary | `503 MEDIA_AV_PIPELINE_UNCONFIGURED` outside `APP_ENV=local` | `APP_ENV` | Fixed; production AV pipeline **Unset** |

## 5. Ranking, discovery and quality (`ALG-RNK`)

| ID | Algorithm | Path(s) | Class | Determinism | Failure mode | Config / versioning | Policy status |
|---|---|---|---|---|---|---|---|
| ALG-RNK-001 | Blog quality: deterministic pre-checks + weighted score + AI provider hook | `packages/moderation/src/blogs/quality-engine.ts` (`runDeterministicBlogQualityChecks`, `computeWeightedBlogQualityScore`, `DEFAULT_BLOG_QUALITY_CONFIG`), `packages/moderation/src/blogs/quality-provider.ts`, `apps/worker/src/phase6-workers.ts` (`BlogQualityWorker`) | Integrity | Deterministic + External | `UnconfiguredBlogQualityProvider` fails closed outside local/test | Weights/thresholds in config snapshot | **Provisional** (`BLOG-QUALITY-WEIGHTS`, `BLOG-AI-THRESHOLDS`) |
| ALG-RNK-002 | Blog ranking | `apps/worker/src/phase6-workers.ts` (`BlogRankingWorker`) | Integrity | Stateful | Hidden/removed content excluded | `BLOG-RANKING-WEIGHTS` | **Provisional** |
| ALG-RNK-003 | Engagement fraud detection (bounded heuristics) | `apps/worker/src/phase6-workers.ts` (`EngagementFraudWorker`) | Integrity | Stateful | Flags for review; no silent punishment | Thresholds in code | Provisional |
| ALG-RNK-004 | Social feed tabs (friends / explore / saved), reaction set, visibility enforcement | `apps/api/src/social/social-feed.service.ts` (`FeedTab`, `ReactionType`), `content-visibility.service.ts` | Privacy | Stateful | Block/minor/visibility filters applied server-side | `FEED-REACTIONS`, `FEED-CONTENT-LIMITS` | Provisional |
| ALG-RNK-005 | Member discovery, search and landing "New Members" eligibility | `apps/api/src/profiles/discovery.service.ts` (`DiscoveryService`) | Privacy / Integrity | Stateful | Never fabricates members; fewer-than-N when fewer eligible | `NEW-MEMBER-WINDOW`, rotation `NEW-MEMBER-ROTATION` | Provisional |
| ALG-RNK-006 | Layout popularity metrics | `apps/worker/src/phase5-workers.ts` (`PopularityMetricsWorker`) | Integrity | Stateful | — | `LAYOUTS-POPULARITY-WEIGHTS` | Provisional |

## 6. Progression and leaderboards (`ALG-PRG`)

| ID | Algorithm | Path(s) | Class | Determinism | Failure mode | Config / versioning | Policy status |
|---|---|---|---|---|---|---|---|
| ALG-PRG-001 | Level curve (`xpToNextLevel`, `cumulativeXpForLevel`, `computeLevelFromXp`), 50-level v1 curve, non-regressive grandfathering | `packages/shared/src/progression.ts` | Integrity | Deterministic | — | Curve versioned (`PROGRESSION_CURVE_V1_MAX_LEVEL`) | **Provisional** (`XP-LEVELS`) |
| ALG-PRG-002 | Append-only XP ledger: enqueue, process, idempotency, reversal; forbidden XP sources | `apps/api/src/progression/progression-ledger.service.ts` (`FORBIDDEN_PROGRESSION_SOURCES`, `ProgressionLedgerService`), `apps/worker/src/phase9-workers.ts` (`ProgressionEventWorker`, `PendingHoldReleaseWorker`) | Integrity | Stateful | Rules with `approved_for_production=false` **fail closed** in staging/prod; payment never grants XP | 24 provisional v1 rules in DB | **Provisional** (`XP-AMOUNTS`) |
| ALG-PRG-003 | Achievement evaluation, rarity bonus, completion-rate (min population 100) | `apps/api/src/progression/achievements.service.ts`, `apps/worker/src/phase9-workers.ts` (`AchievementEvaluationWorker`), `packages/shared/src/progression.ts` (`computeObservedCompletionRatePercent`) | Integrity | Stateful | — | 104 achievements | **Provisional** (`ACHIEVEMENTS`) |
| ALG-PRG-004 | Progression fraud and reconciliation | `apps/worker/src/phase9-workers.ts` (`ProgressionFraudWorker`, `ProgressionReconciliationWorker`) | Integrity | Stateful | Mismatch → flag | Thresholds in code | Provisional |
| ALG-PRG-005 | Leaderboard ordering + snapshots (opt-in, adult-only) | `packages/shared/src/progression.ts` (`compareLeaderboardEntries`), `apps/api/src/progression/leaderboards.service.ts`, `apps/worker/src/phase9-workers.ts` (`LeaderboardSnapshotWorker`) | Privacy / Integrity | Deterministic comparator + Stateful | Opt-out/block/minor excluded; `no-store` | `SUPPORTER-LEADERBOARD-PRIVACY` | Provisional |
| ALG-PRG-006 | Trust eligibility for gated features (e.g. `community.create`) | `apps/api/src/progression/trust-eligibility.service.ts` (`TrustEligibilityService`) | Safety | Stateful | Ineligible → deny with check list | `COMMUNITY-LEVEL` | **Provisional** |

## 7. Messaging, realtime and cryptography (`ALG-MSG`)

| ID | Algorithm | Path(s) | Class | Determinism | Failure mode | Config / versioning | Policy status |
|---|---|---|---|---|---|---|---|
| ALG-MSG-001 | Message field sealing/unsealing (versioned keyring) and search-token derivation | `packages/db/src/message-crypto.ts` (`sealMessageText`, `unsealMessageText`, `computeMessageSearchTokens`) | Privacy | Deterministic | Wrong/missing key version → fail | Key ring config | Fixed; KMS **Unset** |
| ALG-MSG-002 | Outbox email payload envelope (`v2` AES-256-GCM, versioned keys, masked addresses) | `packages/db/src/outbox-email.ts` (`sealAuthOutboxEmailPayload`, `unsealAuthOutboxEmailPayload`, `maskEmailAddress`) | Privacy | Deterministic | Unknown key version → fail | `OUTBOX_ENCRYPTION_KEYS`, `OUTBOX_ACTIVE_KEY_VERSION` | Fixed; rotation SOP open |
| ALG-MSG-003 | Realtime bus: control/event channels, WS tickets, presence, revocation fan-out | `apps/api/src/messaging/realtime-bus.service.ts` (`REALTIME_CONTROL_CHANNEL`, `WsTicketPayload`), `apps/api/src/messaging/realtime.gateway.ts` (`RealtimeGateway`), `apps/worker/src/phase8-workers.ts` (`RealtimeOutboxWorker`) | Security | Stateful (Redis) | Revoked session/blocked user → disconnect | Channel names in code | Fixed (**multi-instance behaviour on managed Redis unverified**) |
| ALG-MSG-004 | Direct-contact decision (private mail / direct IM) | `apps/api/src/messaging/messaging-policy.service.ts` | Safety | Stateful | Deny on block/minor/privacy | `MSG-ADULT-MINOR` | Provisional |

## 8. Payments and finance (`ALG-FIN`)

| ID | Algorithm | Path(s) | Class | Determinism | Failure mode | Config / versioning | Policy status |
|---|---|---|---|---|---|---|---|
| ALG-FIN-001 | Exact integer money/asset math: USD cents ↔ atomic units (BigInt), decimal parse/format; no floats | `packages/shared/src/payments.ts` (`quoteUsdCentsToCryptoAtomic`, `cryptoAtomicToUsdCents`, `parseDecimalToAtomic`, `formatAtomicToDecimal`, `CRYPTO_ASSET_DECIMALS`) | Money | Deterministic | Invalid → throw | Decimals constants | Fixed |
| ALG-FIN-002 | Invoice state machine (permitted transitions only) | `packages/shared/src/payments.ts` (`PERMITTED_INVOICE_TRANSITIONS`, `canTransitionInvoiceStatus`, `assertInvoiceTransition`) | Money | Deterministic | Illegal transition → throw | Version in code | Fixed |
| ALG-FIN-003 | Unified 14-layer payment verification (`p10-ver-engine-v2`) | `apps/api/src/payments/verification/unified-verification.engine.ts` (`UnifiedPaymentVerificationEngine`), `verification.types.ts`, `packages/shared/src/payments.ts` (`VERIFICATION_ALGORITHM_VERSION`, `VERIFICATION_LAYER_KEYS`) | Money | Deterministic + External | Any unresolved layer → hold, never settle | Adapter versions in `VERIFICATION_ADAPTER_VERSIONS` | Fixed mechanism; **external validation unverified** |
| ALG-FIN-004 | Per-asset adapters (Stripe, PayPal, BTC, LTC, ETH, SOL) | `apps/api/src/payments/verification/adapters/{stripe,paypal,btc,ltc,eth,sol}-verifier.adapter.ts` | Money | Deterministic + External | Live providers `503` outside local/test | Adapter versions | **Externally unverified** |
| ALG-FIN-005 | Confirmation / finality tiers (per chain; value tiers `$500` / `$2,500`), reorg/RBF holds | `apps/api/src/payments/verification/confirmation-finality.engine.ts` (`DEFAULT_CHAIN_CONFIRMATION_POLICIES`, `HIGH_VALUE_TIER_MINOR`, `VERY_HIGH_VALUE_TIER_MINOR`) | Money | Deterministic | Insufficient confirmations → pending | Policy constants | **Provisional** thresholds |
| ALG-FIN-006 | Payment attribution / single allocation | `apps/api/src/payments/verification/payment-attribution.engine.ts` (`PaymentAttributionEngine`) | Money | Deterministic + DB uniqueness | Duplicate → no second allocation | DB unique constraints | Fixed |
| ALG-FIN-007 | Independent cross-check (distinct upstream operators for high value) | `apps/api/src/payments/verification/independent-crosscheck.service.ts` (`IndependentCrossCheckService`) | Money | External | Disagreement → hold | Threshold (≥ $1,000 provisional) | Provisional |
| ALG-FIN-008 | Financial security signals/outcomes | `apps/api/src/payments/verification/financial-security.engine.ts` (`FinancialSecurityEngine`), `payment-security-redaction.ts` | Money | Deterministic | Block/hold | Signal families in shared | Fixed |
| ALG-FIN-009 | Double-entry ledger (debit = credit; append-only) | `apps/api/src/payments/financial-ledger.service.ts` (`FinancialLedgerService`, `RecordLedgerTransactionInput`) | Money | Stateful (PostgreSQL) | Unbalanced → reject; runtime role denied `UPDATE`/`DELETE` | Migration `0023` | Fixed |
| ALG-FIN-010 | Watch-only custody guard (reject seed/private key material) | `packages/shared/src/payments.ts` (`detectForbiddenPrivateKeyMaterial`), `apps/api/src/payments/crypto/crypto-payment.adapter.ts` | Money | Deterministic | Reject | — | Fixed |
| ALG-FIN-011 | Entitlements / supporter milestones / non-destructive revocation | `apps/api/src/payments/entitlements-supporters.service.ts`, `packages/shared/src/payments.ts` (`resolveSupporterMilestone`, `PROVISIONAL_*`) | Money / Integrity | Stateful | Revocation never deletes user content | Pro price $5, milestones — **Provisional** | **Provisional** |
| ALG-FIN-012 | Financial reconciliation, invoice expiry, reward outbox | `apps/worker/src/phase10-workers.ts` (`FinancialReconciliationWorker`, `InvoiceExpiryWorker`, `PaymentRewardOutboxWorker`) | Money | Stateful | Discrepancy → flag | — | Fixed mechanism |

## 9. Platform operations and data safety (`ALG-OPS`)

| ID | Algorithm | Path(s) | Class | Determinism | Failure mode | Config / versioning | Policy status |
|---|---|---|---|---|---|---|---|
| ALG-OPS-001 | Transactional outbox dispatch (at-least-once, idempotent, retry, dead-letter) | `apps/worker/src/outbox-dispatcher.ts` (`OutboxEmailTransport`, `createOutboxEmailTransport`, `UnconfiguredOutboxEmailTransport`) | Integrity | Stateful | Unconfigured transport fails closed; Mailpit/in-memory blocked outside local/test | Statuses `pending`/`processing`/`published`/`failed`/`dead` | Fixed; provider **Proposed (Resend)** |
| ALG-OPS-002 | Maintenance gate (fail-closed capability locks: `registration`, `uploads`, `finance_invoices`) | `apps/api/src/admin/phase12/maintenance-gate.ts` (`evaluateMaintenanceBlock`, `FAIL_CLOSED_DEFAULT_FLAGS`, `defaultFlagsForEnvironment`) | Safety | Deterministic + Stateful | Unknown flag state → blocked | Env defaults | Fixed |
| ALG-OPS-003 | Operational log redaction (`phase12-log-redaction-v1`) | `apps/api/src/admin/phase12/ops-redaction.ts` (`redactLogValue`, `redactLogMetadata`, `isSensitiveLogKey`), `packages/logger/src/index.ts` | Privacy | Deterministic | Sensitive key/string → `[REDACTED]` | Version string | Fixed (**not tamper-proof storage**) |
| ALG-OPS-004 | Worker heartbeat (60 s interval; local emitter) | `apps/worker/src/heartbeat.ts` (`emitWorkerHeartbeat`, `startWorkerHeartbeat`) | Integrity | Stateful | Failure returns `{ok:false}`; no fake health | `WORKER_HEARTBEAT_INTERVAL_MS` | Fixed |
| ALG-OPS-005 | Database target guard (hosted-ref allowlist, loopback/IP-literal detection, identity verification before migrate) | `packages/db/src/db-guard.ts` (`KNOWN_HOSTED_PROJECT_REFS`, `isLoopbackHost`, `isIpLiteralHost`, `MigrationExecutionPolicy`), `packages/db/src/tls.ts`, `packages/db/src/migrate.ts` | Safety | Deterministic | Wrong target/TLS → refuse | Policy object | Fixed |
| ALG-OPS-006 | Config fail-closed validation (reject local providers / `PUBLIC_REGISTRATION_ENABLED=true` / loopback storage in staging/prod) | `packages/config/src/server.ts`, `packages/config/src/server.test.ts` | Safety | Deterministic | Boot refusal | Zod schema | Fixed |
| ALG-OPS-007 | Infrastructure probes and readiness evaluation | `apps/api/src/admin/phase12/infrastructure.service.ts`, `apps/api/src/admin/phase12/readiness.service.ts`, `apps/api/src/health.controller.ts` | Integrity | Stateful | Probe failure reported as failure; no synthetic green | — | Fixed |

---

## 10. Registry maintenance

1. New critical algorithm → new ID; never reuse retired IDs.
2. A provisional value stays labelled **Provisional** until the owner records `Accepted` in `docs/DECISION_REGISTER.md`; Phase 13 does not do so.
3. Any change to an algorithm's behaviour requires the matching row in `ALGORITHM_ASSURANCE_REPORT.md` to be re-assessed.
4. Provider-dependent algorithms (`External`) remain **Externally unverified** until a live sandbox/staging verification is recorded.
