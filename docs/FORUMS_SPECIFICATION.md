# Phase 7 — Classic Forums Implementation Specification

> **Status:** Implemented & verified locally/CI on branch `phase-7-classic-forums` (awaiting owner approval prior to `main` merge).  
> **Immutable Requirements Source:** [`docs/ORIGINAL_MASTER_SPECIFICATION.md`](ORIGINAL_MASTER_SPECIFICATION.md) §15 (§15.1–§15.3) and [`docs/REQUIREMENTS_CATALOGUE.md`](REQUIREMENTS_CATALOGUE.md) (`REQ-FORUM-CAT-001`..`REQ-FORUM-CAT-032`, `REQ-FORUM-001`).  
> **Hosted Supabase:** Untouched (remains at `v0.1.0-foundation`). Migration `0017_phase7_classic_forums.sql` is local/CI only until owner deployment authorization.

---

## 1. Original Requirement Mapping

| Requirement ID | Master Spec Ref | Implementation Summary | Verification Surface |
| --- | --- | --- | --- |
| `REQ-FORUM-CAT-001`..`REQ-FORUM-CAT-032` | §15.1 | All 6 category groups and 32 canonical forums seeded idempotently via `seedPhase7ForumCatalogue()` (`packages/db/src/phase7-seed.ts`); zero SpaceHey references; fully admin-editable via `/admin/forums` without migrations. | DB integration, API integration, Playwright Chromium E2E (`/forum` asserts 6 groups & 32 links). |
| `REQ-FORUM-001` | §15.2–§15.3 | Classic Courier New forum UX: boards, topics, paginated replies, BBCode + safe HTML authoring with live preview, 48 inline-SVG emoticons, polls, moderated signatures, quotes with live redaction, subscriptions, favorites, unread tracking, edit revision history, forum search, universal moderation, and 14-view Verdana `/admin/forums` console. | Unit (`forum-moderation.test.ts`), DB, Worker (`phase7-workers.integration.test.ts`), API (`phase7-forums.integration.test.ts`), Playwright Chromium E2E (`phase7-classic-forums.spec.ts`). |
| `REQ-MOD-001` | §19 | All forum topics, replies, and signatures pass through `ModerationGatewayService` + `ModerationJobProcessor` (single universal engine, no per-feature punishment forks). | Worker & API integration tests. |
| `REQ-LINK-001` | §18 | All forum hyperlinks evaluated through shared `evaluateLinkPolicy()` allowlist inside `sanitizeForumHtml()`. | `packages/moderation/src/forums/forum-moderation.test.ts`. |
| `REQ-NAV-001` | §4 | `/forum` wired directly from the classic 14-item global nav (`Forums`) and `/search` (`Forums` link). | Playwright Chromium E2E. |

---

## 2. All 6 Category Groups & 32 Seeded Forum Boards

Seeded idempotently in `packages/db/src/phase7-seed.ts` (all editable via `/admin/forums` without schema migrations; names/slugs explicitly reject external brand leakage such as `spacehey`).

### Group 1 — Community and Everyday Life (`community_everyday_life`)
1. `general-discussion` — **General Discussion** (public, members)
2. `introductions-and-friends` — **Introductions and Friends** (public, members)
3. `life-and-personal-growth` — **Life and Personal Growth** (public, members)
4. `goals-plans-and-dreams` — **Goals, Plans and Dreams** (public, members)
5. `helping-each-other` — **Helping Each Other** (public, members)
6. `relationships-and-friendships` — **Relationships and Friendships** (public, members; **prominent `safetyNotice` banner** prohibiting dating ads, sexual solicitation, and adults targeting minors)

### Group 2 — Creativity and Entertainment (`creativity_entertainment`)
7. `art-and-photography` — **Art and Photography**
8. `books-and-stories` — **Books and Stories**
9. `writing-and-poetry` — **Writing and Poetry**
10. `music` — **Music**
11. `movies-tv-and-celebrities` — **Movies, TV and Celebrities**
12. `gaming` — **Gaming**
13. `podcasts` — **Podcasts**

### Group 3 — Lifestyle and Interests (`lifestyle_interests`)
14. `fashion-and-style` — **Fashion and Style**
15. `food-and-cooking` — **Food and Cooking**
16. `travel-and-places` — **Travel and Places**
17. `pets-and-animals` — **Pets and Animals**
18. `automotive` — **Automotive**
19. `sports-and-fitness` — **Sports and Fitness**

