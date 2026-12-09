# Product Requirements Document

## Vision

A production-grade, independent retro social network: creative personal profiles, genuine community features, chronological social life, and rigorous safety for a 16+ audience.

## Goals

1. Recreate early-2000s social web values with modern engineering.
2. Make profiles the primary creative canvas (HTML/CSS + visual editor).
3. Keep default platform chrome clean and classic.
4. Ship safety infrastructure before public UGC.
5. Sustain the platform via optional Pro Supporter cosmetics (not pay-to-bypass-moderation).

## Non-goals

- Engagement-maximising short-video algorithms as default.
- End-to-end encrypted messaging (server moderation is required).
- Adult/NSFW modes.
- Selling personal data.
- Hardcoding temporary brand names throughout the codebase.

## Personas

| Persona | Needs |
|---|---|
| New member (16+) | Safe onboarding, profile identity, discovery without spam |
| Creative user | Studio, assets, layouts, expressive profile |
| Community member | Forums, groups, friends, chronological feed |
| Pro Supporter | Cosmetics + leaderboard/showcase eligibility |
| Moderator / T&S | Queues, evidence, enforcement, appeals |
| Owner / admin | Config, analytics, billing, staff, platform health |

## Functional requirements (summary)

### Landing (confirmed detail — see REQ-LAND-*)
- Section order: header/nav → Top Pro Supporters → welcome → New Members → additional info → footer
- Top Pro Supporters: exactly five eligible active subscribers; immediately under nav; level+XP ranking (not spend/duration); gold/silver/bronze for 1–3; View More → supporter leaderboard; never fabricate
- New Members: exactly three when eligible pool allows; eligibility rules (verified, non-default avatar, bio, configured, approved, anti-bot, standing, consent); fair rotation; admin-configurable window; **no View More button**
- Proposed default: adult-only showcases (Decision Register)

### Identity & accounts
- Registration with DOB age gate (16+), email verification, terms acceptance
- Login/logout, password reset, recovery, opaque server sessions/device management
- Optional user 2FA; mandatory staff MFA; MFA recovery codes
- Suspension, termination, restoration, appeals access
- Secure deletion with retention policy; reinstatement restores eligible profile/friends/XP/layouts/entitlements

### Profiles
- Full core fields per original §7.1, interests, mood, quote, badges, guestbook, featured friends
- Contact panel: friends, favorites, message, IM, share, invite, block, report
- Privacy controls; no public email/IP/DOB/exact location
- Social fields: Instagram, TikTok (validated), Discord handle only

### Profile Studio & layouts
- Visual + HTML/CSS + preview on shared document model
- Protected sections; structured drag-and-drop; versioning; sandbox render
- Public layouts library with apply/backup/moderation
- Asset library (free majority + exclusive supporter cosmetics)

### Social
- Chronological feed, posts, comments, reactions, hashtags
- **Blogs subsystem** (full specification in [`BLOGS_SPECIFICATION.md`](BLOGS_SPECIFICATION.md); Phases 6, 9, 11): classic two-column retro publishing UI, 7 discovery surfaces (Top Entries with timeframes, Recent Entries, For You, Rising Blogs, Subscriptions, Friends' Blogs, Saved Blogs), 41 proposed categories (Official Announcements staff-restricted; no SpaceHey category), classic rich-text editor with safe HTML/media/link rules, Blog Quality Engine distinct from universal safety moderation, organic quality-weighted ranking (Pro Supporter never boosts organic rank), engagement fraud detection, anti-farm progression/achievements, and Blogs admin department
- Bulletins
- Classic forums with configurable categories
- Groups with progression/trust unlocks
- Realtime messaging (DM + groups) with moderation

### Progression & monetisation
- Server-side XP ledger, levels, ranks, achievements, leaderboards
- Pro Supporters via Stripe; entitlements; landing top-5 from supporter leaderboard
- New Members showcase (fair rotation, eligibility rules)

### Safety & admin
- Universal moderation, filters, quarantine, reports, punishments, appeals, incidents
- Child-safety controls for 16–17
- Full admin departments (see architecture/permissions docs)
- Rate limiting, anti-bot, IP/device security logging, ban-evasion signals

## Non-functional requirements

| Area | Requirement |
|---|---|
| Security | Defence in depth; server-authoritative enforcement; UGC isolation |
| Privacy | Data minimisation; no data sale; accurate disclosures |
| Performance | Fast nostalgic UI; pagination; CDN; resource budgets for custom CSS |
| Accessibility | Keyboard, SR, contrast, reduced motion, default-layout viewing |
| Reliability | Backups tested; observability; graceful degradation under attack |
| Compliance | Legal review before launch; jurisdiction-specific duties |

## Success metrics (post-launch)

- Verified registration → profile completion rate
- Retention (D1/D7/D30)
- Moderation queue SLA / critical incident time-to-quarantine
- False-positive appeal overturn rate
- Subscription conversion & churn (without safety tradeoffs)
- Abuse rate (reports per DAU) trending controllable

## Launch blockers

Safety Phases 1–2 operational; minor protections; legal docs; CSAM specialist path; backup restore drill; WAF; staff MFA; no fabricated admin metrics.
