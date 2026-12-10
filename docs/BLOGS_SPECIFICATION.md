# Blogs Subsystem Specification (Requirements Addendum)

**Status:** Complete requirements and architecture addendum (documentation-only; **not implemented** during Phase 1A or Phase 1B).  
**Target implementation phases:** Phase 6 (Social content — core Blogs, discovery, editor, Blog Quality Engine, ranking, engagement fraud), Phase 9 (Progression — Blogs XP & achievements), Phase 11 (Administration — Blogs department).  
**Immutable source rule:** Does not modify [`ORIGINAL_MASTER_SPECIFICATION.md`](ORIGINAL_MASTER_SPECIFICATION.md).  
**Decision tracking:** Proposed algorithm weights, AI thresholds, category catalogue defaults, achievement thresholds, and other unapproved configuration values are tracked as `Proposed` / `Unset` in [`DECISION_REGISTER.md`](DECISION_REGISTER.md) and must not be hardcoded as final production constants without approval.

---

## 1. Product Objective

**Classification:** Confirmed product requirement (`REQ-BLOG-001`, `REQ-BLOG-002`).

- Create a genuine blogging and publishing platform inspired by early-2000s MySpace and SpaceHey blogging interfaces.
- Encourage meaningful personal writing, creative expression, tutorials, stories, discussions, and original content.
- Prevent the Blogs subsystem from degenerating into a low-effort spam feed or an XP farming mechanism.
- Preserve the restrained classic website aesthetic while implementing modern discovery, AI-assisted quality assessment, universal moderation, and abuse prevention.

---

## 2. Design

**Classification:** Confirmed product requirement (`REQ-BLOG-003`).

### Layout structure

Use a classic **two-column desktop layout** that adapts cleanly and responsively on mobile.

#### Left sidebar
1. **New Blog Entry**
2. **Top Entries**
3. **Recent Entries**
4. **For You**
5. **Rising Blogs**
6. **Subscriptions**
7. **Friends' Blogs**
8. **My Blogs**
9. **Saved Blogs**
10. **Official Blogs**
11. **Blog categories**

#### Main content column
- Blogs heading
- Official announcements where applicable
- Selected discovery section
- Time and category filters
- Compact blog entry previews
- Classic pagination

### Aesthetic rules
- White backgrounds, light-grey surroundings, pale-blue panels, rectangular borders, classic blue links, compact typography, and small retro icons.
- Avoid oversized modern cards, excessive rounded corners, decorative clutter, and endless scrolling.
- Responsive on mobile viewports without breaking classic information density or accessibility (`REQ-A11Y-001`).

---

## 3. Discovery

**Classification:** Confirmed product requirement (`REQ-BLOG-004`, `REQ-BLOG-005`).

### Distinct discovery systems

| Surface | Behaviour |
|---|---|
| **Top Entries** | Quality-weighted popularity across selectable timeframes: **Today**, **This Week**, **This Month**, and **All Time** |
| **Recent Entries** | Chronological approved publications |
| **For You** | Personalised recommendations (separate from global Top Entries) |
| **Rising Blogs** | Emerging authors and promising entries |
| **Subscriptions** | Chronological entries from subscribed authors |
| **Friends' Blogs** | Approved entries visible to the viewer from friends |
| **Saved Blogs** | Viewer's private reading collection |

### Mandatory discovery invariants
- Every discovery query must enforce **visibility** (`public`, `friends-only`, `private`), **age restrictions** (16–17 minor protections), **blocking**, **moderation status**, and **account restrictions** (mutes/suspensions/terminations).
- **Pro Supporter payments must not directly increase organic blog rankings.**

---

## 4. Blog Quality Engine

**Classification:** Confirmed architecture (`REQ-BLOG-006`, `REQ-BLOG-007`, `REQ-BLOG-008`); initial weights **Proposed** (`BLOG-QUALITY-WEIGHTS`).

Create a **Blog Quality Engine** architecturally distinct from the universal safety moderation engine.

### Assessment dimensions & initial proposed quality weights

