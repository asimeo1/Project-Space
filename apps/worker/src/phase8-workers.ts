import { randomUUID } from "node:crypto";
import type Redis from "ioredis";
import type { DbHandle } from "@retro-social/db/client";

export const REALTIME_EVENTS_CHANNEL = "ps:rt:events";

export interface OutboxBatchResult {
  claimed: number;
  dispatched: number;
  suppressed: number;
  retried: number;
  deadLettered: number;
  recoveredLeases: number;
  finalizeFailed: number;
}

export interface RealtimeOutboxWorkerOptions {
  batchSize?: number;
  maxAttempts?: number;
  leaseDurationMs?: number;
  workerId?: string;
  /**
   * Optional hook for deterministic fault injection in integration tests
   * (e.g., simulating a PostgreSQL commit failure AFTER Redis accepted the event).
   */
  onBeforeFinalizeDispatched?: (rowId: string) => Promise<void> | void;
}

/**
 * Phase 8 Real-Time Outbox Dispatcher (`app.realtime_outbox_events` -> Redis `ps:rt:events`).
 *
 * Delivery & Transaction Safety Architecture (Two-Phase Lease + Publish + Finalize):
 * 1. Short Claim TX: Recovers expired `processing` leases and claims pending rows via
 *    `FOR UPDATE SKIP LOCKED`, immediately transitioning them to `status = 'processing'`,
 *    incrementing `attempt_count`, and setting `lease_expires_at = now + leaseDurationMs`.
 *    NO network I/O occurs while holding PostgreSQL row locks!
 * 2. Pre-Publish Safety Guard: For `message.new`, verifies the message is still `approved`
 *    and the conversation is still `active` so removed/quarantined messages never leak
 *    stale metadata on retry or replay.
 * 3. At-Least-Once Publish + Independent Finalize: Publishes metadata-only JSON with a
 *    stable deterministic `eventId` to Redis, then finalizes `status = 'dispatched'` in
 *    PostgreSQL. If PostgreSQL finalize fails AFTER Redis accepted the event, other rows
 *    in the batch are unaffected, the lease expires after `leaseDurationMs`, and bounded
 *    redelivery (`attempt_count <= maxAttempts`) preserves at-least-once semantics while
 *    clients deduplicate by `eventId` and `(messageId, seq)`.
 */
export class RealtimeOutboxWorker {
  private readonly batchSize: number;
  private readonly maxAttempts: number;
  private readonly leaseDurationMs: number;
  private readonly workerId: string;
  private readonly onBeforeFinalizeDispatched?: (rowId: string) => Promise<void> | void;

  constructor(
    private readonly dbHandle: DbHandle,
    private readonly redis: Redis,
    batchSizeOrOptions: number | RealtimeOutboxWorkerOptions = 100,
  ) {
    if (typeof batchSizeOrOptions === "number") {
      this.batchSize = batchSizeOrOptions;
      this.maxAttempts = 5;
      this.leaseDurationMs = 30_000;
      this.workerId = `outbox-worker-${randomUUID().slice(0, 8)}`;
    } else {
      this.batchSize = batchSizeOrOptions.batchSize ?? 100;
      this.maxAttempts = batchSizeOrOptions.maxAttempts ?? 5;
      this.leaseDurationMs = batchSizeOrOptions.leaseDurationMs ?? 30_000;
      this.workerId = batchSizeOrOptions.workerId ?? `outbox-worker-${randomUUID().slice(0, 8)}`;
      this.onBeforeFinalizeDispatched = batchSizeOrOptions.onBeforeFinalizeDispatched;
    }
  }

