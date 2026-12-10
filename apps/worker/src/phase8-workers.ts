import { randomUUID } from "node:crypto";
import type Redis from "ioredis";
import type { DbHandle } from "@retro-social/db/client";

export const REALTIME_EVENTS_CHANNEL = "ps:rt:events";

/**
 * Phase 8 Real-Time Outbox Dispatcher (`app.realtime_outbox_events` -> Redis `ps:rt:events`).
 *
 * Security & durability invariants:
 * - Uses `FOR UPDATE SKIP LOCKED` for multi-worker concurrency safety.
 * - Publishes metadata-only JSON events (zero plaintext message bodies).
 * - Exponential backoff retry with `dead` DLQ state after `max_attempts`.
 */
export class RealtimeOutboxWorker {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly redis: Redis,
    private readonly batchSize = 100,
  ) {}

  async runBatch(now: Date = new Date()): Promise<{
    claimed: number;
    dispatched: number;
    retried: number;
    deadLettered: number;
  }> {
    const client = await this.dbHandle.pool.connect();
    let claimedRows: Array<{
      id: string;
      event_type: string;
      target_room: string;
      payload_json: Record<string, unknown>;
      attempt_count: number;
    }> = [];

    try {
      await client.query("BEGIN");
      const res = await client.query<{
        id: string;
        event_type: string;
        target_room: string;
        payload_json: Record<string, unknown>;
        attempt_count: number;
      }>(
        `SELECT id, event_type, target_room, payload_json, attempt_count
         FROM app.realtime_outbox_events
         WHERE status = 'pending' AND next_attempt_at <= $1::timestamptz
         ORDER BY created_at ASC
         LIMIT $2
         FOR UPDATE SKIP LOCKED`,
        [now.toISOString(), this.batchSize],
      );
      claimedRows = res.rows;

      let dispatched = 0;
      let retried = 0;
      let deadLettered = 0;
      const MAX_ATTEMPTS = 5;

      for (const row of claimedRows) {
        try {
          if (this.redis.status === "wait") {
            await this.redis.connect();
          }
          await this.redis.publish(
            REALTIME_EVENTS_CHANNEL,
            JSON.stringify({
              eventId: row.id,
              eventType: row.event_type,
              targetRoom: row.target_room,
              payload: row.payload_json,
            }),
          );
          await client.query(
            `UPDATE app.realtime_outbox_events
             SET status = 'dispatched',
                 attempt_count = attempt_count + 1,
                 dispatched_at = $2::timestamptz
             WHERE id = $1::uuid`,
            [row.id, now.toISOString()],
          );
          dispatched += 1;
        } catch (err) {
          const nextAttempt = row.attempt_count + 1;
          const isDead = nextAttempt >= MAX_ATTEMPTS;
          const backoffMs = Math.min(60_000, 1_000 * 2 ** Math.min(nextAttempt, 6));
          await client.query(
            `UPDATE app.realtime_outbox_events
             SET status = $2,
                 attempt_count = $3,
                 next_attempt_at = $4::timestamptz,
                 last_error = $5
             WHERE id = $1::uuid`,
            [
              row.id,
              isDead ? "dead" : "pending",
              nextAttempt,
              new Date(now.getTime() + backoffMs).toISOString(),
              err instanceof Error ? err.message.slice(0, 300) : "publish_failed",
            ],
          );
          if (isDead) deadLettered += 1;
          else retried += 1;
        }
      }

      await client.query("COMMIT");
      return {
        claimed: claimedRows.length,
        dispatched,
        retried,
        deadLettered,
      };
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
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

/**
 * Purges expired non-legal-hold messages & old dispatched realtime outbox events.
 * Messages flagged `legal_hold = true` are strictly preserved until legal hold is lifted.
 */
export async function purgePhase8ExpiredRecords(
  dbHandle: DbHandle,
  now: Date = new Date(),
): Promise<{ purgedMessages: number; purgedOutboxEvents: number }> {
  const nowIso = now.toISOString();
  const outboxCutoff = new Date(now.getTime() - 24 * 3_600_000).toISOString();

  const msgRes = await dbHandle.pool.query(
    `DELETE FROM app.messages
     WHERE retention_expires_at IS NOT NULL
       AND retention_expires_at <= $1::timestamptz
       AND legal_hold = false`,
    [nowIso],
  );

  const outboxRes = await dbHandle.pool.query(
    `DELETE FROM app.realtime_outbox_events
     WHERE status = 'dispatched'
       AND dispatched_at <= $1::timestamptz`,
    [outboxCutoff],
  );

  return {
    purgedMessages: msgRes.rowCount ?? 0,
    purgedOutboxEvents: outboxRes.rowCount ?? 0,
  };
}