### Group 4 — Technology and Nostalgia (`technology_nostalgia`)
20. `web-html-and-css` — **Web, HTML and CSS**
21. `technology-and-programming` — **Technology and Programming**
22. `profile-design-and-layouts` — **Profile Design and Layouts**
23. `retro-internet-and-nostalgia` — **Retro Internet and Nostalgia**

### Group 5 — Education and Discussion (`education_discussion`)
24. `school-college-and-university` — **School, College and University**
25. `jobs-work-and-careers` — **Jobs, Work and Careers**
26. `news-and-politics` — **News and Politics** (`subjectNeutralModeration: true`)
27. `religion-and-philosophy` — **Religion and Philosophy** (`subjectNeutralModeration: true`)
28. `dreams-and-the-supernatural` — **Dreams and the Supernatural**

### Group 6 — Official Platform Forums (`official_platform_forums`)
29. `announcements` — **Announcements** (`postingPolicy: "staff_only_topics"`, `isStaffOnlyTopics: true`; topic creation requires `forums.official.publish`)
30. `suggestions-and-feedback` — **Suggestions and Feedback**
31. `technical-support` — **Technical Support**
32. `quizzes-and-surveys` — **Quizzes and Surveys**

---

## 3. API Endpoints

Frontend routes call same-origin `/api/*`, which Next.js rewrites to `${API_INTERNAL_ORIGIN}/v1/*`.

### Public & Authenticated Member Endpoints (`apps/api/src/forums/forums.controller.ts`)

| Method & Path | Guards | Purpose |
| --- | --- | --- |
| `GET /v1/forums` | `OptionalAuthSessionGuard` | Forum index (6 groups, 32 boards, live aggregate stats). |
| `GET /v1/forums/emoticons` | Public | Active 48 inline-SVG retro emoticons catalogue. |
| `GET /v1/forums/recent` | `OptionalAuthSessionGuard` | Paginated recent published topics (block & visibility filtered). |
| `GET /v1/forums/unanswered` | `OptionalAuthSessionGuard` | Paginated unanswered published topics (`replies_count = 0`). |
| `GET /v1/forums/search` | `OptionalAuthSessionGuard`, `AuthRateLimitGuard` (`forum_search`) | Full-text search across published topics & replies (respects visibility & blocks). |
| `GET /v1/forums/boards/:slug` | `OptionalAuthSessionGuard` | Board metadata, safety notice, viewer `canCreateTopic` / `isSubscribed`, paginated topics. |
| `POST /v1/forums/boards/:slug/read` | `AuthSessionGuard`, `AuthCsrfGuard` | Mark board read for viewer. |
| `POST /v1/forums/boards/:slug/subscribe` | `AuthSessionGuard`, `AuthCsrfGuard` | Subscribe to board (fail-closed 404 on `staff_only` boards for non-staff). |
| `DELETE /v1/forums/boards/:slug/subscribe` | `AuthSessionGuard`, `AuthCsrfGuard` | Unsubscribe from board. |
| `POST /v1/forums/boards/:slug/topics` | `AuthSessionGuard`, `AuthCsrfGuard`, `AuthRateLimitGuard` | Create topic (BBCode/HTML, optional media, optional poll); enforces `isStaffOnlyTopics` and cooldown deduplication. |
| `GET /v1/forums/topics/:id` | `OptionalAuthSessionGuard` | Thread view: OP, paginated replies, poll, viewer subscription/favorite state, live quote redaction, author sidebars. |
| `PATCH /v1/forums/topics/:id` | `AuthSessionGuard`, `AuthCsrfGuard`, `AuthRateLimitGuard` | Author edit creating new moderated revision (blocked on locked/terminal topics). |
| `DELETE /v1/forums/topics/:id` | `AuthSessionGuard`, `AuthCsrfGuard` | Author delete via `RemovalPropagationService`. |
| `GET /v1/forums/topics/:id/revisions` | `AuthSessionGuard` | Topic revision history (restricted to author & `forums.topics.moderate`). |
| `POST /v1/forums/topics/:id/read` | `AuthSessionGuard`, `AuthCsrfGuard` | Update viewer `lastReadReplyNumber` watermark. |
| `POST` / `DELETE /v1/forums/topics/:id/subscribe` | `AuthSessionGuard`, `AuthCsrfGuard` | Subscribe/unsubscribe topic (enforces topic visibility & blocks on subscribe). |
| `POST` / `DELETE /v1/forums/topics/:id/favorite` | `AuthSessionGuard`, `AuthCsrfGuard` | Favorite/unfavorite topic (enforces topic visibility & blocks on favorite). |
| `POST` / `DELETE /v1/forums/topics/:id/reactions` | `AuthSessionGuard`, `AuthCsrfGuard`, `AuthRateLimitGuard` | React/unreact on topic (enforces topic visibility & blocks). |
| `POST /v1/forums/topics/:id/poll/vote` | `AuthSessionGuard`, `AuthCsrfGuard`, `AuthRateLimitGuard` | Cast poll vote under transactional `FOR SHARE` topic + `FOR UPDATE` poll row locks; enforces visibility, blocks, lock state, expiry, and single-vote integrity. |
| `POST /v1/forums/topics/:id/replies` | `AuthSessionGuard`, `AuthCsrfGuard`, `AuthRateLimitGuard` | Create reply with optional quote references under `FOR UPDATE` topic lock check. |
| `DELETE /v1/forums/replies/:id` | `AuthSessionGuard`, `AuthCsrfGuard` | Author delete reply (triggers live quote redaction across quoting replies). |
| `POST` / `DELETE /v1/forums/replies/:id/reactions` | `AuthSessionGuard`, `AuthCsrfGuard`, `AuthRateLimitGuard` | React/unreact on reply (enforces reply & topic visibility + blocks). |
| `POST /v1/forums/preview` | `AuthSessionGuard`, `AuthCsrfGuard`, `AuthRateLimitGuard` | Server-side BBCode/HTML sanitization preview returning `{ sanitizedHtml, plainText, warnings, unsupportedTags }`. |
| `GET /v1/forums/me/activity` | `AuthSessionGuard` | Member activity tabs: `created`, `participated`, `subscribed`, `favorites`, `drafts`, `moderation`. |
| `GET` / `PUT` / `DELETE /v1/forums/me/signature` | `AuthSessionGuard` (+ `AuthCsrfGuard` on writes) | View/save/delete personal moderated signature. |
| `GET` / `POST` / `DELETE /v1/forums/drafts` (`/:id`) | `AuthSessionGuard` (+ `AuthCsrfGuard` on writes) | Private author-only drafts (`author_user_id = userId` enforced on all queries). |
| `POST /v1/forums/reports` | `AuthSessionGuard`, `AuthCsrfGuard`, `AuthRateLimitGuard` | Confidential report submission for `forum_topic`, `forum_reply`, or `forum_signature`. |

