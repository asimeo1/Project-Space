# API Specification (Outline)

Base path: `/v1`. JSON. OpenAPI generated from NestJS decorators; this doc tracks intent and expands per phase.

## Cross-cutting

| Concern | Behaviour |
|---|---|
| Auth | Opaque server session cookie (+ CSRF for cookie writes). See `AUTHENTICATION_ARCHITECTURE.md`. No browser refresh-token endpoints in Phase 1. |
| Errors | Problem+JSON style `{ code, message, details? }` |
| Idempotency | `Idempotency-Key` on critical writes |
| Rate limits | `429` + `Retry-After` (Phase 1: auth endpoints mandatory) |
| Enforcement | Effective restrictions → structured deny codes |
| Pagination | Cursor or page/limit; never unbounded lists |
| Admin | `/v1/admin/*` + granular permission keys + audit; no public admin register |

## Phase 1 — Identity (Phase 1C Implemented Locally; Phase 1D MFA Pending)

All `/v1/auth/*` endpoints enforce: pre-parse `16 KiB` JSON body size cap (`413 PAYLOAD_TOO_LARGE`), strict `Content-Type: application/json` enforcement on non-empty bodies (`415 UNSUPPORTED_MEDIA_TYPE`), strict `.strict()` Zod request validation, `Cache-Control: no-store`, `Pragma: no-cache`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, Problem+JSON errors `{ code, message, requestId, retryAfterSeconds?, details? }` (zero stack traces), Redis rate limiting (`429` + `Retry-After`; fail-closed `503` on outage), Argon2id overload protection (`503`), and same-origin + session-bound HMAC CSRF verification on cookie-authenticated writes.

### Implemented in Phase 1C (Stages 1C.2 & 1C.3)

- `POST /v1/auth/register` — `201 Created` (`{ registered, accountStatus: "pending_verification", emailVerificationRequired: true, verificationEmailQueued: true, verificationEmailSent: false, message, account }`). Gated fail-closed (`403 REGISTRATION_DISABLED`) unless isolated `APP_ENV=local` + `PUBLIC_REGISTRATION_ENABLED=true`. Atomically creates user, primary email, Argon2id credential, single-use `email_verification` token, and AES-256-GCM sealed `app.outbox_events` email job; never issues a session cookie or grants adult capabilities from DOB alone.
- `POST /v1/auth/login` — `200 OK` (`AuthSessionResponse & { redirectTo }`) + `Set-Cookie` host-only opaque session. Supports canonical username or email identifier; generic `401 INVALID_CREDENTIALS`; enforces `failed_password` limits (identifier & account); `FOR UPDATE` race protection; CAS password rehash; session fixation rotation; fail-closed MFA/staff block (`403 MFA_REQUIRED_UNAVAILABLE`).
- `GET /v1/auth/session` — `200 OK` (`{ authenticated, publicRegistrationEnabled, csrfToken, sessionScope, account }`). Authoritative PostgreSQL + live eligibility check (0ms staleness); clears stale/smuggled cookie; secure mechanism to obtain session-bound `X-CSRF-Token`.
- `POST /v1/auth/logout` — `200 OK` (`{ loggedOut: true }`) + `Set-Cookie` clear. Requires same-origin always plus valid `X-CSRF-Token` when an active unrevoked session cookie is present; safely clears cookie even when supplied session is expired or invalid.
- `POST /v1/auth/logout-all` — `200 OK` (`{ revokedCount }`) + `Set-Cookie` clear. Authenticated + same-origin + session-bound `X-CSRF-Token`; atomically revokes all active sessions for the account.
- `GET /v1/auth/sessions` — `200 OK` (`{ sessions: ActiveSessionView[] }`). Authenticated; returns ONLY owned active unexpired sessions (`id`, `isCurrent`, `scope`, `deviceSummary`, `countryApprox`, `createdAt`, `lastSeenAt`, `idleExpiresAt`) — never digests, raw IPs, or other users' sessions.
- `DELETE /v1/auth/sessions/:sessionId` — `200 OK` (`{ revoked: true, sessionId }`). Authenticated + same-origin + session-bound `X-CSRF-Token` + UUID param check; enforces ownership (`404 SESSION_NOT_FOUND` on cross-account or missing session); clears cookie if revoking current session.
- `POST /v1/auth/email/verify` — `200 OK` (`{ verified: true, accountActivated }`). POST-only single-use confirmation defeating email link scanners; purpose-isolated (`email_verification`), immutably bound to `(target_email_id, target_email_normalized)`; transitions `pending_verification -> active` only.
- `POST /v1/auth/email/resend` — `202 Accepted` (generic non-enumerating response). Rate-limited; revokes prior active verification tokens and queues a fresh sealed outbox email for eligible unverified accounts.
- `POST /v1/auth/password/forgot` — `202 Accepted` (generic non-enumerating response). Rate-limited; issues single-use 30-minute `password_recovery` token via sealed outbox for eligible verified accounts; blocks deleted/terminated/unverified/`synthetic_disabled`.
- `POST /v1/auth/password/reset` — `200 OK` (`{ passwordReset: true, sessionsRevoked }`). POST-only atomic single-use consume, hashes new password outside DB transaction, revokes ALL active sessions, queues security notice, NEVER auto-logs in, preserves suspension/age/MFA gates.
- `GET /v1/auth/account/security` — `200 OK` (`AccountSecurityOverviewResponse`). Authenticated; returns masked primary/pending emails, password update timestamp, active session count, and MFA status.
- `POST /v1/auth/password/change` — `200 OK` (`{ passwordChanged: true, otherSessionsRevoked, csrfToken }`) + rotated session cookie. Requires active session + CSRF + current password step-up; rotates current session, revokes all other sessions, queues security alert.
- `POST /v1/auth/email/change` — `202 Accepted` (`{ pendingEmailMasked, confirmationEmailQueued: true, currentEmailNotified: true }`). Requires active session + CSRF + current password; creates non-primary pending `user_emails` row, queues confirmation link to new email AND security alert to current primary email.
- `POST /v1/auth/email/change/confirm` — `200 OK` (`{ emailChanged: true, primaryEmailMasked }`). POST-only single-use `email_change_verification` consume; atomically demotes previous primary (`is_primary = false`) and promotes verified pending email, queueing security alerts to both addresses.

### Planned for Phase 1D (Not Implemented)

