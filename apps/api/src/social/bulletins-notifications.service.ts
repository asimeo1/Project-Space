import { HttpStatus } from "@nestjs/common";
import type { ServerConfig } from "@retro-social/config";
import {
  bulletinMedia,
  bulletinReads,
  bulletinRevisions,
  bulletins,
  mediaObjects,
  moderationItems,
  notificationPreferences,
  notifications,
} from "@retro-social/db";
import { and, eq, inArray, sql, withTransaction, type DbHandle } from "@retro-social/db/client";
import { AuthApiError } from "../auth/auth.errors.js";
import type { ValidatedSessionContext } from "../auth/session.service.js";
import { ModerationGatewayService } from "../moderation/moderation-gateway.service.js";
import { AccountEnforcementService } from "../safety/account-enforcement.service.js";
import {
  ContentVisibilityPolicyService,
  type SocialContentVisibility,
} from "./content-visibility.service.js";
import { RemovalPropagationService } from "./removal-propagation.service.js";
import { applyPhase6SocialModerationOutcomeInTx } from "./social-promotion.js";

export type BulletinDurationHours = 24 | 48 | 72 | 168;
export type BulletinScope = "friends" | "public" | "mine";

const MAX_BULLETIN_SUBJECT = 120;
const MAX_BULLETIN_BODY = 2_000;
const MAX_BULLETIN_IMAGES = 2;

