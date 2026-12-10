# Database Schema

PostgreSQL 16 + Drizzle ORM. UUID PKs (`gen_random_uuid()` / `defaultRandom()`). `timestamptz`. Migrations in `packages/db/migrations`.

## Conventions

- Money: integer minor units — never float  
- Passwords: Argon2id PHC strings in `credentials` only (`synthetic_disabled` permitted exclusively for non-authenticable local dev seed fixtures; structural DB format checks do **not** replace cryptographic verification)  
- Tokens at rest: **canonical 64-character lowercase hex SHA-256 digests (`^[0-9a-f]{64}$`) only** across `sessions`, `device_sessions`, `account_tokens`, `mfa_recovery_codes`, and `staff_invites`  
- Messages/evidence: app-layer encryption + KMS (future)  
- Profile docs: versioned JSONB + `schemaVersion` (future phases)  
- `date_of_birth` and `age_band` reconciled deterministically using an explicit evaluation date (`packages/db/src/age.ts`) + cross-field DB CHECK constraints (`user_age_state_consistency_chk`) — never relying on time-dependent SQL CHECK constraints or `{}` defaults  
- Every module implementation must declare FKs, uniques, checks, indexes, deletion behaviour, transactions  
- Username uniqueness via `username_normalized` (NFKC + lower, DB CHECK enforced)  
- Email uniqueness via `email_normalized` (trim + lower only; **no** provider-specific merging; at most one primary email per user via partial unique index)

## Phase tagging

| Tag | Meaning |
|---|---|
| **P1B ✓** | Implemented in Phase 1B migrations (`0000` + forward corrective `0001` & `0002`) |
| **P1** | Phase 1 (schema ready; behaviour later milestones) |
| **P2+** | Designed; implement with safety/social phases |

---

## Implemented in Phase 1B (**P1B ✓**)

### Migrations

| Migration | Purpose |
|---|---|
| `0000_famous_mongoose.sql` | Initial Phase 1B 26-table foundation (preserved unmodified) |
| `0001_phase1b_rev1_hardening.sql` | Phase 1B Revision 1 forward corrective hardening: age-state consistency & fail-closed defaults, canonical SHA-256 token digests, primary-email uniqueness, email-verification target binding, credential/session/token/MFA/staff-invite lifecycle CHECKs, audit/security/outbox structural & size CHECKs, and safe upgrade of legacy `0000` rows |
| `0002_phase1b_rev2_hardening.sql` | Phase 1B Revision 2 final targeted hardening (`REV1-01`, `REV1-05`): null-safe boolean & exact-key `age_restrictions` CHECK, policy CHECK rejecting permissive flags for minors/underage/unresolved/unverified-adult/manual-locked accounts, `failed`/`manual_review` eligibility CHECK, `verified_assurance_record_id` composite FK to `age_assurance_records(id,user_id,status)`, and bounded format CHECKs on `request_id`, `source_context`, `ip`, `country_approx`, and `idempotency_key` |
| `0003_phase1bs_app_schema.sql` | Phase 1B-S Stage A dedicated PostgreSQL `app` schema isolation (relocates all 26 tables, constraints, indexes, and sequences out of `public` into `app`) |
| `0004_phase1c2_auth_sessions.sql` | Phase 1C Stage 1C.2 local-only forward migration (never executed against hosted Supabase): adds `session_scope`, `last_reauthenticated_at`, `device_summary`, and `country_approx` columns with explicit CHECK constraints (`sessions_scope_chk`, `sessions_reauth_chk`, `sessions_device_summary_chk`, `sessions_country_approx_chk`) and partial index `sessions_user_active_created_idx` on `app.sessions`. Requires **zero** runtime role privilege changes (`retro_api_runtime` already holds table-level DML on `app.sessions`; `retro_worker_runtime` column-level grants remain strictly restricted to the original 4 non-sensitive columns; `retro_ops_readonly` remains denied). |
| `0005_phase1c3_email_change_tokens.sql` | Phase 1C Stage 1C.3 local-only forward migration (never executed against hosted Supabase): extends `account_tokens_purpose_chk` and `account_tokens_email_binding_chk` on `app.account_tokens` so `'email_change_verification'` is strictly isolated from `'email_verification'` and `'password_recovery'` while enforcing immutable `(target_email_id, target_email_normalized)` binding for both email token purposes. Requires **zero** runtime role privilege changes. |
| `0006_phase1d_rbac_mfa.sql` | Phase 1D local-only forward migration (never executed against hosted Supabase): adds `app.mfa_challenges`, `app.investigation_access_grants`, and `last_used_totp_step` / staff-tier session CHECKs (`28` `app` tables total). |
| `0007_phase1e_account_safety.sql` | Phase 1E local-only forward migration (never executed against hosted Supabase): adds `app.account_enforcements`, `app.moderation_cases`, `app.moderation_reports`, `app.moderation_evidence_items`, `app.evidence_access_history` (append-only for runtime roles), `app.appeals`, and `app.account_abuse_signals` (`35` `app` tables total). |
| `0008_phase1g_retention_purge_and_grants.sql` | Phase 1G local-only forward migration (never executed against hosted Supabase): extends `investigation_grants_scope_chk` to include `'moderation_evidence'`; adds `legal_hold`, `legal_hold_reason`, `legal_hold_set_by_user_id`, and `legal_hold_set_at` + partial retention index (`WHERE legal_hold = false`) on `app.account_abuse_signals` and legal-hold attribution columns + partial retention index on `app.moderation_evidence_items`; paired with column-level `retro_worker_runtime` retention purge grants (zero `SELECT` on `storage_ref`, `INSERT`-only on `app.audit_logs`). |
| `0009_phase2_universal_moderation.sql` | Phase 2 local-only forward migration (never executed against hosted Supabase): adds 9 `app` moderation & media quarantine tables (`moderation_filter_dictionaries`, `moderation_filter_rules`, `moderation_link_allowlist`, `moderation_items`, `moderation_item_revisions`, `moderation_jobs`, `moderation_decisions`, `media_objects`, `media_derivatives`) with strict lifecycle/state/ordinarily-exempt-profanity CHECKs, partial active-dictionary/claim/orphan/retention indexes, database-enforced **append-only** grants on `app.moderation_decisions` (`SELECT, INSERT` only for `retro_api_runtime` and `retro_worker_runtime`; zero `UPDATE`/`DELETE`), and strict least-privilege `retro_worker_runtime` grants. Total at Phase 2: 10 migrations (`0000`–`0009`), 44 `app` tables, 0 `public` tables. |
| `0010_phase3_profiles_and_social.sql` | Phase 3 local-only forward migration (never executed against hosted Supabase): expands `app.privacy_settings` with fail-closed profile visibility, discovery, friend-request policy, friends-list visibility, online/last-online, and view-counter toggles; adds 9 `app` profile & social tables (`profiles`, `profile_sections`, `profile_revisions`, `profile_social_handles`, `friend_requests` with bidirectional active-pair partial unique index, `friendships` with `user_low_id < user_high_id`, `featured_friends` `1..8`, `favorites`, `user_blocks`) with least-privilege `retro_api_runtime` and promotion-scoped `retro_worker_runtime` grants. Total: **11 migrations (`0000`–`0010`), 53 `app` tables, 0 `public` tables**. |

