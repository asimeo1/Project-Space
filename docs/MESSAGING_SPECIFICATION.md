# Project Space — Classic Private Mail & Messaging Specification (Phase 8)

> Status: Implemented in Phase 8 (`phase-8-messaging-communities`). Public brand name/domain remain unset (`@retro-social/branding` / env only). All provisional numeric caps and retention periods are tracked in `docs/DECISION_REGISTER.md`.

## 1. Overview & Architectural Principles

Project Space provides **Classic Private Mail** (`/messages`, `/messages/compose`, `/messages/mail/[conversationId]`) as a nostalgic early-2000s threaded mail center paired with modern safety, privacy, and cryptographic controls:

- **PostgreSQL as Sole Durable Source of Truth:** All conversation metadata, encrypted message bodies, drafts, delivery/read cursors, attachments, and legal holds reside in `app.*` tables (`0018_phase8_messaging_and_communities.sql`).
- **Application-Layer AES-256-GCM Encryption at Rest:**
  - Message bodies (`app.message_bodies`), mail subjects (`app.conversations.subject_ciphertext`), and private drafts (`app.message_drafts`) are encrypted before persistence using AES-256-GCM with 96-bit random IVs and AAD bound to `(scope, conversationId|ownerUserId, recordId)`.
  - Key ring supports multi-version rotation (`MSG_ENCRYPTION_KEYS`, `MSG_ACTIVE_KEY_VERSION`) and fails closed in non-local environments if KMS/production keys are unconfigured.
  - Plaintext message bodies are never logged, never stored in Redis, never exposed in notifications, and never readable by `retro_worker_runtime` (`REVOKE ALL` on `app.message_bodies` and `app.message_drafts`).
- **Moderation-First Safety Pipeline:**
  - Every message body, mail subject, and image attachment flows through the Phase 2 moderation pipeline (`ModerationGatewayService` + `ModerationJobProcessor`).
  - Unapproved messages remain invisible to non-sender participants until `status = 'approved'`.
  - Image attachments reuse the Phase 2 quarantine-first S3 upload pipeline (`media_objects` quarantine -> EXIF strip & re-encode -> approved bucket).
- **Mandatory Age & Privacy Enforcement:**
  - Unverified-age accounts (`ageAssuranceStatus` / `ageBand === 'unknown'`) and accounts with active messaging enforcement restrictions are blocked from sending or receiving private mail.
  - **Adult <-> Minor Direct Messaging Hard Block:** Adults (`ageBand === 'adult'`) and minors (`ageBand === 'minor'`) cannot exchange private mail, direct IMs, or message requests under any privacy setting.
  - Granular user-configurable privacy settings (`privateMailPolicy`: `everyone | friends_only | none`; `messageRequestPolicy`: `everyone | friends_of_friends | none`; default `friends_only` / `none`).
  - Bidirectional user blocks immediately prevent new mail, hide blocked peers from discovery, and sever direct threads.

## 2. Mail Folders, Drafts & Message Requests

- **Folders:** `Inbox`, `Sent`, `Requests`, `Drafts`, `Archived`.
- **Message Requests:** When a non-friend is permitted by `messageRequestPolicy`, the recipient receives the thread in `Requests`. Accepting moves it to `Inbox`; declining archives/suppresses it and prevents repeated request spam.
- **Drafts (`app.message_drafts`):** Encrypted at rest with owner-bound AAD (`mail_draft`), private to the author, never visible to recipients or moderators.
- **Unread & Read Cursors:** Per-participant `last_read_seq`, `last_delivered_seq`, and `is_marked_unread` drive the live `Messages (N)` header badge (`GET /v1/messages/unread-counts`).
- **Per-User Delete My Copy:**
  - `DELETE /v1/messages/mail/:conversationId/my-copy` hides either a single message (`message_user_deletions`) or clears the user's thread history (`cleared_before_seq = last_seq`) **strictly for that user**.
  - Other participants retain their copies, and underlying encrypted records remain subject to Trust & Safety retention windows and active legal holds (`legal_hold = true`).

## 3. Blind-Index Thread Search

- Encrypted bodies cannot be queried via SQL `ILIKE`.
- Approved messages are tokenized (lowercased, normalized 3–32 char terms) into per-conversation HMAC-SHA256 blind-index tokens (`app.message_search_tokens`) keyed by `MSG_SEARCH_HMAC_SECRET` (distinct from `SESSION_SECRET`).
- Search (`GET /v1/conversations/:conversationId/search?q=...`) computes HMAC tokens for the active participant's conversation only, honors `cleared_before_seq`, `history_visible_from_seq`, `message_user_deletions`, and `status = 'approved'`, preventing cross-conversation token correlation.

