# Phase 9 — Achievements & Pixel-Art Medal Specification

> Source of truth: `packages/db/src/phase9-seed.ts`, `packages/db/src/progression-artwork.ts`, `apps/api/src/progression/achievements.service.ts`.

## 1. Catalogue Coverage (104 Achievements, 114 Deterministic 64x64 PNG Assets)

- **104 Seeded Achievements** spanning membership/trust, profile & studio, social & friends, community layouts, blogs, classic forums, communities, cross-surface milestones, seasonal/event medals, and hidden/secret achievements.
- **All 8 Preserved `BLOG-ACHIEVEMENTS` Verbatim:**
  1. `First Chapter` (`blog_first_chapter`)
  2. `Storyteller` (`blog_storyteller`)
  3. `The Writer` (`blog_the_writer`)
  4. `Reader's Favourite` (`blog_readers_favourite`)
  5. `Conversation Starter` (`blog_conversation_starter`)
  6. `The Archivist` (`blog_the_archivist`)
  7. `Rising Author` (`blog_rising_author`)
  8. `Featured Writer` (`blog_featured_writer`)
- **Deterministic CC0-1.0 Lossless Pixel-Art PNG Generator (`packages/db/src/progression-artwork.ts`):**
  - Renders 114 crisp 64×64 lossless RGBA PNGs (10 rank emblems + 104 achievement medals) with deterministic SHA-256 checksums, zero external hotlinks, and zero third-party copyright risk.
  - Served via `GET /v1/progression/artwork/:slug` (`Content-Type: image/png`, `X-Content-Type-Options: nosniff`, immutable cache headers).

## 2. Rarity Tiers & XP Bonuses

| Rarity Tier | Bonus XP (bypasses daily repeatable cap) |
| :--- | :---: |
| `common` | +25 XP |
| `uncommon` | +50 XP |
| `rare` | +100 XP |
| `epic` | +200 XP |
| `legendary` | +350 XP |
| `secret` | +150 XP |

## 3. Hidden Masking, Honest Completion Rates & Showcase Controls

- **Hidden Achievement Masking:** Unearned hidden achievements are returned with `isMasked: true`, title `"Hidden Achievement"`, masked description, `xpBonus: null`, and mystery `?` silhouette UI until legitimately unlocked.
- **Honest Completion Rates:** `computeObservedCompletionRatePercent` returns `null` whenever fewer than 100 active accounts exist (`eligible_population < 100`). UI explicitly communicates why percentages are unpublished instead of fabricating rarity data.
- **Featured Profile Showcase:** `PUT /v1/progression/me/featured-achievements` enforces ownership (only genuinely earned, unrevoked achievements — unearned IDs fail closed with `403`) and rank-tier slot cap (`<= rank.featuredBadgeSlots`, max 8).
- **Studio Cosmetic Entitlement (`StudioAssetsService`):** Unlocking an achievement with `reward_cosmetic_slug` unlocks that `achievement`-tier asset in Profile Studio; `pro_supporter` remains strictly fail-closed until Phase 10.
