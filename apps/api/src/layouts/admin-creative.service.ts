import { createHash, randomBytes } from "node:crypto";
import { HttpStatus } from "@nestjs/common";
import type { ServerConfig } from "@retro-social/config";
import {
  communityLayoutRevisions,
  communityLayouts,
  profileLayoutAssets,
  sandboxRenderBundles,
} from "@retro-social/db";
import {
  and,
  desc,
  eq,
  recordAuditLog,
  sql,
  withTransaction,
  type DbHandle,
} from "@retro-social/db/client";
import {
  compileLayoutForSandbox,
  extractDocumentAssetRefs,
  scanLayoutForImpersonation,
  validateProfileLayoutDocument,
} from "@retro-social/moderation";
import type { ProfileLayoutDocumentV1 } from "@retro-social/shared";
import { AuthApiError } from "../auth/auth.errors.js";
import type { ValidatedSessionContext } from "../auth/session.service.js";
import { StudioAssetsService } from "../studio/studio-assets.service.js";
import { SecurityRevocationService } from "./security-revocation.service.js";

const ADMIN_PREVIEW_TTL_MS = 2 * 60 * 1000;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertUuid(id: string, code: string): void {
  if (!UUID_RE.test(id)) {
    throw new AuthApiError({
      statusCode: HttpStatus.BAD_REQUEST,
      code,
      message: "Malformed resource identifier.",
    });
  }
}

function sha256Hex(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("hex");
}

function escapeLikePattern(raw: string): string {
  return raw.replace(/[!%_]/g, (m) => `!${m}`);
}

function toJsonRecord(doc: ProfileLayoutDocumentV1): Record<string, unknown> {
  return JSON.parse(JSON.stringify(doc)) as Record<string, unknown>;
}

/**
 * Phase 5 Administration Service for Asset Library & Community Layouts Governance:
 * - Zero fabricated metrics: all KPIs are real PostgreSQL aggregations.
 * - Mandatory isolated sandbox preview tokens (`admin_layout_preview`) for staff review —
 *   staff browsers NEVER render raw untrusted user HTML inside the admin DOM.
 * - Complete lifecycle governance (approve, reject, request_changes, quarantine, retire, restore),
 *   featuring, official layout publishing, security revocations, and immutable audit logging.
 */
