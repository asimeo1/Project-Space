import { createHmac, randomBytes } from "node:crypto";
import { HttpStatus } from "@nestjs/common";
import type { ServerConfig } from "@retro-social/config";
import {
  blogCategories,
  blogDrafts,
  blogEngagementFraudSignals,
  blogKudos,
  blogKudosToggleEvents,
  blogReadingAggregates,
  blogReadingSignalDedupes,
  blogRevisions,
  blogs,
  blogSubscriptions,
  mediaObjects,
  moderationItems,
  savedBlogs,
  seedPhase6Catalogue,
  userBlogPreferences,
  users,
} from "@retro-social/db";
import {
  and,
  desc,
  eq,
  inArray,
  sql,
  withTransaction,
  type DbHandle,
} from "@retro-social/db/client";
import { extractHashtags, sanitizeBlogHtml } from "@retro-social/moderation";
import { AuthApiError } from "../auth/auth.errors.js";
import { enqueueProgressionEventSafe } from "../progression/progression-hooks.js";
import type { ValidatedSessionContext } from "../auth/session.service.js";
import { ModerationGatewayService } from "../moderation/moderation-gateway.service.js";
import { RbacService } from "../rbac/rbac.service.js";
import { AccountEnforcementService } from "../safety/account-enforcement.service.js";
import {
  ContentVisibilityPolicyService,
  type SocialContentVisibility,
} from "./content-visibility.service.js";
import { RemovalPropagationService } from "./removal-propagation.service.js";
import { applyPhase6SocialModerationOutcomeInTx } from "./social-promotion.js";

export type BlogDiscoveryTab =
  | "top"
  | "recent"
  | "rising"
  | "featured"
  | "for_you"
  | "subscriptions"
  | "my_blogs"
  | "saved"
  | "drafts";

export type BlogTimeframe = "24h" | "7d" | "30d" | "all";
export type BlogCommentPolicy = "everyone" | "friends_only" | "off";

function escapeIlike(raw: string): string {
  return raw.replace(/[\\%_]/g, (m) => `\\${m}`);
}

function makeSlug(title: string): string {
  const base = title
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  const suffix = randomBytes(3).toString("hex");
  return `${base || "entry"}-${suffix}`;
}

export class BlogsService {
  private seededOnce = false;

  constructor(
    private readonly dbHandle: DbHandle,
    private readonly config: ServerConfig,
    private readonly visibilityPolicy: ContentVisibilityPolicyService,
    private readonly removalPropagation: RemovalPropagationService,
    private readonly moderationGateway: ModerationGatewayService,
    private readonly enforcementService: AccountEnforcementService,
    private readonly rbacService: RbacService,
  ) {}