export class BulletinsNotificationsService {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly config: ServerConfig,
    private readonly visibilityPolicy: ContentVisibilityPolicyService,
    private readonly removalPropagation: RemovalPropagationService,
    private readonly moderationGateway: ModerationGatewayService,
    private readonly enforcementService: AccountEnforcementService,
  ) {}

  private async verifyAuthorOwnedApprovedMedia(
    authorUserId: string,
    mediaIds: readonly string[],
  ): Promise<string[]> {
    const unique = Array.from(new Set(mediaIds)).slice(0, MAX_BULLETIN_IMAGES);
    if (unique.length === 0) return [];
    const rows = await this.dbHandle.db
      .select({
        id: mediaObjects.id,
        ownerUserId: mediaObjects.ownerUserId,
        uploadState: mediaObjects.uploadState,
        moderationState: moderationItems.lifecycleState,
      })
      .from(mediaObjects)
      .innerJoin(moderationItems, eq(moderationItems.id, mediaObjects.moderationItemId))
      .where(inArray(mediaObjects.id, unique));

    if (rows.length !== unique.length) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "MEDIA_NOT_FOUND",
        message: "One or more bulletin images were not found.",
      });
    }
    for (const r of rows) {
      if (r.ownerUserId !== authorUserId) {
        throw new AuthApiError({
          statusCode: HttpStatus.FORBIDDEN,
          code: "MEDIA_OWNERSHIP_DENIED",
          message: "You can only attach images uploaded by your own account.",
        });
      }
      if (r.uploadState !== "approved" || r.moderationState !== "approved") {
        throw new AuthApiError({
          statusCode: HttpStatus.BAD_REQUEST,
          code: "MEDIA_NOT_APPROVED",
          message: "Attached images must pass moderation before publication.",
        });
      }
    }
    return unique;
  }

  async createBulletin(
    session: ValidatedSessionContext,
    input: {
      subject: string;
      bodyText: string;
      visibility: "public" | "friends_only";
      repliesEnabled?: boolean;
      durationHours?: BulletinDurationHours;
      mediaIds?: string[];
    },
    now: Date = new Date(),
  ) {
    await this.enforcementService.assertCapabilityAllowed(
      session.userId,
      "posts_and_comments",
      now,
    );

    const subject = input.subject.trim();
    const bodyText = input.bodyText.trim();
    if (subject.length < 2 || subject.length > MAX_BULLETIN_SUBJECT) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_BULLETIN_SUBJECT",
        message: `Bulletin subject must be between 2 and ${MAX_BULLETIN_SUBJECT} characters.`,
      });
    }
    if (bodyText.length < 1 || bodyText.length > MAX_BULLETIN_BODY) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_BULLETIN_BODY",
        message: `Bulletin body must be between 1 and ${MAX_BULLETIN_BODY} characters.`,
      });
    }

    const durationHours: BulletinDurationHours = input.durationHours ?? 72;
    const expiresAt = new Date(now.getTime() + durationHours * 3_600_000);
    const repliesEnabled = input.repliesEnabled ?? true;
    const verifiedMediaIds = await this.verifyAuthorOwnedApprovedMedia(
      session.userId,
      input.mediaIds ?? [],
    );

    const created = await withTransaction(this.dbHandle.db, async (tx) => {
      const [bul] = await tx
        .insert(bulletins)
        .values({
          authorUserId: session.userId,
          subject,
          bodyText: "",
          visibility: input.visibility,
          repliesEnabled,
          status: "pending_moderation",
          latestRevisionNumber: 1,
          expiresAt,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      const [rev] = await tx
        .insert(bulletinRevisions)
        .values({
          bulletinId: bul!.id,
          authorUserId: session.userId,
          revisionNumber: 1,
          subject,
          bodyText,
          visibility: input.visibility,
          mediaId: verifiedMediaIds[0] ?? null,
          mediaIdsJson: verifiedMediaIds,
          status: "pending_moderation",
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      for (const mediaId of verifiedMediaIds) {
        await tx
          .insert(bulletinMedia)
          .values({
            bulletinId: bul!.id,
            mediaObjectId: mediaId,
            altText: "",
            createdAt: now,
          })
          .onConflictDoNothing();
      }

      return { bulletinId: bul!.id, revisionId: rev!.id };
    });

    // C-1: Unique per-revision externalRefId
    const moderationRes = await this.moderationGateway.submitContentForModeration(
      session,
      {
        contentType: "bulletin",
        externalRefId: `bulletin:${created.bulletinId}:rev:1`,
        text: `${subject}\n${bodyText}`,
        visibilityScope: input.visibility,
        assessSynchronously: true,
      },
      now,
    );

    await withTransaction(this.dbHandle.db, async (tx) => {
      await tx
        .update(bulletinRevisions)
        .set({ moderationItemId: moderationRes.itemId })
        .where(eq(bulletinRevisions.id, created.revisionId));

      await applyPhase6SocialModerationOutcomeInTx(tx, {
        moderationItemId: moderationRes.itemId,
        targetState: moderationRes.lifecycleState,
        now,
        blogQualityProviderMode: this.config.moderation.blogQualityProviderMode,
        appEnv: this.config.public.appEnv,
      });
    });

    const bulletin = await this.getBulletinById(session, created.bulletinId, now);
    return {
      bulletin,
      moderationState: moderationRes.lifecycleState,
    };
  }

  async editBulletin(
    session: ValidatedSessionContext,
    bulletinId: string,
    input: {
      subject?: string;
      bodyText?: string;
      visibility?: "public" | "friends_only";
      repliesEnabled?: boolean;
    },
    now: Date = new Date(),
  ) {
    await this.enforcementService.assertCapabilityAllowed(
      session.userId,
      "posts_and_comments",
      now,
    );

    const [existing] = await this.dbHandle.db
      .select()
      .from(bulletins)
      .where(eq(bulletins.id, bulletinId))
      .limit(1);

    const isExpired =
      existing?.status === "expired" ||
      (existing?.expiresAt && existing.expiresAt.getTime() <= now.getTime());
    if (
      !existing ||
      existing.status === "deleted" ||
      existing.status === "removed" ||
      existing.status === "quarantined" ||
      existing.status === "rejected" ||
      isExpired
    ) {
      const forbiddenState =
        existing &&
        (existing.status === "quarantined" || existing.status === "rejected" || isExpired);
      throw new AuthApiError({
        statusCode: forbiddenState ? HttpStatus.FORBIDDEN : HttpStatus.NOT_FOUND,
        code: forbiddenState ? "BULLETIN_EDIT_FORBIDDEN_STATE" : "BULLETIN_NOT_FOUND",
        message: forbiddenState
          ? "Moderated, rejected, or expired bulletins cannot be self-edited."
          : "Bulletin not found.",
      });
    }
    if (existing.authorUserId !== session.userId) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "BULLETIN_OWNERSHIP_DENIED",
        message: "You can only edit your own bulletins.",
      });
    }

    const nextSubject = input.subject !== undefined ? input.subject.trim() : existing.subject;
    const nextBody = input.bodyText !== undefined ? input.bodyText.trim() : existing.bodyText;
    const nextVisibility = (input.visibility ?? existing.visibility) as "public" | "friends_only";
    const nextRepliesEnabled = input.repliesEnabled ?? existing.repliesEnabled;

    const existingMedia = await this.dbHandle.db
      .select({ mediaObjectId: bulletinMedia.mediaObjectId })
      .from(bulletinMedia)
      .where(eq(bulletinMedia.bulletinId, bulletinId));
    const existingMediaIds = existingMedia.map((m) => m.mediaObjectId);

    // H-11 & C-2: Lock bulletin row FOR UPDATE to allocate revision atomically & verify mutable state
    const { revId, nextRevNum } = await withTransaction(this.dbHandle.db, async (tx) => {
      const locked = await tx.execute(sql`
        SELECT status, latest_revision_number, expires_at
        FROM app.bulletins
        WHERE id = ${bulletinId}::uuid
        FOR UPDATE
      `);
      const lockRow = locked.rows[0] as
        { status: string; latest_revision_number: number; expires_at: Date | null } | undefined;
      const lockExpired =
        lockRow?.status === "expired" ||
        (lockRow?.expires_at && new Date(lockRow.expires_at).getTime() <= now.getTime());
      if (
        !lockRow ||
        lockRow.status === "deleted" ||
        lockRow.status === "removed" ||
        lockRow.status === "quarantined" ||
        lockRow.status === "rejected" ||
        lockExpired
      ) {
        throw new AuthApiError({
          statusCode: HttpStatus.FORBIDDEN,
          code: "BULLETIN_EDIT_FORBIDDEN_STATE",
          message: "Bulletin cannot be edited in its current state.",
        });
      }

      const allocatedRevNum = Number(lockRow.latest_revision_number) + 1;
      await tx
        .update(bulletins)
        .set({
          latestRevisionNumber: allocatedRevNum,
          repliesEnabled: nextRepliesEnabled,
          updatedAt: now,
        })
        .where(eq(bulletins.id, bulletinId));

      const [rev] = await tx
        .insert(bulletinRevisions)
        .values({
          bulletinId,
          authorUserId: session.userId,
          revisionNumber: allocatedRevNum,
          subject: nextSubject,
          bodyText: nextBody,
          visibility: nextVisibility,
          mediaId: existingMediaIds[0] ?? null,
          mediaIdsJson: existingMediaIds,
          status: "pending_moderation",
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      return { revId: rev!.id, nextRevNum: allocatedRevNum };
    });

    // C-1: Unique per-revision externalRefId
    const moderationRes = await this.moderationGateway.submitContentForModeration(
      session,
      {
        contentType: "bulletin",
        externalRefId: `bulletin:${bulletinId}:rev:${nextRevNum}`,
        text: `${nextSubject}\n${nextBody}`,
        visibilityScope: nextVisibility,
        assessSynchronously: true,
      },
      now,
    );

    await withTransaction(this.dbHandle.db, async (tx) => {
      await tx
        .update(bulletinRevisions)
        .set({ moderationItemId: moderationRes.itemId })
        .where(eq(bulletinRevisions.id, revId));
      await applyPhase6SocialModerationOutcomeInTx(tx, {
        moderationItemId: moderationRes.itemId,
        targetState: moderationRes.lifecycleState,
        now,
        blogQualityProviderMode: this.config.moderation.blogQualityProviderMode,
        appEnv: this.config.public.appEnv,
      });
    });

    return {
      bulletin: await this.getBulletinById(session, bulletinId, now),
      moderationState: moderationRes.lifecycleState,
    };
  }

  async deleteBulletin(
    session: ValidatedSessionContext,
    bulletinId: string,
    now: Date = new Date(),
  ) {
    const [existing] = await this.dbHandle.db
      .select({ id: bulletins.id, authorUserId: bulletins.authorUserId, status: bulletins.status })
      .from(bulletins)
      .where(eq(bulletins.id, bulletinId))
      .limit(1);

    if (!existing || existing.status === "deleted") {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "BULLETIN_NOT_FOUND",
        message: "Bulletin not found.",
      });
    }
    if (existing.authorUserId !== session.userId) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "BULLETIN_OWNERSHIP_DENIED",
        message: "You can only delete your own bulletins.",
      });
    }

    await withTransaction(this.dbHandle.db, async (tx) => {
      await this.removalPropagation.propagateRemovalInTx(tx, {
        targetType: "bulletin",
        targetId: bulletinId,
        newStatus: "deleted",
        now,
      });
    });

    return { deleted: true, bulletinId };
  }

  async listBulletins(
    session: ValidatedSessionContext | null,
    scope: BulletinScope = "friends",
    limit = 25,
    now: Date = new Date(),
  ) {
    const viewerUserId = session?.userId ?? null;
    if ((scope === "friends" || scope === "mine") && !viewerUserId) {
      throw new AuthApiError({
        statusCode: HttpStatus.UNAUTHORIZED,
        code: "AUTH_REQUIRED",
        message: "Sign in to view your bulletin board.",
      });
    }

    const blockedIds = viewerUserId
      ? await this.visibilityPolicy.getBlockedUserIds(viewerUserId)
      : [];
    const friendIds = viewerUserId ? await this.visibilityPolicy.getFriendIds(viewerUserId) : [];

    let res;
    if (scope === "mine" && viewerUserId) {
      res = await this.dbHandle.pool.query(
        `SELECT b.id, b.author_user_id, u.username, u.display_name, pr.avatar_media_id,
                b.subject, b.body_text, b.visibility, b.replies_enabled, b.status,
                b.replies_count, b.expires_at, b.published_at, b.edited_at, b.created_at,
                true AS is_read
         FROM app.bulletins b
         INNER JOIN app.users u ON u.id = b.author_user_id
         LEFT JOIN app.profiles pr ON pr.user_id = b.author_user_id
         WHERE b.author_user_id = $1::uuid AND b.status <> 'deleted'
         ORDER BY b.created_at DESC
         LIMIT $2`,
        [viewerUserId, Math.min(limit, 50)],
      );
    } else if (scope === "friends" && viewerUserId) {
      const allowedAuthors = Array.from(new Set([viewerUserId, ...friendIds]));
      res = await this.dbHandle.pool.query(
        `SELECT b.id, b.author_user_id, u.username, u.display_name, pr.avatar_media_id,
                b.subject, b.body_text, b.visibility, b.replies_enabled, b.status,
                b.replies_count, b.expires_at, b.published_at, b.edited_at, b.created_at,
                ((br.last_read_at IS NOT NULL AND b.created_at <= br.last_read_at) OR b.author_user_id = $2::uuid) AS is_read
         FROM app.bulletins b
         INNER JOIN app.users u ON u.id = b.author_user_id
         LEFT JOIN app.profiles pr ON pr.user_id = b.author_user_id
         LEFT JOIN app.bulletin_reads br ON br.user_id = $2::uuid
         WHERE b.status = 'published'
           AND (b.expires_at IS NULL OR b.expires_at > $3::timestamptz)
           AND b.author_user_id = ANY($1::uuid[])
           AND NOT (b.author_user_id = ANY($4::uuid[]))
         ORDER BY b.created_at DESC
         LIMIT $5`,
        [allowedAuthors, viewerUserId, now.toISOString(), blockedIds, Math.min(limit * 2, 60)],
      );
    } else {
      res = await this.dbHandle.pool.query(
        `SELECT b.id, b.author_user_id, u.username, u.display_name, pr.avatar_media_id,
                b.subject, b.body_text, b.visibility, b.replies_enabled, b.status,
                b.replies_count, b.expires_at, b.published_at, b.edited_at, b.created_at,
                false AS is_read
         FROM app.bulletins b
         INNER JOIN app.users u ON u.id = b.author_user_id
         LEFT JOIN app.profiles pr ON pr.user_id = b.author_user_id
         WHERE b.status = 'published'
           AND b.visibility = 'public'
           AND (b.expires_at IS NULL OR b.expires_at > $1::timestamptz)
           AND NOT (b.author_user_id = ANY($2::uuid[]))
         ORDER BY b.created_at DESC
         LIMIT $3`,
        [now.toISOString(), blockedIds, Math.min(limit * 2, 60)],
      );
    }

    const visible = [];
    for (const r of res.rows) {
      if (visible.length >= limit) break;
      const dec = await this.visibilityPolicy.canViewContent({
        authorUserId: r.author_user_id,
        viewerUserId,
        visibility: r.visibility as SocialContentVisibility,
        status: r.status,
        now,
      });
      if (!dec.allowed) continue;
      visible.push({
        id: r.id,
        subject: r.subject,
        bodyText: r.body_text,
        visibility: r.visibility,
        repliesEnabled: r.replies_enabled,
        status: r.status,
        repliesCount: Number(r.replies_count),
        isRead: Boolean(r.is_read),
        isAuthor: viewerUserId === r.author_user_id,
        author: {
          id: r.author_user_id,
          username: r.username,
          displayName: r.display_name,
          avatarUrl: r.avatar_media_id ? `/v1/media/${r.avatar_media_id}/file?variant=thumb` : null,
        },
        expiresAt: r.expires_at ? new Date(r.expires_at).toISOString() : null,
        publishedAt: r.published_at ? new Date(r.published_at).toISOString() : null,
        editedAt: r.edited_at ? new Date(r.edited_at).toISOString() : null,
        createdAt: new Date(r.created_at).toISOString(),
      });
    }

    return { scope, items: visible };
  }

  async getBulletinById(
    session: ValidatedSessionContext | null,
    bulletinId: string,
    now: Date = new Date(),
  ) {
    const res = await this.dbHandle.pool.query<{
      id: string;
      author_user_id: string;
      username: string;
      display_name: string;
      avatar_media_id: string | null;
      subject: string;
      body_text: string;
      visibility: string;
      replies_enabled: boolean;
      status: string;
      replies_count: number;
      expires_at: Date | null;
      published_at: Date | null;
      edited_at: Date | null;
      created_at: Date;
    }>(
      `SELECT b.id, b.author_user_id, u.username, u.display_name, pr.avatar_media_id,
              b.subject, b.body_text, b.visibility, b.replies_enabled, b.status,
              b.replies_count, b.expires_at, b.published_at, b.edited_at, b.created_at
       FROM app.bulletins b
       INNER JOIN app.users u ON u.id = b.author_user_id
       LEFT JOIN app.profiles pr ON pr.user_id = b.author_user_id
       WHERE b.id = $1::uuid
       LIMIT 1`,
      [bulletinId],
    );

    const row = res.rows[0];
    if (!row) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "BULLETIN_NOT_FOUND",
        message: "Bulletin not found.",
      });
    }

    // Expired bulletins are hidden from non-authors
    if (
      row.status === "published" &&
      row.expires_at &&
      new Date(row.expires_at).getTime() <= now.getTime() &&
      session?.userId !== row.author_user_id
    ) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "BULLETIN_EXPIRED",
        message: "This bulletin has expired.",
      });
    }

    const dec = await this.visibilityPolicy.canViewContent({
      authorUserId: row.author_user_id,
      viewerUserId: session?.userId ?? null,
      visibility: row.visibility as SocialContentVisibility,
      status: row.status,
      now,
    });
    if (!dec.allowed) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "BULLETIN_NOT_FOUND",
        message: "Bulletin not found.",
      });
    }

    const mediaRows = await this.dbHandle.db
      .select({
        mediaObjectId: bulletinMedia.mediaObjectId,
        createdAt: bulletinMedia.createdAt,
      })
      .from(bulletinMedia)
      .where(eq(bulletinMedia.bulletinId, row.id));

    return {
      id: row.id,
      subject: row.subject,
      bodyText: row.body_text,
      visibility: row.visibility,
      repliesEnabled: row.replies_enabled,
      status: row.status,
      repliesCount: Number(row.replies_count),
      isAuthor: session?.userId === row.author_user_id,
      author: {
        id: row.author_user_id,
        username: row.username,
        displayName: row.display_name,
        avatarUrl: row.avatar_media_id
          ? `/v1/media/${row.avatar_media_id}/file?variant=thumb`
          : null,
      },
      media: mediaRows
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
        .map((m) => ({
          mediaId: m.mediaObjectId,
          url: `/v1/media/${m.mediaObjectId}/file`,
        })),
      expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
      publishedAt: row.published_at ? new Date(row.published_at).toISOString() : null,
      editedAt: row.edited_at ? new Date(row.edited_at).toISOString() : null,
      createdAt: new Date(row.created_at).toISOString(),
    };
  }

  async markBulletinRead(
    session: ValidatedSessionContext,
    bulletinId: string,
    now: Date = new Date(),
  ) {
    await this.getBulletinById(session, bulletinId, now);
    await this.dbHandle.db
      .insert(bulletinReads)
      .values({ userId: session.userId, lastReadAt: now, updatedAt: now })
      .onConflictDoUpdate({
        target: bulletinReads.userId,
        set: { lastReadAt: now, updatedAt: now },
      });
    return { bulletinId, read: true };
  }

  // ==================== NOTIFICATIONS (LIVE VISIBILITY & BLOCK REVALIDATION) ====================

  async listNotifications(session: ValidatedSessionContext, limit = 30, now: Date = new Date()) {
    const blockedIds = await this.visibilityPolicy.getBlockedUserIds(session.userId);

    const res = await this.dbHandle.pool.query<{
      id: string;
      actor_user_id: string | null;
      actor_username: string | null;
      actor_display_name: string | null;
      event_type: string;
      target_type: string;
      target_id: string;
      safe_summary: string;
      metadata_json: Record<string, unknown>;
      read_at: Date | null;
      created_at: Date;
      updated_at: Date;
    }>(
      `SELECT n.id, n.actor_user_id, u.username AS actor_username, u.display_name AS actor_display_name,
              n.event_type, n.target_type, n.target_id, n.safe_summary,
              n.metadata_json, n.read_at, n.created_at, n.updated_at
       FROM app.notifications n
       LEFT JOIN app.users u ON u.id = n.actor_user_id
       WHERE n.recipient_user_id = $1::uuid
         AND (n.actor_user_id IS NULL OR NOT (n.actor_user_id = ANY($2::uuid[])))
         AND (u.id IS NULL OR u.account_status IN ('active', 'restricted'))
       ORDER BY n.updated_at DESC
       LIMIT $3`,
      [session.userId, blockedIds, Math.min(limit * 2, 100)],
    );

    // Live visibility revalidation: verify the referenced target still exists & is visible to the viewer!
    // Never leaks deleted/quarantined/blocked/private body text.
    const safeItems = [];
    for (const r of res.rows) {
      if (safeItems.length >= limit) break;

      let stillVisible = true;
      if (r.target_type === "post") {
        const p = await this.dbHandle.pool.query<{
          author_user_id: string;
          visibility: string;
          status: string;
        }>(`SELECT author_user_id, visibility, status FROM app.posts WHERE id = $1::uuid LIMIT 1`, [
          r.target_id,
        ]);
        const row = p.rows[0];
        if (!row) {
          stillVisible = false;
        } else {
          const dec = await this.visibilityPolicy.canViewContent({
            authorUserId: row.author_user_id,
            viewerUserId: session.userId,
            visibility: row.visibility as SocialContentVisibility,
            status: row.status,
            now,
          });
          stillVisible = dec.allowed;
        }
      } else if (r.target_type === "blog_entry") {
        const b = await this.dbHandle.pool.query<{
          author_user_id: string;
          visibility: string;
          status: string;
        }>(`SELECT author_user_id, visibility, status FROM app.blogs WHERE id = $1::uuid LIMIT 1`, [
          r.target_id,
        ]);
        const row = b.rows[0];
        if (!row) {
          stillVisible = false;
        } else {
          const dec = await this.visibilityPolicy.canViewContent({
            authorUserId: row.author_user_id,
            viewerUserId: session.userId,
            visibility: row.visibility as SocialContentVisibility,
            status: row.status,
            now,
          });
          stillVisible = dec.allowed;
        }
      } else if (r.target_type === "bulletin") {
        const bul = await this.dbHandle.pool.query<{
          author_user_id: string;
          visibility: string;
          status: string;
          expires_at: Date | null;
        }>(
          `SELECT author_user_id, visibility, status, expires_at FROM app.bulletins WHERE id = $1::uuid LIMIT 1`,
          [r.target_id],
        );
        const row = bul.rows[0];
        if (
          !row ||
          (row.expires_at &&
            new Date(row.expires_at).getTime() <= now.getTime() &&
            row.author_user_id !== session.userId)
        ) {
          stillVisible = false;
        } else {
          const dec = await this.visibilityPolicy.canViewContent({
            authorUserId: row.author_user_id,
            viewerUserId: session.userId,
            visibility: row.visibility as SocialContentVisibility,
            status: row.status,
            now,
          });
          stillVisible = dec.allowed;
        }
      } else if (r.target_type === "comment") {
        // H-3: Revalidate comment AND parent target visibility/expiry/blocks
        const cRes = await this.dbHandle.pool.query<{
          author_user_id: string;
          status: string;
          target_type: string;
          target_id: string;
        }>(
          `SELECT author_user_id, status, target_type, target_id
           FROM app.content_comments
           WHERE id = $1::uuid
           LIMIT 1`,
          [r.target_id],
        );
        const cRow = cRes.rows[0];
        if (!cRow || cRow.status !== "published" || blockedIds.includes(cRow.author_user_id)) {
          stillVisible = false;
        } else if (cRow.target_type === "post") {
          const p = await this.dbHandle.pool.query<{
            author_user_id: string;
            visibility: string;
            status: string;
          }>(
            `SELECT author_user_id, visibility, status FROM app.posts WHERE id = $1::uuid LIMIT 1`,
            [cRow.target_id],
          );
          const pr = p.rows[0];
          stillVisible = pr
            ? (
                await this.visibilityPolicy.canViewContent({
                  authorUserId: pr.author_user_id,
                  viewerUserId: session.userId,
                  visibility: pr.visibility as SocialContentVisibility,
                  status: pr.status,
                  now,
                })
              ).allowed
            : false;
        } else if (cRow.target_type === "blog_entry") {
          const b = await this.dbHandle.pool.query<{
            author_user_id: string;
            visibility: string;
            status: string;
          }>(
            `SELECT author_user_id, visibility, status FROM app.blogs WHERE id = $1::uuid LIMIT 1`,
            [cRow.target_id],
          );
          const br = b.rows[0];
          stillVisible = br
            ? (
                await this.visibilityPolicy.canViewContent({
                  authorUserId: br.author_user_id,
                  viewerUserId: session.userId,
                  visibility: br.visibility as SocialContentVisibility,
                  status: br.status,
                  now,
                })
              ).allowed
            : false;
        } else if (cRow.target_type === "bulletin") {
          const bul = await this.dbHandle.pool.query<{
            author_user_id: string;
            visibility: string;
            status: string;
            expires_at: Date | null;
          }>(
            `SELECT author_user_id, visibility, status, expires_at FROM app.bulletins WHERE id = $1::uuid LIMIT 1`,
            [cRow.target_id],
          );
          const br = bul.rows[0];
          if (
            !br ||
            (br.expires_at &&
              new Date(br.expires_at).getTime() <= now.getTime() &&
              br.author_user_id !== session.userId)
          ) {
            stillVisible = false;
          } else {
            stillVisible = (
              await this.visibilityPolicy.canViewContent({
                authorUserId: br.author_user_id,
                viewerUserId: session.userId,
                visibility: br.visibility as SocialContentVisibility,
                status: br.status,
                now,
              })
            ).allowed;
          }
        }
      }

      if (!stillVisible) continue;

      const meta = (r.metadata_json ?? {}) as Record<string, unknown>;
      const linkPath =
        typeof meta.linkPath === "string"
          ? meta.linkPath
          : r.target_type === "post"
            ? `/posts/${r.target_id}`
            : r.target_type === "blog_entry"
              ? `/blog/${r.target_id}`
              : r.target_type === "bulletin"
                ? `/bulletins/${r.target_id}`
                : "/notifications";

      const aggregateCount =
        typeof meta.count === "number"
          ? meta.count
          : typeof meta.aggregateCount === "number"
            ? meta.aggregateCount
            : 1;

      safeItems.push({
        id: r.id,
        eventType: r.event_type,
        targetType: r.target_type,
        targetId: r.target_id,
        aggregateCount,
        title: r.safe_summary,
        linkPath,
        isRead: r.read_at !== null,
        actor: r.actor_user_id
          ? {
              id: r.actor_user_id,
              username: r.actor_username ?? "",
              displayName: r.actor_display_name ?? "",
            }
          : null,
        updatedAt: new Date(r.updated_at).toISOString(),
      });
    }

    const totalUnreadRes = await this.dbHandle.pool.query<{ n: number }>(
      `SELECT count(*)::int AS n
       FROM app.notifications n
       LEFT JOIN app.users u ON u.id = n.actor_user_id
       WHERE n.recipient_user_id = $1::uuid
         AND n.read_at IS NULL
         AND (n.actor_user_id IS NULL OR NOT (n.actor_user_id = ANY($2::uuid[])))
         AND (u.id IS NULL OR u.account_status IN ('active', 'restricted'))`,
      [session.userId, blockedIds],
    );
    const invisibleUnreadInWindow =
      res.rows.filter((r) => r.read_at === null).length - safeItems.filter((i) => !i.isRead).length;
    const unreadCount = Math.max(
      safeItems.filter((i) => !i.isRead).length,
      Number(totalUnreadRes.rows[0]?.n ?? 0) - Math.max(0, invisibleUnreadInWindow),
    );
    return { unreadCount, items: safeItems };
  }

  async markNotificationsRead(
    session: ValidatedSessionContext,
    input: { notificationIds?: string[]; markAll?: boolean },
    now: Date = new Date(),
  ) {
    if (input.markAll) {
      await this.dbHandle.db
        .update(notifications)
        .set({ readAt: now, updatedAt: now })
        .where(
          and(
            eq(notifications.recipientUserId, session.userId),
            sql`${notifications.readAt} IS NULL`,
          ),
        );
      return { markedAll: true };
    }

    const ids = input.notificationIds ?? [];
    if (ids.length > 0) {
      await this.dbHandle.db
        .update(notifications)
        .set({ readAt: now, updatedAt: now })
        .where(
          and(eq(notifications.recipientUserId, session.userId), inArray(notifications.id, ids)),
        );
    }
    return { markedIds: ids };
  }

  async getNotificationPreferences(session: ValidatedSessionContext) {
    const [prefs] = await this.dbHandle.db
      .select()
      .from(notificationPreferences)
      .where(eq(notificationPreferences.userId, session.userId))
      .limit(1);

    return {
      notifyComments: prefs?.inAppComments ?? true,
      notifyReplies: prefs?.inAppComments ?? true,
      notifyReactions: prefs?.inAppReactions ?? true,
      notifyBlogSubscriptions: prefs?.inAppBlogs ?? true,
      notifyBulletins: prefs?.inAppBulletins ?? true,
      notifyFriendActivity: prefs?.inAppModeration ?? true,
      notifyPrivateMail: prefs?.inAppPrivateMail ?? true,
      notifyInstantMessages: prefs?.inAppInstantMessages ?? true,
      notifyGroupChats: prefs?.inAppGroupChats ?? true,
      notifyCommunities: prefs?.inAppCommunities ?? true,
      notifyProgression: prefs?.inAppProgression ?? true,
      emailPrivateMail: prefs?.emailPrivateMail ?? false,
      emailCommunities: prefs?.emailCommunities ?? false,
    };
  }

  async updateNotificationPreferences(
    session: ValidatedSessionContext,
    input: Partial<{
      notifyComments: boolean;
      notifyReplies: boolean;
      notifyReactions: boolean;
      notifyBlogSubscriptions: boolean;
      notifyBulletins: boolean;
      notifyFriendActivity: boolean;
      notifyPrivateMail: boolean;
      notifyInstantMessages: boolean;
      notifyGroupChats: boolean;
      notifyCommunities: boolean;
      notifyProgression: boolean;
      emailPrivateMail: boolean;
      emailCommunities: boolean;
    }>,
    now: Date = new Date(),
  ) {
    const current = await this.getNotificationPreferences(session);
    const next = {
      notifyComments: input.notifyComments ?? current.notifyComments,
      notifyReplies: input.notifyReplies ?? current.notifyReplies,
      notifyReactions: input.notifyReactions ?? current.notifyReactions,
      notifyBlogSubscriptions: input.notifyBlogSubscriptions ?? current.notifyBlogSubscriptions,
      notifyBulletins: input.notifyBulletins ?? current.notifyBulletins,
      notifyFriendActivity: input.notifyFriendActivity ?? current.notifyFriendActivity,
      notifyPrivateMail: input.notifyPrivateMail ?? current.notifyPrivateMail,
      notifyInstantMessages: input.notifyInstantMessages ?? current.notifyInstantMessages,
      notifyGroupChats: input.notifyGroupChats ?? current.notifyGroupChats,
      notifyCommunities: input.notifyCommunities ?? current.notifyCommunities,
      notifyProgression: input.notifyProgression ?? current.notifyProgression,
      emailPrivateMail: input.emailPrivateMail ?? current.emailPrivateMail,
      emailCommunities: input.emailCommunities ?? current.emailCommunities,
    };

    await this.dbHandle.db
      .insert(notificationPreferences)
      .values({
        userId: session.userId,
        inAppComments: next.notifyComments,
        inAppReactions: next.notifyReactions,
        inAppBlogs: next.notifyBlogSubscriptions,
        inAppBulletins: next.notifyBulletins,
        inAppModeration: next.notifyFriendActivity,
        inAppPrivateMail: next.notifyPrivateMail,
        inAppInstantMessages: next.notifyInstantMessages,
        inAppGroupChats: next.notifyGroupChats,
        inAppCommunities: next.notifyCommunities,
        inAppProgression: next.notifyProgression,
        emailPrivateMail: next.emailPrivateMail,
        emailCommunities: next.emailCommunities,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: notificationPreferences.userId,
        set: {
          inAppComments: next.notifyComments,
          inAppReactions: next.notifyReactions,
          inAppBlogs: next.notifyBlogSubscriptions,
          inAppBulletins: next.notifyBulletins,
          inAppModeration: next.notifyFriendActivity,
          inAppPrivateMail: next.notifyPrivateMail,
          inAppInstantMessages: next.notifyInstantMessages,
          inAppGroupChats: next.notifyGroupChats,
          inAppCommunities: next.notifyCommunities,
          inAppProgression: next.notifyProgression,
          emailPrivateMail: next.emailPrivateMail,
          emailCommunities: next.emailCommunities,
          updatedAt: now,
        },
      });

    return next;
  }
}
