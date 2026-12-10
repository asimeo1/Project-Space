import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { ServerConfig } from "@retro-social/config";
import { computeMessageSearchTokens } from "@retro-social/db";
import type { DbHandle } from "@retro-social/db/client";
import {
  CURRENT_SECURITY_POLICY_VERSION,
  DEFAULT_LINK_ALLOWLIST_ENTRIES,
  generateApprovedDerivativeKey,
  inspectAndSanitizeImage,
  runUniversalModerationPipeline,
  SYNTHETIC_BASELINE_POLICY_RULES,
  SyntheticLocalAiModerationAdapter,
  SyntheticLocalImageModerationAdapter,
  SyntheticLocalMalwareScanAdapter,
  SyntheticLocalOcrAdapter,
  UnconfiguredImageModerationProvider,
  UnconfiguredMalwareScanProvider,
  UnconfiguredOcrProvider,
  UnconfiguredSecondaryAiProvider,
  type FilterMatchStrategy,
  type FilterRuleAction,
  type FilterRuleDefinition,
  type LinkAllowlistEntry,
  type LinkContextScope,
  type ModerationContentType,
  type ModerationProviderSuite,
  type ModerationSeverityClass,
  type ModerationViolationCategory,
  type S3MediaStorageClient,
} from "@retro-social/moderation";

export interface ModerationWorkerBatchResult {
  claimed: number;
  completed: number;
  staleSkipped: number;
  retried: number;
  deadLettered: number;
}

export interface ModerationJobProcessorOptions {
  batchSize?: number;
  leaseDurationMs?: number;
  workerId?: string;
  providers?: ModerationProviderSuite;
}

interface ClaimedJobRow {
  id: string;
  item_id: string;
  revision_id: string;
  revision_number: number;
  job_type: string;
  dedupe_key: string;
  priority: string;
  policy_version: string;
  attempt_count: number;
  max_attempts: number;
}

const VALID_CASE_CATEGORIES = new Set([
  "ordinary_profanity_exempt",
  "targeted_abuse",
  "bullying",
  "harassment",
  "spam_abuse",
  "evasion",
  "sexual_exploitation_grooming",
  "prohibited_nsfw",
  "hate_speech_discrimination",
  "sexual_harassment",
  "doxxing",
  "extortion",
  "threats",
  "illegal_drug_distribution",
  "criminal_recruitment",
  "child_exploitation",
  "other_policy",
]);

function createWorkerProviders(config: ServerConfig): ModerationProviderSuite {
  if (
    config.moderation.providerMode === "synthetic_local_adapter" &&
    config.public.appEnv === "local"
  ) {
    return {
      secondaryAi: new SyntheticLocalAiModerationAdapter(),
      ocr: new SyntheticLocalOcrAdapter(),
      imageModeration: new SyntheticLocalImageModerationAdapter(),
      malwareScanner: new SyntheticLocalMalwareScanAdapter(),
    };
  }
  return {
    secondaryAi: new UnconfiguredSecondaryAiProvider(),
    ocr: new UnconfiguredOcrProvider(),
    imageModeration: new UnconfiguredImageModerationProvider(),
    malwareScanner: new UnconfiguredMalwareScanProvider(),
  };
}

/**
 * Asynchronous Moderation & Media Processing Worker (Phase 2 Sections 13, 14, 20).
 *
 * Security & Reliability Guarantees:
 * - Operates strictly under least-privilege `retro_worker_runtime` PostgreSQL grants
 *   (ZERO access to `credentials`, `mfa_factors`, `user_emails`, `sessions.token_hash`,
 *   or `investigation_access_grants`).
 * - Concurrent claiming with `FOR UPDATE SKIP LOCKED` + stale-lease reclamation.
 * - Stale-revision protection: NEVER applies a decision for revision N if item is already at N+1.
 * - Idempotent append-only `app.moderation_decisions` writes via `ON CONFLICT (dedupe_key) DO NOTHING`.
 * - Exponential backoff retries + dead-lettering (`status = 'dead_letter'`).
 * - Fail-closed on provider outages without punishing users or creating duplicate cases.
 */
export class ModerationJobProcessor {
  private readonly batchSize: number;
  private readonly leaseDurationMs: number;
  private readonly workerId: string;
  private readonly providers: ModerationProviderSuite;

  constructor(
    private readonly dbHandle: DbHandle,
    private readonly config: ServerConfig,
    private readonly storage: S3MediaStorageClient,
    options?: ModerationJobProcessorOptions,
  ) {
    this.batchSize = Math.min(
      Math.max(1, options?.batchSize ?? config.moderation.workerBatchSize),
      100,
    );
    this.leaseDurationMs = options?.leaseDurationMs ?? 30_000;
    this.workerId = options?.workerId ?? `mod-worker-${randomUUID().slice(0, 8)}`;
    this.providers = options?.providers ?? createWorkerProviders(config);
  }

  async processBatch(now?: Date): Promise<ModerationWorkerBatchResult> {
    const refNow = now ?? new Date();
    const explicitNowIso = now ? now.toISOString() : null;
    const leaseSeconds = Math.max(1, Math.ceil(this.leaseDurationMs / 1000));

    // 1. Atomically claim bounded batch of queued jobs + expired stale leases (`FOR UPDATE SKIP LOCKED`)
    //    Uses PostgreSQL `clock_timestamp()` when `now` is omitted to avoid sub-millisecond Node/DB clock skew.
    const claimClient = await this.dbHandle.pool.connect();
    let claimedJobs: ClaimedJobRow[] = [];
    try {
      await claimClient.query("BEGIN");
      const res = await claimClient.query<ClaimedJobRow>(
        `WITH ref AS (
           SELECT COALESCE($1::timestamptz, clock_timestamp()) AS ts
         ),
         due AS (
           SELECT j.id
           FROM app.moderation_jobs j, ref
           WHERE (j.status = 'queued' AND j.next_attempt_at <= ref.ts)
              OR (j.status = 'processing' AND j.lease_expires_at IS NOT NULL AND j.lease_expires_at <= ref.ts)
           ORDER BY
             CASE j.priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END ASC,
             j.next_attempt_at ASC
           LIMIT $2
           FOR UPDATE SKIP LOCKED
         )
         UPDATE app.moderation_jobs AS j
         SET status = 'processing',
             attempt_count = j.attempt_count + 1,
             leased_by = $3,
             lease_expires_at = ref.ts + ($4::int * interval '1 second'),
             updated_at = ref.ts
         FROM due, ref
         WHERE j.id = due.id
         RETURNING j.id, j.item_id, j.revision_id, j.revision_number, j.job_type, j.dedupe_key, j.priority, j.policy_version, j.attempt_count, j.max_attempts`,
        [explicitNowIso, this.batchSize, this.workerId, leaseSeconds],
      );
      claimedJobs = res.rows;
      await claimClient.query("COMMIT");
    } catch (err) {
      await claimClient.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      claimClient.release();
    }

    let completed = 0;
    let staleSkipped = 0;
    let retried = 0;
    let deadLettered = 0;

    for (const job of claimedJobs) {
      try {
        const res = await this.processSingleJob(job, refNow);
        if (res === "stale_skipped") staleSkipped += 1;
        else completed += 1;
      } catch (err) {
        const message =
          err instanceof Error ? err.message.slice(0, 300) : "worker_processing_error";
        const exhausted = job.attempt_count >= job.max_attempts;
        if (exhausted) {
          await this.dbHandle.pool.query(
            `UPDATE app.moderation_jobs
             SET status = 'dead_letter',
                 leased_by = NULL,
                 lease_expires_at = NULL,
                 last_error_code = 'WORKER_EXHAUSTED',
                 last_error_message = $2,
                 updated_at = $3::timestamptz
             WHERE id = $1::uuid`,
            [job.id, message, refNow.toISOString()],
          );
          deadLettered += 1;
        } else {
          const backoffMs = Math.min(300_000, 1_000 * 2 ** job.attempt_count);
          const nextAttemptIso = new Date(refNow.getTime() + backoffMs).toISOString();
          await this.dbHandle.pool.query(
            `UPDATE app.moderation_jobs
             SET status = 'queued',
                 leased_by = NULL,
                 lease_expires_at = NULL,
                 next_attempt_at = $2::timestamptz,
                 last_error_code = 'WORKER_RETRY',
                 last_error_message = $3,
                 updated_at = $4::timestamptz
             WHERE id = $1::uuid`,
            [job.id, nextAttemptIso, message, refNow.toISOString()],
          );
          retried += 1;
        }
      }
    }

    return {
      claimed: claimedJobs.length,
      completed,
      staleSkipped,
      retried,
      deadLettered,
    };
  }

  private async loadPolicy(language: string) {
    const dictRes = await this.dbHandle.pool.query<{ id: string; version_tag: string }>(
      `SELECT id, version_tag
       FROM app.moderation_filter_dictionaries
       WHERE language = $1 AND status = 'active'
       LIMIT 1`,
      [language],
    );
    let dictionaryVersion = "unconfigured-empty";
    let rules: FilterRuleDefinition[] = [];
    if (dictRes.rows[0]) {
      dictionaryVersion = dictRes.rows[0].version_tag;
      const rulesRes = await this.dbHandle.pool.query<{
        rule_key: string;
        pattern: string;
        match_strategy: string;
        category: string;
        severity: string;
        action: string;
        language: string;
        context_required_cues: string[];
        exceptions: string[];
        enabled: boolean;
      }>(
        `SELECT rule_key, pattern, match_strategy, category, severity, action, language,
                context_required_cues, exceptions, enabled
         FROM app.moderation_filter_rules
         WHERE dictionary_id = $1::uuid`,
        [dictRes.rows[0].id],
      );
      rules = rulesRes.rows.map((r) => ({
        id: r.rule_key,
        pattern: r.pattern,
        matchStrategy: r.match_strategy as FilterMatchStrategy,
        category: r.category as ModerationViolationCategory,
        severity: r.severity as ModerationSeverityClass,
        action: r.action as FilterRuleAction,
        language: r.language,
        contextRequiredCues: r.context_required_cues,
        exceptions: r.exceptions,
        enabled: r.enabled,
      }));
    } else if (this.config.public.appEnv === "local") {
      dictionaryVersion = "synthetic-local-baseline-v1";
      rules = [...SYNTHETIC_BASELINE_POLICY_RULES];
    }

    const linksRes = await this.dbHandle.pool.query<{
      id: string;
      host: string;
      label: string;
      allowed_path_prefixes: string[];
      disallowed_path_prefixes: string[];
      allowed_contexts: string[];
      enabled: boolean;
      policy_version: number;
    }>(
      `SELECT id, host, label, allowed_path_prefixes, disallowed_path_prefixes, allowed_contexts, enabled, policy_version
       FROM app.moderation_link_allowlist
       WHERE enabled = true`,
    );

    const linkAllowlist: LinkAllowlistEntry[] =
      linksRes.rows.length > 0
        ? linksRes.rows.map((l) => ({
            id: l.id,
            host: l.host,
            label: l.label,
            allowedSchemes: ["https"] as const,
            allowedPathPrefixes: l.allowed_path_prefixes,
            disallowedPathPrefixes: l.disallowed_path_prefixes,
            allowedContexts: l.allowed_contexts as LinkContextScope[],
            enabled: l.enabled,
          }))
        : [...DEFAULT_LINK_ALLOWLIST_ENTRIES];

    const killRes = await this.dbHandle.pool.query<{ value: { active?: boolean } }>(
      `SELECT value FROM app.platform_settings WHERE key = 'moderation.emergency_publish_restriction' LIMIT 1`,
    );
    const emergencyPublishRestrictionActive = Boolean(killRes.rows[0]?.value?.active);
    const maxLinkVer = linksRes.rows.reduce((m, r) => Math.max(m, r.policy_version), 1);

    return {
      dictionaryVersion,
      policyVersion: `${dictionaryVersion}:links-v${maxLinkVer}`,
      rules,
      linkAllowlist,
      emergencyPublishRestrictionActive,
    };
  }

