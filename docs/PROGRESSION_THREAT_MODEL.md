# Phase 9 — Progression, Anti-Farming & Anti-Forgery Threat Model

## 1. Threat Matrix & Implemented Controls

| Threat | Attack Vector | Implemented Mitigation |
| :--- | :--- | :--- |
| **Client XP Forgery** | Calling undocumented endpoints or replaying browser requests to inflate XP | Zero client XP award endpoints exist (`404`); all awards originate from server-side hooks with unique `dedupe_key` / `idempotency_key`. |
| **Delete-and-Repost Churn** | Creating & deleting posts/topics/blogs rapidly to farm XP | Moderation removals reverse 100% of XP at any age; voluntary deletions `<24h` trigger automatic anti-churn XP reversal; per-rule cooldowns + daily/weekly/global caps throttle volume. |
| **Layout Adoption Farming** | Applying and immediately reverting a friend's layout to farm adoption XP | `layout.qualified_adoption` uses a 48-hour `pending_hold`. `PendingHoldReleaseWorker` verifies the application still exists after 48h or voids the pending hold. |
| **Self-Interaction Farming** | Commenting/reacting/applying own content | `disallowSelf` rule check + `is_self_apply = false` filters reject self-awarded events. |
| **Private Messaging / Report Abuse** | Spamming DMs or filing bogus moderation reports to gain XP/badges | `FORBIDDEN_PROGRESSION_SOURCES` rejects messaging/report events; `retro_worker_runtime` PostgreSQL role has ZERO `SELECT` privilege on `app.message_bodies` or `app.message_drafts` (verified by integration test). |
| **Profile Studio Badge / Staff Forgery** | Injecting custom HTML/CSS on `/u/[username]` to impersonate ranks, medals, or staff | Host Progression & Featured Achievements panel renders strictly outside `public-custom-layout-iframe` (`sandbox=""`). |
| **Minor Exposure on Leaderboards** | Minor opting in or appearing in public rankings | `PATCH /v1/progression/me/privacy` enforces adult age band (`403` for minors/unverified); both snapshot builder and live query filter enforce `age_band = 'adult'`. |
| **Blocked-User Stalking via Leaderboards** | Viewing a blocked user's XP/rank on leaderboards | `LeaderboardsService.getLeaderboard` strips bidirectional `app.user_blocks` at query time. |
| **False-Positive Shared-IP Punishment** | Families, dorms, or NAT/CGNAT users sharing an IP | `ProgressionFraudWorker` NEVER auto-bans, auto-suspends, or auto-strips XP on shared-IP signals; flags enter the human review queue (`progression.fraud.review`). |
| **Insider / Rogue Staff Abuse** | Staff awarding themselves XP, granting themselves rare badges, or erasing audit history | Deny-by-default `progression.*` RBAC + mandatory Step-Up MFA + anti-self-award/anti-self-grant (`403`) + `[-5000, +5000]` single-adjustment cap + append-only `app.xp_ledger` & `app.progression_admin_actions` (`INSERT`-only for `retro_api_runtime`) + dual `app.audit_logs` writes. |
| **Unapproved Production Rules Launch** | Shipping provisional local tuning values directly to staging/production | `TrustEligibilityService` checks `approved_for_production` and fails closed in `staging`/`production` when unapproved. |