### Staff Administration Endpoints (`apps/api/src/forums/forum-admin.controller.ts`)

All routes require `AuthSessionGuard` (staff-tier session with mandatory MFA) + live `RbacService.assertAuthorized()` permission checks; state-mutating routes enforce `AuthCsrfGuard`; high-impact mutations enforce Step-Up MFA (`lastStepUpAt` forwarded from `req.authSession.lastStepUpAt`).

| Method & Path | Permission | Step-Up MFA | Purpose |
| --- | --- | :---: | --- |
| `GET /v1/admin/forums/overview` | `forums.overview.read` | — | Live PostgreSQL overview counters (boards, topics, replies, pending queues, open `moderation_reports`). |
| `GET /v1/admin/forums/groups` & `/boards` | `forums.overview.read` | — | List all category groups and boards. |
| `POST /v1/admin/forums/groups` | `forums.categories.manage` | Yes | Create forum category group (audited). |
| `POST /v1/admin/forums/boards` | `forums.categories.manage` | Yes | Create forum board (rejects disallowed external brand names; audited). |
| `PATCH /v1/admin/forums/boards/:id` | `forums.categories.manage` | Yes | Update board name, description, visibility, policy, archive state, safety notice (audited). |
| `GET /v1/admin/forums/topics` | `forums.overview.read` | — | List topics by filter (`all`, `pending`, `pinned`, `locked`, `archived`, `quarantined`, `removed`). |
| `POST /v1/admin/forums/topics/:id/action` | `forums.topics.moderate` / `forums.official.publish` | On remove/quarantine/restore | Pin, unpin, announce, unannounce, lock, unlock, move, archive, unarchive, quarantine, remove, restore (enforces staff hierarchy + append-only audit). |
| `POST /v1/admin/forums/topics/merge` | `forums.topics.moderate` | Yes | Transactional topic merge with redirect (`mergedIntoTopicId`). |
| `POST /v1/admin/forums/topics/:id/split` | `forums.topics.moderate` | Yes | Transactional topic split moving selected replies into a new topic. |
| `GET /v1/admin/forums/replies` | `forums.overview.read` | — | List replies by filter (`all`, `pending`, `quarantined`, `removed`). |
| `POST /v1/admin/forums/replies/:id/action` | `forums.replies.moderate` | Yes | Remove, quarantine, or restore reply (enforces staff hierarchy + audit). |
| `GET /v1/admin/forums/reports` | `forums.reports.read` | — | View forum reports from `app.moderation_reports`. |
| `GET /v1/admin/forums/signatures` | `forums.signatures.moderate` | — | View member signatures queue. |
| `POST /v1/admin/forums/signatures/:userId/action` | `forums.signatures.moderate` | — | Approve, reject, quarantine, or remove a member signature (hierarchy checked + audited). |
| `GET /v1/admin/forums/spam-signals` | `forums.analytics.read` | — | Duplicate `content_sha256` clusters over last 7 days. |
| `GET /v1/admin/forums/analytics` | `forums.analytics.read` | — | Top boards & unanswered topics count. |
| `GET /v1/admin/forums/logs` | `forums.overview.read` | — | Append-only `app.forum_moderation_actions` audit log. |

