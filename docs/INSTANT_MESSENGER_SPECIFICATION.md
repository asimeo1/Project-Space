# Project Space — Instant Messenger & Group Chats Specification (Phase 8)

> Status: Implemented in Phase 8 (`phase-8-messaging-communities`). Classic MSN/AIM-inspired split-pane web messenger backed by PostgreSQL durability, Socket.IO WebSockets, Redis pub/sub fan-out, and strict safety controls.

## 1. Classic Instant Messenger (`/messages/im`, `/messages/im/[conversationId]`)

- **Retro Split-Pane Layout:** Buddy & conversation list on the left (Inbox / Requests / Archived tabs, pending group invitations, `+ Direct Chat`, `+ New Group Chat`), active chat room on the right with sequence-ordered history, retro text emoticon toolbar (`:)`, `:(`, `;)`, `:D`, `:P`, `<3`, `B)`, `o_O`, `:star:`, `:wave:`), quarantined image attachment upload, blind-index thread search, and responsive mobile drawer/stack support (`390x844` verified).
- **Presence Modes:** Users select `Online`, `Away`, or `Invisible` (ephemeral Redis key with 60s TTL refreshed by heartbeat; `Invisible` appears offline to peers).
- **Typing Indicators & Read Receipts:**
  - Opt-in / privacy-controlled (`privacy_settings.typing_indicators_enabled`, `privacy_settings.read_receipts_enabled`).
  - Typing events use short-lived 5s Redis TTLs and are never persisted to PostgreSQL.
  - Read receipts are suppressed when either user has disabled `readReceiptsEnabled` or when a block exists.
- **Idempotency & Sequence Ordering:**
  - Every message in a conversation receives a strictly monotonic PostgreSQL `seq` (`1, 2, 3, ...`) under a row-level conversation lock (`last_seq`).
  - Duplicate retries with the same `(conversation_id, sender_user_id, client_idempotency_key)` return the existing message cleanly.
  - Clients paginate backward with `beforeSeq` and replay missed messages on WebSocket reconnect with `afterSeq`.

## 2. Group Chats (`conversation_type = 'group_chat'` & `'community_chat'`)

- **Invitation-Only Joining (Anti-Spam):**
  - Creating a group chat (`POST /v1/conversations/group`) or inviting a user (`POST /v1/conversations/:id/invitations`) creates an explicit `app.group_chat_invitations` row with expiry; users are **never** silently added to group chats without consent.
  - Invites respect `privacy_settings.group_chat_invite_policy` (`everyone | friends_only | none`), bidirectional blocks, and age boundaries.
  - Daily invitation caps (`max_group_invites_per_day`) and maximum participant limits (`max_group_participants`, provisional default `25`) are enforced server-side from `app.messaging_config`.
- **Roles & Anti-Escalation:**
  - Roles: `owner`, `admin`, `moderator`, `member`.
  - Only `owner` can promote/demote `admin` or transfer ownership (`POST /v1/conversations/:id/transfer-ownership`).
  - `admin` cannot kick or demote `owner` or peer `admin`s; `moderator` cannot remove `admin`/`owner`.
  - **Last-Owner Protection:** The sole owner cannot leave a group chat with remaining active members without transferring ownership first.
- **History Visibility & Block Redaction:**
  - New members joining a group chat start with `history_visible_from_seq = conversation.last_seq` (when `history_visibility_mode = 'from_join'`), preventing leakage of prior private history.
  - If a group member has blocked another participant, messages from the blocked sender render as `[Blocked user message hidden]` for the blocker while remaining normal for unblocked members.
- **Per-User Delete My Copy:** Identical semantics to Private Mail — clears or hides only the requester's view without erasing records for other participants or Trust & Safety legal holds.

## 3. ContactPanel Integration (`/u/[username]`)

All 8 classic profile ContactPanel actions are live and gated by real server-computed `viewerRelation` eligibility flags:
- `Add to Friends` / `Remove Friend` / `Pending`
- `Add to Favorites` / `Remove Favorite`
- `Send Message` (opens `/messages/compose?to=...` when `canSendPrivateMail`)
- `Instant Message` (opens/creates direct IM conversation via `POST /v1/conversations/direct` when `canSendInstantMessage`)
- `Share Profile`
- `Invite to Group` (modal to invite to owned/moderated group chats or communities when `canInviteToGroup` / `canInviteToCommunity`)
- `Block User`
- `Report User`
