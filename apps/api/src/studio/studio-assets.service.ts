import { HttpStatus } from "@nestjs/common";
import {
  assetCollectionItems,
  assetCollections,
  assetVersions,
  creativeCategories,
  mediaObjects,
  moderationItems,
  profileLayoutAssets,
  seedPhase5Catalogue,
  userFavoriteAssets,
} from "@retro-social/db";
import { and, asc, desc, eq, inArray, sql, type DbHandle } from "@retro-social/db/client";
import type { ResolvedAssetSpec, S3MediaStorageClient } from "@retro-social/moderation";
import { AuthApiError } from "../auth/auth.errors.js";
import type { ValidatedSessionContext } from "../auth/session.service.js";
import { MediaQuarantineService } from "../moderation/media-quarantine.service.js";

export interface StudioAssetListQuery {
  assetType?: string;
  category?: string;
  aesthetic?: string;
  dominantColor?: string;
  collection?: string;
  q?: string;
  freeOnly?: boolean;
  favoritesOnly?: boolean;
  recentOnly?: boolean;
  sort?: "featured" | "name" | "recent";
  page?: number;
  limit?: number;
  offset?: number;
}

export interface StudioAssetView {
  id: string;
  slug: string;
  name: string;
  description: string;
  assetType: string;
  category: string;
  aesthetic: string;
  dominantColor: string;
  tags: string[];
  previewSpec: Record<string, unknown>;
  storageKey: string | null;
  thumbnailUrl: string | null;
  displayUrl: string | null;
  mimeType: string | null;
  width: number | null;
  height: number | null;
  isSeamless: boolean;
  sourceType: string;
  licenseSpdx: string;
  licenseEvidenceUrl: string | null;
  creatorAttribution: string;
  attributionText: string;
  attributionRequired: boolean;
  assetVersion: number;
  sha256Hash: string | null;
  entitlementTier: string;
  isFavorited: boolean;
  lastUsedAt: string | null;
}

/**
 * Central Asset Entitlement Contract (Phase 5 §27 / Future Phase 9 & 10 Extension Point):
 * Phase 5 ships all starter/library assets as `free` or `official` (free collection).
 * Non-free tiers (`pro_supporter`, `rare`, `achievement`, `seasonal`) fail closed server-side
 * until future entitlement tables are activated.
 */
export function isAssetTierEntitledForUser(entitlementTier: string): boolean {
  return entitlementTier === "free" || entitlementTier === "official";
}

function escapeLikePattern(raw: string): string {
  return raw.replace(/[!%_]/g, (m) => `!${m}`);
}

/**
 * Curated Retro Asset Catalogue (1,200+ Phase 5 original assets + 85 Phase 4 starters),
 * Entitlement Verifier, Approved Asset Binary Streaming & Custom Media Gateway.
 */
export class StudioAssetsService {
  private seededOnce = false;
  private achievementEntitlementChecker:
    ((userId: string, assetSlug: string) => Promise<boolean>) | null = null;
  private supporterEntitlementChecker:
    ((userId: string, entitlementTier: string, assetSlug: string) => Promise<boolean>) | null =
    null;

  setAchievementEntitlementChecker(
    fn: (userId: string, assetSlug: string) => Promise<boolean>,
  ): void {
    this.achievementEntitlementChecker = fn;
  }

  setSupporterEntitlementChecker(
    fn: (userId: string, entitlementTier: string, assetSlug: string) => Promise<boolean>,
  ): void {
    this.supporterEntitlementChecker = fn;
  }

  async isAssetEntitledForUser(
    entitlementTier: string,
    userId: string | null,
    assetSlug: string,
  ): Promise<boolean> {
    if (isAssetTierEntitledForUser(entitlementTier)) return true;
    // Phase 9 unlocks `achievement`-tier cosmetic assets when genuinely earned.
    if (entitlementTier === "achievement" && userId && this.achievementEntitlementChecker) {
      return this.achievementEntitlementChecker(userId, assetSlug);
    }
    // Phase 10 unlocks `pro_supporter` & milestone collections when backed by active entitlement grants.
    if (entitlementTier === "pro_supporter" && userId && this.supporterEntitlementChecker) {
      return this.supporterEntitlementChecker(userId, entitlementTier, assetSlug);
    }
    return false;
  }