  async ensureCatalogueSeeded(): Promise<void> {
    if (this.seededOnce) {
      // Quick sanity check in case test DB was truncated between tests
      const check = await this.dbHandle.pool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM app.blog_categories`,
      );
      if ((check.rows[0]?.n ?? 0) >= 41) return;
    }
    await seedPhase6Catalogue(this.dbHandle.pool);
    this.seededOnce = true;
  }

  async listCategories() {
    await this.ensureCatalogueSeeded();
    const rows = await this.dbHandle.db
      .select()
      .from(blogCategories)
      .where(eq(blogCategories.isActive, true))
      .orderBy(blogCategories.sortOrder);

    const groupsMap = new Map<
      string,
      {
        groupKey: string;
        groupLabel: string;
        categories: Array<{
          id: string;
          slug: string;
          name: string;
          description: string;
          qualityProfileKey: string;
          isStaffOnly: boolean;
          sortOrder: number;
        }>;
      }
    >();

    for (const r of rows) {
      const g = groupsMap.get(r.groupKey) ?? {
        groupKey: r.groupKey,
        groupLabel: r.groupLabel,
        categories: [],
      };
      g.categories.push({
        id: r.id,
        slug: r.slug,
        name: r.name,
        description: r.description,
        qualityProfileKey: r.qualityProfileKey,
        isStaffOnly: r.isStaffOnly,
        sortOrder: r.sortOrder,
      });
      groupsMap.set(r.groupKey, g);
    }

    return {
      total: rows.length,
      groups: Array.from(groupsMap.values()),
      categories: rows.map((r) => ({
        id: r.id,
        slug: r.slug,
        name: r.name,
        groupKey: r.groupKey,
        groupLabel: r.groupLabel,
        description: r.description,
        qualityProfileKey: r.qualityProfileKey,
        isStaffOnly: r.isStaffOnly,
        sortOrder: r.sortOrder,
      })),
    };
  }

  private async resolveCategory(slugOrId: string) {
    await this.ensureCatalogueSeeded();
    const trimmed = slugOrId.trim();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed);
    const [row] = await this.dbHandle.db
      .select()
      .from(blogCategories)
      .where(isUuid ? eq(blogCategories.id, trimmed) : eq(blogCategories.slug, trimmed))
      .limit(1);

    if (!row || !row.isActive) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_BLOG_CATEGORY",
        message: "Selected blog category is invalid or inactive.",
      });
    }
    return row;
  }

  private async getApprovedAuthorMediaSet(
    authorUserId: string,
    candidateIds: readonly string[],
  ): Promise<Set<string>> {
    const unique = Array.from(new Set(candidateIds.filter(Boolean)));
    if (unique.length === 0) return new Set();
    // M-10: Cross-check BOTH media_objects.upload_state='approved' AND moderation_items.lifecycle_state='approved'
    const rows = await this.dbHandle.db
      .select({ id: mediaObjects.id })
      .from(mediaObjects)
      .innerJoin(moderationItems, eq(moderationItems.id, mediaObjects.moderationItemId))
      .where(
        and(
          inArray(mediaObjects.id, unique),
          eq(mediaObjects.ownerUserId, authorUserId),
          eq(mediaObjects.uploadState, "approved"),
          eq(moderationItems.lifecycleState, "approved"),
        ),
      );
    return new Set(rows.map((r) => r.id.toLowerCase()));
  }

  private async getAllApprovedAuthorMediaSet(authorUserId: string): Promise<Set<string>> {
    const rows = await this.dbHandle.db
      .select({ id: mediaObjects.id })
      .from(mediaObjects)
      .innerJoin(moderationItems, eq(moderationItems.id, mediaObjects.moderationItemId))
      .where(
        and(
          eq(mediaObjects.ownerUserId, authorUserId),
          eq(mediaObjects.uploadState, "approved"),
          eq(moderationItems.lifecycleState, "approved"),
        ),
      );
    return new Set(rows.map((r) => r.id.toLowerCase()));
  }

  // ==================== DRAFTS ====================

  async listDrafts(session: ValidatedSessionContext) {
    const rows = await this.dbHandle.db
      .select()
      .from(blogDrafts)
      .where(eq(blogDrafts.authorUserId, session.userId))
      .orderBy(desc(blogDrafts.updatedAt));

    return {
      drafts: rows.map((d) => ({
        id: d.id,
        blogId: d.blogId,
        title: d.title,
        categoryId: d.categoryId,
        rawHtml: d.bodyHtml,
        moodText: d.moodText,
        coverMediaId: d.coverMediaId,
        visibility: d.visibility as SocialContentVisibility,
        commentPolicy: d.commentPolicy as BlogCommentPolicy,
        tags: (d.tagsJson as string[]) ?? [],
        scheduledPublishAt: null,
        updatedAt: d.updatedAt.toISOString(),
      })),
    };
  }

  async createDraft(
    session: ValidatedSessionContext,
    input: {
      blogId?: string | null;
      title?: string;
      categoryId?: string | null;
      rawHtml?: string;
      moodText?: string | null;
      coverMediaId?: string | null;
      visibility?: SocialContentVisibility;
      commentPolicy?: BlogCommentPolicy;
      tags?: string[];
      scheduledPublishAt?: string | null;
    },
    now: Date = new Date(),
  ) {
    // M-11: Enforce account standing before persisting drafts
    await this.enforcementService.assertCapabilityAllowed(session.userId, "blogs_and_forums", now);
    const [created] = await this.dbHandle.db
      .insert(blogDrafts)
      .values({
        authorUserId: session.userId,
        blogId: input.blogId ?? null,
        title: (input.title ?? "").slice(0, 180),
        categoryId: input.categoryId ?? null,
        bodyHtml: (input.rawHtml ?? "").slice(0, 128 * 1024),
        moodText: input.moodText ? input.moodText.trim().slice(0, 80) : null,
        coverMediaId: input.coverMediaId ?? null,
        visibility: input.visibility ?? "friends_only",
        commentPolicy: input.commentPolicy ?? "everyone",
        tagsJson: (input.tags ?? []).slice(0, 8),
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    return {
      draft: {
        id: created!.id,
        blogId: created!.blogId,
        title: created!.title,
        categoryId: created!.categoryId,
        rawHtml: created!.bodyHtml,
        moodText: created!.moodText,
        coverMediaId: created!.coverMediaId,
        visibility: created!.visibility,
        commentPolicy: created!.commentPolicy,
        tags: (created!.tagsJson as string[]) ?? [],
        scheduledPublishAt: null,
        updatedAt: created!.updatedAt.toISOString(),
      },
    };
  }

  async updateDraft(
    session: ValidatedSessionContext,
    draftId: string,
    input: {
      title?: string;
      categoryId?: string | null;
      rawHtml?: string;
      moodText?: string | null;
      coverMediaId?: string | null;
      visibility?: SocialContentVisibility;
      commentPolicy?: BlogCommentPolicy;
      tags?: string[];
      scheduledPublishAt?: string | null;
    },
    now: Date = new Date(),
  ) {
    // M-11: Enforce account standing before updating drafts
    await this.enforcementService.assertCapabilityAllowed(session.userId, "blogs_and_forums", now);
    const [existing] = await this.dbHandle.db
      .select()
      .from(blogDrafts)
      .where(and(eq(blogDrafts.id, draftId), eq(blogDrafts.authorUserId, session.userId)))
      .limit(1);

    if (!existing) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "DRAFT_NOT_FOUND",
        message: "Blog draft not found.",
      });
    }

    const [updated] = await this.dbHandle.db
      .update(blogDrafts)
      .set({
        title: input.title !== undefined ? input.title.slice(0, 180) : existing.title,
        categoryId: input.categoryId !== undefined ? input.categoryId : existing.categoryId,
        bodyHtml:
          input.rawHtml !== undefined ? input.rawHtml.slice(0, 128 * 1024) : existing.bodyHtml,
        moodText:
          input.moodText !== undefined
            ? input.moodText
              ? input.moodText.trim().slice(0, 80)
              : null
            : existing.moodText,
        coverMediaId: input.coverMediaId !== undefined ? input.coverMediaId : existing.coverMediaId,
        visibility: input.visibility ?? existing.visibility,
        commentPolicy: input.commentPolicy ?? existing.commentPolicy,
        tagsJson: input.tags !== undefined ? input.tags.slice(0, 8) : existing.tagsJson,
        updatedAt: now,
      })
      .where(eq(blogDrafts.id, draftId))
      .returning();

    return {
      draft: {
        id: updated!.id,
        title: updated!.title,
        categoryId: updated!.categoryId,
        rawHtml: updated!.bodyHtml,
        moodText: updated!.moodText,
        coverMediaId: updated!.coverMediaId,
        visibility: updated!.visibility,
        commentPolicy: updated!.commentPolicy,
        tags: (updated!.tagsJson as string[]) ?? [],
        scheduledPublishAt: null,
        updatedAt: updated!.updatedAt.toISOString(),
      },
    };
  }

  async deleteDraft(session: ValidatedSessionContext, draftId: string) {
    await this.dbHandle.db
      .delete(blogDrafts)
      .where(and(eq(blogDrafts.id, draftId), eq(blogDrafts.authorUserId, session.userId)));
    return { deleted: true, draftId };
  }

  // ==================== CREATE / EDIT / DELETE / SCHEDULE / REVISIONS ====================

  async createBlog(
    session: ValidatedSessionContext,
    input: {
      title: string;
      categorySlugOrId: string;
      bodyHtml: string;
      moodText?: string | null;
      coverMediaId?: string | null;
      visibility: SocialContentVisibility;
      commentPolicy?: BlogCommentPolicy;
      tags?: string[];
      hashtags?: string[];
      scheduledPublishAt?: string | null;
      draftId?: string | null;
    },
    now: Date = new Date(),
  ) {
    await this.enforcementService.assertCapabilityAllowed(session.userId, "blogs_and_forums", now);

    const title = input.title.trim();
    if (title.length < 2 || title.length > 180) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_BLOG_TITLE",
        message: "Blog title must be between 2 and 180 characters.",
      });
    }

    const category = await this.resolveCategory(input.categorySlugOrId);

    // Enforce RBAC for staff-only Official Announcements (#41)
    let isOfficial = false;
    if (category.isStaffOnly) {
      const authz = await this.rbacService.getLiveAuthorizationSnapshot(
        this.dbHandle.db,
        session.userId,
      );
      if (
        !authz.isStaff ||
        session.sessionPrivilegeTier !== "staff" ||
        !authz.permissions.has("blogs.official.publish")
      ) {
        throw new AuthApiError({
          statusCode: HttpStatus.FORBIDDEN,
          code: "OFFICIAL_ANNOUNCEMENTS_STAFF_ONLY",
          message:
            "Only authorised staff with blogs.official.publish may publish Official Announcements.",
        });
      }
      isOfficial = true;
    }

    // Validate cover media ownership & approval
    let coverMediaId: string | null = null;
    if (input.coverMediaId) {
      const approvedCoverSet = await this.getApprovedAuthorMediaSet(session.userId, [
        input.coverMediaId,
      ]);
      if (!approvedCoverSet.has(input.coverMediaId.toLowerCase())) {
        throw new AuthApiError({
          statusCode: HttpStatus.BAD_REQUEST,
          code: "INVALID_COVER_MEDIA",
          message: "Cover image must be an approved image uploaded by your account.",
        });
      }
      coverMediaId = input.coverMediaId;
    }

    // Sanitize HTML strictly via parse5 with author-owned approved media allowlist
    const approvedAuthorMedia = await this.getAllApprovedAuthorMediaSet(session.userId);
    const sanitized = sanitizeBlogHtml(input.bodyHtml, {
      allowedMediaIds: approvedAuthorMedia,
      linkContext: isOfficial ? "official_announcement" : "general_ugc",
      officialPlatformHosts: this.config.moderation.officialPlatformHosts,
    });

    if (!sanitized.sanitizedHtml) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "EMPTY_BLOG_BODY",
        message: "Blog entry body cannot be empty after sanitization.",
      });
    }

    const moodText = input.moodText ? input.moodText.trim().slice(0, 80) : null;
    const commentPolicy: BlogCommentPolicy = input.commentPolicy ?? "everyone";
    const explicitHashtags = input.hashtags ?? input.tags ?? [];
    const extractedHashtags = extractHashtags(`${title} ${sanitized.plainText}`, explicitHashtags);
    const normalizedHashtags = extractedHashtags.map((t) => t.normalized);
    const cleanTags = Array.from(
      new Set(
        (input.tags ?? [])
          .map((t) => t.trim().replace(/^#+/, "").slice(0, 40))
          .filter((t) => t.length > 0),
      ),
    ).slice(0, 8);

    let scheduledDate: Date | null = null;
    let scheduleStatus: "none" | "scheduled" = "none";
    if (input.scheduledPublishAt) {
      const parsed = new Date(input.scheduledPublishAt);
      if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= now.getTime() + 30_000) {
        throw new AuthApiError({
          statusCode: HttpStatus.BAD_REQUEST,
          code: "INVALID_SCHEDULE_TIME",
          message: "Scheduled publish time must be in the future.",
        });
      }
      scheduledDate = parsed;
      scheduleStatus = "scheduled";
    }

    const slug = makeSlug(title);

    const created = await withTransaction(this.dbHandle.db, async (tx) => {
      const [blog] = await tx
        .insert(blogs)
        .values({
          slug,
          authorUserId: session.userId,
          categoryId: category.id,
          title,
          excerpt: sanitized.excerpt,
          sanitizedHtml: "",
          plainText: "",
          contentSha256: sanitized.contentSha256,
          simhash64: sanitized.simhash64,
          moodText,
          coverMediaId,
          visibility: input.visibility,
          commentPolicy,
          status: scheduleStatus === "scheduled" ? "scheduled" : "pending_moderation",
          qualityState: "pending",
          isOfficial,
          latestRevisionNumber: 1,
          estimatedReadMinutes: sanitized.readingTimeMinutes,
          scheduledPublishAt: scheduledDate,
          scheduleStatus,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      const [rev] = await tx
        .insert(blogRevisions)
        .values({
          blogId: blog!.id,
          authorUserId: session.userId,
          revisionNumber: 1,
          title,
          categoryId: category.id,
          rawHtml: input.bodyHtml.slice(0, 128 * 1024),
          excerpt: sanitized.excerpt,
          sanitizedHtml: sanitized.sanitizedHtml,
          plainText: sanitized.plainText,
          contentSha256: sanitized.contentSha256,
          simhash64: sanitized.simhash64,
          moodText,
          coverMediaId,
          visibility: input.visibility,
          commentPolicy,
          hashtagsJson: normalizedHashtags,
          tagsJson: cleanTags.length > 0 ? cleanTags : normalizedHashtags,
          inlineMediaIdsJson: sanitized.inlineMediaIds,
          status: "pending_moderation",
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      return { blogId: blog!.id, slug: blog!.slug, revisionId: rev!.id };
    });

    // C-1: Unique per-revision externalRefId prevents collisions across edits
    const moderationRes = await this.moderationGateway.submitContentForModeration(
      session,
      {
        contentType: "blog",
        externalRefId: `blog:${created.blogId}:rev:1`,
        text: `${title}\n${sanitized.plainText}${moodText ? `\nMood: ${moodText}` : ""}`,
        visibilityScope: input.visibility,
        assessSynchronously: true,
      },
      now,
    );

    await withTransaction(this.dbHandle.db, async (tx) => {
      await tx
        .update(blogRevisions)
        .set({ moderationItemId: moderationRes.itemId })
        .where(eq(blogRevisions.id, created.revisionId));

      await applyPhase6SocialModerationOutcomeInTx(tx, {
        moderationItemId: moderationRes.itemId,
        targetState: moderationRes.lifecycleState,
        now,
        blogQualityProviderMode: this.config.moderation.blogQualityProviderMode,
        appEnv: this.config.public.appEnv,
      });

      if (input.draftId) {
        await tx
          .delete(blogDrafts)
          .where(
            and(eq(blogDrafts.id, input.draftId), eq(blogDrafts.authorUserId, session.userId)),
          );
      }
    });

    const blog = await this.getBlogBySlugOrId(session, created.blogId, now);
    return {
      blog,
      moderationState: moderationRes.lifecycleState,
      diagnostics: sanitized.diagnostics,
    };
  }

  async editBlog(
    session: ValidatedSessionContext,
    blogId: string,
    input: {
      title?: string;
      categorySlugOrId?: string;
      bodyHtml?: string;
      moodText?: string | null;
      coverMediaId?: string | null;
      visibility?: SocialContentVisibility;
      commentPolicy?: BlogCommentPolicy;
      tags?: string[];
      hashtags?: string[];
    },
    now: Date = new Date(),
  ) {
    await this.enforcementService.assertCapabilityAllowed(session.userId, "blogs_and_forums", now);

    const [existing] = await this.dbHandle.db
      .select()
      .from(blogs)
      .where(eq(blogs.id, blogId))
      .limit(1);

    if (
      !existing ||
      existing.status === "deleted" ||
      existing.status === "removed" ||
      existing.status === "quarantined" ||
      existing.status === "rejected"
    ) {
      throw new AuthApiError({
        statusCode:
          existing && (existing.status === "quarantined" || existing.status === "rejected")
            ? HttpStatus.FORBIDDEN
            : HttpStatus.NOT_FOUND,
        code:
          existing && (existing.status === "quarantined" || existing.status === "rejected")
            ? "BLOG_EDIT_FORBIDDEN_STATE"
            : "BLOG_NOT_FOUND",
        message:
          existing && (existing.status === "quarantined" || existing.status === "rejected")
            ? "Moderated or rejected blog entries cannot be self-edited."
            : "Blog entry not found.",
      });
    }
    if (existing.authorUserId !== session.userId) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "BLOG_OWNERSHIP_DENIED",
        message: "You can only edit your own blog entries.",
      });
    }

    const nextTitle = input.title !== undefined ? input.title.trim() : existing.title;
    if (nextTitle.length < 2 || nextTitle.length > 180) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_BLOG_TITLE",
        message: "Blog title must be between 2 and 180 characters.",
      });
    }

    let nextCategoryId = existing.categoryId;
    let isOfficial = existing.isOfficial;
    if (input.categorySlugOrId) {
      const cat = await this.resolveCategory(input.categorySlugOrId);
      if (cat.isStaffOnly) {
        const authz = await this.rbacService.getLiveAuthorizationSnapshot(
          this.dbHandle.db,
          session.userId,
        );
        if (
          !authz.isStaff ||
          session.sessionPrivilegeTier !== "staff" ||
          !authz.permissions.has("blogs.official.publish")
        ) {
          throw new AuthApiError({
            statusCode: HttpStatus.FORBIDDEN,
            code: "OFFICIAL_ANNOUNCEMENTS_STAFF_ONLY",
            message: "Only authorised staff may assign Official Announcements.",
          });
        }
        isOfficial = true;
      } else {
        isOfficial = false;
      }
      nextCategoryId = cat.id;
    }

    const nextCoverMediaId =
      input.coverMediaId !== undefined ? input.coverMediaId : existing.coverMediaId;
    if (nextCoverMediaId && nextCoverMediaId !== existing.coverMediaId) {
      const ok = await this.getApprovedAuthorMediaSet(session.userId, [nextCoverMediaId]);
      if (!ok.has(nextCoverMediaId.toLowerCase())) {
        throw new AuthApiError({
          statusCode: HttpStatus.BAD_REQUEST,
          code: "INVALID_COVER_MEDIA",
          message: "Cover image must be an approved image uploaded by your account.",
        });
      }
    }

    const approvedAuthorMedia = await this.getAllApprovedAuthorMediaSet(session.userId);
    const sanitized = sanitizeBlogHtml(input.bodyHtml ?? existing.sanitizedHtml, {
      allowedMediaIds: approvedAuthorMedia,
      linkContext: isOfficial ? "official_announcement" : "general_ugc",
      officialPlatformHosts: this.config.moderation.officialPlatformHosts,
    });

    const nextMood =
      input.moodText !== undefined
        ? input.moodText
          ? input.moodText.trim().slice(0, 80)
          : null
        : existing.moodText;
    const nextVisibility = (input.visibility ?? existing.visibility) as SocialContentVisibility;
    const nextCommentPolicy = (input.commentPolicy ?? existing.commentPolicy) as BlogCommentPolicy;
    const explicitHashtags = input.hashtags ?? input.tags ?? [];
    const normalizedHashtags = extractHashtags(
      `${nextTitle} ${sanitized.plainText}`,
      explicitHashtags,
    ).map((t) => t.normalized);
    const cleanTags = Array.from(
      new Set(
        (input.tags ?? [])
          .map((t) => t.trim().replace(/^#+/, "").slice(0, 40))
          .filter((t) => t.length > 0),
      ),
    ).slice(0, 8);

    // H-11 & C-2: Lock parent blog row FOR UPDATE, re-verify mutable status, and allocate revision atomically
    const { revId, nextRevNum } = await withTransaction(this.dbHandle.db, async (tx) => {
      const locked = await tx.execute(sql`
        SELECT status, latest_revision_number FROM app.blogs WHERE id = ${blogId}::uuid FOR UPDATE
      `);
      const lockRow = locked.rows[0] as
        { status: string; latest_revision_number: number } | undefined;
      if (
        !lockRow ||
        lockRow.status === "deleted" ||
        lockRow.status === "removed" ||
        lockRow.status === "quarantined" ||
        lockRow.status === "rejected"
      ) {
        throw new AuthApiError({
          statusCode: HttpStatus.FORBIDDEN,
          code: "BLOG_EDIT_FORBIDDEN_STATE",
          message: "Blog entry cannot be edited in its current state.",
        });
      }
      const allocatedRevNum = Number(lockRow.latest_revision_number) + 1;
      await tx
        .update(blogs)
        .set({ latestRevisionNumber: allocatedRevNum, updatedAt: now })
        .where(eq(blogs.id, blogId));

      const [rev] = await tx
        .insert(blogRevisions)
        .values({
          blogId,
          authorUserId: session.userId,
          revisionNumber: allocatedRevNum,
          title: nextTitle,
          categoryId: nextCategoryId,
          rawHtml: (input.bodyHtml ?? existing.sanitizedHtml).slice(0, 128 * 1024),
          excerpt: sanitized.excerpt,
          sanitizedHtml: sanitized.sanitizedHtml,
          plainText: sanitized.plainText,
          contentSha256: sanitized.contentSha256,
          simhash64: sanitized.simhash64,
          moodText: nextMood,
          coverMediaId: nextCoverMediaId,
          visibility: nextVisibility,
          commentPolicy: nextCommentPolicy,
          hashtagsJson: normalizedHashtags,
          tagsJson: cleanTags.length > 0 ? cleanTags : normalizedHashtags,
          inlineMediaIdsJson: sanitized.inlineMediaIds,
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
        contentType: "blog",
        externalRefId: `blog:${blogId}:rev:${nextRevNum}`,
        text: `${nextTitle}\n${sanitized.plainText}${nextMood ? `\nMood: ${nextMood}` : ""}`,
        visibilityScope: nextVisibility,
        assessSynchronously: true,
      },
      now,
    );

    await withTransaction(this.dbHandle.db, async (tx) => {
      await tx
        .update(blogRevisions)
        .set({ moderationItemId: moderationRes.itemId })
        .where(eq(blogRevisions.id, revId));

      await applyPhase6SocialModerationOutcomeInTx(tx, {
        moderationItemId: moderationRes.itemId,
        targetState: moderationRes.lifecycleState,
        now,
        blogQualityProviderMode: this.config.moderation.blogQualityProviderMode,
        appEnv: this.config.public.appEnv,
      });
    });

    const updated = await this.getBlogBySlugOrId(session, blogId, now);
    return {
      blog: updated,
      moderationState: moderationRes.lifecycleState,
    };
  }

  async deleteBlog(session: ValidatedSessionContext, blogId: string, now: Date = new Date()) {
    const [existing] = await this.dbHandle.db
      .select({ id: blogs.id, authorUserId: blogs.authorUserId, status: blogs.status })
      .from(blogs)
      .where(eq(blogs.id, blogId))
      .limit(1);

    if (!existing || existing.status === "deleted") {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "BLOG_NOT_FOUND",
        message: "Blog entry not found.",
      });
    }
    if (existing.authorUserId !== session.userId) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "BLOG_OWNERSHIP_DENIED",
        message: "You can only delete your own blog entries.",
      });
    }

    await withTransaction(this.dbHandle.db, async (tx) => {
      await this.removalPropagation.propagateRemovalInTx(tx, {
        targetType: "blog_entry",
        targetId: blogId,
        newStatus: "deleted",
        now,
      });
    });
    return { deleted: true, blogId };
  }

  async listRevisions(session: ValidatedSessionContext, blogId: string) {
    const [blog] = await this.dbHandle.db
      .select({ id: blogs.id, authorUserId: blogs.authorUserId })
      .from(blogs)
      .where(eq(blogs.id, blogId))
      .limit(1);

    if (!blog || blog.authorUserId !== session.userId) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "BLOG_NOT_FOUND",
        message: "Blog entry not found.",
      });
    }

    const revs = await this.dbHandle.db
      .select()
      .from(blogRevisions)
      .where(eq(blogRevisions.blogId, blogId))
      .orderBy(desc(blogRevisions.revisionNumber));

    return {
      revisions: revs.map((r) => ({
        id: r.id,
        revisionNumber: r.revisionNumber,
        title: r.title,
        excerpt: r.excerpt,
        status: r.status,
        visibility: r.visibility,
        createdAt: r.createdAt.toISOString(),
      })),
    };
  }

  async restoreRevision(
    session: ValidatedSessionContext,
    blogId: string,
    revisionId: string,
    now: Date = new Date(),
  ) {
    const [rev] = await this.dbHandle.db
      .select()
      .from(blogRevisions)
      .where(and(eq(blogRevisions.id, revisionId), eq(blogRevisions.blogId, blogId)))
      .limit(1);

    if (!rev || rev.authorUserId !== session.userId) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "REVISION_NOT_FOUND",
        message: "Blog revision not found.",
      });
    }

    return this.editBlog(
      session,
      blogId,
      {
        title: rev.title,
        categorySlugOrId: rev.categoryId,
        bodyHtml: rev.sanitizedHtml,
        moodText: rev.moodText,
        coverMediaId: rev.coverMediaId,
        visibility: rev.visibility as SocialContentVisibility,
        commentPolicy: rev.commentPolicy as BlogCommentPolicy,
        tags: (rev.tagsJson as string[]) ?? [],
      },
      now,
    );
  }

  async cancelSchedule(session: ValidatedSessionContext, blogId: string, now: Date = new Date()) {
    const [existing] = await this.dbHandle.db
      .select({
        id: blogs.id,
        authorUserId: blogs.authorUserId,
        status: blogs.status,
        scheduleStatus: blogs.scheduleStatus,
      })
      .from(blogs)
      .where(eq(blogs.id, blogId))
      .limit(1);

    if (!existing || existing.authorUserId !== session.userId) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "BLOG_NOT_FOUND",
        message: "Blog entry not found.",
      });
    }
    if (existing.status !== "scheduled" || existing.scheduleStatus !== "scheduled") {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "BLOG_NOT_SCHEDULED",
        message: "Blog entry is not currently scheduled.",
      });
    }

    await this.dbHandle.db
      .update(blogs)
      .set({
        status: "draft",
        scheduleStatus: "cancelled",
        scheduledPublishAt: null,
        updatedAt: now,
      })
      .where(eq(blogs.id, blogId));

    return { blogId, scheduleStatus: "cancelled" };
  }

  // ==================== READ, DIRECTORY, KUDOS, SAVE, READING SIGNALS, SUBSCRIPTIONS ====================

  async getBlogBySlugOrId(
    session: ValidatedSessionContext | null,
    slugOrId: string,
    now: Date = new Date(),
  ) {
    await this.ensureCatalogueSeeded();
    const trimmed = slugOrId.trim();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed);

    const res = await this.dbHandle.pool.query<{
      id: string;
      slug: string;
      author_user_id: string;
      username: string;
      display_name: string;
      avatar_media_id: string | null;
      category_id: string;
      category_slug: string;
      category_name: string;
      category_group_label: string;
      title: string;
      excerpt: string;
      sanitized_html: string;
      plain_text: string;
      mood_text: string | null;
      cover_media_id: string | null;
      visibility: string;
      comment_policy: string;
      status: string;
      quality_state: string;
      quality_score: number;
      is_official: boolean;
      estimated_read_minutes: number;
      kudos_count: number;
      comments_count: number;
      saves_count: number;
      scheduled_publish_at: Date | null;
      schedule_status: string;
      published_at: Date | null;
      edited_at: Date | null;
      created_at: Date;
    }>(
      `SELECT b.id, b.slug, b.author_user_id, u.username, u.display_name, pr.avatar_media_id,
              b.category_id, bc.slug AS category_slug, bc.name AS category_name,
              bc.group_label AS category_group_label,
              b.title, b.excerpt, b.sanitized_html, b.plain_text, b.mood_text, b.cover_media_id,
              b.visibility, b.comment_policy, b.status, b.quality_state, b.quality_score,
              b.is_official, b.estimated_read_minutes, b.kudos_count, b.comments_count, b.saves_count,
              b.scheduled_publish_at, b.schedule_status, b.published_at, b.edited_at, b.created_at
       FROM app.blogs b
       INNER JOIN app.users u ON u.id = b.author_user_id
       LEFT JOIN app.profiles pr ON pr.user_id = b.author_user_id
       INNER JOIN app.blog_categories bc ON bc.id = b.category_id
       WHERE ${isUuid ? "b.id = $1::uuid" : "b.slug = $1"}
       LIMIT 1`,
      [trimmed],
    );

    const row = res.rows[0];
    if (!row) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "BLOG_NOT_FOUND",
        message: "Blog entry not found.",
      });
    }

    const viewerUserId = session?.userId ?? null;
    const decision = await this.visibilityPolicy.canViewContent({
      authorUserId: row.author_user_id,
      viewerUserId,
      visibility: row.visibility as SocialContentVisibility,
      status: row.status,
      now,
    });
    if (!decision.allowed) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "BLOG_NOT_FOUND",
        message: "Blog entry not found.",
      });
    }

    const blockedIds = viewerUserId
      ? await this.visibilityPolicy.getBlockedUserIds(viewerUserId)
      : [];

    const [tagsRes, kudosRow, savedRow, subRow, relatedRes] = await Promise.all([
      this.dbHandle.pool.query<{ normalized_tag: string }>(
        `SELECT h.normalized_tag
         FROM app.content_hashtags ch
         INNER JOIN app.hashtags h ON h.id = ch.hashtag_id
         WHERE ch.target_type = 'blog_entry' AND ch.target_id = $1::uuid AND h.status <> 'blocked'`,
        [row.id],
      ),
      viewerUserId
        ? this.dbHandle.db
            .select({ id: blogKudos.id })
            .from(blogKudos)
            .where(and(eq(blogKudos.blogId, row.id), eq(blogKudos.userId, viewerUserId)))
            .limit(1)
        : Promise.resolve([]),
      viewerUserId
        ? this.dbHandle.db
            .select({ blogId: savedBlogs.blogId })
            .from(savedBlogs)
            .where(and(eq(savedBlogs.blogId, row.id), eq(savedBlogs.userId, viewerUserId)))
            .limit(1)
        : Promise.resolve([]),
      viewerUserId && viewerUserId !== row.author_user_id
        ? this.dbHandle.db
            .select({ subscriberUserId: blogSubscriptions.subscriberUserId })
            .from(blogSubscriptions)
            .where(
              and(
                eq(blogSubscriptions.subscriberUserId, viewerUserId),
                eq(blogSubscriptions.authorUserId, row.author_user_id),
              ),
            )
            .limit(1)
        : Promise.resolve([]),
      // C-6: Filter relatedEntries by active standing & non-blocked, then pass through visibilityPolicy
      this.dbHandle.pool.query<{
        id: string;
        slug: string;
        author_user_id: string;
        title: string;
        username: string;
        display_name: string;
        published_at: Date | null;
      }>(
        `SELECT b.id, b.slug, b.author_user_id, b.title, u.username, u.display_name, b.published_at
         FROM app.blogs b
         INNER JOIN app.users u ON u.id = b.author_user_id
         WHERE b.category_id = $1::uuid
           AND b.id <> $2::uuid
           AND b.status = 'published'
           AND b.visibility = 'public'
           AND b.quality_state = 'approved_discoverable'
           AND u.account_status IN ('active', 'restricted')
           AND NOT (b.author_user_id = ANY($3::uuid[]))
         ORDER BY b.published_at DESC NULLS LAST
         LIMIT 12`,
        [row.category_id, row.id, blockedIds],
      ),
    ]);

    const visibleRelated = [];
    for (const r of relatedRes.rows) {
      if (visibleRelated.length >= 4) break;
      const relDec = await this.visibilityPolicy.canViewContent({
        authorUserId: r.author_user_id,
        viewerUserId,
        visibility: "public",
        status: "published",
        now,
      });
      if (!relDec.allowed) continue;
      visibleRelated.push({
        id: r.id,
        slug: r.slug,
        title: r.title,
        authorUsername: r.username,
        authorDisplayName: r.display_name,
        publishedAt: r.published_at ? new Date(r.published_at).toISOString() : null,
      });
    }

    return {
      id: row.id,
      slug: row.slug,
      title: row.title,
      excerpt: row.excerpt,
      sanitizedHtml: row.sanitized_html,
      moodText: row.mood_text,
      coverMediaId: row.cover_media_id,
      coverUrl: row.cover_media_id ? `/v1/media/${row.cover_media_id}/file` : null,
      visibility: row.visibility as SocialContentVisibility,
      commentPolicy: row.comment_policy as BlogCommentPolicy,
      status: row.status,
      qualityState: row.quality_state,
      isOfficial: row.is_official,
      estimatedReadMinutes: Number(row.estimated_read_minutes),
      kudosCount: Number(row.kudos_count),
      commentsCount: Number(row.comments_count),
      savesCount: Number(row.saves_count),
      hashtags: tagsRes.rows.map((t) => t.normalized_tag),
      author: {
        id: row.author_user_id,
        username: row.username,
        displayName: row.display_name,
        avatarUrl: row.avatar_media_id
          ? `/v1/media/${row.avatar_media_id}/file?variant=thumb`
          : null,
      },
      category: {
        id: row.category_id,
        slug: row.category_slug,
        name: row.category_name,
        groupLabel: row.category_group_label,
      },
      viewerHasKudos: kudosRow.length > 0,
      viewerSaved: savedRow.length > 0,
      viewerSubscribedAuthor: subRow.length > 0,
      isAuthor: viewerUserId === row.author_user_id,
      scheduledPublishAt: row.scheduled_publish_at
        ? new Date(row.scheduled_publish_at).toISOString()
        : null,
      scheduleStatus: row.schedule_status,
      publishedAt: row.published_at ? new Date(row.published_at).toISOString() : null,
      editedAt: row.edited_at ? new Date(row.edited_at).toISOString() : null,
      createdAt: new Date(row.created_at).toISOString(),
      relatedEntries: visibleRelated,
    };
  }

  async listBlogs(
    session: ValidatedSessionContext | null,
    params: {
      tab?: BlogDiscoveryTab;
      timeframe?: BlogTimeframe;
      category?: string;
      authorUsername?: string;
      q?: string;
      page?: number;
      limit?: number;
    },
    now: Date = new Date(),
  ) {
    await this.ensureCatalogueSeeded();
    const tab: BlogDiscoveryTab = params.tab ?? "top";
    const timeframe: BlogTimeframe = params.timeframe ?? "7d";
    const limit = Math.max(1, Math.min(params.limit ?? 15, 50));
    const page = Math.max(1, params.page ?? 1);
    const offset = (page - 1) * limit;
    const viewerUserId = session?.userId ?? null;

    if (
      (tab === "subscriptions" || tab === "my_blogs" || tab === "saved" || tab === "drafts") &&
      !viewerUserId
    ) {
      throw new AuthApiError({
        statusCode: HttpStatus.UNAUTHORIZED,
        code: "AUTH_REQUIRED",
        message: "Sign in to view this blog tab.",
      });
    }

    if (tab === "drafts" && viewerUserId) {
      const { drafts } = await this.listDrafts(session!);
      return { tab, timeframe, page, items: [], drafts };
    }

    const blockedIds = viewerUserId
      ? await this.visibilityPolicy.getBlockedUserIds(viewerUserId)
      : [];

    // Load user personalization preferences for For You tab (M-9: includes mutedAuthorIds + preferredCategoryIds)
    let excludedCategoryIds: string[] = [];
    let preferredCategoryIds: string[] = [];
    let mutedAuthorIds: string[] = [];
    let personalizationOptOut = false;
    if (viewerUserId) {
      const [prefs] = await this.dbHandle.db
        .select()
        .from(userBlogPreferences)
        .where(eq(userBlogPreferences.userId, viewerUserId))
        .limit(1);
      if (prefs) {
        personalizationOptOut = !prefs.personalizationEnabled;
        excludedCategoryIds = (prefs.mutedCategoryIdsJson as string[]) ?? [];
        preferredCategoryIds = (prefs.preferredCategoryIdsJson as string[]) ?? [];
        mutedAuthorIds = (prefs.mutedAuthorIdsJson as string[]) ?? [];
      }
    }

    const effectiveExcludedAuthors = Array.from(
      new Set([
        ...blockedIds,
        ...(tab === "for_you" && !personalizationOptOut ? mutedAuthorIds : []),
      ]),
    );

    const timeframeSince =
      timeframe === "24h"
        ? new Date(now.getTime() - 86_400_000).toISOString()
        : timeframe === "7d"
          ? new Date(now.getTime() - 7 * 86_400_000).toISOString()
          : timeframe === "30d"
            ? new Date(now.getTime() - 30 * 86_400_000).toISOString()
            : null;

    let categoryFilterId: string | null = null;
    if (params.category) {
      const cat = await this.resolveCategory(params.category);
      categoryFilterId = cat.id;
    }

    let authorFilterId: string | null = null;
    if (params.authorUsername) {
      const [u] = await this.dbHandle.db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.usernameNormalized, params.authorUsername.trim().toLowerCase()))
        .limit(1);
      if (!u) return { tab, timeframe, page, items: [] };
      authorFilterId = u.id;
    }

    const searchQ = params.q?.trim() || null;
    const escapedSearchLike = searchQ ? `%${escapeIlike(searchQ)}%` : null;
    const fetchLimit = Math.min(limit * 4, 200);

    let rowsRes;
    if (tab === "my_blogs" && viewerUserId) {
      rowsRes = await this.dbHandle.pool.query(
        `SELECT b.id, b.slug, b.author_user_id, u.username, u.display_name, pr.avatar_media_id,
                bc.id AS category_id, bc.slug AS category_slug, bc.name AS category_name,
                b.title, b.excerpt, b.mood_text, b.cover_media_id, b.visibility, b.status,
                b.quality_state, b.quality_score, b.is_official, b.estimated_read_minutes,
                b.kudos_count, b.comments_count, b.saves_count, b.scheduled_publish_at,
                b.schedule_status, b.published_at, b.created_at, false AS is_featured, NULL::text AS featured_badge
         FROM app.blogs b
         INNER JOIN app.users u ON u.id = b.author_user_id
         LEFT JOIN app.profiles pr ON pr.user_id = b.author_user_id
         INNER JOIN app.blog_categories bc ON bc.id = b.category_id
         WHERE b.author_user_id = $1::uuid
           AND b.status <> 'deleted'
         ORDER BY b.created_at DESC
         LIMIT $2 OFFSET $3`,
        [viewerUserId, limit, offset],
      );
    } else if (tab === "saved" && viewerUserId) {
      rowsRes = await this.dbHandle.pool.query(
        `SELECT b.id, b.slug, b.author_user_id, u.username, u.display_name, pr.avatar_media_id,
                bc.id AS category_id, bc.slug AS category_slug, bc.name AS category_name,
                b.title, b.excerpt, b.mood_text, b.cover_media_id, b.visibility, b.status,
                b.quality_state, b.quality_score, b.is_official, b.estimated_read_minutes,
                b.kudos_count, b.comments_count, b.saves_count, b.scheduled_publish_at,
                b.schedule_status, b.published_at, b.created_at, false AS is_featured, NULL::text AS featured_badge
         FROM app.saved_blogs sb
         INNER JOIN app.blogs b ON b.id = sb.blog_id
         INNER JOIN app.users u ON u.id = b.author_user_id
         LEFT JOIN app.profiles pr ON pr.user_id = b.author_user_id
         INNER JOIN app.blog_categories bc ON bc.id = b.category_id
         WHERE sb.user_id = $1::uuid
           AND b.status = 'published'
           AND NOT (b.author_user_id = ANY($2::uuid[]))
         ORDER BY sb.created_at DESC
         LIMIT $3 OFFSET $4`,
        [viewerUserId, blockedIds, limit * 2, offset],
      );
    } else if (tab === "subscriptions" && viewerUserId) {
      rowsRes = await this.dbHandle.pool.query(
        `SELECT b.id, b.slug, b.author_user_id, u.username, u.display_name, pr.avatar_media_id,
                bc.id AS category_id, bc.slug AS category_slug, bc.name AS category_name,
                b.title, b.excerpt, b.mood_text, b.cover_media_id, b.visibility, b.status,
                b.quality_state, b.quality_score, b.is_official, b.estimated_read_minutes,
                b.kudos_count, b.comments_count, b.saves_count, b.scheduled_publish_at,
                b.schedule_status, b.published_at, b.created_at, false AS is_featured, NULL::text AS featured_badge
         FROM app.blog_subscriptions bs
         INNER JOIN app.blogs b ON b.author_user_id = bs.author_user_id
         INNER JOIN app.users u ON u.id = b.author_user_id
         LEFT JOIN app.profiles pr ON pr.user_id = b.author_user_id
         INNER JOIN app.blog_categories bc ON bc.id = b.category_id
         WHERE bs.subscriber_user_id = $1::uuid
           AND b.status = 'published'
           AND b.quality_state IN ('approved_discoverable', 'approved_limited_promotion', 'quality_unavailable_pending')
           AND NOT (b.author_user_id = ANY($2::uuid[]))
         ORDER BY b.published_at DESC NULLS LAST
         LIMIT $3 OFFSET $4`,
        [viewerUserId, blockedIds, limit * 2, offset],
      );
    } else if (tab === "featured") {
      rowsRes = await this.dbHandle.pool.query(
        `SELECT b.id, b.slug, b.author_user_id, u.username, u.display_name, pr.avatar_media_id,
                bc.id AS category_id, bc.slug AS category_slug, bc.name AS category_name,
                b.title, b.excerpt, b.mood_text, b.cover_media_id, b.visibility, b.status,
                b.quality_state, b.quality_score, b.is_official, b.estimated_read_minutes,
                b.kudos_count, b.comments_count, b.saves_count, b.scheduled_publish_at,
                b.schedule_status, b.published_at, b.created_at, true AS is_featured, fe.editorial_label AS featured_badge
         FROM app.blog_featured_entries fe
         INNER JOIN app.blogs b ON b.id = fe.blog_id
         INNER JOIN app.users u ON u.id = b.author_user_id
         LEFT JOIN app.profiles pr ON pr.user_id = b.author_user_id
         INNER JOIN app.blog_categories bc ON bc.id = b.category_id
         WHERE fe.is_active = true
           AND b.status = 'published'
           AND b.visibility = 'public'
           AND b.quality_state = 'approved_discoverable'
           AND fe.starts_at <= $1::timestamptz
           AND (fe.ends_at IS NULL OR fe.ends_at > $1::timestamptz)
           AND NOT (b.author_user_id = ANY($2::uuid[]))
         ORDER BY fe.starts_at DESC, fe.created_at DESC
         LIMIT $3 OFFSET $4`,
        [now.toISOString(), effectiveExcludedAuthors, limit * 2, offset],
      );
    } else if (tab === "recent" || authorFilterId) {
      // M-6 & M-8: Global recent directory requires visibility = 'public' (author profile permits friends_only filtered by visibilityPolicy), over-fetches limit*4, and escapes ILIKE
      rowsRes = await this.dbHandle.pool.query(
        `SELECT b.id, b.slug, b.author_user_id, u.username, u.display_name, pr.avatar_media_id,
                bc.id AS category_id, bc.slug AS category_slug, bc.name AS category_name,
                b.title, b.excerpt, b.mood_text, b.cover_media_id, b.visibility, b.status,
                b.quality_state, b.quality_score, b.is_official, b.estimated_read_minutes,
                b.kudos_count, b.comments_count, b.saves_count, b.scheduled_publish_at,
                b.schedule_status, b.published_at, b.created_at,
                EXISTS(SELECT 1 FROM app.blog_featured_entries fe WHERE fe.blog_id = b.id AND fe.is_active = true AND fe.starts_at <= NOW() AND (fe.ends_at IS NULL OR fe.ends_at > NOW())) AS is_featured,
                NULL::text AS featured_badge
         FROM app.blogs b
         INNER JOIN app.users u ON u.id = b.author_user_id
         LEFT JOIN app.profiles pr ON pr.user_id = b.author_user_id
         INNER JOIN app.blog_categories bc ON bc.id = b.category_id
         WHERE b.status = 'published'
           AND u.account_status IN ('active', 'restricted')
           AND ($1::uuid IS NOT NULL OR b.visibility = 'public')
           AND b.quality_state IN ('approved_discoverable', 'approved_limited_promotion', 'quality_unavailable_pending')
           AND ($1::uuid IS NULL OR b.author_user_id = $1::uuid)
           AND ($2::uuid IS NULL OR b.category_id = $2::uuid)
           AND ($3::text IS NULL OR b.search_tsv @@ plainto_tsquery('simple', $3) OR b.title ILIKE $4 ESCAPE '\\')
           AND NOT (b.author_user_id = ANY($5::uuid[]))
         ORDER BY b.published_at DESC NULLS LAST, b.id DESC
         LIMIT $6 OFFSET $7`,
        [
          authorFilterId,
          categoryFilterId,
          searchQ,
          escapedSearchLike,
          effectiveExcludedAuthors,
          fetchLimit,
          offset,
        ],
      );
    } else {
      // Top, Rising, or For You: STRICTLY requires `approved_discoverable` + `visibility = 'public'` + `status = 'published'`
      const activePreferredCats =
        tab === "for_you" && !personalizationOptOut ? preferredCategoryIds : [];
      const orderExpr =
        tab === "rising"
          ? `((b.quality_score * 0.45) + (b.kudos_count * 4.0) + (b.comments_count * 5.0)) / GREATEST(1.0, EXTRACT(EPOCH FROM (NOW() - COALESCE(b.published_at, b.created_at))) / 3600.0) + (CASE WHEN b.category_id = ANY($9::uuid[]) THEN 0.0 ELSE 0.0 END) DESC, b.published_at DESC`
          : `(CASE WHEN b.category_id = ANY($9::uuid[]) THEN 25.0 ELSE 0.0 END) + COALESCE(rs.score, (b.quality_score * 0.35) + (LEAST(100, (b.kudos_count * 3 + b.comments_count * 4 + b.saves_count * 2)) * 0.25)) DESC, b.published_at DESC`;

      rowsRes = await this.dbHandle.pool.query(
        `SELECT b.id, b.slug, b.author_user_id, u.username, u.display_name, pr.avatar_media_id,
                bc.id AS category_id, bc.slug AS category_slug, bc.name AS category_name,
                b.title, b.excerpt, b.mood_text, b.cover_media_id, b.visibility, b.status,
                b.quality_state, b.quality_score, b.is_official, b.estimated_read_minutes,
                b.kudos_count, b.comments_count, b.saves_count, b.scheduled_publish_at,
                b.schedule_status, b.published_at, b.created_at,
                EXISTS(SELECT 1 FROM app.blog_featured_entries fe WHERE fe.blog_id = b.id AND fe.is_active = true AND fe.starts_at <= NOW() AND (fe.ends_at IS NULL OR fe.ends_at > NOW())) AS is_featured,
                (SELECT fe.editorial_label FROM app.blog_featured_entries fe WHERE fe.blog_id = b.id AND fe.is_active = true AND fe.starts_at <= NOW() AND (fe.ends_at IS NULL OR fe.ends_at > NOW()) LIMIT 1) AS featured_badge
         FROM app.blogs b
         INNER JOIN app.users u ON u.id = b.author_user_id
         LEFT JOIN app.profiles pr ON pr.user_id = b.author_user_id
         INNER JOIN app.blog_categories bc ON bc.id = b.category_id
         LEFT JOIN app.blog_ranking_snapshots rs ON rs.blog_id = b.id AND rs.timeframe = $1 AND rs.category_id IS NULL
         WHERE b.status = 'published'
           AND b.visibility = 'public'
           AND b.quality_state = 'approved_discoverable'
           AND u.account_status IN ('active', 'restricted')
           AND ($2::timestamptz IS NULL OR COALESCE(b.published_at, b.created_at) >= $2::timestamptz)
           AND ($3::uuid IS NULL OR b.category_id = $3::uuid)
           AND ($4::text IS NULL OR b.search_tsv @@ plainto_tsquery('simple', $4) OR b.title ILIKE $5 ESCAPE '\\')
           AND NOT (b.author_user_id = ANY($6::uuid[]))
           AND NOT (b.category_id = ANY($7::uuid[]))
         ORDER BY ${orderExpr}
         LIMIT $8 OFFSET $10`,
        [
          tab === "rising"
            ? "rising"
            : timeframe === "24h"
              ? "today"
              : timeframe === "7d"
                ? "week"
                : timeframe === "30d"
                  ? "month"
                  : "all",
          timeframeSince,
          categoryFilterId,
          searchQ,
          escapedSearchLike,
          effectiveExcludedAuthors,
          tab === "for_you" && !personalizationOptOut ? excludedCategoryIds : [],
          fetchLimit,
          activePreferredCats,
          offset,
        ],
      );
    }

    const visibleItems = [];
    for (const r of rowsRes.rows) {
      if (visibleItems.length >= limit) break;
      const dec = await this.visibilityPolicy.canViewContent({
        authorUserId: r.author_user_id,
        viewerUserId,
        visibility: r.visibility as SocialContentVisibility,
        status: r.status,
        now,
      });
      if (!dec.allowed) continue;
      visibleItems.push({
        id: r.id,
        slug: r.slug,
        title: r.title,
        excerpt: r.excerpt,
        moodText: r.mood_text,
        coverUrl: r.cover_media_id ? `/v1/media/${r.cover_media_id}/file?variant=thumb` : null,
        visibility: r.visibility,
        status: r.status,
        qualityState: r.quality_state,
        isOfficial: Boolean(r.is_official),
        isFeatured: Boolean(r.is_featured),
        featuredBadge: r.featured_badge ?? null,
        estimatedReadMinutes: Number(r.estimated_read_minutes),
        kudosCount: Number(r.kudos_count),
        commentsCount: Number(r.comments_count),
        savesCount: Number(r.saves_count),
        scheduledPublishAt: r.scheduled_publish_at
          ? new Date(r.scheduled_publish_at).toISOString()
          : null,
        scheduleStatus: r.schedule_status,
        author: {
          id: r.author_user_id,
          username: r.username,
          displayName: r.display_name,
          avatarUrl: r.avatar_media_id ? `/v1/media/${r.avatar_media_id}/file?variant=thumb` : null,
        },
        category: {
          id: r.category_id,
          slug: r.category_slug,
          name: r.category_name,
        },
        publishedAt: r.published_at ? new Date(r.published_at).toISOString() : null,
        createdAt: new Date(r.created_at).toISOString(),
      });
    }

    return {
      tab,
      timeframe,
      page,
      personalizationActive: tab === "for_you" && !personalizationOptOut && Boolean(viewerUserId),
      items: visibleItems,
    };
  }

  async giveKudos(session: ValidatedSessionContext, blogId: string, now: Date = new Date()) {
    await this.enforcementService.assertCapabilityAllowed(session.userId, "blogs_and_forums", now);
    const blog = await this.getBlogBySlugOrId(session, blogId, now);
    if (blog.author.id === session.userId) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "SELF_KUDOS_DENIED",
        message: "You cannot give kudos to your own blog entry.",
      });
    }

    const kudosCount = await withTransaction(this.dbHandle.db, async (tx) => {
      const inserted = await tx
        .insert(blogKudos)
        .values({
          blogId: blog.id,
          userId: session.userId,
          authorUserId: blog.author.id,
          createdAt: now,
        })
        .onConflictDoNothing()
        .returning({ id: blogKudos.id });

      if (inserted.length > 0) {
        await tx.insert(blogKudosToggleEvents).values({
          blogId: blog.id,
          userId: session.userId,
          action: "add",
          createdAt: now,
        });
        await tx.execute(sql`
          UPDATE app.blogs
          SET kudos_count = kudos_count + 1, updated_at = ${now.toISOString()}::timestamptz
          WHERE id = ${blog.id}::uuid
        `);
        if (blog.author.id !== session.userId) {
          await enqueueProgressionEventSafe(tx, {
            userId: blog.author.id,
            actorUserId: session.userId,
            eventType: "received_kudos",
            sourceEntityType: "blog_kudos",
            sourceEntityId: inserted[0]!.id,
            idempotencyKey: `kudos:${blog.id}:${session.userId}`,
            metadata: { blogId: blog.id },
            occurredAt: now,
          });
        }

        // Real-time velocity anomaly check (>20 kudos by same user in 5 minutes -> record fraud signal)
        const velocityRes = await tx.execute(sql`
          SELECT count(*)::int AS n FROM app.blog_kudos
          WHERE user_id = ${session.userId}::uuid
            AND created_at > ${new Date(now.getTime() - 5 * 60_000).toISOString()}::timestamptz
        `);
        if (Number((velocityRes.rows[0] as { n?: number } | undefined)?.n ?? 0) >= 20) {
          await tx.insert(blogEngagementFraudSignals).values({
            blogId: blog.id,
            subjectUserId: session.userId,
            signalType: "burst_velocity",
            severity: "moderate",
            status: "open",
            detailsJson: {
              kudosIn5Min: Number((velocityRes.rows[0] as { n?: number } | undefined)?.n ?? 20),
            },
            discountedCount: 1,
            createdAt: now,
          });
        }
      }

      const [updated] = await tx
        .select({ kudosCount: blogs.kudosCount })
        .from(blogs)
        .where(eq(blogs.id, blog.id))
        .limit(1);
      return updated?.kudosCount ?? blog.kudosCount;
    });

    return { blogId: blog.id, kudos: true, kudosCount };
  }

  async removeKudos(session: ValidatedSessionContext, blogId: string, now: Date = new Date()) {
    // M-5: Verify blog access before returning updated engagement counts
    const blog = await this.getBlogBySlugOrId(session, blogId, now);
    const kudosCount = await withTransaction(this.dbHandle.db, async (tx) => {
      const deleted = await tx
        .delete(blogKudos)
        .where(and(eq(blogKudos.blogId, blog.id), eq(blogKudos.userId, session.userId)))
        .returning({ id: blogKudos.id });

      if (deleted.length > 0) {
        await tx.insert(blogKudosToggleEvents).values({
          blogId: blog.id,
          userId: session.userId,
          action: "remove",
          createdAt: now,
        });
        await tx.execute(sql`
          UPDATE app.blogs
          SET kudos_count = GREATEST(0, kudos_count - 1), updated_at = ${now.toISOString()}::timestamptz
          WHERE id = ${blog.id}::uuid
        `);
      }

      const [updated] = await tx
        .select({ kudosCount: blogs.kudosCount })
        .from(blogs)
        .where(eq(blogs.id, blog.id))
        .limit(1);
      return updated?.kudosCount ?? 0;
    });

    return { blogId: blog.id, kudos: false, kudosCount };
  }

  async saveBlog(session: ValidatedSessionContext, blogId: string, now: Date = new Date()) {
    // M-11: Enforce account standing on saves
    await this.enforcementService.assertCapabilityAllowed(session.userId, "blogs_and_forums", now);
    const blog = await this.getBlogBySlugOrId(session, blogId, now);
    await withTransaction(this.dbHandle.db, async (tx) => {
      const inserted = await tx
        .insert(savedBlogs)
        .values({ userId: session.userId, blogId: blog.id, createdAt: now })
        .onConflictDoNothing()
        .returning({ blogId: savedBlogs.blogId });

      // Author self-saves are bookmarked privately but do not inflate public saves_count
      if (inserted.length > 0 && blog.author.id !== session.userId) {
        await tx.execute(sql`
          UPDATE app.blogs
          SET saves_count = saves_count + 1, updated_at = ${now.toISOString()}::timestamptz
          WHERE id = ${blog.id}::uuid
        `);
      }
    });
    return { blogId: blog.id, saved: true };
  }

  async unsaveBlog(session: ValidatedSessionContext, blogId: string, now: Date = new Date()) {
    await withTransaction(this.dbHandle.db, async (tx) => {
      const deleted = await tx
        .delete(savedBlogs)
        .where(and(eq(savedBlogs.userId, session.userId), eq(savedBlogs.blogId, blogId)))
        .returning({ blogId: savedBlogs.blogId });

      if (deleted.length > 0) {
        await tx.execute(sql`
          UPDATE app.blogs
          SET saves_count = GREATEST(0, saves_count - 1), updated_at = ${now.toISOString()}::timestamptz
          WHERE id = ${blogId}::uuid AND author_user_id <> ${session.userId}::uuid
        `);
      }
    });
    return { blogId, saved: false };
  }

  /**
   * Privacy-safe, coarse-bucketed blog reading signal (`docs/BLOGS_SPECIFICATION.md` §15):
   * - Stores ONLY daily aggregates per blog + ephemeral non-reversible daily dedupe hash (ZERO per-user reading history!).
   * - Excludes author self-reads and deduplicates per (blog_id, hmac_viewer_bucket, utc_day) (H-9).
   */
  async recordReadingSignal(
    session: ValidatedSessionContext | null,
    blogId: string,
    input: { completionBucket: "lt25" | "mid25_75" | "gt75"; dwellSeconds: number },
    now: Date = new Date(),
    anonymousSignalKey?: string,
  ) {
    const blog = await this.getBlogBySlugOrId(session, blogId, now);
    const dayBucket = now.toISOString().slice(0, 10);

    // H-9: Exclude author self-reads from inflating reading aggregates
    if (session?.userId && session.userId === blog.author.id) {
      return { recorded: false, deduplicated: true, dayBucket };
    }

    const bucketSeed = session?.userId
      ? `u:${session.userId}`
      : `anon:${anonymousSignalKey ?? "unknown"}`;
    const viewerBucketHash = createHmac("sha256", this.config.rateLimitKeySecret)
      .update(`${blog.id}:${dayBucket}:${bucketSeed}`)
      .digest("hex");

    const inc25 = input.completionBucket === "lt25" ? 1 : 0;
    const inc50 = input.completionBucket === "mid25_75" ? 1 : 0;
    const inc75 = input.completionBucket === "gt75" ? 1 : 0;
    const inc100 = input.completionBucket === "gt75" && input.dwellSeconds >= 60 ? 1 : 0;
    const ratio =
      input.completionBucket === "gt75" ? 0.9 : input.completionBucket === "mid25_75" ? 0.5 : 0.2;

    const inserted = await withTransaction(this.dbHandle.db, async (tx) => {
      const dedupeRow = await tx
        .insert(blogReadingSignalDedupes)
        .values({
          blogId: blog.id,
          viewerBucketHash,
          bucketDate: dayBucket,
          createdAt: now,
        })
        .onConflictDoNothing()
        .returning({ blogId: blogReadingSignalDedupes.blogId });

      if (dedupeRow.length === 0) {
        return false;
      }

      await tx
        .insert(blogReadingAggregates)
        .values({
          blogId: blog.id,
          totalViews: 1,
          bucket25Count: inc25,
          bucket50Count: inc50,
          bucket75Count: inc75,
          bucket100Count: inc100,
          avgCompletionRatio: ratio,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: blogReadingAggregates.blogId,
          set: {
            totalViews: sql`${blogReadingAggregates.totalViews} + 1`,
            bucket25Count: sql`${blogReadingAggregates.bucket25Count} + ${inc25}`,
            bucket50Count: sql`${blogReadingAggregates.bucket50Count} + ${inc50}`,
            bucket75Count: sql`${blogReadingAggregates.bucket75Count} + ${inc75}`,
            bucket100Count: sql`${blogReadingAggregates.bucket100Count} + ${inc100}`,
            avgCompletionRatio: sql`((${blogReadingAggregates.avgCompletionRatio} * ${blogReadingAggregates.totalViews}) + ${ratio}) / (${blogReadingAggregates.totalViews} + 1)`,
            updatedAt: now,
          },
        });
      return true;
    });

    return { recorded: inserted, deduplicated: !inserted, dayBucket };
  }

  async subscribeAuthor(
    session: ValidatedSessionContext,
    authorUserId: string,
    now: Date = new Date(),
  ) {
    // M-11 & M-4: Check account standing, target author active standing, and visibility eligibility
    await this.enforcementService.assertCapabilityAllowed(session.userId, "blogs_and_forums", now);
    if (session.userId === authorUserId) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "SELF_SUBSCRIBE_DENIED",
        message: "You cannot subscribe to your own blog.",
      });
    }
    if (await this.visibilityPolicy.isBlockedBetween(session.userId, authorUserId)) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "SUBSCRIBE_BLOCKED",
        message: "You cannot subscribe to this member.",
      });
    }

    const [author] = await this.dbHandle.db
      .select({ id: users.id, accountStatus: users.accountStatus })
      .from(users)
      .where(eq(users.id, authorUserId))
      .limit(1);
    if (!author || (author.accountStatus !== "active" && author.accountStatus !== "restricted")) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "AUTHOR_NOT_FOUND",
        message: "Author not found.",
      });
    }

    const canFollow = await this.visibilityPolicy.canViewContent({
      authorUserId,
      viewerUserId: session.userId,
      visibility: "public",
      status: "published",
      now,
    });
    if (!canFollow.allowed) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "AUTHOR_NOT_FOUND",
        message: "Author not found.",
      });
    }

    await this.dbHandle.db
      .insert(blogSubscriptions)
      .values({ subscriberUserId: session.userId, authorUserId, createdAt: now })
      .onConflictDoNothing();

    return { authorUserId, subscribed: true };
  }

  async unsubscribeAuthor(session: ValidatedSessionContext, authorUserId: string) {
    await this.dbHandle.db
      .delete(blogSubscriptions)
      .where(
        and(
          eq(blogSubscriptions.subscriberUserId, session.userId),
          eq(blogSubscriptions.authorUserId, authorUserId),
        ),
      );
    return { authorUserId, subscribed: false };
  }

  async listSubscriptions(session: ValidatedSessionContext) {
    const blockedIds = await this.visibilityPolicy.getBlockedUserIds(session.userId);
    const res = await this.dbHandle.pool.query<{
      author_user_id: string;
      username: string;
      display_name: string;
      avatar_media_id: string | null;
      created_at: Date;
    }>(
      `SELECT bs.author_user_id, u.username, u.display_name, pr.avatar_media_id, bs.created_at
       FROM app.blog_subscriptions bs
       INNER JOIN app.users u ON u.id = bs.author_user_id
       LEFT JOIN app.profiles pr ON pr.user_id = bs.author_user_id
       WHERE bs.subscriber_user_id = $1::uuid
         AND u.account_status IN ('active', 'restricted')
         AND NOT (bs.author_user_id = ANY($2::uuid[]))
       ORDER BY bs.created_at DESC`,
      [session.userId, blockedIds],
    );
    return {
      subscriptions: res.rows.map((r) => ({
        authorId: r.author_user_id,
        username: r.username,
        displayName: r.display_name,
        avatarUrl: r.avatar_media_id ? `/v1/media/${r.avatar_media_id}/file?variant=thumb` : null,
        subscribedAt: new Date(r.created_at).toISOString(),
      })),
    };
  }

  async getBlogPreferences(session: ValidatedSessionContext) {
    const [prefs] = await this.dbHandle.db
      .select()
      .from(userBlogPreferences)
      .where(eq(userBlogPreferences.userId, session.userId))
      .limit(1);

    return {
      personalizationOptOut: prefs ? !prefs.personalizationEnabled : false,
      excludedCategoryIds: (prefs?.mutedCategoryIdsJson as string[]) ?? [],
      preferredCategoryIds: (prefs?.preferredCategoryIdsJson as string[]) ?? [],
      mutedAuthorIds: (prefs?.mutedAuthorIdsJson as string[]) ?? [],
    };
  }

  async updateBlogPreferences(
    session: ValidatedSessionContext,
    input: {
      personalizationOptOut?: boolean;
      excludedCategoryIds?: string[];
      preferredCategoryIds?: string[];
      mutedAuthorIds?: string[];
    },
    now: Date = new Date(),
  ) {
    const current = await this.getBlogPreferences(session);
    const nextOptOut = input.personalizationOptOut ?? current.personalizationOptOut;
    const nextExcludedCats = (input.excludedCategoryIds ?? current.excludedCategoryIds).slice(
      0,
      41,
    );
    const nextPreferredCats = (input.preferredCategoryIds ?? current.preferredCategoryIds).slice(
      0,
      41,
    );
    const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const nextMutedAuthors = Array.from(
      new Set(
        (input.mutedAuthorIds ?? current.mutedAuthorIds).filter(
          (id) => typeof id === "string" && uuidRe.test(id),
        ),
      ),
    ).slice(0, 100);

    await this.dbHandle.db
      .insert(userBlogPreferences)
      .values({
        userId: session.userId,
        personalizationEnabled: !nextOptOut,
        preferredCategoryIdsJson: nextPreferredCats,
        mutedCategoryIdsJson: nextExcludedCats,
        mutedAuthorIdsJson: nextMutedAuthors,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: userBlogPreferences.userId,
        set: {
          personalizationEnabled: !nextOptOut,
          preferredCategoryIdsJson: nextPreferredCats,
          mutedCategoryIdsJson: nextExcludedCats,
          mutedAuthorIdsJson: nextMutedAuthors,
          updatedAt: now,
        },
      });

    return {
      personalizationOptOut: nextOptOut,
      excludedCategoryIds: nextExcludedCats,
      preferredCategoryIds: nextPreferredCats,
      mutedAuthorIds: nextMutedAuthors,
    };
  }
}
