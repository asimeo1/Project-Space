# Phase 9 — Append-Only XP Ledger Architecture

> Source of truth: `packages/db/migrations/0020_phase9_trust_progression.sql`, `apps/api/src/progression/progression-ledger.service.ts`, `apps/worker/src/phase9-workers.ts`.

## 1. Core Invariants

1. **Append-Only Ledger (`app.xp_ledger`):**
   - `retro_api_runtime` holds `SELECT, INSERT` ONLY on `app.xp_ledger` and `app.progression_admin_actions` (no `UPDATE`, no `DELETE`).
   - Every XP award, pending hold, hold release, hold void, moderation reversal, anti-churn reversal, fraud invalidation, and bounded staff adjustment is stored as an immutable ledger entry with a unique `idempotency_key`.
2. **Idempotent Event Queue (`app.progression_events`):**
   - Server-side hooks enqueue events via `ON CONFLICT (dedupe_key) DO NOTHING`.
   - Replaying any webhook, promotion hook, or worker batch produces zero duplicate XP.
3. **Row-Locked Atomic Projection (`app.user_progression_state`):**
   - Ledger writes lock the target user's `user_progression_state` row with `SELECT ... FOR UPDATE`, recompute `total_xp`, `pending_xp`, `lifetime_earned_xp`, `lifetime_reversed_xp`, `current_level` (respecting `grandfathered_min_level`), and `current_rank_key` directly from the sum of `app.xp_ledger` within the same PostgreSQL transaction.
4. **Automatic Drift Reconciliation (`ProgressionReconciliationWorker`):**
   - Periodically compares stored `user_progression_state` totals against `SUM(xp_delta)` / `SUM(pending_xp_delta)` across `app.xp_ledger` and repairs any discrepancy deterministically.

## 2. Rule Enforcement, Cooldowns, Caps & 48-Hour Pending Holds

- **Versioned Rules (`app.xp_rule_versions`, `app.xp_event_rules`):** 24 v1 rules across onboarding, profile studio, social graph, blogs, forums, communities, layouts, and achievements.
- **Per-Rule Guards:** `is_one_time`, `cooldown_seconds`, `daily_cap`, `weekly_cap`, `min_account_age_days`, `disallowSelf`, `minChars`.
- **Global Daily Repeatable Cap:** Enforced per UTC day (`daily_repeatable_cap = 150` in provisional v1) while one-time milestones, editorial picks, anniversaries, and achievement rarity bonuses bypass the repeatable cap.
- **48-Hour Pending Hold (`hold_seconds = 172800`):** Used on `layout.qualified_adoption`. Initial entry writes `entry_type = 'pending_hold'` (`xp_delta = 0, pending_xp_delta = +15`). After 48 hours, `PendingHoldReleaseWorker` verifies the layout application still exists and the recipient is in good standing, then appends either `hold_release` (`+15 xp_delta, -15 pending_xp_delta`) or `hold_void` (`0 xp_delta, -15 pending_xp_delta`).

## 3. Reversal Policy

- **Moderation Removal (`maxAgeHours = undefined`):** Reverses all posted XP and voids pending holds for the removed entity regardless of age.
- **Voluntary Deletion Anti-Churn (`maxAgeHours = 24`):** Reverses XP if a user deletes their own contribution within 24 hours of earning XP; preserves XP if deleted after 24 hours.
- **Admin Adjustments (`POST /v1/admin/progression/adjustments`):** Bounded strictly to `[-5000, +5000]` XP per action, requires `progression.adjustments.create` + fresh Step-Up MFA + mandatory reason, forbids self-award (`actorUserId === targetUserId`), and writes both `app.audit_logs` and append-only `app.progression_admin_actions`.