  constructor(
    private readonly dbHandle: DbHandle,
    private readonly mediaService: MediaQuarantineService,
    private readonly storage?: S3MediaStorageClient,
  ) {}

  async ensureStarterAssetsSeeded(): Promise<void> {
    if (this.seededOnce) {
      // Fast guard in case test DB was truncated between tests
      const quick = await this.dbHandle.pool.query<{ has_cat: boolean }>(
        `SELECT EXISTS (SELECT 1 FROM app.creative_categories LIMIT 1) AS has_cat`,
      );
      if (quick.rows[0]?.has_cat) return;
    }
    const existsRes = await this.dbHandle.pool.query<{ has_cat: boolean; has_layout: boolean }>(
      `SELECT
         EXISTS (SELECT 1 FROM app.creative_categories LIMIT 1) AS has_cat,
         EXISTS (SELECT 1 FROM app.community_layouts WHERE layout_kind = 'official' LIMIT 1) AS has_layout`,
    );
    if (!existsRes.rows[0]?.has_cat || !existsRes.rows[0]?.has_layout) {
      await seedPhase5Catalogue(this.dbHandle.pool);
    }
    this.seededOnce = true;
  }

  async listCategories(scope?: "asset" | "layout" | "both") {
    await this.ensureStarterAssetsSeeded();
    const rows = await this.dbHandle.db
      .select()
      .from(creativeCategories)
      .where(eq(creativeCategories.isActive, true))
      .orderBy(asc(creativeCategories.sortOrder), asc(creativeCategories.label));

    const filtered = scope ? rows.filter((r) => r.scope === "both" || r.scope === scope) : rows;

    return {
      items: filtered.map((r) => ({
        id: r.id,
        slug: r.slug,
        label: r.label,
        scope: r.scope,
        description: r.description,
        sortOrder: r.sortOrder,
      })),
    };
  }

  async listCollections() {
    await this.ensureStarterAssetsSeeded();
    const res = await this.dbHandle.pool.query<{
      id: string;
      slug: string;
      name: string;
      description: string;
      aesthetic: string;
      is_featured: boolean;
      sort_order: number;
      asset_count: number;
    }>(
      `SELECT c.id, c.slug, c.name, c.description, c.aesthetic, c.is_featured, c.sort_order,
              COUNT(ci.asset_id)::int AS asset_count
       FROM app.asset_collections c
       LEFT JOIN app.asset_collection_items ci ON ci.collection_id = c.id
       WHERE c.is_active = true
       GROUP BY c.id
       ORDER BY c.sort_order ASC, c.name ASC`,
    );
    return {
      items: res.rows.map((r) => ({
        id: r.id,
        slug: r.slug,
        name: r.name,
        description: r.description,
        aesthetic: r.aesthetic,
        isFeatured: r.is_featured,
        assetCount: r.asset_count,
      })),
    };
  }