---

## 4. Data Model & Least-Privilege Role Boundaries

Local forward migration `packages/db/migrations/0017_phase7_classic_forums.sql` adds **20 `app`-schema tables** (total: **18 migrations `0000`–`0017`, 126 `app` tables, 0 `public` tables**):

1. `app.forum_category_groups`
2. `app.forums`
3. `app.forum_topics` (with GIN `tsvector` full-text search index on title + plain text)
4. `app.forum_topic_revisions`
5. `app.forum_topic_media`
6. `app.forum_polls`
7. `app.forum_poll_options`
8. `app.forum_poll_votes` (unique `(poll_id, option_id, user_id)`)
9. `app.forum_replies` (with GIN `tsvector` index and unique `(topic_id, reply_number)`)
10. `app.forum_reply_revisions`
11. `app.forum_reply_media`
12. `app.forum_quote_references`
13. `app.forum_signatures` (**primary key: `user_id`**)
14. `app.forum_signature_revisions`
15. `app.forum_signature_media` (unique `user_id`)
16. `app.forum_topic_subscriptions`
17. `app.forum_board_subscriptions`
18. `app.forum_topic_favorites`
19. `app.forum_topic_reads` & `app.forum_board_reads`
20. `app.forum_drafts` & `app.forum_moderation_actions` (append-only) & `app.forum_emoticons`

### Least-Privilege Database Role Enforcement (`packages/db/src/roles.ts`)
- **`retro_api_runtime`**: `INSERT, SELECT` ONLY on `app.forum_moderation_actions` (ZERO `UPDATE`/`DELETE` — append-only enforced at PostgreSQL privilege level). Full scoped DML on member forum tables; zero DDL.
- **`retro_worker_runtime`**:
  - **ZERO access** (`REVOKE ALL`) on `app.forum_drafts` — private user drafts can never be read by background workers.
  - Column-level `UPDATE` grants strictly scoped to promotion & counter columns on `forums`, `forum_topics`, `forum_topic_revisions`, `forum_polls`, `forum_replies`, `forum_reply_revisions`, `forum_signatures`, `forum_signature_revisions`, plus `SELECT, INSERT, DELETE` on `forum_{topic,reply,signature}_media`.
- **`retro_ops_readonly`**: Read-only metadata inspection only; zero access to user drafts, credentials, PII, or moderation actions.

---

## 5. Topic, Reply & Moderation Lifecycle

1. **Submission:** Author creates or edits a topic, reply, or signature. Server validates posting eligibility (email verified, account standing, age state, board posting policy), validates owned approved media IDs, parses BBCode (if selected) via linear-time AST, sanitizes HTML via `parse5`, and writes revision `N` with `status = 'pending_moderation'`.
2. **Moderation Screening:** Submitted to `ModerationGatewayService` (`assessSynchronously: true` for clean text screening; media/flagged content remains `pending_moderation` for async `ModerationJobProcessor` or human staff review).
3. **Async Worker Promotion (`apps/worker/src/moderation-processor.ts`):**
   - Runs under `retro_worker_runtime` using exact schema columns (`content_format`, `sanitized_html`, `plain_text`, `content_sha256`, `media_id` on signatures, PK `user_id` on `forum_signatures`).
   - Enforces **monotonic revision guards** (`rev.revision_number > parent.published_revision_number`), **terminal-state guards** (`deleted`, `removed`, `quarantined`, `expired`, `hidden_by_author`, `merged`), **live author standing & media re-verification**, and **locked/archived topic race guards** (pending replies are never promoted onto a topic locked or archived before worker execution).
   - Activates attached `forum_polls` (`status = 'active'`) on topic approval and cascades rejection/quarantine/removal onto `forum_polls` and `app.notifications`.
   - Increments `edit_count` on edit promotion and marks prior published revisions `superseded`.
