# Phase 9 — Opt-In Leaderboards Specification

> Source of truth: `apps/api/src/progression/leaderboards.service.ts`, `apps/worker/src/phase9-workers.ts`, `apps/web/src/app/leaderboards/page.tsx`.

## 1. Seven Live Boards

1. `general_overall` — All-time confirmed XP & Level leaders
2. `general_weekly` — Rolling UTC week XP leaders
3. `general_monthly` — Rolling UTC month XP leaders
4. `category_creative_layouts` — Profile Studio & Community Layouts XP leaders
5. `category_blogs` — Discoverable Blogging XP leaders
6. `category_forums` — Classic Forums XP leaders
7. `category_communities` — Community Participation & Stewardship XP leaders

> Note: `/leaderboards/supporters` remains explicitly Phase 10 gated. Paid supporter tiers never boost rankings on any community leaderboard.

## 2. Privacy, Minor Safety & Live Query-Time Filtering

A member is included in a leaderboard snapshot **only** when ALL conditions hold:

- `users.account_status = 'active'`
- `user_age_state.age_eligibility = 'eligible_16_plus'` AND `user_age_state.age_band = 'adult'` (minors/unverified accounts are strictly blocked from opting in — `PATCH /v1/progression/me/privacy` returns `403`)
- `privacy_settings.leaderboard_opt_in = true` (explicit opt-in; default `false`)
- `privacy_settings.progression_visibility = 'public'`
- `user_progression_state.leaderboard_excluded = false`
- No active progression fraud restriction (`fraud_restricted_until`) and no open `high`/`critical` fraud signals

**Live Query-Time Re-Filtering:** Even after a snapshot is generated, `GET /v1/leaderboards/:boardKey` re-filters entries against live `user_blocks` (bidirectional), revoked `leaderboard_opt_in`, narrowed `progression_visibility`, minor/unverified status, suspension, or staff exclusion so privacy revocations and blocks take effect immediately.

## 3. Deterministic Tie-Breaking & Historical Snapshots

- Periodic boards sort by: `score_xp DESC`, `current_level DESC`, `total_xp DESC`, `level_reached_at ASC`, `user_id ASC`.
- `general_overall` sorts by: `current_level DESC`, `total_xp DESC`, `level_reached_at ASC`, `user_id ASC`.
- Top 3 entries receive classic `gold`, `silver`, and `bronze` podium cards.
- Historical snapshots (`is_current = false`) are retained and selectable via `?snapshotId=...` alongside username search (`?q=...`) and pagination (`?page=...&limit=...`).