  async runBatch(now: Date = new Date()): Promise<OutboxBatchResult> {
    const nowIso = now.toISOString();
    const leaseUntilIso = new Date(now.getTime() + this.leaseDurationMs).toISOString();

    type ClaimedRow = {
      id: string;
      event_id: string;
      event_type: string;
      target_room: string;
      payload_json: Record<string, unknown>;
      attempt_count: number;
    };

    let recoveredLeases = 0;
    let deadFromExpiredLeases = 0;
    let claimedRows: ClaimedRow[] = [];

    // Phase 1: Short Claim TX (recovers stale leases + leases pending rows; ZERO Redis I/O inside TX)
    const claimClient = await this.dbHandle.pool.connect();
    try {
      await claimClient.query("BEGIN");

      // Dead-letter expired processing leases that already exhausted maxAttempts
      const deadLeaseRes = await claimClient.query(
        `UPDATE app.realtime_outbox_events
         SET status = 'dead',
             leased_by = NULL,
             lease_expires_at = NULL,
             last_error = COALESCE(last_error, 'lease_expired_max_attempts')
         WHERE status = 'processing'
           AND lease_expires_at <= $1::timestamptz
           AND attempt_count >= $2`,
        [nowIso, this.maxAttempts],
      );
      deadFromExpiredLeases = deadLeaseRes.rowCount ?? 0;

      // Return recoverable expired processing leases to pending for bounded at-least-once retry
      const recoverRes = await claimClient.query(
        `UPDATE app.realtime_outbox_events
         SET status = 'pending',
             leased_by = NULL,
             lease_expires_at = NULL,
             next_attempt_at = $1::timestamptz,
             last_error = COALESCE(last_error, 'lease_expired_retrying')
         WHERE status = 'processing'
           AND lease_expires_at <= $1::timestamptz
           AND attempt_count < $2`,
        [nowIso, this.maxAttempts],
      );
      recoveredLeases = recoverRes.rowCount ?? 0;

      // Claim eligible pending rows with FOR UPDATE SKIP LOCKED
      const res = await claimClient.query<ClaimedRow>(
        `WITH next_batch AS (
           SELECT id
           FROM app.realtime_outbox_events
           WHERE status = 'pending' AND next_attempt_at <= $1::timestamptz
           ORDER BY created_at ASC
           LIMIT $2
           FOR UPDATE SKIP LOCKED
         )
         UPDATE app.realtime_outbox_events o
         SET status = 'processing',
             attempt_count = o.attempt_count + 1,
             leased_by = $3,
             lease_expires_at = $4::timestamptz
         FROM next_batch
         WHERE o.id = next_batch.id
         RETURNING o.id, o.event_id, o.event_type, o.target_room, o.payload_json, o.attempt_count`,
        [nowIso, this.batchSize, this.workerId, leaseUntilIso],
      );
      claimedRows = res.rows;
      await claimClient.query("COMMIT");
    } catch (err) {
      await claimClient.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      claimClient.release();
    }

    // Phase 2 & 3: Pre-publish authorization/state check -> Redis publish -> Per-row PG finalize
    let dispatched = 0;
    let suppressed = 0;
    let retried = 0;
    let deadLettered = deadFromExpiredLeases;
    let finalizeFailed = 0;

    for (const row of claimedRows) {
      // Safety guard: never publish stale `message.new` if message was subsequently removed/quarantined
      // or the conversation is no longer active.
      if (row.event_type === "message.new" && typeof row.payload_json?.messageId === "string") {
        const stateRes = await this.dbHandle.pool.query<{
          msg_status: string;
          conv_status: string;
        }>(
          `SELECT m.status AS msg_status, c.status AS conv_status
           FROM app.messages m
           INNER JOIN app.conversations c ON c.id = m.conversation_id
           WHERE m.id = $1::uuid`,
          [row.payload_json.messageId],
        );
        const st = stateRes.rows[0];
        if (!st || st.msg_status !== "approved" || st.conv_status !== "active") {
          await this.dbHandle.pool.query(
            `UPDATE app.realtime_outbox_events
             SET status = 'dispatched',
                 leased_by = NULL,
                 lease_expires_at = NULL,
                 dispatched_at = $2::timestamptz,
                 last_error = 'suppressed_inactive_or_removed'
             WHERE id = $1::uuid`,
            [row.id, nowIso],
          );
          suppressed += 1;
          continue;
        }
      }

      // Publish metadata-only event with deterministic eventId
      let publishError: unknown = null;
      try {
        if (this.redis.status === "wait") {
          await this.redis.connect();
        }
        await this.redis.publish(
          REALTIME_EVENTS_CHANNEL,
          JSON.stringify({
            eventId: row.event_id ?? row.id,
            eventType: row.event_type,
            targetRoom: row.target_room,
            payload: row.payload_json,
          }),
        );
      } catch (err) {
        publishError = err;
      }

      if (publishError) {
        const isDead = row.attempt_count >= this.maxAttempts;
        const backoffMs = Math.min(60_000, 1_000 * 2 ** Math.min(row.attempt_count, 6));
        await this.dbHandle.pool.query(
          `UPDATE app.realtime_outbox_events
           SET status = $2,
               leased_by = NULL,
               lease_expires_at = NULL,
               next_attempt_at = $3::timestamptz,
               last_error = $4
           WHERE id = $1::uuid`,
          [
            row.id,
            isDead ? "dead" : "pending",
            new Date(now.getTime() + backoffMs).toISOString(),
            publishError instanceof Error ? publishError.message.slice(0, 300) : "publish_failed",
          ],
        );
        if (isDead) deadLettered += 1;
        else retried += 1;
        continue;
      }

      // Independent per-row PG finalize (if this fails AFTER Redis accepted the event, the row stays
      // leased until lease_expires_at, then recovers cleanly for bounded at-least-once redelivery).
      try {
        if (this.onBeforeFinalizeDispatched) {
          await this.onBeforeFinalizeDispatched(row.id);
        }
        await this.dbHandle.pool.query(
          `UPDATE app.realtime_outbox_events
           SET status = 'dispatched',
               leased_by = NULL,
               lease_expires_at = NULL,
               dispatched_at = $2::timestamptz,
               last_error = NULL
           WHERE id = $1::uuid`,
          [row.id, nowIso],
        );
        dispatched += 1;
      } catch {
        finalizeFailed += 1;
      }
    }

    return {
      claimed: claimedRows.length,
      dispatched,
      suppressed,
      retried,
      deadLettered,
      recoveredLeases,
      finalizeFailed,
    };
  }
}

