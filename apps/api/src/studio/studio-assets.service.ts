import { HttpStatus } from "@nestjs/common";
import {
  mediaObjects,
  moderationItems,
  profileLayoutAssets,
  seedStarterStudioAssets,
  userFavoriteAssets,
} from "@retro-social/db";
import { and, desc, eq, inArray, type DbHandle } from "@retro-social/db/client";
import type { ResolvedAssetSpec } from "@retro-social/moderation";
import { AuthApiError } from "../auth/auth.errors.js";
import type { ValidatedSessionContext } from "../auth/session.service.js";
import { MediaQuarantineService } from "../moderation/media-quarantine.service.js";

export interface StudioAssetListQuery {
  assetType?: string;
  category?: string;
  aesthetic?: string;
  dominantColor?: string;
  q?: string;
  favoritesOnly?: boolean;
  recentOnly?: boolean;
  sort?: "featured" | "name" | "recent";
  limit?: number;
  offset?: number;
}

export interface StudioAssetView {
  id: string;
  slug: string;
  name: string;
  assetType: string;
  category: string;
  aesthetic: string;
  dominantColor: string;
  tags: string[];
  previewSpec: Record<string, unknown>;
  isSeamless: boolean;
  sourceType: string;
  licenseSpdx: string;
  creatorAttribution: string;
  attributionText: string;
  entitlementTier: string;
  isFavorited: boolean;
  lastUsedAt: string | null;
}

/**
 * Curated Starter Asset Catalogue, Entitlement Verifier & Custom Media Gateway for Profile Studio.
 *
 * Security invariants:
 * - Starter assets are original CC0-1.0 self-hosted/CSS assets with zero external URLs.
 * - Custom uploaded backgrounds/decorations flow exclusively through Phase 2 `MediaQuarantineService`
 *   (quarantine bucket -> EXIF strip & re-encode -> moderation -> approved bucket).
 * - Entitlement checks verify every referenced starter asset slug is active & approved AND every
 *   referenced `mediaId` belongs to the author and is `approved` before publish or public render.
 */
