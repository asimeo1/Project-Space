import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  communityLayoutApplications,
  communityLayoutRevisions,
  communityLayouts,
  leaderboardSnapshots,
  notifications,
  privacySettings,
  progressionEvents,
  progressionFraudSignals,
  seedPhase9Progression,
  userAchievements,
  userAgeState,
  userProgressionState,
  users,
  xpLedger,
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
import {
  AchievementEvaluationWorker,
  LeaderboardSnapshotWorker,
  PendingHoldReleaseWorker,
  ProgressionEventWorker,
  ProgressionFraudWorker,
  ProgressionReconciliationWorker,
} from "./phase9-workers.js";

describe("Phase 9 Workers & Least-Privilege Isolation (retro_worker_runtime)", () => {
  let adminDb: DbHandle;
  let workerDb: DbHandle;

  beforeAll(async () => {
    const testDbUrl = requireDisposableTestDatabaseUrl();
    adminDb = await createMigratedTestDb(testDbUrl);
    const rolePassword = "phase9_w_local_test_role_password_2026";
    await provisionDatabaseRoles(testDbUrl, { rolePassword });
    const workerUrl = buildRoleConnectionString(
      testDbUrl,
      DATABASE_ROLES.workerRuntime,
      rolePassword,
    );
    workerDb = createDb({ connectionString: workerUrl });
  }, 60_000);

  beforeEach(async () => {
    await truncateAllAppTables(adminDb);
    await seedPhase9Progression(adminDb.db);
  });

  afterAll(async () => {
    await workerDb?.close();
    await adminDb?.close();
  });

  async function seedAdultUser(username: string): Promise<string> {
    const [u] = await adminDb.db
      .insert(users)
      .values({
        username,
        usernameNormalized: username.toLowerCase(),
        displayName: username,
        accountStatus: "active",
        emailVerifiedAt: new Date(),
      })
      .returning({ id: users.id });
    const rec = await adminDb.pool.query<{ id: string }>(
      `INSERT INTO app.age_assurance_records (user_id, status, confidence, provider, evidence_meta)
       VALUES ($1::uuid, 'verified', 99, 'synthetic_local', '{}'::jsonb)
       RETURNING id`,
      [u!.id],
    );
    await adminDb.db
      .insert(userAgeState)
      .values({
        userId: u!.id,
        ageBand: "adult",
        ageEligibility: "eligible_16_plus",
        dateOfBirth: "1990-05-15",
        ageAssuranceStatus: "verified",
        ageAssuranceConfidence: 99,
        verifiedAssuranceRecordId: rec.rows[0]!.id,
        manualAgeLock: false,
        ageRestrictions: {
          allowPublicShowcase: true,
          allowSearchIndexing: true,
          allowUnsolicitedAdultMessages: false,
          allowPublicSocialHandles: true,
          allowAdultCapabilities: true,
        },
      })
      .onConflictDoNothing();
    await adminDb.db
      .insert(privacySettings)
      .values({
        userId: u!.id,
        profileVisibility: "public",
        progressionVisibility: "public",
        leaderboardOptIn: true,
        showAchievementsOnProfile: true,
      })
      .onConflictDoNothing();
    return u!.id;
  }

  it("enforces least-privilege: retro_worker_runtime CANNOT read private message_bodies/message_drafts or UPDATE/DELETE xp_ledger", async () => {
    await expect(workerDb.pool.query("SELECT count(*) FROM app.message_bodies")).rejects.toThrow(
      /permission denied/i,
    );

    await expect(workerDb.pool.query("SELECT count(*) FROM app.message_drafts")).rejects.toThrow(
      /permission denied/i,
    );

    await expect(workerDb.pool.query("UPDATE app.xp_ledger SET xp_delta = 9999")).rejects.toThrow(
      /permission denied/i,
    );

    await expect(workerDb.pool.query("DELETE FROM app.xp_ledger")).rejects.toThrow(
      /permission denied/i,
    );
  });

  it("runs all 6 Phase 9 workers end-to-end under retro_worker_runtime without auto-punishing shared IPs", async () => {
    const userId = await seedAdultUser("worker_p9_user");
    const adopterId = await seedAdultUser("worker_p9_adopter");

    const [layoutRow] = await adminDb.db
      .insert(communityLayouts)
      .values({
        slug: `w-layout-${randomUUID().slice(0, 8)}`,
        title: "Worker Test Layout",
        category: "retro",
        creatorUserId: userId,
        status: "published",
      })
      .returning({ id: communityLayouts.id });
    const [layoutRev] = await adminDb.db
      .insert(communityLayoutRevisions)
      .values({
        layoutId: layoutRow!.id,
        revisionNumber: 1,
        status: "published",
        canonicalDocumentJson: { mode: "classic" },
        sanitizedHtml: "<div>Retro</div>",
        sanitizedCss: "body { color: navy; }",
        securityPolicyVersion: "phase4-v1",
        payloadSha256: "b".repeat(64),
      })
      .returning({ id: communityLayoutRevisions.id });
    const [appRow] = await adminDb.db
      .insert(communityLayoutApplications)
      .values({
        layoutId: layoutRow!.id,
        layoutRevisionId: layoutRev!.id,
        userId: adopterId,
        isSelfApply: false,
      })
      .returning({ id: communityLayoutApplications.id });

    // 1. Enqueue progression events (blog.published_discoverable + layout.qualified_adoption 48h hold)
    const blogId = randomUUID();
    const adoptId = appRow!.id;
    await adminDb.db.insert(progressionEvents).values([
      {
        recipientUserId: userId,
        eventType: "blog.published_discoverable",
        sourceEntityType: "blog_post",
        sourceEntityId: blogId,
        dedupeKey: `w:blog:${blogId}`,
        status: "pending",
      },
      {
        recipientUserId: userId,
        eventType: "layout.qualified_adoption",
        sourceEntityType: "community_layout_adoption",
        sourceEntityId: adoptId,
        dedupeKey: `w:adopt:${adoptId}`,
        status: "pending",
      },
    ]);

    const eventWorker = new ProgressionEventWorker(workerDb);
    const evRun = await eventWorker.runBatch();
    expect(evRun.processed).toBe(2);

    const [stateAfterEvents] = await adminDb.db
      .select()
      .from(userProgressionState)
      .where(eq(userProgressionState.userId, userId));
    expect(stateAfterEvents?.totalXp).toBe(70);
    expect(stateAfterEvents?.pendingXp).toBe(15);

    // 2. PendingHoldReleaseWorker releases matured 48h holds
    await adminDb.pool.query(
      `UPDATE app.xp_ledger SET hold_releases_at = now() - interval '1 hour' WHERE recipient_user_id = $1::uuid AND entry_type = 'pending_hold'`,
      [userId],
    );
    const holdWorker = new PendingHoldReleaseWorker(workerDb);
    const holdRun = await holdWorker.runBatch();
    expect(holdRun.released).toBe(1);

    const [stateAfterHold] = await adminDb.db
      .select()
      .from(userProgressionState)
      .where(eq(userProgressionState.userId, userId));
    expect(stateAfterHold?.totalXp).toBe(85);
    expect(stateAfterHold?.pendingXp).toBe(0);

    // 3. AchievementEvaluationWorker evaluates & unlocks achievements and notifies without duplicates
    const achWorker = new AchievementEvaluationWorker(workerDb);
    const achRun1 = await achWorker.runBatch();
    expect(achRun1.unlockedCount).toBeGreaterThanOrEqual(1);
    const achRun2 = await achWorker.runBatch();
    expect(achRun2.unlockedCount).toBe(0);

    const earned = await adminDb.db
      .select()
      .from(userAchievements)
      .where(eq(userAchievements.userId, userId));
    expect(earned.length).toBeGreaterThanOrEqual(1);

    const progNotifs = await adminDb.db
      .select()
      .from(notifications)
      .where(eq(notifications.recipientUserId, userId));
    expect(progNotifs.length).toBeGreaterThanOrEqual(1);

    // 4. ProgressionFraudWorker flags high-velocity bursts for review (never auto-bans)
    const spamEntries = Array.from({ length: 35 }).map((_, idx) => ({
      recipientUserId: userId,
      ruleVersion: 1,
      entryType: "award" as const,
      sourceEventType: "layout.qualified_favorite",
      sourceEntityType: "community_layout",
      sourceEntityId: `burst-${idx}`,
      xpDelta: 5,
      pendingXpDelta: 0,
      awardState: "finalized" as const,
      reasonCode: "test_burst",
      idempotencyKey: `burst:${randomUUID()}`,
    }));
    await adminDb.db.insert(xpLedger).values(spamEntries);

    const fraudWorker = new ProgressionFraudWorker(workerDb);
    const fraudRun = await fraudWorker.runBatch();
    expect(fraudRun.signalsCreated).toBeGreaterThanOrEqual(1);

    const flags = await adminDb.db
      .select()
      .from(progressionFraudSignals)
      .where(eq(progressionFraudSignals.userId, userId));
    expect(flags.length).toBeGreaterThanOrEqual(1);
    // Account is NOT auto-banned by worker!
    const [userRow] = await adminDb.db.select().from(users).where(eq(users.id, userId));
    expect(userRow?.accountStatus).toBe("active");

    // 5. LeaderboardSnapshotWorker generates all 7 boards
    const lbWorker = new LeaderboardSnapshotWorker(workerDb);
    const lbRun = await lbWorker.runBatch();
    expect(lbRun.boardsRefreshed).toBe(7);

    const snaps = await adminDb.db.select().from(leaderboardSnapshots);
    expect(snaps.length).toBe(7);

    // 6. ProgressionReconciliationWorker detects & repairs ledger-vs-state drift
    await adminDb.db
      .update(userProgressionState)
      .set({ totalXp: 999999 })
      .where(eq(userProgressionState.userId, userId));

    const reconWorker = new ProgressionReconciliationWorker(workerDb);
    const reconRun = await reconWorker.runBatch();
    expect(reconRun.repairedUsers).toBeGreaterThanOrEqual(1);

    const [repairedState] = await adminDb.db
      .select()
      .from(userProgressionState)
      .where(eq(userProgressionState.userId, userId));
    expect(repairedState?.totalXp).not.toBe(999999);
  });
});
