import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { ServerConfig } from "@retro-social/config";
import type { DbHandle } from "@retro-social/db/client";
import {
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
}