export class StudioAssetsService {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly mediaService: MediaQuarantineService,
  ) {}

  async ensureStarterAssetsSeeded(): Promise<void> {
    const existsRes = await this.dbHandle.pool.query<{ has_any: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM app.profile_layout_assets LIMIT 1) AS has_any`,
    );
    if (!existsRes.rows[0]?.has_any) {
      await seedStarterStudioAssets(this.dbHandle.pool);
    }
  }

  async listAssets(
    actorSession: ValidatedSessionContext,
    query: StudioAssetListQuery = {},
  ): Promise<{ items: StudioAssetView[]; total: number }> {
    await this.ensureStarterAssetsSeeded();

    const limit = Math.min(Math.max(1, Number(query.limit ?? 100)), 120);
    const offset = Math.max(0, Number(query.offset ?? 0));

    const userMetaRows = await this.dbHandle.db
      .select({
        assetId: userFavoriteAssets.assetId,
        isFavorite: userFavoriteAssets.isFavorite,
        lastUsedAt: userFavoriteAssets.lastUsedAt,
      })
      .from(userFavoriteAssets)
      .where(eq(userFavoriteAssets.userId, actorSession.userId));

    const favSet = new Set<string>();
    const usedMap = new Map<string, Date>();
    for (const r of userMetaRows) {
      if (r.isFavorite) favSet.add(r.assetId);
      if (r.lastUsedAt) usedMap.set(r.assetId, r.lastUsedAt);
    }

    const rows = await this.dbHandle.db
      .select()
      .from(profileLayoutAssets)
      .where(
        and(
          eq(profileLayoutAssets.moderationStatus, "approved"),
          eq(profileLayoutAssets.availabilityStatus, "active"),
        ),
      )
      .orderBy(
        query.sort === "name"
          ? profileLayoutAssets.name
          : query.sort === "recent"
            ? desc(profileLayoutAssets.createdAt)
            : profileLayoutAssets.assetType,
      );

    const search = query.q?.trim().toLowerCase() ?? "";
    let filtered = rows.filter((row) => {
      if (query.assetType && row.assetType !== query.assetType) return false;
      if (query.category && row.category !== query.category) return false;
      if (query.aesthetic && row.aesthetic !== query.aesthetic) return false;
      if (
        query.dominantColor &&
        row.dominantColor.toLowerCase() !== query.dominantColor.trim().toLowerCase()
      ) {
        return false;
      }
      if (query.favoritesOnly && !favSet.has(row.id)) return false;
      if (query.recentOnly && !usedMap.has(row.id)) return false;
      if (search) {
        const tagList = Array.isArray(row.tags) ? (row.tags as string[]) : [];
        const hay =
          `${row.name} ${row.slug} ${row.category} ${row.aesthetic} ${tagList.join(" ")}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    if (query.recentOnly) {
      filtered = [...filtered].sort((a, b) => {
        const aTime = usedMap.get(a.id)?.getTime() ?? 0;
        const bTime = usedMap.get(b.id)?.getTime() ?? 0;
        return bTime - aTime;
      });
    }

    const page = filtered.slice(offset, offset + limit).map((row) => ({
      id: row.id,
      slug: row.slug,
      name: row.name,
      assetType: row.assetType,
      category: row.category,
      aesthetic: row.aesthetic,
      dominantColor: row.dominantColor,
      tags: Array.isArray(row.tags) ? (row.tags as string[]) : [],
      previewSpec: (row.previewSpec as Record<string, unknown>) ?? {},
      isSeamless: row.isSeamless,
      sourceType: row.sourceType,
      licenseSpdx: row.licenseSpdx,
      creatorAttribution: row.creatorAttribution,
      attributionText: row.attributionText,
      entitlementTier: row.entitlementTier,
      isFavorited: favSet.has(row.id),
      lastUsedAt: usedMap.get(row.id)?.toISOString() ?? null,
    }));

    return { items: page, total: filtered.length };
  }

  async setAssetFavorite(
    actorSession: ValidatedSessionContext,
    assetId: string,
    favorited: boolean,
  ): Promise<{ assetId: string; isFavorited: boolean }> {
    await this.ensureStarterAssetsSeeded();
    const [asset] = await this.dbHandle.db
      .select({ id: profileLayoutAssets.id })
      .from(profileLayoutAssets)
      .where(eq(profileLayoutAssets.id, assetId))
      .limit(1);

    if (!asset) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "ASSET_NOT_FOUND",
        message: "Starter asset not found.",
      });
    }

    if (favorited) {
      await this.dbHandle.db
        .insert(userFavoriteAssets)
        .values({
          userId: actorSession.userId,
          assetId,
          isFavorite: true,
        })
        .onConflictDoUpdate({
          target: [userFavoriteAssets.userId, userFavoriteAssets.assetId],
          set: { isFavorite: true, updatedAt: new Date() },
        });
    } else {
      await this.dbHandle.db
        .update(userFavoriteAssets)
        .set({ isFavorite: false, updatedAt: new Date() })
        .where(
          and(
            eq(userFavoriteAssets.userId, actorSession.userId),
            eq(userFavoriteAssets.assetId, assetId),
          ),
        );
    }

    return { assetId, isFavorited: favorited };
  }

  /** P4-REV-07: Track recently used assets per user without altering favorite state. */
  async recordAssetUse(
    actorSession: ValidatedSessionContext,
    assetId: string,
    now: Date = new Date(),
  ): Promise<{ assetId: string; lastUsedAt: string }> {
    await this.ensureStarterAssetsSeeded();
    const [asset] = await this.dbHandle.db
      .select({ id: profileLayoutAssets.id })
      .from(profileLayoutAssets)
      .where(eq(profileLayoutAssets.id, assetId))
      .limit(1);

    if (!asset) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "ASSET_NOT_FOUND",
        message: "Starter asset not found.",
      });
    }

    await this.dbHandle.db
      .insert(userFavoriteAssets)
      .values({
        userId: actorSession.userId,
        assetId,
        isFavorite: false,
        lastUsedAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [userFavoriteAssets.userId, userFavoriteAssets.assetId],
        set: { lastUsedAt: now, updatedAt: now },
      });

    return { assetId, lastUsedAt: now.toISOString() };
  }

  async loadAssetSpecsBySlugs(slugs: string[]): Promise<Record<string, ResolvedAssetSpec>> {
    await this.ensureStarterAssetsSeeded();
    const unique = [...new Set(slugs.filter(Boolean))];
    if (unique.length === 0) return {};

    const rows = await this.dbHandle.db
      .select({
        slug: profileLayoutAssets.slug,
        name: profileLayoutAssets.name,
        assetType: profileLayoutAssets.assetType,
        dominantColor: profileLayoutAssets.dominantColor,
        previewSpec: profileLayoutAssets.previewSpec,
        availabilityStatus: profileLayoutAssets.availabilityStatus,
        moderationStatus: profileLayoutAssets.moderationStatus,
      })
      .from(profileLayoutAssets)
      .where(inArray(profileLayoutAssets.slug, unique));

    const map: Record<string, ResolvedAssetSpec> = {};
    for (const r of rows) {
      if (r.availabilityStatus === "active" && r.moderationStatus === "approved") {
        map[r.slug] = {
          slug: r.slug,
          name: r.name,
          assetType: r.assetType,
          dominantColor: r.dominantColor,
          previewSpec: (r.previewSpec as Record<string, unknown>) ?? {},
        };
      }
    }
    return map;
  }

  /**
   * Central Studio Asset Entitlement & Approved-Media Resolver (P4-REV-01).
   * - Verifies every referenced `assetSlug` is active, approved, and free/entitled.
   * - Verifies every referenced `mediaId` is owned by `ownerUserId`, has `upload_state = 'approved'`,
   *   and linked `moderation_items.lifecycle_state = 'approved'`.
   * - Returns resolved first-party `/v1/media/<id>/file?variant=display` URLs for sandbox embedding.
   */
  async resolveAndVerifyEntitlements(params: {
    ownerUserId: string;
    assetSlugs: string[];
    mediaIds: string[];
    strictPublish: boolean;
  }): Promise<{
    assetSpecsBySlug: Record<string, ResolvedAssetSpec>;
    resolvedMediaUrls: Record<string, string>;
    unapprovedMediaIds: string[];
    invalidAssetSlugs: string[];
  }> {
    await this.ensureStarterAssetsSeeded();
    const uniqueSlugs = [...new Set(params.assetSlugs.filter(Boolean))];
    const uniqueMediaIds = [...new Set(params.mediaIds.filter(Boolean))];

    const assetSpecsBySlug = await this.loadAssetSpecsBySlugs(uniqueSlugs);
    const invalidAssetSlugs = uniqueSlugs.filter((s) => !assetSpecsBySlug[s]);

    const resolvedMediaUrls: Record<string, string> = {};
    const unapprovedMediaIds: string[] = [];

    if (uniqueMediaIds.length > 0) {
      const rows = await this.dbHandle.db
        .select({
          id: mediaObjects.id,
          ownerUserId: mediaObjects.ownerUserId,
          uploadState: mediaObjects.uploadState,
          lifecycleState: moderationItems.lifecycleState,
        })
        .from(mediaObjects)
        .leftJoin(moderationItems, eq(mediaObjects.moderationItemId, moderationItems.id))
        .where(inArray(mediaObjects.id, uniqueMediaIds));

      const byId = new Map(rows.map((r) => [r.id, r]));
      for (const id of uniqueMediaIds) {
        const row = byId.get(id);
        const approved =
          row &&
          row.ownerUserId === params.ownerUserId &&
          row.uploadState === "approved" &&
          row.lifecycleState === "approved";
        if (approved) {
          const url = `/v1/media/${id}/file?variant=display`;
          resolvedMediaUrls[id] = url;
          resolvedMediaUrls[`ps-media://${id}`] = url;
        } else {
          unapprovedMediaIds.push(id);
        }
      }
    }

    if (params.strictPublish) {
      if (invalidAssetSlugs.length > 0) {
        throw new AuthApiError({
          statusCode: HttpStatus.BAD_REQUEST,
          code: "STUDIO_ASSET_NOT_ENTITLED",
          message: `Layout references unavailable or unauthorized starter assets: ${invalidAssetSlugs.join(", ")}`,
        });
      }
      if (unapprovedMediaIds.length > 0) {
        throw new AuthApiError({
          statusCode: HttpStatus.CONFLICT,
          code: "STUDIO_MEDIA_NOT_APPROVED",
          message:
            "All custom uploaded images must finish moderation approval before publishing your layout.",
        });
      }
    }

    return {
      assetSpecsBySlug,
      resolvedMediaUrls,
      unapprovedMediaIds,
      invalidAssetSlugs,
    };
  }

  async initiateCustomStudioMediaUpload(
    actorSession: ValidatedSessionContext,
    input: { declaredMime: string; declaredSizeBytes: number },
    now: Date = new Date(),
  ) {
    return this.mediaService.initiateUpload(
      actorSession,
      {
        declaredMime: input.declaredMime,
        declaredSizeBytes: input.declaredSizeBytes,
        visibilityScope: "public",
      },
      now,
    );
  }

  async completeCustomStudioMediaUpload(
    actorSession: ValidatedSessionContext,
    mediaId: string,
    now: Date = new Date(),
  ) {
    return this.mediaService.completeUpload(actorSession, mediaId, undefined, now);
  }

  async listUserStudioMedia(actorSession: ValidatedSessionContext) {
    const res = await this.dbHandle.pool.query<{
      id: string;
      detected_mime: string | null;
      declared_mime: string;
      original_width: number | null;
      original_height: number | null;
      upload_state: string;
      lifecycle_state: string | null;
      created_at: string;
    }>(
      `SELECT m.id, m.detected_mime, m.declared_mime, m.original_width, m.original_height,
              m.upload_state, mi.lifecycle_state, m.created_at
       FROM app.media_objects m
       LEFT JOIN app.moderation_items mi ON mi.id = m.moderation_item_id
       WHERE m.owner_user_id = $1::uuid
         AND m.upload_state IN ('uploaded_quarantine', 'approved')
       ORDER BY m.created_at DESC
       LIMIT 30`,
      [actorSession.userId],
    );

    return res.rows.map((r) => {
      const isApproved = r.upload_state === "approved" && r.lifecycle_state === "approved";
      return {
        mediaId: r.id,
        mimeType: r.detected_mime ?? r.declared_mime,
        width: r.original_width,
        height: r.original_height,
        uploadState: r.upload_state,
        moderationState: r.lifecycle_state ?? "pending_automated_assessment",
        approvedUrl: isApproved ? `/v1/media/${r.id}/file?variant=display` : null,
        thumbUrl: isApproved ? `/v1/media/${r.id}/file?variant=thumbnail` : null,
        createdAt: r.created_at,
      };
    });
  }

  async markApprovedMediaPublic(mediaIds: string[], ownerUserId: string, now: Date): Promise<void> {
    if (mediaIds.length === 0) return;
    await this.dbHandle.pool.query(
      `UPDATE app.media_objects m
       SET visibility_scope = 'public', updated_at = $3::timestamptz
       FROM app.moderation_items mi
       WHERE m.id = ANY($1::uuid[])
         AND m.owner_user_id = $2::uuid
         AND m.moderation_item_id = mi.id
         AND mi.lifecycle_state = 'approved'`,
      [mediaIds, ownerUserId, now.toISOString()],
    );
  }
}