## 4. Reporting, Retention & Legal Holds

- **Confidential Reporting (`POST /v1/messages/reports`):** Creates a standard `moderation_reports` record (`RPT-...`) referencing `message`, `conversation`, or `group_chat`. Reporters are never disclosed to reported users.
- **Retention Infrastructure vs. Owner-Approved Policy (Fail-Closed):**
  - Technical retention columns (`retention_expires_at`, `legal_hold`) and worker purge machinery exist, **but destructive message-body purging is DISABLED by default (`message_body_purge_enabled = false`, `default_retention_days = NULL`, `MSG_BODY_PURGE_ENABLED = false`)**.
  - Ordinary active user conversations are **never** automatically stamped with a 90-day expiration or destructively purged. Enabling `MSG_BODY_PURGE_ENABLED=true` or `RETENTION_PURGE_ENABLED=true` is hard-blocked in staging/production config until formal owner/legal retention schedules are approved (`docs/DECISION_REGISTER.md`: `MSG-LIMITS-AND-RETENTION`, `RETENTION`).
  - Both message-level (`messages.legal_hold = true`) and conversation-level (`conversations.legal_hold = true`) legal holds strictly exempt records from any future purge until formally lifted by authorized Trust & Safety leadership with an audit reason.

| Data Category | Storage / Mechanism | Current Enforced Behaviour | Approval Status |
| --- | --- | --- | --- |
| **Active conversations** | `app.messages` + `app.message_bodies` (AES-256-GCM) | `retention_expires_at = NULL`; destructive purge **disabled fail-closed** (`allowMessageBodyPurge = false`). No 90-day auto-deletion. | Pending owner approval (`MSG-LIMITS-AND-RETENTION`) |
| **User-deleted copies** | `app.message_participant_visibility` + `cleared_before_seq` | Soft-hides for the requesting participant only; other participants retain their copy; does not delete underlying bodies or override legal holds. | Active (non-destructive) |
| **Abandoned drafts** | `app.message_drafts` (AES-256-GCM, owner-bound AAD) | User-controlled deletion only; no automated production draft purge enabled. | Pending owner approval (`MSG-LIMITS-AND-RETENTION`) |
| **Expired invitations** | `app.group_chat_invitations`, `app.community_invitations` | Transition to `expired` status after invite TTL; audit metadata retained. | Active (non-destructive) |
| **Expired WebSocket tickets** | Redis `ps:ws:ticket:<sha256>` | Single-use atomic `GETDEL`; auto-expires in Redis (`<= 30s` TTL). | Active (ephemeral auth) |
| **Operational events** | `app.realtime_outbox_events` (metadata-only, zero plaintext) | Dispatched rows purged after 24h; `dead` (DLQ) rows retained for operator triage. | Active (ephemeral ops) |
| **Security audit data** | `app.audit_logs`, `app.auth_security_events`, `app.messaging_admin_actions`, `app.evidence_access_history` | Append-only immutable audit trail; **never** purged by messaging retention workers. | Active (immutable) |
| **Legal evidence** | `messages.legal_hold = true`, `conversations.legal_hold = true`, `app.moderation_evidence_items` | Strictly exempt from all automated and manual retention purges until formal authorized release. | Active (fail-closed) |

## 5. Messaging Admin Portal (12 Views, Isolated Verdana Shell)

Located at `/admin/messaging` (strictly isolated from public Courier New UI):
1. Overview (live real SQL metrics, zero fabricated numbers)
2. Moderation Queue
3. Reported Conversations
4. Reported Messages
5. Group Chats Directory
6. Case Investigation Context (strict RBAC: `investigations.conversation` — `trust_safety_lead` / `legal_compliance` / `super_admin` + fresh Step-Up MFA + independent-approver active `investigation_access_grants` row locked via `FOR SHARE` + mandatory active `moderation_cases` binding + mandatory `target_conversation_id` binding + staff hierarchy protection + bounded `<= 21`-message window + fail-closed decryption provider error handling + `Cache-Control: no-store` response confidentiality headers + immutable `evidence_access_history` / `messaging_admin_actions` / `audit_logs` records; zero plaintext in general application logs)
7. User Messaging Lookup
8. Abuse Signals
9. Restrictions & Locks (lock, quarantine, remove, restore with mandatory reason)
10. Messaging Config (versioned `app.messaging_config`)
11. Retention & Legal Holds (place/lift legal holds)
12. Audit Logs (immutable `admin_audit_logs` filter)