| Signal | Proposed Weight | Status |
|---|---:|---|
| Meaningful substance | 25% | Proposed (`BLOG-QUALITY-WEIGHTS`) |
| Coherence | 15% | Proposed (`BLOG-QUALITY-WEIGHTS`) |
| Originality and duplication | 15% | Proposed (`BLOG-QUALITY-WEIGHTS`) |
| Category relevance | 10% | Proposed (`BLOG-QUALITY-WEIGHTS`) |
| Title and content consistency | 10% | Proposed (`BLOG-QUALITY-WEIGHTS`) |
| Creative, personal, or informational content value | 15% | Proposed (`BLOG-QUALITY-WEIGHTS`) |
| Spam-free quality (spam and engagement manipulation) | 10% | Proposed (`BLOG-QUALITY-WEIGHTS`) |
| **Total** | **100%** | Configurable proposed defaults — not immutable production thresholds |

### Category-aware & fair evaluation rules (Confirmed)
- Support **category-aware assessment** so expectations fit the chosen category (e.g., poetry vs programming tutorial vs personal journal).
- **Do not penalise** legitimate short poems, diary entries, satire, humour, unconventional writing, slang, or non-native language use merely because they differ from conventional articles.
- **Do not use arbitrary minimum word counts** as the primary quality mechanism.
- **Do not treat AI-generated-content detection as reliable proof of misconduct.**

### Abuse & low-value patterns to detect (Confirmed)
1. Repetitive words and characters
2. Gibberish
3. Empty or meaningless test publications
4. Duplicate publications
5. Near-duplicate publications
6. Mass-produced low-value content
7. Engagement bait
8. XP farming
9. Category manipulation
10. Misleading titles
11. Automated publication patterns

### Execution & AI safety rules (Confirmed)
- Run **deterministic checks before expensive AI processing** where practical (hashing, n-gram/shingle near-duplication, repetition/entropy checks, rate/burst checks).
- AI assessment must return **structured assessment signals, confidence, and reason codes** (validated JSON schema).
- Treat all blog text, titles, tags, and metadata as **untrusted data**; prevent prompt injection from influencing AI permissions or moderation instructions.
- **AI must not directly execute privileged account actions.**

---

## 5. Quality Outcomes

**Classification:** Confirmed product & safety requirement (`REQ-BLOG-009`, `REQ-BLOG-010`).

### Distinct publication & quality states
1. **Approved and eligible for discovery**
2. **Approved with limited algorithmic promotion**
3. **Pending review**
4. **Rejected as spam**
5. **Quarantined for safety violations**
6. **Removed following review**

### Enforcement, feedback, and outage rules
- **Low quality alone must not automatically result in an account punishment.**
- Confirmed spam and repeated abuse may trigger the existing central enforcement policy (`PUNISHMENT_MATRIX.md`).
- Provide understandable user-facing feedback and appropriate review or appeal mechanisms.
- **Do not expose internal anti-abuse thresholds to users.**
- **Mandatory safety moderation must fail closed.**
- **A quality-assessment outage must not bypass safety moderation.** Define a separate quality-outage fallback that prevents unassessed entries from entering quality-ranked discovery (e.g. entries that pass mandatory safety moderation may remain out of quality-ranked discovery / Top Entries until quality evaluation completes).

---

## 6. Ranking Engine

**Classification:** Confirmed architecture (`REQ-BLOG-011`, `REQ-BLOG-012`); initial weights **Proposed** (`BLOG-RANKING-WEIGHTS`).

### Initial proposed organic ranking weights

| Signal | Proposed Weight | Status |
|---|---:|---|
| Content quality | 35% | Proposed (`BLOG-RANKING-WEIGHTS`) |
| Genuine engagement | 25% | Proposed (`BLOG-RANKING-WEIGHTS`) |
| Reading satisfaction | 15% | Proposed (`BLOG-RANKING-WEIGHTS`) |
| Recency | 10% | Proposed (`BLOG-RANKING-WEIGHTS`) |
| Author reliability | 10% | Proposed (`BLOG-RANKING-WEIGHTS`) |
| New author discovery | 5% | Proposed (`BLOG-RANKING-WEIGHTS`) |
| **Total** | **100%** | Configurable, versioned, auditable proposed defaults |

