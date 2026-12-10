#!/usr/bin/env node
/**
 * Phase 8 Bounded Local Messaging Benchmark (Workstation Baseline Only — NOT a Production SLA)
 *
 * Measures bounded local performance against local PG 16.6 + Redis:
 *  1. AES-256-GCM encryption + transactional message/body insert latency (200 messages)
 *  2. Sequence-based cursor pagination (`beforeSeq` / `afterSeq`) latency (50 queries)
 *  3. Realtime outbox claim + Redis publish throughput (100 queued events)
 *  4. Concurrent Redis pub/sub fan-out subscriber check (20 local subscribers)
 */

import { randomBytes, randomUUID, createHash, createCipheriv } from "node:crypto";
import { createRequire } from "node:module";
import { performance } from "node:perf_hooks";

const require = createRequire(import.meta.url);
const pg = require("../packages/db/node_modules/pg");
const Redis = require("../apps/worker/node_modules/ioredis");

function encryptMessageBodyLocal(plaintext, aadCtx, key) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(Buffer.from(`${aadCtx.conversationId}:${aadCtx.messageId}`, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    keyVersion: "v1",
    packed: `v1:${nonce.toString("base64")}:${authTag.toString("base64")}:${ciphertext.toString("base64")}`,
    charCount: plaintext.length,
  };
}

const DB_URL =
  process.env.TEST_DATABASE_URL ??
  "postgres://retrosocial_test:local_test_only_change_me@127.0.0.1:5433/retrosocial_test";
const REDIS_URL = process.env.REDIS_URL ?? "redis://:local_dev_only_redis@127.0.0.1:6379";

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