  private async processSingleJob(
    job: ClaimedJobRow,
    now: Date,
  ): Promise<"completed" | "stale_skipped"> {
    const itemRes = await this.dbHandle.pool.query<{
      id: string;
      content_type: string;
      author_user_id: string;
      current_revision_number: number;
      lifecycle_state: string;
      linked_case_id: string | null;
    }>(
      `SELECT id, content_type, author_user_id, current_revision_number, lifecycle_state, linked_case_id
       FROM app.moderation_items
       WHERE id = $1::uuid`,
      [job.item_id],
    );
    const item = itemRes.rows[0];
    if (!item || item.current_revision_number !== job.revision_number) {
      await this.dbHandle.pool.query(
        `UPDATE app.moderation_jobs
         SET status = 'cancelled', leased_by = NULL, lease_expires_at = NULL,
             last_error_code = 'STALE_REVISION_SKIPPED', updated_at = $2::timestamptz
         WHERE id = $1::uuid`,
        [job.id, now.toISOString()],
      );
      return "stale_skipped";
    }

    const revRes = await this.dbHandle.pool.query<{
      id: string;
      original_text: string | null;
      media_object_id: string | null;
      language: string;
      author_age_band: string;
      minor_involved: boolean;
    }>(
      `SELECT id, original_text, media_object_id, language, author_age_band, minor_involved
       FROM app.moderation_item_revisions
       WHERE id = $1::uuid`,
      [job.revision_id],
    );
    const rev = revRes.rows[0];
    if (!rev) {
      throw new Error("Moderation revision missing");
    }

    const policy = await this.loadPolicy(rev.language);

    let mediaInput:
      | {
          buffer: Buffer;
          mimeType: string;
          width: number;
          height: number;
          syntheticHintText?: string;
        }
      | undefined;
    let sanitizedResult: Awaited<ReturnType<typeof inspectAndSanitizeImage>> | undefined;

    if (rev.media_object_id) {
      const mediaRes = await this.dbHandle.pool.query<{
        id: string;
        owner_user_id: string;
        quarantine_object_key: string;
        declared_mime: string;
        original_sha256: string | null;
      }>(
        `SELECT id, owner_user_id, quarantine_object_key, declared_mime, original_sha256
         FROM app.media_objects
         WHERE id = $1::uuid`,
        [rev.media_object_id],
      );
      const mediaRow = mediaRes.rows[0];
      if (!mediaRow) {
        throw new Error("Media object missing for media moderation job");
      }
      const rawBuf = await this.storage.getObjectBuffer({
        bucket: "quarantine",
        objectKey: mediaRow.quarantine_object_key,
        maxBytes: this.config.moderation.maxUploadBytes,
      });

      // P2-REV-01: Verify SHA-256 matches the immutable hash recorded at completeUpload().
      // Blocks TOCTOU replacement of quarantined objects after upload completion.
      if (mediaRow.original_sha256) {
        const actualSha = createHash("sha256").update(rawBuf).digest("hex");
        if (actualSha !== mediaRow.original_sha256) {
          const mismatchClient = await this.dbHandle.pool.connect();
          try {
            await mismatchClient.query("BEGIN");
            await mismatchClient.query(
              `UPDATE app.media_objects
               SET upload_state = 'quarantined', updated_at = $2::timestamptz
               WHERE id = $1::uuid`,
              [mediaRow.id, now.toISOString()],
            );
            await mismatchClient.query(
              `UPDATE app.moderation_items
               SET lifecycle_state = 'quarantined', priority = 'critical',
                   highest_severity = 'critical', requires_human_review = true,
                   updated_at = $2::timestamptz
               WHERE id = $1::uuid`,
              [item.id, now.toISOString()],
            );
            await mismatchClient.query(
              `INSERT INTO app.moderation_decisions (
                 item_id, revision_id, revision_number, dedupe_key, decision_source,
                 previous_state, resulting_state, verdict, severity, priority,
                 categories, confidence_pct, reason_codes, dictionary_version, policy_version,
                 provider_summary, is_infrastructure_failure, is_simulated, created_at
               ) VALUES (
                 $1::uuid, $2::uuid, $3, $4, 'system_fail_closed',
                 $5, 'quarantined', 'quarantine', 'critical', 'critical',
                 '["other_policy"]'::jsonb, 100, '["media_integrity_mismatch"]'::jsonb,
                 $6, $7, $8::jsonb, false, false, $9::timestamptz
               ) ON CONFLICT (dedupe_key) DO NOTHING`,
              [
                item.id,
                rev.id,
                job.revision_number,
                `worker-integrity-mismatch:${item.id}:rev:${job.revision_number}`,
                item.lifecycle_state,
                policy.dictionaryVersion,
                policy.policyVersion,
                JSON.stringify({
                  expectedSha256: mediaRow.original_sha256,
                  actualSha256: actualSha,
                }),
                now.toISOString(),
              ],
            );
            await mismatchClient.query(
              `INSERT INTO app.audit_logs (
                 category, target_user_id, outcome, source_context, meta
               ) VALUES (
                 'media.integrity_mismatch', $1::uuid, 'denied', 'worker_moderation_processor', $2::jsonb
               )`,
              [
                mediaRow.owner_user_id,
                JSON.stringify({
                  mediaId: mediaRow.id,
                  itemId: item.id,
                  expectedSha256: mediaRow.original_sha256,
                  actualSha256: actualSha,
                }),
              ],
            );
            await mismatchClient.query(
              `UPDATE app.moderation_jobs
               SET status = 'completed', leased_by = NULL, lease_expires_at = NULL,
                   last_error_code = 'MEDIA_INTEGRITY_MISMATCH',
                   completed_at = $2::timestamptz, updated_at = $2::timestamptz
               WHERE id = $1::uuid`,
              [job.id, now.toISOString()],
            );
            await mismatchClient.query("COMMIT");
          } catch (err) {
            await mismatchClient.query("ROLLBACK").catch(() => {});
            throw err;
          } finally {
            mismatchClient.release();
          }
          return "completed";
        }
      }

      sanitizedResult = await inspectAndSanitizeImage({
        buffer: rawBuf,
        declaredMime: mediaRow.declared_mime,
        maxUploadBytes: this.config.moderation.maxUploadBytes,
      });
      mediaInput = {
        buffer: sanitizedResult.display.buffer,
        mimeType: sanitizedResult.display.mimeType,
        width: sanitizedResult.display.width,
        height: sanitizedResult.display.height,
        ...(rev.original_text ? { syntheticHintText: rev.original_text } : {}),
      };
    }

    const outcome = await runUniversalModerationPipeline(
      {
        contentType: item.content_type as ModerationContentType,
        ...(rev.original_text && !rev.media_object_id ? { text: rev.original_text } : {}),
        language: rev.language,
        dictionaryVersion: policy.dictionaryVersion,
        policyVersion: policy.policyVersion,
        filterRules: policy.rules,
        linkAllowlistEntries: policy.linkAllowlist,
        officialPlatformHosts: this.config.moderation.officialPlatformHosts,
        minorContext: {
          authorAgeBand:
            rev.author_age_band === "minor_16_17" || rev.author_age_band === "adult"
              ? rev.author_age_band
              : "unknown",
          authorVerifiedAdult: false,
          minorInvolved: rev.minor_involved,
        },
        ...(mediaInput ? { media: mediaInput } : {}),
        invokeSecondaryAi: true,
        emergencyPublishRestrictionActive: policy.emergencyPublishRestrictionActive,
      },
      this.providers,
    );

    // Promote sanitized derivatives to bucketApproved ONLY if the item is approved AND revision is still current.
    let publishedDerivatives:
      | Array<{
          variant: "display" | "thumbnail";
          key: string;
          mimeType: string;
          width: number;
          height: number;
          sizeBytes: number;
          sha256: string;
        }>
      | undefined;

    if (rev.media_object_id && sanitizedResult && outcome.targetState === "approved") {
      const displayKey = generateApprovedDerivativeKey(
        rev.media_object_id,
        "display",
        sanitizedResult.display.extension,
        now,
      );
      const thumbKey = generateApprovedDerivativeKey(
        rev.media_object_id,
        "thumbnail",
        sanitizedResult.thumbnail.extension,
        now,
      );
      await this.storage.putObject({
        bucket: "approved",
        objectKey: displayKey,
        body: sanitizedResult.display.buffer,
        contentType: sanitizedResult.display.mimeType,
      });
      await this.storage.putObject({
        bucket: "approved",
        objectKey: thumbKey,
        body: sanitizedResult.thumbnail.buffer,
        contentType: sanitizedResult.thumbnail.mimeType,
      });
      publishedDerivatives = [
        {
          variant: "display",
          key: displayKey,
          mimeType: sanitizedResult.display.mimeType,
          width: sanitizedResult.display.width,
          height: sanitizedResult.display.height,
          sizeBytes: sanitizedResult.display.sizeBytes,
          sha256: sanitizedResult.display.sha256,
        },
        {
          variant: "thumbnail",
          key: thumbKey,
          mimeType: sanitizedResult.thumbnail.mimeType,
          width: sanitizedResult.thumbnail.width,
          height: sanitizedResult.thumbnail.height,
          sizeBytes: sanitizedResult.thumbnail.sizeBytes,
          sha256: sanitizedResult.thumbnail.sha256,
        },
      ];
    }

    // Atomically verify lease ownership, revision currency, and human-decision precedence before committing
    const commitClient = await this.dbHandle.pool.connect();
    try {
      await commitClient.query("BEGIN");

      // P2-REV-02: Re-verify this worker still holds the exact active lease attempt before mutating state
      const jobLockRes = await commitClient.query<{
        status: string;
        leased_by: string | null;
        attempt_count: number;
      }>(
        `SELECT status, leased_by, attempt_count
         FROM app.moderation_jobs
         WHERE id = $1::uuid
         FOR UPDATE`,
        [job.id],
      );
      const lockedJob = jobLockRes.rows[0];
      if (
        !lockedJob ||
        lockedJob.status !== "processing" ||
        lockedJob.leased_by !== this.workerId ||
        lockedJob.attempt_count !== job.attempt_count
      ) {
        await commitClient.query("ROLLBACK");
        if (publishedDerivatives) {
          for (const d of publishedDerivatives) {
            await this.storage.deleteObject({ bucket: "approved", objectKey: d.key });
          }
        }
        return "stale_skipped";
      }

      const lockRes = await commitClient.query<{
        current_revision_number: number;
        lifecycle_state: string;
        linked_case_id: string | null;
      }>(
        `SELECT current_revision_number, lifecycle_state, linked_case_id
         FROM app.moderation_items
         WHERE id = $1::uuid
         FOR UPDATE`,
        [item.id],
      );
      const locked = lockRes.rows[0];
      const revisionIsStale = !locked || locked.current_revision_number !== job.revision_number;
      const humanDecisionAlreadyFinalized =
        locked !== undefined &&
        locked.lifecycle_state !== "received" &&
        locked.lifecycle_state !== "pending_automated_assessment";

      if (revisionIsStale || humanDecisionAlreadyFinalized) {
        await commitClient.query(
          `UPDATE app.moderation_jobs
           SET status = 'cancelled', leased_by = NULL, lease_expires_at = NULL,
               last_error_code = $2, updated_at = $3::timestamptz
           WHERE id = $1::uuid`,
          [
            job.id,
            revisionIsStale ? "STALE_REVISION_SKIPPED" : "HUMAN_DECISION_PRECEDED",
            now.toISOString(),
          ],
        );
        await commitClient.query("COMMIT");
        // Clean up any speculatively uploaded approved derivatives if revision became stale or human-finalized!
        if (publishedDerivatives) {
          for (const d of publishedDerivatives) {
            await this.storage.deleteObject({ bucket: "approved", objectKey: d.key });
          }
        }
        return "stale_skipped";
      }

      let linkedCaseId = locked.linked_case_id;
      if (outcome.shouldCreateCase && !outcome.isInfrastructureFailure && !linkedCaseId) {
        const primaryCat =
          outcome.categories[0] && VALID_CASE_CATEGORIES.has(outcome.categories[0])
            ? outcome.categories[0]
            : "other_policy";
        const caseRef = `MOD-${now.getUTCFullYear()}-${randomBytes(4).toString("hex").toUpperCase()}`;
        const caseRes = await commitClient.query<{ id: string }>(
          `INSERT INTO app.moderation_cases (
             case_ref, subject_user_id, source, violation_category, severity_class,
             priority, status, summary, created_at, updated_at
           ) VALUES (
             $1, $2::uuid, $3, $4, $5, $6, $7, $8, $9::timestamptz, $9::timestamptz
           ) RETURNING id`,
          [
            caseRef,
            item.author_user_id,
            outcome.specialistCsamEscalation ? "incident" : "automated_signal",
            primaryCat,
            outcome.severity,
            outcome.priority,
            outcome.specialistCsamEscalation ? "escalated" : "open",
            `Automated worker assessment ${outcome.targetState} (${outcome.categories.join(", ") || "policy_review"})`,
            now.toISOString(),
          ],
        );
        linkedCaseId = caseRes.rows[0]?.id ?? null;
      }

      const decisionDedupe = `worker-dec:${item.id}:rev:${job.revision_number}:${policy.policyVersion}`;
      await commitClient.query(
        `INSERT INTO app.moderation_decisions (
           item_id, revision_id, revision_number, dedupe_key, decision_source,
           previous_state, resulting_state, verdict, severity, priority,
           categories, confidence_pct, reason_codes, dictionary_version, policy_version,
           provider_summary, is_infrastructure_failure, is_simulated, created_at
         ) VALUES (
           $1::uuid, $2::uuid, $3, $4, $5,
           $6, $7, $8, $9, $10,
           $11::jsonb, $12, $13::jsonb, $14, $15,
           $16::jsonb, $17, $18, $19::timestamptz
         ) ON CONFLICT (dedupe_key) DO NOTHING`,
        [
          item.id,
          rev.id,
          job.revision_number,
          decisionDedupe,
          outcome.isInfrastructureFailure ? "system_fail_closed" : "automated_pipeline",
          locked.lifecycle_state,
          outcome.targetState,
          outcome.verdict,
          outcome.severity,
          outcome.priority,
          JSON.stringify(outcome.categories),
          Math.round(Math.max(0, Math.min(1, outcome.confidence)) * 100),
          JSON.stringify(outcome.reasonCodes),
          policy.dictionaryVersion,
          policy.policyVersion,
          JSON.stringify({
            providerMode: this.config.moderation.providerMode,
            isSimulated: outcome.isSimulated,
            specialistCsamEscalation: outcome.specialistCsamEscalation,
            infrastructureErrorCode: outcome.infrastructureErrorCode ?? null,
          }),
          outcome.isInfrastructureFailure,
          outcome.isSimulated,
          now.toISOString(),
        ],
      );

      await commitClient.query(
        `UPDATE app.moderation_items
         SET lifecycle_state = $2,
             linked_case_id = $3::uuid,
             priority = $4,
             highest_severity = $5,
             categories = $6::jsonb,
             requires_human_review = $7,
             specialist_csam_escalation = $8,
             last_infrastructure_failure = $9,
             updated_at = $10::timestamptz
         WHERE id = $1::uuid`,
        [
          item.id,
          outcome.targetState,
          linkedCaseId,
          outcome.priority,
          outcome.severity,
          JSON.stringify(outcome.categories),
          outcome.requiresHumanReview,
          outcome.specialistCsamEscalation,
          outcome.isInfrastructureFailure,
          now.toISOString(),
        ],
      );

      if (rev.media_object_id) {
        const mediaUploadState =
          outcome.targetState === "approved"
            ? "approved"
            : outcome.targetState === "rejected"
              ? "rejected"
              : outcome.targetState === "pending_human_review"
                ? "sanitized_pending_review"
                : "quarantined";

        await commitClient.query(
          `UPDATE app.media_objects
           SET upload_state = $2,
               metadata_stripped = true,
               updated_at = $3::timestamptz
           WHERE id = $1::uuid`,
          [rev.media_object_id, mediaUploadState, now.toISOString()],
        );

        if (publishedDerivatives) {
          for (const d of publishedDerivatives) {
            await commitClient.query(
              `INSERT INTO app.media_derivatives (
                 media_object_id, variant, bucket, object_key, mime_type,
                 width, height, size_bytes, sha256, created_at
               ) VALUES (
                 $1::uuid, $2, $3, $4, $5, $6, $7, $8, $9, $10::timestamptz
               ) ON CONFLICT (media_object_id, variant) DO NOTHING`,
              [
                rev.media_object_id,
                d.variant,
                this.storage.bucketApproved,
                d.key,
                d.mimeType,
                d.width,
                d.height,
                d.sizeBytes,
                d.sha256,
                now.toISOString(),
              ],
            );
          }
        }
      }

      // Phase 3: Atomically promote approved profile revisions & pending avatar/banner media
      // (while leaving previously approved profile content intact if rejected/quarantined/held).
      await this.applyPhase3ProfilePromotion(
        commitClient,
        item.id,
        rev.media_object_id,
        outcome.targetState,
        now,
      );
      await this.applyPhase4LayoutPromotion(commitClient, item.id, outcome.targetState, now);
      await this.applyPhase5CommunityLayoutOutcome(commitClient, item.id, outcome.targetState, now);
      await this.applyPhase6SocialModerationOutcome(
        commitClient,
        item.id,
        outcome.targetState,
        now,
      );
      if (
        item.content_type === "private_message" ||
        item.content_type === "direct_message" ||
        item.content_type === "group_message" ||
        item.content_type === "message_subject" ||
        item.content_type === "group_chat_title" ||
        item.content_type === "community_profile" ||
        item.content_type === "community_announcement" ||
        item.content_type === "community_join_note"
      ) {
        await this.applyPhase8MessagingAndCommunityOutcome(
          commitClient,
          item.id,
          rev.original_text,
          outcome.targetState,
          now,
        );
      }

      await commitClient.query(
        `UPDATE app.moderation_jobs
         SET status = 'completed',
             leased_by = NULL,
             lease_expires_at = NULL,
             completed_at = $2::timestamptz,
             updated_at = $2::timestamptz
         WHERE id = $1::uuid`,
        [job.id, now.toISOString()],
      );

      await commitClient.query("COMMIT");
      return "completed";
    } catch (err) {
      await commitClient.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      commitClient.release();
    }
  }