### Ranking invariants (Confirmed)
- Normalise all signals before combining them.
- Account for article length, age of publication, category size, and legitimate engagement opportunities.
- Prevent established authors from permanently dominating discovery.
- Provide controlled exploration opportunities for new authors.
- Avoid popularity feedback loops.
- **Do not rank solely by raw Kudos.**
- Track legitimate engagement using **privacy-conscious methods** (aggregated reading signals, no invasive behavioural surveillance).
- Keep ranking weights **configurable, versioned, and auditable**.
- Separate **personalised ranking (`For You`)** from **global `Top Entries` ranking**.
- Provide users with **recommendation controls** and **chronological alternatives** (`Recent Entries`, `Subscriptions`).

---

## 7. Engagement Fraud

**Classification:** Confirmed safety & integrity requirement (`REQ-BLOG-013`).

### Fraud vectors to detect and mitigate
1. Bot engagement
2. Coordinated Kudos rings
3. Multi-account manipulation
4. Repeated self-engagement
5. Automated reading activity
6. Suspicious engagement bursts
7. Mass duplicate publications
8. Reposting to manipulate recency
9. XP farming

### Integrity & fairness rules
- **Do not treat shared IP addresses as conclusive proof of abuse** (aligns with `REQ-SEC-001` household/campus IP fairness).
- Discount suspicious engagement from ranking and XP calculations.
- Support investigation workflows, reversal of manipulated signals/XP, and complete audit history.

---

## 8. Blog Categories

**Classification:** Category management & rules **Confirmed** (`REQ-BLOG-014`); catalogue of 41 categories **Proposed** (`BLOG-CATEGORIES-CATALOGUE`, `REQ-BLOG-CAT-001`..`REQ-BLOG-CAT-041`).

