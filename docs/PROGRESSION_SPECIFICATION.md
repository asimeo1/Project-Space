# Phase 9 — Trust, XP, Levels, Ranks & Progression Specification

> Status: Implemented on branch `phase-9-trust-progression` (local & CI verified; pending final owner review before merge to `main`).
> Public product name/domain remain unset — all copy uses `@retro-social/branding`.

## 1. Design Principles & Fairness Guarantees

1. **Server-Authoritative Only:** Zero client-controlled XP award endpoints exist. Every XP mutation originates from server-side moderation-approved publication hooks, verified milestones, background workers, or bounded, Step-Up MFA-verified staff adjustments.
2. **Equal Non-Pay-to-Win Curve:** `ProgressionEntitlementContract` enforces `proSupporterActive: false`, `paidXpMultiplier: 1`, `paidTrustBoost: false`, and `paidLeaderboardBoost: false`. Paid supporter tiers (Phase 10) will never buy XP, levels, trust eligibility, or leaderboard rank boosts.
3. **Private Communication & Safety Isolation:** Private messages (`app.messages`, `app.message_bodies`, `app.message_drafts`, `app.conversations`) and moderation reports (`app.moderation_reports`) are strictly excluded from XP, achievements, and progression workers (`FORBIDDEN_PROGRESSION_SOURCES` + PostgreSQL least-privilege grants on `retro_worker_runtime`).
4. **Honest Metrics Only:** No fabricated completion percentages, fake leaderboard entries, or placeholder counts. Observed achievement unlock rates return `null` when fewer than 100 active accounts exist.

## 2. Level Curve & Non-Regressive Grandfathering

Implemented deterministically in `packages/shared/src/progression.ts` and persisted in `app.progression_level_configs` (versioned):

- Per-level incremental formula: `xpToNextLevel(L) = 100 + 30*(L - 1) + 5*(L - 1)^2`
- Seeded explicit table through Level 50, extensible seamlessly beyond Level 50 via the same formula.
- **Non-Regressive Grandfathering:** When administrators publish a stricter curve version (`POST /v1/admin/progression/levels/versions`), existing members' `grandfathered_min_level` is snapshotted at `GREATEST(grandfathered_min_level, current_level)` so no user loses an earned level due to a curve rebalance.

## 3. 10-Tier Classic Web Community Rank Hierarchy

Seeded in `app.progression_ranks` (strictly community progression, never staff/moderator authority):

| Rank Key | Display Name | Level Range | Featured Badge Slots | Artwork Slug |
| :--- | :--- | :--- | :---: | :--- |
| `guestbook_signer` | Guestbook Signer | 1–2 | 2 | `rank_guestbook_signer` |
| `homepager` | Homepager | 3–5 | 3 | `rank_homepager` |
| `dial_up_regular` | Dial-Up Regular | 6–9 | 4 | `rank_dial_up_regular` |
| `webring_member` | Webring Member | 10–14 | 5 | `rank_webring_member` |
| `bulletin_boarder` | Bulletin Boarder | 15–19 | 5 | `rank_bulletin_boarder` |
| `pixel_crafter` | Pixel Crafter | 20–24 | 6 | `rank_pixel_crafter` |
| `netizen` | Netizen | 25–31 | 6 | `rank_netizen` |
| `archive_keeper` | Archive Keeper | 32–39 | 7 | `rank_archive_keeper` |
| `cyberspace_pioneer` | Cyberspace Pioneer | 40–47 | 8 | `rank_cyberspace_pioneer` |
| `old_web_legend` | Old Web Legend | 48+ | 8 | `rank_old_web_legend` |

## 4. Trust & Feature Eligibility Engine (`TrustEligibilityService`)

Evaluates `app.feature_unlock_rules` (`community.create`, `profile.showcase_slots_3`, `profile.showcase_slots_5`, `profile.showcase_slots_8`, `cosmetic.achievement_assets`) intersecting:

- Account status (`active`) & verified email (`email_verified_at IS NOT NULL`)
- Account age (`min_account_age_days`)
- Age-tier bounds (`computeEffectiveAgePermissions`)
- Active enforcement penalties (`AccountEnforcementService`)
- Active progression fraud hold (`fraud_restricted_until`) or open `high`/`critical` fraud signals
- Current level vs `min_level`
- Owned community cap (`max_owned_communities_per_user`) for `community.create`
- **Production Fail-Closed Gate:** In `staging` / `production`, rules with `approved_for_production = false` fail closed until explicitly approved under Decision Register governance (`COMMUNITY-LEVEL`, `XP-RULES-V1`).
- **Non-Deletion Guarantee:** If a community creator's level later drops below `min_level`, existing owned communities are never deleted; only new community creation is gated.

## 5. Host-Controlled Anti-Forgery Profile Rendering

On `/u/[username]`, the Progression & Featured Achievement Showcase panel is rendered by the Next.js host shell **strictly outside** the Profile Studio sandbox `<iframe>` (`sandbox=""`). User-authored HTML/CSS cannot imitate, conceal, or alter rank emblems, levels, badges, or staff indicators.
