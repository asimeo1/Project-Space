import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  forumBoardSubscriptions,
  forums,
  forumTopics,
  notifications,
  seedPhase7ForumCatalogue,
  userBlocks,
  users,
} from "@retro-social/db";
import { eq, type DbHandle } from "@retro-social/db/client";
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
import { createDb } from "@retro-social/db/client";
import { ForumActivityReconcileWorker, ForumNotificationWorker } from "./phase7-workers.js";

describe("Phase 7 Forum Workers integration (retro_worker_runtime)", () => {
  let adminDb: DbHandle;
  let workerDb: DbHandle;

  beforeAll(async () => {
    const testDbUrl = requireDisposableTestDatabaseUrl();
    adminDb = await createMigratedTestDb(testDbUrl);
    const rolePassword = "phase7_w_local_test_role_password_2026";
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
    await seedPhase7ForumCatalogue(adminDb.pool);
  });

  afterAll(async () => {
    await workerDb?.close();
    await adminDb?.close();
  });

  it("reconciles forum topic counts and fans out board subscription notifications while respecting blocks", async () => {
    const [author] = await adminDb.db
      .insert(users)
      .values({
        username: "worker_author",
        usernameNormalized: "worker_author",
        displayName: "Worker Author",
        accountStatus: "active",
      })
      .returning();

    const [subAllowed] = await adminDb.db
      .insert(users)
      .values({
        username: "worker_sub_ok",
        usernameNormalized: "worker_sub_ok",
        displayName: "Sub OK",
        accountStatus: "active",
      })
      .returning();

    const [subBlocked] = await adminDb.db
      .insert(users)
      .values({
        username: "worker_sub_blk",
        usernameNormalized: "worker_sub_blk",
        displayName: "Sub Blocked",
        accountStatus: "active",
      })
      .returning();

    const [general] = await adminDb.db
      .select()
      .from(forums)
      .where(eq(forums.slug, "general-discussion"))
      .limit(1);

    const [topic] = await adminDb.db
      .insert(forumTopics)
      .values({
        forumId: general!.id,
        authorUserId: author!.id,
        title: "Worker test topic",
        contentFormat: "bbcode",
        sanitizedHtml: "<p>Hello worker</p>",
        plainText: "Hello worker",
        status: "published",
        publishedAt: new Date(),
        lastActivityAt: new Date(),
        lastActivityUserId: author!.id,
      })
      .returning();

    await adminDb.db.insert(forumBoardSubscriptions).values([
      { forumId: general!.id, userId: subAllowed!.id, notifyMode: "instant" },
      { forumId: general!.id, userId: subBlocked!.id, notifyMode: "instant" },
    ]);
    await adminDb.db.insert(userBlocks).values({
      blockerUserId: subBlocked!.id,
      blockedUserId: author!.id,
    });

    const reconcileWorker = new ForumActivityReconcileWorker(workerDb);
    const recRes = await reconcileWorker.runBatch(50);
    expect(recRes.reconciledBoards).toBe(32);

    const [updatedBoard] = await adminDb.db
      .select()
      .from(forums)
      .where(eq(forums.id, general!.id))
      .limit(1);
    expect(updatedBoard!.topicsCount).toBe(1);
    expect(updatedBoard!.lastTopicId).toBe(topic!.id);

    const notifWorker = new ForumNotificationWorker(workerDb);
    const notifRes = await notifWorker.runBatch(15, 25);
    expect(notifRes.notified).toBe(1);

    const notifs = await adminDb.db.select().from(notifications);
    expect(notifs).toHaveLength(1);
    expect(notifs[0]!.recipientUserId).toBe(subAllowed!.id);
  });
});