### Identity & Foundation Tables (26)

| Table | Purpose |
|---|---|
| `users` | Internal id, `public_account_id`, username, normalized username (CHECK), display name, account lifecycle timestamps (CHECK) |
| `reserved_usernames` | Platform-reserved normalized username blocks (CHECK) |
| `user_emails` | Email identities (normalized unique, single primary per user partial unique index, verification timestamp CHECK) |
| `credentials` | Argon2id password hashes only (separate from profile; non-negative `failed_login_count`, `password_algo` allowlist, structural format CHECK) |
| `sessions` | Opaque sessions; SHA-256 `token_hash` (CHECK); `idle_expires_at <= absolute_expires_at` ordering & revocation CHECKs |
| `device_sessions` | Device SHA-256 token hashes + timestamp CHECKs |
| `account_tokens` | Unified email verify / password recovery / account recovery (SHA-256 hashed, single-use atomic consumption, immutable `target_email_id` + `target_email_normalized` binding for `email_verification`, lifecycle CHECKs) |
| `mfa_factors` | MFA enrollment foundation (`secret_encrypted` + `key_version` pairing CHECK, timestamp CHECKs) |
| `mfa_recovery_codes` | Canonical SHA-256 hashed recovery codes only + `used_at` CHECK |
| `user_age_state` | DOB (`>= 1900-01-01`) + eligibility (`eligible_16_plus`, `rejected_underage`, `unresolved`) + band (`underage`, `minor_16_17`, `adult`, `unknown`) + cross-field & assurance consistency CHECKs + `verified_assurance_record_id` composite FK to `age_assurance_records(id,user_id,status)` + confidence (`0..100`) + null-safe boolean exact-key & fail-closed policy CHECKs on `age_restrictions` |
| `age_assurance_records` | Assurance attempt history (`status` CHECK, `confidence` `0..100` CHECK, bounded object `evidence_meta`) |
| `legal_policies` | Policy type/version catalogue |
| `legal_consent_records` | Acceptances / withdrawal / supersession |
| `permissions` / `roles` / `role_permissions` / `user_roles` / `role_assignment_history` | Deny-by-default RBAC foundation |
| `staff_invites` | Staff invite SHA-256 token hashes + `revoked_at`/`revoked_by_user_id` + lifecycle CHECKs |
| `security_events` | Security event stream (non-privileged; namespaced category, outcome allowlist, bounded 16 KB JSON object `meta` CHECK + validated writer) |
| `audit_logs` | Privileged admin audit foundation (namespaced category, outcome allowlist, bounded 16 KB JSON object `meta` CHECK + append-only runtime DB role grants + validated writer) |
| `outbox_events` | Transactional outbox (namespaced `event_type`, `payload_version >= 1`, `attempt_count >= 0`, bounded 64 KB JSON object `payload`, lifecycle & `last_error` length CHECKs + validated writer) |
| `branding_config` / `platform_settings` | Config key/value |
| `privacy_settings` | Protective defaults (`false`) privacy flags (expand Phase 3) |
| `data_deletion_requests` | Deletion lifecycle stub |

### Entity relationship (Phase 1B)

