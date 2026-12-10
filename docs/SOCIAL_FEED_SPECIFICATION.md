# Social Feed, Posts, Comments, Reactions, Hashtags & Search Specification (Phase 6)

> **Status:** Implemented on branch `phase-6-social-feed-blogs-bulletins` (pending Phase 6 Owner ACK before merge to `main`).
> **Product Identity:** Uses `@retro-social/branding` / environment configuration only — public product name, domain, and final brand marks remain unset.

---

## 1. Architectural Overview

Phase 6 introduces the first-party **Social Feed**, **Posts**, **Bounded 2-Level Comments**, **Classic Reactions**, **Saved Bookmarks**, **Hashtag Discovery**, and **Social Search** on top of the Phase 1–5 foundation (opaque sessions, CSRF protection, universal Phase 2 moderation, symmetric user blocks, `AccountEnforcementService`, and `ProfileVisibilityPolicyService`).

- **Chronological First:** Friends feed (`/feed`) and Explore/Recent feeds are strictly chronological (`created_at DESC, id DESC`) using PostgreSQL keyset cursor pagination — zero opaque algorithmic manipulation or attention traps.
- **Classic Aesthetic:** All public social surfaces render inside `.retro-shell` using the early-2000s boxed Courier New design system (`docs/DESIGN_SYSTEM.md`), while staff governance (`/admin/content`) remains isolated inside `.admin-shell` (Verdana).
- **Authenticated Home Extension:** Unauthenticated `/` remains 100% preserved; authenticated visitors receive an additional `Your Social Hub` panel linking directly into `/feed`, `/blog/new`, `/bulletins/new`, and `/notifications`.

---

## 2. Core Data Entities (`packages/db/src/schema/social.ts`, Migration `0015`)

All tables live inside schema `app`:

| Table | Purpose |
|---|---|
| `app.posts` | Canonical post record (`visibility: public \| friends_only \| private`, `status`, `published_revision_id`, `comments_enabled`, `deleted_at`, `search_vector` GIN `tsvector`). |
| `app.post_revisions` | Immutable revision history bound to `moderation_item_id`. Edits create a new pending revision without overwriting the live approved revision until moderation approves. |
| `app.post_drafts` | Private per-user autosave drafts (`retro_worker_runtime` has **ZERO** SQL grants on `app.post_drafts`). |
| `app.post_media` | Join table linking posts to approved `app.media_objects` (`asset_purpose = 'post_image'`). |
| `app.saved_posts` | Private per-user bookmarks (`UNIQUE (user_id, post_id)`). |
| `app.content_comments` | Unified bounded 2-level comments across `post`, `blog`, and `bulletin` (`depth IN (0, 1)`, `root_comment_id`). |
| `app.content_comment_revisions` | Immutable comment edit revisions bound to `moderation_item_id`. |
| `app.content_reactions` | Classic 4-reaction set (`like`, `cool`, `vibe`, `rad`), one per user per target (`UNIQUE (target_type, target_id, user_id)`). |
| `app.hashtags` | Normalized NFKC lowercase hashtags (`2..32` chars, `status: active \| restricted \| blocked`). |
| `app.content_hashtags` | Join table indexing hashtags for published posts and blogs. |

---

## 3. Visibility, Minor Protection & Safety Policy

- **Central Policy (`ContentVisibilityPolicyService`):** Single authoritative visibility evaluator shared across Feed, Posts, Comments, Hashtags, Search, Saved items, Notifications, and parent-inherited Media (`GET /v1/media/:id/file`).
- **Fail-Closed Order:**
  1. Target exists & `deleted_at IS NULL`.
  2. Status is `'published'` (or author viewing own non-removed content).
  3. Author `account_status === 'active'` with no active suspension/termination.
  4. Symmetric block check (`NOT isBlockedBetween(viewer, author)`).
  5. Audience check (`public` requires adult verified author; `friends_only` requires `isOwner || areFriends`; `private` requires `isOwner`).
  6. Comments and media recursively enforce parent visibility.
- **Minor Protection (`MINOR-CONTENT-VISIBILITY`, `Proposed`):** Minors (`minor_16_17`) and unknown-age accounts default to `friends_only`, are excluded from public discovery/search/hashtags, and cannot receive unsolicited comments or subscriptions from non-friend adult accounts (`403 MINOR_INTERACTION_RESTRICTED`).
- **Uniform 404:** Unauthorized direct URLs (`/posts/[id]`, `/v1/media/:id/file`) return `404` with zero existence leakage.
- **Universal Moderation & Removal Propagation:** Every post, comment, and hashtag creation/edit passes `ModerationGatewayService` and `evaluateLinkPolicy()`. Quarantining or removing content via `RemovalPropagationService` immediately revokes visibility, removes search/hashtag indexing, revokes approved media derivatives, and returns `404`.

---

## 4. API & Web Surfaces

- **API (`apps/api/src/social/social-feed.controller.ts`):**
  - `GET /v1/feed?tab=friends|explore|saved`, `GET/PUT /v1/posts/draft`, `POST /v1/posts`, `GET/PATCH/DELETE /v1/posts/:id`
  - `POST/DELETE /v1/posts/:id/reaction`, `POST/DELETE /v1/posts/:id/save`, `POST /v1/posts/:id/report`
  - `GET/POST /v1/comments`, `PATCH/DELETE /v1/comments/:id`, `POST/DELETE /v1/comments/:id/reaction`, `POST /v1/comments/:id/report`
  - `GET /v1/hashtags/:tag`, `GET /v1/search/posts`, `GET /v1/search/blogs`, `GET /v1/search/hashtags`
- **Web (`apps/web`):**
  - `/feed`, `/posts/[id]`, `/tags/[tag]`, `/search` (extended with `Members`, `Posts`, `Blogs`, `Hashtags` tabs), `/admin/content` (isolated `.admin-shell`).
