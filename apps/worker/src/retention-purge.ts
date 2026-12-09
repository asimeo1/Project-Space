import { randomUUID } from "node:crypto";
import type { DbHandle } from "@retro-social/db/client";

export interface RetentionPurgeOptions {
  /** Maximum rows processed per entity table per batch (bounded to avoid long locks). */
  batchSize?: number;
}

export interface RetentionPurgeBatchResult {
  evidencePurged: number;
  abuseSignalsDeleted: number;
  auditRecorded: boolean;
  batchId: string;
}

/**
 * Local scheduled retention and purge processor for expired moderation evidence and abuse signals
 * (Phase 1G Section 8).
 *
 * Security & Least-Privilege Guarantees:
 * - Operates strictly under `retro_worker_runtime`'s column-level grants (zero access to
 *   `storage_ref` SELECT, credentials, MFA secrets, or audit_logs SELECT/UPDATE/DELETE).
 * - Processes bounded batches with `FOR UPDATE SKIP LOCKED` for safe concurrent execution.
 * - Strictly respects `legal_hold = true` — legally preserved rows are NEVER purged or deleted.
 * - Idempotent: already-purged evidence rows (`purged_at IS NOT NULL`) and already-deleted
 *   abuse signals are skipped cleanly on re-execution.
 * - Records an append-only `retention.purge.executed` audit entry whenever records are purged.
 * - Never auto-activated in staging/production (`RETENTION_PURGE_ENABLED` rejected outside local).
 */
export class RetentionPurgeWorker {
  private readonly batchSize: number;

  constructor(
    private readonly dbHandle: DbHandle,
    options?: RetentionPurgeOptions,
  ) {
    const raw = options?.batchSize ?? 50;
    this.batchSize = Math.min(Math.max(1, Math.trunc(raw)), 500);
  }

  async processBatch(now: Date = new Date()): Promise<RetentionPurgeBatchResult> {
    const batchId = `purge-${randomUUID()}`;
    const nowIso = now.toISOString();
    const client = await this.dbHandle.pool.connect();

    try {
      await client.query("BEGIN");

      // 1. Bounded, concurrency-safe purge of expired, non-held moderation evidence items.
      //    Redacts sensitive references (`storage_ref`, `safe_redacted_summary`, `sha256_digest`)
      //    and stamps `purged_at` while preserving referential integrity for immutable access logs.
      const purgedEvidenceRes = await client.query<{ id: string }>(
        `WITH due AS (
           SELECT id
           FROM app.moderation_evidence_items
           WHERE purged_at IS NULL
             AND legal_hold = false
             AND retention_expires_at <= $1::timestamptz
           ORDER BY retention_expires_at ASC
           LIMIT $2
           FOR UPDATE SKIP LOCKED
         )
         UPDATE app.moderation_evidence_items AS target
         SET storage_ref = '[purged-retention]',
             safe_redacted_summary = '[Purged automatically upon retention expiry]',
             sha256_digest = NULL,
             purged_at = GREATEST($1::timestamptz, target.created_at)
         FROM due
         WHERE target.id = due.id
         RETURNING target.id`,
        [nowIso, this.batchSize],
      );

      // 2. Bounded, concurrency-safe deletion of expired, non-held account abuse signals.
      const deletedSignalsRes = await client.query<{ id: string }>(
        `WITH due AS (
           SELECT id
           FROM app.account_abuse_signals
           WHERE legal_hold = false
             AND retention_expires_at <= $1::timestamptz
           ORDER BY retention_expires_at ASC
           LIMIT $2
           FOR UPDATE SKIP LOCKED
         )
         DELETE FROM app.account_abuse_signals AS target
         USING due
         WHERE target.id = due.id
         RETURNING target.id`,
        [nowIso, this.batchSize],
      );

      const evidencePurged = purgedEvidenceRes.rows.length;
      const abuseSignalsDeleted = deletedSignalsRes.rows.length;
      let auditRecorded = false;

      // 3. Record append-only audit entry whenever one or more records were purged/deleted.
      if (evidencePurged > 0 || abuseSignalsDeleted > 0) {
        await client.query(
          `INSERT INTO app.audit_logs (
             category,
             outcome,
             target_user_id,
             request_id,
             source_context,
             meta
           ) VALUES (
             'retention.purge.executed',
             'success',
             NULL,
             $1,
             'worker:retention-purge',
             $2::jsonb
           )`,
          [
            batchId,
            JSON.stringify({
              batchSize: this.batchSize,
              evidencePurgedCount: evidencePurged,
              abuseSignalsDeletedCount: abuseSignalsDeleted,
              executedAt: nowIso,
            }),
          ],
        );
        auditRecorded = true;
      }

      await client.query("COMMIT");

      return {
        evidencePurged,
        abuseSignalsDeleted,
        auditRecorded,
        batchId,
      };
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }
}
