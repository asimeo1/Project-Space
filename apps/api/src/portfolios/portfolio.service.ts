import { HttpStatus } from "@nestjs/common";
import {
  mediaObjects,
  normalizeUsername,
  portfolioCollections,
  portfolioItemEngagements,
  portfolioItemMedia,
  portfolioItems,
  profileGuestbookEntries,
  profilePageTranslations,
  userBlocks,
  users,
  type PortfolioDisciplineDb,
} from "@retro-social/db";
import { and, asc, desc, eq, inArray, or, sql, type DbHandle } from "@retro-social/db/client";
import { PORTFOLIO_DISCIPLINES } from "@retro-social/shared";
import { AuthApiError } from "../auth/auth.errors.js";
import type { ValidatedSessionContext } from "../auth/session.service.js";
import { ModerationGatewayService } from "../moderation/moderation-gateway.service.js";
import { ProfileVisibilityPolicyService } from "../profiles/profile-visibility.service.js";
import { AccountEnforcementService } from "../safety/account-enforcement.service.js";

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,47}$/;
const LOCALE_RE = /^[a-z]{2}(?:-[A-Z]{2})?$/;

/** Provisional quotas (`PORTFOLIO-STORAGE-QUOTAS` in Decision Register). */
const MAX_COLLECTIONS_PER_USER = 12;
const MAX_ITEMS_PER_COLLECTION = 60;
const MAX_MEDIA_ATTACHMENTS_PER_ITEM = 8;

export class PortfolioService {
  private quotaResolver:
    | ((userId: string) => Promise<{
        maxPortfolioCollections: number;
        maxItemsPerCollection: number;
        maxAttachmentsPerItem: number;
      }>)
    | null = null;

  setQuotaResolver(
    fn: (userId: string) => Promise<{
      maxPortfolioCollections: number;
      maxItemsPerCollection: number;
      maxAttachmentsPerItem: number;
    }>,
  ): void {
    this.quotaResolver = fn;
  }

  private async resolveUserQuotas(userId: string) {
    if (this.quotaResolver) {
      return this.quotaResolver(userId);
    }
    return {
      maxPortfolioCollections: MAX_COLLECTIONS_PER_USER,
      maxItemsPerCollection: MAX_ITEMS_PER_COLLECTION,
      maxAttachmentsPerItem: MAX_MEDIA_ATTACHMENTS_PER_ITEM,
    };
  }

  constructor(
    private readonly dbHandle: DbHandle,
    private readonly moderationGateway: ModerationGatewayService,
    private readonly visibilityPolicy: ProfileVisibilityPolicyService,
    private readonly enforcementService: AccountEnforcementService,
  ) {}

