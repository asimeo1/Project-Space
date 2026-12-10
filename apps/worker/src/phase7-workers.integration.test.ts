import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadServerConfig, type ServerConfig } from "@retro-social/config";
import {
  forumBoardSubscriptions,
  forumPolls,
  forumReplies,
  forumReplyRevisions,
  forums,
  forumSignatureRevisions,
  forumSignatures,
  forumTopicRevisions,
  forumTopics,
  moderationItemRevisions,
  moderationItems,
  moderationJobs,
  notifications,
  seedPhase7ForumCatalogue,
  userBlocks,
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
import { S3MediaStorageClient } from "@retro-social/moderation";
import { ModerationJobProcessor } from "./moderation-processor.js";
import { ForumActivityReconcileWorker, ForumNotificationWorker } from "./phase7-workers.js";

describe("Phase 7 Forum Workers & Moderation Promotion integration (retro_worker_runtime)", () => {
  let adminDb: DbHandle;
  let workerDb: DbHandle;
  let config: ServerConfig;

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
    config = loadServerConfig({
      APP_ENV: "local",
      NODE_ENV: "test",
      DATABASE_URL: workerUrl,
      REDIS_URL: process.env.REDIS_URL ?? "redis://:local_dev_only_redis@127.0.0.1:6379",
      SESSION_SECRET: "phase7_worker_test_session_secret_0123456789abcd",
      RATE_LIMIT_KEY_SECRET: "phase7_worker_test_rl_secret_0123456789abcdef01",
      S3_ENDPOINT: process.env.S3_ENDPOINT ?? "http://127.0.0.1:9090",
      S3_REGION: "us-east-1",
      S3_ACCESS_KEY_ID: process.env.S3_ACCESS_KEY_ID ?? "local_dev_only_s3",
      S3_SECRET_ACCESS_KEY: process.env.S3_SECRET_ACCESS_KEY ?? "local_dev_only_s3_secret",
      S3_BUCKET_QUARANTINE: "quarantine",
      S3_BUCKET_APPROVED: "approved",
      S3_FORCE_PATH_STYLE: "true",
      MODERATION_PROVIDER_MODE: "synthetic_local_adapter",
    });
  }, 60_000);

  beforeEach(async () => {
    await truncateAllAppTables(adminDb);
    await seedPhase7ForumCatalogue(adminDb.pool);
  });

  afterAll(async () => {
    await workerDb?.close();
    await adminDb?.close();
  });

  async function enqueueModerationItem(params: {
    authorUserId: string;
    contentType: "post" | "forum_topic" | "forum_reply" | "forum_signature";
    externalRefId: string;
    text: string;
  }): Promise<string> {
    const textHash = createHash("sha256").update(params.text).digest("hex");
    const [item] = await adminDb.db
      .insert(moderationItems)
      .values({
        contentType: params.contentType,
        externalRefId: params.externalRefId,
        authorUserId: params.authorUserId,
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
        contentSha256: textHash,
        originalText: params.text,
        normalizedSummary: {},
        language: "en",
        authorAgeBand: "adult",
        minorInvolved: false,
        submittedByUserId: params.authorUserId,
      })
      .returning();
    await adminDb.db.insert(moderationJobs).values({
      itemId: item!.id,
      revisionId: rev!.id,
      revisionNumber: 1,
      jobType: "text_and_link_assess",
      dedupeKey: `p7-test:${item!.id}:r1:${randomUUID()}`,
      status: "queued",
      priority: "normal",
      policyVersion: "synthetic-local-baseline-v1:links-v1",
    });
    return item!.id;
  }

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

  it("P7-REV-01 regression: promotes Phase 7 forum topics (+polls & edits), replies (with locked-topic guard), signatures (keyed by user_id), AND non-forum Phase 2 jobs cleanly under retro_worker_runtime", async () => {
    const [author] = await adminDb.db
      .insert(users)
      .values({
        username: "p7_worker_mod_author",
        usernameNormalized: "p7_worker_mod_author",
        displayName: "P7 Mod Author",
        accountStatus: "active",
      })
      .returning();

    const [general] = await adminDb.db
      .select()
      .from(forums)
      .where(eq(forums.slug, "general-discussion"))
      .limit(1);

    // 1. Non-forum Phase 2 job (regression for `column "body_format" does not exist`)
    const nonForumModItemId = await enqueueModerationItem({
      authorUserId: author!.id,
      contentType: "post",
      externalRefId: `post:${author!.id}`,
      text: "Hello retro web post!",
    });

    // 2. Phase 7 forum topic + pending poll
    const [topic] = await adminDb.db
      .insert(forumTopics)
      .values({
        forumId: general!.id,
        authorUserId: author!.id,
        title: "Pending topic for worker promotion",
        contentFormat: "bbcode",
        sanitizedHtml: "",
        plainText: "",
        status: "pending_moderation",
        hasPoll: true,
        latestRevisionNumber: 1,
        publishedRevisionNumber: 0,
      })
      .returning();

    const topicModItemId = await enqueueModerationItem({
      authorUserId: author!.id,
      contentType: "forum_topic",
      externalRefId: `forum_topic:${topic!.id}:rev:1`,
      text: "Pending topic for worker promotion - clean retro discussion body",
    });

    const [topicRev1] = await adminDb.db
      .insert(forumTopicRevisions)
      .values({
        topicId: topic!.id,
        authorUserId: author!.id,
        revisionNumber: 1,
        title: "Pending topic for worker promotion",
        contentFormat: "bbcode",
        rawSource: "[b]Clean retro discussion body[/b]",
        sanitizedHtml: "<p><strong>Clean retro discussion body</strong></p>",
        plainText: "Clean retro discussion body",
        mediaIdsJson: [],
        contentSha256: createHash("sha256").update("Clean retro discussion body").digest("hex"),
        status: "pending_moderation",
        moderationItemId: topicModItemId,
      })
      .returning();

    await adminDb.db.insert(forumPolls).values({
      topicId: topic!.id,
      question: "Best classic monitor?",
      allowMultiple: false,
      status: "pending_moderation",
    });

    // 3. Phase 7 forum signature (PK is user_id)
    const sigModItemId = await enqueueModerationItem({
      authorUserId: author!.id,
      contentType: "forum_signature",
      externalRefId: `forum_signature:${author!.id}:rev:1`,
      text: "CRT pixels forever",
    });

    await adminDb.db.insert(forumSignatures).values({
      userId: author!.id,
      status: "pending_moderation",
      publishedRevisionNumber: 0,
      latestRevisionNumber: 1,
    });

    await adminDb.db.insert(forumSignatureRevisions).values({
      userId: author!.id,
      revisionNumber: 1,
      contentFormat: "bbcode",
      rawSource: "[i]CRT pixels forever[/i]",
      sanitizedHtml: "<p><em>CRT pixels forever</em></p>",
      plainText: "CRT pixels forever",
      charCount: 18,
      lineCount: 1,
      status: "pending_moderation",
      moderationItemId: sigModItemId,
    });

    const storage = new S3MediaStorageClient(config.s3);
    try {
      const processor = new ModerationJobProcessor(workerDb, config, storage);
      const batch1 = await processor.processBatch();
      expect(batch1.claimed).toBe(3);
      expect(batch1.completed).toBe(3);

      // Verify non-forum item approved
      const [nonForumItem] = await adminDb.db
        .select()
        .from(moderationItems)
        .where(eq(moderationItems.id, nonForumModItemId));
      expect(nonForumItem?.lifecycleState).toBe("approved");

      // Verify topic promoted, poll activated, board topics_count incremented
      const [pubTopic] = await adminDb.db
        .select()
        .from(forumTopics)
        .where(eq(forumTopics.id, topic!.id));
      expect(pubTopic?.status).toBe("published");
      expect(pubTopic?.publishedRevisionId).toBe(topicRev1!.id);
      expect(pubTopic?.publishedRevisionNumber).toBe(1);
      expect(pubTopic?.sanitizedHtml).toContain("Clean retro discussion body");

      const [activePoll] = await adminDb.db
        .select()
        .from(forumPolls)
        .where(eq(forumPolls.topicId, topic!.id));
      expect(activePoll?.status).toBe("active");

      const [boardAfterTopic] = await adminDb.db
        .select()
        .from(forums)
        .where(eq(forums.id, general!.id));
      expect(boardAfterTopic?.topicsCount).toBe(1);

      // Verify signature promoted via user_id PK
      const [pubSig] = await adminDb.db
        .select()
        .from(forumSignatures)
        .where(eq(forumSignatures.userId, author!.id));
      expect(pubSig?.status).toBe("published");
      expect(pubSig?.publishedRevisionNumber).toBe(1);
      expect(pubSig?.plainText).toBe("CRT pixels forever");

      // 4. Promote a forum reply on the published topic
      const [reply1] = await adminDb.db
        .insert(forumReplies)
        .values({
          topicId: topic!.id,
          authorUserId: author!.id,
          replyNumber: 1,
          contentFormat: "bbcode",
          sanitizedHtml: "",
          plainText: "",
          status: "pending_moderation",
          latestRevisionNumber: 1,
          publishedRevisionNumber: 0,
        })
        .returning();

      const reply1ModId = await enqueueModerationItem({
        authorUserId: author!.id,
        contentType: "forum_reply",
        externalRefId: `forum_reply:${reply1!.id}:rev:1`,
        text: "Great thread, loving the classic look!",
      });

      await adminDb.db.insert(forumReplyRevisions).values({
        replyId: reply1!.id,
        authorUserId: author!.id,
        revisionNumber: 1,
        contentFormat: "bbcode",
        rawSource: "Great thread, loving the classic look!",
        sanitizedHtml: "<p>Great thread, loving the classic look!</p>",
        plainText: "Great thread, loving the classic look!",
        mediaIdsJson: [],
        contentSha256: createHash("sha256")
          .update("Great thread, loving the classic look!")
          .digest("hex"),
        status: "pending_moderation",
        moderationItemId: reply1ModId,
      });

      // 5. Also promote topic rev 2 edit (should supersede rev 1 & increment edit_count)
      const topicRev2ModId = await enqueueModerationItem({
        authorUserId: author!.id,
        contentType: "forum_topic",
        externalRefId: `forum_topic:${topic!.id}:rev:2`,
        text: "Updated retro discussion body rev 2",
      });

      await adminDb.db
        .update(forumTopics)
        .set({ latestRevisionNumber: 2 })
        .where(eq(forumTopics.id, topic!.id));

      await adminDb.db.insert(forumTopicRevisions).values({
        topicId: topic!.id,
        authorUserId: author!.id,
        revisionNumber: 2,
        title: "Updated topic title rev 2",
        contentFormat: "bbcode",
        rawSource: "Updated retro discussion body rev 2",
        sanitizedHtml: "<p>Updated retro discussion body rev 2</p>",
        plainText: "Updated retro discussion body rev 2",
        mediaIdsJson: [],
        contentSha256: createHash("sha256")
          .update("Updated retro discussion body rev 2")
          .digest("hex"),
        status: "pending_moderation",
        moderationItemId: topicRev2ModId,
      });

      const batch2 = await processor.processBatch();
      expect(batch2.claimed).toBe(2);
      expect(batch2.completed).toBe(2);

      const [pubReply1] = await adminDb.db
        .select()
        .from(forumReplies)
        .where(eq(forumReplies.id, reply1!.id));
      expect(pubReply1?.status).toBe("published");
      expect(pubReply1?.plainText).toBe("Great thread, loving the classic look!");

      const [editedTopic] = await adminDb.db
        .select()
        .from(forumTopics)
        .where(eq(forumTopics.id, topic!.id));
      expect(editedTopic?.title).toBe("Updated topic title rev 2");
      expect(editedTopic?.publishedRevisionNumber).toBe(2);
      expect(editedTopic?.editCount).toBe(1);
      expect(editedTopic?.repliesCount).toBe(1);

      const [rev1After] = await adminDb.db
        .select()
        .from(forumTopicRevisions)
        .where(eq(forumTopicRevisions.id, topicRev1!.id));
      expect(rev1After?.status).toBe("superseded");

      // 6. Locked-topic race guard: lock topic BEFORE reply #2 worker job runs -> reply #2 must NOT promote!
      await adminDb.db
        .update(forumTopics)
        .set({ isLocked: true })
        .where(eq(forumTopics.id, topic!.id));

      const [reply2] = await adminDb.db
        .insert(forumReplies)
        .values({
          topicId: topic!.id,
          authorUserId: author!.id,
          replyNumber: 2,
          contentFormat: "bbcode",
          sanitizedHtml: "",
          plainText: "",
          status: "pending_moderation",
          latestRevisionNumber: 1,
          publishedRevisionNumber: 0,
        })
        .returning();

      const reply2ModId = await enqueueModerationItem({
        authorUserId: author!.id,
        contentType: "forum_reply",
        externalRefId: `forum_reply:${reply2!.id}:rev:1`,
        text: "Reply racing against a moderator lock",
      });

      await adminDb.db.insert(forumReplyRevisions).values({
        replyId: reply2!.id,
        authorUserId: author!.id,
        revisionNumber: 1,
        contentFormat: "bbcode",
        rawSource: "Reply racing against a moderator lock",
        sanitizedHtml: "<p>Reply racing against a moderator lock</p>",
        plainText: "Reply racing against a moderator lock",
        mediaIdsJson: [],
        contentSha256: createHash("sha256")
          .update("Reply racing against a moderator lock")
          .digest("hex"),
        status: "pending_moderation",
        moderationItemId: reply2ModId,
      });

      const batch3 = await processor.processBatch();
      expect(batch3.claimed).toBe(1);
      expect(batch3.completed).toBe(1);

      const [unpromotedReply2] = await adminDb.db
        .select()
        .from(forumReplies)
        .where(eq(forumReplies.id, reply2!.id));
      expect(unpromotedReply2?.status).toBe("pending_moderation");
      expect(unpromotedReply2?.publishedRevisionNumber).toBe(0);
    } finally {
      storage.close();
    }
  });
});