/**
 * Phase 8 Messaging & Community Notification Worker.
 *
 * Security invariants:
 * - NEVER places message plaintext into `app.notifications.safe_summary`!
 * - Strictly rechecks `app.user_blocks` and `app.notification_preferences` before inserting.
 * - Uses deterministic `group_key` deduplication so bursts do not flood users.
 */
export class MessagingNotificationWorker {
  constructor(private readonly dbHandle: DbHandle) {}

  async runBatch(now: Date = new Date()): Promise<{ notified: number }> {
    const since = new Date(now.getTime() - 10 * 60_000).toISOString();
    const nowIso = now.toISOString();
    let notified = 0;

    // 1. Approved private/group messages in the last 10 minutes
    const recentMsgs = await this.dbHandle.pool.query<{
      message_id: string;
      conversation_id: string;
      conv_type: string;
      sender_user_id: string;
    }>(
      `SELECT m.id AS message_id,
              m.conversation_id,
              c.conversation_type AS conv_type,
              m.sender_user_id
       FROM app.messages m
       INNER JOIN app.conversations c ON c.id = m.conversation_id
       WHERE m.status = 'approved'
         AND c.status = 'active'
         AND m.approved_at >= $1::timestamptz
       ORDER BY m.approved_at ASC
       LIMIT 100`,
      [since],
    );

    for (const msg of recentMsgs.rows) {
      const prefCol =
        msg.conv_type === "private_mail"
          ? "in_app_private_mail"
          : msg.conv_type === "group_chat" || msg.conv_type === "community_chat"
            ? "in_app_group_chats"
            : "in_app_instant_messages";

      const recipients = await this.dbHandle.pool.query<{
        user_id: string;
        folder: string;
      }>(
        `SELECT cp.user_id, cp.folder
         FROM app.conversation_participants cp
         LEFT JOIN app.notification_preferences np ON np.user_id = cp.user_id
         WHERE cp.conversation_id = $1::uuid
           AND cp.membership_status = 'active'
           AND cp.user_id <> $2::uuid
           AND COALESCE(np.${prefCol}, true) = true
           AND NOT EXISTS (
             SELECT 1 FROM app.user_blocks ub
             WHERE (ub.blocker_user_id = cp.user_id AND ub.blocked_user_id = $2::uuid)
                OR (ub.blocker_user_id = $2::uuid AND ub.blocked_user_id = cp.user_id)
           )`,
        [msg.conversation_id, msg.sender_user_id],
      );

      for (const rec of recipients.rows) {
        const groupKey = `msg:${msg.conversation_id}:${msg.message_id}`;
        const safeSummary =
          rec.folder === "requests"
            ? "New message request"
            : msg.conv_type === "private_mail"
              ? "New private mail"
              : msg.conv_type === "group_chat"
                ? "New group chat message"
                : "New instant message";

        const ins = await this.dbHandle.pool.query(
          `INSERT INTO app.notifications (
             id, recipient_user_id, actor_user_id, event_type, target_type, target_id,
             safe_summary, group_key, created_at
           )
           SELECT $1::uuid, $2::uuid, $3::uuid, $4, 'message', $5::uuid, $6, $7, $8::timestamptz
           WHERE NOT EXISTS (
             SELECT 1 FROM app.notifications
             WHERE recipient_user_id = $2::uuid AND group_key = $7
           )`,
          [
            randomUUID(),
            rec.user_id,
            msg.sender_user_id,
            msg.conv_type === "private_mail" ? "private_mail_received" : "instant_message_received",
            msg.message_id,
            safeSummary,
            groupKey,
            nowIso,
          ],
        );
        if ((ins.rowCount ?? 0) > 0) notified += 1;
      }
    }

    // 2. Published community announcements in the last 10 minutes
    const recentAnns = await this.dbHandle.pool.query<{
      announcement_id: string;
      community_id: string;
      community_name: string;
      author_user_id: string;
    }>(
      `SELECT a.id AS announcement_id,
              a.community_id,
              c.name AS community_name,
              a.author_user_id
       FROM app.community_announcements a
       INNER JOIN app.communities c ON c.id = a.community_id
       WHERE a.status = 'published'
         AND c.status = 'active'
         AND a.published_at >= $1::timestamptz
       LIMIT 50`,
      [since],
    );

    for (const ann of recentAnns.rows) {
      const members = await this.dbHandle.pool.query<{ user_id: string }>(
        `SELECT cm.user_id
         FROM app.community_members cm
         LEFT JOIN app.notification_preferences np ON np.user_id = cm.user_id
         WHERE cm.community_id = $1::uuid
           AND cm.status = 'active'
           AND cm.user_id <> $2::uuid
           AND COALESCE(np.in_app_communities, true) = true
           AND NOT EXISTS (
             SELECT 1 FROM app.user_blocks ub
             WHERE (ub.blocker_user_id = cm.user_id AND ub.blocked_user_id = $2::uuid)
                OR (ub.blocker_user_id = $2::uuid AND ub.blocked_user_id = cm.user_id)
           )`,
        [ann.community_id, ann.author_user_id],
      );

      for (const m of members.rows) {
        const groupKey = `comm_ann:${ann.announcement_id}`;
        const ins = await this.dbHandle.pool.query(
          `INSERT INTO app.notifications (
             id, recipient_user_id, actor_user_id, event_type, target_type, target_id,
             safe_summary, group_key, created_at
           )
           SELECT $1::uuid, $2::uuid, $3::uuid, 'community_announcement', 'community_announcement', $4::uuid, $5, $6, $7::timestamptz
           WHERE NOT EXISTS (
             SELECT 1 FROM app.notifications
             WHERE recipient_user_id = $2::uuid AND group_key = $6
           )`,
          [
            randomUUID(),
            m.user_id,
            ann.author_user_id,
            ann.announcement_id,
            `New announcement in ${ann.community_name}`,
            groupKey,
            nowIso,
          ],
        );
        if ((ins.rowCount ?? 0) > 0) notified += 1;
      }
    }

    return { notified };
  }
}