  private async resolveViewableProfileUser(username: string, viewerUserId: string | null) {
    const normalized = normalizeUsername(username);
    const [target] = await this.dbHandle.db
      .select({
        id: users.id,
        username: users.username,
        displayName: users.displayName,
        accountStatus: users.accountStatus,
      })
      .from(users)
      .where(eq(users.usernameNormalized, normalized))
      .limit(1);

    if (!target || target.accountStatus !== "active") {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "PROFILE_NOT_FOUND",
        message: "Profile not found.",
      });
    }

    const vis = await this.visibilityPolicy.canViewProfile(target.id, viewerUserId);
    if (!vis.allowed) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "PROFILE_NOT_FOUND",
        message: "Profile not found.",
      });
    }

    return { target, isOwner: viewerUserId === target.id, relation: vis };
  }

  private mapModerationStatus(
    status: string,
  ): "approved" | "rejected" | "quarantined" | "pending_moderation" {
    if (status === "approved") return "approved";
    if (status === "rejected") return "rejected";
    if (status === "quarantined") return "quarantined";
    return "pending_moderation";
  }

  private allowedVisibilitiesForViewer(
    isOwner: boolean,
    isFriend: boolean,
    isMinorOrUnverified: boolean,
    viewerUserId: string | null,
  ): Array<"public" | "friends_only" | "private"> {
    if (isOwner) return ["public", "friends_only", "private"];
    // Minor/unverified profiles never expose portfolio collections to unauthenticated visitors
    if (isMinorOrUnverified && !viewerUserId) return [];
    if (isFriend) return ["public", "friends_only"];
    return ["public"];
  }

  // =========================================================================
  // MULTILINGUAL PROFILE TRANSLATIONS (EN / JA / etc.)
  // =========================================================================
  async listPublicTranslations(username: string, viewerUserId: string | null) {
    const { target } = await this.resolveViewableProfileUser(username, viewerUserId);
    const rows = await this.dbHandle.db
      .select({
        locale: profilePageTranslations.locale,
        headline: profilePageTranslations.headline,
        aboutMe: profilePageTranslations.aboutMe,
        whoIdLikeToMeet: profilePageTranslations.whoIdLikeToMeet,
        customNavLabelsJson: profilePageTranslations.customNavLabelsJson,
      })
      .from(profilePageTranslations)
      .where(
        and(
          eq(profilePageTranslations.userId, target.id),
          eq(profilePageTranslations.status, "approved"),
        ),
      );
    return { items: rows };
  }

  async upsertProfileTranslation(
    session: ValidatedSessionContext,
    locale: string,
    body: {
      headline?: string;
      aboutMe?: string;
      whoIdLikeToMeet?: string;
      customNavLabels?: Record<string, string>;
    },
  ) {
    await this.enforcementService.assertCapabilityAllowed(session.userId, "profile_editing");
    if (!LOCALE_RE.test(locale)) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_LOCALE",
        message: "Locale must be a valid BCP-47 code (e.g., en, ja).",
      });
    }
    const headline = (body.headline ?? "").slice(0, 160);
    const aboutMe = (body.aboutMe ?? "").slice(0, 4000);
    const whoIdLikeToMeet = (body.whoIdLikeToMeet ?? "").slice(0, 2000);
    const navLabels: Record<string, string> = {};
    if (body.customNavLabels && typeof body.customNavLabels === "object") {
      for (const [k, v] of Object.entries(body.customNavLabels).slice(0, 16)) {
        if (/^[a-z0-9_-]{1,32}$/i.test(k) && typeof v === "string") {
          navLabels[k] = v.slice(0, 48);
        }
      }
    }

    const mod = await this.moderationGateway.submitContentForModeration(session, {
      contentType: "profile_bio",
      externalRefId: `${session.userId}:translation:${locale}:${Date.now()}`,
      text:
        [headline, aboutMe, whoIdLikeToMeet, ...Object.values(navLabels)].join("\n") ||
        "Profile translation",
      visibilityScope: "public",
      assessSynchronously: true,
    });

    const nextStatus = this.mapModerationStatus(mod.lifecycleState);

    const [saved] = await this.dbHandle.db
      .insert(profilePageTranslations)
      .values({
        userId: session.userId,
        locale,
        headline,
        aboutMe,
        whoIdLikeToMeet,
        customNavLabelsJson: navLabels,
        moderationItemId: mod.itemId,
        status: nextStatus,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [profilePageTranslations.userId, profilePageTranslations.locale],
        set: {
          headline,
          aboutMe,
          whoIdLikeToMeet,
          customNavLabelsJson: navLabels,
          moderationItemId: mod.itemId,
          status: nextStatus,
          updatedAt: new Date(),
        },
      })
      .returning();

    return { translation: saved, moderationStatus: mod.lifecycleState };
  }

  // =========================================================================
  // PROFILE GUESTBOOK (`REQ-PROF-001`)
  // =========================================================================
  async listGuestbookEntries(username: string, viewerUserId: string | null) {
    const { target, isOwner } = await this.resolveViewableProfileUser(username, viewerUserId);

    const rows = await this.dbHandle.db
      .select({
        id: profileGuestbookEntries.id,
        bodyText: profileGuestbookEntries.bodyText,
        status: profileGuestbookEntries.status,
        ownerHidden: profileGuestbookEntries.ownerHidden,
        createdAt: profileGuestbookEntries.createdAt,
        authorUserId: users.id,
        authorUsername: users.username,
        authorDisplayName: users.displayName,
      })
      .from(profileGuestbookEntries)
      .innerJoin(users, eq(users.id, profileGuestbookEntries.authorUserId))
      .where(
        and(
          eq(profileGuestbookEntries.profileUserId, target.id),
          eq(profileGuestbookEntries.status, "approved"),
          ...(isOwner ? [] : [eq(profileGuestbookEntries.ownerHidden, false)]),
          eq(users.accountStatus, "active"),
        ),
      )
      .orderBy(desc(profileGuestbookEntries.createdAt))
      .limit(50);

    // Filter entries authored by users blocked by/blocking the viewer
    if (!viewerUserId || rows.length === 0) {
      return { items: rows };
    }

    const authorIds = [...new Set(rows.map((r) => r.authorUserId))];
    const blocks = await this.dbHandle.db
      .select({
        blockerId: userBlocks.blockerUserId,
        blockedId: userBlocks.blockedUserId,
      })
      .from(userBlocks)
      .where(
        or(
          and(
            eq(userBlocks.blockerUserId, viewerUserId),
            inArray(userBlocks.blockedUserId, authorIds),
          ),
          and(
            eq(userBlocks.blockedUserId, viewerUserId),
            inArray(userBlocks.blockerUserId, authorIds),
          ),
        ),
      );
    const blockedSet = new Set<string>();
    for (const b of blocks) {
      blockedSet.add(b.blockerId === viewerUserId ? b.blockedId : b.blockerId);
    }

    return { items: rows.filter((r) => !blockedSet.has(r.authorUserId)) };
  }

  async createGuestbookEntry(
    session: ValidatedSessionContext,
    username: string,
    bodyTextRaw: string,
  ) {
    await this.enforcementService.assertCapabilityAllowed(session.userId, "posts_and_comments");
    const { target } = await this.resolveViewableProfileUser(username, session.userId);
    const bodyText = bodyTextRaw.trim();
    if (bodyText.length < 1 || bodyText.length > 1000) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_GUESTBOOK_BODY",
        message: "Guestbook entry must be between 1 and 1000 characters.",
      });
    }

    const mod = await this.moderationGateway.submitContentForModeration(session, {
      contentType: "comment",
      externalRefId: `${target.id}:guestbook:${session.userId}:${Date.now()}`,
      text: bodyText,
      visibilityScope: "public",
      assessSynchronously: true,
    });

    const nextStatus = this.mapModerationStatus(mod.lifecycleState);

    const [created] = await this.dbHandle.db
      .insert(profileGuestbookEntries)
      .values({
        profileUserId: target.id,
        authorUserId: session.userId,
        bodyText,
        moderationItemId: mod.itemId,
        status: nextStatus,
      })
      .returning();

    return { entry: created, moderationStatus: mod.lifecycleState };
  }

  async updateOrDeleteGuestbookEntry(
    session: ValidatedSessionContext,
    entryId: string,
    action: "hide" | "unhide" | "delete",
  ) {
    const [existing] = await this.dbHandle.db
      .select()
      .from(profileGuestbookEntries)
      .where(eq(profileGuestbookEntries.id, entryId))
      .limit(1);

    if (!existing) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "GUESTBOOK_ENTRY_NOT_FOUND",
        message: "Guestbook entry not found.",
      });
    }
    const isProfileOwner = existing.profileUserId === session.userId;
    const isAuthor = existing.authorUserId === session.userId;

    if (action === "delete") {
      if (!isProfileOwner && !isAuthor) {
        throw new AuthApiError({
          statusCode: HttpStatus.FORBIDDEN,
          code: "FORBIDDEN",
          message: "Not authorized to delete this guestbook entry.",
        });
      }
      await this.dbHandle.db
        .delete(profileGuestbookEntries)
        .where(eq(profileGuestbookEntries.id, entryId));
      return { deleted: true };
    }

    if (!isProfileOwner) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "FORBIDDEN",
        message: "Only the profile owner can hide or unhide guestbook entries.",
      });
    }

    const [updated] = await this.dbHandle.db
      .update(profileGuestbookEntries)
      .set({ ownerHidden: action === "hide", updatedAt: new Date() })
      .where(eq(profileGuestbookEntries.id, entryId))
      .returning();
    return { entry: updated };
  }

  // =========================================================================
  // OWNER PORTFOLIO MANAGEMENT (Studio Media & Collection Pickers)
  // =========================================================================
  async listMyCollections(session: ValidatedSessionContext) {
    const cols = await this.dbHandle.db
      .select()
      .from(portfolioCollections)
      .where(eq(portfolioCollections.ownerUserId, session.userId))
      .orderBy(asc(portfolioCollections.displayOrder), desc(portfolioCollections.createdAt));

    const colIds = cols.map((c) => c.id);
    const items =
      colIds.length > 0
        ? await this.dbHandle.db
            .select({
              id: portfolioItems.id,
              collectionId: portfolioItems.collectionId,
              title: portfolioItems.title,
              status: portfolioItems.status,
              locale: portfolioItems.locale,
              isFeatured: portfolioItems.isFeatured,
              metadataJsonb: portfolioItems.metadataJsonb,
              createdAt: portfolioItems.createdAt,
            })
            .from(portfolioItems)
            .where(inArray(portfolioItems.collectionId, colIds))
            .orderBy(desc(portfolioItems.createdAt))
        : [];

    return {
      items: cols.map((c) => ({
        ...c,
        items: items.filter((i) => i.collectionId === c.id),
      })),
    };
  }

  async listMyApprovedMedia(session: ValidatedSessionContext) {
    const rows = await this.dbHandle.db
      .select({
        id: mediaObjects.id,
        assetPurpose: mediaObjects.assetPurpose,
        detectedMime: mediaObjects.detectedMime,
        declaredMime: mediaObjects.declaredMime,
        mediaKind: mediaObjects.mediaKind,
        width: mediaObjects.originalWidth,
        height: mediaObjects.originalHeight,
        durationMs: mediaObjects.durationMs,
        isAnimated: mediaObjects.isAnimated,
        createdAt: mediaObjects.createdAt,
      })
      .from(mediaObjects)
      .where(
        and(eq(mediaObjects.ownerUserId, session.userId), eq(mediaObjects.uploadState, "approved")),
      )
      .orderBy(desc(mediaObjects.createdAt))
      .limit(100);

    return {
      items: rows.map((r) => ({
        id: r.id,
        originalFilename: `${r.assetPurpose}-${r.id.slice(0, 8)}`,
        detectedMime: r.detectedMime ?? r.declaredMime,
        mediaKind: r.mediaKind,
        width: r.width,
        height: r.height,
        durationMs: r.durationMs,
        isAnimated: r.isAnimated,
        createdAt: r.createdAt,
      })),
    };
  }

  async deleteCollection(session: ValidatedSessionContext, collectionId: string) {
    const [existing] = await this.dbHandle.db
      .select({ id: portfolioCollections.id, ownerUserId: portfolioCollections.ownerUserId })
      .from(portfolioCollections)
      .where(eq(portfolioCollections.id, collectionId))
      .limit(1);

    if (!existing || existing.ownerUserId !== session.userId) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "COLLECTION_NOT_FOUND",
        message: "Portfolio collection not found.",
      });
    }

    await this.dbHandle.db
      .delete(portfolioCollections)
      .where(eq(portfolioCollections.id, collectionId));
    return { deleted: true };
  }

  async deletePortfolioItem(session: ValidatedSessionContext, itemId: string) {
    const [existing] = await this.dbHandle.db
      .select({ id: portfolioItems.id, ownerUserId: portfolioItems.ownerUserId })
      .from(portfolioItems)
      .where(eq(portfolioItems.id, itemId))
      .limit(1);

    if (!existing || existing.ownerUserId !== session.userId) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "ITEM_NOT_FOUND",
        message: "Portfolio item not found.",
      });
    }

    await this.dbHandle.db.delete(portfolioItems).where(eq(portfolioItems.id, itemId));
    return { deleted: true };
  }

  // =========================================================================
  // UNIFIED CREATIVE PORTFOLIOS (ART GALLERY, VOICE REELS, ALL DISCIPLINES)
  // =========================================================================
  async createCollection(
    session: ValidatedSessionContext,
    body: {
      slug: string;
      discipline: PortfolioDisciplineDb;
      title: string;
      description?: string;
      locale?: string;
      visibility?: "public" | "friends_only" | "private";
      defaultPreset?: string;
      sortMode?: "manual" | "newest" | "popular" | "duration";
    },
  ) {
    await this.enforcementService.assertCapabilityAllowed(session.userId, "profile_editing");
    if (!SLUG_RE.test(body.slug)) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_COLLECTION_SLUG",
        message: "Collection slug must be lowercase alphanumeric/hyphens (1..48 chars).",
      });
    }
    if (!PORTFOLIO_DISCIPLINES.includes(body.discipline)) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_DISCIPLINE",
        message: "Unsupported portfolio discipline.",
      });
    }

    const [countRow] = await this.dbHandle.db
      .select({ n: sql<number>`count(*)::int` })
      .from(portfolioCollections)
      .where(eq(portfolioCollections.ownerUserId, session.userId));
    const quotas = await this.resolveUserQuotas(session.userId);
    if ((countRow?.n ?? 0) >= quotas.maxPortfolioCollections) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "PORTFOLIO_COLLECTION_LIMIT_EXCEEDED",
        message: `Maximum ${quotas.maxPortfolioCollections} portfolio collections allowed per member.`,
      });
    }

    const title = body.title.trim().slice(0, 120);
    if (!title) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_COLLECTION_TITLE",
        message: "Collection title is required.",
      });
    }
    const description = (body.description ?? "").trim().slice(0, 1000);
    const ownerPrivacy = await this.visibilityPolicy.getEffectivePrivacy(session.userId);
    const isConfirmedMinor = ownerPrivacy.ageEvaluated?.ageBand === "minor_16_17";
    const requestedVis = body.visibility ?? (isConfirmedMinor ? "friends_only" : "public");
    // Confirmed minors cannot expose collections to unauthenticated public; authenticated members
    // still follow profile-level `canViewProfile` + collection visibility inheritance.
    const effectiveVisibility: "public" | "friends_only" | "private" =
      isConfirmedMinor && requestedVis === "public" ? "friends_only" : requestedVis;

    const mod = await this.moderationGateway.submitContentForModeration(session, {
      contentType: "profile_bio",
      externalRefId: `${session.userId}:collection:${body.slug}:${Date.now()}`,
      text: `${title}\n${description}`,
      visibilityScope: effectiveVisibility === "private" ? "private" : "public",
      assessSynchronously: true,
    });

    const status = this.mapModerationStatus(mod.lifecycleState);

    const [created] = await this.dbHandle.db
      .insert(portfolioCollections)
      .values({
        ownerUserId: session.userId,
        slug: body.slug,
        discipline: body.discipline,
        title,
        description,
        locale: body.locale && LOCALE_RE.test(body.locale) ? body.locale : "en",
        visibility: effectiveVisibility,
        defaultPreset:
          body.defaultPreset ??
          (body.discipline === "art_gallery" ? "six_artwork_showcase" : "project_cards"),
        sortMode: body.sortMode ?? "manual",
        moderationItemId: mod.itemId,
        status,
      })
      .returning();

    return { collection: created, moderationStatus: mod.lifecycleState };
  }

  async createPortfolioItem(
    session: ValidatedSessionContext,
    body: {
      collectionId: string;
      title: string;
      description?: string;
      locale?: string;
      isFeatured?: boolean;
      createdYearMonth?: string;
      toolsTags?: string[];
      creditsText?: string;
      rightsDeclaration?: string;
      metadata?: Record<string, unknown>;
      mediaAttachments?: Array<{
        mediaObjectId: string;
        role:
          | "primary"
          | "wip"
          | "final"
          | "poster"
          | "audio_track"
          | "video_clip"
          | "gallery_frame"
          | "turnaround_frame";
        caption?: string;
        altText?: string;
      }>;
    },
  ) {
    await this.enforcementService.assertCapabilityAllowed(session.userId, "profile_editing");
    const [col] = await this.dbHandle.db
      .select()
      .from(portfolioCollections)
      .where(
        and(
          eq(portfolioCollections.id, body.collectionId),
          eq(portfolioCollections.ownerUserId, session.userId),
        ),
      )
      .limit(1);

    if (!col) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "COLLECTION_NOT_FOUND",
        message: "Portfolio collection not found.",
      });
    }

    const [itemCountRow] = await this.dbHandle.db
      .select({ n: sql<number>`count(*)::int` })
      .from(portfolioItems)
      .where(eq(portfolioItems.collectionId, col.id));
    const quotas = await this.resolveUserQuotas(session.userId);
    if ((itemCountRow?.n ?? 0) >= quotas.maxItemsPerCollection) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "PORTFOLIO_ITEM_LIMIT_EXCEEDED",
        message: `Maximum ${quotas.maxItemsPerCollection} items allowed per portfolio collection.`,
      });
    }

    // Verify every attached mediaObjectId is owned by the creator and approved in Phase 2 quarantine
    const attachments = (body.mediaAttachments ?? []).slice(0, quotas.maxAttachmentsPerItem);
    if (attachments.length > 0) {
      const ids = [...new Set(attachments.map((a) => a.mediaObjectId))];
      const ownedMedia = await this.dbHandle.db
        .select({
          id: mediaObjects.id,
          ownerUserId: mediaObjects.ownerUserId,
          uploadState: mediaObjects.uploadState,
        })
        .from(mediaObjects)
        .where(inArray(mediaObjects.id, ids));

      for (const reqId of ids) {
        const found = ownedMedia.find((m) => m.id === reqId);
        if (!found || found.ownerUserId !== session.userId || found.uploadState !== "approved") {
          throw new AuthApiError({
            statusCode: HttpStatus.BAD_REQUEST,
            code: "MEDIA_NOT_APPROVED_OR_UNOWNED",
            message:
              "All portfolio media attachments must be owned by you and approved by moderation.",
          });
        }
      }
    }

    const title = body.title.trim().slice(0, 160);
    if (!title) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_ITEM_TITLE",
        message: "Portfolio item title is required.",
      });
    }
    const description = (body.description ?? "").trim().slice(0, 4000);
    const creditsText = (body.creditsText ?? "").trim().slice(0, 500);
    const transcript =
      typeof body.metadata?.transcript === "string" ? body.metadata.transcript.slice(0, 8000) : "";

    const mod = await this.moderationGateway.submitContentForModeration(session, {
      contentType: "profile_bio",
      externalRefId: `${col.id}:item:${Date.now()}`,
      text: [title, description, creditsText, transcript].filter(Boolean).join("\n"),
      visibilityScope: col.visibility === "private" ? "private" : "public",
      assessSynchronously: true,
    });

    const status = this.mapModerationStatus(mod.lifecycleState);

    const [item] = await this.dbHandle.db
      .insert(portfolioItems)
      .values({
        collectionId: col.id,
        ownerUserId: session.userId,
        discipline: col.discipline,
        title,
        description,
        locale: body.locale && LOCALE_RE.test(body.locale) ? body.locale : col.locale,
        isFeatured: Boolean(body.isFeatured),
        createdYearMonth: body.createdYearMonth?.slice(0, 16) ?? null,
        toolsTagsJson: (body.toolsTags ?? []).slice(0, 16).map((t) => String(t).slice(0, 40)),
        creditsText,
        rightsDeclaration: (body.rightsDeclaration ?? "original_creator").slice(0, 48),
        metadataJsonb: body.metadata ?? {},
        moderationItemId: mod.itemId,
        status,
        publishedAt: status === "approved" ? new Date() : null,
      })
      .returning();

    if (item && attachments.length > 0) {
      await this.dbHandle.db.insert(portfolioItemMedia).values(
        attachments.map((a, idx) => ({
          itemId: item.id,
          mediaObjectId: a.mediaObjectId,
          role: a.role,
          displayOrder: idx,
          caption: (a.caption ?? "").slice(0, 240),
          altText: (a.altText ?? title).slice(0, 240),
        })),
      );
    }

    return { item, moderationStatus: mod.lifecycleState };
  }

  async listPublicCollections(username: string, viewerUserId: string | null) {
    const { target, isOwner, relation } = await this.resolveViewableProfileUser(
      username,
      viewerUserId,
    );
    const allowedVis = this.allowedVisibilitiesForViewer(
      isOwner,
      relation.isFriend,
      Boolean(relation.privacy?.isMinorOrUnverified),
      viewerUserId,
    );
    if (allowedVis.length === 0) {
      return { items: [] };
    }

    const cols = await this.dbHandle.db
      .select()
      .from(portfolioCollections)
      .where(
        and(
          eq(portfolioCollections.ownerUserId, target.id),
          eq(portfolioCollections.status, "approved"),
          inArray(portfolioCollections.visibility, allowedVis),
        ),
      )
      .orderBy(asc(portfolioCollections.displayOrder), desc(portfolioCollections.createdAt));

    return { items: cols };
  }

  async listPublicCollectionItems(
    username: string,
    collectionSlug: string,
    viewerUserId: string | null,
    filters: {
      q?: string;
      language?: string;
      performanceStyle?: string;
      tone?: string;
      accent?: string;
      emotion?: string;
      vocalTexture?: string;
      character?: string;
      category?: string;
      sort?: "manual" | "newest" | "popular" | "duration";
    },
  ) {
    const { target, isOwner, relation } = await this.resolveViewableProfileUser(
      username,
      viewerUserId,
    );
    const allowedVis = this.allowedVisibilitiesForViewer(
      isOwner,
      relation.isFriend,
      Boolean(relation.privacy?.isMinorOrUnverified),
      viewerUserId,
    );
    if (allowedVis.length === 0) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "COLLECTION_NOT_FOUND",
        message: "Portfolio collection not found.",
      });
    }

    const [col] = await this.dbHandle.db
      .select()
      .from(portfolioCollections)
      .where(
        and(
          eq(portfolioCollections.ownerUserId, target.id),
          eq(portfolioCollections.slug, collectionSlug),
          eq(portfolioCollections.status, "approved"),
          inArray(portfolioCollections.visibility, allowedVis),
        ),
      )
      .limit(1);

    if (!col) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "COLLECTION_NOT_FOUND",
        message: "Portfolio collection not found.",
      });
    }

    const orderByClauses =
      filters.sort === "newest"
        ? [desc(portfolioItems.createdAt)]
        : filters.sort === "popular"
          ? [desc(portfolioItems.favoriteCount), desc(portfolioItems.viewCount)]
          : [
              desc(portfolioItems.isFeatured),
              asc(portfolioItems.displayOrder),
              desc(portfolioItems.createdAt),
            ];

    const rawItems = await this.dbHandle.db
      .select()
      .from(portfolioItems)
      .where(and(eq(portfolioItems.collectionId, col.id), eq(portfolioItems.status, "approved")))
      .orderBy(...orderByClauses)
      .limit(100);

    const qLower = filters.q?.trim().toLowerCase() ?? "";
    const filtered = rawItems.filter((item) => {
      const m = (item.metadataJsonb ?? {}) as Record<string, unknown>;
      if (qLower) {
        const hay =
          `${item.title} ${item.description} ${String(m.characterOrArchetype ?? "")} ${String(m.sceneContext ?? "")}`.toLowerCase();
        if (!hay.includes(qLower)) return false;
      }
      if (filters.language && filters.language !== "all") {
        const lang = String(m.spokenLanguage ?? item.locale ?? "").toLowerCase();
        if (lang !== filters.language.toLowerCase()) return false;
      }
      if (filters.performanceStyle && filters.performanceStyle !== "all") {
        if (
          String(m.performanceStyle ?? "").toLowerCase() !== filters.performanceStyle.toLowerCase()
        ) {
          return false;
        }
      }
      if (filters.tone && filters.tone !== "all") {
        if (String(m.tone ?? "").toLowerCase() !== filters.tone.toLowerCase()) return false;
      }
      if (filters.accent && filters.accent !== "all") {
        if (String(m.accent ?? "").toLowerCase() !== filters.accent.toLowerCase()) return false;
      }
      if (filters.emotion && filters.emotion !== "all") {
        if (String(m.emotion ?? "").toLowerCase() !== filters.emotion.toLowerCase()) return false;
      }
      if (filters.vocalTexture && filters.vocalTexture !== "all") {
        if (String(m.vocalTexture ?? "").toLowerCase() !== filters.vocalTexture.toLowerCase()) {
          return false;
        }
      }
      if (filters.character && filters.character !== "all") {
        if (
          !String(m.characterOrArchetype ?? "")
            .toLowerCase()
            .includes(filters.character.toLowerCase())
        ) {
          return false;
        }
      }
      if (filters.category && filters.category !== "all") {
        if (String(m.category ?? "").toLowerCase() !== filters.category.toLowerCase()) return false;
      }
      return true;
    });

    if (filters.sort === "duration") {
      filtered.sort((a, b) => {
        const da = Number((a.metadataJsonb as Record<string, unknown>)?.durationMs ?? 0);
        const db = Number((b.metadataJsonb as Record<string, unknown>)?.durationMs ?? 0);
        return db - da;
      });
    }

    const itemIds = filtered.map((i) => i.id);
    const mediaRows =
      itemIds.length > 0
        ? await this.dbHandle.db
            .select({
              itemId: portfolioItemMedia.itemId,
              mediaObjectId: portfolioItemMedia.mediaObjectId,
              role: portfolioItemMedia.role,
              displayOrder: portfolioItemMedia.displayOrder,
              caption: portfolioItemMedia.caption,
              altText: portfolioItemMedia.altText,
              mediaKind: mediaObjects.mediaKind,
              durationMs: mediaObjects.durationMs,
              waveformPeaksJsonb: mediaObjects.waveformPeaksJsonb,
            })
            .from(portfolioItemMedia)
            .innerJoin(mediaObjects, eq(mediaObjects.id, portfolioItemMedia.mediaObjectId))
            .where(
              and(
                inArray(portfolioItemMedia.itemId, itemIds),
                eq(mediaObjects.uploadState, "approved"),
              ),
            )
            .orderBy(asc(portfolioItemMedia.displayOrder))
        : [];

    const mediaByItem = new Map<string, typeof mediaRows>();
    for (const r of mediaRows) {
      const list = mediaByItem.get(r.itemId) ?? [];
      list.push(r);
      mediaByItem.set(r.itemId, list);
    }

    return {
      collection: col,
      items: filtered.map((i) => ({
        ...i,
        media: mediaByItem.get(i.id) ?? [],
      })),
    };
  }

  async toggleFavoritePortfolioItem(
    session: ValidatedSessionContext,
    itemId: string,
    favorite: boolean,
  ) {
    await this.enforcementService.assertCapabilityAllowed(session.userId, "posts_and_comments");

    // Join parent collection to verify both item AND collection moderation & visibility
    const [row] = await this.dbHandle.db
      .select({
        itemId: portfolioItems.id,
        ownerUserId: portfolioItems.ownerUserId,
        itemStatus: portfolioItems.status,
        collectionStatus: portfolioCollections.status,
        collectionVisibility: portfolioCollections.visibility,
      })
      .from(portfolioItems)
      .innerJoin(portfolioCollections, eq(portfolioCollections.id, portfolioItems.collectionId))
      .where(eq(portfolioItems.id, itemId))
      .limit(1);

    if (!row || row.itemStatus !== "approved" || row.collectionStatus !== "approved") {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "ITEM_NOT_FOUND",
        message: "Portfolio item not found.",
      });
    }

    // Real non-self popularity metric guard
    if (row.ownerUserId === session.userId) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "SELF_FAVORITE_DISALLOWED",
        message: "Owners cannot inflate their own popularity counts.",
      });
    }

    // Check profile visibility, block relationships & friend status (targetUserId, viewerUserId)
    const vis = await this.visibilityPolicy.canViewProfile(row.ownerUserId, session.userId);
    if (!vis.allowed) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "ITEM_NOT_FOUND",
        message: "Portfolio item not found.",
      });
    }

    // Enforce collection-level visibility inheritance
    if (
      row.collectionVisibility === "private" ||
      (row.collectionVisibility === "friends_only" && !vis.isFriend)
    ) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "ITEM_NOT_FOUND",
        message: "Portfolio item not found.",
      });
    }

    if (favorite) {
      await this.dbHandle.db
        .insert(portfolioItemEngagements)
        .values({ itemId, userId: session.userId, kind: "favorite" })
        .onConflictDoNothing();
    } else {
      await this.dbHandle.db
        .delete(portfolioItemEngagements)
        .where(
          and(
            eq(portfolioItemEngagements.itemId, itemId),
            eq(portfolioItemEngagements.userId, session.userId),
            eq(portfolioItemEngagements.kind, "favorite"),
          ),
        );
    }

    const [countRow] = await this.dbHandle.db
      .select({ n: sql<number>`count(*)::int` })
      .from(portfolioItemEngagements)
      .where(
        and(
          eq(portfolioItemEngagements.itemId, itemId),
          eq(portfolioItemEngagements.kind, "favorite"),
        ),
      );
    const favoriteCount = countRow?.n ?? 0;

    await this.dbHandle.db
      .update(portfolioItems)
      .set({ favoriteCount, updatedAt: new Date() })
      .where(eq(portfolioItems.id, itemId));

    return { itemId, favorited: favorite, favoriteCount };
  }
}
