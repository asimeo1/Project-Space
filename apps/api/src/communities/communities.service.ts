import { randomUUID } from "node:crypto";
import { HttpStatus } from "@nestjs/common";
import type { ServerConfig } from "@retro-social/config";
import {
  communities,
  communityActivityEvents,
  communityAnnouncements,
  communityCategories,
  communityConfig,
  communityInvitations,
  communityJoinRequests,
  communityMembers,
  communityRevisions,
  conversationParticipants,
  conversations,
  forumCategoryGroups,
  forumReplies,
  forumTopics,
  forums,
  moderationCases,
  moderationReports,
  profiles,
  realtimeOutboxEvents,
  userAgeState,
  users,
  type CommunityMemberRole,
  type CommunityMembershipModel,
} from "@retro-social/db";
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  ne,
  recordAuditLog,
  sql,
  withTransaction,
  type DbHandle,
} from "@retro-social/db/client";
import {
  bbcodeToSafeHtml,
  validateCommunityThemeConfig,
  type CommunityThemeConfig,
} from "@retro-social/moderation";
import { AuthApiError } from "../auth/auth.errors.js";
import { enqueueProgressionEventSafe } from "../progression/progression-hooks.js";
import type { ValidatedSessionContext } from "../auth/session.service.js";
import { MessagingPolicyService } from "../messaging/messaging-policy.service.js";
import { applyPhase8ModerationOutcomeInTx } from "../messaging/phase8-promotion.js";
import { RealtimeBusService } from "../messaging/realtime-bus.service.js";
import { ModerationGatewayService } from "../moderation/moderation-gateway.service.js";
import { AccountEnforcementService } from "../safety/account-enforcement.service.js";

function sanitizeText(raw: string): string {
  return raw.replace(/\r\n/g, "\n").replace(/\0/g, "").trim();
}