4. **Background Reconciliation (`apps/worker/src/phase7-workers.ts`):**
   - `ForumActivityReconcileWorker` reconciles `topics_count`, `replies_count`, and last-activity pointers across all active boards.
   - `ForumNotificationWorker` fans out eligible board subscription notifications while checking live blocks and the minor anti-contact guard.
5. **Removal Propagation (`RemovalPropagationService`):** Author deletes or staff removals/quarantines transition status, clear notifications, trigger live quote redaction, and keep thread reply numbering intact with safe placeholders (`[Reply removed by author]`).

---

## 6. BBCode & HTML Security

- **Deterministic AST BBCode Parser (`packages/moderation/src/forums/bbcode-parser.ts`):** Single-pass linear-time tokenizer + AST builder (zero catastrophic backtracking regexes), max nesting depth `6`, max AST nodes `500`, max `3` top-level quotes per reply, max quote depth `2`. Emits explicit `warnings` and `unsupportedTags` returned in `/v1/forums/preview` and write responses.
- **HTML Sanitizer (`packages/moderation/src/forums/forum-html-sanitizer.ts`):** `parse5` AST allowlist stripping `<script>`, `<iframe>`, `<object>`, `<embed>`, `<svg>`, `style`, `on*` event attributes, and disallowed protocols (`javascript:`, `data:`, `vbscript:`). All hyperlinks pass through `evaluateLinkPolicy()` and receive `rel="noopener noreferrer ugc"`. Images restricted to validated owned approved media UUIDs (`/v1/media/:id/file`).
- **Host Security Headers (`apps/web/next.config.ts`):** `/forum` and `/forum/:path*` serve `Referrer-Policy: no-referrer`, `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and host `Content-Security-Policy`.

---

## 7. Signatures, Emoticons, Polls, Subscriptions & Quote Redaction

- **Signatures:** Keyed by `user_id` on `app.forum_signatures`. Enforces strict `sanitizeForumSignatureHtml()` bounds (max 300 chars, max 4 lines, max 1 owned approved signature image, no blockquotes/tables/headings). Moderated through the universal moderation engine. Users can hide signatures via preferences.
- **Emoticons:** 48 original `CC0-1.0` inline-SVG pixel-art emoticons across 9 categories in `packages/db/src/phase7-emoticons.ts`. Static geometry only (`<svg>`, `<rect>`, `<circle>`, `<path>`, `<line>`, `<polygon>`); zero scripts, event handlers, `foreignObject`, or external URLs. Not user-uploadable.
- **Polls:** Single- or multi-choice polls attached at topic creation (2–10 options, optional close date). Voting acquires `FOR SHARE` on `forum_topics` and `FOR UPDATE` on `forum_polls`, preventing concurrent duplicate votes on single-choice polls and lock-while-voting races.
- **Subscriptions & Favorites:** Board and topic subscriptions + topic favorites enforce topic/board visibility and bidirectional blocks fail-closed (`404`) on creation. Unsubscribe/unfavorite always allowed for cleanup.
- **Live Quote Redaction:** Quotes store source references in `app.forum_quote_references` and `data-quote-index` attributes on `<blockquote>`. On thread read, every quote's source status, author standing, and bidirectional block status with the viewer are re-evaluated live; redacted quotes are replaced via a **balanced `<blockquote>` nesting scanner** (`redactBalancedBlockquoteByIndex`) so even nested quotes are completely replaced with `[Quoted content is no longer available]`.

---

## 8. Age & Privacy Restrictions

- **Minor Anti-Contact Guard:** Non-friend adults never trigger forum reply/quote/mention/subscription notifications to 16–17 minor accounts (`notifySubscribersForReply` and `ForumNotificationWorker`).
- **Bidirectional Blocking:** Blocked users cannot view each other's topics/replies, vote on each other's polls, react, subscribe, or favorite (fail-closed `404`), and quoted excerpts from blocked authors are live-redacted.
- **Draft Confidentiality:** `app.forum_drafts` is strictly filtered by `author_user_id = userId` in the API and completely denied (`REVOKE ALL`) to `retro_worker_runtime`.
- **Viewer Context Integrity:** Public read routes (`GET /v1/forums`, `/recent`, `/unanswered`, `/search`, `/boards/:slug`, `/topics/:id`) apply `OptionalAuthSessionGuard` so authenticated viewers get accurate permissions, block filtering, and poll/subscription state without exposing private data to anonymous callers.

---

## 9. Administrative Capabilities (`/admin/forums`)

- Isolated inside `.admin-shell` (Verdana typography, completely separated from Courier New public chrome).
- 14-view console: Overview, Categories & Boards, Moderation Queue, Reports, Topics & Replies, Polls, Signatures, Emoticons, Search & Discovery, Member Standing, Audit Log, Settings & Limits, Announcements, Analytics.
- Granular RBAC permissions (`forums.overview.read`, `forums.categories.manage`, `forums.topics.moderate`, `forums.replies.moderate`, `forums.signatures.moderate`, `forums.reports.read`, `forums.analytics.read`, `forums.official.publish`).
- Staff hierarchy enforcement prevents moderating content authored by equal or higher-ranked staff.
- Mandatory staff TOTP MFA on all admin routes + Step-Up MFA (`lastStepUpAt`) on sensitive structural/destructive actions.

---

## 10. Testing Coverage Matrix (Honest Separation)

| Scenario | Browser E2E (`phase7-classic-forums.spec.ts`) | API Integration (`phase7-forums.integration.test.ts`) | Worker Integration (`phase7-workers.integration.test.ts`) | Unit / DB Integration |
| --- | :---: | :---: | :---: | :---: |
| Forum directory (6 groups, 32 boards) | Yes | Yes | — | Yes (DB seed & schema tests) |
| Board #6 Safety Notice & #29 Staff-only restriction | Yes | Yes | — | Yes |
| Authenticated topic creation (BBCode + live preview + Poll) | Yes | Yes | — | Yes (`forum-moderation.test.ts`) |
| Moderation & eligible publication (sync + async worker) | Yes (sync eligible) | Yes | Yes (async `ModerationJobProcessor` promotion + edit + poll activation) | Yes |
| Reply creation & pagination | Yes | Yes | Yes (async reply promotion) | — |
| Quote rendering & live redaction on deletion | Yes | Yes (incl. nested quote redaction) | — | Yes |
| Poll voting & duplicate-vote / concurrency rejection | Yes (UI + single vote) | Yes (concurrent `Promise.all` -> 200/409) | — | — |
| Topic subscriptions & favorites + `/forum/my-topics` | Yes | Yes (incl. block fail-closed) | Yes (`ForumNotificationWorker` fan-out) | — |
| Moderator TOTP MFA login -> `/admin/forums` -> lock -> Audit Log | Yes | Yes | — | Yes (append-only DB grant test) |
| Locked-topic reply rejection (UI + API + worker race guard) | Yes (UI + API) | Yes | Yes (pending reply blocked when locked) | — |
| Moderated signature save & thread rendering | Yes | Yes | Yes (async signature promotion via `user_id` PK) | Yes |
| Forum search, Recent & Unanswered pages | Yes | Yes | — | — |
| Mobile responsive rendering (`390×844`, <= 4px overflow) | Yes | — | — | — |
| Bidirectional block fail-closed on poll/reactions/subs/favs | API only | Yes | Yes (notification suppression) | — |
| Private drafts isolation & worker `forum_drafts` denial | API & DB only | Yes | — | Yes (`roles.integration.test.ts`) |
| Minor anti-contact notification guard | API & Worker only | Yes | Yes | — |
| Non-forum Phase 2 media/profile moderation coexistence | — | — | Yes (`moderation-processor.integration.test.ts` + P7-REV-01 regression) | — |

---

## 11. Outstanding Decisions & Future Phase Slots

- **Inert Future Hooks:** Thread author sidebars expose explicit `progression: null` and `proSupporter: null` placeholders reserved for Phases 9 & 10 with zero fabricated XP, levels, or badges. `ForumsService.onXpEligibleEvent()` emits inert structured hooks with `awardedInPhase7: false`.
- **Unresolved Platform Decisions:** Production moderation provider selection, production filter dictionaries, hosted infrastructure rollout (applying migrations `0004`–`0017` to hosted Supabase), and public registration launch remain governed by [`docs/DECISION_REGISTER.md`](DECISION_REGISTER.md) and require explicit owner approval.