  /**
   * Least-privilege Phase 3 worker promotion inside the job commit transaction:
   * - On `approved`: promotes linked `profile_revisions` snapshot to `app.profiles`,
   *   `app.profile_sections`, `app.profile_social_handles`, and `app.users.display_name`;
   *   promotes `pending_avatar_media_id` -> `avatar_media_id` / `pending_banner_media_id` -> `banner_media_id`;
   *   recomputes `profile_completed_at`.
   * - On `rejected`/`quarantined`/`removed`: marks revision status or clears `pending_*_media_id`
   *   WITHOUT overwriting previously approved public profile fields!
   */
  private async applyPhase3ProfilePromotion(
    client: {
      query: <T extends Record<string, unknown> = Record<string, unknown>>(
        text: string,
        values?: unknown[],
      ) => Promise<{ rows: T[] }>;
    },
    moderationItemId: string,
    mediaObjectId: string | null,
    targetState: string,
    now: Date,
  ): Promise<void> {
    const nowIso = now.toISOString();

    // 1. Check linked profile revision
    const revRes = await client.query<{
      id: string;
      user_id: string;
      revision_number: number;
      payload_snapshot: {
        displayName?: string;
        headline?: string;
        mood?: string;
        personalQuote?: string;
        aboutMe?: string;
        whoIdLikeToMeet?: string;
        sections?: Array<{
          sectionKey: string;
          title?: string;
          bodyText: string;
          displayOrder?: number;
        }>;
        socialHandles?: Array<{
          platform: string;
          handleValue: string;
          canonicalUrl: string | null;
        }>;
      };
    }>(
      `SELECT id, user_id, revision_number, status, payload_snapshot
       FROM app.profile_revisions
       WHERE moderation_item_id = $1::uuid
       ORDER BY revision_number DESC
       LIMIT 1
       FOR UPDATE`,
      [moderationItemId],
    );
    const rev = revRes.rows[0] as ((typeof revRes.rows)[number] & { status?: string }) | undefined;

    if (rev) {
      if (targetState === "approved") {
        // P3-REV-01: lock app.profiles FOR UPDATE first and reject stale/out-of-order approvals
        const profRes = await client.query<{
          avatar_media_id: string | null;
          profile_completed_at: string | null;
          published_revision_number: number | null;
        }>(
          `SELECT avatar_media_id, profile_completed_at, published_revision_number
           FROM app.profiles
           WHERE user_id = $1::uuid
           FOR UPDATE`,
          [rev.user_id],
        );
        const curProf = profRes.rows[0];
        const publishedRevNum = Number(curProf?.published_revision_number ?? 0);

        if (rev.status !== "pending_moderation" || rev.revision_number <= publishedRevNum) {
          if (rev.status === "pending_moderation") {
            await client.query(
              `UPDATE app.profile_revisions
               SET status = 'superseded', updated_at = $2::timestamptz
               WHERE id = $1::uuid`,
              [rev.id, nowIso],
            );
          }
        } else {
          const snap = rev.payload_snapshot ?? {};
          if (snap.displayName && snap.displayName.trim().length > 0) {
            await client.query(
              `UPDATE app.users
               SET display_name = $2, updated_at = $3::timestamptz
               WHERE id = $1::uuid`,
              [rev.user_id, snap.displayName.trim(), nowIso],
            );
          }

          await client.query(`DELETE FROM app.profile_sections WHERE user_id = $1::uuid`, [
            rev.user_id,
          ]);
          const sections = snap.sections ?? [];
          for (let i = 0; i < sections.length; i += 1) {
            const sec = sections[i]!;
            await client.query(
              `INSERT INTO app.profile_sections (
                 user_id, section_key, section_kind, title, body_text, display_order,
                 is_protected, moderation_item_id, created_at, updated_at
               ) VALUES (
                 $1::uuid, $2, 'standard', $3, $4, $5, false, $6::uuid, $7::timestamptz, $7::timestamptz
               )`,
              [
                rev.user_id,
                sec.sectionKey,
                sec.title || sec.sectionKey,
                sec.bodyText,
                sec.displayOrder ?? i,
                moderationItemId,
                nowIso,
              ],
            );
          }

          await client.query(`DELETE FROM app.profile_social_handles WHERE user_id = $1::uuid`, [
            rev.user_id,
          ]);
          for (const h of snap.socialHandles ?? []) {
            await client.query(
              `INSERT INTO app.profile_social_handles (
                 user_id, platform, handle_value, canonical_url, created_at, updated_at
               ) VALUES ($1::uuid, $2, $3, $4, $5::timestamptz, $5::timestamptz)`,
              [rev.user_id, h.platform, h.handleValue, h.canonicalUrl, nowIso],
            );
          }

          const aboutMe = snap.aboutMe ?? "";
          const completed =
            Boolean(curProf?.avatar_media_id) &&
            aboutMe.trim().length >= 10 &&
            sections.length >= 1;

          await client.query(
            `UPDATE app.profiles
             SET headline = $2,
                 mood = $3,
                 personal_quote = $4,
                 about_me = $5,
                 who_id_like_to_meet = $6,
                 published_revision_number = $7,
                 latest_revision_number = GREATEST(latest_revision_number, $7),
                 profile_completed_at = CASE WHEN $8 THEN COALESCE(profile_completed_at, $9::timestamptz) ELSE NULL END,
                 updated_at = $9::timestamptz
             WHERE user_id = $1::uuid`,
            [
              rev.user_id,
              snap.headline ?? "",
              snap.mood ?? "",
              snap.personalQuote ?? "",
              aboutMe,
              snap.whoIdLikeToMeet ?? "",
              rev.revision_number,
              completed,
              nowIso,
            ],
          );

          await client.query(
            `UPDATE app.profile_revisions
             SET status = 'approved_published', published_at = $2::timestamptz, updated_at = $2::timestamptz
             WHERE id = $1::uuid`,
            [rev.id, nowIso],
          );
          await client.query(
            `UPDATE app.profile_revisions
             SET status = 'superseded', updated_at = $4::timestamptz
             WHERE user_id = $1::uuid AND id <> $2::uuid AND revision_number < $3 AND status = 'pending_moderation'`,
            [rev.user_id, rev.id, rev.revision_number, nowIso],
          );
        }
      } else if (
        targetState === "rejected" ||
        targetState === "quarantined" ||
        targetState === "removed"
      ) {
        const nextStatus = targetState === "quarantined" ? "quarantined" : "rejected";
        await client.query(
          `UPDATE app.profile_revisions
           SET status = $2, updated_at = $3::timestamptz
           WHERE id = $1::uuid`,
          [rev.id, nextStatus, nowIso],
        );
      }
    }

    // 2. Check pending avatar / banner media promotion
    if (mediaObjectId) {
      const profRows = await client.query<{
        user_id: string;
        avatar_media_id: string | null;
        pending_avatar_media_id: string | null;
        banner_media_id: string | null;
        pending_banner_media_id: string | null;
        about_me: string;
        profile_completed_at: string | null;
      }>(
        `SELECT user_id, avatar_media_id, pending_avatar_media_id, banner_media_id,
                pending_banner_media_id, about_me, profile_completed_at
         FROM app.profiles
         WHERE pending_avatar_media_id = $1::uuid
            OR pending_banner_media_id = $1::uuid
            OR avatar_media_id = $1::uuid
            OR banner_media_id = $1::uuid
         FOR UPDATE`,
        [mediaObjectId],
      );

      for (const row of profRows.rows) {
        if (targetState === "approved") {
          if (
            row.pending_avatar_media_id === mediaObjectId &&
            row.avatar_media_id &&
            row.avatar_media_id !== mediaObjectId
          ) {
            await client.query(
              `UPDATE app.media_objects
               SET visibility_scope = 'private', updated_at = $2::timestamptz
               WHERE id = $1::uuid`,
              [row.avatar_media_id, nowIso],
            );
          }
          if (
            row.pending_banner_media_id === mediaObjectId &&
            row.banner_media_id &&
            row.banner_media_id !== mediaObjectId
          ) {
            await client.query(
              `UPDATE app.media_objects
               SET visibility_scope = 'private', updated_at = $2::timestamptz
               WHERE id = $1::uuid`,
              [row.banner_media_id, nowIso],
            );
          }
          const nextAvatar =
            row.pending_avatar_media_id === mediaObjectId ? mediaObjectId : row.avatar_media_id;
          const nextPendingAvatar =
            row.pending_avatar_media_id === mediaObjectId ? null : row.pending_avatar_media_id;
          const nextBanner =
            row.pending_banner_media_id === mediaObjectId ? mediaObjectId : row.banner_media_id;
          const nextPendingBanner =
            row.pending_banner_media_id === mediaObjectId ? null : row.pending_banner_media_id;

          const secRes = await client.query<{ cnt: number }>(
            `SELECT count(*)::int AS cnt FROM app.profile_sections WHERE user_id = $1::uuid`,
            [row.user_id],
          );
          const completed =
            Boolean(nextAvatar) &&
            row.about_me.trim().length >= 10 &&
            Number(secRes.rows[0]?.cnt ?? 0) >= 1;

          await client.query(
            `UPDATE app.profiles
             SET avatar_media_id = $2::uuid,
                 pending_avatar_media_id = $3::uuid,
                 banner_media_id = $4::uuid,
                 pending_banner_media_id = $5::uuid,
                 profile_completed_at = CASE WHEN $6 THEN COALESCE(profile_completed_at, $7::timestamptz) ELSE NULL END,
                 updated_at = $7::timestamptz
             WHERE user_id = $1::uuid`,
            [
              row.user_id,
              nextAvatar,
              nextPendingAvatar,
              nextBanner,
              nextPendingBanner,
              completed,
              nowIso,
            ],
          );
        } else if (
          targetState === "rejected" ||
          targetState === "quarantined" ||
          targetState === "removed"
        ) {
          const nextAvatar = row.avatar_media_id === mediaObjectId ? null : row.avatar_media_id;
          const nextPendingAvatar =
            row.pending_avatar_media_id === mediaObjectId ? null : row.pending_avatar_media_id;
          const nextBanner = row.banner_media_id === mediaObjectId ? null : row.banner_media_id;
          const nextPendingBanner =
            row.pending_banner_media_id === mediaObjectId ? null : row.pending_banner_media_id;

          await client.query(
            `UPDATE app.profiles
             SET avatar_media_id = $2::uuid,
                 pending_avatar_media_id = $3::uuid,
                 banner_media_id = $4::uuid,
                 pending_banner_media_id = $5::uuid,
                 profile_completed_at = CASE WHEN $2::uuid IS NULL THEN NULL ELSE profile_completed_at END,
                 updated_at = $6::timestamptz
             WHERE user_id = $1::uuid`,
            [row.user_id, nextAvatar, nextPendingAvatar, nextBanner, nextPendingBanner, nowIso],
          );
        }
      }
    }
  }

