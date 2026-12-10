# Bulletins & Notifications Specification (Phase 6)

> **Status:** Implemented on branch `phase-6-social-feed-blogs-bulletins` (pending Phase 6 Owner ACK before merge to `main`).

---

## 1. Classic Temporary Bulletin Board

Bulletins restore the classic early-2000s temporary friend-board broadcast ("Surveys", "Weekend Plans", "Status Broadcasts") with automatic non-destructive expiration and full Phase 2 safety enforcement.

### Data Model (`packages/db/src/schema/bulletins-notifications.ts`, Migration `0015`)
- `app.bulletins`: `author_user_id`, `subject` (2–120 chars), `body_text` (1–2,000 chars), `visibility` (`friends_only | public`), `status` (`pending_moderation | published | expired | quarantined | removed`), `replies_enabled`, `published_at`, `expires_at`, `deleted_at`.
- `app.bulletin_revisions`: Immutable revision records bound to `moderation_item_id`.
- `app.bulletin_media`: Optional approved first-party media attachment (`asset_purpose = 'bulletin_image'`).
- `app.bulletin_reads`: Per-user read receipts (`UNIQUE (bulletin_id, user_id)`) driving unread bolding on `/bulletins`.

### Auto-Expiry Lifecycle (`BulletinExpiryWorker`)
- Duration presets (`BULLETIN-EXPIRATION-POLICY`, `Proposed`): `24h`, `48h`, `72h` (default), `168h` (7 days).
- `BulletinExpiryWorker` runs under `retro_worker_runtime` and transitions bulletins with `expires_at <= NOW()` from `published` to `expired`.
- Expiration is **non-destructive**: expired bulletins vanish from `Friends Board` and `Public Bulletins`, while remaining visible in the author's `My Bulletins` archive.

### Visibility & Safety
- All bulletins pass `ModerationGatewayService` (`contentType: "bulletin"`), `evaluateLinkPolicy()`, and `AccountEnforcementService.assertCapabilityAllowed("posts_and_comments")`.
- Minor/unknown-age accounts default to `friends_only` and cannot publish public bulletins.
- Unauthorized direct URLs (`/bulletins/[id]`) return uniform `404`.
- Replies reuse `app.content_comments` (`target_type = 'bulletin'`, bounded 2-level depth).

---

## 2. Privacy-Safe Notifications Inbox

### Data Model (`app.notifications`, `app.notification_preferences`)
- **Zero Content Leakage:** `app.notifications.safe_summary` stores only non-sensitive action summaries (e.g., `"@sam commented on your post"`) — **never** post, blog, comment, or bulletin body text.
- **Deduplication:** Upserts on `(recipient_user_id, group_key)` to prevent notification spam storms.
- **Live Visibility & Block Revalidation:** `GET /v1/notifications` dynamically joins against live target status, `deleted_at`, author `account_status`, and symmetric `app.user_blocks` before returning any item — deleted, quarantined, private, or blocked content never leaks via stale notifications.
- **Block Severing:** Creating a user block in `SocialGraphService` immediately removes cross-user notifications and blog subscriptions in the same transaction.

### User Preferences (`GET/PATCH /v1/me/notification-preferences`)
- Individual toggles for comments, reactions/kudos, blog subscriptions, bulletin replies, and account/moderation notices.
- Channels (`NOTIF-CHANNELS-RETENTION`, `Proposed`): in-platform inbox + optional email outbox (`app.outbox_messages`); web push remains `Unset`.

---

## 3. API, Web & Admin Surfaces
- **API:** `GET/POST /v1/bulletins`, `GET/DELETE /v1/bulletins/:id`, `POST /v1/bulletins/:id/read`, `POST /v1/bulletins/:id/report`, `GET /v1/notifications`, `POST /v1/notifications/read`, `GET/PATCH /v1/me/notification-preferences`, `GET /v1/admin/bulletins`, `POST /v1/admin/bulletins/:id/moderate`.
- **Web:** `/bulletins`, `/bulletins/new`, `/bulletins/[id]`, `/notifications`, `/admin/bulletins` (isolated `.admin-shell`).