```mermaid
erDiagram
  users ||--o{ user_emails : has
  users ||--o| credentials : has
  users ||--o{ sessions : has
  users ||--o{ device_sessions : has
  users ||--o{ account_tokens : has
  user_emails ||--o{ account_tokens : verifies
  users ||--o{ mfa_factors : has
  users ||--o{ mfa_recovery_codes : has
  users ||--o| user_age_state : has
  users ||--o{ age_assurance_records : has
  users ||--o{ legal_consent_records : accepts
  legal_policies ||--o{ legal_consent_records : versioned
  users ||--o{ user_roles : assigned
  roles ||--o{ user_roles : grants
  roles ||--o{ role_permissions : includes
  permissions ||--o{ role_permissions : key
  users ||--o{ security_events : about
  users ||--o{ audit_logs : actor_or_target
  users ||--o| privacy_settings : has
  users ||--o{ data_deletion_requests : requests
```

### Deviations from earlier draft notes

| Draft | Phase 1B decision |
|---|---|
| Separate `email_verification_tokens` / `password_reset_tokens` | Unified `account_tokens.purpose` with immutable `target_email_id`/`target_email_normalized` binding for `email_verification` |
| DOB on `users` | Moved to `user_age_state` for access-boundary clarity |
| `citext` columns | `text` + normalized uniqueness columns with DB CHECK constraints |
| UUIDv7 | UUID v4 via `gen_random_uuid()` for now; revisit if ordering needed |

### Constraints & indexes (highlights)

- Unique: `users.username_normalized`, `users.public_account_id`, `user_emails.email_normalized`, partial unique `user_emails_one_primary_per_user_uidx` (`WHERE is_primary = true`), `sessions.token_hash`, `device_sessions.device_token_hash`, `account_tokens.token_hash`, `mfa_recovery_codes.code_hash`, `staff_invites.token_hash`, active `user_roles(user_id, role_id)`, `outbox_events.event_id`, partial unique `outbox_events.idempotency_key`  
- Checks: account status & lifecycle, normalized username/email, credential algo/format/counter, canonical SHA-256 token digests, session expiry/revocation ordering, account token lifecycle & email binding, MFA secret/key pairing, staff invite lifecycle, age eligibility/band cross-field consistency/confidence/DOB floor/protective restrictions JSON, audit/security/outbox namespaces/outcomes/sizes/retries/versions/lifecycle  
- FK `onDelete: restrict` for security-sensitive ownership (credentials, sessions, age, email verification targets, etc.)  
- Audit actor/target FKs use `set null` so audit rows outlive account deletion  

---

## Planned (not in 1B migrations)

### Profiles & social (**P3+**)

`profiles`, `profile_documents`, `profile_versions`, `profile_publications`, `friend_requests`, `friendships`, `blocks`, `favorites`, `featured_friends`, `social_handles`

### Content / forums / communities / messaging / blogs (**P6–P8**)

Module-specific tables when those phases begin — **not** created early in Phase 1B migrations.

#### Planned Blogs domain blueprint (**P6+**, per `BLOGS_SPECIFICATION.md` §14 — zero Phase 1B migrations)

Planned entities covering all 19 data domains:
- `blogs`, `blog_revisions`, `blog_drafts` (private drafts; version history; publication state + visibility `public` | `friends_only` | `private`)
- `blog_categories` (centrally managed; `staff_restricted` flag for Official Announcements; 41 proposed seeds), `blog_hashtags`
- `blog_media_references` (linked to approved quarantine-pipeline media), `blog_kudos`, `blog_comments`, `blog_author_subscriptions`, `blog_saved_entries`
- `blog_quality_assessments` (deterministic + AI structured signals, confidence, reason codes, weight version), `blog_ranking_snapshots` (timeframe-scoped organic snapshots + config version), `blog_engagement_fraud_signals`, `blog_reading_aggregates` (privacy-conscious aggregates)
- Integrations with central tables: `moderation_decisions`, `xp_events` (audited reversals), `audit_logs`, and `outbox_events` (atomic publication, revision re-moderation, quarantine propagation, ranking refresh).

Planned constraints & operational rules: unique category slugs, unique `(user_id, blog_id)` kudos/saves, unique `(subscriber_id, author_id)` subscriptions with no self-subscribe, `onDelete: restrict` for audit/evidence integrity, composite discovery indexes, classic pagination, visibility/minor/block-scoped cache keys with immediate invalidation on quarantine/removal/block, and legal-hold-aware deletion.

### Creative (**P5**) / Progression & billing (**P9–P10**) / Safety (**P2+**)

As previously listed (`creative_assets`, `xp_events`, `moderation_cases`, `punishments`, `legal_holds`, …).

---

## Punishments vs user.status (future)

- `punishments` rows are source facts (Phase 2+).  
- `users.account_status` is a projection updated with enforcement transactions.

## Encryption / KMS

Document key IDs for: MFA secrets, message bodies, evidence blobs. Rotate-capable. App never logs plaintext. MFA enrollment blocked until real KMS exists.

## Deletion behaviour

User delete → scheduled anonymisation respecting legal holds. Soft delete ≠ lawful erasure. Audit/security retention separate. Uncontrolled cascading deletes of security/audit rows are avoided.

## Phase 1C Forward Migrations (`0004` & `0005` Implemented Locally Only)