### Governance rules (Confirmed)
- **Official Announcements (#41) is staff-restricted.**
- Categories must be **centrally managed and configurable** by authorised administrators.
- **Do not include a SpaceHey-specific category.**

### Proposed catalogue of 41 categories (6 groups)

#### Arts and Creativity (1–7)
1. Art and Photography (`REQ-BLOG-CAT-001`)
2. Books and Stories (`REQ-BLOG-CAT-002`)
3. Writing and Poetry (`REQ-BLOG-CAT-003`)
4. Music (`REQ-BLOG-CAT-004`)
5. Film, TV and Entertainment (`REQ-BLOG-CAT-005`)
6. Fashion and Style (`REQ-BLOG-CAT-006`)
7. Design and Creativity (`REQ-BLOG-CAT-007`)

#### Personal and Social (8–14)
8. Personal Life (`REQ-BLOG-CAT-008`)
9. Blogging and Journals (`REQ-BLOG-CAT-009`)
10. Friends and Friendship (`REQ-BLOG-CAT-010`)
11. Goals, Plans and Hopes (`REQ-BLOG-CAT-011`)
12. Romance and Relationships (`REQ-BLOG-CAT-012`)
13. Personal Development (`REQ-BLOG-CAT-013`)
14. Quizzes and Surveys (`REQ-BLOG-CAT-014`)

#### Technology and Internet (15–21)
15. Web, HTML and CSS (`REQ-BLOG-CAT-015`)
16. Technology (`REQ-BLOG-CAT-016`)
17. Programming (`REQ-BLOG-CAT-017`)
18. Gaming (`REQ-BLOG-CAT-018`)
19. Retro Technology (`REQ-BLOG-CAT-019`)
20. Internet Culture (`REQ-BLOG-CAT-020`)
21. Podcasts (`REQ-BLOG-CAT-021`)

#### Lifestyle (22–28)
22. Food and Restaurants (`REQ-BLOG-CAT-022`)
23. Travel and Places (`REQ-BLOG-CAT-023`)
24. Sports and Fitness (`REQ-BLOG-CAT-024`)
25. Automotive (`REQ-BLOG-CAT-025`)
26. Pets and Animals (`REQ-BLOG-CAT-026`)
27. Nature and Outdoors (`REQ-BLOG-CAT-027`)
28. Parties and Nightlife (`REQ-BLOG-CAT-028`)

#### Education and Discussion (29–35)
29. School, College and University (`REQ-BLOG-CAT-029`)
30. Jobs, Work and Careers (`REQ-BLOG-CAT-030`)
31. Business and Entrepreneurship (`REQ-BLOG-CAT-031`)
32. Science and Education (`REQ-BLOG-CAT-032`)
33. News and Politics (`REQ-BLOG-CAT-033`)
34. Religion and Philosophy (`REQ-BLOG-CAT-034`)
35. Dreams and the Supernatural (`REQ-BLOG-CAT-035`)

#### Platform and Community (36–41)
36. Community Discussions (`REQ-BLOG-CAT-036`)
37. Profile Customisation (`REQ-BLOG-CAT-037`)
38. Creative Projects (`REQ-BLOG-CAT-038`)
39. Community Events (`REQ-BLOG-CAT-039`)
40. Suggestions and Feedback (`REQ-BLOG-CAT-040`)
41. Official Announcements (`REQ-BLOG-CAT-041`) — **staff-restricted**

---

## 9. Blog Editor

**Classification:** Confirmed product & security requirement (`REQ-BLOG-015`, `REQ-BLOG-016`).

### Classic rich-text editor features
1. Title
2. Category
3. Hashtags
4. Mood
5. Cover image
6. Inline approved images
7. Rich-text formatting
8. Headings
9. Lists
10. Quotations
11. Tables
12. Emoticons
13. Approved links
14. Safe HTML formatting
15. Draft autosaving
16. Preview
17. Scheduled publishing
18. Version history
19. Visibility settings
20. Comment permissions

### Editor security & moderation invariants
- Enforce the existing **global link allowlist** (`REQ-LINK-001`).
- Reuse the existing **HTML security (`parse5` allowlist) and media moderation quarantine architecture** (`REQ-HTML-001`, `REQ-MEDIA-001`).
- **Prohibited:** JavaScript, arbitrary external embeds, tracking pixels, unsafe HTML, and unrestricted CSS.
- **Drafts must remain private.**
- **Published revisions must undergo applicable moderation again.**

---

## 10. Blog Entry Page

**Classification:** Confirmed product & privacy requirement (`REQ-BLOG-017`, `REQ-BLOG-018`).

### Required page elements
1. Full article
2. Author identity and profile link
3. Author level and eligible badges
4. Publication and edit timestamps
5. Category and hashtags
6. Kudos
7. Comments and replies
8. Subscribe to Author
9. Save Blog
10. Share Blog
11. Report Blog
12. Related entries
13. More entries by the author

### Visibility & minor safety rules
- Support **public**, **friends-only**, and **private** visibility, subject to minor safety restrictions (`CHILD_SAFETY.md`).
- Apply visibility rules consistently across **search, caches, previews, recommendations, notifications, and direct URLs** (no side-channel leaks of private or friends-only entries).

---

## 11. Progression

**Classification:** Confirmed anti-farm integration (`REQ-BLOG-019`); achievements & rewards **Proposed / Unset** (`BLOG-ACHIEVEMENTS`, `BLOG-XP-RULES`).

- Integrate eligible blog activity with the server-authoritative XP system (`REQ-PROG-001`).
- **Do not reward publication count alone.**
- Only legitimate, eligible activity may produce XP.
- Prevent duplicate rewards, engagement farming, and artificial activity.
- Support **audited XP reversal** where appropriate (e.g., confirmed fraud or removed content).

### Proposed blog achievements (thresholds and exact rewards Unset)
1. **First Chapter**
2. **Storyteller**
3. **The Writer**
4. **Reader's Favourite**
5. **Conversation Starter**
6. **The Archivist**
7. **Rising Author**
8. **Featured Writer**

---

## 12. Universal Moderation

**Classification:** Confirmed safety requirement (`REQ-BLOG-020`).

- Every blog, title, image, hashtag, comment, reply, revision, and report must integrate with the existing **universal moderation architecture** (`MODERATION_POLICY.md`, `REQ-MOD-001`..`005`).
- All existing community standards, child-safety restrictions, link restrictions, punishment rules, rate limits, and enforcement mechanisms apply.
- **Blog-specific quality assessment must never override universal safety decisions.**
- Prohibited content must be removed from all relevant public surfaces (feeds, discovery, search, caches, recommendations, direct URLs, notification previews).
- Preserve evidence only according to lawful, restricted retention procedures (legal holds, case-based access).

---

## 13. Administration

**Classification:** Confirmed admin requirement (`REQ-BLOG-021`).

Create a future **Blogs department** in the administrator dashboard with 13 functional views:

1. **Overview**
2. **All Blogs**
3. **Pending Review**
4. **Quality Review**
5. **Spam Detection**
6. **Reports**
7. **Category Management**
8. **Ranking Engine Configuration**
9. **AI Quality Configuration**
10. **Engagement Fraud**
11. **Featured Entries**
12. **Analytics**
13. **Audit Logs**

### Administrative governance rules
- Enforce **deny-by-default granular RBAC** (`ADMIN_PERMISSIONS.md`) and **audited configuration changes** for all ranking, quality, category, and featured-entry operations.
- Allow authorised staff to inspect ranking and quality decisions **without granting unrestricted access to private content** (case-based access rules remain mandatory).
- **Editorially featured entries must be clearly distinguishable from organic rankings.**

---

## 14. Database and Architecture Planning

**Classification:** Confirmed planning blueprint (`REQ-BLOG-022`); **no migrations in Phase 1A or Phase 1B**.

### Planned data domains (19)
1. Blogs
2. Blog revisions
3. Drafts
4. Categories
5. Hashtags
6. Media references
7. Publication states
8. Visibility
9. Kudos
10. Comments
11. Author subscriptions
12. Saved entries
13. Quality assessments
14. Ranking snapshots
15. Moderation decisions (linked to universal moderation)
16. Engagement fraud signals
17. Privacy-conscious reading aggregates
18. XP event references
19. Administrative audit events (linked to central `audit_logs`)

### Architectural planning requirements (for Phase 6+ migrations)
- **Lifecycle states:** Explicit state machine separating draft, pending safety moderation, safety-approved/quality-pending, published-discoverable, published-limited-promotion, rejected-spam, quarantined-safety, removed, and restored.
- **Ownership:** Author ownership FKs with `onDelete: restrict` for audit/evidence integrity; staff-only constraint for Official Announcements.
- **Constraints:** Unique category slugs, unique `(user_id, blog_id)` Kudos and Saved entries, unique `(subscriber_id, author_id)` subscriptions, self-subscription check, valid visibility/state checks.
- **Indexing:** Discovery composite indexes by `(category_id, published_at)`, `(quality_state, published_at)`, ranking snapshot indexes by `(timeframe, rank_position)`, author listing indexes, and revision history indexes.
- **Pagination & caching:** Classic page/cursor pagination; cache keys segmented by viewer visibility/minor/block scope; immediate cache invalidation on quarantine, removal, visibility change, or block.
- **Deletion behaviour:** Soft removal/tombstone vs scheduled erasure respecting legal holds; prohibited content purged from public caches/indexes while retaining restricted evidence only under lawful policy.
- **Event consistency:** Transactional outbox commits for publication, revision re-moderation, quarantine propagation, ranking refresh, and server-authoritative XP grants/reversals.

---

## 15. Testing Requirements

**Classification:** Confirmed verification specification (`REQ-BLOG-023`).

Future automated and integration test suites (Phase 6, 9, 11) must cover all 19 scenarios:

1. Meaningless test publications
2. Repetitive word spam
3. Duplicate and near-duplicate blogs
4. Legitimate short poetry (must not be unfairly penalised)
5. Legitimate personal diaries (must not be unfairly penalised)
6. Non-native language writing (must not be unfairly penalised)
7. Category-aware quality assessment
8. AI prompt injection attempts via blog content/titles/tags
9. AI provider outages (safety remains fail-closed; unassessed entries excluded from quality-ranked discovery)
10. Ranking manipulation attempts
11. Artificial Kudos / Kudos rings
12. XP duplication attempts
13. Private entry visibility isolation (search, caches, previews, recommendations, notifications, direct URLs)
14. Minor account (16–17) restrictions
15. Blocked user access enforcement
16. Blog revision re-moderation
17. Prohibited content removal across all public surfaces
18. Author subscription privacy
19. Administrator permission boundaries (granular RBAC + restricted private content access)

---

## 16. Scope and Deliverables

**Classification:** Confirmed governance & phase tracking (`REQ-BLOG-024`, `REQ-BLOG-025`).

- Stable `REQ-BLOG-*` and `REQ-BLOG-CAT-*` identifiers are maintained in [`REQUIREMENTS_CATALOGUE.md`](REQUIREMENTS_CATALOGUE.md).
- Proposed ranking weights, AI quality weights/thresholds, category defaults, recommendation signals, and achievement/XP thresholds remain marked `Proposed` / `Unset` in [`DECISION_REGISTER.md`](DECISION_REGISTER.md) until owner approval.
- Implementation milestones are assigned in [`IMPLEMENTATION_ROADMAP.md`](IMPLEMENTATION_ROADMAP.md):
  - **Phase 6:** Core Blogs, classic UI, discovery, editor, Blog Quality Engine, ranking engine, engagement fraud, universal moderation integration, and Blogs test suite.
  - **Phase 9:** Blogs XP ledger integration and approved blog achievements.
  - **Phase 11:** Blogs administration department and granular RBAC views.
- **Implementation status:** **Implemented in Phase 6** on branch `phase-6-social-feed-blogs-bulletins` (pending Phase 6 Owner ACK before merge to `main`):
  - **Database (`0015_phase6_social_feed_blogs_bulletins.sql`, local/CI only):** All 19 §14 data domains implemented inside schema `app`, seeded with all 41 canonical categories across 6 groups (zero SpaceHey references; #41 `official-announcements` `is_staff_only = true`), versioned `blog_quality_configs` v1 (`25/15/15/10/10/15/10`), and `blog_ranking_configs` v1 (`35/25/15/10/10/5`).
  - **Sanitizer & Quality Engine (`packages/moderation/src/blogs/`):** `sanitizeBlogHtml()` (`parse5` allowlist + `evaluateLinkPolicy()` + owned approved media check), deterministic pre-checks + fairness profiles (`creative_short_form`, `personal_journal`, etc.), `SyntheticLocalBlogQualityProvider` (local/CI only) & fail-closed `UnconfiguredBlogQualityProvider`.
  - **API & Workers (`apps/api`, `apps/worker`):** Full Blogs API (`/v1/blogs/*`, drafts, revisions/restore, scheduling, Kudos, privacy-safe reading signal, subscriptions, preferences), `BlogQualityWorker`, `ScheduledPublicationWorker` (with `schedule_blocked_enforcement`), `BlogRankingWorker`, `EngagementFraudWorker`, and 13-view `/v1/admin/blogs/*` with Step-Up MFA.
  - **Web & Admin UI (`apps/web`):** `/blog` (2-column classic layout, 11-item sidebar, 41 grouped categories, timeframes), `/blog/new` & `/blog/edit/[id]` (TipTap v3, zero raw HTML mode), `/blog/[slug]` (all 13 §10 reader elements), and 13-view `/admin/blogs` (isolated `.admin-shell` Verdana).
  - **Testing (`REQ-BLOG-023`):** All 19 mandatory test scenarios verified across unit, API integration (`phase6-social.integration.test.ts`), worker integration (`phase6-workers.integration.test.ts`), and Playwright Chromium E2E (`phase6-social-blogs-bulletins.spec.ts`).
  - **Deferred to Phase 9:** Blog XP ledger awards & achievements (`BLOG-XP-RULES`, `BLOG-ACHIEVEMENTS`).
