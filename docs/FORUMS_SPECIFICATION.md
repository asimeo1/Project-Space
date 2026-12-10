# Phase 7 Classic Forums Specification

## 1. Overview
Phase 7 implements the Classic Courier New Forum system for **Project Space** across PostgreSQL (`0017_phase7_classic_forums.sql`), `@retro-social/moderation` (deterministic AST BBCode parser + `parse5` allowlist HTML sanitizer), `@retro-social/api` (`/v1/forums/*` & 14-view `/v1/admin/forums/*`), `@retro-social/worker` (`ForumActivityReconcileWorker`, `ForumNotificationWorker`, and async moderation promotion), and `@retro-social/web` (`/forum/*` + isolated `.admin-shell` `/admin/forums`).

## 2. Seeded Forum Catalogue
- **6 category groups** and **32 verbatim boards** matching `docs/ORIGINAL_MASTER_SPECIFICATION.md` §15.1 (zero external brand leakage).
- Board `#29` (`announcements`): staff-only topic creation (`is_staff_only_topics = true`, `forums.official.publish`).
- Board `#6` (`relationships-and-friendships`): prominent safety notice rendered on board view.
- **48 original `CC0-1.0` inline-SVG pixel-art emoticons** across 9 categories (zero external image URLs).

## 3. Security, Moderation & Least-Privilege Architecture
- **Deterministic AST BBCode Parser** (`packages/moderation/src/forums/bbcode-parser.ts`): linear-time, max nesting depth 6, max nodes 500, explicit `warnings` & `unsupportedTags`.
- **HTML Sanitizer** (`packages/moderation/src/forums/forum-html-sanitizer.ts`): `parse5` allowlist with strict URL/image/signature enforcement.
- **Live Quote Redaction**: `forum_quote_references` re-evaluated live on thread read; quotes of deleted/removed/blocked content render `[Quoted content is no longer available]`.
- **Append-Only Audit**: `app.forum_moderation_actions` grants `INSERT, SELECT` only to `retro_api_runtime` (zero `UPDATE`/`DELETE`).
- **Worker Draft Isolation**: `retro_worker_runtime` has **ZERO** grants on `app.forum_drafts`.
- **Anti-Contact-Bypass Minor Guard**: Adult-to-non-friend-minor forum notifications/mentions are suppressed.
- **Future Progression / Pro Slots**: Inert `null` slots (`progression: null`, `proSupporter: null`) reserved for Phases 9 & 10 with zero fabricated data.