- **Stage 1C.1:** **Zero** database migrations; reuses the approved 26-table `app` schema (`0000`–`0003`) unmodified.
- **Stage 1C.2 local forward migration (`0004_phase1c2_auth_sessions.sql`, local/CI only — NEVER executed against hosted Supabase without explicit owner approval):**
  - Preserves migrations `0000`–`0003` verbatim and operates strictly within dedicated schema `app`.
  - Adds `session_scope` (`'standard' | 'restricted_appeals'`, default `'standard'`), nullable `last_reauthenticated_at` (`>= created_at` when non-null, backfilled to `created_at` for existing rows), `device_summary` (`1..128` chars when non-null), `country_approx` (`^[A-Z]{2}$` when non-null), and partial index `sessions_user_active_created_idx (user_id, created_at DESC) WHERE revoked_at IS NULL`.
  - **Runtime privilege impact:** **None.** `retro_api_runtime` already possesses table-level `SELECT, INSERT, UPDATE, DELETE` on `app.sessions`, while `retro_worker_runtime` retains strict column-level grants (`id, idle_expires_at, absolute_expires_at, revoked_at` only) and `retro_ops_readonly` retains zero access to `app.sessions`.
- **Stage 1C.3 local forward migration (`0005_phase1c3_email_change_tokens.sql`, local/CI only — NEVER executed against hosted Supabase without explicit owner approval):**
  - Preserves migrations `0000`–`0004` verbatim and operates strictly within dedicated schema `app`.
  - Extends `account_tokens_purpose_chk` and `account_tokens_email_binding_chk` on `app.account_tokens` to support `'email_change_verification'` with immutable `(target_email_id, target_email_normalized)` binding isolated from `'email_verification'` and `'password_recovery'`.
  - **Runtime privilege impact:** **None.** Verified on both PostgreSQL `16.6` and PostgreSQL `17.12` (fresh `0000 -> 0005`, upgrade `0004 -> 0005`, reset-rebuild, concurrency, and restricted `retro_migrator` execution).

## Phase 1D Forward Migration (`0006` Implemented Locally Only)

- **Phase 1D local forward migration (`0006_phase1d_rbac_mfa.sql`, local/CI only — NEVER executed against hosted Supabase without explicit owner approval):**
  - Preserves migrations `0000`–`0005` verbatim and operates strictly within dedicated schema `app` (`28` total tables in `app`).
  - Extends `app.mfa_factors` with `last_used_totp_step bigint` (`>= 0`, monotonic RFC 6238 TOTP replay prevention) and `label text` (`1..64` chars).
  - Adds `app.mfa_challenges` (purpose-bound `'mfa_login_verify' | 'mfa_enrollment_required'`, SHA-256 `token_hash`, `attempt_count <= max_attempts`, `expires_at > created_at`, mutually exclusive `consumed_at` / `revoked_at`).
  - Extends `app.sessions` with `session_privilege_tier` (`'user' | 'staff'`, default `'user'`), `mfa_verified_at` (with DB CHECK `session_privilege_tier <> 'staff' OR mfa_verified_at IS NOT NULL`), and `last_step_up_at` (`>= created_at`).
  - Adds `app.investigation_access_grants` (foundational time-boxed, case-documented grants for `'private_messages' | 'age_assurance_evidence' | 'security_records'`, mutually exclusive `revoked_at`, `expires_at > created_at`).
  - **Runtime privilege impact:** `retro_api_runtime` receives least-privilege `SELECT, INSERT, UPDATE, DELETE` on `app.mfa_challenges` and `app.investigation_access_grants`; `retro_worker_runtime` and `retro_ops_readonly` retain **zero** access to MFA factors, recovery codes, challenges, or investigation grants. Verified on PostgreSQL `16.6` and `17.12`.

## Phase 1E Forward Migration (`0007` Implemented Locally Only)

- **Phase 1E local forward migration (`0007_phase1e_account_safety.sql`, local/CI only — NEVER executed against hosted Supabase without explicit owner approval):**
  - Preserves migrations `0000`–`0006` verbatim and operates strictly within dedicated schema `app` (**35** total tables in `app`, **8** migration journal entries).
  - Adds **7** account-safety and case-management tables:
    1. `app.moderation_cases` — case lifecycle (`open`, `under_review`, `escalated`, `resolved`, `closed`), severity class (`moderate`, `critical`), priority (`low`, `normal`, `high`, `urgent`), assigned reviewer, reviewer notes, unique `case_ref`.
    2. `app.moderation_reports` — structured user/content/resource reports linked to cases without exposing reporter identities to subjects.
    3. `app.moderation_evidence_items` — retention-limited evidence references (`retention_expires_at > created_at`; permanent retention by default prohibited), SHA-256 digest validation, redacted summaries, optional legal hold.
    4. `app.evidence_access_history` — **append-only** immutable inspection audit trail linked to `case_id`, `evidence_item_id`, `actor_user_id`, and `grant_id` (`retro_api_runtime` granted `SELECT, INSERT` only — `UPDATE`/`DELETE` denied at PostgreSQL role level).
    5. `app.account_enforcements` — source-of-truth multi-punishment ledger supporting overlapping `warning`, `temporary_mute`, `extended_mute`, `emergency_restriction`, `temporary_suspension`, `indefinite_suspension`, and `account_termination`, strict `ends_at`/`reversed_at`/`expired_at` CHECK constraints, unique `decision_ref`, and partial unique `(case_id, enforcement_type, dedupe_key)` idempotency. `app.users.account_status` is strictly derived from all active rows via precedence (`account_termination > indefinite_suspension / temporary_suspension > emergency_restriction / extended_mute / temporary_mute > warning > active`).
    6. `app.account_appeals` — formal appeal lifecycle (`submitted`, `under_review`, `accepted`, `rejected`, `withdrawn`), one open appeal per enforcement partial unique index, independent reviewer enforcement, explicit `content_restoration_eligibility` (`deferred_future_phase` — no premature claim that unimplemented Phase 3–8 content systems are restored).
    7. `app.account_abuse_signals` — retention-limited privacy-conscious abuse & evasion signals (`shared_network_hint`, `rate_limit_abuse`, `suspicious_registration`, `enforcement_evasion_indicator`, `security_incident_escalation`) with explicit DB CHECK disallowing automated bans from shared-IP signals alone (`auto_ban_prohibited` model).
  - **Runtime privilege impact:** `retro_api_runtime` receives least-privilege `SELECT, INSERT, UPDATE, DELETE` on operational safety tables and strictly `SELECT, INSERT` on append-only `app.evidence_access_history` (plus `app.audit_logs` and `app.security_events`); `retro_worker_runtime` and `retro_ops_readonly` retain **zero** access to private evidence, appeals, or credentials. Verified on PostgreSQL `16.6` and `17.12`.