- `POST /v1/auth/mfa/setup` / `verify` / recovery redeem (Phase 1D — staff mandatory)
- Owner bootstrap: **CLI only** — not an HTTP public endpoint

## Phase 2 — Safety

- `POST /reports`
- `GET /me/punishments`
- `POST /appeals`
- Admin: reports queue, punishments, filters CRUD/import/test, cases

## Phase 3 — Profiles & friends

- `GET /users/:username`
- `PATCH /me/profile`
- `GET|PATCH /me/privacy`
- `POST /friends/requests` / accept / reject / cancel
- `DELETE /friends/:userId`
- `POST /blocks` / `DELETE /blocks/:userId`
- `POST /favorites`

## Phase 4 — Profile studio

- `GET|PUT /me/profile-document`
- `POST /me/profile-document/publish`
- `GET /me/profile-document/versions`
- `POST /me/profile-document/restore`

## Phase 5 — Layouts & assets

- `GET /assets` / favorite / apply metadata
- `GET /layouts` / `POST /layouts` / submit / apply / report
- Admin layout review endpoints

## Phase 6–8 — Social / forums / messaging / communities

- Feed CRUD, comments, reactions, hashtags, search
- **Blogs (Phase 6 — planned, not implemented in 1B; see `BLOGS_SPECIFICATION.md`):**
  - Discovery: `GET /v1/blogs/top?timeframe=today|week|month|all`, `GET /v1/blogs/recent`, `GET /v1/blogs/for-you`, `GET /v1/blogs/rising`, `GET /v1/blogs/subscriptions`, `GET /v1/blogs/friends`, `GET /v1/blogs/saved`, `GET /v1/blogs/official`, `GET /v1/blogs/categories`
  - Authoring & drafts: `GET|POST /v1/blogs/drafts`, `PATCH|DELETE /v1/blogs/drafts/:id`, `POST /v1/blogs/:id/publish`, `GET /v1/blogs/:id/revisions`, `GET /v1/me/blogs`
  - Entry & interactions: `GET|PATCH|DELETE /v1/blogs/:id`, `POST|DELETE /v1/blogs/:id/kudos`, `GET|POST /v1/blogs/:id/comments`, `POST|DELETE /v1/blogs/authors/:userId/subscribe`, `POST|DELETE /v1/blogs/:id/save`, `POST /v1/blogs/:id/report`, `PATCH /v1/me/blog-preferences` (recommendation controls)
- Bulletins
- Forum categories/topics/replies
- Conversations/messages + Socket.IO events
- Communities CRUD, memberships, invitations

## Phase 9–10 — Progression & billing

- `GET /me/progression` (includes eligible blog XP & achievements in Phase 9)
- `GET /leaderboards/general`
- `GET /leaderboards/supporters`
- Stripe checkout + `POST /webhooks/stripe` (raw body verify)

## Phase 11 — Admin expansion (Blogs department outline)

- `/v1/admin/blogs/overview`, `/v1/admin/blogs`, `/v1/admin/blogs/pending`, `/v1/admin/blogs/quality-review`, `/v1/admin/blogs/spam`, `/v1/admin/blogs/reports`, `/v1/admin/blogs/categories`, `/v1/admin/blogs/ranking-config`, `/v1/admin/blogs/ai-quality-config`, `/v1/admin/blogs/engagement-fraud`, `/v1/admin/blogs/featured`, `/v1/admin/blogs/analytics`, `/v1/admin/blogs/audit-logs` (all gated by granular `blogs.*` RBAC and audited)

## Realtime events (Socket.IO)

`message:created`, `message:removed`, `notification:badge`, `account:restriction`, `session:revoked`, `typing` (optional)

Authorize join per room; never subscribe to another user’s private channel without permission.

## Media

- `POST /media/uploads` → signed URL to quarantine
- Public GET only for approved object IDs

## Expansion rule

Each phase merges OpenAPI fragments and contract tests before marking the phase complete.

## Phase 1D — Mandatory Staff MFA, Challenge Lifecycle & Centralised RBAC (Local/CI Only)