  /**
   * Phase 4 + P4-REV-06: Atomically promotes or quarantines/deactivates a Profile Studio layout
   * revision linked to a moderation item, enforcing monotonic `published_revision_number` ordering
   * under `FOR UPDATE`, current security policy version, author standing, live asset/media approval,
   * and immediate `sandbox_render_bundles` revocation.
   */
  private async applyPhase4LayoutPromotion(
    client: {
      query: <T extends Record<string, unknown> = Record<string, unknown>>(
        text: string,
        values?: unknown[],
      ) => Promise<{ rows: T[] }>;
    },
    moderationItemId: string,
    targetState: string,
    now: Date,
  ): Promise<void> {
    const nowIso = now.toISOString();
    const revRes = await client.query<{
      id: string;
      user_id: string;
      revision_number: number;
      status: string;
      security_policy_version: string;
      canonical_document_json: Record<string, unknown>;
    }>(
      `SELECT id, user_id, revision_number, status, security_policy_version, canonical_document_json
       FROM app.profile_layout_revisions
       WHERE moderation_item_id = $1::uuid
       ORDER BY revision_number DESC
       LIMIT 1
       FOR UPDATE`,
      [moderationItemId],
    );
    const rev = revRes.rows[0];
    if (!rev) return;

    await client.query(
      `INSERT INTO app.profile_layouts (user_id, has_custom_layout, published_revision_number, latest_revision_number, created_at, updated_at)
       VALUES ($1::uuid, false, 0, $2, $3::timestamptz, $3::timestamptz)
       ON CONFLICT (user_id) DO NOTHING`,
      [rev.user_id, rev.revision_number, nowIso],
    );

    const layoutRes = await client.query<{
      published_revision_id: string | null;
      published_revision_number: number;
    }>(
      `SELECT published_revision_id, published_revision_number
       FROM app.profile_layouts
       WHERE user_id = $1::uuid
       FOR UPDATE`,
      [rev.user_id],
    );
    const current = layoutRes.rows[0];
    const currentNum = Number(current?.published_revision_number ?? 0);

    if (targetState === "approved") {
      if (rev.status === "pending_moderation" && rev.revision_number > currentNum) {
        // P4-REV-06 check 1: current security policy version (P4-REC-02: single source of truth)
        if (rev.security_policy_version !== CURRENT_SECURITY_POLICY_VERSION) {
          return;
        }
        // P4-REV-06 check 2: moderation item must be approved
        const itemRes = await client.query<{ lifecycle_state: string }>(
          `SELECT lifecycle_state FROM app.moderation_items WHERE id = $1::uuid LIMIT 1`,
          [moderationItemId],
        );
        if (itemRes.rows[0]?.lifecycle_state !== "approved") {
          return;
        }
        // P4-REV-06 check 3: author must be active & not profile_editing restricted
        const authorRes = await client.query<{ account_status: string }>(
          `SELECT account_status FROM app.users WHERE id = $1::uuid LIMIT 1`,
          [rev.user_id],
        );
        if (authorRes.rows[0]?.account_status !== "active") {
          return;
        }
        const enfRes = await client.query<{ one: number }>(
          `SELECT 1 AS one
           FROM app.account_enforcements
           WHERE user_id = $1::uuid
             AND status = 'active'
             AND (ends_at IS NULL OR ends_at > $2::timestamptz)
             AND (
               enforcement_type IN ('suspension', 'permanent_termination', 'read_only', 'suspend', 'terminate', 'temporary_suspension')
               OR COALESCE(capability_restrictions->>'profile_editing', 'false') = 'true'
             )
           LIMIT 1`,
          [rev.user_id, nowIso],
        );
        if (enfRes.rows.length > 0) {
          return;
        }
        // P4-REV-06 check 4: referenced assets & custom media must still be active and approved
        const assetSlugs = new Set<string>();
        const mediaIds = new Set<string>();
        const doc = rev.canonical_document_json ?? {};
        const theme = (doc.theme ?? {}) as Record<string, unknown>;
        if (typeof theme.pageBackgroundAssetSlug === "string" && theme.pageBackgroundAssetSlug) {
          assetSlugs.add(theme.pageBackgroundAssetSlug);
        }
        if (typeof theme.paletteSlug === "string" && theme.paletteSlug) {
          assetSlugs.add(theme.paletteSlug);
        }
        if (typeof theme.pageBackgroundMediaId === "string" && theme.pageBackgroundMediaId) {
          mediaIds.add(theme.pageBackgroundMediaId);
        }
        const collectBlocks = (blocksVal: unknown) => {
          const blocks = Array.isArray(blocksVal) ? blocksVal : [];
          for (const b of blocks) {
            if (!b || typeof b !== "object") continue;
            const bo = b as Record<string, unknown>;
            if (typeof bo.assetSlug === "string" && bo.assetSlug) assetSlugs.add(bo.assetSlug);
            if (typeof bo.mediaId === "string" && bo.mediaId) mediaIds.add(bo.mediaId);
          }
        };
        const sections = Array.isArray(doc.sections) ? doc.sections : [];
        for (const s of sections) {
          if (!s || typeof s !== "object") continue;
          const secObj = s as Record<string, unknown>;
          const style = (secObj.style ?? {}) as Record<string, unknown>;
          if (typeof style.backgroundAssetSlug === "string" && style.backgroundAssetSlug) {
            assetSlugs.add(style.backgroundAssetSlug);
          }
          if (typeof style.backgroundMediaId === "string" && style.backgroundMediaId) {
            mediaIds.add(style.backgroundMediaId);
          }
          collectBlocks(secObj.blocks);
          const subsections = Array.isArray(secObj.subsections) ? secObj.subsections : [];
          for (const sub of subsections) {
            if (!sub || typeof sub !== "object") continue;
            collectBlocks((sub as Record<string, unknown>).blocks);
          }
        }
        const decorations = Array.isArray(doc.decorations) ? doc.decorations : [];
        for (const d of decorations) {
          if (!d || typeof d !== "object") continue;
          const decObj = d as Record<string, unknown>;
          if (typeof decObj.assetSlug === "string" && decObj.assetSlug) {
            assetSlugs.add(decObj.assetSlug);
          }
          if (typeof decObj.mediaId === "string" && decObj.mediaId) {
            mediaIds.add(decObj.mediaId);
          }
        }
        if (assetSlugs.size > 0) {
          const slugArr = [...assetSlugs];
          const aRes = await client.query<{ slug: string }>(
            `SELECT slug
             FROM app.profile_layout_assets
             WHERE slug = ANY($1::text[])
               AND availability_status = 'active'
               AND moderation_status = 'approved'`,
            [slugArr],
          );
          if (aRes.rows.length !== slugArr.length) return;
        }
        if (mediaIds.size > 0) {
          const idArr = [...mediaIds];
          const mRes = await client.query<{ id: string }>(
            `SELECT m.id
             FROM app.media_objects m
             INNER JOIN app.moderation_items mi ON mi.id = m.moderation_item_id
             WHERE m.id = ANY($1::uuid[])
               AND m.owner_user_id = $2::uuid
               AND m.upload_state = 'approved'
               AND mi.lifecycle_state = 'approved'`,
            [idArr, rev.user_id],
          );
          if (mRes.rows.length !== idArr.length) return;
        }

        await client.query(
          `UPDATE app.profile_layout_revisions
           SET status = 'approved_published', published_at = $2::timestamptz, updated_at = $2::timestamptz
           WHERE id = $1::uuid`,
          [rev.id, nowIso],
        );
        await client.query(
          `UPDATE app.profile_layouts
           SET published_revision_id = $2::uuid,
               published_revision_number = $3,
               has_custom_layout = true,
               fallback_enforced_reason = NULL,
               updated_at = $4::timestamptz
           WHERE user_id = $1::uuid`,
          [rev.user_id, rev.id, rev.revision_number, nowIso],
        );
        await client.query(
          `UPDATE app.sandbox_render_bundles
           SET revoked_at = $2::timestamptz
           WHERE target_user_id = $1::uuid
             AND source_kind = 'published'
             AND revoked_at IS NULL`,
          [rev.user_id, nowIso],
        );
      } else if (rev.status === "pending_moderation") {
        await client.query(
          `UPDATE app.profile_layout_revisions
           SET status = 'superseded', updated_at = $2::timestamptz
           WHERE id = $1::uuid`,
          [rev.id, nowIso],
        );
      }
    } else if (
      targetState === "rejected" ||
      targetState === "quarantined" ||
      targetState === "removed"
    ) {
      const nextStatus = targetState === "rejected" ? "rejected" : "quarantined";
      await client.query(
        `UPDATE app.profile_layout_revisions
         SET status = $2, updated_at = $3::timestamptz
         WHERE id = $1::uuid`,
        [rev.id, nextStatus, nowIso],
      );
      if (current?.published_revision_id === rev.id) {
        await client.query(
          `UPDATE app.profile_layouts
           SET published_revision_id = NULL,
               has_custom_layout = false,
               fallback_enforced_reason = $2,
               updated_at = $3::timestamptz
           WHERE user_id = $1::uuid`,
          [rev.user_id, `moderation_${targetState}`, nowIso],
        );
        await client.query(
          `UPDATE app.sandbox_render_bundles
           SET revoked_at = $2::timestamptz
           WHERE target_user_id = $1::uuid
             AND revoked_at IS NULL`,
          [rev.user_id, nowIso],
        );
      }
    }
  }

  /**
   * Phase 5 Community Layout Moderation Outcome Hook:
   * Automated moderation NEVER auto-publishes a community layout to the public library!
   * - Automated clean/approved -> stays `pending_human_review` for human staff approval.
   * - Automated rejected/quarantined/removed -> marks the community revision & unpublished layout accordingly.
   */
  private async applyPhase5CommunityLayoutOutcome(
    client: {
      query: <T extends Record<string, unknown> = Record<string, unknown>>(
        text: string,
        values?: unknown[],
      ) => Promise<{ rows: T[] }>;
    },
    moderationItemId: string,
    targetState: string,
    now: Date,
  ): Promise<void> {
    const nowIso = now.toISOString();
    const revRes = await client.query<{
      id: string;
      layout_id: string;
      status: string;
    }>(
      `SELECT id, layout_id, status
       FROM app.community_layout_revisions
       WHERE moderation_item_id = $1::uuid
       LIMIT 1`,
      [moderationItemId],
    );
    const rev = revRes.rows[0];
    if (!rev) return;

    // P5-CLS-06: Guard against delayed worker jobs overwriting human moderation decisions
    if (rev.status !== "pending_automated_moderation" && rev.status !== "pending_human_review") {
      return;
    }

    if (targetState === "rejected" || targetState === "quarantined" || targetState === "removed") {
      const nextStatus = targetState === "rejected" ? "rejected" : "quarantined";
      await client.query(
        `UPDATE app.community_layout_revisions
         SET status = $2, updated_at = $3::timestamptz
         WHERE id = $1::uuid
           AND status IN ('pending_automated_moderation', 'pending_human_review')`,
        [rev.id, nextStatus, nowIso],
      );
      await client.query(
        `UPDATE app.community_layouts
         SET status = CASE WHEN published_revision_id IS NULL THEN $2 ELSE status END,
             updated_at = $3::timestamptz
         WHERE id = $1::uuid
           AND status IN ('pending_automated_moderation', 'pending_human_review')`,
        [rev.layout_id, nextStatus, nowIso],
      );
    } else if (rev.status === "pending_automated_moderation") {
      // Explicitly hold for human review — NEVER auto-publish!
      await client.query(
        `UPDATE app.community_layout_revisions
         SET status = 'pending_human_review', updated_at = $2::timestamptz
         WHERE id = $1::uuid
           AND status = 'pending_automated_moderation'`,
        [rev.id, nowIso],
      );
    }
  }