async function main() {
  const pool = new pg.Pool({ connectionString: DB_URL, max: 10 });
  const redis = new Redis(REDIS_URL);

  const key = randomBytes(32);

  // Create isolated benchmark user & conversation, cleaned up on exit
  const userId = randomUUID();
  const convId = randomUUID();
  const suffix = randomBytes(4).toString("hex");

  try {
    await pool.query(
      `INSERT INTO app.users (id, username, username_normalized, display_name, account_status)
       VALUES ($1::uuid, $2, $2, 'Bench User', 'active')`,
      [userId, `bench_${suffix}`],
    );
    await pool.query(
      `INSERT INTO app.conversations (id, conversation_type, title, status, last_seq, created_by_user_id)
       VALUES ($1::uuid, 'group_chat', 'Bench Room', 'active', 0, $2::uuid)`,
      [convId, userId],
    );
    await pool.query(
      `INSERT INTO app.conversation_participants (conversation_id, user_id, role, membership_status)
       VALUES ($1::uuid, $2::uuid, 'member', 'active')`,
      [convId, userId],
    );

    // 1. Message encrypt + transactional insert (200 messages)
    const INSERT_COUNT = 200;
    const insertLatencies = [];
    const insertStart = performance.now();
    for (let i = 1; i <= INSERT_COUNT; i++) {
      const t0 = performance.now();
      const body = `Benchmark retro IM message #${i} — ${suffix}`;
      const msgId = randomUUID();
      const enc = encryptMessageBodyLocal(body, { conversationId: convId, messageId: msgId }, key);
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const seqRes = await client.query(
          `UPDATE app.conversations SET last_seq = last_seq + 1 WHERE id = $1::uuid RETURNING last_seq AS seq`,
          [convId],
        );
        const seq = Number(seqRes.rows[0].seq);
        await client.query(
          `INSERT INTO app.messages (id, conversation_id, seq, client_idempotency_key, sender_user_id, status, content_sha256, approved_at)
           VALUES ($1::uuid, $2::uuid, $3, $4, $5::uuid, 'approved', $6, now())`,
          [
            msgId,
            convId,
            seq,
            `bench-${suffix}-${i}`,
            userId,
            createHash("sha256").update(body).digest("hex"),
          ],
        );
        await client.query(
          `INSERT INTO app.message_bodies (message_id, encryption_version, key_version, body_ciphertext, char_count)
           VALUES ($1::uuid, 1, $2, $3, $4)`,
          [msgId, enc.keyVersion, enc.packed, enc.charCount],
        );
        await client.query("COMMIT");
      } catch (e) {
        await client.query("ROLLBACK");
        throw e;
      } finally {
        client.release();
      }
      insertLatencies.push(performance.now() - t0);
    }
    const insertTotalMs = performance.now() - insertStart;
    insertLatencies.sort((a, b) => a - b);

    // 2. Sequence pagination (50 queries)
    const PAGE_COUNT = 50;
    const pageLatencies = [];
    for (let i = 0; i < PAGE_COUNT; i++) {
      const t0 = performance.now();
      const beforeSeq = 200 - (i % 4) * 40;
      await pool.query(
        `SELECT m.id, m.seq, m.sender_user_id, m.status, mb.key_version, mb.body_ciphertext
         FROM app.messages m
         INNER JOIN app.message_bodies mb ON mb.message_id = m.id
         WHERE m.conversation_id = $1::uuid AND m.seq < $2
         ORDER BY m.seq DESC
         LIMIT 50`,
        [convId, beforeSeq],
      );
      pageLatencies.push(performance.now() - t0);
    }
    pageLatencies.sort((a, b) => a - b);

    // 3. Outbox batch dispatch throughput (100 events)
    const OUTBOX_COUNT = 100;
    const outboxIds = [];
    for (let i = 0; i < OUTBOX_COUNT; i++) {
      const id = randomUUID();
      outboxIds.push(id);
      await pool.query(
        `INSERT INTO app.realtime_outbox_events (id, event_type, target_room, payload_json)
         VALUES ($1::uuid, 'message.approved', $2, $3::jsonb)`,
        [id, `conv:${convId}`, JSON.stringify({ conversationId: convId, seq: i + 1 })],
      );
    }

    const outboxStart = performance.now();
    const claimed = await pool.query(
      `SELECT id, event_type, target_room, payload_json
       FROM app.realtime_outbox_events
       WHERE id = ANY($1::uuid[]) AND dispatched_at IS NULL
       ORDER BY created_at ASC`,
      [outboxIds],
    );
    const pipe = redis.pipeline();
    for (const row of claimed.rows) {
      pipe.publish(
        "ps:rt:outbox",
        JSON.stringify({
          eventType: row.event_type,
          targetRoom: row.target_room,
          payload: row.payload_json,
        }),
      );
    }
    await pipe.exec();
    await pool.query(
      `UPDATE app.realtime_outbox_events SET dispatched_at = now() WHERE id = ANY($1::uuid[])`,
      [outboxIds],
    );
    const outboxElapsedMs = performance.now() - outboxStart;
    const outboxEventsPerSec = Math.round((OUTBOX_COUNT / outboxElapsedMs) * 1000);

    // 4. Concurrent Redis pub/sub fan-out check (20 local subscribers)
    const SUB_COUNT = 20;
    const channel = `ps:rt:bench:${suffix}`;
    const subs = Array.from({ length: SUB_COUNT }, () => new Redis(REDIS_URL));
    let received = 0;
    const allReceived = new Promise((resolve) => {
      for (const s of subs) {
        s.on("message", () => {
          received += 1;
          if (received >= SUB_COUNT) resolve();
        });
      }
    });
    await Promise.all(subs.map((s) => s.subscribe(channel)));
    const fanoutStart = performance.now();
    await redis.publish(channel, JSON.stringify({ conversationId: convId, seq: 201 }));
    await allReceived;
    const fanoutMs = performance.now() - fanoutStart;
    await Promise.all(subs.map((s) => s.quit()));

    console.log(
      JSON.stringify(
        {
          disclaimer:
            "LOCAL WORKSTATION BASELINE ONLY — NOT A PRODUCTION SLA OR CAPACITY GUARANTEE",
          environment: { node: process.version, postgres: "local-16.6", redis: "local" },
          messageInsertEncrypt: {
            count: INSERT_COUNT,
            totalMs: Number(insertTotalMs.toFixed(2)),
            throughputMsgsPerSec: Math.round((INSERT_COUNT / insertTotalMs) * 1000),
            p50Ms: Number(percentile(insertLatencies, 50).toFixed(2)),
            p95Ms: Number(percentile(insertLatencies, 95).toFixed(2)),
          },
          sequencePagination: {
            queries: PAGE_COUNT,
            pageSize: 50,
            p50Ms: Number(percentile(pageLatencies, 50).toFixed(2)),
            p95Ms: Number(percentile(pageLatencies, 95).toFixed(2)),
          },
          outboxDispatch: {
            events: OUTBOX_COUNT,
            elapsedMs: Number(outboxElapsedMs.toFixed(2)),
            eventsPerSec: outboxEventsPerSec,
          },
          concurrentFanout: {
            subscribers: SUB_COUNT,
            deliveryMs: Number(fanoutMs.toFixed(2)),
          },
        },
        null,
        2,
      ),
    );
  } finally {
    await pool.query(`DELETE FROM app.realtime_outbox_events WHERE target_room = $1`, [
      `conv:${convId}`,
    ]);
    await pool.query(`DELETE FROM app.conversations WHERE id = $1::uuid`, [convId]);
    await pool.query(`DELETE FROM app.users WHERE id = $1::uuid`, [userId]);
    await redis.quit();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
