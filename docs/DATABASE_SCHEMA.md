# Database Schema

PostgreSQL 16 + Drizzle ORM. UUIDv7 (or UUID) primary keys unless noted. Timestamps `timestamptz`. Soft-delete / tombstone where appeals/retention require it.

Schema versioned via Drizzle migrations in `packages/db`.

## Conventions

- Money never stored as float
- Passwords only as Argon2id hashes in `credentials`
- Message bodies and evidence encrypted at application layer where required
- Profile documents: versioned JSONB with `schemaVersion`
- Enums as Postgres enums or checked text columns
- Partial indexes for hot paths (active punishments, leaderboard XP)

## Identity & security

### users
`id`, `username` (unique, citext), `display_name`, `date_of_birth`, `age_band` (`adult`|`minor_16_17`), `status` (`pending_verification`|`active`|`restricted`|`suspended`|`terminated`|`deleted`), `email_verified_at`, `created_at`, `updated_at`, `deleted_at`

### user_emails
`id`, `user_id`, `email` (unique citext), `is_primary`, `verified_at`

### credentials
`user_id` PK, `password_hash`, `password_changed_at`, `failed_login_count`, `locked_until`

### sessions
`id`, `user_id`, `refresh_token_hash`, `expires_at`, `revoked_at`, `created_at`, `last_seen_at`, `ip`, `user_agent`

### device_sessions
`id`, `user_id`, `device_token_hash`, `label`, `last_seen_at`, `revoked_at`

### mfa_factors
`id`, `user_id`, `type` (`totp`), `secret_encrypted`, `verified_at`, `required` (staff always true)

### security_events
`id`, `user_id` nullable, `session_id` nullable, `type`, `ip`, `country_approx`, `request_id`, `outcome`, `meta` jsonb, `created_at`

### roles / permissions / role_permissions / user_roles
RBAC tables. Staff invites: `staff_invites` (`email`, `role`, `token_hash`, `expires_at`, `accepted_at`)

## Profiles & social graph

### profiles
`user_id` PK, `bio`, `mood`, `quote`, `interests` jsonb, `avatar_asset_id`, `banner_asset_id`, `view_count` (if enabled), `showcase_opt_in`, `created_at`, `updated_at`

### privacy_settings
`user_id` PK, flags for online status, last online, messaging, friend requests, search indexing, social handle visibility, etc. Minors get protective defaults at insert.

### profile_documents / profile_versions
Document head + immutable versions: `id`, `user_id`, `version`, `state` (`draft`|`pending`|`approved`|`published`|`quarantined`|`rejected`), `document` jsonb, `html_sanitized`, `css_sanitized`, `moderation_case_id`, `created_at`

### friend_requests / friendships / blocks / favorites / featured_friends
Standard social graph with unique pair constraints and rate-limit support via security_events / Redis.

## Content

`posts`, `comments`, `reactions`, `hashtags`, `post_hashtags`, `blogs`, `bulletins` — each with `visibility`, `content_state`, `author_id`, moderation FKs.

## Forums

`forum_categories` (configurable, admin-managed), `forum_topics`, `forum_replies`, `forum_subscriptions`, `forum_signatures` — edit history tables where required; quote references must support redaction.

## Communities

`communities`, `community_members`, `community_roles`, `community_invitations`, `community_posts` — platform punishments override community roles.

## Messaging

`conversations` (`type` dm|group), `conversation_members`, `messages` (ciphertext/body + `moderation_state`), `message_attachments` (quarantine refs).

## Creative

`creative_assets`, `asset_collections` (`free`|`supporter_exclusive`), `layouts`, `layout_versions`, `layout_submissions`, `layout_applications`

## Progression & billing

### xp_events
`id`, `user_id`, `event_key` (unique idempotency), `amount`, `source`, `created_at` — clients cannot insert freely; service only.

### user_progression
`user_id`, `total_xp`, `level`, `rank_key`, `updated_at`

### achievements / user_achievements
Configurable definitions + unlocks.

### subscriptions / entitlements / payment_events
Stripe IDs, status, period end, entitlement keys (`pro_supporter`), webhook idempotency keys.

## Safety

### filter_rules / filter_rule_versions
Versioned patterns, severity, enforcement recommendation, enabled flag, audit.

### reports / moderation_cases / moderation_decisions
Central queue entities.

### punishments
`id`, `user_id`, `type`, `reason_category`, `starts_at`, `ends_at`, `active`, `applied_by`, `case_id`, `reversed_at`, `meta`

### appeals / critical_incidents / evidence_references
Appeals link to punishments/cases. Incidents distinct from ordinary reports. Evidence: restricted storage pointers, not public media URLs.

### content_states (optional central index)
Polymorphic content reference + state for fast quarantine propagation.

## Platform

`notifications`, `audit_logs` (append-oriented), `platform_settings`, `branding_config`, `seo_settings`

### branding_config
Single-row or keyed config: `display_name`, `slogan`, `logo_url`, `favicon_url`, `support_email` — consumed by web/api; never sprinkle literals.

## Indexing priorities

- `users(username)`, `users(status)`
- `sessions(user_id)` where revoked_at is null
- `punishments(user_id)` where active
- `user_progression(level desc, total_xp desc)` for leaderboards
- `subscriptions(status, current_period_end)`
- `reports(status, created_at)`
- `messages(conversation_id, created_at)`

## Deletion & retention

- User delete → scheduled anonymisation job respecting legal holds
- Terminated accounts retained for appeal window (Decision Register)
- Evidence retention separate policy
- Audit logs longer retention; immutable for staff

## Migration policy

All changes via migrations. No silent production schema edits. Migration tests required in CI from Phase 1.