All `/v1/auth/mfa/*` and `/v1/admin/rbac/*` endpoints inherit the `16 KiB` pre-parse body cap, strict `application/json` content-type enforcement, `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, and `X-Frame-Options: DENY`.

### MFA endpoints (`/v1/auth/mfa/*`)

- `GET /v1/auth/mfa/status` (`AuthSessionGuard`): returns non-sensitive MFA state (`enrolled`, `required`, `isStaffAccount`, `sessionPrivilegeTier`, `mfaVerifiedAt`, `lastStepUpAt`, active factor label/keyVersion/verifiedAt, `remainingRecoveryCodes`).
- `POST /v1/auth/mfa/enroll/start` (`AuthCsrfGuard`, `AuthRateLimitGuard("mfa_verify")`): accepts either an active CSRF-verified session OR a `mfa_enrollment_required` challenge token; generates a 160-bit CSPRNG TOTP secret, stores versioned AES-256-GCM ciphertext (`verified_at = NULL`), and returns `{ factorId, issuer, accountLabel, manualEntryKey, otpauthUri, qrCodeDataUrl, keyVersion }`.
- `POST /v1/auth/mfa/enroll/confirm` (`AuthCsrfGuard`, `AuthRateLimitGuard("mfa_verify")`): verifies a live 6-digit TOTP code (`±1` step), activates the factor, records `last_used_totp_step`, revokes prior factors, generates 10 single-use HMAC-SHA256 hashed recovery codes (returned ONCE), revokes other active sessions, queues an encrypted security notice email, and issues/rotates a fresh MFA-verified session cookie.
- `POST /v1/auth/mfa/challenge/verify` (`AuthCsrfGuard("unauthenticated")`, `AuthRateLimitGuard("mfa_verify")`): verifies an active short-lived `mfa_login_verify` challenge via `"totp"` (with monotonic replay protection) or `"recovery_code"` (atomic single-use `WHERE used_at IS NULL`), enforces attempt limits (`max_attempts = 5`), re-verifies live account eligibility & staff roles inside the transaction, atomically consumes the challenge, and issues a fresh session cookie ONLY on success.
- `POST /v1/auth/mfa/step-up` (`AuthSessionGuard`, `AuthCsrfGuard("authenticated")`, `AuthRateLimitGuard("mfa_verify")`): verifies a live 6-digit TOTP code and refreshes `sessions.last_step_up_at` for sensitive administrative operations.
- `POST /v1/auth/mfa/recovery-codes/regenerate` (`AuthSessionGuard`, `AuthCsrfGuard("authenticated")`, `AuthRateLimitGuard("sensitive_account_change")`): requires current password + live 6-digit TOTP code; atomically replaces all prior recovery codes, revokes all other sessions, rotates the current session cookie + CSRF token, and queues a security notice email.

### Centralised RBAC & Investigation Boundary endpoints (`/v1/admin/rbac/*`)

- `GET /v1/admin/rbac/me` (`AuthSessionGuard`, `RbacPermissionGuard` with `RequireStaffSession`): requires a live staff-tier MFA-verified session (`session_privilege_tier = 'staff'` + active staff role in PostgreSQL); returns live roles, staff roles, permissions, and step-up timestamps.
- `GET /v1/admin/rbac/roles` (`RequirePermission("staff.roles.assign")`): returns the canonical 10-role hierarchy and conservative proposed default permission bundles (zero wildcards).
- `POST /v1/admin/rbac/roles/assign` (`AuthCsrfGuard`, `RequirePermission("staff.roles.assign", { requireStepUp: true })`): advisory-locked transactional role assignment enforcing anti-self-assignment, anti-escalation (strict hierarchy rank + permission superset), mandatory staff MFA flag creation, and complete `role_assignment_history` + `audit_logs` + `security_events` recording.
- `POST /v1/admin/rbac/roles/revoke` (`AuthCsrfGuard`, `RequirePermission("staff.roles.assign", { requireStepUp: true })`): advisory-locked transactional role revocation enforcing anti-self-revocation, hierarchy checks, strict **Last-Owner Protection** (`409 LAST_OWNER_PROTECTED`), and **immediate revocation** of the target's active staff sessions & open MFA challenges.
- `POST /v1/admin/rbac/investigations/grants` (`AuthCsrfGuard`, `RequirePermission("incidents.manage", { requireStepUp: true })`): creates a time-boxed, purpose-documented, case-referenced `investigation_access_grants` record (`private_messages | age_assurance_evidence | security_records`).
- `POST /v1/admin/rbac/investigations/grants/:grantId/revoke` (`AuthCsrfGuard`, `RequirePermission("incidents.manage", { requireStepUp: true })`): immediately revokes an active investigation grant and records an audit log entry.
- `GET /v1/admin/rbac/investigations/access-check` (`AuthSessionGuard`): foundational server-side boundary verification enforcing granular permission + step-up + active case-based grant (even for `owner`).

### Restricted CLI Owner Bootstrap

- Command: `pnpm owner:bootstrap --username <name> --email <email> --dob <YYYY-MM-DD> [--display-name <name>] [--password-stdin]`
- Hard-rejects `--password` CLI arguments (prevents shell history exposure), enforces local-only DB target & live PostgreSQL role identity checks (blocks hosted Supabase), serializes concurrent runs via PostgreSQL advisory lock, rejects repeated bootstrap (`OWNER_ALREADY_EXISTS`), requires adult DOB (`>= 18`), provisions mandatory unverified MFA (`required = true, verified_at = NULL`), and writes `audit_logs` + `security_events`.

## Phase 1E & 1F — Account Safety, Appeals & Administration Foundation (Local/CI Only)

All `/v1/appeals/*` and `/v1/admin/*` endpoints inherit the `16 KiB` pre-parse body cap, strict `application/json` content-type enforcement, `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, and `X-Frame-Options: DENY`.

### Restricted Appeals Boundary (`/v1/appeals/*`)

- `POST /v1/appeals/auth/login` (`AuthCsrfGuard("unauthenticated")`, `AuthRateLimitGuard("login")`): authenticates suspended, restricted, or terminated non-deleted accounts into an explicitly isolated `session_scope = 'restricted_appeals'` session (`2h` idle / `24h` absolute). `AuthSessionGuard` rejects `restricted_appeals` cookies (`403 RESTRICTED_SESSION_SCOPE`) on every ordinary platform, auth, and administration route unless explicitly decorated with `@AllowRestrictedAppealsSession()`.
- `GET /v1/appeals/mine` (`AuthSessionGuard` + `@AllowRestrictedAppealsSession()`): returns privacy-filtered active/historical enforcement records and submitted appeals for the caller without exposing reporter identities, internal notes, or confidential evidence.
- `POST /v1/appeals` (`AuthSessionGuard` + `@AllowRestrictedAppealsSession()`, `AuthCsrfGuard("authenticated")`): submits a documented appeal for an eligible enforcement record (at most one open appeal per enforcement).
- `GET /v1/appeals/capabilities` (`AuthSessionGuard` — standard sessions only): exposes centralised `EffectiveAccountRestrictions` & capability flags (`canPost`, `canComment`, `canSendMessages`, `canEditProfile`, `canParticipateGroups`, `canPublishBlogsOrForums`, `canConnectRealtime`) for future Phase 2–8 enforcement integration.

### Administration Portal API (`/v1/admin/*` — 10 Initial Functional Departments)

Every `/v1/admin/*` route enforces `AuthSessionGuard` + `RbacPermissionGuard` (`session_privilege_tier = 'staff'`, mandatory live MFA verification, granular permission key, and recent MFA step-up where required) + `AuthCsrfGuard("authenticated")` on all writes.

1. **Overview:** `GET /v1/admin/overview` — real locally available PostgreSQL counts (account totals & status breakdown, active enforcements, open moderation cases, pending appeals, staff accounts, security event summaries, database & Redis health), filtered strictly by caller permissions and explicitly distinguishing unavailable/unauthorised metrics from zero.
2. **Accounts:** `GET /v1/admin/accounts` (paginated, bounded search), `GET /v1/admin/accounts/:userId` (safe non-PII summary, restrictions, enforcement & case references — zero secrets/hashes/DOB/raw email), `POST /v1/admin/accounts/:userId/sensitive` (granular permission + active target-bound `investigation_access_grants` + recent MFA step-up + immutable `evidence_access_history` write), `POST /v1/admin/accounts/:userId/revoke-sessions`.
3. **Staff & Roles:** `GET /v1/admin/staff`, `GET /v1/admin/staff/history` (paired with Phase 1D `/v1/admin/rbac/roles/assign` & `/v1/admin/rbac/roles/revoke`, preserving anti-self-assignment, anti-escalation, age-eligibility verification, and Last-Owner Protection).
4. **Trust & Safety:** `GET /v1/admin/safety/policies` (provisional violation classifications distinguishing permitted profanity from targeted abuse and 10 critical safety categories; configurable proposed bounds), `GET|POST /v1/admin/safety/abuse-signals` (retention-limited multi-signal indicators with explicit `shared_network_hint` non-auto-ban enforcement).
5. **Moderation Cases:** `GET|POST /v1/admin/safety/cases`, `GET /v1/admin/safety/cases/:caseId`, `POST /v1/admin/safety/cases/:caseId/assign`, `PATCH /v1/admin/safety/cases/:caseId`, `POST /v1/admin/safety/cases/:caseId/reports`, `POST /v1/admin/safety/cases/:caseId/evidence` (bounded `1..90` day retention), `GET /v1/admin/safety/cases/:caseId/evidence/:evidenceId` (requires `evidence.view` + active target-bound investigation grant + recent MFA step-up + immutable `evidence_access_history` record).
6. **Enforcement Actions:** `GET|POST /v1/admin/safety/enforcements`, `POST /v1/admin/safety/enforcements/:enforcementId/reverse` (transactionally reconciles overlapping punishments, enforces staff hierarchy & no-self-enforcement/reversal, immediately revokes sessions where required, queues encrypted Mailpit outbox notices).
7. **Appeals:** `GET /v1/admin/safety/appeals`, `POST /v1/admin/safety/appeals/:appealId/assign`, `POST /v1/admin/safety/appeals/:appealId/decide` (enforces independent reviewer separation, row-locked concurrency serialization, targeted reversal of ONLY the appealed enforcement while keeping concurrent active restrictions intact, and privacy-filtered encrypted decision notices).
8. **Security Events:** `GET /v1/admin/logs/security` (paginated, filtered by category, outcome, actor, target, date range; allowlisted metadata only).
9. **Audit Logs:** `GET /v1/admin/logs/audit` (paginated, filtered by category, outcome, actor, target, case ref, date range; explicitly reports `database_append_only_not_cryptographically_tamper_proof` integrity model; PostgreSQL runtime role denies `UPDATE`/`DELETE`).
10. **System Health:** `GET /v1/admin/system/health` (live PostgreSQL & Redis probes plus pending/failed outbox queue telemetry without fabricated external metrics).

## Phase 2 — Universal Safety & Moderation Infrastructure (Local/CI Only)

All `/v1/moderation/*`, `/v1/media/*`, and `/v1/admin/moderation/*` endpoints enforce session authentication, CSRF protection (`@CsrfMode("authenticated")`) on writes, strict Zod input validation, and fail-closed moderation state isolation.

### Centralised UGC Moderation Gateway (`/v1/moderation/*`)

- `POST /v1/moderation/submit` (`AuthSessionGuard`, `RbacPermissionGuard` with `@RequireStaffSession()` + `@RequirePermission("moderation.review")`, `AuthCsrfGuard("authenticated")`): internal/staff-only test & diagnostic entry point to the single server-side moderation gateway accepting all 19 extensible content types (`P2-REV-03` hardened so ordinary users cannot forge arbitrary `contentRefId`/`moderationItemId` rows; feature services such as Phase 3 `ProfileService` invoke `ModerationGatewayService.submitContentForModeration()` directly in-process). Enforces active account capability restrictions, tracks content revisions (incrementing `current_revision_number`, immediately revoking public accessibility on edit, and cancelling stale queued jobs), computes privacy-minimised minor context (zero DOB/evidence exposed), and either runs synchronous assessment or enqueues an asynchronous `app.moderation_jobs` record.

### Quarantined Media Upload & Controlled Access (`/v1/media/*`)

- `POST /v1/media/uploads/initiate` (`AuthSessionGuard`, `AuthCsrfGuard("authenticated")`): checks account enforcement capabilities, hourly per-account upload limits, allowed MIME allowlist (`image/jpeg`, `image/png`, `image/webp` only; rejects SVG/HTML/GIF), and `10 MiB` cap; creates a `quarantined`/`initiated` `media_objects` row with server-generated opaque key and returns a short-lived presigned PUT URL to `bucketQuarantine`.
- `POST /v1/media/uploads/:mediaId/complete` (`AuthSessionGuard`, `AuthCsrfGuard("authenticated")`): verifies object ownership & upload expiration, downloads bytes from `bucketQuarantine`, validates true magic bytes & `sharp` decompression/dimension limits (`<=4096×4096`, `<=25M` pixels), locks the verified `sha256_quarantine` digest (`P2-REV-01` TOCTOU guard re-verified by worker before promotion), strips EXIF/GPS/XMP/IPTC metadata, and enqueues `media_sanitize_and_assess` in `pending_automated_assessment` (never approves unassessed uploads).
- `GET /v1/media/:mediaId/access?variant=display|thumbnail` (`OptionalAuthSessionGuard` — `P2-REV-04`): enforces `lifecycle_state === "approved"`, `upload_state === "approved"`, `visibility_scope` (`public` / `friends_only` / `private` / `group_member`), owner account suspension/termination hiding, AND delegates profile/block/minor checks to Phase 3 `ProfileVisibilityPolicyService.createMediaAccessEvaluator()` via `MediaQuarantineService.setAccessPolicyEvaluator(...)`; returns a short-lived presigned GET URL to an approved sanitized WebP derivative in `bucketApproved` (never exposes `bucketQuarantine`).

### Moderation Administration Department (`/v1/admin/moderation/*`)

Every route enforces `AuthSessionGuard` + `RbacPermissionGuard` (`@RequireStaffSession()`, live staff MFA, granular permission keys, and fresh MFA step-up on sensitive policy/legal-hold writes) + `AuthCsrfGuard("authenticated")` on writes:

- `GET /v1/admin/moderation/overview`: real local PostgreSQL item/job/media/critical-case counts, actual completed-job avg/p95 latency, active policy summary, live S3 reachability, and honest provider configuration status distinguishing `local_synthetic_test_adapter` from `unavailable_unconfigured_fail_closed`.
- `GET /v1/admin/moderation/items?queue=assessment|human_review|quarantined|critical|all`: paginated moderation queues.
- `POST /v1/admin/moderation/items/:itemId/assign`: reviewer assignment with audit logging.
- `POST /v1/admin/moderation/items/:itemId/review`: row-locked human review decisions (`approve`, `reject`, `quarantine`, `remove`, `escalate`, `mark_eligible_for_restoration`, `reassess`) with documented reason, false-positive correction metadata, automatic S3 derivative promotion on media approval, and immediate S3 derivative revocation on rejection/quarantine/removal.
- `GET /v1/admin/moderation/jobs` & `POST /v1/admin/moderation/jobs/:jobId/retry`: async worker job inspection and dead-letter retry.
- `GET /v1/admin/moderation/decisions` & `GET /v1/admin/moderation/audit-logs`: append-only moderation decision history and moderation audit logs.
- `GET|POST /v1/admin/moderation/dictionaries`, `POST /v1/admin/moderation/dictionaries/:dictionaryId/rules`, `POST /v1/admin/moderation/dictionaries/:dictionaryId/activate`, `POST /v1/admin/moderation/dictionaries/:dictionaryId/rollback`, `POST /v1/admin/moderation/filters/dry-run`: versioned filter dictionary authoring, interactive dry-run testing before activation, step-up MFA activation/rollback, and DB-enforced protection against ordinary-profanity punishment rules.
- `GET|POST /v1/admin/moderation/link-allowlist`: universal external-link allowlist management (step-up MFA + documented reason).
- `POST /v1/admin/moderation/emergency-publish-restriction`: emergency publish kill-switch holding new UGC in `pending_human_review` (step-up MFA + documented reason).
- `GET /v1/admin/moderation/media` & `POST /v1/admin/moderation/media/:mediaId/legal-hold`: safe metadata-only media quarantine queue (zero raw URLs or inline thumbnails for quarantined/prohibited media) and legal preservation hold toggle (step-up MFA + documented reason).

## Phase 3 — Public Platform, Standard Profiles, Social Graph & Discovery (Local/CI Only)

All authenticated writes enforce `AuthSessionGuard`, `AuthCsrfGuard("authenticated")`, `AccountEnforcementService` capability checks, strict Zod validation, and fail-closed privacy/block/minor enforcement via `ProfileVisibilityPolicyService`.

### Standard Profiles & Privacy (`/v1/users/*`, `/v1/me/profile*`, `/v1/me/privacy`)

- `GET /v1/users/:username` (`OptionalAuthSessionGuard`): returns a privacy-, block-, enforcement-, and minor-filtered standard profile view (`profile`, `sections`, `socialHandles`, `featuredFriends`, `friendsCount`, `mutualFriendsCount`, `viewerRelationship`, honest Phase 9/10 `progressionSummary` / `badgesSummary` notices, and approved avatar/banner URLs only). Bidirectional blocks, suspended/terminated/deleted targets, and unauthorized `friends_only`/`private` targets fail closed with `404 PROFILE_NOT_FOUND` (zero existence/reason leakage). Never leaks email, DOB, credentials, or unapproved revisions.
- `GET /v1/users/:username/friends?page=&limit=` (`OptionalAuthSessionGuard`): classic paginated friends list enforcing `friends_list_visibility`, bidirectional blocks, and active account status.
- `GET /v1/me/profile` (`AuthSessionGuard`): returns the authenticated member's published profile, latest pending/rejected revision metadata (visible ONLY to the owner), privacy settings, and pending/approved avatar & banner status.
- `PATCH /v1/me/profile` (`AuthSessionGuard`, `AuthCsrfGuard("authenticated")`): enforces plain-text HTML/script/style rejection (`profile-validation.ts`), canonicalizes Instagram & TikTok URLs and strict Discord handles (rejecting `discord.gg` invites & URLs), creates an immutable `app.profile_revisions` snapshot, and submits through Phase 2 `ModerationGatewayService.submitContentForModeration()`. Synchronously approved edits promote atomically; pending/quarantined/rejected edits NEVER overwrite the published `app.profiles` fields (`applyProfileModerationOutcomeInTx` & worker `applyPhase3ProfilePromotion` handle deferred approval).
- `POST /v1/me/profile/avatar/initiate` & `POST /v1/me/profile/avatar/:mediaId/complete` (`AuthSessionGuard`, `AuthCsrfGuard("authenticated")`): wraps Phase 2 `MediaQuarantineService` for avatar uploads (`pending_avatar_media_id`); only promoted to `avatar_media_id` after moderation approval.
- `POST /v1/me/profile/banner/initiate` & `POST /v1/me/profile/banner/:mediaId/complete` (`AuthSessionGuard`, `AuthCsrfGuard("authenticated")`): wraps Phase 2 `MediaQuarantineService` for banner uploads (`pending_banner_media_id`); only promoted to `banner_media_id` after moderation approval.
- `GET /v1/me/privacy` & `PATCH /v1/me/privacy` (`AuthSessionGuard`, `AuthCsrfGuard("authenticated")`): reads and updates `app.privacy_settings` with server-enforced minor/unverified-adult caps (`computeEffectiveAgePermissions` — minors and unverified accounts cannot opt into `'public'` visibility, browse/search discovery, or public showcases).

### Social Graph, Top Friends, Favorites & Atomic Blocks (`/v1/friends*`, `/v1/me/top-friends`, `/v1/favorites*`, `/v1/blocks*`)

- `GET /v1/friends?page=&limit=`, `GET /v1/friends/requests/incoming`, `GET /v1/friends/requests/outgoing` (`AuthSessionGuard`): paginated friends and pending request queues.
- `POST /v1/friends/requests` (`AuthSessionGuard`, `AuthCsrfGuard("authenticated")`): advisory-locked pair serialization preventing reverse-pair race duplicates; enforces `friend_request_policy`, bidirectional blocks, and fail-closed adult→minor protection (`403 FRIEND_REQUEST_MINOR_PROTECTED`).
- `POST /v1/friends/requests/:requestId/accept`, `POST /v1/friends/requests/:requestId/reject`, `DELETE /v1/friends/requests/:requestId`, `DELETE /v1/friends/:targetUserId` (`AuthSessionGuard`, `AuthCsrfGuard("authenticated")`): state-validated request transitions and symmetric friendship removal (also removes Top Friends entries on unfriend).
- `PUT /v1/me/top-friends` (`AuthSessionGuard`, `AuthCsrfGuard("authenticated")`): sets ordered Top Friends (`0..8` confirmed friends in positions `1..8`).
- `GET /v1/favorites`, `POST /v1/favorites/:targetUserId`, `DELETE /v1/favorites/:targetUserId` (`AuthSessionGuard`, `AuthCsrfGuard("authenticated")`): private favorites enforcing visibility and bidirectional blocks.
- `GET /v1/blocks`, `POST /v1/blocks/:targetUserId`, `DELETE /v1/blocks/:targetUserId` (`AuthSessionGuard`, `AuthCsrfGuard("authenticated")`): atomic block creation severs any friendship, pending friend requests (both directions), Top Friends entries (both directions), and favorites (both directions) in a single PostgreSQL transaction.

### Discovery, Homepage Showcases & User Reports (`/v1/browse/members`, `/v1/search/members`, `/v1/landing/showcases`, `/v1/reports`)

- `GET /v1/browse/members?page=&limit=&sort=newest|username` (`OptionalAuthSessionGuard`): classic paginated member directory showing ONLY active, eligible verified-adult, `profile_visibility = 'public'`, `discoverable_in_browse = true` members, excluding blocked users (both directions) and suspended/terminated accounts.
- `GET /v1/search/members?q=&page=&limit=` (`OptionalAuthSessionGuard`): safe `ESCAPE '!'` LIKE search over `username`, `display_name`, and approved `bio` for `discoverable_in_search = true` public eligible members, excluding blocked/minors/suspended accounts.
- `GET /v1/landing/showcases` (`OptionalAuthSessionGuard`): returns `{ topProSupporters: { phase10Pending: true, items: [] }, newMembers: [...] }` — never fabricates Pro Supporters before Phase 10 and returns at most `3` real verified-adult opt-in completed members matching `REQ-LAND-008` (`NEW-MEMBER-WINDOW` default 7 days).
- `POST /v1/reports` (`AuthSessionGuard`, `AuthCsrfGuard("authenticated")`): submits confidential user/profile reports mapped onto Phase 1E `app.moderation_cases` and `app.moderation_reports` without exposing reporter identity to the reported member (`createdByUserId: null`).

## Phase 4 — Advanced Profile Studio & Isolated Sandbox Rendering (Local/CI Only)

All authenticated Studio writes enforce `AuthSessionGuard`, `AuthCsrfGuard("authenticated")`, `AccountEnforcementService` (`profile_editing` capability check on publish & restore), strict validation, AST sanitization (`parse5` + `css-tree`), and server-side asset/media entitlement checks.

### Profile Studio Authoring & Lifecycle (`/v1/profile/studio/*`)

- `GET /v1/profile/studio/state` (`AuthSessionGuard`): returns the creator's draft (`draftVersion`, `editorMode`, `canonicalDocumentJson`, `htmlSource`, `cssSource`), published layout summary, pending revision metadata, curated font list (`11` system fonts), decorative placement zones (`12`), protected host section rules, and policy budgets.
- `PUT /v1/profile/studio/draft` (`AuthSessionGuard`, `AuthCsrfGuard("authenticated")`): saves private draft with optimistic locking (`expectedDraftVersion`); returns `409 DRAFT_VERSION_CONFLICT` on stale tabs.
- `POST /v1/profile/studio/sync` (`AuthSessionGuard`, `AuthCsrfGuard("authenticated")`): executes deterministic bidirectional Visual↔Code sync (`visual_to_code` | `code_to_visual`) using the 4-tier code preservation model (`advancedCodeIslands`) and returns structured diagnostics.
- `POST /v1/profile/studio/preview` (`AuthSessionGuard`, `AuthCsrfGuard("authenticated")`): sanitizes and compiles draft/code into an ephemeral `app.sandbox_render_bundles` record (`15m` TTL) and returns a signed-capability `sandboxRenderUrl` pointing to `SANDBOX_ORIGIN/render/:token`.
- `POST /v1/profile/studio/publish` (`AuthSessionGuard`, `AuthCsrfGuard("authenticated")`): verifies `profile_editing` capability + strict custom media entitlements (`status = 'approved'`), compiles sanitized HTML/CSS, creates an immutable `app.profile_layout_revisions` snapshot, and routes through Phase 2 `ModerationGatewayService` (`profile_layout_html_css`) with monotonic `published_revision_number` promotion.
- `GET /v1/profile/studio/revisions` & `POST /v1/profile/studio/revisions/:revisionId/restore` (`AuthSessionGuard`, `AuthCsrfGuard("authenticated")` on restore): lists immutable revision history and restores any non-rejected/non-quarantined owner revision through capability checks, entitlement re-verification, and Phase 2 moderation.
- `POST /v1/profile/studio/reset-default` (`AuthSessionGuard`, `AuthCsrfGuard("authenticated")`): non-destructively deactivates `has_custom_layout` so the profile falls back to the accessible Courier New Standard Profile while preserving the revision archive and all user/social/profile data.
- `POST /v1/profile/studio/import` (`AuthSessionGuard`, `AuthCsrfGuard("authenticated")`): SpaceHey / legacy HTML+CSS diagnostic importer (`256 KiB` cap, `413 IMPORT_PAYLOAD_TOO_LARGE`), persists sanitized import diagnostics with 30-day retention (`app.profile_layout_imports`), optionally applies to draft.
- `GET /v1/profile/studio/export` (`AuthSessionGuard`): returns privacy-redacted portable JSON + sanitized HTML/CSS export (zero user IDs, emails, tokens, private URLs, or hostnames).

### Curated Starter Assets & Custom Studio Media (`/v1/profile/studio/assets*`, `/v1/profile/studio/media*`)

- `GET /v1/profile/studio/assets` (`AuthSessionGuard`): searches/filters 85 original `CC0-1.0` starter retro assets (`palette`, `background_pattern`, `gradient`, `css_graphic`, `divider`, `badge`) with per-user favorite flags.
- `POST|DELETE /v1/profile/studio/assets/:assetId/favorite` (`AuthSessionGuard`, `AuthCsrfGuard("authenticated")`): toggles per-user asset favorites.
- `GET /v1/profile/studio/media`, `POST /v1/profile/studio/media/uploads/initiate`, `POST /v1/profile/studio/media/uploads/:mediaId/complete` (`AuthSessionGuard`, `AuthCsrfGuard("authenticated")` on writes): custom studio image upload pipeline routed exclusively through Phase 2 S3 quarantine, magic-byte validation, `sharp` re-encoding/EXIF strip, and moderation.

### Public Layout Retrieval & Internal Sandbox Fetch (`/v1/users/:username/layout`, `/v1/internal/sandbox/bundles/:tokenHash`)

- `GET /v1/users/:username/layout` (`OptionalAuthSessionGuard`): enforces identical Phase 3 `ProfileVisibilityPolicyService.canViewProfile()` checks (returning `404 PROFILE_NOT_FOUND` on unauthorized/blocked/suspended targets), re-compiles on `CURRENT_SECURITY_POLICY_VERSION` drift, and mints a short-lived (`10m`) opaque capability URL to `SANDBOX_ORIGIN/render/:token`.
- `GET /v1/internal/sandbox/bundles/:tokenHash` (HMAC-SHA256 authenticated via `x-sandbox-key-id` + `x-sandbox-timestamp` + `x-sandbox-signature`, canonical `v1:<keyId>:<ts>:GET:<hash>`, zero session cookies): consumed solely by `apps/sandbox-renderer`; enforces strict 64-hex `tokenHash`, constant-time signature comparison, ±60s replay window, live target-user/session/visibility/asset revocation checks, and `410 GONE` on expired or revoked bundles.

## Phase 5 — Expanded Retro Asset Library & Community Layouts (Local/CI Only)

### Public & Authenticated Studio Asset Discovery & Streaming (`/v1/studio/*`)
- `GET /v1/studio/assets` (`OptionalAuthSessionGuard`): paginated (`24`/page default, max `120`) indexed query over 1,285 active approved assets with `assetType`, `category`, `aesthetic`, `dominantColor`, `collection`, `q` (safe `ESCAPE '!'`), `freeOnly`, `favoritesOnly`, `recentOnly`, `sort`.
- `GET /v1/studio/asset-categories` & `GET /v1/studio/asset-collections`: returns 28 creative categories and 8 curated official packs.
- `GET /v1/studio/assets/:slug`: returns full provenance, license, description, and `asset_versions` history.
- `GET /v1/studio/assets/:slug/file?variant=display|thumb`: verifies live `availability_status = 'active'` & `moderation_status = 'approved'` (immediate `404` on revocation) and streams verified WebP bytes from `bucketApproved` with `X-Content-Type-Options: nosniff`, `Cross-Origin-Resource-Policy: cross-origin`, `Cache-Control: no-store`.

### Community Layouts Library & Creator Submissions (`/v1/layouts/*`)
- `GET /v1/layouts` (`OptionalAuthSessionGuard`): paginated discovery (`tab=featured|official|popular|newest|favorites`, `category`, `aesthetic`, `q`), hiding suspended/terminated authors and mutually blocked users.
- `GET /v1/layouts/categories`, `GET /v1/layouts/:slug`, `GET /v1/layouts/:slug/source` (approved sanitized HTML/CSS + SHA-256 + referenced asset slugs only — zero private author data).
- `POST /v1/layouts/:slug/preview` (`OptionalAuthSessionGuard`): mints short-TTL (`3m`) synthetic-demo bundle (`sourceKind: "community_layout_preview"`).
- `POST /v1/layouts/:slug/apply` (`AuthSessionGuard`, `AuthCsrfGuard`): one-click apply with automatic pre-apply backup revision, non-destructive user-content merge, `derived_from_layout_id` provenance, deduplicated `community_layout_applications` (excluding self-apply), and optional `publishNow`.
- `POST|DELETE /v1/layouts/:slug/favorite` & `POST /v1/layouts/:slug/report` (creates real `app.moderation_cases` row).
- `GET /v1/layouts/mine`, `POST /v1/layouts/submissions`, `POST /v1/layouts/submissions/:layoutId/revisions`, `POST /v1/layouts/submissions/:layoutId/withdraw`, `POST /v1/layouts/submissions/:layoutId/retire`: enforces adult-only age band, active standing, 10/24h velocity limit, personal-data redactor, AST sanitization, impersonation scanner, prohibited duplicate SHA-256 block, Phase 2 Moderation Gateway, and mandatory `pending_human_review` hold.

### Administration Asset & Community Layout Governance (`/v1/admin/assets/*`, `/v1/admin/layouts/*`)
- Strictly gated by `AuthSessionGuard`, `RbacPermissionGuard`, live staff MFA, `AuthCsrfGuard` on writes, and Step-Up MFA (`requireStepUp: true`) on `assets.revoke` and `layouts.revoke`.
- `GET /v1/admin/assets/overview`, `GET /v1/admin/assets`, `PATCH /v1/admin/assets/:assetId` (`assets.manage`), `POST /v1/admin/assets/:assetId/revoke` (`assets.revoke`, Step-Up MFA).
- `GET /v1/admin/layouts/overview`, `GET /v1/admin/layouts`, `GET /v1/admin/layouts/:layoutId`, `POST /v1/admin/layouts/:layoutId/preview` (isolated `admin_layout_preview` token), `POST /v1/admin/layouts/:layoutId/decision` (`layouts.review`), `POST /v1/admin/layouts/:layoutId/feature` (`layouts.feature`), `POST /v1/admin/layouts/:layoutId/revoke` (`layouts.revoke`, Step-Up MFA), `POST /v1/admin/layouts/official` (`layouts.official.publish`).

## Phase 6 — Social Feed, Blogs, Bulletins, Notifications & 13-View Blogs Admin (Local/CI Only)

All authenticated writes enforce `AuthSessionGuard`, `AuthCsrfGuard("authenticated")`, `AccountEnforcementService`, Zod validation, `ContentVisibilityPolicyService`, and universal Phase 2 moderation. Unauthorized direct URLs return uniform `404`.

### Social Feed, Posts, Comments, Reactions, Hashtags & Search (`/v1/feed`, `/v1/posts/*`, `/v1/comments/*`, `/v1/hashtags/*`, `/v1/search/*`)
- `GET /v1/feed?tab=friends|explore|saved&cursor=&limit=`, `GET|PUT /v1/posts/draft`, `POST /v1/posts`, `GET|PATCH|DELETE /v1/posts/:id`
- `POST|DELETE /v1/posts/:id/reaction`, `POST|DELETE /v1/posts/:id/save`, `POST /v1/posts/:id/report`
- `GET|POST /v1/comments` (bounded 2-level `depth IN (0, 1)`), `PATCH|DELETE /v1/comments/:id`, `POST|DELETE /v1/comments/:id/reaction`, `POST /v1/comments/:id/report`
- `GET /v1/hashtags/:tag`, `GET /v1/search/posts`, `GET /v1/search/blogs`, `GET /v1/search/hashtags`

### Classic Blogs Ecosystem (`/v1/blogs/*`, `/v1/authors/*`, `/v1/me/blog-*`)
- `GET /v1/blogs?tab=top|recent|for_you|rising|subscriptions|friends|mine|saved|official&timeframe=today|week|month|all&category=&q=&page=`
- `GET /v1/blogs/categories` (all 41 canonical categories across 6 groups)
- `GET|PUT /v1/blogs/drafts`, `POST /v1/blogs`, `GET /v1/blogs/:slug`, `PATCH|DELETE /v1/blogs/:id`
- `GET /v1/blogs/:id/revisions`, `POST /v1/blogs/:id/revisions/:revisionId/restore`, `DELETE /v1/blogs/:id/schedule`
- `POST|DELETE /v1/blogs/:id/kudos`, `POST|DELETE /v1/blogs/:id/save`, `POST /v1/blogs/:id/reading-signal` (coarse buckets only), `POST /v1/blogs/:id/report`
- `POST|DELETE /v1/authors/:userId/subscribe`, `GET /v1/me/blog-subscriptions`, `GET|PATCH /v1/me/blog-preferences`

### Bulletins & Notifications (`/v1/bulletins/*`, `/v1/notifications/*`, `/v1/me/notification-preferences`)
- `GET /v1/bulletins?scope=friends|public|mine`, `POST /v1/bulletins`, `GET|DELETE /v1/bulletins/:id`, `POST /v1/bulletins/:id/read`, `POST /v1/bulletins/:id/report`
- `GET /v1/notifications` (live visibility & block revalidation; zero body leakage), `POST /v1/notifications/read`, `GET|PATCH /v1/me/notification-preferences`

### Social Content, Bulletins & 13-View Blogs Admin (`/v1/admin/content/*`, `/v1/admin/bulletins/*`, `/v1/admin/blogs/*`)
- `GET /v1/admin/content/overview`, `POST /v1/admin/content/posts/:id/moderate`, `POST /v1/admin/content/comments/:id/moderate`, `PATCH /v1/admin/content/hashtags/:id`
- `GET /v1/admin/bulletins`, `POST /v1/admin/bulletins/:id/moderate`
- 13-View Blogs Admin: `GET /v1/admin/blogs/overview`, `GET /v1/admin/blogs/list`, `POST /v1/admin/blogs/:id/review`, `GET /v1/admin/blogs/quality-assessments`, `GET|POST /v1/admin/blogs/quality-configs` (Step-Up MFA), `GET|POST /v1/admin/blogs/ranking-configs` (Step-Up MFA), `GET /v1/admin/blogs/fraud-signals`, `POST /v1/admin/blogs/fraud-signals/:id/resolve` (Step-Up MFA), `GET|POST|DELETE /v1/admin/blogs/featured`, `GET|PATCH /v1/admin/blogs/categories`, `GET /v1/admin/blogs/analytics`.

## Phase 9 — Trust, XP, Levels, Ranks, Achievements & Leaderboards (Local/CI Only)

Zero client-controlled XP award endpoints exist. All authenticated writes enforce `AuthSessionGuard`, `AuthCsrfGuard("authenticated")`, and server-authoritative validation.

### Member Progression, Achievements & Leaderboards (`/v1/progression/*`, `/v1/achievements/*`, `/v1/leaderboards/*`)
- `GET /v1/progression/me`, `GET /v1/progression/me/ledger`, `GET /v1/progression/me/eligibility`
- `PATCH /v1/progression/me/privacy` (adult age band required for `leaderboardOptIn: true`, returns `403` for minors/unverified)
- `PUT /v1/progression/me/featured-achievements` (enforces ownership -> `403` on unearned IDs, and rank slot cap `<= 8`)
- `GET /v1/progression/artwork/:slug` (streams deterministic 64×64 lossless CC0-1.0 PNG with `X-Content-Type-Options: nosniff`)
- `GET /v1/achievements?tab=all|mine|recent|in_progress|locked|hidden&category=&rarity=&q=`, `GET /v1/achievements/:slug` (masks unearned hidden medals; returns `observedCompletionRatePercent: null` when `<100` active users)
- `GET /v1/leaderboards`, `GET /v1/leaderboards/:boardKey?q=&page=&limit=&snapshotId=` (7 live boards with live bidirectional block, minor, suspension, and privacy re-filtering)

### 16-View Progression Administration (`/v1/admin/progression/*`)
- Strictly gated by deny-by-default `progression.*` RBAC permissions, live staff MFA, CSRF, and fresh Step-Up MFA on mutations; forbids self-award and self-grant (`403`); caps manual XP adjustments at `[-5000, +5000]`; records dual `audit_logs` + append-only `progression_admin_actions`:
- `GET /v1/admin/progression/overview`, `GET /v1/admin/progression/users`, `GET /v1/admin/progression/ledger`, `GET /v1/admin/progression/holds`
- `GET /v1/admin/progression/rules`, `POST /v1/admin/progression/rules/versions`
- `GET /v1/admin/progression/levels`, `POST /v1/admin/progression/levels/versions` (non-regressive grandfathering)
- `GET /v1/admin/progression/ranks`, `POST /v1/admin/progression/ranks/:rankId`
- `GET /v1/admin/progression/unlocks`, `POST /v1/admin/progression/unlocks/:unlockKey`
- `GET /v1/admin/progression/achievements`, `POST /v1/admin/progression/achievements/grant`, `POST /v1/admin/progression/achievements/revoke`, `POST /v1/admin/progression/achievements/:achievementId`, `GET /v1/admin/progression/artwork`
- `GET /v1/admin/progression/leaderboards`, `POST /v1/admin/progression/leaderboards/:boardKey/refresh`, `POST /v1/admin/progression/leaderboards/exclude`
- `GET /v1/admin/progression/fraud`, `POST /v1/admin/progression/fraud/:signalId/resolve`
- `POST /v1/admin/progression/adjustments`, `GET /v1/admin/progression/reconciliation`, `POST /v1/admin/progression/reconciliation/run`, `GET /v1/admin/progression/audit`.