function slugifyCommunity(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

const ROLE_RANK: Record<CommunityMemberRole, number> = {
  member: 1,
  moderator: 2,
  admin: 3,
  owner: 4,
};

export interface CommunityCreationEligibility {
  eligible: boolean;
  mode: "local_trust_only" | "phase9_progression_required" | "staff_only";
  reasons: Array<{ code: string; message: string }>;
  limits: {
    minAccountAgeDays: number;
    maxOwnedCommunitiesPerUser: number;
    currentOwnedCount: number;
    minCreationLevel?: number;
  };
  progression?: {
    currentLevel: number;
    requiredLevel: number;
    approvedForProduction: boolean;
    checks: Array<{ code: string; label: string; passed: boolean; message: string }>;
  };
}

/**
 * Canonical Phase 8 Communities (Groups) & Community Discussions Service.
 */
export class CommunitiesService {
  private trustEligibilityEvaluator:
    | ((
        userId: string,
        now?: Date,
      ) => Promise<{
        eligible: boolean;
        approvedForProduction: boolean;
        currentLevel: number;
        requiredLevel: number;
        checks: Array<{ code: string; label: string; passed: boolean; message: string }>;
        reasons: Array<{ code: string; message: string }>;
        limits?: {
          minAccountAgeDays: number;
          maxOwnedCommunitiesPerUser: number;
          currentOwnedCount: number;
          minCreationLevel: number;
        };
      }>)
    | null = null;

  private progressionEventHook:
    | ((evt: {
        userId: string;
        actorUserId?: string | null;
        eventType: string;
        sourceEntityType: string;
        sourceEntityId: string;
        idempotencyKey: string;
        metadata?: Record<string, unknown>;
      }) => Promise<void> | void)
    | null = null;

  setTrustEligibilityEvaluator(
    fn: NonNullable<CommunitiesService["trustEligibilityEvaluator"]>,
  ): void {
    this.trustEligibilityEvaluator = fn;
  }

  setProgressionEventHook(fn: NonNullable<CommunitiesService["progressionEventHook"]>): void {
    this.progressionEventHook = fn;
  }

  constructor(
    private readonly dbHandle: DbHandle,
    private readonly config: ServerConfig,
    private readonly messagingPolicy: MessagingPolicyService,
    private readonly enforcementService: AccountEnforcementService,
    private readonly moderationGateway: ModerationGatewayService,
    private readonly realtimeBus: RealtimeBusService,
  ) {}

  private async getActiveConfig() {
    const [cfg] = await this.dbHandle.db
      .select()
      .from(communityConfig)
      .where(eq(communityConfig.isActive, true))
      .orderBy(desc(communityConfig.version))
      .limit(1);

    return {
      eligibilityMode: cfg?.eligibilityMode ?? this.config.communities.creationEligibilityMode,
      minAccountAgeDays: cfg?.minAccountAgeDays ?? 0,
      maxOwnedCommunitiesPerUser: cfg?.maxOwnedCommunitiesPerUser ?? 3,
      maxCommunityInvitesPerDay: cfg?.maxCommunityInvitesPerDay ?? 20,
      requireHumanApprovalForPublic: cfg?.requireHumanApprovalForPublic ?? false,
    };
  }

  private async getCommunityAuxiliaryIds(communityId: string) {
    const [[board], [chat]] = await Promise.all([
      this.dbHandle.db
        .select({ id: forums.id })
        .from(forums)
        .where(and(eq(forums.communityId, communityId), eq(forums.scopeType, "community")))
        .limit(1),
      this.dbHandle.db
        .select({ id: conversations.id })
        .from(conversations)
        .where(
          and(
            eq(conversations.communityId, communityId),
            eq(conversations.conversationType, "community_chat"),
          ),
        )
        .limit(1),
    ]);
    return {
      discussionForumId: board?.id ?? null,
      chatConversationId: chat?.id ?? null,
    };
  }

  async evaluateCreationEligibility(
    userId: string,
    now: Date = new Date(),
  ): Promise<CommunityCreationEligibility> {
    const cfg = await this.getActiveConfig();
    const envMode = this.config.communities.creationEligibilityMode;
    const mode = (
      cfg.eligibilityMode === "phase9_progression_required" ||
      envMode === "phase9_progression_required"
        ? "phase9_progression_required"
        : cfg.eligibilityMode || envMode
    ) as "local_trust_only" | "phase9_progression_required" | "staff_only";
    const reasons: Array<{ code: string; message: string }> = [];

    const [ownedRow] = await this.dbHandle.db
      .select({ count: sql<number>`count(*)::int` })
      .from(communityMembers)
      .innerJoin(communities, eq(communities.id, communityMembers.communityId))
      .where(
        and(
          eq(communityMembers.userId, userId),
          eq(communityMembers.role, "owner"),
          eq(communityMembers.status, "active"),
          ne(communities.status, "removed"),
        ),
      );
    const currentOwnedCount = ownedRow?.count ?? 0;

    if (mode === "phase9_progression_required") {
      if (this.trustEligibilityEvaluator) {
        const evalRes = await this.trustEligibilityEvaluator(userId, now);
        return {
          eligible: evalRes.eligible,
          mode,
          reasons: evalRes.reasons,
          limits: {
            minAccountAgeDays: evalRes.limits?.minAccountAgeDays ?? cfg.minAccountAgeDays,
            maxOwnedCommunitiesPerUser:
              evalRes.limits?.maxOwnedCommunitiesPerUser ?? cfg.maxOwnedCommunitiesPerUser,
            currentOwnedCount: evalRes.limits?.currentOwnedCount ?? currentOwnedCount,
            minCreationLevel: evalRes.requiredLevel,
          },
          progression: {
            currentLevel: evalRes.currentLevel,
            requiredLevel: evalRes.requiredLevel,
            approvedForProduction: evalRes.approvedForProduction,
            checks: evalRes.checks,
          },
        };
      }
      reasons.push({
        code: "PROGRESSION_SERVICE_NOT_YET_LAUNCHED",
        message:
          "Community creation requires the Phase 9 Trust & Progression rank threshold, which is not yet active in this environment.",
      });
    } else if (mode === "staff_only") {
      reasons.push({
        code: "COMMUNITY_CREATION_STAFF_ONLY",
        message: "Community creation is currently limited to staff.",
      });
    }

    const [u] = await this.dbHandle.db
      .select({
        accountStatus: users.accountStatus,
        emailVerifiedAt: users.emailVerifiedAt,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (!u || u.accountStatus !== "active") {
      reasons.push({
        code: "ACCOUNT_NOT_ACTIVE",
        message: "Your account must be active and in good standing to create a community.",
      });
    } else {
      if (!u.emailVerifiedAt) {
        reasons.push({
          code: "EMAIL_VERIFICATION_REQUIRED",
          message: "Verify your email address before creating a community.",
        });
      }
      const ageDays = (now.getTime() - u.createdAt.getTime()) / 86_400_000;
      if (cfg.minAccountAgeDays > 0 && ageDays < cfg.minAccountAgeDays) {
        reasons.push({
          code: "ACCOUNT_AGE_TOO_NEW",
          message: `Account must be at least ${cfg.minAccountAgeDays} days old to create a community.`,
        });
      }
    }

    try {
      await this.enforcementService.assertCapabilityAllowed(userId, "groups", now);
    } catch {
      reasons.push({
        code: "GROUPS_CAPABILITY_RESTRICTED",
        message: "Your account is currently restricted from creating or managing communities.",
      });
    }

    const [age] = await this.dbHandle.db
      .select({ ageEligibility: userAgeState.ageEligibility })
      .from(userAgeState)
      .where(eq(userAgeState.userId, userId))
      .limit(1);
    if (!age || age.ageEligibility !== "eligible_16_plus") {
      reasons.push({
        code: "AGE_ELIGIBILITY_REQUIRED",
        message: "Age eligibility is required to create a community.",
      });
    }

    if (currentOwnedCount >= cfg.maxOwnedCommunitiesPerUser) {
      reasons.push({
        code: "OWNED_COMMUNITIES_LIMIT_REACHED",
        message: `You can own at most ${cfg.maxOwnedCommunitiesPerUser} communities.`,
      });
    }

    return {
      eligible: reasons.length === 0,
      mode,
      reasons,
      limits: {
        minAccountAgeDays: cfg.minAccountAgeDays,
        maxOwnedCommunitiesPerUser: cfg.maxOwnedCommunitiesPerUser,
        currentOwnedCount,
      },
    };
  }

  async listCategories() {
    const rows = await this.dbHandle.db
      .select()
      .from(communityCategories)
      .where(eq(communityCategories.isActive, true))
      .orderBy(asc(communityCategories.sortOrder), asc(communityCategories.name));
    return { items: rows };
  }

  async listDirectory(
    query: {
      q?: string;
      categorySlug?: string;
      sort?: "newest" | "members" | "active";
      page?: number;
      pageSize?: number;
    } = {},
  ) {
    const page = Math.max(1, Math.min(query.page ?? 1, 200));
    const pageSize = Math.max(1, Math.min(query.pageSize ?? 20, 50));
    const offset = (page - 1) * pageSize;

    const conditions = [
      eq(communities.status, "active"),
      inArray(communities.membershipModel, ["public", "approval_required"]),
    ];

    if (query.categorySlug) {
      const [cat] = await this.dbHandle.db
        .select({ id: communityCategories.id })
        .from(communityCategories)
        .where(eq(communityCategories.slug, query.categorySlug.trim().toLowerCase()))
        .limit(1);
      if (!cat) {
        return { page, pageSize, items: [] };
      }
      conditions.push(eq(communities.categoryId, cat.id));
    }

    if (query.q && query.q.trim().length > 0) {
      const term = `%${query.q.trim().replace(/[%_\\]/g, "\\$&")}%`;
      conditions.push(
        sql`(${communities.name} ILIKE ${term} ESCAPE '\\' OR ${communities.description} ILIKE ${term} ESCAPE '\\')`,
      );
    }

    const orderBy =
      query.sort === "members"
        ? [desc(communities.memberCount), desc(communities.createdAt)]
        : query.sort === "active"
          ? [desc(communities.updatedAt), desc(communities.memberCount)]
          : [desc(communities.createdAt)];

    const rows = await this.dbHandle.db
      .select({
        id: communities.id,
        slug: communities.slug,
        name: communities.name,
        description: communities.description,
        membershipModel: communities.membershipModel,
        memberCount: communities.memberCount,
        avatarMediaId: communities.avatarMediaId,
        bannerMediaId: communities.bannerMediaId,
        createdAt: communities.createdAt,
        categorySlug: communityCategories.slug,
        categoryName: communityCategories.name,
      })
      .from(communities)
      .leftJoin(communityCategories, eq(communityCategories.id, communities.categoryId))
      .where(and(...conditions))
      .orderBy(...orderBy)
      .limit(pageSize)
      .offset(offset);

    return { page, pageSize, items: rows };
  }

  async listMyCommunities(userId: string) {
    const rows = await this.dbHandle.db
      .select({
        id: communities.id,
        slug: communities.slug,
        name: communities.name,
        description: communities.description,
        membershipModel: communities.membershipModel,
        status: communities.status,
        memberCount: communities.memberCount,
        myRole: communityMembers.role,
        joinedAt: communityMembers.joinedAt,
      })
      .from(communityMembers)
      .innerJoin(communities, eq(communities.id, communityMembers.communityId))
      .where(
        and(
          eq(communityMembers.userId, userId),
          eq(communityMembers.status, "active"),
          ne(communities.status, "removed"),
        ),
      )
      .orderBy(desc(communityMembers.joinedAt));
    return { items: rows };
  }

  async createCommunity(
    actorSession: ValidatedSessionContext,
    input: {
      name: string;
      slug?: string;
      description: string;
      rulesText?: string;
      welcomeText?: string;
      categorySlug?: string;
      membershipModel?: CommunityMembershipModel;
      enableChat?: boolean;
      themeConfig?: unknown;
    },
    now: Date = new Date(),
  ) {
    const eligibility = await this.evaluateCreationEligibility(actorSession.userId, now);
    if (!eligibility.eligible) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: eligibility.reasons[0]?.code ?? "COMMUNITY_CREATION_NOT_ELIGIBLE",
        message:
          eligibility.reasons[0]?.message ?? "Account is not eligible to create a community.",
      });
    }

    const name = sanitizeText(input.name);
    const description = sanitizeText(input.description);
    const rulesText = sanitizeText(input.rulesText ?? "");
    const welcomeText = sanitizeText(input.welcomeText ?? "");

    if (name.length < 3 || name.length > 80) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_COMMUNITY_NAME",
        message: "Community name must be between 3 and 80 characters.",
      });
    }
    if (description.length < 10 || description.length > 2000) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_COMMUNITY_DESCRIPTION",
        message: "Community description must be between 10 and 2000 characters.",
      });
    }

    const validModels = new Set<CommunityMembershipModel>([
      "public",
      "approval_required",
      "private_invite_only",
    ]);
    const membershipModel: CommunityMembershipModel =
      input.membershipModel && validModels.has(input.membershipModel)
        ? input.membershipModel
        : "public";

    const slug = slugifyCommunity(input.slug || name);
    if (slug.length < 3) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_COMMUNITY_SLUG",
        message: "Community slug must contain at least 3 alphanumeric characters.",
      });
    }

    const [dup] = await this.dbHandle.db
      .select({ id: communities.id })
      .from(communities)
      .where(eq(communities.slug, slug))
      .limit(1);
    if (dup) {
      throw new AuthApiError({
        statusCode: HttpStatus.CONFLICT,
        code: "COMMUNITY_SLUG_TAKEN",
        message: "A community with that slug already exists.",
      });
    }

    let categoryId: string | null = null;
    if (input.categorySlug) {
      const [cat] = await this.dbHandle.db
        .select({ id: communityCategories.id })
        .from(communityCategories)
        .where(
          and(
            eq(communityCategories.slug, input.categorySlug.trim().toLowerCase()),
            eq(communityCategories.isActive, true),
          ),
        )
        .limit(1);
      categoryId = cat?.id ?? null;
    }
    if (!categoryId) {
      const [firstCat] = await this.dbHandle.db
        .select({ id: communityCategories.id })
        .from(communityCategories)
        .where(eq(communityCategories.isActive, true))
        .orderBy(asc(communityCategories.sortOrder))
        .limit(1);
      if (!firstCat) {
        throw new AuthApiError({
          statusCode: HttpStatus.BAD_REQUEST,
          code: "NO_ACTIVE_CATEGORIES",
          message: "No active community categories are configured.",
        });
      }
      categoryId = firstCat.id;
    }

    const themeCheck = validateCommunityThemeConfig(input.themeConfig ?? {});
    if (!themeCheck.valid) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_COMMUNITY_THEME",
        message: themeCheck.errors.join("; "),
      });
    }
    const themeConfig: CommunityThemeConfig = themeCheck.sanitized;

    const communityId = randomUUID();
    const modRes = await this.moderationGateway.submitContentForModeration(
      actorSession,
      {
        contentType: "community_profile",
        externalRefId: `community:${communityId}:rev:1`,
        text: `${name}\n\n${description}\n\n${rulesText}\n\n${welcomeText}`,
        visibilityScope: membershipModel === "private_invite_only" ? "group_member" : "public",
        assessSynchronously: true,
      },
      now,
    );

    if (modRes.lifecycleState === "rejected" || modRes.lifecycleState === "quarantined") {
      throw new AuthApiError({
        statusCode: HttpStatus.UNPROCESSABLE_ENTITY,
        code: "COMMUNITY_MODERATION_BLOCKED",
        message: "Community profile text did not pass safety checks.",
      });
    }

    const forumId = randomUUID();
    const chatConvId = input.enableChat ? randomUUID() : null;

    await withTransaction(this.dbHandle.db, async (tx) => {
      await tx.insert(communities).values({
        id: communityId,
        slug,
        name,
        categoryId: categoryId!,
        ownerUserId: actorSession.userId,
        membershipModel,
        contentVisibility: membershipModel === "private_invite_only" ? "members_only" : "public",
        status: "pending_moderation",
        description,
        rulesText,
        welcomeText,
        themeConfigJson: themeConfig as unknown as Record<string, unknown>,
        memberCount: 1,
        latestRevisionNumber: 1,
        publishedRevisionNumber: 0,
        moderationItemId: modRes.itemId,
        createdAt: now,
        updatedAt: now,
      });

      await tx.insert(communityRevisions).values({
        id: randomUUID(),
        communityId,
        authorUserId: actorSession.userId,
        revisionNumber: 1,
        name,
        description,
        rulesText,
        welcomeText,
        themeConfigJson: themeConfig as unknown as Record<string, unknown>,
        status: "pending_moderation",
        moderationItemId: modRes.itemId,
        createdAt: now,
        updatedAt: now,
      });

      await tx.insert(communityMembers).values({
        communityId,
        userId: actorSession.userId,
        role: "owner",
        status: "active",
        joinedAt: now,
        updatedAt: now,
      });

      let [groupRow] = await tx
        .select({ id: forumCategoryGroups.id })
        .from(forumCategoryGroups)
        .orderBy(asc(forumCategoryGroups.sortOrder))
        .limit(1);

      if (!groupRow) {
        const groupId = randomUUID();
        await tx.insert(forumCategoryGroups).values({
          id: groupId,
          groupKey: "community-discussions-internal",
          name: "Community Discussions",
          description: "Internal category container for community boards",
          sortOrder: 999,
          isArchived: true,
          createdAt: now,
          updatedAt: now,
        });
        groupRow = { id: groupId };
      }

      await tx.insert(forums).values({
        id: forumId,
        groupId: groupRow.id,
        slug: `community-${slug}-${communityId.slice(0, 8)}`,
        name: `${name} Discussions`,
        description: `Discussion board for ${name}`,
        visibility: membershipModel === "private_invite_only" ? "members_only" : "public",
        postingPolicy: "members",
        scopeType: "community",
        communityId,
        sortOrder: 0,
        createdAt: now,
        updatedAt: now,
      });

      if (chatConvId) {
        await tx.insert(conversations).values({
          id: chatConvId,
          conversationType: "community_chat",
          status: "active",
          title: `${name} Chat`,
          communityId,
          createdByUserId: actorSession.userId,
          createdAt: now,
          updatedAt: now,
        });
        await tx.insert(conversationParticipants).values({
          conversationId: chatConvId,
          userId: actorSession.userId,
          role: "owner",
          membershipStatus: "active",
          folder: "inbox",
          joinedAt: now,
          updatedAt: now,
        });
      }

      await tx.insert(communityActivityEvents).values({
        id: randomUUID(),
        communityId,
        actorUserId: actorSession.userId,
        eventType: "community_created",
        targetType: "community",
        targetId: communityId,
        safeSummary: `Created community ${name}`,
        visibility: membershipModel === "private_invite_only" ? "members_only" : "public",
        createdAt: now,
      });

      if (modRes.lifecycleState === "approved") {
        await applyPhase8ModerationOutcomeInTx(tx, {
          moderationItemId: modRes.itemId,
          targetState: "approved",
          searchHmacSecret: this.config.messaging.searchHmacSecret,
          now,
        });
      }
    });

    const [created] = await this.dbHandle.db
      .select()
      .from(communities)
      .where(eq(communities.id, communityId))
      .limit(1);

    return {
      id: communityId,
      slug,
      status: created?.status ?? "pending_moderation",
      membershipModel,
      discussionForumId: forumId,
      chatConversationId: chatConvId,
    };
  }

  private async loadCommunityAccess(slug: string, viewerUserId: string | null) {
    const [comm] = await this.dbHandle.db
      .select()
      .from(communities)
      .where(eq(communities.slug, slug))
      .limit(1);

    if (!comm || comm.status === "removed") {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "COMMUNITY_NOT_FOUND",
        message: "Community not found.",
      });
    }

    let member: typeof communityMembers.$inferSelect | null = null;
    if (viewerUserId) {
      const [m] = await this.dbHandle.db
        .select()
        .from(communityMembers)
        .where(
          and(eq(communityMembers.communityId, comm.id), eq(communityMembers.userId, viewerUserId)),
        )
        .limit(1);
      member = m ?? null;
    }

    const isActiveMember = member?.status === "active";
    if (member?.status === "banned") {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "COMMUNITY_BANNED",
        message: "You do not have access to this community.",
      });
    }

    if (comm.status !== "active") {
      if (!isActiveMember || (member?.role !== "owner" && member?.role !== "admin")) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "COMMUNITY_NOT_FOUND",
          message: "Community not found.",
        });
      }
    }

    if (comm.membershipModel === "private_invite_only" && !isActiveMember) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "COMMUNITY_NOT_FOUND",
        message: "Community not found.",
      });
    }

    return { community: comm, member: isActiveMember ? member : null };
  }

  async getCommunityDetail(slug: string, viewerUserId: string | null) {
    const { community, member } = await this.loadCommunityAccess(slug, viewerUserId);
    const aux = await this.getCommunityAuxiliaryIds(community.id);

    const [[cat], [owner]] = await Promise.all([
      this.dbHandle.db
        .select({ slug: communityCategories.slug, name: communityCategories.name })
        .from(communityCategories)
        .where(eq(communityCategories.id, community.categoryId))
        .limit(1),
      this.dbHandle.db
        .select({ id: users.id, username: users.username, displayName: users.displayName })
        .from(users)
        .leftJoin(profiles, eq(profiles.userId, users.id))
        .where(eq(users.id, community.ownerUserId))
        .limit(1),
    ]);

    let pendingJoinRequest = false;
    if (viewerUserId && !member) {
      const [jr] = await this.dbHandle.db
        .select({ id: communityJoinRequests.id })
        .from(communityJoinRequests)
        .where(
          and(
            eq(communityJoinRequests.communityId, community.id),
            eq(communityJoinRequests.applicantUserId, viewerUserId),
            eq(communityJoinRequests.status, "pending"),
          ),
        )
        .limit(1);
      pendingJoinRequest = Boolean(jr);
    }

    return {
      id: community.id,
      slug: community.slug,
      name: community.name,
      description: community.description,
      rulesText: community.rulesText,
      welcomeText: community.welcomeText,
      membershipModel: community.membershipModel,
      contentVisibility: community.contentVisibility,
      status: community.status,
      memberCount: community.memberCount,
      category: cat ?? null,
      owner: owner
        ? {
            id: owner.id,
            username: owner.username,
            displayName: owner.displayName ?? owner.username,
          }
        : null,
      themeConfig: community.themeConfigJson,
      avatarMediaId: community.avatarMediaId,
      bannerMediaId: community.bannerMediaId,
      discussionForumId: aux.discussionForumId,
      chatConversationId: member ? aux.chatConversationId : null,
      myMembership: member ? { role: member.role, joinedAt: member.joinedAt } : null,
      pendingJoinRequest,
      createdAt: community.createdAt,
    };
  }

  async submitCommunityRevision(
    actorSession: ValidatedSessionContext,
    slug: string,
    input: {
      name?: string;
      description?: string;
      rulesText?: string;
      welcomeText?: string;
      themeConfig?: unknown;
    },
    now: Date = new Date(),
  ) {
    const { community, member } = await this.loadCommunityAccess(slug, actorSession.userId);
    if (!member || (member.role !== "owner" && member.role !== "admin")) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "COMMUNITY_ADMIN_REQUIRED",
        message: "Only community owners or admins can update community settings.",
      });
    }

    const name = input.name !== undefined ? sanitizeText(input.name) : community.name;
    const description =
      input.description !== undefined ? sanitizeText(input.description) : community.description;
    const rulesText =
      input.rulesText !== undefined ? sanitizeText(input.rulesText) : community.rulesText;
    const welcomeText =
      input.welcomeText !== undefined ? sanitizeText(input.welcomeText) : community.welcomeText;

    if (name.length < 3 || name.length > 80) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_COMMUNITY_NAME",
        message: "Community name must be between 3 and 80 characters.",
      });
    }

    const themeCheck = validateCommunityThemeConfig(
      input.themeConfig !== undefined ? input.themeConfig : community.themeConfigJson,
    );
    if (!themeCheck.valid) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_COMMUNITY_THEME",
        message: themeCheck.errors.join("; "),
      });
    }

    const [latestRev] = await this.dbHandle.db
      .select({ rev: sql<number>`coalesce(max(${communityRevisions.revisionNumber}), 0)::int` })
      .from(communityRevisions)
      .where(eq(communityRevisions.communityId, community.id));
    const nextRevNumber = (latestRev?.rev ?? 0) + 1;

    const modRes = await this.moderationGateway.submitContentForModeration(
      actorSession,
      {
        contentType: "community_profile",
        externalRefId: `community:${community.id}:rev:${nextRevNumber}`,
        text: `${name}\n\n${description}\n\n${rulesText}\n\n${welcomeText}`,
        visibilityScope:
          community.membershipModel === "private_invite_only" ? "group_member" : "public",
        assessSynchronously: true,
      },
      now,
    );

    if (modRes.lifecycleState === "rejected" || modRes.lifecycleState === "quarantined") {
      throw new AuthApiError({
        statusCode: HttpStatus.UNPROCESSABLE_ENTITY,
        code: "COMMUNITY_MODERATION_BLOCKED",
        message: "Updated community content did not pass safety checks.",
      });
    }

    await withTransaction(this.dbHandle.db, async (tx) => {
      await tx.insert(communityRevisions).values({
        id: randomUUID(),
        communityId: community.id,
        authorUserId: actorSession.userId,
        revisionNumber: nextRevNumber,
        name,
        description,
        rulesText,
        welcomeText,
        themeConfigJson: themeCheck.sanitized as unknown as Record<string, unknown>,
        status: "pending_moderation",
        moderationItemId: modRes.itemId,
        createdAt: now,
        updatedAt: now,
      });

      await tx
        .update(communities)
        .set({ latestRevisionNumber: nextRevNumber, updatedAt: now })
        .where(eq(communities.id, community.id));

      if (modRes.lifecycleState === "approved") {
        await applyPhase8ModerationOutcomeInTx(tx, {
          moderationItemId: modRes.itemId,
          targetState: "approved",
          searchHmacSecret: this.config.messaging.searchHmacSecret,
          now,
        });
      }
    });

    return {
      communityId: community.id,
      revisionNumber: nextRevNumber,
      status: modRes.lifecycleState,
    };
  }

  async joinCommunity(
    actorSession: ValidatedSessionContext,
    slug: string,
    note?: string,
    now: Date = new Date(),
  ) {
    await this.messagingPolicy.assertMessagingAccountEligible(actorSession.userId, "groups", now);
    const { community, member } = await this.loadCommunityAccess(slug, actorSession.userId);

    if (member) {
      return { status: "active", role: member.role };
    }
    if (community.status !== "active") {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "COMMUNITY_NOT_ACTIVE",
        message: "This community is not accepting new members.",
      });
    }

    const aux = await this.getCommunityAuxiliaryIds(community.id);

    if (community.membershipModel === "public") {
      await this.addCommunityMemberInTx(
        community.id,
        actorSession.userId,
        aux.chatConversationId,
        now,
      );
      return { status: "active", role: "member" };
    }

    if (community.membershipModel === "approval_required") {
      const cleanNote = sanitizeText(note ?? "").slice(0, 500);
      let noteModId: string | null = null;
      if (cleanNote.length > 0) {
        const mod = await this.moderationGateway.submitContentForModeration(
          actorSession,
          {
            contentType: "community_join_note",
            externalRefId: `comm_join:${community.id}:${actorSession.userId}:${now.getTime()}`,
            text: cleanNote,
            visibilityScope: "group_member",
            assessSynchronously: true,
          },
          now,
        );
        if (mod.lifecycleState === "rejected" || mod.lifecycleState === "quarantined") {
          throw new AuthApiError({
            statusCode: HttpStatus.UNPROCESSABLE_ENTITY,
            code: "JOIN_NOTE_MODERATION_BLOCKED",
            message: "Join request note did not pass safety checks.",
          });
        }
        noteModId = mod.itemId;
      }

      const [existingPending] = await this.dbHandle.db
        .select({ id: communityJoinRequests.id })
        .from(communityJoinRequests)
        .where(
          and(
            eq(communityJoinRequests.communityId, community.id),
            eq(communityJoinRequests.applicantUserId, actorSession.userId),
            eq(communityJoinRequests.status, "pending"),
          ),
        )
        .limit(1);
      if (existingPending) {
        return { status: "pending_approval", requestId: existingPending.id };
      }

      const reqId = randomUUID();
      await this.dbHandle.db.insert(communityJoinRequests).values({
        id: reqId,
        communityId: community.id,
        applicantUserId: actorSession.userId,
        noteText: cleanNote,
        moderationItemId: noteModId,
        status: "pending",
        createdAt: now,
      });

      return { status: "pending_approval", requestId: reqId };
    }

    throw new AuthApiError({
      statusCode: HttpStatus.FORBIDDEN,
      code: "INVITATION_REQUIRED",
      message: "This community requires an invitation to join.",
    });
  }

  private async addCommunityMemberInTx(
    communityId: string,
    userId: string,
    chatConversationId: string | null,
    now: Date,
  ) {
    await withTransaction(this.dbHandle.db, async (tx) => {
      await tx
        .insert(communityMembers)
        .values({
          communityId,
          userId,
          role: "member",
          status: "active",
          joinedAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [communityMembers.communityId, communityMembers.userId],
          set: {
            status: "active",
            role: "member",
            restrictionReason: null,
            restrictedByUserId: null,
            updatedAt: now,
          },
        });
      await enqueueProgressionEventSafe(tx, {
        userId,
        eventType: "community_joined",
        sourceEntityType: "community_member",
        sourceEntityId: `${communityId}:${userId}`,
        idempotencyKey: `community_joined:${communityId}:${userId}`,
        occurredAt: now,
      });

      await tx.execute(sql`
        UPDATE app.communities
        SET member_count = (
          SELECT count(*)::int FROM app.community_members
          WHERE community_id = ${communityId}::uuid AND status = 'active'
        ),
        updated_at = ${now}
        WHERE id = ${communityId}::uuid
      `);

      if (chatConversationId) {
        await tx
          .insert(conversationParticipants)
          .values({
            conversationId: chatConversationId,
            userId,
            role: "member",
            membershipStatus: "active",
            folder: "inbox",
            joinedAt: now,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: [conversationParticipants.conversationId, conversationParticipants.userId],
            set: {
              membershipStatus: "active",
              leftAt: null,
              removedByUserId: null,
              updatedAt: now,
            },
          });
      }

      await tx.insert(communityActivityEvents).values({
        id: randomUUID(),
        communityId,
        actorUserId: userId,
        eventType: "member_joined",
        targetType: "user",
        targetId: userId,
        safeSummary: "Joined the community",
        visibility: "members_only",
        createdAt: now,
      });
    });
  }

  async listJoinRequests(actorSession: ValidatedSessionContext, slug: string) {
    const { community, member } = await this.loadCommunityAccess(slug, actorSession.userId);
    if (!member || ROLE_RANK[member.role] < ROLE_RANK.moderator) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "COMMUNITY_MODERATOR_REQUIRED",
        message: "Only community moderators, admins, or owners can view join requests.",
      });
    }

    const rows = await this.dbHandle.db
      .select({
        id: communityJoinRequests.id,
        userId: communityJoinRequests.applicantUserId,
        username: users.username,
        displayName: users.displayName,
        noteText: communityJoinRequests.noteText,
        status: communityJoinRequests.status,
        createdAt: communityJoinRequests.createdAt,
      })
      .from(communityJoinRequests)
      .innerJoin(users, eq(users.id, communityJoinRequests.applicantUserId))
      .leftJoin(profiles, eq(profiles.userId, users.id))
      .where(
        and(
          eq(communityJoinRequests.communityId, community.id),
          eq(communityJoinRequests.status, "pending"),
        ),
      )
      .orderBy(asc(communityJoinRequests.createdAt));

    return { items: rows };
  }

  async decideJoinRequest(
    actorSession: ValidatedSessionContext,
    slug: string,
    requestId: string,
    decision: "approve" | "decline",
    now: Date = new Date(),
  ) {
    const { community, member } = await this.loadCommunityAccess(slug, actorSession.userId);
    if (!member || ROLE_RANK[member.role] < ROLE_RANK.moderator) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "COMMUNITY_MODERATOR_REQUIRED",
        message: "Only community moderators, admins, or owners can review join requests.",
      });
    }

    const [jr] = await this.dbHandle.db
      .select()
      .from(communityJoinRequests)
      .where(
        and(
          eq(communityJoinRequests.id, requestId),
          eq(communityJoinRequests.communityId, community.id),
          eq(communityJoinRequests.status, "pending"),
        ),
      )
      .limit(1);

    if (!jr) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "JOIN_REQUEST_NOT_FOUND",
        message: "Join request not found or already reviewed.",
      });
    }

    await this.dbHandle.db
      .update(communityJoinRequests)
      .set({
        status: decision === "approve" ? "approved" : "declined",
        reviewedByUserId: actorSession.userId,
        reviewedAt: now,
      })
      .where(eq(communityJoinRequests.id, requestId));

    if (decision === "approve") {
      const aux = await this.getCommunityAuxiliaryIds(community.id);
      await this.addCommunityMemberInTx(
        community.id,
        jr.applicantUserId,
        aux.chatConversationId,
        now,
      );
    }

    return { requestId, status: decision === "approve" ? "approved" : "declined" };
  }

  async inviteToCommunity(
    actorSession: ValidatedSessionContext,
    slug: string,
    input: { inviteeUserId?: string; inviteeUsername?: string },
    now: Date = new Date(),
  ) {
    await this.messagingPolicy.assertMessagingAccountEligible(actorSession.userId, "groups", now);
    const { community, member } = await this.loadCommunityAccess(slug, actorSession.userId);

    if (!member || ROLE_RANK[member.role] < ROLE_RANK.moderator) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "COMMUNITY_MODERATOR_REQUIRED",
        message: "Only community owners, admins, or moderators can send invitations.",
      });
    }

    const target = input.inviteeUserId
      ? (
          await this.dbHandle.db
            .select({ id: users.id, username: users.username })
            .from(users)
            .where(eq(users.id, input.inviteeUserId))
            .limit(1)
        )[0]
      : input.inviteeUsername
        ? (
            await this.dbHandle.db
              .select({ id: users.id, username: users.username })
              .from(users)
              .where(eq(users.usernameNormalized, input.inviteeUsername.trim().toLowerCase()))
              .limit(1)
          )[0]
        : undefined;

    if (!target) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "USER_NOT_FOUND",
        message: "Invited user could not be found.",
      });
    }

    const [existingMember] = await this.dbHandle.db
      .select({ status: communityMembers.status })
      .from(communityMembers)
      .where(
        and(eq(communityMembers.communityId, community.id), eq(communityMembers.userId, target.id)),
      )
      .limit(1);

    if (existingMember?.status === "active") {
      throw new AuthApiError({
        statusCode: HttpStatus.CONFLICT,
        code: "ALREADY_MEMBER",
        message: "This user is already a member of the community.",
      });
    }
    if (existingMember?.status === "banned") {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "USER_BANNED_FROM_COMMUNITY",
        message: "Banned members cannot be invited.",
      });
    }

    const policyCheck = await this.messagingPolicy.evaluateInviteEligibility(
      actorSession.userId,
      target.id,
      "community",
      { isPrivateSpace: community.membershipModel === "private_invite_only" },
      now,
    );
    if (!policyCheck.allowed) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: `COMMUNITY_INVITE_${policyCheck.reasonCode.toUpperCase()}`,
        message: policyCheck.message,
      });
    }

    const invId = randomUUID();
    await this.dbHandle.db.insert(communityInvitations).values({
      id: invId,
      communityId: community.id,
      inviterUserId: actorSession.userId,
      inviteeUserId: target.id,
      status: "pending",
      expiresAt: new Date(now.getTime() + 14 * 86_400_000),
      createdAt: now,
    });

    await this.dbHandle.db.insert(realtimeOutboxEvents).values({
      eventType: "community.invitation",
      targetRoom: `user:${target.id}`,
      payloadJson: {
        invitationId: invId,
        communityId: community.id,
        communitySlug: community.slug,
        inviterUserId: actorSession.userId,
      },
      createdAt: now,
    });

    return { id: invId, communityId: community.id, inviteeUserId: target.id, status: "pending" };
  }

  async listMyCommunityInvitations(userId: string) {
    const rows = await this.dbHandle.db
      .select({
        id: communityInvitations.id,
        communityId: communityInvitations.communityId,
        communitySlug: communities.slug,
        communityName: communities.name,
        membershipModel: communities.membershipModel,
        inviterUserId: communityInvitations.inviterUserId,
        inviterUsername: users.username,
        status: communityInvitations.status,
        createdAt: communityInvitations.createdAt,
        expiresAt: communityInvitations.expiresAt,
      })
      .from(communityInvitations)
      .innerJoin(communities, eq(communities.id, communityInvitations.communityId))
      .innerJoin(users, eq(users.id, communityInvitations.inviterUserId))
      .where(
        and(
          eq(communityInvitations.inviteeUserId, userId),
          eq(communityInvitations.status, "pending"),
          eq(communities.status, "active"),
        ),
      )
      .orderBy(desc(communityInvitations.createdAt));

    return { items: rows };
  }

  async respondCommunityInvitation(
    actorSession: ValidatedSessionContext,
    invitationId: string,
    decision: "accept" | "decline",
    now: Date = new Date(),
  ) {
    const [inv] = await this.dbHandle.db
      .select()
      .from(communityInvitations)
      .where(
        and(
          eq(communityInvitations.id, invitationId),
          eq(communityInvitations.inviteeUserId, actorSession.userId),
          eq(communityInvitations.status, "pending"),
        ),
      )
      .limit(1);

    if (!inv) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "INVITATION_NOT_FOUND",
        message: "Community invitation not found or already handled.",
      });
    }

    if (decision === "decline") {
      await this.dbHandle.db
        .update(communityInvitations)
        .set({ status: "declined", respondedAt: now })
        .where(eq(communityInvitations.id, invitationId));
      return { invitationId, status: "declined" };
    }

    await this.messagingPolicy.assertMessagingAccountEligible(actorSession.userId, "groups", now);
    const [comm] = await this.dbHandle.db
      .select()
      .from(communities)
      .where(eq(communities.id, inv.communityId))
      .limit(1);

    if (!comm || comm.status !== "active") {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "COMMUNITY_NOT_FOUND",
        message: "Community is no longer active.",
      });
    }

    const aux = await this.getCommunityAuxiliaryIds(comm.id);

    await this.dbHandle.db
      .update(communityInvitations)
      .set({ status: "accepted", respondedAt: now })
      .where(eq(communityInvitations.id, invitationId));

    await this.addCommunityMemberInTx(comm.id, actorSession.userId, aux.chatConversationId, now);

    return { invitationId, communitySlug: comm.slug, status: "accepted" };
  }

  async revokeCommunityInvitation(
    actorSession: ValidatedSessionContext,
    slug: string,
    invitationId: string,
    now: Date = new Date(),
  ) {
    const { community, member } = await this.loadCommunityAccess(slug, actorSession.userId);
    if (!member || ROLE_RANK[member.role] < ROLE_RANK.moderator) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "COMMUNITY_MODERATOR_REQUIRED",
        message: "Only community moderators, admins, or owners can revoke invitations.",
      });
    }
    await this.dbHandle.db
      .update(communityInvitations)
      .set({ status: "revoked", respondedAt: now })
      .where(
        and(
          eq(communityInvitations.id, invitationId),
          eq(communityInvitations.communityId, community.id),
          eq(communityInvitations.status, "pending"),
        ),
      );
    return { invitationId, status: "revoked" };
  }

  async listMembers(slug: string, viewerUserId: string | null) {
    const { community } = await this.loadCommunityAccess(slug, viewerUserId);
    const rows = await this.dbHandle.db
      .select({
        userId: communityMembers.userId,
        role: communityMembers.role,
        joinedAt: communityMembers.joinedAt,
        username: users.username,
        displayName: users.displayName,
      })
      .from(communityMembers)
      .innerJoin(users, eq(users.id, communityMembers.userId))
      .leftJoin(profiles, eq(profiles.userId, users.id))
      .where(
        and(eq(communityMembers.communityId, community.id), eq(communityMembers.status, "active")),
      )
      .orderBy(asc(communityMembers.joinedAt))
      .limit(200);

    return {
      items: rows.map((r) => ({
        userId: r.userId,
        username: r.username,
        displayName: r.displayName ?? r.username,
        role: r.role,
        joinedAt: r.joinedAt,
      })),
    };
  }

  async setMemberRole(
    actorSession: ValidatedSessionContext,
    slug: string,
    targetUserId: string,
    newRole: "admin" | "moderator" | "member",
    now: Date = new Date(),
  ) {
    const { community, member } = await this.loadCommunityAccess(slug, actorSession.userId);
    if (!member || ROLE_RANK[member.role] < ROLE_RANK.admin) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "COMMUNITY_ADMIN_REQUIRED",
        message: "Only community owners or admins can manage member roles.",
      });
    }
    if (targetUserId === actorSession.userId) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "SELF_ROLE_CHANGE_DENIED",
        message: "Cannot modify your own role here.",
      });
    }
    if (member.role === "admin" && newRole === "admin") {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "COMMUNITY_ANTI_ESCALATION",
        message: "Only the community owner can grant admin role.",
      });
    }

    await withTransaction(this.dbHandle.db, async (tx) => {
      const targetRows = await tx.execute(
        sql`SELECT user_id, role FROM app.community_members
            WHERE community_id = ${community.id}::uuid AND user_id = ${targetUserId}::uuid AND status = 'active'
            FOR UPDATE`,
      );
      const target = targetRows.rows[0] as
        { user_id: string; role: CommunityMemberRole } | undefined;
      if (!target) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "MEMBER_NOT_FOUND",
          message: "Member not found in this community.",
        });
      }
      if (ROLE_RANK[target.role] >= ROLE_RANK[member.role]) {
        throw new AuthApiError({
          statusCode: HttpStatus.FORBIDDEN,
          code: "COMMUNITY_ANTI_ESCALATION",
          message: "Cannot modify the role of a member with equal or higher rank.",
        });
      }

      await tx
        .update(communityMembers)
        .set({ role: newRole, updatedAt: now })
        .where(
          and(
            eq(communityMembers.communityId, community.id),
            eq(communityMembers.userId, targetUserId),
          ),
        );
    });

    return { communityId: community.id, userId: targetUserId, role: newRole };
  }

  async removeOrBanMember(
    actorSession: ValidatedSessionContext,
    slug: string,
    targetUserId: string,
    action: "leave" | "remove" | "ban",
    reason?: string,
    now: Date = new Date(),
  ) {
    const { community, member } = await this.loadCommunityAccess(slug, actorSession.userId);
    if (!member) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "NOT_A_MEMBER",
        message: "You are not a member of this community.",
      });
    }

    const isSelf = targetUserId === actorSession.userId;
    const aux = await this.getCommunityAuxiliaryIds(community.id);

    await withTransaction(this.dbHandle.db, async (tx) => {
      const activeRows = await tx.execute(
        sql`SELECT user_id, role FROM app.community_members
            WHERE community_id = ${community.id}::uuid AND status = 'active'
            FOR UPDATE`,
      );
      const active = activeRows.rows as Array<{ user_id: string; role: CommunityMemberRole }>;
      const target = active.find((r) => r.user_id === targetUserId);
      if (!target) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "MEMBER_NOT_FOUND",
          message: "Member not found.",
        });
      }

      if (isSelf) {
        if (target.role === "owner") {
          const otherOwners = active.filter(
            (r) => r.role === "owner" && r.user_id !== targetUserId,
          );
          if (otherOwners.length === 0 && active.length > 1) {
            throw new AuthApiError({
              statusCode: HttpStatus.CONFLICT,
              code: "LAST_OWNER_TRANSFER_REQUIRED",
              message: "Transfer community ownership before leaving.",
            });
          }
        }
      } else {
        if (ROLE_RANK[member.role] < ROLE_RANK.moderator) {
          throw new AuthApiError({
            statusCode: HttpStatus.FORBIDDEN,
            code: "COMMUNITY_MODERATOR_REQUIRED",
            message: "Only community staff can remove or ban members.",
          });
        }
        if (ROLE_RANK[target.role] >= ROLE_RANK[member.role]) {
          throw new AuthApiError({
            statusCode: HttpStatus.FORBIDDEN,
            code: "COMMUNITY_ANTI_ESCALATION",
            message: "Cannot remove or ban a member with equal or higher role.",
          });
        }
      }

      await tx
        .update(communityMembers)
        .set({
          status: action === "ban" ? "banned" : "left",
          restrictionReason: action === "ban" ? sanitizeText(reason ?? "").slice(0, 500) : null,
          restrictedByUserId: action === "ban" ? actorSession.userId : null,
          updatedAt: now,
        })
        .where(
          and(
            eq(communityMembers.communityId, community.id),
            eq(communityMembers.userId, targetUserId),
          ),
        );

      await tx.execute(sql`
        UPDATE app.communities
        SET member_count = (
          SELECT count(*)::int FROM app.community_members
          WHERE community_id = ${community.id}::uuid AND status = 'active'
        ),
        updated_at = ${now}
        WHERE id = ${community.id}::uuid
      `);

      if (aux.chatConversationId) {
        await tx
          .update(conversationParticipants)
          .set({
            membershipStatus: isSelf ? "left" : "removed",
            leftAt: now,
            removedByUserId: isSelf ? null : actorSession.userId,
            updatedAt: now,
          })
          .where(
            and(
              eq(conversationParticipants.conversationId, aux.chatConversationId),
              eq(conversationParticipants.userId, targetUserId),
            ),
          );
      }
    });

    if (aux.chatConversationId) {
      await this.realtimeBus.publishControl({
        type: "conversation.kicked",
        conversationId: aux.chatConversationId,
        userId: targetUserId,
        reason: action === "ban" ? "banned_from_community" : "left_community",
      });
    }

    return {
      communityId: community.id,
      userId: targetUserId,
      status: action === "ban" ? "banned" : "left",
    };
  }

  async transferOwnership(
    actorSession: ValidatedSessionContext,
    slug: string,
    newOwnerUserId: string,
    now: Date = new Date(),
  ) {
    const { community, member } = await this.loadCommunityAccess(slug, actorSession.userId);
    if (!member || member.role !== "owner") {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "COMMUNITY_OWNER_REQUIRED",
        message: "Only the current community owner can transfer ownership.",
      });
    }
    if (newOwnerUserId === actorSession.userId) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_TRANSFER_TARGET",
        message: "You already own this community.",
      });
    }

    await withTransaction(this.dbHandle.db, async (tx) => {
      const rows = await tx.execute(
        sql`SELECT user_id FROM app.community_members
            WHERE community_id = ${community.id}::uuid AND status = 'active'
            FOR UPDATE`,
      );
      const active = rows.rows as Array<{ user_id: string }>;
      if (!active.some((r) => r.user_id === newOwnerUserId)) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "MEMBER_NOT_FOUND",
          message: "New owner must be an active member of this community.",
        });
      }

      await tx
        .update(communityMembers)
        .set({ role: "owner", updatedAt: now })
        .where(
          and(
            eq(communityMembers.communityId, community.id),
            eq(communityMembers.userId, newOwnerUserId),
          ),
        );
      await tx
        .update(communityMembers)
        .set({ role: "admin", updatedAt: now })
        .where(
          and(
            eq(communityMembers.communityId, community.id),
            eq(communityMembers.userId, actorSession.userId),
          ),
        );
      await tx
        .update(communities)
        .set({ ownerUserId: newOwnerUserId, updatedAt: now })
        .where(eq(communities.id, community.id));
    });

    return { communityId: community.id, newOwnerUserId };
  }

  async listAnnouncements(slug: string, viewerUserId: string | null) {
    const { community, member } = await this.loadCommunityAccess(slug, viewerUserId);
    const isStaff = Boolean(member && ROLE_RANK[member.role] >= ROLE_RANK.moderator);
    const rows = await this.dbHandle.db
      .select({
        id: communityAnnouncements.id,
        title: communityAnnouncements.title,
        sanitizedHtml: communityAnnouncements.sanitizedHtml,
        bodyText: communityAnnouncements.plainText,
        isPinned: communityAnnouncements.isPinned,
        status: communityAnnouncements.status,
        authorUserId: communityAnnouncements.authorUserId,
        authorUsername: users.username,
        publishedAt: communityAnnouncements.publishedAt,
        createdAt: communityAnnouncements.createdAt,
      })
      .from(communityAnnouncements)
      .innerJoin(users, eq(users.id, communityAnnouncements.authorUserId))
      .where(
        and(
          eq(communityAnnouncements.communityId, community.id),
          isStaff
            ? inArray(communityAnnouncements.status, ["published", "pending_moderation"])
            : eq(communityAnnouncements.status, "published"),
        ),
      )
      .orderBy(desc(communityAnnouncements.isPinned), desc(communityAnnouncements.createdAt))
      .limit(50);

    return { items: rows };
  }

  async createAnnouncement(
    actorSession: ValidatedSessionContext,
    slug: string,
    input: { title: string; bodyText: string; isPinned?: boolean },
    now: Date = new Date(),
  ) {
    const { community, member } = await this.loadCommunityAccess(slug, actorSession.userId);
    if (!member || ROLE_RANK[member.role] < ROLE_RANK.moderator) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "COMMUNITY_MODERATOR_REQUIRED",
        message: "Only community owners, admins, or moderators can post announcements.",
      });
    }

    const title = sanitizeText(input.title);
    const rawBody = sanitizeText(input.bodyText);
    if (title.length < 3 || title.length > 140) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_TITLE",
        message: "Announcement title must be between 3 and 140 characters.",
      });
    }
    if (rawBody.length < 5 || rawBody.length > 4000) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_BODY",
        message: "Announcement body must be between 5 and 4000 characters.",
      });
    }

    const bb = bbcodeToSafeHtml(rawBody);
    const san = bb.sanitized;

    const annId = randomUUID();
    const mod = await this.moderationGateway.submitContentForModeration(
      actorSession,
      {
        contentType: "community_announcement",
        externalRefId: `comm_ann:${annId}`,
        text: `${title}\n\n${san.plainText}`,
        visibilityScope:
          community.membershipModel === "private_invite_only" ? "group_member" : "public",
        assessSynchronously: true,
      },
      now,
    );

    if (mod.lifecycleState === "rejected" || mod.lifecycleState === "quarantined") {
      throw new AuthApiError({
        statusCode: HttpStatus.UNPROCESSABLE_ENTITY,
        code: "ANNOUNCEMENT_MODERATION_BLOCKED",
        message: "Announcement did not pass safety checks.",
      });
    }

    await withTransaction(this.dbHandle.db, async (tx) => {
      await tx.insert(communityAnnouncements).values({
        id: annId,
        communityId: community.id,
        authorUserId: actorSession.userId,
        title,
        rawSource: rawBody,
        sanitizedHtml: san.sanitizedHtml,
        plainText: san.plainText,
        isPinned: Boolean(input.isPinned),
        status: "pending_moderation",
        moderationItemId: mod.itemId,
        createdAt: now,
        updatedAt: now,
      });

      if (mod.lifecycleState === "approved") {
        await applyPhase8ModerationOutcomeInTx(tx, {
          moderationItemId: mod.itemId,
          targetState: "approved",
          searchHmacSecret: this.config.messaging.searchHmacSecret,
          now,
        });
      }
    });

    return {
      id: annId,
      status: mod.lifecycleState === "approved" ? "published" : "pending_moderation",
    };
  }

  async listActivity(slug: string, viewerUserId: string | null) {
    const { community } = await this.loadCommunityAccess(slug, viewerUserId);
    const rows = await this.dbHandle.db
      .select({
        id: communityActivityEvents.id,
        eventType: communityActivityEvents.eventType,
        summaryText: communityActivityEvents.safeSummary,
        actorUsername: users.username,
        createdAt: communityActivityEvents.createdAt,
      })
      .from(communityActivityEvents)
      .leftJoin(users, eq(users.id, communityActivityEvents.actorUserId))
      .where(eq(communityActivityEvents.communityId, community.id))
      .orderBy(desc(communityActivityEvents.createdAt))
      .limit(50);

    return { items: rows };
  }

  async listCommunityTopics(slug: string, viewerUserId: string | null, page = 1, pageSize = 20) {
    const { community } = await this.loadCommunityAccess(slug, viewerUserId);
    const aux = await this.getCommunityAuxiliaryIds(community.id);
    if (!aux.discussionForumId) {
      return { page, pageSize, items: [] };
    }
    const safePage = Math.max(1, Math.min(page, 200));
    const safeSize = Math.max(1, Math.min(pageSize, 50));

    const rows = await this.dbHandle.db
      .select({
        id: forumTopics.id,
        title: forumTopics.title,
        status: forumTopics.status,
        isPinned: forumTopics.isPinned,
        isLocked: forumTopics.isLocked,
        repliesCount: forumTopics.repliesCount,
        viewsCount: forumTopics.viewsCount,
        authorUserId: forumTopics.authorUserId,
        authorUsername: users.username,
        lastActivityAt: forumTopics.lastActivityAt,
        createdAt: forumTopics.createdAt,
      })
      .from(forumTopics)
      .innerJoin(users, eq(users.id, forumTopics.authorUserId))
      .where(
        and(eq(forumTopics.forumId, aux.discussionForumId), eq(forumTopics.status, "published")),
      )
      .orderBy(desc(forumTopics.isPinned), desc(forumTopics.lastActivityAt))
      .limit(safeSize)
      .offset((safePage - 1) * safeSize);

    return { page: safePage, pageSize: safeSize, items: rows };
  }

  async createCommunityTopic(
    actorSession: ValidatedSessionContext,
    slug: string,
    input: { title: string; body: string },
    now: Date = new Date(),
  ) {
    await this.messagingPolicy.assertMessagingAccountEligible(actorSession.userId, "groups", now);
    const { community, member } = await this.loadCommunityAccess(slug, actorSession.userId);
    if (!member) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "COMMUNITY_MEMBERSHIP_REQUIRED",
        message: "Join this community before posting a discussion topic.",
      });
    }
    const aux = await this.getCommunityAuxiliaryIds(community.id);
    if (!aux.discussionForumId) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "DISCUSSIONS_UNAVAILABLE",
        message: "Community discussion board is unavailable.",
      });
    }

    const title = sanitizeText(input.title);
    const rawBody = sanitizeText(input.body);
    if (title.length < 3 || title.length > 160) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_TITLE",
        message: "Topic title must be between 3 and 160 characters.",
      });
    }
    if (rawBody.length < 3 || rawBody.length > 10_000) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_BODY",
        message: "Topic body must be between 3 and 10,000 characters.",
      });
    }

    const bb = bbcodeToSafeHtml(rawBody);
    const san = bb.sanitized;
    const topicId = randomUUID();

    const mod = await this.moderationGateway.submitContentForModeration(
      actorSession,
      {
        contentType: "forum_topic",
        externalRefId: `comm_topic:${topicId}`,
        text: `${title}\n\n${san.plainText}`,
        visibilityScope:
          community.membershipModel === "private_invite_only" ? "group_member" : "public",
        assessSynchronously: true,
      },
      now,
    );

    if (mod.lifecycleState === "rejected" || mod.lifecycleState === "quarantined") {
      throw new AuthApiError({
        statusCode: HttpStatus.UNPROCESSABLE_ENTITY,
        code: "TOPIC_MODERATION_BLOCKED",
        message: "Topic did not pass safety checks.",
      });
    }

    const status = mod.lifecycleState === "approved" ? "published" : "pending_moderation";

    await withTransaction(this.dbHandle.db, async (tx) => {
      await tx.insert(forumTopics).values({
        id: topicId,
        forumId: aux.discussionForumId!,
        authorUserId: actorSession.userId,
        title,
        contentFormat: "bbcode",
        sanitizedHtml: san.sanitizedHtml,
        plainText: san.plainText,
        status,
        publishedRevisionNumber: status === "published" ? 1 : 0,
        latestRevisionNumber: 1,
        lastActivityUserId: actorSession.userId,
        lastActivityAt: now,
        publishedAt: status === "published" ? now : null,
        createdAt: now,
        updatedAt: now,
      });

      if (status === "published") {
        await tx
          .update(communities)
          .set({ discussionCount: sql`${communities.discussionCount} + 1`, updatedAt: now })
          .where(eq(communities.id, community.id));

        await tx.insert(communityActivityEvents).values({
          id: randomUUID(),
          communityId: community.id,
          actorUserId: actorSession.userId,
          eventType: "topic_created",
          targetType: "forum_topic",
          targetId: topicId,
          safeSummary: `Started discussion: ${title}`,
          visibility:
            community.membershipModel === "private_invite_only" ? "members_only" : "public",
          createdAt: now,
        });
      }
    });

    return { id: topicId, status };
  }

  async getCommunityTopic(slug: string, topicId: string, viewerUserId: string | null) {
    const { community } = await this.loadCommunityAccess(slug, viewerUserId);
    const aux = await this.getCommunityAuxiliaryIds(community.id);
    if (!aux.discussionForumId) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "TOPIC_NOT_FOUND",
        message: "Discussion topic not found.",
      });
    }

    const [topic] = await this.dbHandle.db
      .select({
        id: forumTopics.id,
        title: forumTopics.title,
        sanitizedHtml: forumTopics.sanitizedHtml,
        plainText: forumTopics.plainText,
        status: forumTopics.status,
        isPinned: forumTopics.isPinned,
        isLocked: forumTopics.isLocked,
        repliesCount: forumTopics.repliesCount,
        authorUserId: forumTopics.authorUserId,
        authorUsername: users.username,
        createdAt: forumTopics.createdAt,
      })
      .from(forumTopics)
      .innerJoin(users, eq(users.id, forumTopics.authorUserId))
      .where(and(eq(forumTopics.id, topicId), eq(forumTopics.forumId, aux.discussionForumId)))
      .limit(1);

    if (!topic || (topic.status !== "published" && topic.authorUserId !== viewerUserId)) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "TOPIC_NOT_FOUND",
        message: "Discussion topic not found.",
      });
    }

    const replies = await this.dbHandle.db
      .select({
        id: forumReplies.id,
        replyNumber: forumReplies.replyNumber,
        sanitizedHtml: forumReplies.sanitizedHtml,
        plainText: forumReplies.plainText,
        authorUserId: forumReplies.authorUserId,
        authorUsername: users.username,
        createdAt: forumReplies.createdAt,
      })
      .from(forumReplies)
      .innerJoin(users, eq(users.id, forumReplies.authorUserId))
      .where(and(eq(forumReplies.topicId, topicId), eq(forumReplies.status, "published")))
      .orderBy(asc(forumReplies.replyNumber))
      .limit(100);

    return { topic, replies };
  }

  async replyCommunityTopic(
    actorSession: ValidatedSessionContext,
    slug: string,
    topicId: string,
    body: string,
    now: Date = new Date(),
  ) {
    await this.messagingPolicy.assertMessagingAccountEligible(actorSession.userId, "groups", now);
    const { community, member } = await this.loadCommunityAccess(slug, actorSession.userId);
    if (!member) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "COMMUNITY_MEMBERSHIP_REQUIRED",
        message: "Join this community before replying.",
      });
    }
    const aux = await this.getCommunityAuxiliaryIds(community.id);

    const [topic] = await this.dbHandle.db
      .select()
      .from(forumTopics)
      .where(
        and(
          eq(forumTopics.id, topicId),
          eq(forumTopics.forumId, aux.discussionForumId ?? "00000000-0000-0000-0000-000000000000"),
          eq(forumTopics.status, "published"),
        ),
      )
      .limit(1);

    if (!topic) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "TOPIC_NOT_FOUND",
        message: "Discussion topic not found.",
      });
    }
    if (topic.isLocked) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "TOPIC_LOCKED",
        message: "This discussion topic is locked.",
      });
    }

    const rawBody = sanitizeText(body);
    if (rawBody.length < 1 || rawBody.length > 8000) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_BODY",
        message: "Reply must be between 1 and 8,000 characters.",
      });
    }

    const bb = bbcodeToSafeHtml(rawBody);
    const san = bb.sanitized;
    const replyId = randomUUID();

    const mod = await this.moderationGateway.submitContentForModeration(
      actorSession,
      {
        contentType: "forum_reply",
        externalRefId: `comm_reply:${replyId}`,
        text: san.plainText,
        visibilityScope:
          community.membershipModel === "private_invite_only" ? "group_member" : "public",
        assessSynchronously: true,
      },
      now,
    );

    if (mod.lifecycleState === "rejected" || mod.lifecycleState === "quarantined") {
      throw new AuthApiError({
        statusCode: HttpStatus.UNPROCESSABLE_ENTITY,
        code: "REPLY_MODERATION_BLOCKED",
        message: "Reply did not pass safety checks.",
      });
    }

    const status = mod.lifecycleState === "approved" ? "published" : "pending_moderation";

    await withTransaction(this.dbHandle.db, async (tx) => {
      const nextRes = await tx.execute(
        sql`SELECT coalesce(max(reply_number), 0)::int AS max_num FROM app.forum_replies WHERE topic_id = ${topicId}::uuid`,
      );
      const nextNum =
        Number((nextRes.rows[0] as { max_num: number } | undefined)?.max_num ?? 0) + 1;

      await tx.insert(forumReplies).values({
        id: replyId,
        topicId,
        authorUserId: actorSession.userId,
        replyNumber: nextNum,
        contentFormat: "bbcode",
        sanitizedHtml: san.sanitizedHtml,
        plainText: san.plainText,
        status,
        publishedRevisionNumber: status === "published" ? 1 : 0,
        latestRevisionNumber: 1,
        publishedAt: status === "published" ? now : null,
        createdAt: now,
        updatedAt: now,
      });

      if (status === "published") {
        await tx
          .update(forumTopics)
          .set({
            repliesCount: sql`${forumTopics.repliesCount} + 1`,
            lastReplyId: replyId,
            lastActivityUserId: actorSession.userId,
            lastActivityAt: now,
            updatedAt: now,
          })
          .where(eq(forumTopics.id, topicId));
      }
    });

    return { id: replyId, status };
  }

  async moderateCommunityTopic(
    actorSession: ValidatedSessionContext,
    slug: string,
    topicId: string,
    action: "pin" | "unpin" | "lock" | "unlock" | "remove",
    now: Date = new Date(),
  ) {
    const { community, member } = await this.loadCommunityAccess(slug, actorSession.userId);
    if (!member || ROLE_RANK[member.role] < ROLE_RANK.moderator) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "COMMUNITY_MODERATOR_REQUIRED",
        message: "Only community moderators, admins, or owners can moderate discussions.",
      });
    }
    const aux = await this.getCommunityAuxiliaryIds(community.id);

    const patch: Record<string, unknown> = { updatedAt: now };
    if (action === "pin") patch.isPinned = true;
    else if (action === "unpin") patch.isPinned = false;
    else if (action === "lock") patch.isLocked = true;
    else if (action === "unlock") patch.isLocked = false;
    else if (action === "remove") patch.status = "removed";

    await this.dbHandle.db
      .update(forumTopics)
      .set(patch)
      .where(
        and(
          eq(forumTopics.id, topicId),
          eq(forumTopics.forumId, aux.discussionForumId ?? "00000000-0000-0000-0000-000000000000"),
        ),
      );

    return { topicId, action };
  }

  async reportCommunityResource(
    actorSession: ValidatedSessionContext,
    input: {
      resourceType: "community" | "community_announcement" | "forum_topic" | "forum_reply";
      communitySlug: string;
      resourceId?: string;
      category: string;
      reasonText: string;
    },
    ctx: { requestId?: string },
    now: Date = new Date(),
  ) {
    const { community } = await this.loadCommunityAccess(input.communitySlug, actorSession.userId);
    const reasonText = sanitizeText(input.reasonText).slice(0, 2000);
    if (reasonText.length < 5) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "REASON_TOO_SHORT",
        message: "Please describe the issue (at least 5 characters).",
      });
    }

    const validCategories = new Set([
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
    const category = validCategories.has(input.category) ? input.category : "other_policy";
    const severityClass =
      category === "child_exploitation" || category === "sexual_exploitation_grooming"
        ? "critical"
        : "moderate";
    const priority = severityClass === "critical" ? "critical" : "normal";

    const reportId = randomUUID();
    const caseId = randomUUID();
    const caseRef = `GRP-${now.getUTCFullYear()}-${randomUUID().slice(0, 8).toUpperCase()}`;
    const resourceId = input.resourceId ?? community.id;

    await withTransaction(this.dbHandle.db, async (tx) => {
      await tx.insert(moderationCases).values({
        id: caseId,
        caseRef,
        subjectUserId: community.ownerUserId,
        source: "user_report",
        violationCategory: category,
        severityClass,
        priority,
        status: "open",
        summary: `Community report (${input.resourceType}) on ${community.slug}`,
        createdByUserId: actorSession.userId,
        createdAt: now,
        updatedAt: now,
      });

      await tx.insert(moderationReports).values({
        id: reportId,
        caseId,
        reporterUserId: actorSession.userId,
        targetUserId: community.ownerUserId,
        targetResourceType: input.resourceType,
        targetResourceId: resourceId,
        category,
        severityHint: severityClass,
        safeSummary: reasonText,
        status: "submitted",
        createdAt: now,
      });

      await recordAuditLog(tx, {
        category: "communities.report.submitted",
        actorUserId: actorSession.userId,
        targetUserId: community.ownerUserId,
        outcome: "success",
        requestId: ctx.requestId,
        sourceContext: "community_report",
        meta: { reportId, caseId, communityId: community.id, resourceType: input.resourceType },
      });
    });

    return { reportId, caseRef, status: "submitted" };
  }
}
