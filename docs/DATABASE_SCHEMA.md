# Database Schema

PostgreSQL 16 + Drizzle ORM. UUID PKs (`gen_random_uuid()` / `defaultRandom()`). `timestamptz`. Migrations in `packages/db/migrations`.

## Conventions

- Money: integer minor units — never float  
- Passwords: Argon2id PHC strings in `credentials` only  
- Tokens at rest: **hashes only**  
- Messages/evidence: app-layer encryption + KMS (future)  
- Profile docs: versioned JSONB + `schemaVersion` (future phases)  
- `date_of_birth` and `age_band` reconciled by server jobs — check constraints + app invariants  
- Every module implementation must declare FKs, uniques, checks, indexes, deletion behaviour, transactions  
- Username uniqueness via `username_normalized` (NFKC + lower)  
- Email uniqueness via `email_normalized` (trim + lower only; **no** provider-specific merging)

## Phase tagging

| Tag | Meaning |
|---|---|
| **P1B ✓** | Implemented in Phase 1B migrations |
| **P1** | Phase 1 (schema ready; behaviour later milestones) |
| **P2+** | Designed; implement with safety/social phases |

---

## Implemented in Phase 1B (**P1B ✓**)

### Identity

| Table | Purpose |
|---|---|
| `users` | Internal id, `public_account_id`, username, normalized username, display name, account lifecycle |
| `reserved_usernames` | Platform-reserved username blocks |
| `user_emails` | Email identities (normalized unique) |
| `credentials` | Argon2id password hashes only (separate from profile) |
| `sessions` | Opaque sessions; `token_hash`; idle + absolute expiry; revocation |
| `device_sessions` | Device token hashes |
| `account_tokens` | Unified email verify / password recovery / account recovery (hashed, single-use) |
| `mfa_factors` | MFA enrollment foundation (`secret_encrypted` + `key_version`) |
| `mfa_recovery_codes` | Hashed recovery codes only |
| `user_age_state` | DOB + eligibility + band + assurance + restrictions |
| `age_assurance_records` | Assurance attempt history |
| `legal_policies` | Policy type/version catalogue |
| `legal_consent_records` | Acceptances / withdrawal / supersession |
| `permissions` / `roles` / `role_permissions` / `user_roles` / `role_assignment_history` | Deny-by-default RBAC foundation |
| `staff_invites` | Staff invite token hashes |
| `security_events` | Security event stream (non-privileged) |
| `audit_logs` | Privileged admin audit foundation |
| `outbox_events` | Transactional outbox |
| `branding_config` / `platform_settings` | Config key/value |
| `privacy_settings` | Stub privacy flags (minor defaults later) |
| `data_deletion_requests` | Deletion lifecycle stub |

### Entity relationship (Phase 1B)

```mermaid
erDiagram
  users ||--o{ user_emails : has
  users ||--o| credentials : has
  users ||--o{ sessions : has
  users ||--o{ device_sessions : has
  users ||--o{ account_tokens : has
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
| Separate `email_verification_tokens` / `password_reset_tokens` | Unified `account_tokens.purpose` for atomic consumption helpers |
| DOB on `users` | Moved to `user_age_state` for access-boundary clarity |
| `citext` columns | `text` + normalized uniqueness columns (portable; explicit rules) |
| UUIDv7 | UUID v4 via `gen_random_uuid()` for now; revisit if ordering needed |

### Constraints & indexes (highlights)

- Unique: `users.username_normalized`, `users.public_account_id`, `user_emails.email_normalized`, `sessions.token_hash`, `account_tokens.token_hash`, active `user_roles(user_id, role_id)`  
- Checks: account status, token purpose, MFA method, age eligibility/band/assurance, outbox status, role history action  
- FK `onDelete: restrict` for security-sensitive ownership (credentials, sessions, age, etc.)  
- Audit actor/target FKs use `set null` so audit rows can outlive accounts  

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