  /**
   * Phase 6 Social Feed, Comments, Blogs & Bulletins Worker Moderation Outcome Hook.
   * Uses strictly least-privilege worker grants (ZERO access to `post_drafts`/`blog_drafts`).
   * Enforces C-1/C-3/C-8: FOR UPDATE locks, terminal-state guards, strict revision ordering,
   * author standing & media approval rechecks, comment promotion, media/hashtag sync, and cleanup.
   */
  private async applyPhase6SocialModerationOutcome(
    client: {
      query: <T extends Record<string, unknown> = Record<string, unknown>>(
        text: string,
        values?: unknown[],
      ) => Promise<{ rows: T[] }>;
    },
    moderationItemId: string,
    targetState: string,
    now: Date,
  ): Promise<void> {
    const nowIso = now.toISOString();
    const TERMINAL_OR_RESTRICTED = new Set([
      "deleted",
      "removed",
      "quarantined",
      "expired",
      "hidden_by_author",
      "merged",
    ]);

    const checkAuthorAndMedia = async (authorUserId: string, mediaIds: string[]) => {
      const userRes = await client.query<{ account_status: string }>(
        `SELECT account_status FROM app.users WHERE id = $1::uuid LIMIT 1`,
        [authorUserId],
      );
      const acct = userRes.rows[0]?.account_status;
      if (acct !== "active" && acct !== "restricted") return false;
      const enfRes = await client.query<{ id: string }>(
        `SELECT id FROM app.account_enforcements
         WHERE user_id = $1::uuid
           AND status = 'active'
           AND reversed_at IS NULL
           AND expired_at IS NULL
           AND (ends_at IS NULL OR ends_at > $2::timestamptz)
           AND enforcement_type IN ('suspend', 'terminate', 'emergency_lock', 'mute')
         LIMIT 1`,
        [authorUserId, nowIso],
      );
      if (enfRes.rows.length > 0) return false;
      for (const mId of Array.from(new Set(mediaIds.filter(Boolean)))) {
        const mRes = await client.query<{ upload_state: string; lifecycle_state: string }>(
          `SELECT mo.upload_state, mi.lifecycle_state
           FROM app.media_objects mo
           JOIN app.moderation_items mi ON mi.id = mo.moderation_item_id
           WHERE mo.id = $1::uuid AND mo.owner_user_id = $2::uuid LIMIT 1`,
          [mId, authorUserId],
        );
        if (
          !mRes.rows[0] ||
          mRes.rows[0].upload_state !== "approved" ||
          mRes.rows[0].lifecycle_state !== "approved"
        ) {
          return false;
        }
      }
      return true;
    };

    const isAuthorAdult = async (authorUserId: string) => {
      const ageRes = await client.query<{ age_band: string }>(
        `SELECT age_band FROM app.user_age_state WHERE user_id = $1::uuid LIMIT 1`,
        [authorUserId],
      );
      return ageRes.rows[0]?.age_band === "adult";
    };

    const syncHashtags = async (
      targetType: "post" | "blog_entry",
      targetId: string,
      tags: string[],
      isPublicEligible: boolean,
    ) => {
      await client.query(
        `DELETE FROM app.content_hashtags WHERE target_type = $1 AND target_id = $2::uuid`,
        [targetType, targetId],
      );
      for (const tag of Array.from(new Set(tags.map((t) => t.toLowerCase()).filter(Boolean)))) {
        const tRes = await client.query<{ id: string; status: string }>(
          `INSERT INTO app.hashtags (normalized_tag, display_tag, status, created_at, updated_at)
           VALUES ($1, $1, 'active', $2::timestamptz, $2::timestamptz)
           ON CONFLICT (normalized_tag) DO UPDATE SET updated_at = EXCLUDED.updated_at
           RETURNING id, status`,
          [tag, nowIso],
        );
        if (!tRes.rows[0] || tRes.rows[0].status === "blocked") continue;
        await client.query(
          `INSERT INTO app.content_hashtags (hashtag_id, target_type, target_id, is_public_eligible, created_at)
           VALUES ($1::uuid, $2, $3::uuid, $4, $5::timestamptz)
           ON CONFLICT DO NOTHING`,
          [tRes.rows[0].id, targetType, targetId, isPublicEligible, nowIso],
        );
      }
    };

    // 1. Post revisions
    const pRev = (
      await client.query<{
        id: string;
        post_id: string;
        author_user_id: string;
        revision_number: number;
        body_text: string;
        mood_text: string | null;
        visibility: string;
        hashtags_json: string[];
        media_ids_json: string[];
        status: string;
      }>(
        `SELECT id, post_id, author_user_id, revision_number, body_text, mood_text, visibility,
                hashtags_json, media_ids_json, status
         FROM app.post_revisions WHERE moderation_item_id = $1::uuid ORDER BY revision_number DESC LIMIT 1 FOR UPDATE`,
        [moderationItemId],
      )
    ).rows[0];
    if (pRev) {
      const parent = (
        await client.query<{
          status: string;
          published_revision_id: string | null;
          published_revision_number: number;
        }>(
          `SELECT status, published_revision_id, published_revision_number FROM app.posts WHERE id = $1::uuid FOR UPDATE`,
          [pRev.post_id],
        )
      ).rows[0];
      if (!parent) return;

      if (targetState === "approved") {
        if (
          TERMINAL_OR_RESTRICTED.has(parent.status) ||
          pRev.status !== "pending_moderation" ||
          pRev.revision_number <= Number(parent.published_revision_number)
        ) {
          return;
        }
        const mediaIds = Array.isArray(pRev.media_ids_json) ? pRev.media_ids_json : [];
        if (!(await checkAuthorAndMedia(pRev.author_user_id, mediaIds))) {
          await client.query(
            `UPDATE app.post_revisions SET status = 'rejected', updated_at = $2::timestamptz WHERE id = $1::uuid`,
            [pRev.id, nowIso],
          );
          return;
        }
        await client.query(
          `UPDATE app.post_revisions SET status = 'superseded', updated_at = $2::timestamptz
           WHERE post_id = $1::uuid AND status = 'approved_published'`,
          [pRev.post_id, nowIso],
        );
        await client.query(
          `UPDATE app.post_revisions SET status = 'approved_published', updated_at = $2::timestamptz WHERE id = $1::uuid`,
          [pRev.id, nowIso],
        );
        await client.query(
          `UPDATE app.posts
           SET status = 'published', body_text = $2, mood_text = $3, visibility = $4,
               published_revision_id = $5::uuid, published_revision_number = $6,
               published_at = COALESCE(published_at, $7::timestamptz),
               edited_at = CASE WHEN published_revision_number > 0 THEN $7::timestamptz ELSE edited_at END,
               updated_at = $7::timestamptz
           WHERE id = $1::uuid`,
          [
            pRev.post_id,
            pRev.body_text,
            pRev.mood_text,
            pRev.visibility,
            pRev.id,
            pRev.revision_number,
            nowIso,
          ],
        );
        await client.query(`DELETE FROM app.post_media WHERE post_id = $1::uuid`, [pRev.post_id]);
        for (let i = 0; i < mediaIds.length; i++) {
          await client.query(
            `INSERT INTO app.post_media (post_id, media_object_id, sort_order, created_at)
             VALUES ($1::uuid, $2::uuid, $3, $4::timestamptz) ON CONFLICT DO NOTHING`,
            [pRev.post_id, mediaIds[i], i, nowIso],
          );
        }
        const adult = await isAuthorAdult(pRev.author_user_id);
        await syncHashtags(
          "post",
          pRev.post_id,
          Array.isArray(pRev.hashtags_json) ? pRev.hashtags_json : [],
          pRev.visibility === "public" && adult,
        );
      } else if (
        targetState === "rejected" ||
        targetState === "quarantined" ||
        targetState === "removed"
      ) {
        await client.query(
          `UPDATE app.post_revisions SET status = $2, updated_at = $3::timestamptz WHERE id = $1::uuid`,
          [pRev.id, targetState === "rejected" ? "rejected" : "quarantined", nowIso],
        );
        if (
          parent.published_revision_id === pRev.id ||
          Number(parent.published_revision_number) === 0
        ) {
          await client.query(
            `UPDATE app.posts SET status = $2, updated_at = $3::timestamptz WHERE id = $1::uuid`,
            [pRev.post_id, targetState, nowIso],
          );
          await syncHashtags("post", pRev.post_id, [], false);
          await client.query(
            `DELETE FROM app.notifications WHERE target_type = 'post' AND target_id = $1::uuid`,
            [pRev.post_id],
          );
        }
      }
      return;
    }

    // 2. Unified Comment revisions (C-8)
    const cRev = (
      await client.query<{
        id: string;
        comment_id: string;
        author_user_id: string;
        revision_number: number;
        body_text: string;
        status: string;
      }>(
        `SELECT id, comment_id, author_user_id, revision_number, body_text, status
         FROM app.content_comment_revisions WHERE moderation_item_id = $1::uuid ORDER BY revision_number DESC LIMIT 1 FOR UPDATE`,
        [moderationItemId],
      )
    ).rows[0];
    if (cRev) {
      const comment = (
        await client.query<{
          id: string;
          target_type: string;
          target_id: string;
          parent_comment_id: string | null;
          status: string;
          published_revision_id: string | null;
          published_revision_number: number;
        }>(
          `SELECT id, target_type, target_id, parent_comment_id, status, published_revision_id, published_revision_number
           FROM app.content_comments WHERE id = $1::uuid FOR UPDATE`,
          [cRev.comment_id],
        )
      ).rows[0];
      if (!comment) return;

      if (targetState === "approved") {
        if (
          TERMINAL_OR_RESTRICTED.has(comment.status) ||
          cRev.status !== "pending_moderation" ||
          cRev.revision_number <= Number(comment.published_revision_number)
        ) {
          return;
        }
        if (!(await checkAuthorAndMedia(cRev.author_user_id, []))) {
          await client.query(
            `UPDATE app.content_comment_revisions SET status = 'rejected', updated_at = $2::timestamptz WHERE id = $1::uuid`,
            [cRev.id, nowIso],
          );
          return;
        }
        const wasPublished = comment.status === "published";
        await client.query(
          `UPDATE app.content_comment_revisions SET status = 'superseded', updated_at = $2::timestamptz
           WHERE comment_id = $1::uuid AND status = 'approved_published'`,
          [comment.id, nowIso],
        );
        await client.query(
          `UPDATE app.content_comment_revisions SET status = 'approved_published', updated_at = $2::timestamptz WHERE id = $1::uuid`,
          [cRev.id, nowIso],
        );
        await client.query(
          `UPDATE app.content_comments
           SET status = 'published', body_text = $2, published_revision_id = $3::uuid,
               published_revision_number = $4,
               edited_at = CASE WHEN published_revision_number > 0 THEN $5::timestamptz ELSE edited_at END,
               updated_at = $5::timestamptz
           WHERE id = $1::uuid`,
          [comment.id, cRev.body_text, cRev.id, cRev.revision_number, nowIso],
        );
        if (!wasPublished) {
          if (comment.parent_comment_id) {
            await client.query(
              `UPDATE app.content_comments SET replies_count = replies_count + 1, updated_at = $2::timestamptz WHERE id = $1::uuid`,
              [comment.parent_comment_id, nowIso],
            );
          }
          if (comment.target_type === "post") {
            await client.query(
              `UPDATE app.posts SET comments_count = comments_count + 1, updated_at = $2::timestamptz WHERE id = $1::uuid`,
              [comment.target_id, nowIso],
            );
          } else if (comment.target_type === "blog_entry") {
            await client.query(
              `UPDATE app.blogs SET comments_count = comments_count + 1, updated_at = $2::timestamptz WHERE id = $1::uuid`,
              [comment.target_id, nowIso],
            );
          } else if (comment.target_type === "bulletin") {
            await client.query(
              `UPDATE app.bulletins SET replies_count = replies_count + 1, updated_at = $2::timestamptz WHERE id = $1::uuid`,
              [comment.target_id, nowIso],
            );
          }
        }
      } else if (
        targetState === "rejected" ||
        targetState === "quarantined" ||
        targetState === "removed"
      ) {
        await client.query(
          `UPDATE app.content_comment_revisions SET status = $2, updated_at = $3::timestamptz WHERE id = $1::uuid`,
          [cRev.id, targetState === "rejected" ? "rejected" : "quarantined", nowIso],
        );
        if (
          comment.published_revision_id === cRev.id ||
          Number(comment.published_revision_number) === 0
        ) {
          const wasPublished = comment.status === "published";
          await client.query(
            `UPDATE app.content_comments SET status = $2, updated_at = $3::timestamptz WHERE id = $1::uuid`,
            [comment.id, targetState, nowIso],
          );
          if (wasPublished) {
            if (comment.parent_comment_id) {
              await client.query(
                `UPDATE app.content_comments SET replies_count = GREATEST(0, replies_count - 1), updated_at = $2::timestamptz WHERE id = $1::uuid`,
                [comment.parent_comment_id, nowIso],
              );
            }
            if (comment.target_type === "post") {
              await client.query(
                `UPDATE app.posts SET comments_count = GREATEST(0, comments_count - 1), updated_at = $2::timestamptz WHERE id = $1::uuid`,
                [comment.target_id, nowIso],
              );
            } else if (comment.target_type === "blog_entry") {
              await client.query(
                `UPDATE app.blogs SET comments_count = GREATEST(0, comments_count - 1), updated_at = $2::timestamptz WHERE id = $1::uuid`,
                [comment.target_id, nowIso],
              );
            } else if (comment.target_type === "bulletin") {
              await client.query(
                `UPDATE app.bulletins SET replies_count = GREATEST(0, replies_count - 1), updated_at = $2::timestamptz WHERE id = $1::uuid`,
                [comment.target_id, nowIso],
              );
            }
          }
          await client.query(
            `DELETE FROM app.notifications WHERE target_type = 'comment' AND target_id = $1::uuid`,
            [comment.id],
          );
        }
      }
      return;
    }

    // 3. Blog revisions (never auto-publish future scheduled blogs!)
    const bRev = (
      await client.query<{
        id: string;
        blog_id: string;
        author_user_id: string;
        revision_number: number;
        title: string;
        category_id: string;
        excerpt: string;
        sanitized_html: string;
        plain_text: string;
        content_sha256: string;
        simhash64: string;
        mood_text: string | null;
        cover_media_id: string | null;
        visibility: string;
        comment_policy: string;
        hashtags_json: string[];
        inline_media_ids_json: string[];
        status: string;
      }>(
        `SELECT id, blog_id, author_user_id, revision_number, title, category_id, excerpt, sanitized_html,
                plain_text, content_sha256, simhash64, mood_text, cover_media_id, visibility, comment_policy,
                hashtags_json, inline_media_ids_json, status
         FROM app.blog_revisions WHERE moderation_item_id = $1::uuid ORDER BY revision_number DESC LIMIT 1 FOR UPDATE`,
        [moderationItemId],
      )
    ).rows[0];
    if (bRev) {
      const blog = (
        await client.query<{
          status: string;
          schedule_status: string;
          scheduled_publish_at: Date | null;
          published_revision_id: string | null;
          published_revision_number: number;
        }>(
          `SELECT status, schedule_status, scheduled_publish_at, published_revision_id, published_revision_number
           FROM app.blogs WHERE id = $1::uuid FOR UPDATE`,
          [bRev.blog_id],
        )
      ).rows[0];
      if (!blog) return;

      const isFutureScheduled =
        blog.schedule_status === "scheduled" &&
        blog.scheduled_publish_at &&
        new Date(blog.scheduled_publish_at).getTime() > now.getTime();

      if (targetState === "approved" && !isFutureScheduled) {
        if (
          TERMINAL_OR_RESTRICTED.has(blog.status) ||
          (bRev.status !== "pending_moderation" && bRev.status !== "scheduled") ||
          bRev.revision_number <= Number(blog.published_revision_number)
        ) {
          return;
        }
        const inlineIds = Array.isArray(bRev.inline_media_ids_json)
          ? bRev.inline_media_ids_json
          : [];
        const allMedia = [...(bRev.cover_media_id ? [bRev.cover_media_id] : []), ...inlineIds];
        if (!(await checkAuthorAndMedia(bRev.author_user_id, allMedia))) {
          await client.query(
            `UPDATE app.blog_revisions SET status = 'rejected', updated_at = $2::timestamptz WHERE id = $1::uuid`,
            [bRev.id, nowIso],
          );
          return;
        }
        await client.query(
          `UPDATE app.blog_revisions SET status = 'superseded', updated_at = $2::timestamptz
           WHERE blog_id = $1::uuid AND status = 'approved_published'`,
          [bRev.blog_id, nowIso],
        );
        await client.query(
          `UPDATE app.blog_revisions SET status = 'approved_published', updated_at = $2::timestamptz WHERE id = $1::uuid`,
          [bRev.id, nowIso],
        );
        await client.query(
          `UPDATE app.blogs
           SET status = 'published', title = $2, category_id = $3::uuid, excerpt = $4,
               sanitized_html = $5, plain_text = $6, content_sha256 = $7, simhash64 = $8,
               mood_text = $9, cover_media_id = $10::uuid, visibility = $11, comment_policy = $12,
               published_revision_id = $13::uuid, published_revision_number = $14,
               published_at = COALESCE(published_at, $15::timestamptz),
               edited_at = CASE WHEN published_revision_number > 0 THEN $15::timestamptz ELSE edited_at END,
               quality_state = 'pending', updated_at = $15::timestamptz
           WHERE id = $1::uuid`,
          [
            bRev.blog_id,
            bRev.title,
            bRev.category_id,
            bRev.excerpt,
            bRev.sanitized_html,
            bRev.plain_text,
            bRev.content_sha256,
            bRev.simhash64,
            bRev.mood_text,
            bRev.cover_media_id,
            bRev.visibility,
            bRev.comment_policy,
            bRev.id,
            bRev.revision_number,
            nowIso,
          ],
        );
        await client.query(`DELETE FROM app.blog_media WHERE blog_id = $1::uuid`, [bRev.blog_id]);
        if (bRev.cover_media_id) {
          await client.query(
            `INSERT INTO app.blog_media (blog_id, media_object_id, role, created_at)
             VALUES ($1::uuid, $2::uuid, 'cover', $3::timestamptz) ON CONFLICT DO NOTHING`,
            [bRev.blog_id, bRev.cover_media_id, nowIso],
          );
        }
        for (const mId of inlineIds) {
          await client.query(
            `INSERT INTO app.blog_media (blog_id, media_object_id, role, created_at)
             VALUES ($1::uuid, $2::uuid, 'inline', $3::timestamptz) ON CONFLICT DO NOTHING`,
            [bRev.blog_id, mId, nowIso],
          );
        }
        const adult = await isAuthorAdult(bRev.author_user_id);
        await syncHashtags(
          "blog_entry",
          bRev.blog_id,
          Array.isArray(bRev.hashtags_json) ? bRev.hashtags_json : [],
          bRev.visibility === "public" && adult,
        );
      } else if (
        targetState === "rejected" ||
        targetState === "quarantined" ||
        targetState === "removed"
      ) {
        await client.query(
          `UPDATE app.blog_revisions SET status = $2, updated_at = $3::timestamptz WHERE id = $1::uuid`,
          [bRev.id, targetState === "rejected" ? "rejected" : "quarantined", nowIso],
        );
        if (
          blog.published_revision_id === bRev.id ||
          Number(blog.published_revision_number) === 0
        ) {
          await client.query(
            `UPDATE app.blogs
             SET status = $2,
                 quality_state = CASE WHEN $2 = 'quarantined' THEN 'quarantined_safety' WHEN $2 = 'removed' THEN 'removed' ELSE 'rejected_spam' END,
                 updated_at = $3::timestamptz
             WHERE id = $1::uuid`,
            [bRev.blog_id, targetState, nowIso],
          );
          await client.query(`DELETE FROM app.blog_featured_entries WHERE blog_id = $1::uuid`, [
            bRev.blog_id,
          ]);
          await client.query(`DELETE FROM app.blog_ranking_snapshots WHERE blog_id = $1::uuid`, [
            bRev.blog_id,
          ]);
          await syncHashtags("blog_entry", bRev.blog_id, [], false);
          await client.query(
            `DELETE FROM app.notifications WHERE target_type = 'blog_entry' AND target_id = $1::uuid`,
            [bRev.blog_id],
          );
        }
      }
      return;
    }

    // 4. Bulletin revisions
    const bulRev = (
      await client.query<{
        id: string;
        bulletin_id: string;
        author_user_id: string;
        revision_number: number;
        subject: string;
        body_text: string;
        visibility: string;
        media_id: string | null;
        media_ids_json: string[];
        status: string;
      }>(
        `SELECT id, bulletin_id, author_user_id, revision_number, subject, body_text, visibility,
                media_id, media_ids_json, status
         FROM app.bulletin_revisions WHERE moderation_item_id = $1::uuid ORDER BY revision_number DESC LIMIT 1 FOR UPDATE`,
        [moderationItemId],
      )
    ).rows[0];
    if (bulRev) {
      const bul = (
        await client.query<{
          status: string;
          published_revision_id: string | null;
          published_revision_number: number;
        }>(
          `SELECT status, published_revision_id, published_revision_number FROM app.bulletins WHERE id = $1::uuid FOR UPDATE`,
          [bulRev.bulletin_id],
        )
      ).rows[0];
      if (!bul) return;

      if (targetState === "approved") {
        if (
          TERMINAL_OR_RESTRICTED.has(bul.status) ||
          bulRev.status !== "pending_moderation" ||
          bulRev.revision_number <= Number(bul.published_revision_number)
        ) {
          return;
        }
        const mediaIds =
          Array.isArray(bulRev.media_ids_json) && bulRev.media_ids_json.length > 0
            ? bulRev.media_ids_json
            : bulRev.media_id
              ? [bulRev.media_id]
              : [];
        if (!(await checkAuthorAndMedia(bulRev.author_user_id, mediaIds))) {
          await client.query(
            `UPDATE app.bulletin_revisions SET status = 'rejected', updated_at = $2::timestamptz WHERE id = $1::uuid`,
            [bulRev.id, nowIso],
          );
          return;
        }
        await client.query(
          `UPDATE app.bulletin_revisions SET status = 'superseded', updated_at = $2::timestamptz
           WHERE bulletin_id = $1::uuid AND status = 'approved_published'`,
          [bulRev.bulletin_id, nowIso],
        );
        await client.query(
          `UPDATE app.bulletin_revisions SET status = 'approved_published', updated_at = $2::timestamptz WHERE id = $1::uuid`,
          [bulRev.id, nowIso],
        );
        await client.query(
          `UPDATE app.bulletins
           SET status = 'published', subject = $2, body_text = $3, visibility = $4,
               published_revision_id = $5::uuid, published_revision_number = $6,
               published_at = COALESCE(published_at, $7::timestamptz),
               edited_at = CASE WHEN published_revision_number > 0 THEN $7::timestamptz ELSE edited_at END,
               updated_at = $7::timestamptz
           WHERE id = $1::uuid`,
          [
            bulRev.bulletin_id,
            bulRev.subject,
            bulRev.body_text,
            bulRev.visibility,
            bulRev.id,
            bulRev.revision_number,
            nowIso,
          ],
        );
        await client.query(`DELETE FROM app.bulletin_media WHERE bulletin_id = $1::uuid`, [
          bulRev.bulletin_id,
        ]);
        for (const mId of mediaIds) {
          await client.query(
            `INSERT INTO app.bulletin_media (bulletin_id, media_object_id, created_at)
             VALUES ($1::uuid, $2::uuid, $3::timestamptz) ON CONFLICT DO NOTHING`,
            [bulRev.bulletin_id, mId, nowIso],
          );
        }
      } else if (
        targetState === "rejected" ||
        targetState === "quarantined" ||
        targetState === "removed"
      ) {
        await client.query(
          `UPDATE app.bulletin_revisions SET status = $2, updated_at = $3::timestamptz WHERE id = $1::uuid`,
          [bulRev.id, targetState === "rejected" ? "rejected" : "quarantined", nowIso],
        );
        if (
          bul.published_revision_id === bulRev.id ||
          Number(bul.published_revision_number) === 0
        ) {
          await client.query(
            `UPDATE app.bulletins SET status = $2, updated_at = $3::timestamptz WHERE id = $1::uuid`,
            [bulRev.bulletin_id, targetState, nowIso],
          );
          await client.query(
            `DELETE FROM app.notifications WHERE target_type = 'bulletin' AND target_id = $1::uuid`,
            [bulRev.bulletin_id],
          );
        }
      }
      return;
    }

    // 5. Phase 7 Forum topic revisions
    const ftRev = (
      await client.query<{
        id: string;
        topic_id: string;
        author_user_id: string;
        revision_number: number;
        title: string;
        content_format: string;
        sanitized_html: string;
        plain_text: string;
        media_ids_json: string[];
        content_sha256: string;
        status: string;
      }>(
        `SELECT id, topic_id, author_user_id, revision_number, title, content_format,
                sanitized_html, plain_text, media_ids_json, content_sha256, status
         FROM app.forum_topic_revisions WHERE moderation_item_id = $1::uuid ORDER BY revision_number DESC LIMIT 1 FOR UPDATE`,
        [moderationItemId],
      )
    ).rows[0];
    if (ftRev) {
      const topic = (
        await client.query<{
          forum_id: string;
          status: string;
          has_poll: boolean;
          published_revision_id: string | null;
          published_revision_number: number;
        }>(
          `SELECT forum_id, status, has_poll, published_revision_id, published_revision_number
           FROM app.forum_topics WHERE id = $1::uuid FOR UPDATE`,
          [ftRev.topic_id],
        )
      ).rows[0];
      if (!topic) return;

      if (targetState === "approved") {
        if (
          TERMINAL_OR_RESTRICTED.has(topic.status) ||
          ftRev.status !== "pending_moderation" ||
          ftRev.revision_number <= Number(topic.published_revision_number)
        ) {
          return;
        }
        const mediaIds = Array.isArray(ftRev.media_ids_json) ? ftRev.media_ids_json : [];
        if (!(await checkAuthorAndMedia(ftRev.author_user_id, mediaIds))) {
          await client.query(
            `UPDATE app.forum_topic_revisions SET status = 'rejected', updated_at = $2::timestamptz WHERE id = $1::uuid`,
            [ftRev.id, nowIso],
          );
          if (Number(topic.published_revision_number) === 0) {
            await client.query(
              `UPDATE app.forum_topics SET status = 'rejected', updated_at = $2::timestamptz WHERE id = $1::uuid`,
              [ftRev.topic_id, nowIso],
            );
            if (topic.has_poll) {
              await client.query(
                `UPDATE app.forum_polls SET status = 'rejected', updated_at = $2::timestamptz WHERE topic_id = $1::uuid`,
                [ftRev.topic_id, nowIso],
              );
            }
          }
          return;
        }
        await client.query(
          `UPDATE app.forum_topic_revisions SET status = 'superseded', updated_at = $2::timestamptz
           WHERE topic_id = $1::uuid AND status = 'approved_published'`,
          [ftRev.topic_id, nowIso],
        );
        await client.query(
          `UPDATE app.forum_topic_revisions SET status = 'approved_published', updated_at = $2::timestamptz WHERE id = $1::uuid`,
          [ftRev.id, nowIso],
        );
        const wasNeverPublished = Number(topic.published_revision_number) === 0;
        await client.query(
          `UPDATE app.forum_topics
           SET status = 'published', title = $2, content_format = $3,
               sanitized_html = $4, plain_text = $5, content_sha256 = $6,
               published_revision_id = $7::uuid, published_revision_number = $8,
               edit_count = CASE WHEN published_revision_number > 0 THEN edit_count + 1 ELSE edit_count END,
               published_at = COALESCE(published_at, $9::timestamptz),
               last_activity_at = CASE WHEN published_revision_number = 0 THEN $9::timestamptz ELSE last_activity_at END,
               edited_at = CASE WHEN published_revision_number > 0 THEN $9::timestamptz ELSE edited_at END,
               updated_at = $9::timestamptz
           WHERE id = $1::uuid`,
          [
            ftRev.topic_id,
            ftRev.title,
            ftRev.content_format,
            ftRev.sanitized_html,
            ftRev.plain_text,
            ftRev.content_sha256,
            ftRev.id,
            ftRev.revision_number,
            nowIso,
          ],
        );
        if (topic.has_poll) {
          await client.query(
            `UPDATE app.forum_polls
             SET status = 'active', updated_at = $2::timestamptz
             WHERE topic_id = $1::uuid AND status = 'pending_moderation'`,
            [ftRev.topic_id, nowIso],
          );
        }
        await client.query(`DELETE FROM app.forum_topic_media WHERE topic_id = $1::uuid`, [
          ftRev.topic_id,
        ]);
        for (let idx = 0; idx < mediaIds.length; idx += 1) {
          await client.query(
            `INSERT INTO app.forum_topic_media (topic_id, media_object_id, sort_order, created_at)
             VALUES ($1::uuid, $2::uuid, $3, $4::timestamptz) ON CONFLICT DO NOTHING`,
            [ftRev.topic_id, mediaIds[idx], idx, nowIso],
          );
        }
        if (wasNeverPublished) {
          await client.query(
            `UPDATE app.forums
             SET topics_count = topics_count + 1, last_topic_id = $2::uuid,
                 last_activity_at = $3::timestamptz, last_activity_user_id = $4::uuid,
                 updated_at = $3::timestamptz
             WHERE id = $1::uuid`,
            [topic.forum_id, ftRev.topic_id, nowIso, ftRev.author_user_id],
          );
        }
      } else if (
        targetState === "rejected" ||
        targetState === "quarantined" ||
        targetState === "removed"
      ) {
        await client.query(
          `UPDATE app.forum_topic_revisions SET status = $2, updated_at = $3::timestamptz WHERE id = $1::uuid`,
          [ftRev.id, targetState === "rejected" ? "rejected" : "quarantined", nowIso],
        );
        if (
          topic.published_revision_id === ftRev.id ||
          Number(topic.published_revision_number) === 0
        ) {
          await client.query(
            `UPDATE app.forum_topics SET status = $2, updated_at = $3::timestamptz WHERE id = $1::uuid`,
            [ftRev.topic_id, targetState, nowIso],
          );
          if (topic.has_poll) {
            await client.query(
              `UPDATE app.forum_polls SET status = $2, updated_at = $3::timestamptz WHERE topic_id = $1::uuid`,
              [ftRev.topic_id, targetState, nowIso],
            );
          }
          await client.query(
            `DELETE FROM app.notifications WHERE target_type = 'forum_topic' AND target_id = $1::uuid`,
            [ftRev.topic_id],
          );
        }
      }
      return;
    }

    // 6. Phase 7 Forum reply revisions (re-checks topic lock/archive/status under FOR UPDATE)
    const frRev = (
      await client.query<{
        id: string;
        reply_id: string;
        author_user_id: string;
        revision_number: number;
        content_format: string;
        sanitized_html: string;
        plain_text: string;
        media_ids_json: string[];
        content_sha256: string;
        status: string;
      }>(
        `SELECT id, reply_id, author_user_id, revision_number, content_format,
                sanitized_html, plain_text, media_ids_json, content_sha256, status
         FROM app.forum_reply_revisions WHERE moderation_item_id = $1::uuid ORDER BY revision_number DESC LIMIT 1 FOR UPDATE`,
        [moderationItemId],
      )
    ).rows[0];
    if (frRev) {
      const reply = (
        await client.query<{
          topic_id: string;
          status: string;
          published_revision_id: string | null;
          published_revision_number: number;
        }>(
          `SELECT topic_id, status, published_revision_id, published_revision_number
           FROM app.forum_replies WHERE id = $1::uuid FOR UPDATE`,
          [frRev.reply_id],
        )
      ).rows[0];
      if (!reply) return;

      const parentTopic = (
        await client.query<{
          forum_id: string;
          status: string;
          is_locked: boolean;
          is_archived: boolean;
        }>(
          `SELECT forum_id, status, is_locked, is_archived FROM app.forum_topics WHERE id = $1::uuid FOR UPDATE`,
          [reply.topic_id],
        )
      ).rows[0];
      if (!parentTopic) return;

      if (targetState === "approved") {
        if (
          TERMINAL_OR_RESTRICTED.has(reply.status) ||
          frRev.status !== "pending_moderation" ||
          frRev.revision_number <= Number(reply.published_revision_number) ||
          parentTopic.status !== "published" ||
          parentTopic.is_locked ||
          parentTopic.is_archived
        ) {
          return;
        }
        const mediaIds = Array.isArray(frRev.media_ids_json) ? frRev.media_ids_json : [];
        if (!(await checkAuthorAndMedia(frRev.author_user_id, mediaIds))) {
          await client.query(
            `UPDATE app.forum_reply_revisions SET status = 'rejected', updated_at = $2::timestamptz WHERE id = $1::uuid`,
            [frRev.id, nowIso],
          );
          if (Number(reply.published_revision_number) === 0) {
            await client.query(
              `UPDATE app.forum_replies SET status = 'rejected', updated_at = $2::timestamptz WHERE id = $1::uuid`,
              [frRev.reply_id, nowIso],
            );
          }
          return;
        }
        await client.query(
          `UPDATE app.forum_reply_revisions SET status = 'superseded', updated_at = $2::timestamptz
           WHERE reply_id = $1::uuid AND status = 'approved_published'`,
          [frRev.reply_id, nowIso],
        );
        await client.query(
          `UPDATE app.forum_reply_revisions SET status = 'approved_published', updated_at = $2::timestamptz WHERE id = $1::uuid`,
          [frRev.id, nowIso],
        );
        const wasNeverPublished = Number(reply.published_revision_number) === 0;
        await client.query(
          `UPDATE app.forum_replies
           SET status = 'published', content_format = $2,
               sanitized_html = $3, plain_text = $4, content_sha256 = $5,
               published_revision_id = $6::uuid, published_revision_number = $7,
               edit_count = CASE WHEN published_revision_number > 0 THEN edit_count + 1 ELSE edit_count END,
               published_at = COALESCE(published_at, $8::timestamptz),
               edited_at = CASE WHEN published_revision_number > 0 THEN $8::timestamptz ELSE edited_at END,
               updated_at = $8::timestamptz
           WHERE id = $1::uuid`,
          [
            frRev.reply_id,
            frRev.content_format,
            frRev.sanitized_html,
            frRev.plain_text,
            frRev.content_sha256,
            frRev.id,
            frRev.revision_number,
            nowIso,
          ],
        );
        await client.query(`DELETE FROM app.forum_reply_media WHERE reply_id = $1::uuid`, [
          frRev.reply_id,
        ]);
        for (let idx = 0; idx < mediaIds.length; idx += 1) {
          await client.query(
            `INSERT INTO app.forum_reply_media (reply_id, media_object_id, sort_order, created_at)
             VALUES ($1::uuid, $2::uuid, $3, $4::timestamptz) ON CONFLICT DO NOTHING`,
            [frRev.reply_id, mediaIds[idx], idx, nowIso],
          );
        }
        if (wasNeverPublished) {
          await client.query(
            `UPDATE app.forum_topics
             SET replies_count = replies_count + 1, last_reply_id = $2::uuid,
                 last_activity_at = $3::timestamptz, last_activity_user_id = $4::uuid,
                 updated_at = $3::timestamptz
             WHERE id = $1::uuid`,
            [reply.topic_id, frRev.reply_id, nowIso, frRev.author_user_id],
          );
          await client.query(
            `UPDATE app.forums
             SET replies_count = replies_count + 1, last_topic_id = $2::uuid, last_reply_id = $3::uuid,
                 last_activity_at = $4::timestamptz, last_activity_user_id = $5::uuid,
                 updated_at = $4::timestamptz
             WHERE id = $1::uuid`,
            [parentTopic.forum_id, reply.topic_id, frRev.reply_id, nowIso, frRev.author_user_id],
          );
        }
      } else if (
        targetState === "rejected" ||
        targetState === "quarantined" ||
        targetState === "removed"
      ) {
        await client.query(
          `UPDATE app.forum_reply_revisions SET status = $2, updated_at = $3::timestamptz WHERE id = $1::uuid`,
          [frRev.id, targetState === "rejected" ? "rejected" : "quarantined", nowIso],
        );
        if (
          reply.published_revision_id === frRev.id ||
          Number(reply.published_revision_number) === 0
        ) {
          await client.query(
            `UPDATE app.forum_replies SET status = $2, updated_at = $3::timestamptz WHERE id = $1::uuid`,
            [frRev.reply_id, targetState, nowIso],
          );
          await client.query(
            `DELETE FROM app.notifications WHERE target_type = 'forum_reply' AND target_id = $1::uuid`,
            [frRev.reply_id],
          );
        }
      }
      return;
    }

    // 7. Phase 7 Forum signature revisions (PK on forum_signatures is user_id)
    const fsRev = (
      await client.query<{
        id: string;
        user_id: string;
        revision_number: number;
        sanitized_html: string;
        plain_text: string;
        media_id: string | null;
        status: string;
      }>(
        `SELECT id, user_id, revision_number, sanitized_html, plain_text, media_id, status
         FROM app.forum_signature_revisions WHERE moderation_item_id = $1::uuid ORDER BY revision_number DESC LIMIT 1 FOR UPDATE`,
        [moderationItemId],
      )
    ).rows[0];
    if (fsRev) {
      const sig = (
        await client.query<{
          status: string;
          published_revision_id: string | null;
          published_revision_number: number;
        }>(
          `SELECT status, published_revision_id, published_revision_number
           FROM app.forum_signatures WHERE user_id = $1::uuid FOR UPDATE`,
          [fsRev.user_id],
        )
      ).rows[0];
      if (!sig) return;

      if (targetState === "approved") {
        if (
          TERMINAL_OR_RESTRICTED.has(sig.status) ||
          fsRev.status !== "pending_moderation" ||
          fsRev.revision_number <= Number(sig.published_revision_number)
        ) {
          return;
        }
        const mediaIds = fsRev.media_id ? [fsRev.media_id] : [];
        if (!(await checkAuthorAndMedia(fsRev.user_id, mediaIds))) {
          await client.query(
            `UPDATE app.forum_signature_revisions SET status = 'rejected', updated_at = $2::timestamptz WHERE id = $1::uuid`,
            [fsRev.id, nowIso],
          );
          if (Number(sig.published_revision_number) === 0) {
            await client.query(
              `UPDATE app.forum_signatures SET status = 'rejected', updated_at = $2::timestamptz WHERE user_id = $1::uuid`,
              [fsRev.user_id, nowIso],
            );
          }
          return;
        }
        await client.query(
          `UPDATE app.forum_signature_revisions SET status = 'superseded', updated_at = $2::timestamptz
           WHERE user_id = $1::uuid AND status = 'approved_published'`,
          [fsRev.user_id, nowIso],
        );
        await client.query(
          `UPDATE app.forum_signature_revisions SET status = 'approved_published', updated_at = $2::timestamptz WHERE id = $1::uuid`,
          [fsRev.id, nowIso],
        );
        await client.query(
          `UPDATE app.forum_signatures
           SET status = 'published', sanitized_html = $2, plain_text = $3,
               media_id = $4::uuid, published_revision_id = $5::uuid,
               published_revision_number = $6,
               published_at = COALESCE(published_at, $7::timestamptz),
               updated_at = $7::timestamptz
           WHERE user_id = $1::uuid`,
          [
            fsRev.user_id,
            fsRev.sanitized_html,
            fsRev.plain_text,
            fsRev.media_id,
            fsRev.id,
            fsRev.revision_number,
            nowIso,
          ],
        );
        await client.query(`DELETE FROM app.forum_signature_media WHERE user_id = $1::uuid`, [
          fsRev.user_id,
        ]);
        if (fsRev.media_id) {
          await client.query(
            `INSERT INTO app.forum_signature_media (user_id, media_object_id, created_at)
             VALUES ($1::uuid, $2::uuid, $3::timestamptz) ON CONFLICT DO NOTHING`,
            [fsRev.user_id, fsRev.media_id, nowIso],
          );
        }
      } else if (
        targetState === "rejected" ||
        targetState === "quarantined" ||
        targetState === "removed"
      ) {
        await client.query(
          `UPDATE app.forum_signature_revisions SET status = $2, updated_at = $3::timestamptz WHERE id = $1::uuid`,
          [fsRev.id, targetState === "rejected" ? "rejected" : "quarantined", nowIso],
        );
        if (sig.published_revision_id === fsRev.id || Number(sig.published_revision_number) === 0) {
          await client.query(
            `UPDATE app.forum_signatures SET status = $2, updated_at = $3::timestamptz WHERE user_id = $1::uuid`,
            [fsRev.user_id, targetState, nowIso],
          );
        }
      }
    }
  }