## Phase 3 Forward Migration (`0010` Implemented Locally Only)

- **Phase 3 local forward migration (`0010_phase3_profiles_and_social.sql`, local/CI only — NEVER executed against hosted Supabase without explicit owner approval):**
  - Preserves migrations `0000`–`0009` verbatim and operates strictly within dedicated schema `app` (**53** total tables in `app`, **11** migration journal entries, **0** tables in `public`).
  - Expands `app.privacy_settings` with fail-closed protective columns (`profile_visibility` default `'friends_only'`, `discoverable_in_browse` default `false`, `discoverable_in_search` default `false`, `friend_request_policy` default `'everyone'`, `friends_list_visibility` default `'friends_only'`, `show_online_status` default `false`, `show_last_online` default `false`, `show_view_counter` default `false`) plus explicit CHECK constraints.
  - Adds **9** standard profile & social graph tables:
    1. `app.profiles` — published approved profile projection (`bio`, `headline`, `mood`, `quote`, `location_text`, `avatar_media_id`, `pending_avatar_media_id`, `banner_media_id`, `pending_banner_media_id`, `published_revision_id`, `view_count`, `last_online_at`, `profile_completed_at`).
    2. `app.profile_sections` — ordered approved standard interest/about sections (`general`, `music`, `movies`, `television`, `books`, `heroes`, `about`, `who_id_like_to_meet`), unique `(user_id, section_key)`.
    3. `app.profile_revisions` — immutable moderated edit snapshots (`revision_number`, `moderation_item_id`, `moderation_status`, `payload_jsonb`, `published_at`); unapproved/rejected/quarantined edits never overwrite `app.profiles`.
    4. `app.profile_social_handles` — approved social handles (`instagram`, `tiktok`, `discord`) with canonical platform URL/handle checks rejecting Discord invite URLs.
    5. `app.friend_requests` — incoming/outgoing requests (`pending`, `accepted`, `rejected`, `cancelled`) with `requester_user_id <> recipient_user_id` CHECK and partial unique pair index `friend_requests_active_pair_uidx (LEAST(requester_user_id, recipient_user_id), GREATEST(requester_user_id, recipient_user_id)) WHERE status = 'pending'` preventing concurrent reverse-pair race duplicates.
    6. `app.friendships` — symmetric accepted friendships enforced via canonical `user_low_id < user_high_id` unique pair constraint.
    7. `app.featured_friends` — user-ordered Top Friends (`position 1..8`) with unique `(owner_user_id, friend_user_id)` and `(owner_user_id, position)`.
    8. `app.favorites` — private favorite members (`user_id <> target_user_id`, unique pair).
    9. `app.user_blocks` — bidirectional enforcement blocks (`blocker_user_id <> blocked_user_id`, unique pair).
  - **Runtime privilege impact:** `retro_api_runtime` receives `SELECT, INSERT, UPDATE, DELETE` on the 9 new Phase 3 tables; `retro_worker_runtime` receives minimal promotion-only grants (`SELECT, UPDATE` on `profiles` and `profile_revisions`; `SELECT, INSERT, UPDATE, DELETE` on `profile_sections` and `profile_social_handles`; column-scoped `SELECT (id, display_name), UPDATE (display_name, updated_at)` on `users`) with **zero** access to credentials, sessions, DOB, emails, private blocks/favorites, or moderation evidence; `retro_ops_readonly` retains read-only access to non-PII tables only. Verified on PostgreSQL `16.6` and `17.12` (fresh `0000->0010`, upgrade `0000..0003->0010`, concurrency, reset-rebuild, and restricted `retro_migrator`).

## Phase 4 Forward Migration (`0011` Implemented Locally Only)

