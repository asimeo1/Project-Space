import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  accountAbuseSignals,
  auditLogs,
  moderationCases,
  moderationEvidenceItems,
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
import { RetentionPurgeWorker } from "./retention-purge.js";

const ROLE_PASSWORDS = {
  migrator: "test_migrator_pw_only_123456_P1G",
  apiRuntime: "test_api_runtime_pw_only_123456_P1G",
  workerRuntime: "test_worker_runtime_pw_only_123456_P1G",
  opsReadonly: "test_ops_readonly_pw_only_123456_P1G",
  testRunner: "test_runner_pw_only_123456_P1G",
};

describe("Phase 1G RetentionPurgeWorker (real PostgreSQL under least-privilege retro_worker_runtime)", () => {
  let adminDb: DbHandle;
  let workerDb: DbHandle;

  beforeAll(async () => {
    const dbUrl = requireDisposableTestDatabaseUrl();
    adminDb = await createMigratedTestDb(dbUrl);
    await provisionDatabaseRoles(dbUrl, {
      rolePasswords: ROLE_PASSWORDS,
      allowSharedTestPassword: false,
      includeTestRunner: true,
    });
    workerDb = createDb({
      connectionString: buildRoleConnectionString(
        dbUrl,
        DATABASE_ROLES.workerRuntime,
        ROLE_PASSWORDS.workerRuntime,
      ),
      max: 2,
      applicationName: "worker-retention-purge-test",
    });
  });

  afterAll(async () => {
    await workerDb?.close();
    await adminDb?.close();
  });

  it("purges expired non-held evidence and abuse signals in bounded batches, preserves legal holds, writes audited deletion, is idempotent, and upholds worker least privilege", async () => {
    await truncateAllAppTables(adminDb);

    const now = new Date();
    const pastCreated = new Date(now.getTime() - 40 * 86_400_000);
    const expiredAt = new Date(now.getTime() - 2 * 86_400_000);
    const futureAt = new Date(now.getTime() + 14 * 86_400_000);

    // Seed synthetic user + moderation case
    const [subject] = await adminDb.db
      .insert(users)
      .values({
        username: "synth_retention_01",
        usernameNormalized: "synth_retention_01",
        displayName: "Synthetic Retention User",
        accountStatus: "active",
      })
      .returning({ id: users.id });

    const [modCase] = await adminDb.db
      .insert(moderationCases)
      .values({
        caseRef: "CASE-RETENTION-001",
        subjectUserId: subject!.id,
        source: "staff_escalation",
        violationCategory: "harassment",
        severityClass: "moderate",
        priority: "normal",
        status: "open",
        summary: "Synthetic case for retention purge testing.",
      })
      .returning({ id: moderationCases.id });

    // Seed 3 evidence items: (1) expired + non-held, (2) expired + legal_hold=true, (3) unexpired
    const [evExpired] = await adminDb.db
      .insert(moderationEvidenceItems)
      .values({
        caseId: modCase!.id,
        subjectUserId: subject!.id,
        evidenceType: "content_snapshot_ref",
        resourceScope: "moderation_evidence",
        storageRef: "s3://quarantine/synth-expired.enc",
        safeRedactedSummary: "Synthetic expired evidence summary.",
        sha256Digest: "a".repeat(64),
        retentionExpiresAt: expiredAt,
        legalHold: false,
        createdAt: pastCreated,
      })
      .returning({ id: moderationEvidenceItems.id });

    const [evHeld] = await adminDb.db
      .insert(moderationEvidenceItems)
      .values({
        caseId: modCase!.id,
        subjectUserId: subject!.id,
        evidenceType: "age_assurance_ref",
        resourceScope: "age_assurance_evidence",
        storageRef: "s3://quarantine/synth-held.enc",
        safeRedactedSummary: "Synthetic legally preserved evidence summary.",
        sha256Digest: "b".repeat(64),
        retentionExpiresAt: expiredAt,
        legalHold: true,
        legalHoldReason: "Authorised regulatory preservation hold.",
        legalHoldSetAt: now,
        createdAt: pastCreated,
      })
      .returning({ id: moderationEvidenceItems.id });

    const [evActive] = await adminDb.db
      .insert(moderationEvidenceItems)
      .values({
        caseId: modCase!.id,
        subjectUserId: subject!.id,
        evidenceType: "security_signal_ref",
        resourceScope: "security_records",
        storageRef: "s3://quarantine/synth-active.enc",
        safeRedactedSummary: "Synthetic unexpired evidence summary.",
        retentionExpiresAt: futureAt,
        legalHold: false,
        createdAt: pastCreated,
      })
      .returning({ id: moderationEvidenceItems.id });

    // Seed 4 abuse signals: 2 expired non-held (test batchSize=1), 1 expired legal_hold=true, 1 unexpired
    const [sigExp1] = await adminDb.db
      .insert(accountAbuseSignals)
      .values({
        userId: subject!.id,
        signalType: "rate_limit_abuse",
        confidenceBand: "low",
        retentionExpiresAt: new Date(expiredAt.getTime() - 1000),
        legalHold: false,
        createdAt: pastCreated,
      })
      .returning({ id: accountAbuseSignals.id });

    const [sigExp2] = await adminDb.db
      .insert(accountAbuseSignals)
      .values({
        userId: subject!.id,
        signalType: "shared_network_context",
        confidenceBand: "low",
        retentionExpiresAt: expiredAt,
        legalHold: false,
        createdAt: pastCreated,
      })
      .returning({ id: accountAbuseSignals.id });

    const [sigHeld] = await adminDb.db
      .insert(accountAbuseSignals)
      .values({
        userId: subject!.id,
        signalType: "security_incident_escalation",
        confidenceBand: "high",
        retentionExpiresAt: expiredAt,
        legalHold: true,
        legalHoldReason: "Ongoing incident preservation hold.",
        legalHoldSetAt: now,
        createdAt: pastCreated,
      })
      .returning({ id: accountAbuseSignals.id });

    const [sigActive] = await adminDb.db
      .insert(accountAbuseSignals)
      .values({
        userId: subject!.id,
        signalType: "suspicious_registration_pattern",
        confidenceBand: "medium",
        retentionExpiresAt: futureAt,
        legalHold: false,
        createdAt: pastCreated,
      })
      .returning({ id: accountAbuseSignals.id });

    // Run bounded batch (batchSize = 1) under least-privilege `retro_worker_runtime`
    const worker = new RetentionPurgeWorker(workerDb, { batchSize: 1 });
    const batch1 = await worker.processBatch(now);
    expect(batch1.evidencePurged).toBe(1);
    expect(batch1.abuseSignalsDeleted).toBe(1);
    expect(batch1.auditRecorded).toBe(true);

    // Run second batch to clear the second expired non-held abuse signal
    const batch2 = await worker.processBatch(now);
    expect(batch2.evidencePurged).toBe(0);
    expect(batch2.abuseSignalsDeleted).toBe(1);
    expect(batch2.auditRecorded).toBe(true);

    // Third run MUST be idempotent no-op (zero records affected, zero extra audit rows)
    const batch3 = await worker.processBatch(now);
    expect(batch3.evidencePurged).toBe(0);
    expect(batch3.abuseSignalsDeleted).toBe(0);
    expect(batch3.auditRecorded).toBe(false);

    // Verify evidence states
    const evRows = await adminDb.db.select().from(moderationEvidenceItems);
    const byEvId = new Map(evRows.map((r) => [r.id, r]));
    expect(byEvId.get(evExpired!.id)!.purgedAt).not.toBeNull();
    expect(byEvId.get(evExpired!.id)!.storageRef).toBe("[purged-retention]");
    expect(byEvId.get(evExpired!.id)!.sha256Digest).toBeNull();

    // Legally held expired evidence MUST NOT be touched!
    expect(byEvId.get(evHeld!.id)!.purgedAt).toBeNull();
    expect(byEvId.get(evHeld!.id)!.storageRef).toBe("s3://quarantine/synth-held.enc");

    // Unexpired evidence MUST NOT be touched!
    expect(byEvId.get(evActive!.id)!.purgedAt).toBeNull();
    expect(byEvId.get(evActive!.id)!.storageRef).toBe("s3://quarantine/synth-active.enc");

    // Verify abuse signals: expired non-held deleted; legally held & unexpired preserved!
    const remainingSignals = await adminDb.db.select().from(accountAbuseSignals);
    const remainingIds = remainingSignals.map((s) => s.id).sort();
    expect(remainingIds).toEqual([sigHeld!.id, sigActive!.id].sort());
    expect(remainingIds).not.toContain(sigExp1!.id);
    expect(remainingIds).not.toContain(sigExp2!.id);

    // Verify append-only `audit_logs` recorded exactly 2 audited retention purge batches
    const purgeAudits = await adminDb.db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.category, "retention.purge.executed"));
    expect(purgeAudits.length).toBe(2);

    // Negative least-privilege checks on `retro_worker_runtime`:
    // CANNOT SELECT audit_logs, CANNOT DELETE audit_logs, CANNOT SELECT evidence storage_ref, CANNOT read credentials!
    await expect(workerDb.pool.query("SELECT * FROM app.audit_logs")).rejects.toThrow(
      /permission denied/i,
    );
    await expect(workerDb.pool.query("DELETE FROM app.audit_logs")).rejects.toThrow(
      /permission denied/i,
    );
    await expect(
      workerDb.pool.query("SELECT storage_ref FROM app.moderation_evidence_items"),
    ).rejects.toThrow(/permission denied/i);
    await expect(workerDb.pool.query("SELECT * FROM app.credentials")).rejects.toThrow(
      /permission denied/i,
    );
  });
});