export interface PurgePhase8Options {
  /**
   * FAIL-CLOSED GUARD (Decision Register MSG-LIMITS-AND-RETENTION):
   * Destructive deletion of `app.messages` (and cascading `app.message_bodies`) is DISABLED
   * by default until an owner-approved retention schedule is formally adopted.
   * Only when explicitly set to `true` (and forbidden in staging/production config) will
   * expired non-legal-hold messages be purged.
   */
  allowMessageBodyPurge?: boolean;
}

/**
 * Purges ephemeral dispatched realtime outbox events (> 24h) and — ONLY when explicitly
 * enabled via `allowMessageBodyPurge: true` — expired non-legal-hold messages.
 *
 * Security & legal preservation invariants:
 * - Fail-closed: `allowMessageBodyPurge` defaults to `false` so active user conversations
 *   and encrypted `message_bodies` are NEVER destructively purged without explicit approval.
 * - Both message-level `messages.legal_hold = true` AND conversation-level
 *   `conversations.legal_hold = true` strictly exempt records from purging.
 * - Dead-letter outbox rows (`status = 'dead'`) and immutable audit tables are NEVER deleted.
 */
export async function purgePhase8ExpiredRecords(
  dbHandle: DbHandle,
  now: Date = new Date(),
  options: PurgePhase8Options = {},
): Promise<{
  purgedMessages: number;
  purgedOutboxEvents: number;
  messagePurgeSkippedDisabled: boolean;
}> {
  const nowIso = now.toISOString();
  const outboxCutoff = new Date(now.getTime() - 24 * 3_600_000).toISOString();
  const allowMessageBodyPurge = options.allowMessageBodyPurge === true;

  let purgedMessages = 0;
  if (allowMessageBodyPurge) {
    const msgRes = await dbHandle.pool.query(
      `DELETE FROM app.messages m
       WHERE m.retention_expires_at IS NOT NULL
         AND m.retention_expires_at <= $1::timestamptz
         AND m.legal_hold = false
         AND NOT EXISTS (
           SELECT 1 FROM app.conversations c
           WHERE c.id = m.conversation_id AND c.legal_hold = true
         )`,
      [nowIso],
    );
    purgedMessages = msgRes.rowCount ?? 0;
  }

  const outboxRes = await dbHandle.pool.query(
    `DELETE FROM app.realtime_outbox_events
     WHERE status = 'dispatched'
       AND dispatched_at <= $1::timestamptz`,
    [outboxCutoff],
  );

  return {
    purgedMessages,
    purgedOutboxEvents: outboxRes.rowCount ?? 0,
    messagePurgeSkippedDisabled: !allowMessageBodyPurge,
  };
}
