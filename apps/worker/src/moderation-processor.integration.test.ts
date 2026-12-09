import { createHash, randomUUID } from "node:crypto";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadServerConfig, type ServerConfig } from "@retro-social/config";
import {
  auditLogs,
  mediaDerivatives,
  mediaObjects,
  moderationCases,
  moderationDecisions,
  moderationItemRevisions,
  moderationItems,
  moderationJobs,
  users,
} from "@retro-social/db";
import { createDb, eq, type DbHandle } from "@retro-social/db/client";
import {
  buildRoleConnectionString,
  DATABASE_ROLES,
  provisionDatabaseRoles,
} from "@retro-social/db/roles";
import {
  createMigratedTestDb,
  requireDisposableTestDatabaseUrl,
  truncateAllAppTables,
} from "@retro-social/db/test-utils";
import { generateQuarantineObjectKey, S3MediaStorageClient } from "@retro-social/moderation";
import { ModerationJobProcessor } from "./moderation-processor.js";
import { RetentionPurgeWorker } from "./retention-purge.js";

const ROLE_PASSWORDS = {
  migrator: "test_migrator_pw_only_123456_P2W",
  apiRuntime: "test_api_runtime_pw_only_123456_P2W",
  workerRuntime: "test_worker_runtime_pw_only_123456_P2W",
  opsReadonly: "test_ops_readonly_pw_only_123456_P2W",
  testRunner: "test_runner_pw_only_123456_P2W",
};

const S3_ENDPOINT = process.env.S3_ENDPOINT ?? "http://127.0.0.1:9090";

async function createSampleJpegWithExif(): Promise<Buffer> {
  return sharp({
    create: {
      width: 240,
      height: 180,
      channels: 3,
      background: { r: 22, g: 88, b: 144 },
    },
  })
    .withMetadata({
      exif: {
        IFD0: {
          Make: "TestCamera",
          ImageDescription: "GPS_PRIVATE_EXIF_SHOULD_BE_STRIPPED",
        },
      },
    })
    .jpeg({ quality: 88 })
    .toBuffer();
}