- **Phase 4 local forward migration (`0011_phase4_profile_studio.sql`, local/CI only — NEVER executed against hosted Supabase without explicit owner approval):**
  - Preserves migrations `0000`–`0010` verbatim and operates strictly within dedicated schema `app` (**60** total tables in `app`, **12** migration journal entries `0000`–`0011`, **0** tables in `public`).
  - Adds **7** Profile Studio & sandbox rendering tables:
    1. `app.profile_layout_assets` — 85 original `CC0-1.0` curated starter retro assets (`palette`, `background_pattern`, `gradient`, `css_graphic`, `divider`, `badge`) with explicit `license_code`, `provenance_author`, `provenance_source`, and pure structured `spec_json` (zero external URLs).
    2. `app.user_favorite_assets` — composite PK `(user_id, asset_id)` per-user favorites.
    3. `app.profile_layouts` — live layout projection per user (`has_custom_layout`, `published_revision_id`, monotonic `published_revision_number`, `latest_revision_number`, `reset_to_default_at`).
    4. `app.profile_layout_drafts` — private owner-only draft workspace (`draft_version` optimistic lock, `editor_mode`, `canonical_document_json`, `html_source`, `css_source`, `asset_refs_json`, `last_validation_json`).
    5. `app.profile_layout_revisions` — immutable moderated revision archive (`revision_number`, `status`, `moderation_item_id`, `canonical_document_json`, `sanitized_html`, `sanitized_css`, `security_policy_version`, `published_at`).
    6. `app.profile_layout_imports` — SpaceHey/legacy import diagnostic history with `retention_expires_at` (`30d` default) and `legal_hold`.
    7. `app.sandbox_render_bundles` — ephemeral SHA-256 `token_hash`-keyed pre-sanitized render bundles (`source_kind`, `sanitized_html`, `sanitized_css`, `security_policy_version`, `expires_at`) consumed exclusively by `apps/sandbox-renderer` over HMAC-signed internal API calls.
  - **Runtime privilege impact:**
    - `retro_api_runtime` receives `SELECT, INSERT, UPDATE, DELETE` on all 7 Phase 4 tables.
    - `retro_worker_runtime` receives **zero** access to private `app.profile_layout_drafts` and `app.user_favorite_assets`, minimal promotion grants (`SELECT, INSERT, UPDATE` on `app.profile_layouts`; `SELECT, UPDATE` on `app.profile_layout_revisions`), and strictly column-scoped retention-purge grants (`SELECT (id, expires_at), UPDATE (id), DELETE` on `app.sandbox_render_bundles`; `SELECT (id, legal_hold, retention_expires_at), UPDATE (id), DELETE` on `app.profile_layout_imports`).
    - `retro_ops_readonly` receives read-only access only to curated `app.profile_layout_assets` and aggregate/non-private `app.profile_layouts` / `app.profile_layout_revisions` metadata (zero access to private drafts or raw import payloads).
  - Verified on PostgreSQL `16.6` and `17.12` (fresh `0000->0011`, upgrade `0000..0003->0011`, concurrency, reset-rebuild, least-privilege role enforcement, and restricted `retro_migrator`).

## Phase 4 Security Closure (`0012`) & Phase 5 Forward Migration (`0013` — Local/CI Only)

- **Migration `0012_phase4_security_closure.sql` (merged into `main` at `v0.5.0-profile-studio`):**
  - Adds `revoked_at`, `owner_session_id`, and `asset_refs_json` (JSONB array CHECK) to `app.sandbox_render_bundles` for instant bundle invalidation, live session re-checks, and asset revocation checks.
- **Migration `0013_phase5_assets_and_community_layouts.sql` (local/CI only — NEVER executed against hosted Supabase without explicit owner approval):**
  - Preserves migrations `0000`–`0012` verbatim and operates strictly within dedicated schema `app` (**69** total tables in `app`, **14** migration journal entries `0000`–`0013`, **0** tables in `public`).
  - Expands `app.profile_layout_assets` (`description`, `sha256_hash`, `thumbnail_storage_key`, `license_evidence_url`, `attribution_required`, `revocation_reason`, `revoked_at`, `created_by_user_id`, `'texture'` type, `'system_reference'` source, GIN tags index, composite catalog index) and `app.moderation_items` (`'community_layout_submission'`, `'studio_asset_submission'`).
  - Links `app.profile_layout_drafts` & `app.profile_layout_revisions` (`derived_from_layout_id`, `derived_from_layout_revision_id`) and expands `app.sandbox_render_bundles` (nullable `target_user_id`, `community_layout_id`, `community_layout_revision_id`, `'community_layout_preview'`, `'admin_layout_preview'`).
  - Adds **9** new `app` tables:
    1. `app.creative_categories` — 28 curated asset/layout categories.
    2. `app.asset_collections` & 3. `app.asset_collection_items` — 8 official curated asset packs.
    4. `app.asset_versions` — versioned asset provenance & SHA-256 history.
    5. `app.community_layouts` — official & community reusable layouts with anti-gaming counters (`qualified_apply_count`, `favorites_count`, `popularity_score`).
    6. `app.community_layout_revisions` — immutable moderated revisions (`payload_sha256`, `security_policy_version`, `required_asset_slugs`, `reviewer_user_id`, `reviewer_notes`).
    7. `app.community_layout_favorites` — unique `(user_id, layout_id)` favorites.
    8. `app.community_layout_applications` — unique `(user_id, layout_id)` application provenance (`backup_revision_id`, `is_self_apply`).
    9. `app.security_revocations` — immutable security revocation & fallback propagation ledger (`scope`, `target_id`, `target_slug`, `affected_profiles_count`, `revoked_bundles_count`, `processed_at`).
  - **Runtime privilege impact:** Least-privilege grants verified across `retro_api_runtime`, `retro_worker_runtime` (column-scoped `sandbox_render_bundles` `SELECT`/`UPDATE(revoked_at)`/`DELETE`, popularity & revocation propagation, zero access to private drafts/credentials), and `retro_ops_readonly` on PostgreSQL `16.6` and `17.12`.

