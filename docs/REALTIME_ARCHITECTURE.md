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

1. **No Raw Cookies or Long-Lived Tokens in URLs:** WebSocket auth uses an ephemeral 30-second single-use ticket in Socket.IO `auth.ticket`, hashed with SHA-256 in Redis and consumed atomically via `GETDEL`.
2. **Pre-Connect Handshake Rejection:** All ticket, Origin, session, enforcement, and connection-cap checks execute in `server.use(...)` middleware so unauthorized sockets are rejected **before** Socket.IO emits `"connect"`.
3. **Instant Session Revocation Disconnect:** Logout (`POST /v1/auth/logout`), password reset, session revocation, and admin account enforcement publish `disconnect_session` / `disconnect_user` events on `ps:rt:control`, immediately disconnecting active WebSocket clients across all replicas.
4. **PostgreSQL Durability & Gapless Replay:** Redis never holds canonical message history. On reconnect, clients call `GET /v1/conversations/:id/messages?afterSeq=<lastSeq>` to deterministically replay missed approved messages without duplicates.
5. **Least-Privilege Worker Separation:** `RealtimeOutboxWorker` and `MessagingNotificationWorker` run under `retro_worker_runtime`, which has **zero privileges** on `app.message_bodies`, `app.message_drafts`, or `app.users`.

## 3. Bounded Local Workstation Benchmark Baseline

> **DISCLAIMER:** The figures below were measured on a single local developer workstation against local Docker PostgreSQL 16.6 and Redis (`node scripts/benchmark-phase8-messaging.mjs`). They represent a **local regression baseline only** and are **NOT** a production SLA, stress-test guarantee, or cloud capacity commitment.

| Workload | Sample Size | Local Result |
| --- | --- | --- |
| AES-256-GCM encrypt + transactional `messages` + `message_bodies` insert | 200 messages | `p50 = 4.06 ms`, `p95 = 7.85 ms`, `218 msgs/sec` |
| Sequence cursor pagination (`beforeSeq`, page size 50) | 50 queries | `p50 = 1.08 ms`, `p95 = 2.28 ms` |
| Outbox batch claim + Redis pipeline publish (`ps:rt:outbox`) | 100 events | `17.96 ms` (`5,569 events/sec`) |
| Concurrent Redis pub/sub fan-out delivery | 20 local subscribers | `3.51 ms` |