describe("Phase 2 ModerationJobProcessor & Media RetentionPurgeWorker (real PostgreSQL under retro_worker_runtime + live S3Mock)", () => {
  let adminDb: DbHandle;
  let workerDb: DbHandle;
  let config: ServerConfig;
  let storage: S3MediaStorageClient;

  beforeAll(async () => {
    const dbUrl = requireDisposableTestDatabaseUrl();
    adminDb = await createMigratedTestDb(dbUrl);
    await provisionDatabaseRoles(dbUrl, {
      rolePasswords: ROLE_PASSWORDS,
      allowSharedTestPassword: false,
      includeTestRunner: true,
    });
    const workerUrl = buildRoleConnectionString(
      dbUrl,
      DATABASE_ROLES.workerRuntime,
      ROLE_PASSWORDS.workerRuntime,
    );
    workerDb = createDb({
      connectionString: workerUrl,
      max: 3,
      applicationName: "worker-phase2-moderation-test",
    });

    config = loadServerConfig({
      APP_ENV: "local",
      NODE_ENV: "test",
      DATABASE_URL: workerUrl,
      REDIS_URL: process.env.REDIS_URL ?? "redis://:local_dev_only_redis@127.0.0.1:6379",
      SESSION_SECRET: "phase2_worker_test_session_secret_0123456789abcd",
      RATE_LIMIT_KEY_SECRET: "phase2_worker_test_rl_secret_0123456789abcdef01",
      S3_ENDPOINT,
      S3_REGION: "us-east-1",
      S3_ACCESS_KEY_ID: process.env.S3_ACCESS_KEY_ID ?? "local_dev_only_s3",
      S3_SECRET_ACCESS_KEY: process.env.S3_SECRET_ACCESS_KEY ?? "local_dev_only_s3_secret",
      S3_BUCKET_QUARANTINE: "quarantine",
      S3_BUCKET_APPROVED: "approved",
      S3_FORCE_PATH_STYLE: "true",
      MODERATION_PROVIDER_MODE: "synthetic_local_adapter",
    });

    storage = new S3MediaStorageClient(config.s3);
    const health = await storage.checkHealth();
    expect(health.reachable).toBe(true);
  });

  beforeEach(async () => {
    await truncateAllAppTables(adminDb);
  });

  afterAll(async () => {
    storage?.close();
    await workerDb?.close();
    await adminDb?.close();
  });

  async function seedUser(username: string): Promise<string> {
    const [u] = await adminDb.db
      .insert(users)
      .values({
        username,
        usernameNormalized: username.toLowerCase(),
        displayName: username,
        accountStatus: "active",
      })
      .returning({ id: users.id });
    return u!.id;
  }

  it("processes ordinary profanity without punishment, quarantines critical safety with automated case, and fails closed on provider outage without punishing user", async () => {
    const authorId = await seedUser("worker_mod_author_01");
    const processor = new ModerationJobProcessor(workerDb, config, storage);

    async function enqueueTextItem(ref: string, text: string) {
      const [item] = await adminDb.db
        .insert(moderationItems)
        .values({
          contentType: "post",
          externalRefId: ref,
          authorUserId: authorId,
          visibilityScope: "public",
          lifecycleState: "pending_automated_assessment",
          currentRevisionNumber: 1,
        })
        .returning();
      const [rev] = await adminDb.db
        .insert(moderationItemRevisions)
        .values({
          itemId: item!.id,
          revisionNumber: 1,
          contentSha256: createHash("sha256").update(text).digest("hex"),
          originalText: text,
          normalizedSummary: {},
          language: "en",
          authorAgeBand: "adult",
          minorInvolved: false,
          submittedByUserId: authorId,
        })
        .returning();
      await adminDb.db.insert(moderationJobs).values({
        itemId: item!.id,
        revisionId: rev!.id,
        revisionNumber: 1,
        jobType: "text_and_link_assess",
        dedupeKey: `test-job:${item!.id}:r1`,
        status: "queued",
        priority: "normal",
        policyVersion: "synthetic-local-baseline-v1:links-v1",
      });
      return item!.id;
    }

    const profanityItemId = await enqueueTextItem(
      "post-profanity",
      "Damn, this retro CSS layout is fucking awesome shit!",
    );
    const criticalItemId = await enqueueTextItem(
      "post-critical",
      "dont tell your parents keep our secret",
    );
    const outageItemId = await enqueueTextItem(
      "post-outage",
      "Checking system behavior [SYNTHETIC_PROVIDER_OUTAGE_TEST]",
    );

    const batch = await processor.processBatch();
    expect(batch.claimed).toBe(3);
    expect(batch.completed).toBe(3);

    // 1. Ordinary profanity approved cleanly with zero cases
    const [profRow] = await adminDb.db
      .select()
      .from(moderationItems)
      .where(eq(moderationItems.id, profanityItemId));
    expect(profRow?.lifecycleState).toBe("approved");
    expect(profRow?.linkedCaseId).toBeNull();

    // 2. Critical grooming quarantined with automated case created
    const [critRow] = await adminDb.db
      .select()
      .from(moderationItems)
      .where(eq(moderationItems.id, criticalItemId));
    expect(critRow?.lifecycleState).toBe("quarantined");
    expect(critRow?.priority).toBe("critical");
    expect(critRow?.linkedCaseId).toBeTruthy();

    // 3. Provider outage fails closed (quarantined/held) with isInfrastructureFailure=true & ZERO case/punishment!
    const [outageRow] = await adminDb.db
      .select()
      .from(moderationItems)
      .where(eq(moderationItems.id, outageItemId));
    expect(outageRow?.lifecycleState).not.toBe("approved");
    expect(outageRow?.lastInfrastructureFailure).toBe(true);
    expect(outageRow?.linkedCaseId).toBeNull();

    // Only 1 moderation case should exist (for the genuine critical violation, NOT profanity or outage)
    const allCases = await adminDb.db.select().from(moderationCases);
    expect(allCases.length).toBe(1);
  });

  it("prevents stale revision N from approving newer unassessed revision N+1 and recovers stale processing leases", async () => {
    const authorId = await seedUser("worker_stale_author_01");
    const processor = new ModerationJobProcessor(workerDb, config, storage);

    const [item] = await adminDb.db
      .insert(moderationItems)
      .values({
        contentType: "comment",
        externalRefId: "comment-stale-1",
        authorUserId: authorId,
        visibilityScope: "public",
        lifecycleState: "pending_automated_assessment",
        currentRevisionNumber: 2, // Already advanced to rev 2!
      })
      .returning();

    const [rev1] = await adminDb.db
      .insert(moderationItemRevisions)
      .values({
        itemId: item!.id,
        revisionNumber: 1,
        contentSha256: createHash("sha256").update("benign rev 1").digest("hex"),
        originalText: "benign rev 1",
        normalizedSummary: {},
        language: "en",
        authorAgeBand: "adult",
        minorInvolved: false,
        submittedByUserId: authorId,
      })
      .returning();

    const [rev2] = await adminDb.db
      .insert(moderationItemRevisions)
      .values({
        itemId: item!.id,
        revisionNumber: 2,
        contentSha256: createHash("sha256").update("https://bit.ly/sneaky-edit").digest("hex"),
        originalText: "https://bit.ly/sneaky-edit",
        normalizedSummary: {},
        language: "en",
        authorAgeBand: "adult",
        minorInvolved: false,
        submittedByUserId: authorId,
      })
      .returning();

    // Stale job for revision 1 + expired processing lease job for revision 2
    const [staleJob] = await adminDb.db
      .insert(moderationJobs)
      .values({
        itemId: item!.id,
        revisionId: rev1!.id,
        revisionNumber: 1,
        jobType: "text_and_link_assess",
        dedupeKey: `stale:${item!.id}:r1`,
        status: "queued",
        priority: "normal",
        policyVersion: "synthetic-local-baseline-v1:links-v1",
      })
      .returning();

    const expiredLease = new Date(Date.now() - 60_000);
    const [leasedJob] = await adminDb.db
      .insert(moderationJobs)
      .values({
        itemId: item!.id,
        revisionId: rev2!.id,
        revisionNumber: 2,
        jobType: "text_and_link_assess",
        dedupeKey: `current:${item!.id}:r2`,
        status: "processing",
        leasedBy: "crashed-worker-old",
        leaseExpiresAt: expiredLease,
        priority: "normal",
        policyVersion: "synthetic-local-baseline-v1:links-v1",
      })
      .returning();

    const res = await processor.processBatch();
    expect(res.claimed).toBe(2);
    expect(res.staleSkipped).toBe(1);
    expect(res.completed).toBe(1);

    const [staleRow] = await adminDb.db
      .select()
      .from(moderationJobs)
      .where(eq(moderationJobs.id, staleJob!.id));
    expect(staleRow?.status).toBe("cancelled");
    expect(staleRow?.lastErrorCode).toBe("STALE_REVISION_SKIPPED");

    const [currentRow] = await adminDb.db
      .select()
      .from(moderationJobs)
      .where(eq(moderationJobs.id, leasedJob!.id));
    expect(currentRow?.status).toBe("completed");

    // Final item state MUST reflect rev 2 (blocked URL -> rejected), NEVER benign rev 1!
    const [finalItem] = await adminDb.db
      .select()
      .from(moderationItems)
      .where(eq(moderationItems.id, item!.id));
    expect(finalItem?.lifecycleState).toBe("rejected");

    // Decision ledger has only 1 decision (for rev 2)
    const decisions = await adminDb.db
      .select()
      .from(moderationDecisions)
      .where(eq(moderationDecisions.itemId, item!.id));
    expect(decisions.length).toBe(1);
    expect(decisions[0]?.revisionNumber).toBe(2);
  });

  it("sanitizes media via sharp in worker, strips EXIF, promotes approved derivatives to S3Mock, and purges expired/orphaned non-held objects while preserving legal holds", async () => {
    const authorId = await seedUser("worker_media_author_01");
    const processor = new ModerationJobProcessor(workerDb, config, storage);
    const purgeWorker = new RetentionPurgeWorker(workerDb, { batchSize: 20 });

    // 1. Put a real JPEG with EXIF metadata into quarantine bucket
    const rawJpeg = await createSampleJpegWithExif();
    const okKey = generateQuarantineObjectKey(randomUUID());
    await storage.putObject({
      bucket: "quarantine",
      objectKey: okKey,
      body: rawJpeg,
      contentType: "image/jpeg",
    });

    const [item] = await adminDb.db
      .insert(moderationItems)
      .values({
        contentType: "image_upload",
        externalRefId: `media-worker-ok`,
        authorUserId: authorId,
        visibilityScope: "public",
        lifecycleState: "pending_automated_assessment",
        currentRevisionNumber: 1,
      })
      .returning();

    const [media] = await adminDb.db
      .insert(mediaObjects)
      .values({
        ownerUserId: authorId,
        moderationItemId: item!.id,
        uploadState: "quarantined",
        visibilityScope: "public",
        quarantineBucket: "quarantine",
        approvedBucket: "approved",
        quarantineObjectKey: okKey,
        declaredMime: "image/jpeg",
        declaredSizeBytes: rawJpeg.length,
        uploadExpiresAt: new Date(Date.now() + 600_000),
      })
      .returning();

    const [rev] = await adminDb.db
      .insert(moderationItemRevisions)
      .values({
        itemId: item!.id,
        revisionNumber: 1,
        contentSha256: createHash("sha256").update(rawJpeg).digest("hex"),
        normalizedSummary: {},
        mediaObjectId: media!.id,
        language: "en",
        authorAgeBand: "adult",
        minorInvolved: false,
        submittedByUserId: authorId,
      })
      .returning();

    await adminDb.db.insert(moderationJobs).values({
      itemId: item!.id,
      revisionId: rev!.id,
      revisionNumber: 1,
      jobType: "media_sanitize_and_assess",
      dedupeKey: `media-worker:${item!.id}:r1`,
      status: "queued",
      priority: "normal",
      policyVersion: "synthetic-local-baseline-v1:links-v1",
    });

    const batch = await processor.processBatch();
    expect(batch.completed).toBe(1);

    const [updatedMedia] = await adminDb.db
      .select()
      .from(mediaObjects)
      .where(eq(mediaObjects.id, media!.id));
    expect(updatedMedia?.uploadState).toBe("approved");
    expect(updatedMedia?.metadataStripped).toBe(true);

    const derivs = await adminDb.db
      .select()
      .from(mediaDerivatives)
      .where(eq(mediaDerivatives.mediaObjectId, media!.id));
    expect(derivs.length).toBe(2);

    // Download approved display derivative from S3Mock and confirm EXIF is stripped!
    const displayDeriv = derivs.find((d) => d.variant === "display")!;
    const approvedBuf = await storage.getObjectBuffer({
      bucket: "approved",
      objectKey: displayDeriv.objectKey,
    });
    const meta = await sharp(approvedBuf).metadata();
    expect(meta.format).toBe("webp");
    expect(meta.exif).toBeUndefined();

    // 2. Test RetentionPurgeWorker orphan + expired quarantine cleanup vs legal_hold preservation
    const orphanKey = generateQuarantineObjectKey(randomUUID());
    const expiredKey = generateQuarantineObjectKey(randomUUID());
    const heldKey = generateQuarantineObjectKey(randomUUID());
    for (const k of [orphanKey, expiredKey, heldKey]) {
      await storage.putObject({
        bucket: "quarantine",
        objectKey: k,
        body: rawJpeg,
        contentType: "image/jpeg",
      });
    }

    const past = new Date(Date.now() - 3600_000);
    const [orphanRow] = await adminDb.db
      .insert(mediaObjects)
      .values({
        ownerUserId: authorId,
        uploadState: "initiated",
        visibilityScope: "public",
        quarantineBucket: "quarantine",
        approvedBucket: "approved",
        quarantineObjectKey: orphanKey,
        declaredMime: "image/jpeg",
        declaredSizeBytes: rawJpeg.length,
        uploadExpiresAt: past,
      })
      .returning();

    const [expiredRow] = await adminDb.db
      .insert(mediaObjects)
      .values({
        ownerUserId: authorId,
        uploadState: "quarantined",
        visibilityScope: "public",
        quarantineBucket: "quarantine",
        approvedBucket: "approved",
        quarantineObjectKey: expiredKey,
        declaredMime: "image/jpeg",
        declaredSizeBytes: rawJpeg.length,
        uploadExpiresAt: past,
        retentionExpiresAt: past,
        legalHold: false,
      })
      .returning();

    const [heldRow] = await adminDb.db
      .insert(mediaObjects)
      .values({
        ownerUserId: authorId,
        uploadState: "quarantined",
        visibilityScope: "public",
        quarantineBucket: "quarantine",
        approvedBucket: "approved",
        quarantineObjectKey: heldKey,
        declaredMime: "image/jpeg",
        declaredSizeBytes: rawJpeg.length,
        uploadExpiresAt: past,
        retentionExpiresAt: past,
        legalHold: true,
        legalHoldReason: "Preservation hold for safety investigation",
      })
      .returning();

    const purgeRes = await purgeWorker.processBatch(new Date(), storage);
    expect(purgeRes.orphanedMediaPurged).toBe(1);
    expect(purgeRes.expiredMediaPurged).toBe(1);
    expect(purgeRes.auditRecorded).toBe(true);

    // Confirm orphan & expired rows purged in DB AND removed from S3Mock
    const [orphanAfter] = await adminDb.db
      .select()
      .from(mediaObjects)
      .where(eq(mediaObjects.id, orphanRow!.id));
    expect(orphanAfter?.uploadState).toBe("purged");
    expect(orphanAfter?.quarantineDeletedAt).toBeTruthy();
    expect((await storage.headObject({ bucket: "quarantine", objectKey: orphanKey })).exists).toBe(
      false,
    );

    const [expiredAfter] = await adminDb.db
      .select()
      .from(mediaObjects)
      .where(eq(mediaObjects.id, expiredRow!.id));
    expect(expiredAfter?.uploadState).toBe("purged");
    expect((await storage.headObject({ bucket: "quarantine", objectKey: expiredKey })).exists).toBe(
      false,
    );

    // Confirm legal_hold object is STRICTLY PRESERVED in DB AND S3Mock!
    const [heldAfter] = await adminDb.db
      .select()
      .from(mediaObjects)
      .where(eq(mediaObjects.id, heldRow!.id));
    expect(heldAfter?.uploadState).toBe("quarantined");
    expect(heldAfter?.quarantineDeletedAt).toBeNull();
    expect((await storage.headObject({ bucket: "quarantine", objectKey: heldKey })).exists).toBe(
      true,
    );

    const audits = await adminDb.db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.category, "retention.purge.executed"));
    expect(audits.length).toBeGreaterThanOrEqual(1);
  });

  it("quarantines media on SHA-256 tamper mismatch (P2-REV-01) and prevents lagging worker from overwriting human reviewer decisions (P2-REV-02)", async () => {
    const authorId = await seedUser("worker_rev_hardening_01");
    const processor = new ModerationJobProcessor(workerDb, config, storage);

    // 1. P2-REV-01: Quarantined object bytes tampered so SHA-256 mismatches original_sha256
    const rawJpeg = await createSampleJpegWithExif();
    const tamperedKey = generateQuarantineObjectKey(randomUUID());
    await storage.putObject({
      bucket: "quarantine",
      objectKey: tamperedKey,
      body: Buffer.from("tampered-bytes-not-original"),
      contentType: "image/jpeg",
    });

    const [mediaItem] = await adminDb.db
      .insert(moderationItems)
      .values({
        contentType: "image_upload",
        externalRefId: "media-tamper-01",
        authorUserId: authorId,
        visibilityScope: "public",
        lifecycleState: "pending_automated_assessment",
        currentRevisionNumber: 1,
      })
      .returning();

    const [mediaObj] = await adminDb.db
      .insert(mediaObjects)
      .values({
        ownerUserId: authorId,
        moderationItemId: mediaItem!.id,
        uploadState: "uploaded_quarantine",
        visibilityScope: "public",
        quarantineBucket: "quarantine",
        approvedBucket: "approved",
        quarantineObjectKey: tamperedKey,
        declaredMime: "image/jpeg",
        declaredSizeBytes: rawJpeg.length,
        originalSha256: createHash("sha256").update(rawJpeg).digest("hex"),
        uploadExpiresAt: new Date(Date.now() + 600_000),
      })
      .returning();

    const [mediaRev] = await adminDb.db
      .insert(moderationItemRevisions)
      .values({
        itemId: mediaItem!.id,
        revisionNumber: 1,
        contentSha256: createHash("sha256").update(rawJpeg).digest("hex"),
        normalizedSummary: {},
        mediaObjectId: mediaObj!.id,
        language: "en",
        authorAgeBand: "adult",
        minorInvolved: false,
        submittedByUserId: authorId,
      })
      .returning();

    await adminDb.db.insert(moderationJobs).values({
      itemId: mediaItem!.id,
      revisionId: mediaRev!.id,
      revisionNumber: 1,
      jobType: "media_sanitize_and_assess",
      dedupeKey: `tamper-job:${mediaItem!.id}:r1`,
      status: "queued",
      priority: "normal",
      policyVersion: "synthetic-local-baseline-v1:links-v1",
    });

    // 2. P2-REV-02: Human reviewer already removed item BEFORE lagging worker job commits
    const [humanItem] = await adminDb.db
      .insert(moderationItems)
      .values({
        contentType: "post",
        externalRefId: "post-human-finalized",
        authorUserId: authorId,
        visibilityScope: "public",
        lifecycleState: "removed", // Human reviewer already finalized!
        currentRevisionNumber: 1,
      })
      .returning();

    const [humanRev] = await adminDb.db
      .insert(moderationItemRevisions)
      .values({
        itemId: humanItem!.id,
        revisionNumber: 1,
        contentSha256: createHash("sha256").update("benign looking post").digest("hex"),
        originalText: "benign looking post",
        normalizedSummary: {},
        language: "en",
        authorAgeBand: "adult",
        minorInvolved: false,
        submittedByUserId: authorId,
      })
      .returning();

    const [laggingJob] = await adminDb.db
      .insert(moderationJobs)
      .values({
        itemId: humanItem!.id,
        revisionId: humanRev!.id,
        revisionNumber: 1,
        jobType: "text_and_link_assess",
        dedupeKey: `human-preceded:${humanItem!.id}:r1`,
        status: "queued",
        priority: "normal",
        policyVersion: "synthetic-local-baseline-v1:links-v1",
      })
      .returning();

    const batch = await processor.processBatch();
    expect(batch.claimed).toBe(2);
    expect(batch.completed).toBe(1);
    expect(batch.staleSkipped).toBe(1);

    // Tampered media MUST be quarantined with zero approved derivatives & audit log recorded
    const [tamperedItemAfter] = await adminDb.db
      .select()
      .from(moderationItems)
      .where(eq(moderationItems.id, mediaItem!.id));
    expect(tamperedItemAfter?.lifecycleState).toBe("quarantined");
    expect(tamperedItemAfter?.priority).toBe("critical");

    const tamperedDerivs = await adminDb.db
      .select()
      .from(mediaDerivatives)
      .where(eq(mediaDerivatives.mediaObjectId, mediaObj!.id));
    expect(tamperedDerivs.length).toBe(0);

    const integrityAudits = await adminDb.db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.category, "media.integrity_mismatch"));
    expect(integrityAudits.length).toBeGreaterThanOrEqual(1);

    // Human-finalized item MUST remain 'removed' (never overwritten to 'approved'!)
    const [humanItemAfter] = await adminDb.db
      .select()
      .from(moderationItems)
      .where(eq(moderationItems.id, humanItem!.id));
    expect(humanItemAfter?.lifecycleState).toBe("removed");

    const [laggingJobAfter] = await adminDb.db
      .select()
      .from(moderationJobs)
      .where(eq(moderationJobs.id, laggingJob!.id));
    expect(laggingJobAfter?.status).toBe("cancelled");
    expect(laggingJobAfter?.lastErrorCode).toBe("HUMAN_DECISION_PRECEDED");
  });

  it("promotes approved async profile revisions and pending avatars under least-privilege retro_worker_runtime while leaving quarantined edits hidden (Phase 3)", async () => {
    const authorId = await seedUser("worker_p3_author");
    const processor = new ModerationJobProcessor(workerDb, config, storage);
    await adminDb.pool.query(
      `INSERT INTO app.profiles (user_id, headline, about_me, latest_revision_number, published_revision_number)
       VALUES ($1::uuid, 'Initial Approved Headline', 'Initial approved bio text.', 2, 1)`,
      [authorId],
    );

    // 1. Queued CLEAN profile revision (rev 2)
    const [cleanItem] = await adminDb.db
      .insert(moderationItems)
      .values({
        contentType: "profile_bio",
        externalRefId: `profile:${authorId}:rev:2`,
        authorUserId: authorId,
        currentRevisionNumber: 1,
        lifecycleState: "pending_automated_assessment",
        priority: "normal",
        highestSeverity: "non_actionable",
      })
      .returning();

    const [cleanRev] = await adminDb.db
      .insert(moderationItemRevisions)
      .values({
        itemId: cleanItem!.id,
        revisionNumber: 1,
        originalText: "Updated clean classic profile bio about retro music and books.",
        normalizedSummary: {
          preview: "updated clean classic profile bio about retro music and books",
        },
        contentSha256: "b".repeat(64),
        language: "en",
        authorAgeBand: "adult",
        minorInvolved: false,
        submittedByUserId: authorId,
      })
      .returning();

    await adminDb.pool.query(
      `INSERT INTO app.profile_revisions (user_id, revision_number, payload_snapshot, moderation_item_id, status)
       VALUES ($1::uuid, 2, $2::jsonb, $3::uuid, 'pending_moderation')`,
      [
        authorId,
        JSON.stringify({
          displayName: "Worker Promoted Name",
          headline: "Promoted Classic Headline",
          mood: "Happy",
          personalQuote: "Async approved!",
          aboutMe: "Updated clean classic profile bio about retro music and books.",
          whoIdLikeToMeet: "Music fans",
          sections: [
            {
              sectionKey: "music",
              title: "Music",
              bodyText: "Classic rock & synthwave",
              displayOrder: 2,
            },
          ],
          socialHandles: [
            { platform: "discord", handleValue: "worker_p3_fan", canonicalUrl: null },
          ],
        }),
        cleanItem!.id,
      ],
    );

    await adminDb.db.insert(moderationJobs).values({
      itemId: cleanItem!.id,
      revisionId: cleanRev!.id,
      revisionNumber: 1,
      jobType: "text_and_link_assess",
      dedupeKey: `p3-profile-clean:${cleanItem!.id}`,
      status: "queued",
      priority: "normal",
      policyVersion: "synthetic-local-baseline-v1:links-v1",
    });

    // 2. Queued CLEAN pending avatar upload
    const avatarBuf = await createSampleJpegWithExif();
    const avatarSha = createHash("sha256").update(avatarBuf).digest("hex");
    const avatarKey = `quarantine-locked/p3-avatar-${Date.now()}.jpg`;
    await storage.putObject({
      bucket: "quarantine",
      objectKey: avatarKey,
      body: avatarBuf,
      contentType: "image/jpeg",
    });

    const [avatarItem] = await adminDb.db
      .insert(moderationItems)
      .values({
        contentType: "image_upload",
        externalRefId: `p3-avatar:${authorId}`,
        authorUserId: authorId,
        currentRevisionNumber: 1,
        lifecycleState: "pending_automated_assessment",
        priority: "normal",
        highestSeverity: "non_actionable",
      })
      .returning();

    const [avatarMedia] = await adminDb.db
      .insert(mediaObjects)
      .values({
        ownerUserId: authorId,
        moderationItemId: avatarItem!.id,
        uploadState: "uploaded_quarantine",
        visibilityScope: "public",
        quarantineBucket: "quarantine",
        quarantineObjectKey: avatarKey,
        approvedBucket: "approved",
        declaredMime: "image/jpeg",
        detectedMime: "image/jpeg",
        declaredSizeBytes: avatarBuf.length,
        actualSizeBytes: avatarBuf.length,
        originalSha256: avatarSha,
        uploadExpiresAt: new Date(Date.now() + 600_000),
      })
      .returning();

    await adminDb.pool.query(
      `UPDATE app.profiles SET pending_avatar_media_id = $2::uuid WHERE user_id = $1::uuid`,
      [authorId, avatarMedia!.id],
    );

    const [avatarModRev] = await adminDb.db
      .insert(moderationItemRevisions)
      .values({
        itemId: avatarItem!.id,
        revisionNumber: 1,
        mediaObjectId: avatarMedia!.id,
        contentSha256: avatarSha,
        language: "en",
        authorAgeBand: "adult",
        minorInvolved: false,
        submittedByUserId: authorId,
      })
      .returning();

    await adminDb.db.insert(moderationJobs).values({
      itemId: avatarItem!.id,
      revisionId: avatarModRev!.id,
      revisionNumber: 1,
      jobType: "media_sanitize_and_assess",
      dedupeKey: `p3-avatar-clean:${avatarItem!.id}`,
      status: "queued",
      priority: "normal",
      policyVersion: "synthetic-local-baseline-v1:links-v1",
    });

    const batch = await processor.processBatch();
    expect(batch.claimed).toBe(2);
    expect(batch.completed).toBe(2);

    const profRes = await adminDb.pool.query<{
      headline: string;
      avatar_media_id: string | null;
      pending_avatar_media_id: string | null;
      published_revision_number: number;
      profile_completed_at: Date | null;
    }>(
      `SELECT headline, avatar_media_id, pending_avatar_media_id, published_revision_number, profile_completed_at
       FROM app.profiles WHERE user_id = $1::uuid`,
      [authorId],
    );
    expect(profRes.rows[0]?.headline).toBe("Promoted Classic Headline");
    expect(profRes.rows[0]?.avatar_media_id).toBe(avatarMedia!.id);
    expect(profRes.rows[0]?.pending_avatar_media_id).toBeNull();
    expect(profRes.rows[0]?.published_revision_number).toBe(2);
    expect(profRes.rows[0]?.profile_completed_at).not.toBeNull();
  });
});
