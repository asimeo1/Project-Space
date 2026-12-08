# Database Schema

PostgreSQL 16 + Drizzle ORM. UUIDv7 (or UUID) PKs unless noted. `timestamptz`. Migrations in `packages/db`.

## Conventions

- Money: integer minor units — never float  
- Passwords: Argon2id in `credentials` only  
- Tokens at rest: **hashes only**  
- Messages/evidence: app-layer encryption + KMS  
- Profile docs: versioned JSONB + `schemaVersion`  
- `date_of_birth` and `age_band` reconciled by server jobs — check constraints + app invariants  
- Every module implementation must declare FKs, uniques, checks, indexes, deletion behaviour, transactions  

## Phase tagging

| Tag | Meaning |
|---|---|
| **P1** | Implement in Phase 1 |
| **P2+** | Designed now; implement with safety/social phases |

---

## Identity & security (**P1**)

### users
`id`, `username` (unique citext), `display_name`, `date_of_birth`, `age_eligibility`, `age_band`, `status`, `email_verified_at`, `created_at`, `updated_at`, `deleted_at`  
**Invariant:** `age_band` must match server calculation from DOB unless `manual_age_lock` review flag set.

### age_assurance_records (**P1**)
`id`, `user_id`, `status`, `confidence`, `provider`, `evidence_meta`, `created_at`, `updated_at`

### user_emails (**P1**)
`id`, `user_id`, `email` (unique citext), `is_primary`, `verified_at`

### credentials (**P1**)
`user_id` PK, `password_hash`, `password_changed_at`, `failed_login_count`, `locked_until`

### sessions (**P1**) — opaque server sessions (no browser refresh tokens)
`id`, `user_id`, `token_hash`, `created_at`, `expires_at`, `absolute_expires_at`, `last_seen_at`, `revoked_at`, `revoked_reason`, `ip`, `user_agent`

### device_sessions (**P1**)
`id`, `user_id`, `device_token_hash`, `label`, `last_seen_at`, `revoked_at`

### email_verification_tokens (**P1**)
`id`, `user_id`, `token_hash`, `expires_at`, `used_at`, `created_at`

### password_reset_tokens (**P1**)
`id`, `user_id`, `token_hash`, `expires_at`, `used_at`, `created_at`

### mfa_factors (**P1**)
`id`, `user_id`, `type`, `secret_encrypted`, `verified_at`, `required`

### mfa_recovery_codes (**P1**)
`id`, `user_id`, `code_hash`, `used_at`, `created_at`

### legal_consent_records (**P1**)
`id`, `user_id`, `policy_type`, `policy_version`, `accepted_at`, `ip`, `session_id`

### security_events (**P1**)
`id`, `user_id`, `session_id`, `type`, `ip`, `country_approx`, `request_id`, `outcome`, `meta`, `created_at`

### roles / permissions / role_permissions / user_roles (**P1**)
Permission-key based RBAC.

### role_assignment_history (**P1**)
`id`, `actor_id`, `subject_id`, `role`, `action` (grant/revoke), `reason`, `created_at`

### staff_invites (**P1**)
`email`, `role`, `token_hash`, `expires_at`, `accepted_at`, `invited_by`

### branding_config / platform_settings / audit_logs (**P1**)

### privacy_settings (**P1** stub; expand P3)
Includes minor protective defaults: indexing, showcase, social handle visibility, messaging gates flags.

---

## Profiles & social (**P3+**)

`profiles`, `profile_documents`, `profile_versions`, **`profile_publications`** (pointer: `user_id` → `approved_version_id` currently public), `friend_requests`, `friendships`, `blocks`, `favorites`, `featured_friends`, **`social_handles`** (validated Instagram/TikTok URLs; Discord handle; moderation state)

---

## Content / forums / communities / messaging (**P6–P8**)

As previously listed, plus membership authoritative tables for realtime authz.

---

## Creative (**P5**)

`creative_assets`, `asset_collections`, `layouts`, `layout_versions`, `layout_submissions`, `layout_applications`

---

## Progression & billing (**P9–P10**)

`xp_events`, `user_progression`, `achievements`, `user_achievements`, `subscriptions`, `entitlements`, `payment_events`

---

## Safety (**P2+**)

`filter_rules`, `filter_rule_versions`, **`moderation_policy_versions`**, `moderation_cases`, `moderation_decisions` (incl `dedupe_key`, `rule_version_id`), `reports`, `punishments` (overlapping allowed; `capabilities` jsonb; `active`), `appeals`, `critical_incidents`, `evidence_references`, **`investigation_access_grants`**, **`evidence_access_history`**, **`legal_holds`**, content state indexes

---

## Privacy & reliability cross-cutting

| Entity | Phase | Purpose |
|---|---|---|
| `data_deletion_requests` | P1 stub / P12 | Account deletion lifecycle |
| `data_export_requests` | P12 | Privacy export |
| `outbox_events` | P1/P2 | Transactional outbox for reliable realtime/domain events |
| `legal_holds` | P2 | Block inappropriate evidence deletion |

---

## Punishments vs user.status

- `punishments` rows are source facts.  
- `users.status` is a **cached projection** of effective restrictions, updated transactionally with punishment apply/reverse/expire (see `PUNISHMENT_MATRIX.md`).  

## Indexing priorities (initial)

- `users(username)`, `users(status)`, `sessions(user_id)` where revoked null  
- `punishments(user_id)` where active  
- token tables by `token_hash`  
- `outbox_events(created_at)` where unpublished  

## Encryption / KMS

Document key IDs for: MFA secrets, message bodies, evidence blobs. Rotate-capable. App never logs plaintext.

## Deletion behaviour

User delete → scheduled anonymisation respecting legal holds. Audit logs longer retention. Evidence separate policy.
