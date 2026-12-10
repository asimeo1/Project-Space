# Project Space — Realtime Architecture & Bounded Local Benchmark (Phase 8)

> Status: Implemented in Phase 8 (`phase-8-messaging-communities`).

## 1. Architecture Overview

Project Space runs a **PostgreSQL-backed, Redis-fanned-out Socket.IO gateway** (`apps/api/src/messaging/realtime.gateway.ts`) designed so real-time delivery never bypasses session authentication, moderation, or durability:

```
Browser (Socket.IO WS)
  │  1. POST /v1/realtime/ticket (HttpOnly session + CSRF + strict Origin check)
  │     -> 256-bit single-use ticket stored as SHA-256 hash in Redis (TTL <= 30s)
  │
  │  2. WebSocket handshake to /socket.io (transports: ['websocket'])
  ▼
RealtimeGateway (server.use handshake middleware)
  ├── Verifies Origin against configured CORS_ORIGINS
  ├── Atomically consumes single-use ticket via Redis GETDEL (replay -> rejected)
  ├── Verifies live PG session (`isSessionActiveById`) & active account status
  ├── Enforces per-user concurrent socket cap (`maxConnectionsPerUser`)
  └── Joins `user:<userId>` room; authorizes `conversation.subscribe` via live PG membership
  │
  ├── @socket.io/redis-adapter (horizontal pub/sub across API replicas)
  ├── Control Bus (`ps:rt:control`): live disconnect on logout, password reset,
  │   session revocation, enforcement lock/ban, or conversation removal
  └── Outbox Bus (`ps:rt:outbox` / `ps:rt:events`): `RealtimeOutboxWorker` polls
      `app.realtime_outbox_events` (`FOR UPDATE SKIP LOCKED`) and publishes ONLY
      approved message notifications / moderation status updates (zero unapproved bodies)
```

## 2. Security & Reliability Invariants

1. **Canonical Shared Event Contracts (`@retro-social/shared` — `packages/shared/src/realtime.ts`):**
   - `presence.heartbeat`: `{ status: "online" | "away" | "invisible" }` (strictly validated; missing/invalid status rejected with `INVALID_PRESENCE_STATUS`, never coerced to `"online"`).
   - `presence.update`: `{ userId, status: "online" | "away" | "offline", updatedAt }` (`"invisible"` is NEVER exposed to other users — always projected as `"offline"`).
   - `presence.self`: `{ status: "online" | "away" | "invisible", updatedAt }` (syncs a user's own connected devices).
   - `typing.update`: `{ conversationId, userId, username, isTyping: boolean, expiresAt: string }` (auto-cleared on stop, 5s expiry, conversation switch, or socket disconnect).
   - `conversation.removed`: `{ conversationId, reason }` (emitted on kick/ban/leave/revocation).
2. **No Raw Cookies or Long-Lived Tokens in URLs:** WebSocket auth uses an ephemeral 30-second single-use ticket in Socket.IO `auth.ticket`, hashed with SHA-256 in Redis and consumed atomically via `GETDEL`.
3. **Pre-Connect Handshake Rejection & Cross-Instance Concurrency Cap:** All ticket, Origin, session, enforcement, and Redis-backed cross-instance connection-cap checks execute in `server.use(...)` middleware before Socket.IO emits `"connect"`. Reconnects restore the user's persisted `ps:presence:mode:{userId}` so Invisible/Away users never flash Online.
4. **Live Authorization Revalidation on Every Event & Outbox Delivery:** Every sensitive Socket.IO event (`conversation.subscribe`, `presence.heartbeat`, `presence.subscribe`, `typing.start`, `typing.stop`, `message.ack`) AND every `ps:rt:events` local delivery revalidates active PostgreSQL session, account enforcement, active conversation/community membership, bidirectional blocks, and privacy settings. Stale socket-room membership never preserves access.
5. **Cross-Instance Control Plane (`ps:rt:control`) & Multi-Device Presence:** Logout, session revocation, account enforcement, bidirectional blocking, group/community removal, and privacy updates publish control events to all replicas via Redis. Multi-device socket presence is tracked in Redis (`ps:presence:sockets:{userId}`), so disconnecting one device never drops presence while another device remains active on any replica.
6. **Two-Phase Outbox Delivery, At-Least-Once Guarantees & Client Deduplication:**
   - `RealtimeOutboxWorker` uses a **two-phase claim + publish + finalize** flow so network I/O (`redis.publish`) NEVER executes inside an open PostgreSQL transaction:
     1. **Short Claim TX:** Recovers expired `processing` leases (`lease_expires_at <= now`) and claims pending rows via `FOR UPDATE SKIP LOCKED`, immediately transitioning them to `status = 'processing'`, incrementing `attempt_count`, and setting a 30s `lease_expires_at`, then commits.
     2. **Pre-Publish Safety Check:** Before emitting `message.new`, verifies the message is still `approved` and conversation is still `active` (removed/quarantined messages are suppressed rather than replayed).
     3. **Redis Publish + Independent Finalize:** Publishes metadata-only JSON with a deterministic `eventId` to `ps:rt:events`, then finalizes `status = 'dispatched'` per row.
   - **Failure / Commit-Error Semantics (At-Least-Once):** If Redis accepts an event and the subsequent PostgreSQL finalize fails, other rows in the batch remain unaffected; the row's `processing` lease expires after `leaseDurationMs`, and bounded retry (`attempt_count < maxAttempts`) redelivers the same `eventId` (or moves to `dead` DLQ after `maxAttempts`). Clients deduplicate incoming events by `eventId` (`seenEventIdsRef`) and reconcile canonical history by `(messageId, seq)` via `GET /v1/conversations/:id/messages?afterSeq=<lastSeq>`.
   - **Per-Instance Local Fan-Out:** Because every API replica subscribes directly to `ps:rt:events`, each gateway instance delivers outbox events only to its own local sockets after live authorization revalidation, preventing N-way duplicate delivery across replicas.
7. **Least-Privilege Worker Separation:** `RealtimeOutboxWorker` and `MessagingNotificationWorker` run under `retro_worker_runtime`, which has **zero privileges** on `app.message_bodies`, `app.message_drafts`, or `app.users`.

## 3. Bounded Local Workstation Benchmark Baseline

> **DISCLAIMER:** The figures below were measured on a single local developer workstation against local Docker PostgreSQL 16.6 and Redis (`node scripts/benchmark-phase8-messaging.mjs`). They represent a **local regression baseline only** and are **NOT** a production SLA, stress-test guarantee, or cloud capacity commitment.

| Workload | Sample Size | Local Result |
| --- | --- | --- |
| AES-256-GCM encrypt + transactional `messages` + `message_bodies` insert | 200 messages | `p50 = 4.06 ms`, `p95 = 7.85 ms`, `218 msgs/sec` |
| Sequence cursor pagination (`beforeSeq`, page size 50) | 50 queries | `p50 = 1.08 ms`, `p95 = 2.28 ms` |
| Outbox batch claim + Redis pipeline publish (`ps:rt:outbox`) | 100 events | `17.96 ms` (`5,569 events/sec`) |
| Concurrent Redis pub/sub fan-out delivery | 20 local subscribers | `3.51 ms` |