export class AdminCreativeService {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly config: ServerConfig,
    private readonly assetsService: StudioAssetsService,
    private readonly revocationService: SecurityRevocationService,
  ) {}

  private buildSandboxUrl(rawToken: string): string {
    const base = this.config.public.sandboxOrigin.replace(/\/+$/, "");
    return `${base}/render/${encodeURIComponent(rawToken)}`;
  }

  // ==================== ASSET LIBRARY ADMIN ====================

  async getAssetLibraryOverview() {
    await this.assetsService.ensureStarterAssetsSeeded();
    const res = await this.dbHandle.pool.query<{
      total_assets: number;
      active_assets: number;
      revoked_assets: number;
      retired_assets: number;
      pending_assets: number;
      collections_count: number;
      categories_count: number;
      revocations_count: number;
    }>(`
      SELECT
        (SELECT COUNT(*)::int FROM app.profile_layout_assets) AS total_assets,
        (SELECT COUNT(*)::int FROM app.profile_layout_assets WHERE availability_status = 'active' AND moderation_status = 'approved') AS active_assets,
        (SELECT COUNT(*)::int FROM app.profile_layout_assets WHERE availability_status = 'revoked') AS revoked_assets,
        (SELECT COUNT(*)::int FROM app.profile_layout_assets WHERE availability_status = 'retired') AS retired_assets,
        (SELECT COUNT(*)::int FROM app.profile_layout_assets WHERE moderation_status = 'pending') AS pending_assets,
        (SELECT COUNT(*)::int FROM app.asset_collections WHERE is_active = true) AS collections_count,
        (SELECT COUNT(*)::int FROM app.creative_categories WHERE is_active = true) AS categories_count,
        (SELECT COUNT(*)::int FROM app.security_revocations WHERE scope IN ('asset', 'asset_version')) AS revocations_count
    `);
    const row = res.rows[0]!;
    const byTypeRes = await this.dbHandle.pool.query<{ asset_type: string; cnt: number }>(`
      SELECT asset_type, COUNT(*)::int AS cnt
      FROM app.profile_layout_assets
      GROUP BY asset_type
      ORDER BY cnt DESC, asset_type ASC
    `);

    return {
      metrics: {
        totalAssets: row.total_assets,
        activeAssets: row.active_assets,
        revokedAssets: row.revoked_assets,
        retiredAssets: row.retired_assets,
        pendingAssets: row.pending_assets,
        collectionsCount: row.collections_count,
        categoriesCount: row.categories_count,
        revocationsCount: row.revocations_count,
      },
      byType: byTypeRes.rows.map((r) => ({ assetType: r.asset_type, count: r.cnt })),
    };
  }

  async listAdminAssets(query: {
    assetType?: string;
    availabilityStatus?: string;
    q?: string;
    page?: number;
    limit?: number;
  }) {
    await this.assetsService.ensureStarterAssetsSeeded();
    const limit = Math.min(Math.max(1, Number(query.limit ?? 30)), 100);
    const page = Math.max(1, Number(query.page ?? 1));
    const offset = (page - 1) * limit;

    const conditions: string[] = [];
    const params: unknown[] = [];
    let pIdx = 1;

    if (query.assetType) {
      conditions.push(`asset_type = $${pIdx++}`);
      params.push(query.assetType);
    }
    if (query.availabilityStatus) {
      conditions.push(`availability_status = $${pIdx++}`);
      params.push(query.availabilityStatus);
    }
    if (query.q?.trim()) {
      const escaped = `%${escapeLikePattern(query.q.trim().toLowerCase())}%`;
      conditions.push(
        `(LOWER(name) LIKE $${pIdx} ESCAPE '!' OR LOWER(slug) LIKE $${pIdx} ESCAPE '!' OR LOWER(aesthetic) LIKE $${pIdx} ESCAPE '!')`,
      );
      params.push(escaped);
      pIdx += 1;
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const countRes = await this.dbHandle.pool.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM app.profile_layout_assets ${where}`,
      params,
    );
    const total = countRes.rows[0]?.total ?? 0;

    const rowsRes = await this.dbHandle.pool.query<{
      id: string;
      slug: string;
      name: string;
      asset_type: string;
      category: string;
      aesthetic: string;
      dominant_color: string;
      source_type: string;
      license_spdx: string;
      creator_attribution: string;
      entitlement_tier: string;
      moderation_status: string;
      availability_status: string;
      revocation_reason: string | null;
      revoked_at: string | null;
      asset_version: number;
      sha256_hash: string | null;
      updated_at: string;
    }>(
      `SELECT id, slug, name, asset_type, category, aesthetic, dominant_color, source_type,
              license_spdx, creator_attribution, entitlement_tier, moderation_status,
              availability_status, revocation_reason, revoked_at, asset_version, sha256_hash, updated_at
       FROM app.profile_layout_assets
       ${where}
       ORDER BY updated_at DESC, slug ASC
       LIMIT $${pIdx++} OFFSET $${pIdx++}`,
      [...params, limit, offset],
    );

    return {
      items: rowsRes.rows.map((r) => ({
        id: r.id,
        slug: r.slug,
        name: r.name,
        assetType: r.asset_type,
        category: r.category,
        aesthetic: r.aesthetic,
        dominantColor: r.dominant_color,
        sourceType: r.source_type,
        licenseSpdx: r.license_spdx,
        creatorAttribution: r.creator_attribution,
        entitlementTier: r.entitlement_tier,
        moderationStatus: r.moderation_status,
        availabilityStatus: r.availability_status,
        revocationReason: r.revocation_reason,
        revokedAt: r.revoked_at ? new Date(r.revoked_at).toISOString() : null,
        assetVersion: r.asset_version,
        sha256Hash: r.sha256_hash,
        updatedAt: new Date(r.updated_at).toISOString(),
      })),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async updateAdminAsset(
    actorSession: ValidatedSessionContext,
    assetId: string,
    input: {
      name?: string;
      category?: string;
      aesthetic?: string;
      availabilityStatus?: "active" | "retired";
      tags?: string[];
    },
    requestId?: string,
    now: Date = new Date(),
  ) {
    assertUuid(assetId, "INVALID_ASSET_ID");
    const [existing] = await this.dbHandle.db
      .select()
      .from(profileLayoutAssets)
      .where(eq(profileLayoutAssets.id, assetId))
      .limit(1);

    if (!existing) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "ASSET_NOT_FOUND",
        message: "Creative asset not found.",
      });
    }

    const updated = await withTransaction(this.dbHandle.db, async (tx) => {
      const [row] = await tx
        .update(profileLayoutAssets)
        .set({
          name: input.name ? input.name.trim().slice(0, 120) : existing.name,
          category: input.category ? input.category.trim().slice(0, 64) : existing.category,
          aesthetic: input.aesthetic ? input.aesthetic.trim().slice(0, 64) : existing.aesthetic,
          availabilityStatus: input.availabilityStatus ?? existing.availabilityStatus,
          tags: input.tags ? input.tags.slice(0, 12) : existing.tags,
          updatedAt: now,
        })
        .where(eq(profileLayoutAssets.id, assetId))
        .returning();

      await recordAuditLog(tx, {
        actorUserId: actorSession.userId,
        category: "admin.asset.updated",
        outcome: "success",
        requestId,
        sourceContext: "api:admin:assets:update",
        meta: { assetId, slug: existing.slug, changes: input },
      });
      return row!;
    });

    return { id: updated.id, slug: updated.slug, availabilityStatus: updated.availabilityStatus };
  }

  async revokeAdminAsset(
    actorSession: ValidatedSessionContext,
    assetId: string,
    reason: string,
    requestId?: string,
  ) {
    return this.revocationService.revokeAsset(actorSession, assetId, reason, requestId);
  }

  // ==================== COMMUNITY LAYOUTS ADMIN ====================

  async getLayoutsAdminOverview() {
    await this.assetsService.ensureStarterAssetsSeeded();
    const res = await this.dbHandle.pool.query<{
      total_layouts: number;
      published_layouts: number;
      official_layouts: number;
      pending_human_review: number;
      featured_layouts: number;
      quarantined_or_removed: number;
      total_qualified_applies: number;
      total_favorites: number;
    }>(`
      SELECT
        COUNT(*)::int AS total_layouts,
        COUNT(*) FILTER (WHERE status = 'published')::int AS published_layouts,
        COUNT(*) FILTER (WHERE layout_kind = 'official' AND status = 'published')::int AS official_layouts,
        COUNT(*) FILTER (WHERE status = 'pending_human_review')::int AS pending_human_review,
        COUNT(*) FILTER (WHERE is_featured = true AND status = 'published')::int AS featured_layouts,
        COUNT(*) FILTER (WHERE status IN ('quarantined', 'removed'))::int AS quarantined_or_removed,
        COALESCE(SUM(qualified_apply_count), 0)::int AS total_qualified_applies,
        COALESCE(SUM(favorites_count), 0)::int AS total_favorites
      FROM app.community_layouts
    `);
    const r = res.rows[0]!;
    return {
      metrics: {
        totalLayouts: r.total_layouts,
        publishedLayouts: r.published_layouts,
        officialLayouts: r.official_layouts,
        pendingHumanReview: r.pending_human_review,
        featuredLayouts: r.featured_layouts,
        quarantinedOrRemoved: r.quarantined_or_removed,
        totalQualifiedApplies: r.total_qualified_applies,
        totalFavorites: r.total_favorites,
      },
    };
  }

  async listAdminLayouts(query: {
    status?: string;
    layoutKind?: string;
    q?: string;
    page?: number;
    limit?: number;
  }) {
    await this.assetsService.ensureStarterAssetsSeeded();
    const limit = Math.min(Math.max(1, Number(query.limit ?? 25)), 100);
    const page = Math.max(1, Number(query.page ?? 1));
    const offset = (page - 1) * limit;

    const conditions: string[] = [];
    const params: unknown[] = [];
    let pIdx = 1;

    if (query.status) {
      conditions.push(`l.status = $${pIdx++}`);
      params.push(query.status);
    }
    if (query.layoutKind) {
      conditions.push(`l.layout_kind = $${pIdx++}`);
      params.push(query.layoutKind);
    }
    if (query.q?.trim()) {
      const escaped = `%${escapeLikePattern(query.q.trim().toLowerCase())}%`;
      conditions.push(
        `(LOWER(l.title) LIKE $${pIdx} ESCAPE '!' OR LOWER(l.slug) LIKE $${pIdx} ESCAPE '!' OR LOWER(COALESCE(u.username, 'official')) LIKE $${pIdx} ESCAPE '!')`,
      );
      params.push(escaped);
      pIdx += 1;
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const countRes = await this.dbHandle.pool.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total
       FROM app.community_layouts l
       LEFT JOIN app.users u ON u.id = l.creator_user_id
       ${where}`,
      params,
    );
    const total = countRes.rows[0]?.total ?? 0;

    const rowsRes = await this.dbHandle.pool.query<{
      id: string;
      slug: string;
      title: string;
      description: string;
      layout_kind: string;
      category: string;
      aesthetic: string;
      status: string;
      is_featured: boolean;
      favorites_count: number;
      qualified_apply_count: number;
      popularity_score: number;
      published_at: string | null;
      updated_at: string;
      author_username: string | null;
      latest_revision_id: string | null;
      latest_revision_number: number | null;
      latest_revision_status: string | null;
      latest_policy_version: string | null;
    }>(
      `SELECT l.id, l.slug, l.title, l.description, l.layout_kind, l.category, l.aesthetic,
              l.status, l.is_featured, l.favorites_count, l.qualified_apply_count,
              l.popularity_score, l.published_at, l.updated_at,
              u.username AS author_username,
              rev.id AS latest_revision_id,
              rev.revision_number AS latest_revision_number,
              rev.status AS latest_revision_status,
              rev.security_policy_version AS latest_policy_version
       FROM app.community_layouts l
       LEFT JOIN app.users u ON u.id = l.creator_user_id
       LEFT JOIN LATERAL (
         SELECT id, revision_number, status, security_policy_version
         FROM app.community_layout_revisions
         WHERE layout_id = l.id
         ORDER BY revision_number DESC
         LIMIT 1
       ) rev ON true
       ${where}
       ORDER BY
         CASE WHEN l.status = 'pending_human_review' THEN 0 ELSE 1 END ASC,
         l.updated_at DESC
       LIMIT $${pIdx++} OFFSET $${pIdx++}`,
      [...params, limit, offset],
    );

    return {
      items: rowsRes.rows.map((r) => ({
        id: r.id,
        slug: r.slug,
        title: r.title,
        description: r.description,
        layoutKind: r.layout_kind,
        categorySlug: r.category,
        aesthetic: r.aesthetic,
        status: r.status,
        isFeatured: r.is_featured,
        favoritesCount: r.favorites_count,
        qualifiedApplyCount: r.qualified_apply_count,
        popularityScore: r.popularity_score,
        publishedAt: r.published_at ? new Date(r.published_at).toISOString() : null,
        updatedAt: new Date(r.updated_at).toISOString(),
        authorUsername: r.author_username ?? "official",
        latestRevisionId: r.latest_revision_id,
        latestRevisionNumber: r.latest_revision_number ?? 1,
        latestRevisionStatus: r.latest_revision_status,
        latestPolicyVersion: r.latest_policy_version,
      })),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async getAdminLayoutDetail(layoutId: string) {
    assertUuid(layoutId, "INVALID_LAYOUT_ID");
    const [layout] = await this.dbHandle.db
      .select()
      .from(communityLayouts)
      .where(eq(communityLayouts.id, layoutId))
      .limit(1);

    if (!layout) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "COMMUNITY_LAYOUT_NOT_FOUND",
        message: "Community layout not found.",
      });
    }

    const revisions = await this.dbHandle.db
      .select()
      .from(communityLayoutRevisions)
      .where(eq(communityLayoutRevisions.layoutId, layoutId))
      .orderBy(desc(communityLayoutRevisions.revisionNumber));

    const affectedProfilesCount =
      await this.revocationService.countAffectedProfilesForLayout(layoutId);

    return {
      layout,
      affectedProfilesCount,
      revisions: revisions.map((r) => ({
        id: r.id,
        revisionNumber: r.revisionNumber,
        changeSummary: r.changeSummary,
        status: r.status,
        securityPolicyVersion: r.securityPolicyVersion,
        sourceSha256: r.payloadSha256,
        sanitizedHtml: r.sanitizedHtml,
        sanitizedCss: r.sanitizedCss,
        assetRefs: Array.isArray(r.requiredAssetSlugs) ? r.requiredAssetSlugs : [],
        reviewNotes: r.reviewerNotes,
        reviewedByUserId: r.reviewerUserId,
        reviewedAt: r.reviewedAt?.toISOString() ?? null,
        createdAt: r.createdAt.toISOString(),
      })),
    };
  }

  /**
   * Mints a short-TTL isolated staff preview bundle (`sourceKind: "admin_layout_preview"`) bound to
   * the reviewer's MFA-verified session so staff NEVER render untrusted layout HTML inside the admin DOM.
   */
  async createAdminLayoutPreview(
    actorSession: ValidatedSessionContext,
    layoutId: string,
    revisionId?: string,
    now: Date = new Date(),
  ) {
    assertUuid(layoutId, "INVALID_LAYOUT_ID");
    if (revisionId) assertUuid(revisionId, "INVALID_REVISION_ID");
    const [layout] = await this.dbHandle.db
      .select()
      .from(communityLayouts)
      .where(eq(communityLayouts.id, layoutId))
      .limit(1);

    if (!layout) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "COMMUNITY_LAYOUT_NOT_FOUND",
        message: "Community layout not found.",
      });
    }

    const [rev] = revisionId
      ? await this.dbHandle.db
          .select()
          .from(communityLayoutRevisions)
          .where(
            and(
              eq(communityLayoutRevisions.id, revisionId),
              eq(communityLayoutRevisions.layoutId, layoutId),
            ),
          )
          .limit(1)
      : await this.dbHandle.db
          .select()
          .from(communityLayoutRevisions)
          .where(eq(communityLayoutRevisions.layoutId, layoutId))
          .orderBy(desc(communityLayoutRevisions.revisionNumber))
          .limit(1);

    if (!rev) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "COMMUNITY_LAYOUT_REVISION_NOT_FOUND",
        message: "No revision found for this layout.",
      });
    }

    const rawToken = randomBytes(32).toString("base64url");
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(now.getTime() + ADMIN_PREVIEW_TTL_MS);

    await this.dbHandle.db.insert(sandboxRenderBundles).values({
      tokenHash,
      targetUserId: null,
      viewerUserId: actorSession.userId,
      ownerSessionId: actorSession.sessionId,
      sourceKind: "admin_layout_preview",
      communityLayoutId: layout.id,
      communityLayoutRevisionId: rev.id,
      sanitizedHtml: rev.sanitizedHtml,
      sanitizedCss: rev.sanitizedCss,
      resolvedAssetUrlsJson: {},
      assetRefsJson: [],
      securityPolicyVersion: rev.securityPolicyVersion,
      expiresAt,
      createdAt: now,
    });

    return {
      sandboxRenderUrl: this.buildSandboxUrl(rawToken),
      expiresAt: expiresAt.toISOString(),
      revisionId: rev.id,
      revisionNumber: rev.revisionNumber,
      securityPolicyVersion: rev.securityPolicyVersion,
    };
  }

  /**
   * Executes a human moderation review decision on a Community Layout submission.
   * Only explicit human approval transitions a community layout to `published`!
   */
  async decideCommunityLayout(
    actorSession: ValidatedSessionContext,
    layoutId: string,
    input: {
      decision: "approve" | "reject" | "request_changes" | "quarantine" | "retire" | "restore";
      revisionId?: string;
      notes: string;
    },
    requestId?: string,
    now: Date = new Date(),
  ) {
    assertUuid(layoutId, "INVALID_LAYOUT_ID");
    if (input.revisionId) assertUuid(input.revisionId, "INVALID_REVISION_ID");
    const notes = input.notes.trim();
    if (notes.length < 5) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "REVIEW_NOTES_REQUIRED",
        message: "Review notes (minimum 5 characters) are required for every moderation decision.",
      });
    }

    return withTransaction(this.dbHandle.db, async (tx) => {
      const [layout] = await tx
        .select()
        .from(communityLayouts)
        .where(eq(communityLayouts.id, layoutId))
        .limit(1);

      if (!layout) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "COMMUNITY_LAYOUT_NOT_FOUND",
          message: "Community layout not found.",
        });
      }

      const [rev] = input.revisionId
        ? await tx
            .select()
            .from(communityLayoutRevisions)
            .where(
              and(
                eq(communityLayoutRevisions.id, input.revisionId),
                eq(communityLayoutRevisions.layoutId, layoutId),
              ),
            )
            .limit(1)
        : await tx
            .select()
            .from(communityLayoutRevisions)
            .where(eq(communityLayoutRevisions.layoutId, layoutId))
            .orderBy(desc(communityLayoutRevisions.revisionNumber))
            .limit(1);

      if (!rev) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "COMMUNITY_LAYOUT_REVISION_NOT_FOUND",
          message: "Layout revision not found.",
        });
      }

      if (input.decision === "approve" || input.decision === "restore") {
        await tx
          .update(communityLayoutRevisions)
          .set({
            status: "published",
            reviewerUserId: actorSession.userId,
            reviewedAt: now,
            publishedAt: now,
            reviewerNotes: notes,
            updatedAt: now,
          })
          .where(eq(communityLayoutRevisions.id, rev.id));

        await tx
          .update(communityLayouts)
          .set({
            status: "published",
            publishedRevisionId: rev.id,
            publishedRevisionNumber: rev.revisionNumber,
            publishedAt: layout.publishedAt ?? now,
            revokedAt: null,
            revocationReason: null,
            updatedAt: now,
          })
          .where(eq(communityLayouts.id, layoutId));
      } else if (input.decision === "reject") {
        await tx
          .update(communityLayoutRevisions)
          .set({
            status: "rejected",
            reviewerUserId: actorSession.userId,
            reviewedAt: now,
            reviewerNotes: notes,
            updatedAt: now,
          })
          .where(eq(communityLayoutRevisions.id, rev.id));

        if (!layout.publishedRevisionId) {
          await tx
            .update(communityLayouts)
            .set({ status: "rejected", updatedAt: now })
            .where(eq(communityLayouts.id, layoutId));
        }
      } else if (input.decision === "request_changes") {
        await tx
          .update(communityLayoutRevisions)
          .set({
            status: "draft",
            reviewerUserId: actorSession.userId,
            reviewedAt: now,
            reviewerNotes: notes,
            updatedAt: now,
          })
          .where(eq(communityLayoutRevisions.id, rev.id));

        if (!layout.publishedRevisionId) {
          await tx
            .update(communityLayouts)
            .set({ status: "draft", updatedAt: now })
            .where(eq(communityLayouts.id, layoutId));
        }
      } else if (input.decision === "quarantine") {
        await tx
          .update(communityLayoutRevisions)
          .set({
            status: "quarantined",
            reviewerUserId: actorSession.userId,
            reviewedAt: now,
            reviewerNotes: notes,
            updatedAt: now,
          })
          .where(eq(communityLayoutRevisions.id, rev.id));

        await tx
          .update(communityLayouts)
          .set({
            status: "quarantined",
            isFeatured: false,
            featuredAt: null,
            featuredByUserId: null,
            updatedAt: now,
          })
          .where(eq(communityLayouts.id, layoutId));

        await tx.execute(sql`
          UPDATE app.sandbox_render_bundles
          SET revoked_at = ${now.toISOString()}::timestamptz
          WHERE community_layout_id = ${layoutId}::uuid AND revoked_at IS NULL
        `);
      } else if (input.decision === "retire") {
        await tx
          .update(communityLayouts)
          .set({
            status: "retired",
            isFeatured: false,
            featuredAt: null,
            featuredByUserId: null,
            updatedAt: now,
          })
          .where(eq(communityLayouts.id, layoutId));
      }

      await recordAuditLog(tx, {
        actorUserId: actorSession.userId,
        targetUserId: layout.creatorUserId ?? undefined,
        category: `admin.community_layout.${input.decision}`,
        outcome: "success",
        requestId,
        sourceContext: "api:admin:layouts:decision",
        meta: {
          layoutId,
          slug: layout.slug,
          revisionId: rev.id,
          decision: input.decision,
          notes,
        },
      });

      const [updatedLayout] = await tx
        .select({
          status: communityLayouts.status,
          publishedRevisionId: communityLayouts.publishedRevisionId,
        })
        .from(communityLayouts)
        .where(eq(communityLayouts.id, layoutId))
        .limit(1);

      return {
        layoutId,
        slug: layout.slug,
        status: updatedLayout!.status,
        publishedRevisionId: updatedLayout!.publishedRevisionId,
        decision: input.decision,
      };
    });
  }

  async setFeatured(
    actorSession: ValidatedSessionContext,
    layoutId: string,
    input: { isFeatured: boolean },
    requestId?: string,
    now: Date = new Date(),
  ) {
    assertUuid(layoutId, "INVALID_LAYOUT_ID");
    const [layout] = await this.dbHandle.db
      .select()
      .from(communityLayouts)
      .where(eq(communityLayouts.id, layoutId))
      .limit(1);

    if (!layout) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "COMMUNITY_LAYOUT_NOT_FOUND",
        message: "Community layout not found.",
      });
    }
    if (input.isFeatured && layout.status !== "published") {
      throw new AuthApiError({
        statusCode: HttpStatus.CONFLICT,
        code: "CANNOT_FEATURE_UNPUBLISHED",
        message: "Only published community layouts can be featured.",
      });
    }

    await withTransaction(this.dbHandle.db, async (tx) => {
      await tx
        .update(communityLayouts)
        .set({
          isFeatured: input.isFeatured,
          featuredAt: input.isFeatured ? now : null,
          featuredByUserId: input.isFeatured ? actorSession.userId : null,
          updatedAt: now,
        })
        .where(eq(communityLayouts.id, layoutId));

      await recordAuditLog(tx, {
        actorUserId: actorSession.userId,
        category: input.isFeatured
          ? "admin.community_layout.featured"
          : "admin.community_layout.unfeatured",
        outcome: "success",
        requestId,
        sourceContext: "api:admin:layouts:feature",
        meta: { layoutId, slug: layout.slug, isFeatured: input.isFeatured },
      });
    });

    return { layoutId, isFeatured: input.isFeatured };
  }

  async revokeAdminLayout(
    actorSession: ValidatedSessionContext,
    layoutId: string,
    reason: string,
    requestId?: string,
  ) {
    return this.revocationService.revokeCommunityLayout(actorSession, layoutId, reason, requestId);
  }

  /**
   * Publishes a new Official Platform Starter Layout (`layouts.official.publish` permission required).
   */
  async publishOfficialLayout(
    actorSession: ValidatedSessionContext,
    input: {
      slug: string;
      title: string;
      description: string;
      categorySlug: string;
      aesthetic: string;
      tags?: string[];
      document: unknown;
      isFeatured?: boolean;
    },
    requestId?: string,
    now: Date = new Date(),
  ) {
    const doc = validateProfileLayoutDocument(input.document);
    const refs = extractDocumentAssetRefs(doc);
    const assetSpecsBySlug = await this.assetsService.loadAssetSpecsBySlugs(refs.assetSlugs);

    const compiled = compileLayoutForSandbox(doc, {
      assetSpecsBySlug,
      resolvedMediaUrls: {},
      allowPlaceholders: false,
    });
    if (compiled.rejected) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "OFFICIAL_LAYOUT_UNSAFE",
        message: "Official layout failed security policy compilation.",
      });
    }

    const impersonation = scanLayoutForImpersonation({
      title: input.title,
      description: input.description,
      html: compiled.generatedHtml,
      css: compiled.generatedCss,
    });
    if (!impersonation.passed) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "OFFICIAL_LAYOUT_IMPERSONATION_BLOCKED",
        message: impersonation.findings[0]?.message ?? "Impersonation pattern blocked.",
      });
    }

    const payloadSha256 = sha256Hex(
      `${compiled.securityPolicyVersion}\n${compiled.sanitizedHtml}\n${compiled.sanitizedCss}`,
    );

    const created = await withTransaction(this.dbHandle.db, async (tx) => {
      const [layout] = await tx
        .insert(communityLayouts)
        .values({
          slug: input.slug
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9-]+/g, "-"),
          title: input.title.trim().slice(0, 80),
          description: input.description.trim().slice(0, 500),
          creatorUserId: null,
          layoutKind: "official",
          category: input.categorySlug.trim().slice(0, 48),
          aesthetic: input.aesthetic.trim().slice(0, 48),
          tags: (input.tags ?? []).slice(0, 8),
          status: "published",
          publishedRevisionNumber: 1,
          latestRevisionNumber: 1,
          isFeatured: Boolean(input.isFeatured),
          featuredAt: input.isFeatured ? now : null,
          featuredByUserId: input.isFeatured ? actorSession.userId : null,
          publishedAt: now,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      const [rev] = await tx
        .insert(communityLayoutRevisions)
        .values({
          layoutId: layout!.id,
          revisionNumber: 1,
          changeSummary: "Official platform layout publication",
          canonicalDocumentJson: toJsonRecord(compiled.document),
          templateHtmlSource: compiled.generatedHtml,
          templateCssSource: compiled.generatedCss,
          sanitizedHtml: compiled.sanitizedHtml,
          sanitizedCss: compiled.sanitizedCss,
          requiredAssetSlugs: refs.assetSlugs,
          requiredFontSlugs: [],
          payloadSha256,
          diagnosticsJson: compiled.diagnostics,
          securityPolicyVersion: compiled.securityPolicyVersion,
          status: "published",
          reviewerUserId: actorSession.userId,
          reviewedAt: now,
          publishedAt: now,
          reviewerNotes: "Published by authorized staff as official layout.",
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      await tx
        .update(communityLayouts)
        .set({ publishedRevisionId: rev!.id, updatedAt: now })
        .where(eq(communityLayouts.id, layout!.id));

      await recordAuditLog(tx, {
        actorUserId: actorSession.userId,
        category: "admin.official_layout.published",
        outcome: "success",
        requestId,
        sourceContext: "api:admin:layouts:official_publish",
        meta: { layoutId: layout!.id, slug: layout!.slug, revisionId: rev!.id },
      });

      return { layout: layout!, revision: rev! };
    });

    return {
      layoutId: created.layout.id,
      slug: created.layout.slug,
      revisionId: created.revision.id,
      status: "published",
    };
  }
}
