import { enqueueProgressionEventSafe } from "../progression/progression-hooks.js";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  NotFoundException,
} from "@nestjs/common";
import {
  contentReactions,
  forumBoardReads,
  forumBoardSubscriptions,
  forumCategoryGroups,
  forumDrafts,
  forumEmoticons,
  forumPollOptions,
  forumPollVotes,
  forumPolls,
  forumQuoteReferences,
  forumReplies,
  forumReplyMedia,
  forumReplyRevisions,
  forumSignatureMedia,
  forumSignatureRevisions,
  forumSignatures,
  forumTopicFavorites,
  forumTopicMedia,
  forumTopicReads,
  forumTopicRevisions,
  forumTopicSubscriptions,
  forumTopics,
  forums,
  mediaObjects,
  moderationCases,
  moderationItems,
  moderationReports,
  notificationPreferences,
  notifications,
  profiles,
  roles,
  userAgeState,
  userRoles,
  users,
} from "@retro-social/db";
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNull,
  sql,
  withTransaction,
  type DbHandle,
} from "@retro-social/db/client";
import {
  bbcodeToSafeHtml,
  htmlToBbcode,
  sanitizeForumHtml,
  sanitizeForumSignatureHtml,
  type BbcodeExtractedQuote,
} from "@retro-social/moderation";
import { FORUM_LIMITS, type ForumXpEligibleEvent } from "@retro-social/shared";
import { ModerationGatewayService } from "../moderation/moderation-gateway.service.js";
import { SocialGraphService } from "../profiles/social-graph.service.js";
import { AccountEnforcementService } from "../safety/account-enforcement.service.js";
import { ContentVisibilityPolicyService } from "../social/content-visibility.service.js";
import { RemovalPropagationService } from "../social/removal-propagation.service.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REACTION_TYPES = new Set(["like", "cool", "vibe", "rad"]);

export interface ForumViewerContext {
  userId: string | null;
  isStaff: boolean;
  permissions?: ReadonlySet<string>;
}

function escapeIlike(input: string): string {
  return input.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function assertUuid(value: string, label: string): void {
  if (!UUID_RE.test(value)) {
    throw new NotFoundException(`${label} not found`);
  }
}

const REDACTED_QUOTE_HTML =
  '<blockquote class="forum-quote forum-quote-redacted"><p>[Quoted content is no longer available]</p></blockquote>';

function redactBalancedBlockquoteByIndex(html: string, quoteIndex: number): string {
  const openRe = new RegExp(`<blockquote\\b[^>]*\\bdata-quote-index="${quoteIndex}"[^>]*>`, "i");
  const startMatch = openRe.exec(html);
  if (!startMatch || startMatch.index === undefined) return html;

  const startPos = startMatch.index;
  const tagRe = /<\/?blockquote\b[^>]*>/gi;
  tagRe.lastIndex = startPos;
  let depth = 0;
  let endPos = -1;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(html)) !== null) {
    if (m[0].startsWith("</")) {
      depth -= 1;
      if (depth <= 0) {
        endPos = tagRe.lastIndex;
        break;
      }
    } else {
      depth += 1;
    }
  }
  if (endPos === -1) {
    return `${html.slice(0, startPos)}${REDACTED_QUOTE_HTML}`;
  }
  return `${html.slice(0, startPos)}${REDACTED_QUOTE_HTML}${html.slice(endPos)}`;
}

export class ForumsService {
  /** Inert Phase 9 XP hook (zero XP awarded in Phase 7). */
  private readonly xpEventListeners: Array<(event: ForumXpEligibleEvent) => void> = [];

  constructor(
    private readonly dbHandle: DbHandle,
    private readonly visibilityService: ContentVisibilityPolicyService,
    private readonly removalService: RemovalPropagationService,
    private readonly moderationGateway: ModerationGatewayService,
    private readonly enforcementService: AccountEnforcementService,
    private readonly socialGraphService: SocialGraphService,
  ) {}

  onXpEligibleEvent(listener: (event: ForumXpEligibleEvent) => void): void {
    this.xpEventListeners.push(listener);
  }

  private emitInertXpEvent(event: ForumXpEligibleEvent): void {
    for (const listener of this.xpEventListeners) {
      try {
        listener(event);
      } catch {
        // Inert Phase 7 hook must never break forum operations.
      }
    }
  }

  private async getActiveEmoticonKeys(): Promise<Set<string>> {
    const rows = await this.dbHandle.db
      .select({ key: forumEmoticons.emoticonKey })
      .from(forumEmoticons)
      .where(eq(forumEmoticons.isActive, true));
    return new Set(rows.map((r) => r.key));
  }

  private async submitForumModeration(input: {
    contentType: "forum_topic" | "forum_reply" | "forum_signature";
    externalRefId: string;
    authorUserId: string;
    visibilityScope: string;
    textPayload: string;
    minorContext?: unknown;
    linkContext?: string;
  }) {
    const sessionLike = {
      userId: input.authorUserId,
      sessionId: "00000000-0000-0000-0000-000000000000",
    } as Parameters<ModerationGatewayService["submitContentForModeration"]>[0];
    return this.moderationGateway.submitContentForModeration(
      sessionLike,
      {
        contentType: input.contentType,
        externalRefId: input.externalRefId,
        text: input.textPayload,
        visibilityScope: input.visibilityScope === "public" ? "public" : "private",
        assessSynchronously: true,
      },
      new Date(),
    );
  }