## Phase 5 Closure (`0014`) & Phase 6 Forward Migration (`0015` — Local/CI Only)

- **Migration `0014_phase5_closure_hardening.sql` (merged into `main` at `v0.6.0-creative-ecosystem`):**
  - Adds derived-layout & asset-slug GIN indexes (`profile_layout_revisions_derived_layout_idx`, `community_layout_revisions_assets_gin_idx`) and `has_published_derived_profile` boolean on `app.community_layout_applications`.
- **Migration `0015_phase6_social_feed_blogs_bulletins.sql` (local/CI only — NEVER executed against hosted Supabase without explicit owner approval):**
  - Preserves migrations `0000`–`0014` verbatim and operates strictly within dedicated schema `app` (**101** total tables in `app`, **16** migration journal entries `0000`–`0015`, **0** tables in `public`).
  - Alters `app.media_objects` to add `asset_purpose` (`CHECK` allowlist: `profile_avatar`, `profile_banner`, `studio_asset`, `post_image`, `blog_cover`, `blog_inline`, `bulletin_image`) and expands `app.moderation_items` `content_type` for `blog_comment` and `bulletin_reply`.
  - Adds **32** normalized Phase 6 social, blog, bulletin, and notification tables in schema `app` with strict FKs, `CHECK` constraints (including quality/ranking weight `sum = 100`), GIN `tsvector` search indexes, and keyset cursor indexes:
    - **Posts & Feed:** `app.posts`, `app.post_revisions`, `app.post_drafts`, `app.post_media`, `app.saved_posts`
    - **Unified Comments & Reactions:** `app.content_comments`, `app.content_comment_revisions`, `app.content_reactions`
    - **Hashtags:** `app.hashtags`, `app.content_hashtags`
    - **Blogs (19 §14 domains):** `app.blog_categories` (41 seeded canonical categories across 6 groups), `app.blogs`, `app.blog_revisions`, `app.blog_drafts`, `app.blog_media`, `app.blog_subscriptions`, `app.blog_kudos`, `app.saved_blogs`, `app.blog_quality_configs`, `app.blog_quality_assessments`, `app.blog_ranking_configs`, `app.blog_ranking_snapshots`, `app.blog_reading_aggregates`, `app.blog_engagement_fraud_signals`, `app.blog_featured_entries`, `app.user_blog_preferences`
    - **Bulletins & Notifications:** `app.bulletins`, `app.bulletin_revisions`, `app.bulletin_media`, `app.bulletin_reads`, `app.notifications`, `app.notification_preferences`
  - **Runtime privilege impact:** `retro_worker_runtime` has **ZERO** SQL grants on `app.post_drafts` and `app.blog_drafts` (verified by permission-denied integration test), targeted promotion/quality/ranking/expiry/notification grants (including `DELETE` on `app.blog_ranking_snapshots` for atomic refresh), and zero access to credentials or private moderation evidence. Verified on PostgreSQL `16.6` and `17.12`.
- **Migration `0016_phase6_closure_hardening.sql` (Phase 6 Security Closure, `v0.7.0-social-content` — local/CI only; hosted Supabase untouched):**
  - Preserves migrations `0000`–`0015` verbatim (**103** total tables in `app`, **17** migration journal entries `0000`–`0016`, **0** tables in `public`).
  - Adds `bulletin_revisions.media_ids_json`, `user_blog_preferences.muted_author_ids_json`, `content_hashtags.is_public_eligible` (+ partial/composite index `content_hashtags_public_idx`), `app.blog_reading_signal_dedupes` (daily HMAC anti-inflation dedupe), and `app.blog_kudos_toggle_events` (add/remove churn ledger).
  - Expands least-privilege `retro_worker_runtime` grants strictly to column-scoped revision status updates, media join maintenance, featured/notification cleanup, and fraud/standing/age reads while keeping **ZERO** grants on `app.post_drafts` and `app.blog_drafts`.

## Phase 7 Classic Forums (`0017`) & Phase 8 Messaging & Communities (`0018` — Local/CI Only)

- **Migration `0017_phase7_classic_forums.sql` (merged into `main` at `v0.8.0-classic-forums`):**
  - Adds classic forums tables (`app.forum_categories`, `app.forums`, `app.forum_topics`, `app.forum_topic_revisions`, `app.forum_topic_media`, `app.forum_replies`, `app.forum_reply_revisions`, `app.forum_reply_media`, `app.forum_polls`, `app.forum_poll_options`, `app.forum_poll_votes`, `app.forum_subscriptions`, `app.forum_favorites`, `app.forum_reactions`, `app.forum_signatures`) and extends `app.notifications` / `app.notification_preferences` for forum events.