  /**
   * Phase 8: Atomically promotes or suppresses linked Messages, Conversation Subjects,
   * Community Revisions, Community Announcements, and Join Notes inside the commit TX.
   *
   * Least-privilege note: runs under `retro_worker_runtime` which has ZERO privileges on
   * `app.message_bodies` or `app.message_drafts`; blind-index search tokens are computed
   * from the moderated `originalText` snapshot on `app.moderation_item_revisions`.
   */
  private async applyPhase8MessagingAndCommunityOutcome(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    client: any,
    moderationItemId: string,
    originalText: string | null,
    targetState: string,
    now: Date,
  ): Promise<void> {
    const nowIso = now.toISOString();
    const mapMsgStatus = (s: string) =>
      s === "approved" || s === "rejected" || s === "quarantined" || s === "removed"
        ? s
        : "pending_moderation";

    // 1. Linked message
    const msgRes = await client.query(
      `SELECT id, conversation_id, seq, sender_user_id, status
       FROM app.messages
       WHERE moderation_item_id = $1::uuid
       FOR UPDATE`,
      [moderationItemId],
    );
    if (msgRes.rows.length > 0) {
      const msg = msgRes.rows[0] as {
        id: string;
        conversation_id: string;
        seq: number;
        sender_user_id: string;
        status: string;
      };
      const nextStatus = mapMsgStatus(targetState);
      const wasApproved = msg.status === "approved";

      if (nextStatus === "approved") {
        // Verify no attachment is rejected/quarantined/removed
        const attRes = await client.query(
          `SELECT mi.lifecycle_state
           FROM app.message_attachments ma
           INNER JOIN app.media_objects mo ON mo.id = ma.media_object_id
           LEFT JOIN app.moderation_items mi ON mi.id = mo.moderation_item_id
           WHERE ma.message_id = $1::uuid`,
          [msg.id],
        );
        const hasBadAtt = (attRes.rows as Array<{ lifecycle_state: string | null }>).some(
          (r) =>
            r.lifecycle_state === "rejected" ||
            r.lifecycle_state === "quarantined" ||
            r.lifecycle_state === "removed",
        );

        if (hasBadAtt) {
          await client.query(
            `UPDATE app.messages SET status = 'rejected', updated_at = $2::timestamptz WHERE id = $1::uuid`,
            [msg.id, nowIso],
          );
          await client.query(`DELETE FROM app.message_search_tokens WHERE message_id = $1::uuid`, [
            msg.id,
          ]);
          await client.query(
            `INSERT INTO app.realtime_outbox_events (id, event_type, target_room, payload_json, created_at)
             VALUES ($1::uuid, 'message.moderation_status', $2, $3::jsonb, $4::timestamptz)`,
            [
              randomUUID(),
              `user:${msg.sender_user_id}`,
              JSON.stringify({
                conversationId: msg.conversation_id,
                messageId: msg.id,
                seq: msg.seq,
                status: "rejected",
              }),
              nowIso,
            ],
          );
          return;
        }

        await client.query(
          `UPDATE app.messages
           SET status = 'approved',
               approved_at = COALESCE(approved_at, $2::timestamptz),
               updated_at = $2::timestamptz
           WHERE id = $1::uuid`,
          [msg.id, nowIso],
        );
        await client.query(
          `UPDATE app.conversations
           SET last_approved_message_at = $2::timestamptz, updated_at = $2::timestamptz
           WHERE id = $1::uuid`,
          [msg.conversation_id, nowIso],
        );

        await client.query(`DELETE FROM app.message_search_tokens WHERE message_id = $1::uuid`, [
          msg.id,
        ]);
        const hmacSecret = this.config.messaging.searchHmacSecret;
        if (originalText && hmacSecret.length >= 32) {
          const tokens = computeMessageSearchTokens(msg.conversation_id, originalText, hmacSecret);
          for (const tokenHmac of tokens) {
            await client.query(
              `INSERT INTO app.message_search_tokens (conversation_id, message_id, token_hmac)
               VALUES ($1::uuid, $2::uuid, $3) ON CONFLICT DO NOTHING`,
              [msg.conversation_id, msg.id, tokenHmac],
            );
          }
        }

        await client.query(
          `INSERT INTO app.realtime_outbox_events (id, event_type, target_room, payload_json, created_at)
           VALUES
             ($1::uuid, 'message.approved', $2, $3::jsonb, $4::timestamptz),
             ($5::uuid, 'message.moderation_status', $6, $7::jsonb, $4::timestamptz)`,
          [
            randomUUID(),
            `conv:${msg.conversation_id}`,
            JSON.stringify({
              conversationId: msg.conversation_id,
              messageId: msg.id,
              seq: msg.seq,
              senderUserId: msg.sender_user_id,
              approvedAt: nowIso,
            }),
            nowIso,
            randomUUID(),
            `user:${msg.sender_user_id}`,
            JSON.stringify({
              conversationId: msg.conversation_id,
              messageId: msg.id,
              seq: msg.seq,
              status: "approved",
            }),
          ],
        );
      } else {
        await client.query(
          `UPDATE app.messages
           SET status = $2,
               removed_at = CASE WHEN $2 = 'removed' THEN $3::timestamptz ELSE removed_at END,
               updated_at = $3::timestamptz
           WHERE id = $1::uuid`,
          [msg.id, nextStatus, nowIso],
        );
        await client.query(`DELETE FROM app.message_search_tokens WHERE message_id = $1::uuid`, [
          msg.id,
        ]);
        await client.query(
          `INSERT INTO app.realtime_outbox_events (id, event_type, target_room, payload_json, created_at)
           VALUES ($1::uuid, 'message.moderation_status', $2, $3::jsonb, $4::timestamptz)`,
          [
            randomUUID(),
            `user:${msg.sender_user_id}`,
            JSON.stringify({
              conversationId: msg.conversation_id,
              messageId: msg.id,
              seq: msg.seq,
              status: nextStatus,
            }),
            nowIso,
          ],
        );
        if (
          wasApproved &&
          (nextStatus === "rejected" || nextStatus === "quarantined" || nextStatus === "removed")
        ) {
          await client.query(
            `INSERT INTO app.realtime_outbox_events (id, event_type, target_room, payload_json, created_at)
             VALUES ($1::uuid, 'message.removed', $2, $3::jsonb, $4::timestamptz)`,
            [
              randomUUID(),
              `conv:${msg.conversation_id}`,
              JSON.stringify({
                conversationId: msg.conversation_id,
                messageId: msg.id,
                seq: msg.seq,
                status: nextStatus,
              }),
              nowIso,
            ],
          );
        }
      }
      return;
    }

    // 2. Conversation subject / group chat name
    await client.query(
      `UPDATE app.conversations
       SET subject_status = $2, updated_at = $3::timestamptz
       WHERE subject_moderation_item_id = $1::uuid`,
      [moderationItemId, mapMsgStatus(targetState), nowIso],
    );

    // 3. Community revision
    const commRevRes = await client.query(
      `SELECT id, community_id, revision_number, name, description, rules_text, welcome_text,
              theme_config_json, avatar_media_id, banner_media_id
       FROM app.community_revisions
       WHERE moderation_item_id = $1::uuid
       FOR UPDATE`,
      [moderationItemId],
    );
    if (commRevRes.rows.length > 0) {
      const cr = commRevRes.rows[0] as {
        id: string;
        community_id: string;
        revision_number: number;
        name: string;
        description: string;
        rules_text: string;
        welcome_text: string;
        theme_config_json: Record<string, unknown>;
        avatar_media_id: string | null;
        banner_media_id: string | null;
      };
      if (targetState === "approved") {
        await client.query(
          `UPDATE app.community_revisions SET status = 'approved', updated_at = $2::timestamptz WHERE id = $1::uuid`,
          [cr.id, nowIso],
        );
        await client.query(
          `UPDATE app.communities
           SET name = $2,
               description = $3,
               rules_text = $4,
               welcome_text = $5,
               theme_config_json = $6::jsonb,
               avatar_media_id = COALESCE($7::uuid, avatar_media_id),
               banner_media_id = COALESCE($8::uuid, banner_media_id),
               published_revision_number = $9,
               status = 'active',
               updated_at = $10::timestamptz
           WHERE id = $1::uuid AND status IN ('pending_moderation', 'active')`,
          [
            cr.community_id,
            cr.name,
            cr.description,
            cr.rules_text,
            cr.welcome_text,
            JSON.stringify(cr.theme_config_json ?? {}),
            cr.avatar_media_id,
            cr.banner_media_id,
            cr.revision_number,
            nowIso,
          ],
        );
      } else if (
        targetState === "rejected" ||
        targetState === "quarantined" ||
        targetState === "removed"
      ) {
        await client.query(
          `UPDATE app.community_revisions SET status = $2, updated_at = $3::timestamptz WHERE id = $1::uuid`,
          [cr.id, targetState === "rejected" ? "rejected" : "quarantined", nowIso],
        );
        await client.query(
          `UPDATE app.communities
           SET status = $2, updated_at = $3::timestamptz
           WHERE id = $1::uuid AND published_revision_number = 0`,
          [cr.community_id, targetState === "removed" ? "removed" : "quarantined", nowIso],
        );
      }
      return;
    }

    // 4. Community announcement
    if (targetState === "approved") {
      await client.query(
        `UPDATE app.community_announcements
         SET status = 'published', published_at = COALESCE(published_at, $2::timestamptz), updated_at = $2::timestamptz
         WHERE moderation_item_id = $1::uuid`,
        [moderationItemId, nowIso],
      );
    } else if (
      targetState === "rejected" ||
      targetState === "quarantined" ||
      targetState === "removed"
    ) {
      await client.query(
        `UPDATE app.community_announcements
         SET status = $2, updated_at = $3::timestamptz
         WHERE moderation_item_id = $1::uuid`,
        [moderationItemId, targetState, nowIso],
      );
    }

    // 5. Community join note
    if (targetState === "rejected" || targetState === "quarantined" || targetState === "removed") {
      await client.query(
        `UPDATE app.community_join_requests
         SET status = 'declined'
         WHERE moderation_item_id = $1::uuid AND status = 'pending'`,
        [moderationItemId],
      );
    }
  }
}