  async listAssets(
    actorSession: ValidatedSessionContext | null,
    query: StudioAssetListQuery = {},
  ): Promise<{
    items: StudioAssetView[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }> {
    await this.ensureStarterAssetsSeeded();

    const limit = Math.min(Math.max(1, Number(query.limit ?? 24)), 120);
    const page = Math.max(1, Number(query.page ?? 1));
    const offset =
      typeof query.offset === "number" && Number.isFinite(query.offset)
        ? Math.max(0, query.offset)
        : (page - 1) * limit;

    const conditions: string[] = [
      `a.moderation_status = 'approved'`,
      `a.availability_status = 'active'`,
    ];
    const params: unknown[] = [];
    let pIdx = 1;

    if (query.assetType) {
      conditions.push(`a.asset_type = $${pIdx++}`);
      params.push(query.assetType);
    }
    if (query.category) {
      conditions.push(`a.category = $${pIdx++}`);
      params.push(query.category);
    }
    if (query.aesthetic) {
      conditions.push(`a.aesthetic = $${pIdx++}`);
      params.push(query.aesthetic);
    }
    if (query.dominantColor) {
      conditions.push(`LOWER(a.dominant_color) = LOWER($${pIdx++})`);
      params.push(query.dominantColor.trim());
    }
    if (query.freeOnly) {
      conditions.push(`a.entitlement_tier IN ('free', 'official')`);
    }
    if (query.collection) {
      conditions.push(
        `EXISTS (
           SELECT 1 FROM app.asset_collection_items ci
           INNER JOIN app.asset_collections c ON c.id = ci.collection_id
           WHERE ci.asset_id = a.id AND c.slug = $${pIdx++} AND c.is_active = true
         )`,
      );
      params.push(query.collection);
    }
    if (query.q?.trim()) {
      const escaped = `%${escapeLikePattern(query.q.trim().toLowerCase())}%`;
      conditions.push(
        `(LOWER(a.name) LIKE $${pIdx} ESCAPE '!' OR LOWER(a.slug) LIKE $${pIdx} ESCAPE '!' OR LOWER(a.description) LIKE $${pIdx} ESCAPE '!' OR LOWER(a.aesthetic) LIKE $${pIdx} ESCAPE '!' OR LOWER(a.tags::text) LIKE $${pIdx} ESCAPE '!')`,
      );
      params.push(escaped);
      pIdx += 1;
    }

    let userJoin = "";
    if (actorSession) {
      const userParam = `$${pIdx++}`;
      params.push(actorSession.userId);
      userJoin = `LEFT JOIN app.user_favorite_assets ufa ON ufa.asset_id = a.id AND ufa.user_id = ${userParam}::uuid`;
      if (query.favoritesOnly) {
        conditions.push(`COALESCE(ufa.is_favorite, false) = true`);
      }
      if (query.recentOnly) {
        conditions.push(`ufa.last_used_at IS NOT NULL`);
      }
    } else if (query.favoritesOnly || query.recentOnly) {
      return { items: [], total: 0, page, limit, totalPages: 0 };
    }

    const whereClause = conditions.join(" AND ");
    const orderBy = query.recentOnly
      ? `ufa.last_used_at DESC NULLS LAST, a.name ASC`
      : query.sort === "name"
        ? `a.name ASC, a.slug ASC`
        : query.sort === "recent"
          ? `a.created_at DESC, a.slug ASC`
          : `a.asset_type ASC, a.slug ASC`;

    const countRes = await this.dbHandle.pool.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total
       FROM app.profile_layout_assets a
       ${userJoin}
       WHERE ${whereClause}`,
      params,
    );
    const total = countRes.rows[0]?.total ?? 0;

    const listParams = [...params, limit, offset];
    const rowsRes = await this.dbHandle.pool.query<{
      id: string;
      slug: string;
      name: string;
      description: string;
      asset_type: string;
      category: string;
      aesthetic: string;
      dominant_color: string;
      tags: string[];
      preview_spec: Record<string, unknown>;
      storage_key: string | null;
      thumbnail_storage_key: string | null;
      mime_type: string | null;
      width: number | null;
      height: number | null;
      is_seamless: boolean;
      source_type: string;
      license_spdx: string;
      license_evidence_url: string | null;
      creator_attribution: string;
      attribution_text: string;
      attribution_required: boolean;
      asset_version: number;
      sha256_hash: string | null;
      entitlement_tier: string;
      is_favorite: boolean | null;
      last_used_at: string | null;
    }>(
      `SELECT a.id, a.slug, a.name, a.description, a.asset_type, a.category, a.aesthetic,
              a.dominant_color, a.tags, a.preview_spec, a.storage_key, a.thumbnail_storage_key,
              a.mime_type, a.width, a.height, a.is_seamless, a.source_type, a.license_spdx,
              a.license_evidence_url, a.creator_attribution, a.attribution_text,
              a.attribution_required, a.asset_version, a.sha256_hash, a.entitlement_tier,
              ${actorSession ? "COALESCE(ufa.is_favorite, false)" : "false"} AS is_favorite,
              ${actorSession ? "ufa.last_used_at" : "NULL"} AS last_used_at
       FROM app.profile_layout_assets a
       ${userJoin}
       WHERE ${whereClause}
       ORDER BY ${orderBy}
       LIMIT $${pIdx++} OFFSET $${pIdx++}`,
      listParams,
    );

    const items: StudioAssetView[] = rowsRes.rows.map((r) => ({
      id: r.id,
      slug: r.slug,
      name: r.name,
      description: r.description ?? "",
      assetType: r.asset_type,
      category: r.category,
      aesthetic: r.aesthetic,
      dominantColor: r.dominant_color,
      tags: Array.isArray(r.tags) ? r.tags : [],
      previewSpec: r.preview_spec ?? {},
      storageKey: r.storage_key,
      thumbnailUrl: r.thumbnail_storage_key
        ? `/v1/studio/assets/${encodeURIComponent(r.slug)}/file?variant=thumb`
        : null,
      displayUrl: r.storage_key
        ? `/v1/studio/assets/${encodeURIComponent(r.slug)}/file?variant=display`
        : null,
      mimeType: r.mime_type,
      width: r.width,
      height: r.height,
      isSeamless: r.is_seamless,
      sourceType: r.source_type,
      licenseSpdx: r.license_spdx,
      licenseEvidenceUrl: r.license_evidence_url,
      creatorAttribution: r.creator_attribution,
      attributionText: r.attribution_text,
      attributionRequired: Boolean(r.attribution_required),
      assetVersion: r.asset_version,
      sha256Hash: r.sha256_hash,
      entitlementTier: r.entitlement_tier,
      isFavorited: Boolean(r.is_favorite),
      lastUsedAt: r.last_used_at ? new Date(r.last_used_at).toISOString() : null,
    }));

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async getAssetBySlug(slug: string, actorSession: ValidatedSessionContext | null) {
    await this.ensureStarterAssetsSeeded();
    const [row] = await this.dbHandle.db
      .select()
      .from(profileLayoutAssets)
      .where(
        and(
          eq(profileLayoutAssets.slug, slug),
          eq(profileLayoutAssets.availabilityStatus, "active"),
          eq(profileLayoutAssets.moderationStatus, "approved"),
        ),
      )
      .limit(1);

    if (!row) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "ASSET_NOT_FOUND",
        message: "Creative asset not found or unavailable.",
      });
    }

    const versions = await this.dbHandle.db
      .select({
        versionNumber: assetVersions.versionNumber,
        sha256Hash: assetVersions.sha256Hash,
        changeNotes: assetVersions.changeNotes,
        revokedAt: assetVersions.revokedAt,
        createdAt: assetVersions.createdAt,
      })
      .from(assetVersions)
      .where(eq(assetVersions.assetId, row.id))
      .orderBy(desc(assetVersions.versionNumber));

    let isFavorited = false;
    let lastUsedAt: string | null = null;
    if (actorSession) {
      const [ufa] = await this.dbHandle.db
        .select()
        .from(userFavoriteAssets)
        .where(
          and(
            eq(userFavoriteAssets.userId, actorSession.userId),
            eq(userFavoriteAssets.assetId, row.id),
          ),
        )
        .limit(1);
      isFavorited = Boolean(ufa?.isFavorite);
      lastUsedAt = ufa?.lastUsedAt?.toISOString() ?? null;
    }

    return {
      id: row.id,
      slug: row.slug,
      name: row.name,
      description: row.description,
      assetType: row.assetType,
      category: row.category,
      aesthetic: row.aesthetic,
      dominantColor: row.dominantColor,
      tags: Array.isArray(row.tags) ? row.tags : [],
      previewSpec: row.previewSpec ?? {},
      storageKey: row.storageKey,
      thumbnailUrl: row.thumbnailStorageKey
        ? `/v1/studio/assets/${encodeURIComponent(row.slug)}/file?variant=thumb`
        : null,
      displayUrl: row.storageKey
        ? `/v1/studio/assets/${encodeURIComponent(row.slug)}/file?variant=display`
        : null,
      mimeType: row.mimeType,
      width: row.width,
      height: row.height,
      isSeamless: row.isSeamless,
      sourceType: row.sourceType,
      licenseSpdx: row.licenseSpdx,
      licenseEvidenceUrl: row.licenseEvidenceUrl,
      creatorAttribution: row.creatorAttribution,
      attributionText: row.attributionText,
      attributionRequired: row.attributionRequired,
      assetVersion: row.assetVersion,
      sha256Hash: row.sha256Hash,
      entitlementTier: row.entitlementTier,
      isFavorited,
      lastUsedAt,
      versions: versions.map((v) => ({
        versionNumber: v.versionNumber,
        sha256Hash: v.sha256Hash,
        changeNotes: v.changeNotes,
        revoked: Boolean(v.revokedAt),
        createdAt: v.createdAt.toISOString(),
      })),
    };
  }

  /**
   * Streams verified approved platform catalogue asset raster bytes (`GET /v1/studio/assets/:slug/file`).
   * Enforces live `availability_status = 'active'` and `moderation_status = 'approved'` —
   * immediately returning 404 on security revocation!
   */
  async getApprovedAssetFile(
    slug: string,
    variant: "display" | "thumb" = "display",
    _session: ValidatedSessionContext | null = null,
  ): Promise<{ buffer: Buffer; mimeType: string; sizeBytes: number; sha256Hash: string | null }> {
    await this.ensureStarterAssetsSeeded();
    const [row] = await this.dbHandle.db
      .select()
      .from(profileLayoutAssets)
      .where(eq(profileLayoutAssets.slug, slug))
      .limit(1);

    if (
      !row ||
      row.availabilityStatus !== "active" ||
      row.moderationStatus !== "approved" ||
      row.revokedAt
    ) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "ASSET_UNAVAILABLE",
        message: "Creative asset is unavailable or revoked.",
      });
    }

    // P5-CLS-04: Fail closed on unentitled asset tiers (never bypass entitlement via raw file URL)
    if (!isAssetTierEntitledForUser(row.entitlementTier)) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "ASSET_ENTITLEMENT_REQUIRED",
        message: "This creative asset requires an active entitlement tier.",
      });
    }

    const objectKey =
      variant === "thumb" ? (row.thumbnailStorageKey ?? row.storageKey) : row.storageKey;
    if (!objectKey) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "ASSET_NO_RASTER_FILE",
        message: "This CSS-native asset does not have a binary raster file.",
      });
    }

    if (!this.storage) {
      throw new AuthApiError({
        statusCode: HttpStatus.SERVICE_UNAVAILABLE,
        code: "ASSET_STORAGE_UNAVAILABLE",
        message: "Asset object storage is currently unavailable.",
      });
    }

    try {
      const buffer = await this.storage.getObjectBuffer({
        bucket: "approved",
        objectKey,
        maxBytes: 2_097_152,
      });
      return {
        buffer,
        mimeType: row.mimeType || "image/webp",
        sizeBytes: buffer.byteLength,
        sha256Hash: row.sha256Hash,
      };
    } catch {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "ASSET_FILE_UNAVAILABLE",
        message: "Creative asset raster object is currently unavailable.",
      });
    }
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

  async loadAssetSpecsBySlugs(
    slugs: string[],
    ownerUserId?: string | null,
  ): Promise<Record<string, ResolvedAssetSpec>> {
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
        entitlementTier: profileLayoutAssets.entitlementTier,
        revokedAt: profileLayoutAssets.revokedAt,
      })
      .from(profileLayoutAssets)
      .where(inArray(profileLayoutAssets.slug, unique));

    const map: Record<string, ResolvedAssetSpec> = {};
    for (const r of rows) {
      if (
        r.availabilityStatus === "active" &&
        r.moderationStatus === "approved" &&
        !r.revokedAt &&
        (await this.isAssetEntitledForUser(r.entitlementTier, ownerUserId ?? null, r.slug))
      ) {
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

    const assetSpecsBySlug = await this.loadAssetSpecsBySlugs(uniqueSlugs, params.ownerUserId);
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

// Re-export unused Drizzle imports guard
void assetCollectionItems;
void assetCollections;
void sql;