  private async assertPostingEligibility(userId: string): Promise<{
    ageBand: "adult" | "minor_16_17";
    verifiedAdult: boolean;
  }> {
    const [u] = await this.dbHandle.db
      .select({
        accountStatus: users.accountStatus,
        emailVerifiedAt: users.emailVerifiedAt,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (!u || u.accountStatus !== "active") {
      throw new ForbiddenException("Account is not active");
    }
    if (!u.emailVerifiedAt) {
      throw new ForbiddenException("Verify your email address before posting in forums");
    }

    await this.enforcementService.assertCapabilityAllowed(userId, "blogs_and_forums");

    const [ageRow] = await this.dbHandle.db
      .select({
        ageBand: userAgeState.ageBand,
        ageEligibility: userAgeState.ageEligibility,
        ageAssuranceStatus: userAgeState.ageAssuranceStatus,
      })
      .from(userAgeState)
      .where(eq(userAgeState.userId, userId))
      .limit(1);

    if (!ageRow || ageRow.ageEligibility !== "eligible_16_plus") {
      throw new ForbiddenException("Age eligibility is required to participate in public forums");
    }

    const ageBand = ageRow.ageBand === "minor_16_17" ? "minor_16_17" : "adult";
    const verifiedAdult = ageBand === "adult" && ageRow.ageAssuranceStatus === "verified";
    return { ageBand, verifiedAdult };
  }

  private async validateAuthorMediaIds(
    userId: string,
    mediaIds: readonly string[],
    allowedPurposes: readonly string[],
    maxCount: number,
  ): Promise<string[]> {
    const uniqueIds = [...new Set(mediaIds.map((id) => id.trim().toLowerCase()).filter(Boolean))];
    if (uniqueIds.length === 0) return [];
    if (uniqueIds.length > maxCount) {
      throw new BadRequestException(`Maximum ${maxCount} attachments allowed`);
    }
    for (const id of uniqueIds) {
      if (!UUID_RE.test(id)) {
        throw new BadRequestException("Invalid media attachment ID");
      }
    }

    const rows = await this.dbHandle.db
      .select({
        id: mediaObjects.id,
        ownerUserId: mediaObjects.ownerUserId,
        uploadState: mediaObjects.uploadState,
        assetPurpose: mediaObjects.assetPurpose,
        modState: moderationItems.lifecycleState,
      })
      .from(mediaObjects)
      .leftJoin(moderationItems, eq(moderationItems.id, mediaObjects.moderationItemId))
      .where(inArray(mediaObjects.id, uniqueIds));

    if (rows.length !== uniqueIds.length) {
      throw new BadRequestException("One or more media attachments were not found");
    }
    for (const r of rows) {
      if (r.ownerUserId !== userId) {
        throw new ForbiddenException("You may only attach media that you uploaded");
      }
      if (r.uploadState !== "approved" || (r.modState && r.modState !== "approved")) {
        throw new BadRequestException("Attached media must be approved before publishing");
      }
      if (!allowedPurposes.includes(r.assetPurpose)) {
        throw new BadRequestException("Attached media has an incompatible asset purpose");
      }
    }
    return uniqueIds;
  }

  private renderAndSanitizeContent(params: {
    format: "rich_text" | "bbcode";
    rawSource: string;
    allowedMediaIds: ReadonlySet<string>;
    allowedEmoticonKeys: ReadonlySet<string>;
    maxImages: number;
    maxChars: number;
    linkContext?: "general_ugc" | "official_announcement";
  }): {
    sanitizedHtml: string;
    plainText: string;
    contentSha256: string;
    inlineMediaIds: string[];
    mentionUsernames: string[];
    unsupportedTags: string[];
    warnings: Array<{ code: string; message: string; tag?: string }>;
    quotes: BbcodeExtractedQuote[];
  } {
    const trimmed = (params.rawSource ?? "").trim();
    if (!trimmed) {
      throw new BadRequestException("Post content cannot be empty");
    }

    if (params.format === "bbcode") {
      const parsed = bbcodeToSafeHtml(trimmed, {
        allowedMediaIds: params.allowedMediaIds,
        allowedEmoticonKeys: params.allowedEmoticonKeys,
        maxImages: params.maxImages,
        linkContext: params.linkContext ?? "general_ugc",
      });
      if (parsed.sanitized.plainText.length > params.maxChars) {
        throw new BadRequestException(`Content exceeds ${params.maxChars} characters`);
      }
      return {
        sanitizedHtml: parsed.sanitized.sanitizedHtml,
        plainText: parsed.sanitized.plainText,
        contentSha256: parsed.sanitized.contentSha256,
        inlineMediaIds: parsed.sanitized.inlineMediaIds,
        mentionUsernames: parsed.sanitized.mentionUsernames,
        unsupportedTags: parsed.unsupportedTags,
        warnings: [
          ...parsed.warnings,
          ...parsed.sanitized.diagnostics.map((d) => ({ code: d.code, message: d.message })),
        ],
        quotes: parsed.quotes,
      };
    }

    const sanitized = sanitizeForumHtml(trimmed, {
      allowedMediaIds: params.allowedMediaIds,
      allowedEmoticonKeys: params.allowedEmoticonKeys,
      maxImages: params.maxImages,
      linkContext: params.linkContext ?? "general_ugc",
    });
    if (sanitized.plainText.length > params.maxChars) {
      throw new BadRequestException(`Content exceeds ${params.maxChars} characters`);
    }
    return {
      sanitizedHtml: sanitized.sanitizedHtml,
      plainText: sanitized.plainText,
      contentSha256: sanitized.contentSha256,
      inlineMediaIds: sanitized.inlineMediaIds,
      mentionUsernames: sanitized.mentionUsernames,
      unsupportedTags: [],
      warnings: sanitized.diagnostics.map((d) => ({ code: d.code, message: d.message })),
      quotes: [],
    };
  }

  async listEmoticons() {
    const rows = await this.dbHandle.db
      .select({
        key: forumEmoticons.emoticonKey,
        shortcode: forumEmoticons.shortcode,
        label: forumEmoticons.label,
        category: forumEmoticons.category,
        svgMarkup: forumEmoticons.svgMarkup,
        sortOrder: forumEmoticons.sortOrder,
      })
      .from(forumEmoticons)
      .where(eq(forumEmoticons.isActive, true))
      .orderBy(asc(forumEmoticons.sortOrder));
    return { emoticons: rows };
  }

  async previewContent(
    userId: string,
    input: {
      format: "rich_text" | "bbcode";
      rawSource: string;
      mediaIds?: string[];
      mode?: "topic" | "reply" | "signature";
      convertToBbcode?: boolean;
    },
  ) {
    const allowedEmoticonKeys = await this.getActiveEmoticonKeys();
    const mode = input.mode ?? "reply";
    const allowedPurposes =
      mode === "signature"
        ? ["forum_signature_image"]
        : ["forum_attachment", "general", "post_image", "blog_inline"];
    const maxImages =
      mode === "signature"
        ? FORUM_LIMITS.signatureMaxImages
        : mode === "topic"
          ? FORUM_LIMITS.topicMaxImages
          : FORUM_LIMITS.replyMaxImages;

    const validMedia = input.mediaIds?.length
      ? await this.validateAuthorMediaIds(userId, input.mediaIds, allowedPurposes, maxImages)
      : [];

    if (mode === "signature") {
      const htmlInput =
        input.format === "bbcode"
          ? bbcodeToSafeHtml(input.rawSource, {
              allowedMediaIds: new Set(validMedia),
              allowedEmoticonKeys,
              maxImages: 1,
              signatureMode: true,
            }).sanitized.sanitizedHtml
          : input.rawSource;
      const sig = sanitizeForumSignatureHtml(htmlInput, {
        allowedMediaIds: new Set(validMedia),
        allowedEmoticonKeys,
      });
      return {
        sanitizedHtml: sig.sanitizedHtml,
        plainText: sig.plainText,
        charCount: sig.charCount,
        lineCount: sig.lineCount,
        exceedsLimits: sig.exceedsLimits,
        unsupportedTags: [],
        warnings: sig.diagnostics,
      };
    }

    const rendered = this.renderAndSanitizeContent({
      format: input.format,
      rawSource: input.rawSource,
      allowedMediaIds: new Set(validMedia),
      allowedEmoticonKeys,
      maxImages,
      maxChars: mode === "topic" ? FORUM_LIMITS.topicBodyMaxChars : FORUM_LIMITS.replyBodyMaxChars,
    });

    const converted =
      input.convertToBbcode && input.format === "rich_text"
        ? htmlToBbcode(rendered.sanitizedHtml)
        : null;

    return {
      sanitizedHtml: rendered.sanitizedHtml,
      plainText: rendered.plainText,
      unsupportedTags: rendered.unsupportedTags,
      warnings: rendered.warnings,
      quotes: rendered.quotes,
      ...(converted
        ? {
            bbcode: converted.bbcode,
            compatibilityWarnings: converted.compatibilityWarnings,
          }
        : {}),
    };
  }

  async getForumIndex(viewer: ForumViewerContext) {
    const groups = await this.dbHandle.db
      .select()
      .from(forumCategoryGroups)
      .where(eq(forumCategoryGroups.isArchived, false))
      .orderBy(asc(forumCategoryGroups.sortOrder), asc(forumCategoryGroups.name));

    const allBoards = await this.dbHandle.db
      .select()
      .from(forums)
      .where(
        and(
          eq(forums.isArchived, false),
          eq(forums.scopeType, "platform"),
          isNull(forums.communityId),
        ),
      )
      .orderBy(asc(forums.sortOrder), asc(forums.name));

    const visibleBoards = allBoards.filter(
      (b) =>
        this.visibilityService.canViewForum({
          forumVisibility: b.visibility as "public" | "members_only" | "staff_only",
          viewerUserId: viewer.userId,
          viewerIsStaff: viewer.isStaff,
        }).allowed,
    );

    const lastUserIds = [
      ...new Set(visibleBoards.map((b) => b.lastActivityUserId).filter((v): v is string => !!v)),
    ];
    const lastTopicIds = [
      ...new Set(visibleBoards.map((b) => b.lastTopicId).filter((v): v is string => !!v)),
    ];

    const userMap = new Map<string, { username: string; displayName: string }>();
    if (lastUserIds.length > 0) {
      const uRows = await this.dbHandle.db
        .select({
          id: users.id,
          username: users.username,
          displayName: users.displayName,
          accountStatus: users.accountStatus,
        })
        .from(users)
        .where(inArray(users.id, lastUserIds));
      for (const u of uRows) {
        if (u.accountStatus !== "active") continue;
        if (viewer.userId && viewer.userId !== u.id) {
          const blocked = await this.visibilityService.isBlockedBetween(viewer.userId, u.id);
          if (blocked) continue;
        }
        userMap.set(u.id, { username: u.username, displayName: u.displayName });
      }
    }

    const topicMap = new Map<string, { id: string; title: string }>();
    if (lastTopicIds.length > 0) {
      const tRows = await this.dbHandle.db
        .select({ id: forumTopics.id, title: forumTopics.title, status: forumTopics.status })
        .from(forumTopics)
        .where(inArray(forumTopics.id, lastTopicIds));
      for (const t of tRows) {
        if (t.status === "published") {
          topicMap.set(t.id, { id: t.id, title: t.title });
        }
      }
    }

    const boardReadMap = new Map<string, Date>();
    if (viewer.userId && visibleBoards.length > 0) {
      const reads = await this.dbHandle.db
        .select({
          forumId: forumBoardReads.forumId,
          markedReadAt: forumBoardReads.markedReadAt,
        })
        .from(forumBoardReads)
        .where(eq(forumBoardReads.userId, viewer.userId));
      for (const r of reads) {
        boardReadMap.set(r.forumId, r.markedReadAt);
      }
    }

    let totalTopics = 0;
    let totalReplies = 0;
    const grouped = groups.map((g) => {
      const boards = visibleBoards
        .filter((b) => b.groupId === g.id)
        .map((b) => {
          totalTopics += b.topicsCount;
          totalReplies += b.repliesCount;
          const readAt = boardReadMap.get(b.id);
          const hasUnread =
            viewer.userId !== null &&
            b.lastActivityAt !== null &&
            (!readAt || b.lastActivityAt.getTime() > readAt.getTime());
          const lastUser = b.lastActivityUserId ? userMap.get(b.lastActivityUserId) : undefined;
          const lastTopic = b.lastTopicId ? topicMap.get(b.lastTopicId) : undefined;
          return {
            id: b.id,
            slug: b.slug,
            name: b.name,
            description: b.description,
            iconKey: b.iconKey,
            sortOrder: b.sortOrder,
            visibility: b.visibility,
            postingPolicy: b.postingPolicy,
            isReadOnly: b.isReadOnly,
            isStaffOnlyTopics: b.isStaffOnlyTopics,
            safetyNotice: b.safetyNotice,
            topicsCount: b.topicsCount,
            repliesCount: b.repliesCount,
            hasUnread,
            lastActivityAt: b.lastActivityAt?.toISOString() ?? null,
            lastTopic: lastTopic ?? null,
            lastActivityUser: lastUser ?? null,
          };
        });
      return {
        id: g.id,
        groupKey: g.groupKey,
        name: g.name,
        description: g.description,
        sortOrder: g.sortOrder,
        forums: boards,
      };
    });

    const activeTodayRes = await this.dbHandle.db.execute(sql`
      SELECT count(*)::int AS n FROM "app"."forum_topics"
      WHERE "status" = 'published' AND "last_activity_at" >= now() - interval '24 hours'
    `);
    const activeToday = Number(
      ((activeTodayRes as unknown as { rows?: Array<{ n: number }> }).rows ?? [])[0]?.n ?? 0,
    );

    return {
      groups: grouped,
      statistics: {
        totalTopics,
        totalReplies,
        activeTopicsToday: activeToday,
      },
    };
  }

  async getBoardTopics(
    slug: string,
    query: { page?: number; limit?: number; sort?: string },
    viewer: ForumViewerContext,
  ) {
    const [board] = await this.dbHandle.db
      .select()
      .from(forums)
      .where(
        and(eq(forums.slug, slug), eq(forums.scopeType, "platform"), isNull(forums.communityId)),
      )
      .limit(1);

    if (!board || board.isArchived) {
      throw new NotFoundException("Forum not found");
    }

    const access = this.visibilityService.canViewForum({
      forumVisibility: board.visibility as "public" | "members_only" | "staff_only",
      viewerUserId: viewer.userId,
      viewerIsStaff: viewer.isStaff,
    });
    if (!access.allowed) {
      throw new NotFoundException("Forum not found");
    }

    const [group] = await this.dbHandle.db
      .select()
      .from(forumCategoryGroups)
      .where(eq(forumCategoryGroups.id, board.groupId))
      .limit(1);

    const page = Math.max(1, Math.floor(Number(query.page ?? 1) || 1));
    const limit = Math.min(
      50,
      Math.max(
        1,
        Math.floor(Number(query.limit ?? FORUM_LIMITS.topicsPerPage) || FORUM_LIMITS.topicsPerPage),
      ),
    );
    const offset = (page - 1) * limit;

    const orderBy =
      query.sort === "newest"
        ? [
            desc(forumTopics.isGlobalAnnouncement),
            desc(forumTopics.isPinned),
            desc(forumTopics.createdAt),
          ]
        : query.sort === "most_replied"
          ? [
              desc(forumTopics.isGlobalAnnouncement),
              desc(forumTopics.isPinned),
              desc(forumTopics.repliesCount),
              desc(forumTopics.lastActivityAt),
            ]
          : query.sort === "most_viewed"
            ? [
                desc(forumTopics.isGlobalAnnouncement),
                desc(forumTopics.isPinned),
                desc(forumTopics.viewsCount),
                desc(forumTopics.lastActivityAt),
              ]
            : [
                desc(forumTopics.isGlobalAnnouncement),
                desc(forumTopics.isPinned),
                desc(forumTopics.lastActivityAt),
              ];

    const whereClause = sql`(
      ("forum_id" = ${board.id}::uuid OR "is_global_announcement" = true)
      AND "status" = 'published'
    )`;

    const totalRes = await this.dbHandle.db.execute(sql`
      SELECT count(*)::int AS n FROM "app"."forum_topics" WHERE ${whereClause}
    `);
    const total = Number(
      ((totalRes as unknown as { rows?: Array<{ n: number }> }).rows ?? [])[0]?.n ?? 0,
    );

    const rows = await this.dbHandle.db
      .select()
      .from(forumTopics)
      .where(whereClause)
      .orderBy(...orderBy)
      .limit(limit)
      .offset(offset);

    const hydrated = await this.hydrateTopicSummaries(rows, board.id, viewer);

    let isSubscribed = false;
    if (viewer.userId) {
      const [sub] = await this.dbHandle.db
        .select({ id: forumBoardSubscriptions.id })
        .from(forumBoardSubscriptions)
        .where(
          and(
            eq(forumBoardSubscriptions.userId, viewer.userId),
            eq(forumBoardSubscriptions.forumId, board.id),
          ),
        )
        .limit(1);
      isSubscribed = !!sub;
    }

    const canCreateTopic =
      viewer.userId !== null &&
      !board.isReadOnly &&
      !board.isArchived &&
      (!board.isStaffOnlyTopics || viewer.permissions?.has("forums.official.publish") === true);

    return {
      group: group ? { id: group.id, groupKey: group.groupKey, name: group.name } : null,
      forum: {
        id: board.id,
        slug: board.slug,
        name: board.name,
        description: board.description,
        iconKey: board.iconKey,
        visibility: board.visibility,
        postingPolicy: board.postingPolicy,
        isReadOnly: board.isReadOnly,
        isStaffOnlyTopics: board.isStaffOnlyTopics,
        safetyNotice: board.safetyNotice,
        topicsCount: board.topicsCount,
        repliesCount: board.repliesCount,
        isSubscribed,
        canCreateTopic,
      },
      topics: hydrated,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  private async hydrateTopicSummaries(
    rows: Array<typeof forumTopics.$inferSelect>,
    boardIdForRead: string | null,
    viewer: ForumViewerContext,
  ) {
    if (rows.length === 0) return [];

    const userIds = [
      ...new Set(
        rows.flatMap((r) => [r.authorUserId, r.lastActivityUserId]).filter((v): v is string => !!v),
      ),
    ];
    const forumIds = [...new Set(rows.map((r) => r.forumId))];
    const topicIds = rows.map((r) => r.id);

    const [userRows, forumRows, topicReadRows, boardReadRow, subRows] = await Promise.all([
      userIds.length > 0
        ? this.dbHandle.db
            .select({
              id: users.id,
              username: users.username,
              displayName: users.displayName,
              accountStatus: users.accountStatus,
            })
            .from(users)
            .where(inArray(users.id, userIds))
        : [],
      forumIds.length > 0
        ? this.dbHandle.db
            .select({
              id: forums.id,
              slug: forums.slug,
              name: forums.name,
              visibility: forums.visibility,
            })
            .from(forums)
            .where(
              and(
                inArray(forums.id, forumIds),
                eq(forums.scopeType, "platform"),
                isNull(forums.communityId),
              ),
            )
        : [],
      viewer.userId
        ? this.dbHandle.db
            .select({
              topicId: forumTopicReads.topicId,
              lastReadAt: forumTopicReads.lastReadAt,
            })
            .from(forumTopicReads)
            .where(
              and(
                eq(forumTopicReads.userId, viewer.userId),
                inArray(forumTopicReads.topicId, topicIds),
              ),
            )
        : [],
      viewer.userId && boardIdForRead
        ? this.dbHandle.db
            .select({ markedReadAt: forumBoardReads.markedReadAt })
            .from(forumBoardReads)
            .where(
              and(
                eq(forumBoardReads.userId, viewer.userId),
                eq(forumBoardReads.forumId, boardIdForRead),
              ),
            )
            .limit(1)
        : [],
      viewer.userId
        ? this.dbHandle.db
            .select({ topicId: forumTopicSubscriptions.topicId })
            .from(forumTopicSubscriptions)
            .where(
              and(
                eq(forumTopicSubscriptions.userId, viewer.userId),
                inArray(forumTopicSubscriptions.topicId, topicIds),
              ),
            )
        : [],
    ]);

    const userMap = new Map(userRows.map((u) => [u.id, u]));
    const forumMap = new Map(forumRows.map((f) => [f.id, f]));
    const topicReadMap = new Map(topicReadRows.map((r) => [r.topicId, r.lastReadAt]));
    const boardMarkedReadAt = boardReadRow[0]?.markedReadAt ?? null;
    const subSet = new Set(subRows.map((s) => s.topicId));

    const results = [];
    for (const t of rows) {
      const f = forumMap.get(t.forumId);
      if (!f) continue;
      const vis = await this.visibilityService.canViewForumTopic({
        forumVisibility: f.visibility as "public" | "members_only" | "staff_only",
        authorUserId: t.authorUserId,
        viewerUserId: viewer.userId,
        viewerIsStaff: viewer.isStaff,
        status: t.status,
      });
      if (!vis.allowed) continue;

      const author = userMap.get(t.authorUserId);
      let lastUser = t.lastActivityUserId ? userMap.get(t.lastActivityUserId) : undefined;
      if (lastUser && viewer.userId && viewer.userId !== lastUser.id) {
        const blocked = await this.visibilityService.isBlockedBetween(viewer.userId, lastUser.id);
        if (blocked || lastUser.accountStatus !== "active") {
          lastUser = undefined;
        }
      }

      const topicReadAt = topicReadMap.get(t.id) ?? null;
      const effectiveReadMs = Math.max(
        topicReadAt?.getTime() ?? 0,
        boardMarkedReadAt?.getTime() ?? 0,
      );
      const isUnread = viewer.userId !== null && t.lastActivityAt.getTime() > effectiveReadMs;

      results.push({
        id: t.id,
        forumId: t.forumId,
        forumSlug: f.slug,
        forumName: f.name,
        title: t.title,
        status: t.status,
        isPinned: t.isPinned,
        isGlobalAnnouncement: t.isGlobalAnnouncement,
        isLocked: t.isLocked,
        isArchived: t.isArchived,
        hasPoll: t.hasPoll,
        isPopular: t.repliesCount >= 25 || t.viewsCount >= 200,
        isUnread,
        isSubscribed: subSet.has(t.id),
        repliesCount: t.repliesCount,
        viewsCount: t.viewsCount,
        reactionsCount: t.reactionsCount,
        author: author
          ? { id: author.id, username: author.username, displayName: author.displayName }
          : null,
        lastActivityUser: lastUser
          ? { id: lastUser.id, username: lastUser.username, displayName: lastUser.displayName }
          : null,
        lastActivityAt: t.lastActivityAt.toISOString(),
        createdAt: t.createdAt.toISOString(),
      });
    }
    return results;
  }

  async getRecentTopics(query: { page?: number; limit?: number }, viewer: ForumViewerContext) {
    const page = Math.max(1, Math.floor(Number(query.page ?? 1) || 1));
    const limit = Math.min(50, Math.max(1, Math.floor(Number(query.limit ?? 25) || 25)));
    const offset = (page - 1) * limit;

    const rows = await this.dbHandle.db
      .select()
      .from(forumTopics)
      .where(eq(forumTopics.status, "published"))
      .orderBy(desc(forumTopics.lastActivityAt))
      .limit(limit)
      .offset(offset);

    const topics = await this.hydrateTopicSummaries(rows, null, viewer);
    return { topics, pagination: { page, limit } };
  }

  async getUnansweredTopics(query: { page?: number; limit?: number }, viewer: ForumViewerContext) {
    const page = Math.max(1, Math.floor(Number(query.page ?? 1) || 1));
    const limit = Math.min(50, Math.max(1, Math.floor(Number(query.limit ?? 25) || 25)));
    const offset = (page - 1) * limit;

    const rows = await this.dbHandle.db
      .select()
      .from(forumTopics)
      .where(and(eq(forumTopics.status, "published"), eq(forumTopics.repliesCount, 0)))
      .orderBy(desc(forumTopics.createdAt))
      .limit(limit)
      .offset(offset);

    const topics = await this.hydrateTopicSummaries(rows, null, viewer);
    return { topics, pagination: { page, limit } };
  }

  async searchForums(
    query: {
      q?: string;
      forumSlug?: string;
      authorUsername?: string;
      status?: string;
      replyFilter?: string;
      titlesOnly?: boolean;
      includeReplies?: boolean;
      page?: number;
      limit?: number;
    },
    viewer: ForumViewerContext,
  ) {
    const rawQ = (query.q ?? "").trim();
    if (
      rawQ.length < FORUM_LIMITS.searchQueryMinChars ||
      rawQ.length > FORUM_LIMITS.searchQueryMaxChars
    ) {
      throw new BadRequestException(
        `Search query must be between ${FORUM_LIMITS.searchQueryMinChars} and ${FORUM_LIMITS.searchQueryMaxChars} characters`,
      );
    }

    const page = Math.max(1, Math.floor(Number(query.page ?? 1) || 1));
    const limit = Math.min(50, Math.max(1, Math.floor(Number(query.limit ?? 20) || 20)));
    const offset = (page - 1) * limit;

    let forumIdFilter: string | null = null;
    if (query.forumSlug) {
      const [f] = await this.dbHandle.db
        .select({ id: forums.id })
        .from(forums)
        .where(
          and(
            eq(forums.slug, query.forumSlug.trim()),
            eq(forums.scopeType, "platform"),
            isNull(forums.communityId),
          ),
        )
        .limit(1);
      if (!f) {
        return { topics: [], replies: [], pagination: { page, limit } };
      }
      forumIdFilter = f.id;
    }

    let authorIdFilter: string | null = null;
    if (query.authorUsername) {
      const [u] = await this.dbHandle.db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.usernameNormalized, query.authorUsername.trim().toLowerCase()))
        .limit(1);
      if (!u) {
        return { topics: [], replies: [], pagination: { page, limit } };
      }
      authorIdFilter = u.id;
    }

    const ilikePattern = `%${escapeIlike(rawQ)}%`;
    const conditions = [sql`t."status" = 'published'`];
    if (query.titlesOnly) {
      conditions.push(sql`t."title" ILIKE ${ilikePattern} ESCAPE '\\'`);
    } else {
      conditions.push(
        sql`(t."search_tsv" @@ plainto_tsquery('simple', ${rawQ}) OR t."title" ILIKE ${ilikePattern} ESCAPE '\\' OR t."plain_text" ILIKE ${ilikePattern} ESCAPE '\\')`,
      );
    }
    if (forumIdFilter) conditions.push(sql`t."forum_id" = ${forumIdFilter}::uuid`);
    if (authorIdFilter) conditions.push(sql`t."author_user_id" = ${authorIdFilter}::uuid`);
    if (query.status === "open") conditions.push(sql`t."is_locked" = false`);
    if (query.status === "locked") conditions.push(sql`t."is_locked" = true`);
    if (query.status === "pinned") conditions.push(sql`t."is_pinned" = true`);
    if (query.replyFilter === "unanswered") conditions.push(sql`t."replies_count" = 0`);
    if (query.replyFilter === "with_replies") conditions.push(sql`t."replies_count" > 0`);

    const topicIdsRes = await this.dbHandle.db.execute(sql`
      SELECT t."id"
      FROM "app"."forum_topics" t
      INNER JOIN "app"."forums" f ON f."id" = t."forum_id"
      WHERE f."scope_type" = 'platform' AND f."community_id" IS NULL AND ${sql.join(conditions, sql` AND `)}
      ORDER BY t."last_activity_at" DESC
      LIMIT ${limit} OFFSET ${offset}
    `);
    const foundTopicIds = (
      (topicIdsRes as unknown as { rows?: Array<{ id: string }> }).rows ?? []
    ).map((r) => r.id);

    const topicRows =
      foundTopicIds.length > 0
        ? await this.dbHandle.db
            .select()
            .from(forumTopics)
            .where(inArray(forumTopics.id, foundTopicIds))
            .orderBy(desc(forumTopics.lastActivityAt))
        : [];
    const topics = await this.hydrateTopicSummaries(topicRows, null, viewer);

    const repliesOut: Array<{
      id: string;
      topicId: string;
      topicTitle: string;
      forumSlug: string;
      replyNumber: number;
      excerpt: string;
      authorUsername: string;
      createdAt: string;
    }> = [];

    if (query.includeReplies !== false && !query.titlesOnly) {
      const rConds = [
        sql`r."status" = 'published'`,
        sql`t."status" = 'published'`,
        sql`f."scope_type" = 'platform'`,
        sql`f."community_id" IS NULL`,
        sql`(r."search_tsv" @@ plainto_tsquery('simple', ${rawQ}) OR r."plain_text" ILIKE ${ilikePattern} ESCAPE '\\')`,
      ];
      if (forumIdFilter) rConds.push(sql`t."forum_id" = ${forumIdFilter}::uuid`);
      if (authorIdFilter) rConds.push(sql`r."author_user_id" = ${authorIdFilter}::uuid`);

      const rRes = await this.dbHandle.db.execute(sql`
        SELECT
          r."id", r."topic_id", r."author_user_id", r."reply_number", r."plain_text", r."created_at",
          t."title" AS topic_title,
          f."slug" AS forum_slug, f."visibility" AS forum_visibility,
          u."username" AS author_username
        FROM "app"."forum_replies" r
        INNER JOIN "app"."forum_topics" t ON t."id" = r."topic_id"
        INNER JOIN "app"."forums" f ON f."id" = t."forum_id"
        INNER JOIN "app"."users" u ON u."id" = r."author_user_id"
        WHERE ${sql.join(rConds, sql` AND `)}
        ORDER BY r."created_at" DESC
        LIMIT ${limit} OFFSET ${offset}
      `);

      const rRows =
        (
          rRes as unknown as {
            rows?: Array<{
              id: string;
              topic_id: string;
              author_user_id: string;
              reply_number: number;
              plain_text: string;
              created_at: Date;
              topic_title: string;
              forum_slug: string;
              forum_visibility: string;
              author_username: string;
            }>;
          }
        ).rows ?? [];

      for (const r of rRows) {
        const vis = await this.visibilityService.canViewForumReply({
          forumVisibility: r.forum_visibility as "public" | "members_only" | "staff_only",
          authorUserId: r.author_user_id,
          viewerUserId: viewer.userId,
          viewerIsStaff: viewer.isStaff,
          status: "published",
        });
        if (!vis.allowed) continue;
        repliesOut.push({
          id: r.id,
          topicId: r.topic_id,
          topicTitle: r.topic_title,
          forumSlug: r.forum_slug,
          replyNumber: r.reply_number,
          excerpt: r.plain_text.slice(0, 220),
          authorUsername: r.author_username,
          createdAt: new Date(r.created_at).toISOString(),
        });
      }
    }

    return {
      topics,
      replies: repliesOut,
      pagination: { page, limit },
    };
  }

  async createTopic(
    userId: string,
    forumSlug: string,
    input: {
      title: string;
      contentFormat?: "rich_text" | "bbcode";
      rawSource: string;
      mediaIds?: string[];
      poll?: {
        question: string;
        options: string[];
        allowMultiple?: boolean;
        closesInDays?: number;
      };
    },
    viewer: ForumViewerContext,
  ) {
    const eligibility = await this.assertPostingEligibility(userId);

    const [board] = await this.dbHandle.db
      .select()
      .from(forums)
      .where(
        and(
          eq(forums.slug, forumSlug),
          eq(forums.scopeType, "platform"),
          isNull(forums.communityId),
        ),
      )
      .limit(1);
    if (!board || board.isArchived) {
      throw new NotFoundException("Forum not found");
    }

    const vis = this.visibilityService.canViewForum({
      forumVisibility: board.visibility as "public" | "members_only" | "staff_only",
      viewerUserId: userId,
      viewerIsStaff: viewer.isStaff,
    });
    if (!vis.allowed) {
      throw new NotFoundException("Forum not found");
    }
    if (board.isReadOnly || board.postingPolicy === "read_only") {
      throw new ForbiddenException("This forum is read-only");
    }
    if (
      (board.isStaffOnlyTopics ||
        board.postingPolicy === "staff_only_topics" ||
        board.postingPolicy === "staff_only_all") &&
      !viewer.permissions?.has("forums.official.publish")
    ) {
      throw new ForbiddenException("Only authorized staff may create topics in this forum");
    }

    const title = (input.title ?? "").trim();
    if (
      title.length < FORUM_LIMITS.topicTitleMinChars ||
      title.length > FORUM_LIMITS.topicTitleMaxChars
    ) {
      throw new BadRequestException(
        `Topic title must be between ${FORUM_LIMITS.topicTitleMinChars} and ${FORUM_LIMITS.topicTitleMaxChars} characters`,
      );
    }

    const format = input.contentFormat === "bbcode" ? "bbcode" : "rich_text";
    const validMediaIds = await this.validateAuthorMediaIds(
      userId,
      input.mediaIds ?? [],
      ["forum_attachment", "general", "post_image", "blog_inline"],
      FORUM_LIMITS.topicMaxImages,
    );
    const allowedEmoticonKeys = await this.getActiveEmoticonKeys();

    const rendered = this.renderAndSanitizeContent({
      format,
      rawSource: input.rawSource,
      allowedMediaIds: new Set(validMediaIds),
      allowedEmoticonKeys,
      maxImages: FORUM_LIMITS.topicMaxImages,
      maxChars: FORUM_LIMITS.topicBodyMaxChars,
      linkContext: board.isStaffOnlyTopics ? "official_announcement" : "general_ugc",
    });

    // Deterministic anti-spam duplicate topic cooldown (5 minutes)
    const dupRes = await this.dbHandle.db.execute(sql`
      SELECT "id" FROM "app"."forum_topics"
      WHERE "author_user_id" = ${userId}::uuid
        AND "forum_id" = ${board.id}::uuid
        AND "content_sha256" = ${rendered.contentSha256}
        AND "created_at" >= now() - interval '5 minutes'
      LIMIT 1
    `);
    if (((dupRes as unknown as { rows?: Array<{ id: string }> }).rows ?? []).length > 0) {
      throw new HttpException(
        "Duplicate topic detected within cooldown window",
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    // Validate optional poll
    let pollSpec: {
      question: string;
      options: string[];
      allowMultiple: boolean;
      closesAt: Date | null;
    } | null = null;
    if (input.poll) {
      const q = (input.poll.question ?? "").trim();
      const opts = (input.poll.options ?? []).map((o) => o.trim()).filter(Boolean);
      if (
        q.length < FORUM_LIMITS.pollQuestionMinChars ||
        q.length > FORUM_LIMITS.pollQuestionMaxChars
      ) {
        throw new BadRequestException("Poll question must be 3-200 characters");
      }
      if (opts.length < FORUM_LIMITS.pollMinOptions || opts.length > FORUM_LIMITS.pollMaxOptions) {
        throw new BadRequestException("Poll must have 2-10 options");
      }
      for (const o of opts) {
        if (o.length > FORUM_LIMITS.pollOptionMaxChars) {
          throw new BadRequestException("Poll options must be <= 100 characters");
        }
      }
      const closesInDays = input.poll.closesInDays
        ? Math.min(30, Math.max(1, Math.floor(input.poll.closesInDays)))
        : null;
      pollSpec = {
        question: q,
        options: opts,
        allowMultiple: input.poll.allowMultiple === true,
        closesAt: closesInDays ? new Date(Date.now() + closesInDays * 86_400_000) : null,
      };
    }

    const now = new Date();
    const created = await withTransaction(this.dbHandle.db, async (tx) => {
      const [topic] = await tx
        .insert(forumTopics)
        .values({
          forumId: board.id,
          authorUserId: userId,
          title,
          status: "pending_moderation",
          latestRevisionNumber: 1,
          contentFormat: format,
          contentSha256: rendered.contentSha256,
          hasPoll: pollSpec !== null,
          lastActivityUserId: userId,
          lastActivityAt: now,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      const [rev] = await tx
        .insert(forumTopicRevisions)
        .values({
          topicId: topic!.id,
          authorUserId: userId,
          revisionNumber: 1,
          title,
          contentFormat: format,
          rawSource: input.rawSource,
          sanitizedHtml: rendered.sanitizedHtml,
          plainText: rendered.plainText,
          mediaIdsJson: rendered.inlineMediaIds,
          contentSha256: rendered.contentSha256,
          status: "pending_moderation",
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      let pollId: string | null = null;
      if (pollSpec) {
        const [poll] = await tx
          .insert(forumPolls)
          .values({
            topicId: topic!.id,
            question: pollSpec.question,
            allowMultiple: pollSpec.allowMultiple,
            closesAt: pollSpec.closesAt,
            status: "pending_moderation",
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        pollId = poll!.id;
        for (let i = 0; i < pollSpec.options.length; i += 1) {
          await tx.insert(forumPollOptions).values({
            pollId: poll!.id,
            optionIndex: i,
            label: pollSpec.options[i]!,
          });
        }
      }

      return { topic: topic!, rev: rev!, pollId };
    });

    const moderationText = [
      title,
      rendered.plainText,
      pollSpec ? `${pollSpec.question} ${pollSpec.options.join(" ")}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    const modRes = await this.submitForumModeration({
      contentType: "forum_topic",
      externalRefId: `forum_topic:${created.topic.id}:rev:1`,
      authorUserId: userId,
      visibilityScope: board.visibility === "public" ? "public" : "private",
      textPayload: moderationText,
      minorContext: {
        authorAgeBand: eligibility.ageBand,
        authorVerifiedAdult: eligibility.verifiedAdult,
        minorInvolved: eligibility.ageBand === "minor_16_17",
      },
      linkContext: board.isStaffOnlyTopics ? "official_announcement" : "general_ugc",
    });

    let finalStatus: string = "pending_moderation";
    await withTransaction(this.dbHandle.db, async (tx) => {
      await tx
        .update(forumTopicRevisions)
        .set({ moderationItemId: modRes.itemId, updatedAt: new Date() })
        .where(eq(forumTopicRevisions.id, created.rev.id));

      if (modRes.lifecycleState === "approved") {
        finalStatus = "published";
        const pubNow = new Date();
        await tx
          .update(forumTopicRevisions)
          .set({ status: "approved_published", updatedAt: pubNow })
          .where(eq(forumTopicRevisions.id, created.rev.id));
        await tx
          .update(forumTopics)
          .set({
            status: "published",
            publishedRevisionId: created.rev.id,
            publishedRevisionNumber: 1,
            sanitizedHtml: rendered.sanitizedHtml,
            plainText: rendered.plainText,
            publishedAt: pubNow,
            lastActivityAt: pubNow,
            updatedAt: pubNow,
          })
          .where(eq(forumTopics.id, created.topic.id));

        for (let i = 0; i < rendered.inlineMediaIds.length; i += 1) {
          await tx
            .insert(forumTopicMedia)
            .values({
              topicId: created.topic.id,
              mediaObjectId: rendered.inlineMediaIds[i]!,
              sortOrder: i,
            })
            .onConflictDoNothing();
        }
        if (created.pollId) {
          await tx
            .update(forumPolls)
            .set({ status: "active", updatedAt: pubNow })
            .where(eq(forumPolls.id, created.pollId));
          await enqueueProgressionEventSafe(tx, {
            userId: created.topic.authorUserId,
            eventType: "forum.topic_approved",
            sourceEntityType: "forum_poll",
            sourceEntityId: created.pollId,
            idempotencyKey: `forum_poll:${created.pollId}`,
            occurredAt: pubNow,
          });
        }
        const [boardScope] = await tx
          .select({ scopeType: forums.scopeType })
          .from(forums)
          .where(eq(forums.id, created.topic.forumId))
          .limit(1);
        await enqueueProgressionEventSafe(tx, {
          userId: created.topic.authorUserId,
          eventType:
            boardScope?.scopeType === "community"
              ? "community.discussion_topic_approved"
              : "forum.topic_approved",
          sourceEntityType: "forum_topic",
          sourceEntityId: created.topic.id,
          idempotencyKey: `forum_topic:${created.topic.id}`,
          metadata: {
            charLength: rendered.plainText.length,
            scopeType: boardScope?.scopeType ?? "global",
          },
          occurredAt: pubNow,
        });
        await this.removalService.recalculateForumStatsInTx(tx, board.id, pubNow);
      } else if (modRes.lifecycleState === "rejected" || modRes.lifecycleState === "quarantined") {
        finalStatus = modRes.lifecycleState;
        await tx
          .update(forumTopicRevisions)
          .set({ status: modRes.lifecycleState, updatedAt: new Date() })
          .where(eq(forumTopicRevisions.id, created.rev.id));
        await tx
          .update(forumTopics)
          .set({ status: modRes.lifecycleState, updatedAt: new Date() })
          .where(eq(forumTopics.id, created.topic.id));
        if (created.pollId) {
          await tx
            .update(forumPolls)
            .set({ status: modRes.lifecycleState, updatedAt: new Date() })
            .where(eq(forumPolls.id, created.pollId));
        }
      }
    });

    if (finalStatus === "published") {
      this.emitInertXpEvent({
        eventType: "forum.xp_eligible.topic_approved",
        version: 1,
        actorUserId: userId,
        targetType: "forum_topic",
        targetId: created.topic.id,
        topicId: created.topic.id,
        reversibleRefId: `forum_topic:${created.topic.id}:rev:1`,
        antiFarmSignals: {
          isSelfReply: false,
          isConsecutiveBump: false,
          charCount: rendered.plainText.length,
          contentSha256: rendered.contentSha256,
        },
        awardedInPhase7: false,
        occurredAt: new Date().toISOString(),
      });
    }

    return {
      topicId: created.topic.id,
      status: finalStatus,
      moderationState: modRes.lifecycleState,
      warnings: rendered.warnings,
      unsupportedTags: rendered.unsupportedTags,
    };
  }

  private async hydrateAuthorSidebars(
    authorIds: readonly string[],
    viewer: ForumViewerContext,
    hideSignatures: boolean,
  ) {
    const unique = [...new Set(authorIds)];
    if (unique.length === 0) return new Map<string, Record<string, unknown>>();

    const [uRows, pRows, roleRows, sigRows, topicCountsRes, replyCountsRes] = await Promise.all([
      this.dbHandle.db
        .select({
          id: users.id,
          username: users.username,
          displayName: users.displayName,
          accountStatus: users.accountStatus,
          createdAt: users.createdAt,
        })
        .from(users)
        .where(inArray(users.id, unique)),
      this.dbHandle.db
        .select({
          userId: profiles.userId,
          avatarMediaId: profiles.avatarMediaId,
        })
        .from(profiles)
        .where(inArray(profiles.userId, unique)),
      this.dbHandle.db
        .select({
          userId: userRoles.userId,
          roleKey: roles.key,
          roleName: roles.name,
        })
        .from(userRoles)
        .innerJoin(roles, eq(roles.id, userRoles.roleId))
        .where(and(inArray(userRoles.userId, unique), isNull(userRoles.revokedAt))),
      hideSignatures
        ? []
        : this.dbHandle.db
            .select()
            .from(forumSignatures)
            .where(inArray(forumSignatures.userId, unique)),
      this.dbHandle.db
        .select({
          uid: forumTopics.authorUserId,
          n: sql<number>`count(*)::int`,
        })
        .from(forumTopics)
        .where(and(inArray(forumTopics.authorUserId, unique), eq(forumTopics.status, "published")))
        .groupBy(forumTopics.authorUserId),
      this.dbHandle.db
        .select({
          uid: forumReplies.authorUserId,
          n: sql<number>`count(*)::int`,
        })
        .from(forumReplies)
        .where(
          and(inArray(forumReplies.authorUserId, unique), eq(forumReplies.status, "published")),
        )
        .groupBy(forumReplies.authorUserId),
    ]);

    const profileMap = new Map(pRows.map((p) => [p.userId, p]));
    const staffBadgeMap = new Map<string, string>();
    for (const r of roleRows) {
      if (r.roleKey !== "user" && r.roleKey !== "official_creator") {
        staffBadgeMap.set(r.userId, r.roleName);
      }
    }
    const sigMap = new Map(sigRows.map((s) => [s.userId, s]));
    const postCountMap = new Map<string, number>();
    for (const row of topicCountsRes) {
      postCountMap.set(row.uid, (postCountMap.get(row.uid) ?? 0) + Number(row.n));
    }
    for (const row of replyCountsRes) {
      postCountMap.set(row.uid, (postCountMap.get(row.uid) ?? 0) + Number(row.n));
    }

    const out = new Map<string, Record<string, unknown>>();
    for (const u of uRows) {
      const prof = profileMap.get(u.id);
      const sig = sigMap.get(u.id);
      let signatureHtml: string | null = null;
      if (sig && !hideSignatures) {
        const sigVis = await this.visibilityService.canViewForumSignature({
          authorUserId: u.id,
          viewerUserId: viewer.userId,
          status: sig.status,
        });
        if (sigVis.allowed && sig.sanitizedHtml) {
          signatureHtml = sig.sanitizedHtml;
        }
      }
      out.set(u.id, {
        id: u.id,
        username: u.username,
        displayName: u.displayName,
        avatarUrl: prof?.avatarMediaId ? `/v1/media/${prof.avatarMediaId}/file` : null,
        staffBadge: staffBadgeMap.get(u.id) ?? null,
        joinedAt: u.createdAt.toISOString(),
        forumPostCount: postCountMap.get(u.id) ?? 0,
        signatureHtml,
        // Phase 9 & Phase 10 slots — strictly null in Phase 7 (zero fabrication!)
        progression: null,
        proSupporter: null,
      });
    }
    return out;
  }

  async getTopicThread(
    topicId: string,
    query: { page?: number; jump?: "latest" | "unread" },
    viewer: ForumViewerContext,
  ) {
    assertUuid(topicId, "Topic");

    const [topic] = await this.dbHandle.db
      .select()
      .from(forumTopics)
      .where(eq(forumTopics.id, topicId))
      .limit(1);
    if (!topic) {
      throw new NotFoundException("Topic not found");
    }

    if (topic.status === "merged" && topic.mergedIntoTopicId) {
      return {
        mergedIntoTopicId: topic.mergedIntoTopicId,
        redirect: `/forum/topics/${topic.mergedIntoTopicId}`,
      };
    }

    const [board] = await this.dbHandle.db
      .select()
      .from(forums)
      .where(
        and(
          eq(forums.id, topic.forumId),
          eq(forums.scopeType, "platform"),
          isNull(forums.communityId),
        ),
      )
      .limit(1);
    if (!board) {
      throw new NotFoundException("Topic not found");
    }

    const vis = await this.visibilityService.canViewForumTopic({
      forumVisibility: board.visibility as "public" | "members_only" | "staff_only",
      authorUserId: topic.authorUserId,
      viewerUserId: viewer.userId,
      viewerIsStaff: viewer.isStaff,
      status: topic.status,
    });
    if (!vis.allowed) {
      throw new NotFoundException("Topic not found");
    }

    // Increment view counter for published topics
    if (topic.status === "published") {
      await this.dbHandle.db
        .update(forumTopics)
        .set({ viewsCount: sql`${forumTopics.viewsCount} + 1` })
        .where(eq(forumTopics.id, topic.id));
    }

    const totalRepliesRes = await this.dbHandle.db.execute(sql`
      SELECT count(*)::int AS n FROM "app"."forum_replies"
      WHERE "topic_id" = ${topic.id}::uuid AND "status" IN ('published', 'deleted')
    `);
    const totalReplies = Number(
      ((totalRepliesRes as unknown as { rows?: Array<{ n: number }> }).rows ?? [])[0]?.n ?? 0,
    );
    const limit = FORUM_LIMITS.repliesPerPage;
    const totalPages = Math.max(1, Math.ceil(totalReplies / limit));

    let page = Math.max(1, Math.min(totalPages, Math.floor(Number(query.page ?? 1) || 1)));
    let firstUnreadReplyId: string | null = null;

    if (query.jump === "latest") {
      page = totalPages;
    } else if (query.jump === "unread" && viewer.userId) {
      const [readRow] = await this.dbHandle.db
        .select({ lastReadReplyNumber: forumTopicReads.lastReadReplyNumber })
        .from(forumTopicReads)
        .where(
          and(eq(forumTopicReads.userId, viewer.userId), eq(forumTopicReads.topicId, topic.id)),
        )
        .limit(1);
      const lastReadNum = readRow?.lastReadReplyNumber ?? 0;
      const unreadCountRes = await this.dbHandle.db.execute(sql`
        SELECT count(*)::int AS prior_count FROM "app"."forum_replies"
        WHERE "topic_id" = ${topic.id}::uuid
          AND "status" IN ('published', 'deleted')
          AND "reply_number" <= ${lastReadNum}
      `);
      const priorCount = Number(
        ((unreadCountRes as unknown as { rows?: Array<{ prior_count: number }> }).rows ?? [])[0]
          ?.prior_count ?? 0,
      );
      page = Math.min(totalPages, Math.floor(priorCount / limit) + 1);
      const [firstUnread] = await this.dbHandle.db
        .select({ id: forumReplies.id })
        .from(forumReplies)
        .where(
          and(
            eq(forumReplies.topicId, topic.id),
            eq(forumReplies.status, "published"),
            sql`${forumReplies.replyNumber} > ${lastReadNum}`,
          ),
        )
        .orderBy(asc(forumReplies.replyNumber))
        .limit(1);
      firstUnreadReplyId = firstUnread?.id ?? null;
    }

    const offset = (page - 1) * limit;
    const replyRows = await this.dbHandle.db
      .select()
      .from(forumReplies)
      .where(
        and(
          eq(forumReplies.topicId, topic.id),
          inArray(forumReplies.status, ["published", "deleted"]),
        ),
      )
      .orderBy(asc(forumReplies.replyNumber))
      .limit(limit)
      .offset(offset);

    // Check viewer signature preference
    let hideSignatures = false;
    if (viewer.userId) {
      const [pref] = await this.dbHandle.db
        .select({ hideForumSignatures: notificationPreferences.hideForumSignatures })
        .from(notificationPreferences)
        .where(eq(notificationPreferences.userId, viewer.userId))
        .limit(1);
      hideSignatures = pref?.hideForumSignatures === true;
    }

    const authorIds = [topic.authorUserId, ...replyRows.map((r) => r.authorUserId)];
    const authorMap = await this.hydrateAuthorSidebars(authorIds, viewer, hideSignatures);

    // Batch-load & live-revalidate forum_quote_references for all replies on this page!
    const replyIds = replyRows.map((r) => r.id);
    const quoteRows =
      replyIds.length > 0
        ? await this.dbHandle.db
            .select()
            .from(forumQuoteReferences)
            .where(inArray(forumQuoteReferences.quotingReplyId, replyIds))
            .orderBy(asc(forumQuoteReferences.quoteIndex))
        : [];

    const quotesByReply = new Map<
      string,
      Array<{
        quoteIndex: number;
        redacted: boolean;
        placeholder: string;
        sourceType: string;
        sourceId: string | null;
      }>
    >();
    for (const q of quoteRows) {
      let allowed = false;
      if (q.sourceType === "reply" && q.sourceReplyId) {
        const [srcReply] = await this.dbHandle.db
          .select({
            status: forumReplies.status,
            authorUserId: forumReplies.authorUserId,
          })
          .from(forumReplies)
          .where(eq(forumReplies.id, q.sourceReplyId))
          .limit(1);
        if (srcReply && srcReply.status === "published") {
          const dec = await this.visibilityService.canViewForumReply({
            forumVisibility: board.visibility as "public" | "members_only" | "staff_only",
            authorUserId: srcReply.authorUserId,
            viewerUserId: viewer.userId,
            viewerIsStaff: viewer.isStaff,
            status: srcReply.status,
          });
          allowed = dec.allowed;
        }
      } else if (q.sourceType === "topic" && q.sourceTopicId) {
        const [srcTopic] = await this.dbHandle.db
          .select({
            status: forumTopics.status,
            authorUserId: forumTopics.authorUserId,
            opRedactedByAuthor: forumTopics.opRedactedByAuthor,
          })
          .from(forumTopics)
          .where(eq(forumTopics.id, q.sourceTopicId))
          .limit(1);
        if (srcTopic && srcTopic.status === "published" && !srcTopic.opRedactedByAuthor) {
          const dec = await this.visibilityService.canViewForumTopic({
            forumVisibility: board.visibility as "public" | "members_only" | "staff_only",
            authorUserId: srcTopic.authorUserId,
            viewerUserId: viewer.userId,
            viewerIsStaff: viewer.isStaff,
            status: srcTopic.status,
          });
          allowed = dec.allowed;
        }
      }

      const list = quotesByReply.get(q.quotingReplyId) ?? [];
      list.push({
        quoteIndex: q.quoteIndex,
        redacted: !allowed,
        placeholder: "[Quoted content is no longer available]",
        sourceType: q.sourceType,
        sourceId: q.sourceReplyId ?? q.sourceTopicId ?? null,
      });
      quotesByReply.set(q.quotingReplyId, list);
    }

    const renderedReplies = [];
    for (const r of replyRows) {
      if (r.status === "deleted") {
        renderedReplies.push({
          id: r.id,
          replyNumber: r.replyNumber,
          status: "deleted",
          hiddenPlaceholder: "[Reply removed by author]",
          sanitizedHtml: null,
          plainText: null,
          author: null,
          quotes: [],
          reactionsCount: 0,
          editCount: 0,
          editedAt: null,
          createdAt: r.createdAt.toISOString(),
        });
        continue;
      }

      const rVis = await this.visibilityService.canViewForumReply({
        forumVisibility: board.visibility as "public" | "members_only" | "staff_only",
        authorUserId: r.authorUserId,
        viewerUserId: viewer.userId,
        viewerIsStaff: viewer.isStaff,
        status: r.status,
      });

      if (!rVis.allowed) {
        // Blocked / inactive author reply in shared public thread renders minimal placeholder with ZERO identity/quote leakage
        renderedReplies.push({
          id: r.id,
          replyNumber: r.replyNumber,
          status: "hidden",
          hiddenPlaceholder: "[Hidden reply]",
          sanitizedHtml: null,
          plainText: null,
          author: null,
          quotes: [],
          reactionsCount: 0,
          editCount: 0,
          editedAt: null,
          createdAt: r.createdAt.toISOString(),
        });
        continue;
      }

      // Server-side live quote redaction in rendered HTML (balanced blockquote nesting scanner)
      const rQuotes = quotesByReply.get(r.id) ?? [];
      let safeHtml = r.sanitizedHtml;
      for (const q of rQuotes) {
        if (q.redacted) {
          safeHtml = redactBalancedBlockquoteByIndex(safeHtml, q.quoteIndex);
        }
      }

      renderedReplies.push({
        id: r.id,
        replyNumber: r.replyNumber,
        status: r.status,
        hiddenPlaceholder: null,
        sanitizedHtml: safeHtml,
        plainText: rQuotes.some((q) => q.redacted) ? "" : r.plainText,
        author: authorMap.get(r.authorUserId) ?? null,
        quotes: rQuotes,
        reactionsCount: r.reactionsCount,
        editCount: r.editCount,
        editedAt: r.editedAt?.toISOString() ?? null,
        createdAt: r.createdAt.toISOString(),
        canEdit: viewer.userId === r.authorUserId && !topic.isLocked,
        canDelete: viewer.userId === r.authorUserId,
      });
    }

    // Load poll if present
    let pollData: Record<string, unknown> | null = null;
    if (topic.hasPoll) {
      const [poll] = await this.dbHandle.db
        .select()
        .from(forumPolls)
        .where(eq(forumPolls.topicId, topic.id))
        .limit(1);
      if (poll && (poll.status === "active" || poll.status === "closed")) {
        const opts = await this.dbHandle.db
          .select()
          .from(forumPollOptions)
          .where(eq(forumPollOptions.pollId, poll.id))
          .orderBy(asc(forumPollOptions.optionIndex));
        const viewerVotes = viewer.userId
          ? await this.dbHandle.db
              .select({ optionId: forumPollVotes.optionId })
              .from(forumPollVotes)
              .where(
                and(eq(forumPollVotes.pollId, poll.id), eq(forumPollVotes.userId, viewer.userId)),
              )
          : [];
        const isClosed =
          poll.status === "closed" ||
          topic.isLocked ||
          (poll.closesAt !== null && poll.closesAt.getTime() <= Date.now());
        pollData = {
          id: poll.id,
          question: poll.question,
          allowMultiple: poll.allowMultiple,
          closesAt: poll.closesAt?.toISOString() ?? null,
          isClosed,
          totalVotes: poll.totalVotes,
          viewerVotedOptionIds: viewerVotes.map((v) => v.optionId),
          options: opts.map((o) => ({
            id: o.id,
            optionIndex: o.optionIndex,
            label: o.label,
            votesCount: o.votesCount,
          })),
        };
      }
    }

    // Subscription & favorite state for authenticated viewer
    let isSubscribed = false;
    let isFavorited = false;
    if (viewer.userId) {
      const [sub, fav] = await Promise.all([
        this.dbHandle.db
          .select({ id: forumTopicSubscriptions.id })
          .from(forumTopicSubscriptions)
          .where(
            and(
              eq(forumTopicSubscriptions.userId, viewer.userId),
              eq(forumTopicSubscriptions.topicId, topic.id),
            ),
          )
          .limit(1),
        this.dbHandle.db
          .select({ id: forumTopicFavorites.id })
          .from(forumTopicFavorites)
          .where(
            and(
              eq(forumTopicFavorites.userId, viewer.userId),
              eq(forumTopicFavorites.topicId, topic.id),
            ),
          )
          .limit(1),
      ]);
      isSubscribed = sub.length > 0;
      isFavorited = fav.length > 0;
    }

    const [group] = await this.dbHandle.db
      .select({
        id: forumCategoryGroups.id,
        groupKey: forumCategoryGroups.groupKey,
        name: forumCategoryGroups.name,
      })
      .from(forumCategoryGroups)
      .where(eq(forumCategoryGroups.id, board.groupId))
      .limit(1);

    return {
      group: group ?? null,
      forum: {
        id: board.id,
        slug: board.slug,
        name: board.name,
        isReadOnly: board.isReadOnly,
        safetyNotice: board.safetyNotice,
      },
      topic: {
        id: topic.id,
        title: topic.title,
        status: topic.status,
        isPinned: topic.isPinned,
        isGlobalAnnouncement: topic.isGlobalAnnouncement,
        isLocked: topic.isLocked,
        lockedReason: topic.lockedReason,
        isArchived: topic.isArchived,
        opRedactedByAuthor: topic.opRedactedByAuthor,
        sanitizedHtml: topic.opRedactedByAuthor
          ? "<p>[Original post removed by author]</p>"
          : topic.sanitizedHtml,
        plainText: topic.opRedactedByAuthor ? "[Original post removed by author]" : topic.plainText,
        contentFormat: topic.contentFormat,
        repliesCount: topic.repliesCount,
        viewsCount: topic.viewsCount + (topic.status === "published" ? 1 : 0),
        reactionsCount: topic.reactionsCount,
        editCount: topic.editCount,
        editedAt: topic.editedAt?.toISOString() ?? null,
        createdAt: topic.createdAt.toISOString(),
        author: authorMap.get(topic.authorUserId) ?? null,
        isSubscribed,
        isFavorited,
        canReply:
          viewer.userId !== null &&
          !board.isReadOnly &&
          !topic.isArchived &&
          (!topic.isLocked || viewer.permissions?.has("forums.lock") === true),
        canEdit:
          viewer.userId === topic.authorUserId && !topic.isLocked && !topic.opRedactedByAuthor,
        canDelete: viewer.userId === topic.authorUserId && !topic.opRedactedByAuthor,
      },
      poll: pollData,
      replies: renderedReplies,
      firstUnreadReplyId,
      pagination: {
        page,
        limit,
        total: totalReplies,
        totalPages,
      },
    };
  }

  async createReply(
    userId: string,
    topicId: string,
    input: {
      contentFormat?: "rich_text" | "bbcode";
      rawSource: string;
      mediaIds?: string[];
      parentReplyId?: string;
      quotes?: Array<{
        sourceType: "topic" | "reply";
        sourceId: string;
        excerptText: string;
        quoteDepth?: number;
      }>;
    },
    viewer: ForumViewerContext,
  ) {
    assertUuid(topicId, "Topic");
    const eligibility = await this.assertPostingEligibility(userId);

    const format = input.contentFormat === "bbcode" ? "bbcode" : "rich_text";
    const validMediaIds = await this.validateAuthorMediaIds(
      userId,
      input.mediaIds ?? [],
      ["forum_attachment", "general", "post_image", "blog_inline"],
      FORUM_LIMITS.replyMaxImages,
    );
    const allowedEmoticonKeys = await this.getActiveEmoticonKeys();

    const rendered = this.renderAndSanitizeContent({
      format,
      rawSource: input.rawSource,
      allowedMediaIds: new Set(validMediaIds),
      allowedEmoticonKeys,
      maxImages: FORUM_LIMITS.replyMaxImages,
      maxChars: FORUM_LIMITS.replyBodyMaxChars,
    });

    // Transactional FOR UPDATE lock on topic to prevent lock/delete/reply_number races!
    const now = new Date();
    const created = await withTransaction(this.dbHandle.db, async (tx) => {
      const topicLockRes = await tx.execute(sql`
        SELECT * FROM "app"."forum_topics"
        WHERE "id" = ${topicId}::uuid
        FOR UPDATE
      `);
      const topicRow = ((topicLockRes as unknown as { rows?: Array<Record<string, unknown>> })
        .rows ?? [])[0];
      if (!topicRow) {
        throw new NotFoundException("Topic not found");
      }

      const [board] = await tx
        .select()
        .from(forums)
        .where(eq(forums.id, String(topicRow.forum_id)))
        .limit(1);
      if (!board || board.isArchived) {
        throw new NotFoundException("Forum not found");
      }

      const vis = await this.visibilityService.canViewForumTopic({
        forumVisibility: board.visibility as "public" | "members_only" | "staff_only",
        authorUserId: String(topicRow.author_user_id),
        viewerUserId: userId,
        viewerIsStaff: viewer.isStaff,
        status: String(topicRow.status),
      });
      if (!vis.allowed || String(topicRow.status) !== "published") {
        throw new NotFoundException("Topic not found");
      }

      if (board.isReadOnly || board.postingPolicy === "read_only") {
        throw new ForbiddenException("This forum is read-only");
      }
      if (topicRow.is_archived) {
        throw new ForbiddenException("This topic is archived");
      }
      if (Boolean(topicRow.is_locked) && !viewer.permissions?.has("forums.lock")) {
        throw new ForbiddenException({
          code: "TOPIC_LOCKED",
          message: "This topic is locked and cannot accept new replies",
        });
      }

      // Deterministic duplicate reply cooldown (2 minutes)
      const dupRes = await tx.execute(sql`
        SELECT "id" FROM "app"."forum_replies"
        WHERE "topic_id" = ${topicId}::uuid
          AND "author_user_id" = ${userId}::uuid
          AND "content_sha256" = ${rendered.contentSha256}
          AND "created_at" >= now() - interval '2 minutes'
        LIMIT 1
      `);
      if (((dupRes as unknown as { rows?: Array<{ id: string }> }).rows ?? []).length > 0) {
        throw new HttpException(
          "Duplicate reply detected within cooldown window",
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }

      const isSelfReply = String(topicRow.author_user_id) === userId;
      const isConsecutiveBump =
        String(topicRow.last_activity_user_id ?? "") === userId &&
        Number(topicRow.replies_count ?? 0) > 0;

      const replyNumber = Number(topicRow.next_reply_number ?? 1);
      await tx
        .update(forumTopics)
        .set({ nextReplyNumber: replyNumber + 1, updatedAt: now })
        .where(eq(forumTopics.id, topicId));

      const [reply] = await tx
        .insert(forumReplies)
        .values({
          topicId,
          authorUserId: userId,
          replyNumber,
          parentReplyId:
            input.parentReplyId && UUID_RE.test(input.parentReplyId) ? input.parentReplyId : null,
          status: "pending_moderation",
          latestRevisionNumber: 1,
          contentFormat: format,
          contentSha256: rendered.contentSha256,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      const [rev] = await tx
        .insert(forumReplyRevisions)
        .values({
          replyId: reply!.id,
          authorUserId: userId,
          revisionNumber: 1,
          contentFormat: format,
          rawSource: input.rawSource,
          sanitizedHtml: rendered.sanitizedHtml,
          plainText: rendered.plainText,
          mediaIdsJson: rendered.inlineMediaIds,
          contentSha256: rendered.contentSha256,
          status: "pending_moderation",
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      // Merge quotes from explicit API payload + BBCode parsed quotes (max 3)
      const combinedQuotes: Array<{
        sourceType: "topic" | "reply";
        sourceId: string;
        excerptText: string;
        quoteDepth: number;
      }> = [];
      for (const q of input.quotes ?? []) {
        if (combinedQuotes.length >= FORUM_LIMITS.maxQuotesPerReply) break;
        if (!UUID_RE.test(q.sourceId)) continue;
        combinedQuotes.push({
          sourceType: q.sourceType,
          sourceId: q.sourceId.toLowerCase(),
          excerptText: (q.excerptText ?? "").slice(0, FORUM_LIMITS.maxQuoteExcerptChars),
          quoteDepth: Math.min(FORUM_LIMITS.maxQuoteDepth, Math.max(1, q.quoteDepth ?? 1)),
        });
      }
      for (const bq of rendered.quotes) {
        if (combinedQuotes.length >= FORUM_LIMITS.maxQuotesPerReply) break;
        if (!bq.sourceType || !bq.sourceId) continue;
        if (combinedQuotes.some((c) => c.sourceId === bq.sourceId)) continue;
        combinedQuotes.push({
          sourceType: bq.sourceType,
          sourceId: bq.sourceId,
          excerptText: bq.excerptText.slice(0, FORUM_LIMITS.maxQuoteExcerptChars),
          quoteDepth: Math.min(FORUM_LIMITS.maxQuoteDepth, Math.max(1, bq.quoteDepth)),
        });
      }

      for (let i = 0; i < combinedQuotes.length; i += 1) {
        const q = combinedQuotes[i]!;
        let sourceAuthorUserId: string | null = null;
        if (q.sourceType === "reply") {
          const [sr] = await tx
            .select({ authorUserId: forumReplies.authorUserId })
            .from(forumReplies)
            .where(eq(forumReplies.id, q.sourceId))
            .limit(1);
          sourceAuthorUserId = sr?.authorUserId ?? null;
        } else {
          const [st] = await tx
            .select({ authorUserId: forumTopics.authorUserId })
            .from(forumTopics)
            .where(eq(forumTopics.id, q.sourceId))
            .limit(1);
          sourceAuthorUserId = st?.authorUserId ?? null;
        }
        await tx.insert(forumQuoteReferences).values({
          quotingReplyId: reply!.id,
          quoteIndex: i,
          sourceType: q.sourceType,
          sourceTopicId: q.sourceType === "topic" ? q.sourceId : topicId,
          sourceReplyId: q.sourceType === "reply" ? q.sourceId : null,
          sourceAuthorUserId,
          excerptText: q.excerptText,
          quoteDepth: q.quoteDepth,
        });
      }

      return {
        reply: reply!,
        rev: rev!,
        board,
        topicAuthorId: String(topicRow.author_user_id),
        topicTitle: String(topicRow.title),
        isSelfReply,
        isConsecutiveBump,
      };
    });

    const modRes = await this.submitForumModeration({
      contentType: "forum_reply",
      externalRefId: `forum_reply:${created.reply.id}:rev:1`,
      authorUserId: userId,
      visibilityScope: created.board.visibility === "public" ? "public" : "private",
      textPayload: rendered.plainText,
      minorContext: {
        authorAgeBand: eligibility.ageBand,
        authorVerifiedAdult: eligibility.verifiedAdult,
        minorInvolved: eligibility.ageBand === "minor_16_17",
      },
    });

    let finalStatus = "pending_moderation";
    await withTransaction(this.dbHandle.db, async (tx) => {
      await tx
        .update(forumReplyRevisions)
        .set({ moderationItemId: modRes.itemId, updatedAt: new Date() })
        .where(eq(forumReplyRevisions.id, created.rev.id));

      if (modRes.lifecycleState === "approved") {
        // Re-check topic lock & status inside FOR UPDATE before promoting!
        const tLock = await tx.execute(sql`
          SELECT "status", "is_locked", "is_archived", "forum_id"
          FROM "app"."forum_topics"
          WHERE "id" = ${topicId}::uuid
          FOR UPDATE
        `);
        const tState = ((tLock as unknown as { rows?: Array<Record<string, unknown>> }).rows ??
          [])[0];
        if (
          !tState ||
          String(tState.status) !== "published" ||
          Boolean(tState.is_archived) ||
          (Boolean(tState.is_locked) && !viewer.permissions?.has("forums.lock"))
        ) {
          finalStatus = "rejected";
          await tx
            .update(forumReplyRevisions)
            .set({ status: "rejected", updatedAt: new Date() })
            .where(eq(forumReplyRevisions.id, created.rev.id));
          await tx
            .update(forumReplies)
            .set({ status: "rejected", updatedAt: new Date() })
            .where(eq(forumReplies.id, created.reply.id));
          return;
        }

        finalStatus = "published";
        const pubNow = new Date();
        await tx
          .update(forumReplyRevisions)
          .set({ status: "approved_published", updatedAt: pubNow })
          .where(eq(forumReplyRevisions.id, created.rev.id));
        await tx
          .update(forumReplies)
          .set({
            status: "published",
            publishedRevisionId: created.rev.id,
            publishedRevisionNumber: 1,
            sanitizedHtml: rendered.sanitizedHtml,
            plainText: rendered.plainText,
            publishedAt: pubNow,
            updatedAt: pubNow,
          })
          .where(eq(forumReplies.id, created.reply.id));

        for (let i = 0; i < rendered.inlineMediaIds.length; i += 1) {
          await tx
            .insert(forumReplyMedia)
            .values({
              replyId: created.reply.id,
              mediaObjectId: rendered.inlineMediaIds[i]!,
              sortOrder: i,
            })
            .onConflictDoNothing();
        }
        await enqueueProgressionEventSafe(tx, {
          userId: created.reply.authorUserId,
          eventType:
            created.board.scopeType === "community"
              ? "community.discussion_reply_approved"
              : "forum.reply_meaningful",
          sourceEntityType: "forum_reply",
          sourceEntityId: created.reply.id,
          idempotencyKey: `forum_reply:${created.reply.id}`,
          metadata: {
            charLength: rendered.plainText.length,
            scopeType: created.board.scopeType,
          },
          occurredAt: pubNow,
        });

        await tx
          .update(forumTopics)
          .set({
            repliesCount: sql`${forumTopics.repliesCount} + 1`,
            lastReplyId: created.reply.id,
            lastActivityUserId: userId,
            lastActivityAt: created.isConsecutiveBump ? undefined : pubNow,
            updatedAt: pubNow,
          })
          .where(eq(forumTopics.id, topicId));

        await this.removalService.recalculateForumStatsInTx(tx, String(tState.forum_id), pubNow);
      } else if (modRes.lifecycleState === "rejected" || modRes.lifecycleState === "quarantined") {
        finalStatus = modRes.lifecycleState;
        await tx
          .update(forumReplyRevisions)
          .set({ status: modRes.lifecycleState, updatedAt: new Date() })
          .where(eq(forumReplyRevisions.id, created.rev.id));
        await tx
          .update(forumReplies)
          .set({ status: modRes.lifecycleState, updatedAt: new Date() })
          .where(eq(forumReplies.id, created.reply.id));
      }
    });

    if (finalStatus === "published") {
      await this.notifySubscribersForReply({
        actorUserId: userId,
        actorAgeBand: eligibility.ageBand,
        topicId,
        topicTitle: created.topicTitle,
        replyId: created.reply.id,
        replyNumber: created.reply.replyNumber,
      });

      this.emitInertXpEvent({
        eventType: "forum.xp_eligible.reply_approved",
        version: 1,
        actorUserId: userId,
        targetType: "forum_reply",
        targetId: created.reply.id,
        topicId,
        reversibleRefId: `forum_reply:${created.reply.id}:rev:1`,
        antiFarmSignals: {
          isSelfReply: created.isSelfReply,
          isConsecutiveBump: created.isConsecutiveBump,
          charCount: rendered.plainText.length,
          contentSha256: rendered.contentSha256,
        },
        awardedInPhase7: false,
        occurredAt: new Date().toISOString(),
      });
    }

    return {
      replyId: created.reply.id,
      replyNumber: created.reply.replyNumber,
      status: finalStatus,
      moderationState: modRes.lifecycleState,
      warnings: rendered.warnings,
      unsupportedTags: rendered.unsupportedTags,
    };
  }

  /**
   * Anti-contact-bypass minor guard: non-friend adults NEVER ping minors via
   * forum reply/quote/mention/subscription notifications.
   */
  private async notifySubscribersForReply(params: {
    actorUserId: string;
    actorAgeBand: "adult" | "minor_16_17";
    topicId: string;
    topicTitle: string;
    replyId: string;
    replyNumber: number;
  }): Promise<void> {
    const subs = await this.dbHandle.db
      .select({
        userId: forumTopicSubscriptions.userId,
        notifyMode: forumTopicSubscriptions.notifyMode,
      })
      .from(forumTopicSubscriptions)
      .where(eq(forumTopicSubscriptions.topicId, params.topicId))
      .limit(100);

    for (const sub of subs) {
      if (sub.userId === params.actorUserId || sub.notifyMode === "muted") continue;
      const blocked = await this.visibilityService.isBlockedBetween(params.actorUserId, sub.userId);
      if (blocked) continue;

      // Cross-age anti-contact-bypass guard: if actor is adult and recipient is minor, require friendship
      if (params.actorAgeBand === "adult") {
        const [recipAge] = await this.dbHandle.db
          .select({ ageBand: userAgeState.ageBand })
          .from(userAgeState)
          .where(eq(userAgeState.userId, sub.userId))
          .limit(1);
        if (recipAge?.ageBand === "minor_16_17") {
          const [low, high] =
            params.actorUserId < sub.userId
              ? [params.actorUserId, sub.userId]
              : [sub.userId, params.actorUserId];
          const frRes = await this.dbHandle.db.execute(sql`
            SELECT "id" FROM "app"."friendships"
            WHERE "user_low_id" = ${low}::uuid AND "user_high_id" = ${high}::uuid
            LIMIT 1
          `);
          if (((frRes as unknown as { rows?: Array<{ id: string }> }).rows ?? []).length === 0) {
            continue;
          }
        }
      }

      await this.dbHandle.db
        .insert(notifications)
        .values({
          recipientUserId: sub.userId,
          actorUserId: params.actorUserId,
          eventType: "forum_reply",
          targetType: "forum_reply",
          targetId: params.replyId,
          groupKey: `forum_reply:${params.topicId}`,
          safeSummary: `New reply #${params.replyNumber} in "${params.topicTitle.slice(0, 80)}"`,
          metadataJson: {
            topicId: params.topicId,
            replyId: params.replyId,
            replyNumber: params.replyNumber,
          },
        })
        .onConflictDoNothing();
    }
  }

  async editTopic(
    userId: string,
    topicId: string,
    input: {
      title?: string;
      contentFormat?: "rich_text" | "bbcode";
      rawSource: string;
      mediaIds?: string[];
      editReason?: string;
    },
  ) {
    assertUuid(topicId, "Topic");
    const eligibility = await this.assertPostingEligibility(userId);

    const [topic] = await this.dbHandle.db
      .select()
      .from(forumTopics)
      .where(eq(forumTopics.id, topicId))
      .limit(1);
    if (!topic || topic.authorUserId !== userId) {
      throw new NotFoundException("Topic not found");
    }
    if (topic.isLocked || topic.isArchived || topic.opRedactedByAuthor) {
      throw new ForbiddenException("This topic cannot be edited");
    }
    if (
      topic.status === "quarantined" ||
      topic.status === "removed" ||
      topic.status === "deleted"
    ) {
      throw new ForbiddenException("Topic is not editable in its current moderation state");
    }

    const title = (input.title ?? topic.title).trim();
    if (
      title.length < FORUM_LIMITS.topicTitleMinChars ||
      title.length > FORUM_LIMITS.topicTitleMaxChars
    ) {
      throw new BadRequestException("Invalid topic title length");
    }

    const format = input.contentFormat === "bbcode" ? "bbcode" : "rich_text";
    const validMediaIds = await this.validateAuthorMediaIds(
      userId,
      input.mediaIds ?? [],
      ["forum_attachment", "general", "post_image", "blog_inline"],
      FORUM_LIMITS.topicMaxImages,
    );
    const allowedEmoticonKeys = await this.getActiveEmoticonKeys();

    const rendered = this.renderAndSanitizeContent({
      format,
      rawSource: input.rawSource,
      allowedMediaIds: new Set(validMediaIds),
      allowedEmoticonKeys,
      maxImages: FORUM_LIMITS.topicMaxImages,
      maxChars: FORUM_LIMITS.topicBodyMaxChars,
    });

    const now = new Date();
    const rev = await withTransaction(this.dbHandle.db, async (tx) => {
      const lockRes = await tx.execute(sql`
        SELECT "latest_revision_number" FROM "app"."forum_topics"
        WHERE "id" = ${topicId}::uuid FOR UPDATE
      `);
      const nextRevNum =
        Number(
          ((lockRes as unknown as { rows?: Array<{ latest_revision_number: number }> }).rows ??
            [])[0]?.latest_revision_number ?? 1,
        ) + 1;

      await tx
        .update(forumTopics)
        .set({ latestRevisionNumber: nextRevNum, updatedAt: now })
        .where(eq(forumTopics.id, topicId));

      const [inserted] = await tx
        .insert(forumTopicRevisions)
        .values({
          topicId,
          authorUserId: userId,
          revisionNumber: nextRevNum,
          title,
          contentFormat: format,
          rawSource: input.rawSource,
          sanitizedHtml: rendered.sanitizedHtml,
          plainText: rendered.plainText,
          mediaIdsJson: rendered.inlineMediaIds,
          contentSha256: rendered.contentSha256,
          editReason: input.editReason?.trim().slice(0, 200) ?? null,
          status: "pending_moderation",
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      return inserted!;
    });

    const modRes = await this.submitForumModeration({
      contentType: "forum_topic",
      externalRefId: `forum_topic:${topicId}:rev:${rev.revisionNumber}`,
      authorUserId: userId,
      visibilityScope: "public",
      textPayload: `${title}\n${rendered.plainText}`,
      minorContext: {
        authorAgeBand: eligibility.ageBand,
        authorVerifiedAdult: eligibility.verifiedAdult,
        minorInvolved: eligibility.ageBand === "minor_16_17",
      },
    });

    await withTransaction(this.dbHandle.db, async (tx) => {
      await tx
        .update(forumTopicRevisions)
        .set({ moderationItemId: modRes.itemId, updatedAt: new Date() })
        .where(eq(forumTopicRevisions.id, rev.id));

      if (modRes.lifecycleState === "approved") {
        const pubNow = new Date();
        await tx
          .update(forumTopicRevisions)
          .set({ status: "superseded", updatedAt: pubNow })
          .where(
            and(
              eq(forumTopicRevisions.topicId, topicId),
              eq(forumTopicRevisions.status, "approved_published"),
            ),
          );
        await tx
          .update(forumTopicRevisions)
          .set({ status: "approved_published", updatedAt: pubNow })
          .where(eq(forumTopicRevisions.id, rev.id));
        await tx
          .update(forumTopics)
          .set({
            title,
            status: "published",
            publishedRevisionId: rev.id,
            publishedRevisionNumber: rev.revisionNumber,
            editCount: sql`${forumTopics.editCount} + 1`,
            sanitizedHtml: rendered.sanitizedHtml,
            plainText: rendered.plainText,
            contentFormat: format,
            contentSha256: rendered.contentSha256,
            editedAt: pubNow,
            updatedAt: pubNow,
          })
          .where(eq(forumTopics.id, topicId));
      } else if (modRes.lifecycleState === "rejected" || modRes.lifecycleState === "quarantined") {
        await tx
          .update(forumTopicRevisions)
          .set({ status: modRes.lifecycleState, updatedAt: new Date() })
          .where(eq(forumTopicRevisions.id, rev.id));
      }
    });

    return {
      topicId,
      revisionNumber: rev.revisionNumber,
      moderationState: modRes.lifecycleState,
    };
  }

  async deleteTopic(userId: string, topicId: string) {
    assertUuid(topicId, "Topic");
    const [topic] = await this.dbHandle.db
      .select()
      .from(forumTopics)
      .where(eq(forumTopics.id, topicId))
      .limit(1);
    if (!topic || topic.authorUserId !== userId) {
      throw new NotFoundException("Topic not found");
    }

    const otherRepliesRes = await this.dbHandle.db.execute(sql`
      SELECT count(*)::int AS n FROM "app"."forum_replies"
      WHERE "topic_id" = ${topicId}::uuid
        AND "author_user_id" <> ${userId}::uuid
        AND "status" = 'published'
    `);
    const otherReplies = Number(
      ((otherRepliesRes as unknown as { rows?: Array<{ n: number }> }).rows ?? [])[0]?.n ?? 0,
    );

    const now = new Date();
    if (otherReplies > 0) {
      await this.dbHandle.db
        .update(forumTopics)
        .set({
          opRedactedByAuthor: true,
          sanitizedHtml: "<p>[Original post removed by author]</p>",
          plainText: "[Original post removed by author]",
          updatedAt: now,
        })
        .where(eq(forumTopics.id, topicId));
      return { deleted: true, mode: "op_tombstone" as const };
    }

    await withTransaction(this.dbHandle.db, async (tx) => {
      await this.removalService.propagateRemovalInTx(tx, {
        targetType: "forum_topic",
        targetId: topicId,
        newStatus: "deleted",
        now,
      });
    });
    return { deleted: true, mode: "soft_deleted" as const };
  }

  async deleteReply(userId: string, replyId: string) {
    assertUuid(replyId, "Reply");
    const [reply] = await this.dbHandle.db
      .select()
      .from(forumReplies)
      .where(eq(forumReplies.id, replyId))
      .limit(1);
    if (!reply || reply.authorUserId !== userId) {
      throw new NotFoundException("Reply not found");
    }

    await withTransaction(this.dbHandle.db, async (tx) => {
      await this.removalService.propagateRemovalInTx(tx, {
        targetType: "forum_reply",
        targetId: replyId,
        newStatus: "deleted",
        now: new Date(),
      });
    });
    return { deleted: true };
  }

  async listTopicRevisions(topicId: string, viewer: ForumViewerContext) {
    assertUuid(topicId, "Topic");
    const [topic] = await this.dbHandle.db
      .select({ authorUserId: forumTopics.authorUserId })
      .from(forumTopics)
      .where(eq(forumTopics.id, topicId))
      .limit(1);
    if (!topic) throw new NotFoundException("Topic not found");
    if (
      viewer.userId !== topic.authorUserId &&
      !viewer.permissions?.has("forums.topics.moderate")
    ) {
      throw new ForbiddenException("Revision history is restricted to the author and moderators");
    }
    const revs = await this.dbHandle.db
      .select()
      .from(forumTopicRevisions)
      .where(eq(forumTopicRevisions.topicId, topicId))
      .orderBy(desc(forumTopicRevisions.revisionNumber))
      .limit(50);
    return { revisions: revs };
  }

  async markBoardRead(userId: string, slug: string) {
    const [board] = await this.dbHandle.db
      .select({ id: forums.id })
      .from(forums)
      .where(eq(forums.slug, slug))
      .limit(1);
    if (!board) throw new NotFoundException("Forum not found");

    const now = new Date();
    await this.dbHandle.db
      .insert(forumBoardReads)
      .values({ userId, forumId: board.id, markedReadAt: now })
      .onConflictDoUpdate({
        target: [forumBoardReads.userId, forumBoardReads.forumId],
        set: { markedReadAt: now },
      });
    return { ok: true };
  }

  async markTopicRead(userId: string, topicId: string, lastReadReplyNumber = 0) {
    assertUuid(topicId, "Topic");
    const now = new Date();
    const safeNum = Math.max(0, Math.floor(lastReadReplyNumber));
    await this.dbHandle.db
      .insert(forumTopicReads)
      .values({ userId, topicId, lastReadReplyNumber: safeNum, lastReadAt: now })
      .onConflictDoUpdate({
        target: [forumTopicReads.userId, forumTopicReads.topicId],
        set: {
          lastReadReplyNumber: sql`GREATEST(${forumTopicReads.lastReadReplyNumber}, ${safeNum})`,
          lastReadAt: now,
        },
      });
    return { ok: true };
  }

  async setBoardSubscription(
    userId: string,
    slug: string,
    subscribe: boolean,
    viewer?: ForumViewerContext,
  ) {
    const [board] = await this.dbHandle.db
      .select({ id: forums.id, visibility: forums.visibility, isArchived: forums.isArchived })
      .from(forums)
      .where(eq(forums.slug, slug))
      .limit(1);
    if (!board) throw new NotFoundException("Forum not found");
    if (subscribe) {
      if (board.visibility === "staff_only" && !viewer?.isStaff) {
        throw new NotFoundException("Forum not found");
      }
      await this.dbHandle.db
        .insert(forumBoardSubscriptions)
        .values({ userId, forumId: board.id, notifyMode: "instant" })
        .onConflictDoNothing();
    } else {
      await this.dbHandle.db
        .delete(forumBoardSubscriptions)
        .where(
          and(
            eq(forumBoardSubscriptions.userId, userId),
            eq(forumBoardSubscriptions.forumId, board.id),
          ),
        );
    }
    return { subscribed: subscribe };
  }

  private async assertCanInteractWithTopic(
    userId: string,
    topicId: string,
    viewer?: ForumViewerContext,
  ) {
    const [row] = await this.dbHandle.db
      .select({
        id: forumTopics.id,
        authorUserId: forumTopics.authorUserId,
        status: forumTopics.status,
        isLocked: forumTopics.isLocked,
        forumVisibility: forums.visibility,
      })
      .from(forumTopics)
      .innerJoin(forums, eq(forums.id, forumTopics.forumId))
      .where(
        and(
          eq(forumTopics.id, topicId),
          eq(forums.scopeType, "platform"),
          isNull(forums.communityId),
        ),
      )
      .limit(1);
    if (!row) throw new NotFoundException("Topic not found");
    const vis = await this.visibilityService.canViewForumTopic({
      forumVisibility: row.forumVisibility as "public" | "members_only" | "staff_only",
      authorUserId: row.authorUserId,
      viewerUserId: userId,
      viewerIsStaff: Boolean(viewer?.isStaff),
      status: row.status,
    });
    if (!vis.allowed) throw new NotFoundException("Topic not found");
    return row;
  }

  async setTopicSubscription(
    userId: string,
    topicId: string,
    subscribe: boolean,
    viewer?: ForumViewerContext,
  ) {
    assertUuid(topicId, "Topic");
    if (subscribe) {
      await this.assertCanInteractWithTopic(userId, topicId, viewer);
      await this.dbHandle.db
        .insert(forumTopicSubscriptions)
        .values({ userId, topicId, notifyMode: "instant" })
        .onConflictDoNothing();
    } else {
      await this.dbHandle.db
        .delete(forumTopicSubscriptions)
        .where(
          and(
            eq(forumTopicSubscriptions.userId, userId),
            eq(forumTopicSubscriptions.topicId, topicId),
          ),
        );
    }
    return { subscribed: subscribe };
  }

  async setTopicFavorite(
    userId: string,
    topicId: string,
    favorite: boolean,
    viewer?: ForumViewerContext,
  ) {
    assertUuid(topicId, "Topic");
    if (favorite) {
      await this.assertCanInteractWithTopic(userId, topicId, viewer);
      await this.dbHandle.db
        .insert(forumTopicFavorites)
        .values({ userId, topicId })
        .onConflictDoNothing();
    } else {
      await this.dbHandle.db
        .delete(forumTopicFavorites)
        .where(
          and(eq(forumTopicFavorites.userId, userId), eq(forumTopicFavorites.topicId, topicId)),
        );
    }
    return { favorited: favorite };
  }

  async setReaction(
    userId: string,
    targetType: "forum_topic" | "forum_reply",
    targetId: string,
    reactionType: string | null,
    viewer?: ForumViewerContext,
  ) {
    assertUuid(targetId, targetType);
    if (reactionType !== null && !REACTION_TYPES.has(reactionType)) {
      throw new BadRequestException("Invalid reaction type");
    }

    if (reactionType !== null) {
      if (targetType === "forum_topic") {
        await this.assertCanInteractWithTopic(userId, targetId, viewer);
      } else {
        const [rRow] = await this.dbHandle.db
          .select({
            id: forumReplies.id,
            authorUserId: forumReplies.authorUserId,
            status: forumReplies.status,
            topicAuthorUserId: forumTopics.authorUserId,
            topicStatus: forumTopics.status,
            forumVisibility: forums.visibility,
          })
          .from(forumReplies)
          .innerJoin(forumTopics, eq(forumTopics.id, forumReplies.topicId))
          .innerJoin(forums, eq(forums.id, forumTopics.forumId))
          .where(eq(forumReplies.id, targetId))
          .limit(1);
        if (!rRow || rRow.topicStatus !== "published") {
          throw new NotFoundException("Reply not found");
        }
        const vis = await this.visibilityService.canViewForumReply({
          forumVisibility: rRow.forumVisibility as "public" | "members_only" | "staff_only",
          authorUserId: rRow.authorUserId,
          viewerUserId: userId,
          viewerIsStaff: Boolean(viewer?.isStaff),
          status: rRow.status,
        });
        const topicVis = await this.visibilityService.canViewForumTopic({
          forumVisibility: rRow.forumVisibility as "public" | "members_only" | "staff_only",
          authorUserId: rRow.topicAuthorUserId,
          viewerUserId: userId,
          viewerIsStaff: Boolean(viewer?.isStaff),
          status: rRow.topicStatus,
        });
        if (!vis.allowed || !topicVis.allowed) {
          throw new NotFoundException("Reply not found");
        }
      }
    }

    await withTransaction(this.dbHandle.db, async (tx) => {
      if (reactionType === null) {
        await tx
          .delete(contentReactions)
          .where(
            and(
              eq(contentReactions.userId, userId),
              eq(contentReactions.targetType, targetType),
              eq(contentReactions.targetId, targetId),
            ),
          );
      } else {
        await tx
          .insert(contentReactions)
          .values({ userId, targetType, targetId, reactionType })
          .onConflictDoUpdate({
            target: [
              contentReactions.userId,
              contentReactions.targetType,
              contentReactions.targetId,
            ],
            set: { reactionType },
          });
      }

      const cntRes = await tx.execute(sql`
        SELECT count(*)::int AS n FROM "app"."content_reactions"
        WHERE "target_type" = ${targetType} AND "target_id" = ${targetId}::uuid
      `);
      const cnt = Number(
        ((cntRes as unknown as { rows?: Array<{ n: number }> }).rows ?? [])[0]?.n ?? 0,
      );
      if (targetType === "forum_topic") {
        await tx
          .update(forumTopics)
          .set({ reactionsCount: cnt })
          .where(eq(forumTopics.id, targetId));
      } else {
        await tx
          .update(forumReplies)
          .set({ reactionsCount: cnt })
          .where(eq(forumReplies.id, targetId));
      }
    });

    return { ok: true, reactionType };
  }

  async votePoll(
    userId: string,
    topicId: string,
    optionIds: string[],
    viewer?: ForumViewerContext,
  ) {
    assertUuid(topicId, "Topic");
    await this.assertPostingEligibility(userId);
    if (!Array.isArray(optionIds) || optionIds.length === 0) {
      throw new BadRequestException("Select at least one poll option");
    }

    // Enforce forum visibility (staff_only, members_only) and bidirectional blocks fail-closed
    const topicRow = await this.assertCanInteractWithTopic(userId, topicId, viewer);
    if (topicRow.status !== "published") throw new NotFoundException("Topic not found");
    if (topicRow.isLocked) throw new ForbiddenException("Topic is locked");

    const uniqueOptIds = [...new Set(optionIds)];
    for (const id of uniqueOptIds) assertUuid(id, "Poll option");

    await withTransaction(this.dbHandle.db, async (tx) => {
      // Lock both topic (FOR SHARE) and poll (FOR UPDATE) to prevent lock-while-voting & concurrent duplicate votes
      const topicLockRes = await tx.execute(sql`
        SELECT "status", "is_locked" FROM "app"."forum_topics"
        WHERE "id" = ${topicId}::uuid FOR SHARE
      `);
      const lockedTopic = ((
        topicLockRes as unknown as { rows?: Array<{ status: string; is_locked: boolean }> }
      ).rows ?? [])[0];
      if (!lockedTopic || lockedTopic.status !== "published") {
        throw new NotFoundException("Topic not found");
      }
      if (lockedTopic.is_locked) {
        throw new ForbiddenException("Topic is locked");
      }

      const pollLockRes = await tx.execute(sql`
        SELECT "id", "status", "allow_multiple", "closes_at"
        FROM "app"."forum_polls"
        WHERE "topic_id" = ${topicId}::uuid
        FOR UPDATE
      `);
      const poll = ((
        pollLockRes as unknown as {
          rows?: Array<{
            id: string;
            status: string;
            allow_multiple: boolean;
            closes_at: Date | string | null;
          }>;
        }
      ).rows ?? [])[0];
      if (!poll || poll.status !== "active") {
        throw new NotFoundException("Active poll not found");
      }
      if (poll.closes_at && new Date(poll.closes_at).getTime() <= Date.now()) {
        throw new ForbiddenException("This poll has closed");
      }
      if (!poll.allow_multiple && uniqueOptIds.length > 1) {
        throw new BadRequestException("Only one option may be selected");
      }

      const existing = await tx
        .select({ id: forumPollVotes.id })
        .from(forumPollVotes)
        .where(and(eq(forumPollVotes.pollId, poll.id), eq(forumPollVotes.userId, userId)))
        .limit(1);
      if (existing.length > 0) {
        throw new ConflictException("You have already voted in this poll");
      }

      const validOpts = await tx
        .select({ id: forumPollOptions.id })
        .from(forumPollOptions)
        .where(
          and(eq(forumPollOptions.pollId, poll.id), inArray(forumPollOptions.id, uniqueOptIds)),
        );
      if (validOpts.length !== uniqueOptIds.length) {
        throw new BadRequestException("Invalid poll option");
      }

      for (const optId of uniqueOptIds) {
        await tx.insert(forumPollVotes).values({ pollId: poll.id, optionId: optId, userId });
        await tx
          .update(forumPollOptions)
          .set({ votesCount: sql`${forumPollOptions.votesCount} + 1` })
          .where(eq(forumPollOptions.id, optId));
      }
      await tx
        .update(forumPolls)
        .set({
          totalVotes: sql`${forumPolls.totalVotes} + ${uniqueOptIds.length}`,
          updatedAt: new Date(),
        })
        .where(eq(forumPolls.id, poll.id));
    });

    return { voted: true };
  }

  // ==================== DRAFTS ====================
  async listDrafts(userId: string) {
    const rows = await this.dbHandle.db
      .select()
      .from(forumDrafts)
      .where(eq(forumDrafts.authorUserId, userId))
      .orderBy(desc(forumDrafts.updatedAt))
      .limit(50);
    return { drafts: rows };
  }

  async saveDraft(
    userId: string,
    input: {
      id?: string;
      draftKind: "topic" | "reply";
      forumId?: string;
      topicId?: string;
      title?: string;
      contentFormat?: "rich_text" | "bbcode";
      rawSource: string;
      mediaIds?: string[];
      pollDraftJson?: Record<string, unknown> | null;
    },
  ) {
    const now = new Date();
    if (input.id) {
      assertUuid(input.id, "Draft");
      const [updated] = await this.dbHandle.db
        .update(forumDrafts)
        .set({
          title: (input.title ?? "").slice(0, 160),
          contentFormat: input.contentFormat === "bbcode" ? "bbcode" : "rich_text",
          rawSource: (input.rawSource ?? "").slice(0, 64_000),
          mediaIdsJson: input.mediaIds ?? [],
          pollDraftJson: input.pollDraftJson ?? null,
          draftVersion: sql`${forumDrafts.draftVersion} + 1`,
          updatedAt: now,
        })
        .where(and(eq(forumDrafts.id, input.id), eq(forumDrafts.authorUserId, userId)))
        .returning();
      if (!updated) throw new NotFoundException("Draft not found");
      return { draft: updated };
    }

    const [created] = await this.dbHandle.db
      .insert(forumDrafts)
      .values({
        authorUserId: userId,
        draftKind: input.draftKind,
        forumId: input.forumId && UUID_RE.test(input.forumId) ? input.forumId : null,
        topicId: input.topicId && UUID_RE.test(input.topicId) ? input.topicId : null,
        title: (input.title ?? "").slice(0, 160),
        contentFormat: input.contentFormat === "bbcode" ? "bbcode" : "rich_text",
        rawSource: (input.rawSource ?? "").slice(0, 64_000),
        mediaIdsJson: input.mediaIds ?? [],
        pollDraftJson: input.pollDraftJson ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    return { draft: created };
  }

  async deleteDraft(userId: string, draftId: string) {
    assertUuid(draftId, "Draft");
    await this.dbHandle.db
      .delete(forumDrafts)
      .where(and(eq(forumDrafts.id, draftId), eq(forumDrafts.authorUserId, userId)));
    return { deleted: true };
  }

  // ==================== SIGNATURES ====================
  async getMySignature(userId: string) {
    const [sig] = await this.dbHandle.db
      .select()
      .from(forumSignatures)
      .where(eq(forumSignatures.userId, userId))
      .limit(1);
    const [latestRev] = await this.dbHandle.db
      .select()
      .from(forumSignatureRevisions)
      .where(eq(forumSignatureRevisions.userId, userId))
      .orderBy(desc(forumSignatureRevisions.revisionNumber))
      .limit(1);
    return { signature: sig ?? null, latestRevision: latestRev ?? null };
  }

  async upsertMySignature(
    userId: string,
    input: {
      contentFormat?: "rich_text" | "bbcode";
      rawSource: string;
      mediaId?: string | null;
    },
  ) {
    const eligibility = await this.assertPostingEligibility(userId);
    const allowedEmoticonKeys = await this.getActiveEmoticonKeys();
    const validMedia = input.mediaId
      ? await this.validateAuthorMediaIds(
          userId,
          [input.mediaId],
          ["forum_signature_image", "forum_attachment"],
          1,
        )
      : [];

    const format = input.contentFormat === "bbcode" ? "bbcode" : "rich_text";
    const htmlInput =
      format === "bbcode"
        ? bbcodeToSafeHtml(input.rawSource, {
            allowedMediaIds: new Set(validMedia),
            allowedEmoticonKeys,
            maxImages: 1,
            signatureMode: true,
          }).sanitized.sanitizedHtml
        : input.rawSource;

    const sig = sanitizeForumSignatureHtml(htmlInput, {
      allowedMediaIds: new Set(validMedia),
      allowedEmoticonKeys,
    });
    if (sig.exceedsLimits) {
      throw new BadRequestException(
        sig.diagnostics
          .filter((d) => d.severity === "error")
          .map((d) => d.message)
          .join("; "),
      );
    }

    const now = new Date();
    const rev = await withTransaction(this.dbHandle.db, async (tx) => {
      const [existing] = await tx
        .select()
        .from(forumSignatures)
        .where(eq(forumSignatures.userId, userId))
        .limit(1);

      const nextRevNum = (existing?.latestRevisionNumber ?? 0) + 1;
      if (!existing) {
        await tx.insert(forumSignatures).values({
          userId,
          status: "pending_moderation",
          latestRevisionNumber: 1,
          createdAt: now,
          updatedAt: now,
        });
      } else {
        await tx
          .update(forumSignatures)
          .set({ latestRevisionNumber: nextRevNum, updatedAt: now })
          .where(eq(forumSignatures.userId, userId));
      }

      const [inserted] = await tx
        .insert(forumSignatureRevisions)
        .values({
          userId,
          revisionNumber: nextRevNum,
          contentFormat: format,
          rawSource: input.rawSource,
          sanitizedHtml: sig.sanitizedHtml,
          plainText: sig.plainText,
          charCount: sig.charCount,
          lineCount: sig.lineCount,
          mediaId: sig.mediaId,
          status: "pending_moderation",
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      return inserted!;
    });

    const modRes = await this.submitForumModeration({
      contentType: "forum_signature",
      externalRefId: `forum_signature:${userId}:rev:${rev.revisionNumber}`,
      authorUserId: userId,
      visibilityScope: "public",
      textPayload: sig.plainText || "(image signature)",
      minorContext: {
        authorAgeBand: eligibility.ageBand,
        authorVerifiedAdult: eligibility.verifiedAdult,
        minorInvolved: eligibility.ageBand === "minor_16_17",
      },
    });

    let finalStatus = "pending_moderation";
    await withTransaction(this.dbHandle.db, async (tx) => {
      await tx
        .update(forumSignatureRevisions)
        .set({ moderationItemId: modRes.itemId, updatedAt: new Date() })
        .where(eq(forumSignatureRevisions.id, rev.id));

      if (modRes.lifecycleState === "approved") {
        finalStatus = "published";
        const pubNow = new Date();
        await tx
          .update(forumSignatureRevisions)
          .set({ status: "superseded", updatedAt: pubNow })
          .where(
            and(
              eq(forumSignatureRevisions.userId, userId),
              eq(forumSignatureRevisions.status, "approved_published"),
            ),
          );
        await tx
          .update(forumSignatureRevisions)
          .set({ status: "approved_published", updatedAt: pubNow })
          .where(eq(forumSignatureRevisions.id, rev.id));
        await tx
          .update(forumSignatures)
          .set({
            status: "published",
            publishedRevisionId: rev.id,
            publishedRevisionNumber: rev.revisionNumber,
            sanitizedHtml: sig.sanitizedHtml,
            plainText: sig.plainText,
            mediaId: sig.mediaId,
            publishedAt: pubNow,
            updatedAt: pubNow,
          })
          .where(eq(forumSignatures.userId, userId));

        await tx.delete(forumSignatureMedia).where(eq(forumSignatureMedia.userId, userId));
        if (sig.mediaId) {
          await tx.insert(forumSignatureMedia).values({
            userId,
            mediaObjectId: sig.mediaId,
          });
        }
      } else if (modRes.lifecycleState === "rejected" || modRes.lifecycleState === "quarantined") {
        finalStatus = modRes.lifecycleState;
        await tx
          .update(forumSignatureRevisions)
          .set({ status: modRes.lifecycleState, updatedAt: new Date() })
          .where(eq(forumSignatureRevisions.id, rev.id));
      }
    });

    return {
      status: finalStatus,
      moderationState: modRes.lifecycleState,
      revisionNumber: rev.revisionNumber,
      charCount: sig.charCount,
      lineCount: sig.lineCount,
    };
  }

  async deleteMySignature(userId: string) {
    await withTransaction(this.dbHandle.db, async (tx) => {
      await tx.delete(forumSignatureMedia).where(eq(forumSignatureMedia.userId, userId));
      await this.removalService.propagateRemovalInTx(tx, {
        targetType: "forum_signature",
        targetId: userId,
        newStatus: "deleted",
        now: new Date(),
      });
    });
    return { deleted: true };
  }

  // ==================== MY TOPICS & ACTIVITY ====================
  async getMyActivity(
    userId: string,
    tab: "created" | "participated" | "subscribed" | "favorites" | "drafts" | "moderation",
    viewer: ForumViewerContext,
  ) {
    if (tab === "drafts") {
      return this.listDrafts(userId);
    }

    if (tab === "created") {
      const rows = await this.dbHandle.db
        .select()
        .from(forumTopics)
        .where(eq(forumTopics.authorUserId, userId))
        .orderBy(desc(forumTopics.createdAt))
        .limit(50);
      return { topics: await this.hydrateTopicSummaries(rows, null, viewer) };
    }

    if (tab === "participated") {
      const repTopicIdsRes = await this.dbHandle.db.execute(sql`
        SELECT DISTINCT "topic_id" FROM "app"."forum_replies"
        WHERE "author_user_id" = ${userId}::uuid AND "status" = 'published'
        LIMIT 50
      `);
      const ids = (
        (repTopicIdsRes as unknown as { rows?: Array<{ topic_id: string }> }).rows ?? []
      ).map((r) => r.topic_id);
      if (ids.length === 0) return { topics: [] };
      const rows = await this.dbHandle.db
        .select()
        .from(forumTopics)
        .where(inArray(forumTopics.id, ids))
        .orderBy(desc(forumTopics.lastActivityAt));
      return { topics: await this.hydrateTopicSummaries(rows, null, viewer) };
    }

    if (tab === "subscribed") {
      const subs = await this.dbHandle.db
        .select({ topicId: forumTopicSubscriptions.topicId })
        .from(forumTopicSubscriptions)
        .where(eq(forumTopicSubscriptions.userId, userId))
        .limit(50);
      const ids = subs.map((s) => s.topicId);
      if (ids.length === 0) return { topics: [] };
      const rows = await this.dbHandle.db
        .select()
        .from(forumTopics)
        .where(inArray(forumTopics.id, ids))
        .orderBy(desc(forumTopics.lastActivityAt));
      return { topics: await this.hydrateTopicSummaries(rows, null, viewer) };
    }

    if (tab === "favorites") {
      const favs = await this.dbHandle.db
        .select({ topicId: forumTopicFavorites.topicId })
        .from(forumTopicFavorites)
        .where(eq(forumTopicFavorites.userId, userId))
        .orderBy(desc(forumTopicFavorites.createdAt))
        .limit(50);
      const ids = favs.map((f) => f.topicId);
      if (ids.length === 0) return { topics: [] };
      const rows = await this.dbHandle.db
        .select()
        .from(forumTopics)
        .where(inArray(forumTopics.id, ids))
        .orderBy(desc(forumTopics.lastActivityAt));
      return { topics: await this.hydrateTopicSummaries(rows, null, viewer) };
    }

    // tab === "moderation"
    const topicRevs = await this.dbHandle.db
      .select({
        id: forumTopicRevisions.id,
        topicId: forumTopicRevisions.topicId,
        title: forumTopicRevisions.title,
        status: forumTopicRevisions.status,
        createdAt: forumTopicRevisions.createdAt,
      })
      .from(forumTopicRevisions)
      .where(eq(forumTopicRevisions.authorUserId, userId))
      .orderBy(desc(forumTopicRevisions.createdAt))
      .limit(25);

    const replyRevs = await this.dbHandle.db
      .select({
        id: forumReplyRevisions.id,
        replyId: forumReplyRevisions.replyId,
        status: forumReplyRevisions.status,
        createdAt: forumReplyRevisions.createdAt,
      })
      .from(forumReplyRevisions)
      .where(eq(forumReplyRevisions.authorUserId, userId))
      .orderBy(desc(forumReplyRevisions.createdAt))
      .limit(25);

    return { topicRevisions: topicRevs, replyRevisions: replyRevs };
  }

  // ==================== CONFIDENTIAL REPORTING ====================
  async reportForumContent(
    reporterUserId: string,
    input: {
      targetType: "forum_topic" | "forum_reply" | "forum_signature";
      targetId: string;
      reasonCategory: string;
      details?: string;
    },
    viewer: ForumViewerContext,
  ) {
    assertUuid(input.targetId, input.targetType);
    await this.enforcementService.assertCapabilityAllowed(
      reporterUserId,
      "standard_platform_access",
    );

    let subjectUserId: string | null = null;
    if (input.targetType === "forum_topic") {
      const [t] = await this.dbHandle.db
        .select({
          authorUserId: forumTopics.authorUserId,
          status: forumTopics.status,
          forumVisibility: forums.visibility,
        })
        .from(forumTopics)
        .innerJoin(forums, eq(forums.id, forumTopics.forumId))
        .where(eq(forumTopics.id, input.targetId))
        .limit(1);
      if (!t) throw new NotFoundException("Content not found");
      const vis = await this.visibilityService.canViewForumTopic({
        forumVisibility: t.forumVisibility as "public" | "members_only" | "staff_only",
        authorUserId: t.authorUserId,
        viewerUserId: reporterUserId,
        viewerIsStaff: viewer.isStaff,
        status: t.status,
      });
      if (!vis.allowed) throw new NotFoundException("Content not found");
      subjectUserId = t.authorUserId;
    } else if (input.targetType === "forum_reply") {
      const [r] = await this.dbHandle.db
        .select({
          authorUserId: forumReplies.authorUserId,
          status: forumReplies.status,
          forumVisibility: forums.visibility,
        })
        .from(forumReplies)
        .innerJoin(forumTopics, eq(forumTopics.id, forumReplies.topicId))
        .innerJoin(forums, eq(forums.id, forumTopics.forumId))
        .where(eq(forumReplies.id, input.targetId))
        .limit(1);
      if (!r) throw new NotFoundException("Content not found");
      const vis = await this.visibilityService.canViewForumReply({
        forumVisibility: r.forumVisibility as "public" | "members_only" | "staff_only",
        authorUserId: r.authorUserId,
        viewerUserId: reporterUserId,
        viewerIsStaff: viewer.isStaff,
        status: r.status,
      });
      if (!vis.allowed) throw new NotFoundException("Content not found");
      subjectUserId = r.authorUserId;
    } else {
      const [s] = await this.dbHandle.db
        .select({ userId: forumSignatures.userId, status: forumSignatures.status })
        .from(forumSignatures)
        .where(eq(forumSignatures.userId, input.targetId))
        .limit(1);
      if (!s) throw new NotFoundException("Content not found");
      const vis = await this.visibilityService.canViewForumSignature({
        authorUserId: s.userId,
        viewerUserId: reporterUserId,
        status: s.status,
      });
      if (!vis.allowed) throw new NotFoundException("Content not found");
      subjectUserId = s.userId;
    }

    const now = new Date();
    const result = await withTransaction(this.dbHandle.db, async (tx) => {
      const [modCase] = await tx
        .insert(moderationCases)
        .values({
          caseRef: `FRM-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
          source: "user_report",
          status: "open",
          priority: "normal",
          violationCategory: input.reasonCategory.slice(0, 64),
          severityClass: "moderate",
          subjectUserId,
          summary: `Forum ${input.targetType} report (${input.reasonCategory.slice(0, 64)})`,
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: moderationCases.id });

      const [report] = await tx
        .insert(moderationReports)
        .values({
          caseId: modCase!.id,
          reporterUserId,
          targetUserId: subjectUserId,
          targetResourceType: input.targetType,
          targetResourceId: input.targetId,
          category: input.reasonCategory.slice(0, 64),
          safeSummary: (input.details ?? `Forum ${input.targetType} report`).slice(0, 1000),
          status: "submitted",
          createdAt: now,
        })
        .returning({ id: moderationReports.id });

      return { reportId: report!.id, caseId: modCase!.id };
    });

    return { reported: true, reportId: result.reportId };
  }
}
