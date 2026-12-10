# Blog Quality Engine, Ranking & Anti-Fraud Specification (Phase 6)

> **Status:** Implemented on branch `phase-6-social-feed-blogs-bulletins` (pending Phase 6 Owner ACK before merge to `main`).
> **Thresholds & Weights:** All weights and thresholds are **versioned in PostgreSQL** (`app.blog_quality_configs`, `app.blog_ranking_configs`) and marked `Proposed` / `Unset` in `docs/DECISION_REGISTER.md` — never hardcoded as immutable production finals.

---

## 1. Two-Stage Quality Pipeline (`packages/moderation/src/blogs/`)

Every published blog revision first passes **Phase 2 Universal Safety Moderation** (`ModerationGatewayService`). Only safety-approved revisions enter the **Blog Quality Engine** (`BlogQualityWorker`), ensuring quality assessment can **never bypass safety moderation**.

### Stage 1: Deterministic Pre-Checks (`runDeterministicBlogQualityChecks`)
- **Zero-Token Spam & Abuse Pre-Filter:**
  - Empty / whitespace-only body detection.
  - Exact duplicate detection (`content_sha256`) and near-duplicate detection (64-bit `simhash64`, Hamming distance `<= 3`).
  - Character-entropy & keyboard-mash gibberish detection.
  - Extreme word-repetition ratio (`maxWordRepeatRatio`) and engagement-bait phrase detection (`kudos4kudos`, `xp farm`, etc.).
  - Per-author burst automation limit (`burstLimitPerHour`).
- **Category-Aware Fairness Profiles (`quality_profile_key`):**
  - `creative_short_form` (e.g., *Writing and Poetry*, *Art and Photography*): skips minimum-length penalties so haikus, short poems, and brief creative notes are **never punished** for brevity.
  - `personal_journal` (*Diary and Journal*, *Life*, *Dreams*): allows informal voice, slang, diary entries, and non-native English without false-positive spam rejection.
  - `technical_guide`, `discussion`, `lifestyle`, `announcement`: applies balanced coherence, originality, and title-consistency checks.

### Stage 2: Provider Boundary (`BlogQualityAssessmentProvider`)
- **7 Weighted Quality Dimensions (`BLOG-QUALITY-WEIGHTS`, `Proposed` v1 sum = 100):**
  1. Substance (`25`)
  2. Coherence (`15`)
  3. Originality (`15`)
  4. Category Relevance (`10`)
  5. Title Consistency (`10`)
  6. Reader Value (`15`)
  7. Spam-Free Confidence (`10`)
- **Prompt-Injection Isolation:** Blog title, subtitle, and plain text are serialized strictly as untrusted data fields; provider output is validated with a strict Zod schema (`blogQualityProviderOutputSchema`). Providers have zero tool/action execution capabilities.
- **Provider Modes (Zero Paid External Calls in Local/CI):**
  - Local / Test / CI: `SyntheticLocalBlogQualityProvider` (deterministic local scoring; zero network calls).
  - Staging / Production (unconfigured): `UnconfiguredBlogQualityProvider` fails closed into `quality_unavailable_pending` — never blocks legitimate authors from publishing (`approved_limited_promotion` / `Recent` visibility preserved while promotion awaits assessment).

### Quality States
- `approved_discoverable`: Eligible for `Top Entries`, `Rising`, `For You`, `Recent`, `Subscriptions`, Search, and Category listings.
- `approved_limited_promotion`: Published and 100% visible in `Recent`, `Subscriptions`, `Friends' Blogs`, and author profile; held back from promoted discovery surfaces with **zero punitive strike**.
- `pending_quality_review`: Routed to `/admin/blogs` Quality Review queue for human staff decision.
- `rejected_spam`: Rejected due to confirmed deterministic spam/duplicate/automation patterns (feedback omits numeric thresholds).
- `quarantined_safety` / `removed`: Safety-enforced removal via `RemovalPropagationService`.

---

## 2. Organic Ranking Engine & Editorial Separation (`BlogRankingWorker`)

- **Proposed Versioned Weights (`BLOG-RANKING-WEIGHTS`, v1 sum = 100):**
  - Quality Score (`35`) + Authentic Engagement (`25`) + Privacy-Safe Reading Satisfaction (`15`) + Recency Decay (`10`) + Author Reliability (`10`) + New-Author Discovery Boost (`5`).
- **Precomputed Snapshots:** `BlogRankingWorker` atomically refreshes `app.blog_ranking_snapshots` across timeframes (`today`, `week`, `month`, `all`) and joins live `app.blogs` + `app.user_blocks` at read time so deleted, quarantined, or blocked entries can never leak from a cached snapshot.
- **Editorial Separation:** Staff-curated entries in `app.blog_featured_entries` always render with an explicit `[Editorial Pick]` badge and never manipulate organic ranking scores.

---

## 3. Privacy-Safe Reading Signals & Anti-Fraud (`EngagementFraudWorker`)

- **Coarse Aggregates Only (`app.blog_reading_aggregates`):** Stores aggregated completion buckets (`25%`, `50%`, `75%`, `100%`) and total view counts — **zero per-user reading history or behavioral tracking profiles** (`BLOG-READING-SIGNALS-RETENTION`).
- **Engagement Fraud Detection:** Detects anomalous Kudos velocity bursts, reciprocal Kudos-ring spikes, and self-promotion gaming; writes signals to `app.blog_engagement_fraud_signals` for Step-Up MFA staff investigation (`/admin/blogs` View 8) without punishing legitimate shared-IP households automatically.

---

## 4. Rich-Text Sanitization (`sanitizeBlogHtml`)

- Uses **`parse5`** (`packages/moderation/src/blogs/blog-html-sanitizer.ts`) with a strict tag allowlist (`p, br, h2, h3, h4, strong, em, u, s, blockquote, ul, ol, li, table, thead, tbody, tr, th, td, a, img, code, pre, hr`).
- Strips `<script>`, `<iframe>`, `<svg>`, `<form>`, `<style>`, `on*` handlers, and inline `style=` attributes.
- Validates every `<a href>` through Phase 2 `evaluateLinkPolicy()` and restricts `<img src>` exclusively to first-party approved `/v1/media/:id/file` URLs owned by the author.
- TipTap v3 (`apps/web/src/components/social/BlogTipTapEditor.tsx`) exposes **zero raw HTML editing mode**.