- **Migration `0018_phase8_messaging_and_communities.sql` (local/CI only — NEVER executed against hosted Supabase without explicit owner approval):**
  - Preserves migrations `0000`–`0017` verbatim (**19** migration journal entries `0000`–`0018`, **0** tables in `public`).
  - Extends `app.privacy_settings` with 7 Phase 8 controls (`private_mail_policy`, `instant_message_policy`, `message_request_policy`, `group_chat_invite_policy`, `community_invite_policy`, `typing_indicators_enabled`, `read_receipts_enabled`), extends `app.notification_preferences` with 6 Phase 8 controls (`in_app_private_mail`, `in_app_instant_messages`, `in_app_group_chats`, `in_app_communities`, `email_private_mail`, `email_communities`), and expands `app.notifications` CHECK constraints (`notifications_event_type_chk`, `notifications_target_type_chk`) and `app.moderation_items`/`app.moderation_reports` for Phase 8 content types.
  - Extends `app.forums` with `scope_type` (`'platform' | 'community'`, default `'platform'`) and `community_id` FK (`forums_scope_community_chk`) to enforce strict Phase 7 platform forum isolation.
  - Adds **18** normalized Phase 8 Messaging & Communities tables in schema `app`:
    - **Communities:** `app.community_categories`, `app.communities`, `app.community_revisions`, `app.community_members`, `app.community_join_requests`, `app.community_invitations`, `app.community_announcements`, `app.community_activity_logs`, `app.community_config`
    - **Messaging, IM & Group Chats:** `app.conversations` (with `direct_pair_user_a_id < direct_pair_user_b_id` CHECK, `last_seq`, encrypted `subject_ciphertext`), `app.conversation_participants` (per-user `folder`, `cleared_before_seq`, `history_visible_from_seq`, `last_delivered_seq`, `last_read_seq`), `app.messages` (monotonic `(conversation_id, seq)`, `client_idempotency_key`, `legal_hold`, `retention_expires_at`), `app.message_bodies` (AES-256-GCM packed ciphertext), `app.message_attachments`, `app.message_user_deletions`, `app.message_search_tokens` (per-conversation HMAC-SHA256 blind index), `app.message_drafts` (owner-AAD encrypted), `app.group_chat_invitations`, `app.realtime_outbox_events`, `app.messaging_config`.
  - **Runtime privilege impact:** `retro_worker_runtime` receives explicit **`REVOKE ALL`** on `app.message_bodies` and `app.message_drafts` (and zero access to `app.users`), while holding minimal grants for moderation promotion, blind-index token writing, `realtime_outbox_events` dispatch/cleanup, zero-plaintext notifications, and fail-closed retention purging (message-body purge disabled by default; `legal_hold = true` on either message or conversation strictly preserved). Verified on PostgreSQL `16.6` & `17.12`.
- **Migration `0019_phase8_review_hardening.sql` (Phase 8 Final Review Hardening — local/CI only; hosted Supabase untouched):**
  - Preserves migrations `0000`–`0018` verbatim (**20** migration journal entries `0000`–`0019`, **0** tables in `public`).
  - Alters `app.messaging_config` so `default_retention_days` is nullable (`DEFAULT NULL`, removing the provisional 90-day active-conversation expiry default) and adds `message_body_purge_enabled boolean NOT NULL DEFAULT false` (fail-closed until `MSG-LIMITS-AND-RETENTION` is owner-approved).
  - Adds `target_conversation_id uuid REFERENCES app.conversations(id) ON DELETE SET NULL` (+ partial active index `investigation_grants_conv_idx`) to `app.investigation_access_grants` so `private_messages` grants are strictly bound to a single conversation and cannot be reused across unrelated conversations.

## Phase 9 Trust, XP, Levels, Ranks, Achievements & Leaderboards (`0020` — Local/CI Only)

- **Migration `0020_phase9_trust_progression.sql` (local/CI only — NEVER executed against hosted Supabase without explicit owner approval):**
  - Preserves migrations `0000`–`0019` verbatim (**21** migration journal entries `0000`–`0020`, **166** tables in `app`, **0** tables in `public`).
  - Extends `app.privacy_settings` with `progression_visibility`, `leaderboard_opt_in`, and `show_achievements_on_profile`; extends `app.notification_preferences` with `in_app_progression`; expands `app.notifications` CHECK constraints (`notifications_event_type_chk`, `notifications_target_type_chk`) for progression events (`progression_level_up`, `progression_rank_up`, `progression_achievement_unlocked`); extends `app.community_config` with `min_creation_level` and `progression_approved_for_production`.
  - Adds **18** normalized Phase 9 tables in schema `app`: `app.xp_rule_versions`, `app.xp_event_rules`, `app.progression_level_configs`, `app.progression_ranks`, `app.progression_events`, `app.xp_ledger`, `app.user_progression_state`, `app.progression_artwork_assets`, `app.achievement_definitions`, `app.user_achievements`, `app.user_featured_achievements`, `app.feature_unlock_rules`, `app.leaderboard_definitions`, `app.leaderboard_snapshots`, `app.leaderboard_entries`, `app.progression_fraud_signals`, `app.progression_admin_actions`, and `app.progression_reconciliation_runs`.
  - **Runtime privilege impact:** `retro_api_runtime` holds `SELECT, INSERT` ONLY on append-only `app.xp_ledger` and `app.progression_admin_actions` (zero `UPDATE`/`DELETE`); `retro_worker_runtime` retains least-privilege grants across the 6 progression workers while keeping explicit `REVOKE ALL` on `app.message_bodies` and `app.message_drafts`. Verified on PostgreSQL `16.6` & `17.12`.
