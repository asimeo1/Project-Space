import { createHash, randomBytes } from "node:crypto";
import { HttpStatus } from "@nestjs/common";
import type { ServerConfig } from "@retro-social/config";
import {
  communityLayoutApplications,
  communityLayoutFavorites,
  communityLayoutRevisions,
  communityLayouts,
  moderationCases,
  profileLayoutDrafts,
  profileLayoutRevisions,
  profileLayouts,
  sandboxRenderBundles,
  userAgeState,
  users,
  type CommunityLayoutRevisionStatus,
  type CommunityLayoutStatus,
} from "@retro-social/db";
import {
  and,
  eq,
  recordAuditLog,
  sql,
  withTransaction,
  type DbHandle,
} from "@retro-social/db/client";
import {
  compileLayoutForSandbox,
  extractDocumentAssetRefs,
  mergeCommunityLayoutIntoUserDraft,
  redactLayoutForCommunitySubmission,
  scanLayoutForImpersonation,
  validateProfileLayoutDocument,
} from "@retro-social/moderation";
import {
  createDefaultProfileLayoutDocument,
  type ProfileLayoutDocumentV1,
} from "@retro-social/shared";
import { AuthApiError } from "../auth/auth.errors.js";
import { enqueueProgressionEventSafe } from "../progression/progression-hooks.js";
import type { ValidatedSessionContext } from "../auth/session.service.js";
import { ModerationGatewayService } from "../moderation/moderation-gateway.service.js";
import { AccountEnforcementService } from "../safety/account-enforcement.service.js";
import { ModerationCaseService } from "../safety/moderation-case.service.js";
import { StudioAssetsService } from "../studio/studio-assets.service.js";
import { applyStudioLayoutModerationOutcomeInTx } from "../studio/studio-promotion.js";

const COMMUNITY_PREVIEW_TTL_MS = 3 * 60 * 1000;
const SUBMISSION_DAILY_LIMIT = 10;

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

function slugifyTitle(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  const suffix = randomBytes(3).toString("hex");
  return `${base || "layout"}-${suffix}`;
}

function toJsonRecord(doc: ProfileLayoutDocumentV1): Record<string, unknown> {
  return JSON.parse(JSON.stringify(doc)) as Record<string, unknown>;
}

export interface CommunityLayoutListQuery {
  tab?: "featured" | "popular" | "newest" | "official" | "favorites";
  category?: string;
  aesthetic?: string;
  q?: string;
  page?: number;
  limit?: number;
}

export interface SubmitCommunityLayoutInput {
  title: string;
  description: string;
  categorySlug: string;
  aesthetic: string;
  tags?: string[];
  document?: unknown;
  changeSummary?: string;
  fromActiveDraft?: boolean;
}

/**
 * Phase 5 Community Layouts Library Service:
 * - Public & authenticated discovery (`featured`, `popular`, `newest`, `official`, `favorites`)
 *   enforcing active author standing and mutual-block invisibility.
 * - Synthetic demo sandbox preview token minting (`sourceKind: "community_layout_preview"`).
 * - Approved reusable View Source endpoint (`GET /v1/layouts/:slug/source`).
 * - One-Click Apply with automatic backup snapshot, non-destructive user-content merge,
 *   provenance (`derived_from_layout_id`), and deduplicated popularity metrics (excluding self-applies).
 * - Creator Submission Workflow: restrictive minor/unverified-age block, personal-data redaction,
 *   AST sanitization, impersonation scanner, duplicate prohibited hash rejection, and mandatory
 *   human moderation review (NEVER auto-publishes!).
 */
export class CommunityLayoutsService {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly config: ServerConfig,
    private readonly assetsService: StudioAssetsService,
    private readonly moderationGateway: ModerationGatewayService,
    private readonly moderationCases: ModerationCaseService,
    private readonly enforcementService?: AccountEnforcementService,
  ) {}

  private buildSandboxUrl(rawToken: string): string {
    const base = this.config.public.sandboxOrigin.replace(/\/+$/, "");
    return `${base}/render/${encodeURIComponent(rawToken)}`;
  }

  private resolveAbsoluteMediaUrls(urls: Record<string, string>): Record<string, string> {
    const apiPort = process.env.API_PORT ?? "4000";
    const apiOrigin =
      process.env.API_PUBLIC_ORIGIN?.trim().replace(/\/+$/, "") || `http://127.0.0.1:${apiPort}`;
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(urls)) {
      out[k] = v.startsWith("/") ? `${apiOrigin}${v}` : v;
    }
    return out;
  }

  async listLayouts(
    actorSession: ValidatedSessionContext | null,
    query: CommunityLayoutListQuery = {},
  ) {
    await this.assetsService.ensureStarterAssetsSeeded();

    const tab = query.tab ?? "featured";
    const limit = Math.min(Math.max(1, Number(query.limit ?? 18)), 48);
    const page = Math.max(1, Number(query.page ?? 1));
    const offset = (page - 1) * limit;

    if (tab === "favorites" && !actorSession) {
      return { items: [], total: 0, page, limit, totalPages: 0 };
    }

    const conditions: string[] = [
      `l.status = 'published'`,
      `(l.creator_user_id IS NULL OR u.account_status = 'active')`,
    ];
    const params: unknown[] = [];
    let pIdx = 1;

    if (tab === "official") {
      conditions.push(`l.layout_kind = 'official'`);
    } else if (tab === "featured") {
      conditions.push(`(l.is_featured = true OR l.layout_kind = 'official')`);
    }

    if (query.category?.trim()) {
      conditions.push(`l.category = $${pIdx++}`);
      params.push(query.category.trim());
    }
    if (query.aesthetic?.trim()) {
      conditions.push(`l.aesthetic = $${pIdx++}`);
      params.push(query.aesthetic.trim());
    }
    if (query.q?.trim()) {
      const escaped = `%${escapeLikePattern(query.q.trim().toLowerCase())}%`;
      conditions.push(
        `(LOWER(l.title) LIKE $${pIdx} ESCAPE '!' OR LOWER(l.description) LIKE $${pIdx} ESCAPE '!' OR LOWER(l.aesthetic) LIKE $${pIdx} ESCAPE '!' OR LOWER(l.tags::text) LIKE $${pIdx} ESCAPE '!')`,
      );
      params.push(escaped);
      pIdx += 1;
    }

    let favJoin = "";
    if (actorSession) {
      const viewerParam = `$${pIdx++}`;
      params.push(actorSession.userId);
      // Mutual block invisibility: hide layouts authored by anyone mutually blocked with viewer
      conditions.push(`(
        l.creator_user_id IS NULL OR NOT EXISTS (
          SELECT 1 FROM app.user_blocks b
          WHERE (b.blocker_user_id = ${viewerParam}::uuid AND b.blocked_user_id = l.creator_user_id)
             OR (b.blocker_user_id = l.creator_user_id AND b.blocked_user_id = ${viewerParam}::uuid)
        )
      )`);
      favJoin = `LEFT JOIN app.community_layout_favorites f ON f.layout_id = l.id AND f.user_id = ${viewerParam}::uuid`;
      if (tab === "favorites") {
        conditions.push(`f.layout_id IS NOT NULL`);
      }
    }

    const whereClause = conditions.join(" AND ");
    const orderBy =
      tab === "popular"
        ? `l.popularity_score DESC, l.qualified_apply_count DESC, l.favorites_count DESC, l.published_at DESC`
        : tab === "newest"
          ? `l.published_at DESC NULLS LAST, l.created_at DESC`
          : tab === "official"
            ? `l.is_featured DESC, l.title ASC`
            : tab === "favorites"
              ? `f.created_at DESC`
              : `l.is_featured DESC, l.featured_at DESC NULLS LAST, l.popularity_score DESC, l.published_at DESC`;

    const countRes = await this.dbHandle.pool.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total
       FROM app.community_layouts l
       LEFT JOIN app.users u ON u.id = l.creator_user_id
       ${favJoin}
       WHERE ${whereClause}`,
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
      tags: string[];
      is_featured: boolean;
      favorites_count: number;
      qualified_apply_count: number;
      popularity_score: number;
      published_at: string | null;
      author_username: string | null;
      author_display_name: string | null;
      published_revision_number: number | null;
      theme_json: Record<string, unknown> | null;
      is_favorited: boolean;
    }>(
      `SELECT l.id, l.slug, l.title, l.description, l.layout_kind, l.category, l.aesthetic,
              l.tags, l.is_featured, l.favorites_count, l.qualified_apply_count,
              l.popularity_score, l.published_at,
              u.username AS author_username,
              u.display_name AS author_display_name,
              rev.revision_number AS published_revision_number,
              rev.canonical_document_json->'theme' AS theme_json,
              ${actorSession ? "(f.layout_id IS NOT NULL)" : "false"} AS is_favorited
       FROM app.community_layouts l
       LEFT JOIN app.users u ON u.id = l.creator_user_id
       LEFT JOIN app.community_layout_revisions rev ON rev.id = l.published_revision_id
       ${favJoin}
       WHERE ${whereClause}
       ORDER BY ${orderBy}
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
        tags: Array.isArray(r.tags) ? r.tags : [],
        isFeatured: r.is_featured,
        favoritesCount: r.favorites_count,
        qualifiedApplyCount: r.qualified_apply_count,
        popularityScore: r.popularity_score,
        publishedAt: r.published_at ? new Date(r.published_at).toISOString() : null,
        author: r.author_username
          ? { username: r.author_username, displayName: r.author_display_name ?? r.author_username }
          : { username: "official", displayName: "Project Space Official" },
        publishedRevisionNumber: r.published_revision_number ?? 1,
        previewTheme: r.theme_json ?? null,
        isFavorited: Boolean(r.is_favorited),
      })),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  private async loadVisiblePublishedLayoutBySlug(slug: string, viewerUserId: string | null) {
    await this.assetsService.ensureStarterAssetsSeeded();
    const res = await this.dbHandle.pool.query<{
      id: string;
      slug: string;
      title: string;
      description: string;
      layout_kind: string;
      status: string;
      category: string;
      aesthetic: string;
      tags: string[];
      is_featured: boolean;
      favorites_count: number;
      qualified_apply_count: number;
      popularity_score: number;
      published_at: string | null;
      creator_user_id: string | null;
      author_status: string | null;
      author_username: string | null;
      author_display_name: string | null;
      published_revision_id: string | null;
    }>(
      `SELECT l.id, l.slug, l.title, l.description, l.layout_kind, l.status, l.category,
              l.aesthetic, l.tags, l.is_featured, l.favorites_count,
              l.qualified_apply_count, l.popularity_score, l.published_at,
              l.creator_user_id, u.account_status AS author_status,
              u.username AS author_username, u.display_name AS author_display_name,
              l.published_revision_id
       FROM app.community_layouts l
       LEFT JOIN app.users u ON u.id = l.creator_user_id
       WHERE l.slug = $1
       LIMIT 1`,
      [slug],
    );

    const row = res.rows[0];
    if (
      !row ||
      row.status !== "published" ||
      !row.published_revision_id ||
      (row.creator_user_id && row.author_status !== "active")
    ) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "COMMUNITY_LAYOUT_NOT_FOUND",
        message: "Community layout not found or unavailable.",
      });
    }

    if (viewerUserId && row.creator_user_id) {
      const blockedRes = await this.dbHandle.pool.query<{ blocked: boolean }>(
        `SELECT EXISTS (
           SELECT 1 FROM app.user_blocks
           WHERE (blocker_user_id = $1::uuid AND blocked_user_id = $2::uuid)
              OR (blocker_user_id = $2::uuid AND blocked_user_id = $1::uuid)
         ) AS blocked`,
        [viewerUserId, row.creator_user_id],
      );
      if (blockedRes.rows[0]?.blocked) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "COMMUNITY_LAYOUT_NOT_FOUND",
          message: "Community layout not found or unavailable.",
        });
      }
    }

    const [rev] = await this.dbHandle.db
      .select()
      .from(communityLayoutRevisions)
      .where(eq(communityLayoutRevisions.id, row.published_revision_id))
      .limit(1);

    if (!rev || (rev.status !== "approved" && rev.status !== "published")) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "COMMUNITY_LAYOUT_REVISION_UNAVAILABLE",
        message: "Published revision for this community layout is unavailable.",
      });
    }

    return { layout: row, revision: rev };
  }

  async getLayoutDetails(slug: string, actorSession: ValidatedSessionContext | null) {
    const { layout, revision } = await this.loadVisiblePublishedLayoutBySlug(
      slug,
      actorSession?.userId ?? null,
    );

    let isFavorited = false;
    if (actorSession) {
      const [fav] = await this.dbHandle.db
        .select({ layoutId: communityLayoutFavorites.layoutId })
        .from(communityLayoutFavorites)
        .where(
          and(
            eq(communityLayoutFavorites.userId, actorSession.userId),
            eq(communityLayoutFavorites.layoutId, layout.id),
          ),
        )
        .limit(1);
      isFavorited = Boolean(fav);
    }

    const assetSlugs = Array.isArray(revision.requiredAssetSlugs)
      ? revision.requiredAssetSlugs.filter((s): s is string => typeof s === "string")
      : [];

    const referencedAssets = Object.values(
      await this.assetsService.loadAssetSpecsBySlugs(assetSlugs),
    ).map((a) => ({
      slug: a.slug,
      name: a.name,
      assetType: a.assetType,
      dominantColor: a.dominantColor,
    }));

    return {
      id: layout.id,
      slug: layout.slug,
      title: layout.title,
      description: layout.description,
      layoutKind: layout.layout_kind,
      categorySlug: layout.category,
      aesthetic: layout.aesthetic,
      tags: Array.isArray(layout.tags) ? layout.tags : [],
      isFeatured: layout.is_featured,
      favoritesCount: layout.favorites_count,
      qualifiedApplyCount: layout.qualified_apply_count,
      popularityScore: layout.popularity_score,
      publishedAt: layout.published_at ? new Date(layout.published_at).toISOString() : null,
      author: layout.author_username
        ? {
            username: layout.author_username,
            displayName: layout.author_display_name ?? layout.author_username,
          }
        : { username: "official", displayName: "Project Space Official" },
      publishedRevision: {
        id: revision.id,
        revisionNumber: revision.revisionNumber,
        securityPolicyVersion: revision.securityPolicyVersion,
        changeSummary: revision.changeSummary,
        createdAt: revision.createdAt.toISOString(),
      },
      referencedAssets,
      isFavorited,
    };
  }

  /**
   * Mints a short-TTL synthetic-demo sandbox preview bundle (`sourceKind: "community_layout_preview"`).
   */
  async createLayoutPreview(
    slug: string,
    actorSession: ValidatedSessionContext | null,
    now: Date = new Date(),
  ) {
    const { layout, revision } = await this.loadVisiblePublishedLayoutBySlug(
      slug,
      actorSession?.userId ?? null,
    );

    const doc = validateProfileLayoutDocument(revision.canonicalDocumentJson);
    const refs = extractDocumentAssetRefs(doc);
    const assetSpecsBySlug = await this.assetsService.loadAssetSpecsBySlugs(refs.assetSlugs);

    const compiled = compileLayoutForSandbox(doc, {
      assetSpecsBySlug,
      resolvedMediaUrls: {},
      allowPlaceholders: false,
      allowPersonalMediaUrls: false,
    });
    if (compiled.rejected) {
      throw new AuthApiError({
        statusCode: HttpStatus.CONFLICT,
        code: "COMMUNITY_LAYOUT_UNSAFE_POLICY",
        message: "This community layout no longer satisfies the active security policy.",
      });
    }

    const rawToken = randomBytes(32).toString("base64url");
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(now.getTime() + COMMUNITY_PREVIEW_TTL_MS);

    await this.dbHandle.db.insert(sandboxRenderBundles).values({
      tokenHash,
      targetUserId: null,
      viewerUserId: actorSession?.userId ?? null,
      ownerSessionId: actorSession?.sessionId ?? null,
      sourceKind: "community_layout_preview",
      communityLayoutId: layout.id,
      communityLayoutRevisionId: revision.id,
      sanitizedHtml: compiled.sanitizedHtml,
      sanitizedCss: compiled.sanitizedCss,
      resolvedAssetUrlsJson: {},
      assetRefsJson: refs.assetSlugs.map((s) => `asset:${s}`),
      securityPolicyVersion: compiled.securityPolicyVersion,
      expiresAt,
      createdAt: now,
    });

    return {
      sandboxRenderUrl: this.buildSandboxUrl(rawToken),
      expiresAt: expiresAt.toISOString(),
      securityPolicyVersion: compiled.securityPolicyVersion,
      revisionNumber: revision.revisionNumber,
    };
  }

  /**
   * Returns ONLY the approved reusable HTML/CSS source, asset slugs, and sanitizer policy version
   * for read-only inspection (`GET /v1/layouts/:slug/source`). Never leaks private author data.
   */
  async getLayoutSource(slug: string, actorSession: ValidatedSessionContext | null) {
    const { layout, revision } = await this.loadVisiblePublishedLayoutBySlug(
      slug,
      actorSession?.userId ?? null,
    );

    return {
      layoutId: layout.id,
      slug: layout.slug,
      title: layout.title,
      revisionNumber: revision.revisionNumber,
      securityPolicyVersion: revision.securityPolicyVersion,
      htmlSource: revision.sanitizedHtml,
      cssSource: revision.sanitizedCss,
      assetRefs: Array.isArray(revision.requiredAssetSlugs) ? revision.requiredAssetSlugs : [],
      sourceSha256: revision.payloadSha256,
    };
  }

  /**
   * One-Click Apply (`POST /v1/layouts/:slug/apply`):
   * 1. Backs up user's current active draft into a revision snapshot if one exists.
   * 2. Merges ONLY the template visual theme, layoutColumns, customCss, and decorations into the user's
   *    personal Studio document — strictly preserving user's personal sections, text, bio, friends & identity!
   * 3. Records `derived_from_layout_id` & `derived_from_layout_revision_id` on draft (and if `publishNow`,
   *    runs full Phase 2 Moderation Gateway + publishes revision with provenance).
   * 4. Records deduplicated `community_layout_applications` (excluding creator self-apply) and updates
   *    `qualified_apply_count` atomically.
   */
  async applyLayoutToUser(
    actorSession: ValidatedSessionContext,
    slug: string,
    options: { publishNow?: boolean } = {},
    requestId?: string,
    now: Date = new Date(),
  ) {
    // P5-CLS-08: Enforce active profile_editing capability restrictions on apply
    if (this.enforcementService) {
      await this.enforcementService.assertCapabilityAllowed(
        actorSession.userId,
        "profile_editing",
        now,
      );
    }

    const { layout, revision } = await this.loadVisiblePublishedLayoutBySlug(
      slug,
      actorSession.userId,
    );

    const templateDoc = validateProfileLayoutDocument(revision.canonicalDocumentJson);
    const templateRefs = extractDocumentAssetRefs(templateDoc);

    // Verify all assets referenced by the template are still active & entitled for this user
    const entitlements = await this.assetsService.resolveAndVerifyEntitlements({
      ownerUserId: actorSession.userId,
      assetSlugs: templateRefs.assetSlugs,
      mediaIds: [],
      strictPublish: true,
    });

    // Load or initialize user's current Studio draft
    const [existingDraft] = await this.dbHandle.db
      .select()
      .from(profileLayoutDrafts)
      .where(eq(profileLayoutDrafts.userId, actorSession.userId))
      .limit(1);

    const currentUserDoc = existingDraft
      ? validateProfileLayoutDocument(existingDraft.canonicalDocumentJson)
      : createDefaultProfileLayoutDocument();

    const mergedDoc = mergeCommunityLayoutIntoUserDraft(currentUserDoc, templateDoc);
    const mergedRefs = extractDocumentAssetRefs(mergedDoc);
    const mergedEntitlements = await this.assetsService.resolveAndVerifyEntitlements({
      ownerUserId: actorSession.userId,
      assetSlugs: mergedRefs.assetSlugs,
      mediaIds: mergedRefs.mediaIds,
      strictPublish: Boolean(options.publishNow),
    });

    const resolvedMergedMediaUrls = this.resolveAbsoluteMediaUrls(
      mergedEntitlements.resolvedMediaUrls,
    );

    const compiled = compileLayoutForSandbox(mergedDoc, {
      assetSpecsBySlug: {
        ...entitlements.assetSpecsBySlug,
        ...mergedEntitlements.assetSpecsBySlug,
      },
      resolvedMediaUrls: resolvedMergedMediaUrls,
      allowPlaceholders: false,
    });
    if (compiled.rejected) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "LAYOUT_APPLY_COMPILE_FAILED",
        message: "Merged layout could not be safely compiled under the active security policy.",
      });
    }

    // P5-CLS-08: Compile sanitized backup snapshot of existing draft (never copy raw HTML/CSS into sanitized fields)
    let compiledBackup: {
      sanitizedHtml: string;
      sanitizedCss: string;
      assetRefs: string[];
      securityPolicyVersion: string;
    } | null = null;
    if (existingDraft) {
      const existingRefs = extractDocumentAssetRefs(currentUserDoc);
      const existingEntitlements = await this.assetsService.resolveAndVerifyEntitlements({
        ownerUserId: actorSession.userId,
        assetSlugs: existingRefs.assetSlugs,
        mediaIds: existingRefs.mediaIds,
        strictPublish: false,
      });
      const existingCompiled = compileLayoutForSandbox(currentUserDoc, {
        assetSpecsBySlug: existingEntitlements.assetSpecsBySlug,
        resolvedMediaUrls: this.resolveAbsoluteMediaUrls(existingEntitlements.resolvedMediaUrls),
        allowPlaceholders: false,
      });
      compiledBackup = {
        sanitizedHtml: existingCompiled.sanitizedHtml,
        sanitizedCss: existingCompiled.sanitizedCss,
        assetRefs: [
          ...new Set([
            ...existingRefs.assetSlugs,
            ...existingCompiled.referencedAssetSlugs,
            ...existingRefs.mediaIds,
          ]),
        ],
        securityPolicyVersion: existingCompiled.securityPolicyVersion,
      };
    }

    const isSelfApply = layout.creator_user_id === actorSession.userId;

    const txOutcome = await withTransaction(this.dbHandle.db, async (tx) => {
      // Ensure parent profile_layouts row exists & acquire FOR UPDATE lock before revision numbering
      await tx
        .insert(profileLayouts)
        .values({
          userId: actorSession.userId,
          hasCustomLayout: false,
          publishedRevisionNumber: 0,
          latestRevisionNumber: 0,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing();
      await tx.execute(sql`
        SELECT user_id FROM app.profile_layouts
        WHERE user_id = ${actorSession.userId}::uuid
        FOR UPDATE
      `);

      // 1. Create automatic backup snapshot of user's pre-apply draft if they had an existing draft
      let backupRevisionId: string | null = null;
      if (existingDraft && compiledBackup) {
        const maxRevRes = await tx.execute(sql`
          SELECT COALESCE(MAX(revision_number), 0)::int AS max_rev
          FROM app.profile_layout_revisions
          WHERE user_id = ${actorSession.userId}::uuid
        `);
        const backupRevNum =
          Number((maxRevRes.rows[0] as { max_rev?: number } | undefined)?.max_rev ?? 0) + 1;
        const [backupRev] = await tx
          .insert(profileLayoutRevisions)
          .values({
            userId: actorSession.userId,
            revisionNumber: backupRevNum,
            changeSummary: `Automatic backup before applying "${layout.title.slice(0, 80)}"`,
            editorMode: existingDraft.editorMode,
            canonicalDocumentJson: existingDraft.canonicalDocumentJson,
            htmlSource: existingDraft.htmlSource,
            cssSource: existingDraft.cssSource,
            sanitizedHtml: compiledBackup.sanitizedHtml,
            sanitizedCss: compiledBackup.sanitizedCss,
            assetRefsJson: compiledBackup.assetRefs,
            securityPolicyVersion: compiledBackup.securityPolicyVersion,
            status: "superseded",
            derivedFromLayoutId: existingDraft.derivedFromLayoutId,
            derivedFromLayoutRevisionId: existingDraft.derivedFromLayoutRevisionId,
            createdAt: now,
            updatedAt: now,
          })
          .returning({ id: profileLayoutRevisions.id });
        backupRevisionId = backupRev?.id ?? null;
      }

      // 2. Upsert user's draft with merged template styling + preserved user content + provenance
      const nextDraftVersion = (existingDraft?.draftVersion ?? 0) + 1;
      await tx
        .insert(profileLayoutDrafts)
        .values({
          userId: actorSession.userId,
          editorMode: existingDraft?.editorMode ?? "visual",
          draftVersion: nextDraftVersion,
          canonicalDocumentJson: toJsonRecord(compiled.document),
          htmlSource: compiled.generatedHtml,
          cssSource: compiled.generatedCss,
          derivedFromLayoutId: layout.id,
          derivedFromLayoutRevisionId: revision.id,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: profileLayoutDrafts.userId,
          set: {
            draftVersion: nextDraftVersion,
            canonicalDocumentJson: toJsonRecord(compiled.document),
            htmlSource: compiled.generatedHtml,
            cssSource: compiled.generatedCss,
            derivedFromLayoutId: layout.id,
            derivedFromLayoutRevisionId: revision.id,
            updatedAt: now,
          },
        });

      // 3. Record deduplicated application event (one per user+layout; self-applies excluded from qualified count)
      const insertedApp = await tx
        .insert(communityLayoutApplications)
        .values({
          userId: actorSession.userId,
          layoutId: layout.id,
          layoutRevisionId: revision.id,
          backupRevisionId,
          isSelfApply,
          firstAppliedAt: now,
          lastAppliedAt: now,
        })
        .onConflictDoNothing()
        .returning({ id: communityLayoutApplications.id });

      if (insertedApp.length > 0 && !isSelfApply) {
        await tx.execute(sql`
          UPDATE app.community_layouts
          SET qualified_apply_count = qualified_apply_count + 1,
              updated_at = ${now.toISOString()}::timestamptz
          WHERE id = ${layout.id}::uuid
        `);
        if (layout.creator_user_id) {
          await enqueueProgressionEventSafe(tx, {
            userId: layout.creator_user_id,
            actorUserId: actorSession.userId,
            eventType: "layout.qualified_adoption",
            sourceEntityType: "community_layout_application",
            sourceEntityId: insertedApp[0]!.id,
            idempotencyKey: `layout_adopted:${layout.id}:${actorSession.userId}`,
            metadata: { layoutId: layout.id },
            occurredAt: now,
          });
        }
      }

      await recordAuditLog(tx, {
        actorUserId: actorSession.userId,
        targetUserId: actorSession.userId,
        category: "community_layout.applied",
        outcome: "success",
        requestId,
        sourceContext: "api:layouts:apply",
        meta: {
          layoutId: layout.id,
          layoutSlug: layout.slug,
          revisionId: revision.id,
          backupRevisionId,
          isSelfApply,
          publishNow: Boolean(options.publishNow),
        },
      });

      return { backupRevisionId, nextDraftVersion };
    });

    // Optional immediate publish through Phase 2 Moderation Gateway
    let publishResult: { published: boolean; revisionId: string; moderationState: string } | null =
      null;
    if (options.publishNow) {
      const moderationRes = await this.moderationGateway.submitContentForModeration(
        actorSession,
        {
          contentType: "profile_layout_html_css",
          externalRefId: `${actorSession.userId}:apply:${layout.id}:${now.getTime()}`,
          text: `${layout.title}\n${compiled.sanitizedHtml.slice(0, 2000)}`,
          visibilityScope: "public",
          assessSynchronously: true,
        },
        now,
      );

      publishResult = await withTransaction(this.dbHandle.db, async (tx) => {
        await tx
          .insert(profileLayouts)
          .values({
            userId: actorSession.userId,
            hasCustomLayout: false,
            publishedRevisionNumber: 0,
            latestRevisionNumber: 0,
            createdAt: now,
            updatedAt: now,
          })
          .onConflictDoNothing();

        await tx.execute(sql`
          SELECT user_id FROM app.profile_layouts
          WHERE user_id = ${actorSession.userId}::uuid
          FOR UPDATE
        `);

        const maxRevRes = await tx.execute(sql`
          SELECT COALESCE(MAX(revision_number), 0)::int AS max_rev
          FROM app.profile_layout_revisions
          WHERE user_id = ${actorSession.userId}::uuid
        `);
        const nextRevNum =
          Number((maxRevRes.rows[0] as { max_rev?: number } | undefined)?.max_rev ?? 0) + 1;

        const [rev] = await tx
          .insert(profileLayoutRevisions)
          .values({
            userId: actorSession.userId,
            revisionNumber: nextRevNum,
            changeSummary: `Applied community layout "${layout.title.slice(0, 80)}"`,
            editorMode: existingDraft?.editorMode ?? "visual",
            canonicalDocumentJson: toJsonRecord(compiled.document),
            htmlSource: compiled.generatedHtml,
            cssSource: compiled.generatedCss,
            sanitizedHtml: compiled.sanitizedHtml,
            sanitizedCss: compiled.sanitizedCss,
            assetRefsJson: [
              ...new Set([
                ...mergedRefs.assetSlugs,
                ...compiled.referencedAssetSlugs,
                ...mergedRefs.mediaIds,
              ]),
            ],
            securityPolicyVersion: compiled.securityPolicyVersion,
            status: "pending_moderation",
            moderationItemId: moderationRes.itemId,
            derivedFromLayoutId: layout.id,
            derivedFromLayoutRevisionId: revision.id,
            createdAt: now,
            updatedAt: now,
          })
          .returning();

        await tx
          .update(profileLayouts)
          .set({ latestRevisionNumber: nextRevNum, updatedAt: now })
          .where(eq(profileLayouts.userId, actorSession.userId));

        let promoted = false;
        if (moderationRes.lifecycleState === "approved") {
          const outcome = await applyStudioLayoutModerationOutcomeInTx(tx, {
            moderationItemId: moderationRes.itemId,
            targetState: "approved",
            now,
          });
          promoted = outcome.promoted;
          if (promoted) {
            await tx
              .update(communityLayoutApplications)
              .set({ hasPublishedDerivedProfile: true })
              .where(
                and(
                  eq(communityLayoutApplications.layoutId, layout.id),
                  eq(communityLayoutApplications.userId, actorSession.userId),
                ),
              );
          }
        } else if (
          moderationRes.lifecycleState === "rejected" ||
          moderationRes.lifecycleState === "quarantined" ||
          moderationRes.lifecycleState === "removed"
        ) {
          await applyStudioLayoutModerationOutcomeInTx(tx, {
            moderationItemId: moderationRes.itemId,
            targetState: moderationRes.lifecycleState,
            now,
          });
        }

        return {
          published: promoted,
          revisionId: rev!.id,
          moderationState: moderationRes.lifecycleState,
        };
      });

      if (publishResult.published && mergedRefs.mediaIds.length > 0) {
        await this.assetsService.markApprovedMediaPublic(
          mergedRefs.mediaIds,
          actorSession.userId,
          now,
        );
      }
    }

    return {
      applied: true,
      layoutId: layout.id,
      layoutSlug: layout.slug,
      derivedFromRevisionId: revision.id,
      draftVersion: txOutcome.nextDraftVersion,
      backupRevisionId: txOutcome.backupRevisionId,
      publishResult,
    };
  }

  async setFavorite(
    actorSession: ValidatedSessionContext,
    slug: string,
    favorited: boolean,
    now: Date = new Date(),
  ) {
    const { layout } = await this.loadVisiblePublishedLayoutBySlug(slug, actorSession.userId);

    const favoritesCount = await withTransaction(this.dbHandle.db, async (tx) => {
      if (favorited) {
        await tx
          .insert(communityLayoutFavorites)
          .values({
            userId: actorSession.userId,
            layoutId: layout.id,
            createdAt: now,
          })
          .onConflictDoNothing();
      } else {
        await tx
          .delete(communityLayoutFavorites)
          .where(
            and(
              eq(communityLayoutFavorites.userId, actorSession.userId),
              eq(communityLayoutFavorites.layoutId, layout.id),
            ),
          );
      }

      const countRes = await tx.execute(sql`
        SELECT COUNT(*)::int AS cnt
        FROM app.community_layout_favorites f
        INNER JOIN app.users u ON u.id = f.user_id AND u.account_status = 'active'
        WHERE f.layout_id = ${layout.id}::uuid
          AND (${layout.creator_user_id}::uuid IS NULL OR f.user_id <> ${layout.creator_user_id}::uuid)
      `);
      const cnt = Number((countRes.rows[0] as { cnt?: number } | undefined)?.cnt ?? 0);
      await tx
        .update(communityLayouts)
        .set({ favoritesCount: cnt, updatedAt: now })
        .where(eq(communityLayouts.id, layout.id));
      return cnt;
    });

    return { layoutId: layout.id, slug: layout.slug, isFavorited: favorited, favoritesCount };
  }

  /**
   * Files a real Phase 2 Moderation Case against a published community layout (`POST /v1/layouts/:slug/report`).
   */
  async reportLayout(
    actorSession: ValidatedSessionContext,
    slug: string,
    input: { reasonCategory: string; details: string },
    requestId?: string,
    now: Date = new Date(),
  ) {
    const { layout } = await this.loadVisiblePublishedLayoutBySlug(slug, actorSession.userId);
    const details = input.details.trim();
    if (details.length < 10) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "REPORT_DETAILS_TOO_SHORT",
        message: "Please provide at least 10 characters explaining the report.",
      });
    }

    const subjectUserId = layout.creator_user_id ?? actorSession.userId;
    const caseRef = `CL-RPT-${now.getUTCFullYear()}-${randomBytes(4).toString("hex").toUpperCase()}`;
    const violationCategory =
      input.reasonCategory === "harassment" ||
      input.reasonCategory === "spam_abuse" ||
      input.reasonCategory === "prohibited_nsfw" ||
      input.reasonCategory === "hate_speech_discrimination"
        ? input.reasonCategory
        : "other_policy";

    const caseId = await withTransaction(this.dbHandle.db, async (tx) => {
      const [created] = await tx
        .insert(moderationCases)
        .values({
          caseRef,
          subjectUserId,
          source: "user_report",
          violationCategory,
          severityClass: violationCategory === "prohibited_nsfw" ? "critical" : "moderate",
          priority: violationCategory === "prohibited_nsfw" ? "high" : "normal",
          status: "open",
          summary: `Community layout report for "${layout.title}" (${layout.slug}): ${details.slice(0, 1500)}`,
          reviewerNotes: `Reported by user ${actorSession.userId} for layout ${layout.id}`,
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: moderationCases.id });

      await recordAuditLog(tx, {
        actorUserId: actorSession.userId,
        targetUserId: subjectUserId,
        category: "community_layout.reported",
        outcome: "success",
        requestId,
        sourceContext: "api:layouts:report",
        meta: {
          caseId: created!.id,
          caseRef,
          layoutId: layout.id,
          slug: layout.slug,
          violationCategory,
        },
      });
      return created!.id;
    });

    return {
      reported: true,
      caseId,
      caseRef,
      layoutId: layout.id,
      slug: layout.slug,
    };
  }

  /**
   * Lists the authenticated creator's own community layout submissions and their live review statuses.
   */
  async listMySubmissions(actorSession: ValidatedSessionContext) {
    const rows = await this.dbHandle.pool.query<{
      id: string;
      slug: string;
      title: string;
      description: string;
      category: string;
      aesthetic: string;
      tags: string[];
      status: string;
      is_featured: boolean;
      favorites_count: number;
      qualified_apply_count: number;
      published_at: string | null;
      created_at: string;
      updated_at: string;
      latest_revision_number: number | null;
      latest_revision_status: string | null;
      latest_review_notes: string | null;
    }>(
      `SELECT l.id, l.slug, l.title, l.description, l.category, l.aesthetic, l.tags,
              l.status, l.is_featured, l.favorites_count, l.qualified_apply_count,
              l.published_at, l.created_at, l.updated_at,
              rev.revision_number AS latest_revision_number,
              rev.status AS latest_revision_status,
              rev.reviewer_notes AS latest_review_notes
       FROM app.community_layouts l
       LEFT JOIN LATERAL (
         SELECT revision_number, status, reviewer_notes
         FROM app.community_layout_revisions
         WHERE layout_id = l.id
         ORDER BY revision_number DESC
         LIMIT 1
       ) rev ON true
       WHERE l.creator_user_id = $1::uuid
       ORDER BY l.updated_at DESC`,
      [actorSession.userId],
    );

    return {
      items: rows.rows.map((r) => ({
        id: r.id,
        slug: r.slug,
        title: r.title,
        description: r.description,
        categorySlug: r.category,
        aesthetic: r.aesthetic,
        tags: Array.isArray(r.tags) ? r.tags : [],
        status: r.status,
        isFeatured: r.is_featured,
        favoritesCount: r.favorites_count,
        qualifiedApplyCount: r.qualified_apply_count,
        publishedAt: r.published_at ? new Date(r.published_at).toISOString() : null,
        createdAt: new Date(r.created_at).toISOString(),
        updatedAt: new Date(r.updated_at).toISOString(),
        latestRevisionNumber: r.latest_revision_number ?? 1,
        latestRevisionStatus: r.latest_revision_status ?? "pending_human_review",
        latestReviewNotes: r.latest_review_notes ?? null,
      })),
    };
  }

  private async assertCreatorCanSubmit(actorSession: ValidatedSessionContext, now: Date) {
    const [u] = await this.dbHandle.db
      .select({
        accountStatus: users.accountStatus,
        ageBand: userAgeState.ageBand,
      })
      .from(users)
      .leftJoin(userAgeState, eq(userAgeState.userId, users.id))
      .where(eq(users.id, actorSession.userId))
      .limit(1);

    if (!u || u.accountStatus !== "active") {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "CREATOR_ACCOUNT_NOT_ACTIVE",
        message: "Only accounts in active good standing may submit community layouts.",
      });
    }

    if (u.ageBand !== "adult") {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "CREATOR_AGE_RESTRICTED",
        message:
          "Public Community Layout publishing requires an adult-verified account under minor safety safeguards.",
      });
    }

    const restrictedRes = await this.dbHandle.pool.query<{ restricted: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM app.account_enforcements
         WHERE user_id = $1::uuid
           AND status = 'active'
           AND (ends_at IS NULL OR ends_at > $2::timestamptz)
           AND (
             enforcement_type IN ('suspension', 'permanent_termination', 'read_only', 'posting_restriction')
             OR COALESCE((capability_restrictions->>'profile_editing')::boolean, false) = true
           )
       ) AS restricted`,
      [actorSession.userId, now.toISOString()],
    );
    if (restrictedRes.rows[0]?.restricted) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "CREATOR_ENFORCEMENT_RESTRICTED",
        message: "Active account restrictions prevent submitting community layouts.",
      });
    }

    const since = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const rateRes = await this.dbHandle.pool.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt
       FROM app.community_layout_revisions rev
       INNER JOIN app.community_layouts l ON l.id = rev.layout_id
       WHERE l.creator_user_id = $1::uuid
         AND rev.created_at >= $2::timestamptz`,
      [actorSession.userId, since.toISOString()],
    );
    if ((rateRes.rows[0]?.cnt ?? 0) >= SUBMISSION_DAILY_LIMIT) {
      throw new AuthApiError({
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        code: "SUBMISSION_DAILY_LIMIT_REACHED",
        message: `Daily community layout submission limit (${SUBMISSION_DAILY_LIMIT}/24h) reached.`,
      });
    }
  }

  private async prepareValidatedSubmission(
    actorSession: ValidatedSessionContext,
    input: {
      title: string;
      description: string;
      document?: unknown;
      fromActiveDraft?: boolean;
    },
    now: Date,
  ) {
    let rawDocInput = input.document;
    if (!rawDocInput && input.fromActiveDraft !== false) {
      const [draft] = await this.dbHandle.db
        .select({ canonicalDocumentJson: profileLayoutDrafts.canonicalDocumentJson })
        .from(profileLayoutDrafts)
        .where(eq(profileLayoutDrafts.userId, actorSession.userId))
        .limit(1);
      rawDocInput = draft?.canonicalDocumentJson ?? createDefaultProfileLayoutDocument();
    }

    const parsedDoc = validateProfileLayoutDocument(rawDocInput);
    // 1. Redact all personal profile data & private media IDs -> synthetic demo placeholders
    const { redactedDocument, strippedPrivateMediaIds } = redactLayoutForCommunitySubmission(
      parsedDoc,
      input.title,
    );

    const refs = extractDocumentAssetRefs(redactedDocument);
    const assetSpecsBySlug = await this.assetsService.loadAssetSpecsBySlugs(refs.assetSlugs);
    const invalidSlugs = refs.assetSlugs.filter((s) => !assetSpecsBySlug[s]);
    if (invalidSlugs.length > 0) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "SUBMISSION_UNAPPROVED_ASSETS",
        message: `Community layout references unavailable or non-library assets: ${invalidSlugs.join(", ")}`,
      });
    }

    // 2. Compile & AST sanitize under CURRENT_SECURITY_POLICY_VERSION (strict fail-closed)
    const compiled = compileLayoutForSandbox(redactedDocument, {
      assetSpecsBySlug,
      resolvedMediaUrls: {},
      allowPlaceholders: false,
      allowPersonalMediaUrls: false,
    });
    if (compiled.rejected) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "SUBMISSION_SANITIZATION_REJECTED",
        message: "Layout code violates the Profile Studio security policy and cannot be submitted.",
        details: {
          diagnosticSummary: compiled.diagnostics
            .map((d) => `${d.code}: ${d.message}`)
            .join("; ")
            .slice(0, 500),
        },
      });
    }

    // 3. Deterministic Impersonation Scanner (blocks fake login/staff/pro-supporter/billing UI)
    const impersonation = scanLayoutForImpersonation({
      title: input.title,
      description: input.description,
      html: compiled.generatedHtml,
      css: compiled.generatedCss,
    });
    if (!impersonation.passed) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "SUBMISSION_IMPERSONATION_BLOCKED",
        message: impersonation.findings[0]?.message ?? "Impersonation pattern detected.",
        details: {
          findingCode: impersonation.findings[0]?.code ?? "IMPERSONATION_BLOCKED",
        },
      });
    }

    // 4. Reject duplicate resubmission of previously rejected/removed/quarantined SHA-256 hash
    const payloadSha256 = sha256Hex(
      `${compiled.securityPolicyVersion}\n${compiled.sanitizedHtml}\n${compiled.sanitizedCss}`,
    );
    const prohibitedDup = await this.dbHandle.pool.query<{ exists: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM app.community_layout_revisions
         WHERE payload_sha256 = $1
           AND status IN ('rejected', 'quarantined', 'removed')
       ) AS exists`,
      [payloadSha256],
    );
    if (prohibitedDup.rows[0]?.exists) {
      throw new AuthApiError({
        statusCode: HttpStatus.CONFLICT,
        code: "SUBMISSION_DUPLICATE_PROHIBITED",
        message: "This exact layout code matches a previously rejected or revoked submission.",
      });
    }

    // 5. Submit through Phase 2 Universal Moderation Gateway (never bypassed)
    const moderationRes = await this.moderationGateway.submitContentForModeration(
      actorSession,
      {
        contentType: "community_layout_submission",
        externalRefId: `${actorSession.userId}:cl_sub:${now.getTime()}:${randomBytes(4).toString("hex")}`,
        text: `${input.title}\n${input.description}\n${compiled.sanitizedHtml.slice(0, 3000)}`,
        visibilityScope: "public",
        assessSynchronously: true,
      },
      now,
    );

    const automatedBlocked =
      moderationRes.lifecycleState === "rejected" ||
      moderationRes.lifecycleState === "quarantined" ||
      moderationRes.lifecycleState === "removed";

    // Mandatory Human-In-The-Loop Policy: NEVER auto-publish community layouts!
    const revisionStatus: CommunityLayoutRevisionStatus = automatedBlocked
      ? moderationRes.lifecycleState === "quarantined"
        ? "quarantined"
        : "rejected"
      : "pending_human_review";

    const layoutStatus: CommunityLayoutStatus = automatedBlocked
      ? moderationRes.lifecycleState === "quarantined"
        ? "quarantined"
        : "rejected"
      : "pending_human_review";

    return {
      compiled,
      refs,
      strippedPrivateMediaIds,
      payloadSha256,
      moderationRes,
      revisionStatus,
      layoutStatus,
    };
  }

  async submitNewLayout(
    actorSession: ValidatedSessionContext,
    input: SubmitCommunityLayoutInput,
    requestId?: string,
    now: Date = new Date(),
  ) {
    await this.assetsService.ensureStarterAssetsSeeded();
    await this.assertCreatorCanSubmit(actorSession, now);

    const title = input.title.trim();
    const description = input.description.trim();
    if (title.length < 3 || title.length > 80) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_LAYOUT_TITLE",
        message: "Layout title must be between 3 and 80 characters.",
      });
    }
    if (description.length < 10 || description.length > 500) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_LAYOUT_DESCRIPTION",
        message: "Layout description must be between 10 and 500 characters.",
      });
    }

    const prep = await this.prepareValidatedSubmission(actorSession, input, now);
    const slug = slugifyTitle(title);
    const tags = (input.tags ?? [])
      .map((t) => t.trim().toLowerCase().slice(0, 24))
      .filter(Boolean)
      .slice(0, 8);

    const created = await withTransaction(this.dbHandle.db, async (tx) => {
      const [layout] = await tx
        .insert(communityLayouts)
        .values({
          slug,
          title,
          description,
          creatorUserId: actorSession.userId,
          layoutKind: "community",
          category: input.categorySlug.trim().slice(0, 48) || "retro-nostalgia",
          aesthetic: input.aesthetic.trim().slice(0, 48) || "retro",
          tags,
          status: prep.layoutStatus,
          latestRevisionNumber: 1,
          rightsConfirmedAt: now,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      const [rev] = await tx
        .insert(communityLayoutRevisions)
        .values({
          layoutId: layout!.id,
          revisionNumber: 1,
          changeSummary: (input.changeSummary ?? "Initial community submission")
            .trim()
            .slice(0, 200),
          canonicalDocumentJson: toJsonRecord(prep.compiled.document),
          templateHtmlSource: prep.compiled.generatedHtml,
          templateCssSource: prep.compiled.generatedCss,
          sanitizedHtml: prep.compiled.sanitizedHtml,
          sanitizedCss: prep.compiled.sanitizedCss,
          requiredAssetSlugs: prep.refs.assetSlugs,
          requiredFontSlugs: [],
          payloadSha256: prep.payloadSha256,
          diagnosticsJson: prep.compiled.diagnostics,
          securityPolicyVersion: prep.compiled.securityPolicyVersion,
          status: prep.revisionStatus,
          moderationItemId: prep.moderationRes.itemId,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      await recordAuditLog(tx, {
        actorUserId: actorSession.userId,
        targetUserId: actorSession.userId,
        category: "community_layout.submitted",
        outcome: "success",
        requestId,
        sourceContext: "api:layouts:submit",
        meta: {
          layoutId: layout!.id,
          slug: layout!.slug,
          revisionId: rev!.id,
          status: prep.layoutStatus,
          strippedPrivateMediaCount: prep.strippedPrivateMediaIds.length,
        },
      });

      return { layout: layout!, revision: rev! };
    });

    return {
      layoutId: created.layout.id,
      slug: created.layout.slug,
      status: created.layout.status,
      revisionId: created.revision.id,
      revisionNumber: created.revision.revisionNumber,
      moderationItemId: prep.moderationRes.itemId,
      strippedPrivateMediaCount: prep.strippedPrivateMediaIds.length,
      securityPolicyVersion: prep.compiled.securityPolicyVersion,
    };
  }

  async submitNewRevision(
    actorSession: ValidatedSessionContext,
    layoutId: string,
    input: { document?: unknown; changeSummary?: string; fromActiveDraft?: boolean },
    requestId?: string,
    now: Date = new Date(),
  ) {
    assertUuid(layoutId, "INVALID_LAYOUT_ID");
    await this.assertCreatorCanSubmit(actorSession, now);

    const [layout] = await this.dbHandle.db
      .select()
      .from(communityLayouts)
      .where(
        and(
          eq(communityLayouts.id, layoutId),
          eq(communityLayouts.creatorUserId, actorSession.userId),
        ),
      )
      .limit(1);

    if (!layout) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "COMMUNITY_LAYOUT_NOT_FOUND",
        message: "Community layout not found.",
      });
    }
    if (layout.status === "removed" || layout.status === "quarantined") {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "COMMUNITY_LAYOUT_LOCKED",
        message: "Removed or quarantined layouts cannot accept new revisions.",
      });
    }

    const prep = await this.prepareValidatedSubmission(
      actorSession,
      {
        title: layout.title,
        description: layout.description,
        document: input.document,
        fromActiveDraft: input.fromActiveDraft,
      },
      now,
    );

    const rev = await withTransaction(this.dbHandle.db, async (tx) => {
      const maxRes = await tx.execute(sql`
        SELECT COALESCE(MAX(revision_number), 0)::int AS max_rev
        FROM app.community_layout_revisions
        WHERE layout_id = ${layoutId}::uuid
      `);
      const nextRevNum =
        Number((maxRes.rows[0] as { max_rev?: number } | undefined)?.max_rev ?? 0) + 1;

      const [inserted] = await tx
        .insert(communityLayoutRevisions)
        .values({
          layoutId,
          revisionNumber: nextRevNum,
          changeSummary: (input.changeSummary ?? `Revision ${nextRevNum}`).trim().slice(0, 200),
          canonicalDocumentJson: toJsonRecord(prep.compiled.document),
          templateHtmlSource: prep.compiled.generatedHtml,
          templateCssSource: prep.compiled.generatedCss,
          sanitizedHtml: prep.compiled.sanitizedHtml,
          sanitizedCss: prep.compiled.sanitizedCss,
          requiredAssetSlugs: prep.refs.assetSlugs,
          requiredFontSlugs: [],
          payloadSha256: prep.payloadSha256,
          diagnosticsJson: prep.compiled.diagnostics,
          securityPolicyVersion: prep.compiled.securityPolicyVersion,
          status: prep.revisionStatus,
          moderationItemId: prep.moderationRes.itemId,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      // Keep already-published layout live at its old published_revision_id until staff approves the new revision!
      if (layout.status !== "published") {
        await tx
          .update(communityLayouts)
          .set({ status: prep.layoutStatus, latestRevisionNumber: nextRevNum, updatedAt: now })
          .where(eq(communityLayouts.id, layoutId));
      } else {
        await tx
          .update(communityLayouts)
          .set({ latestRevisionNumber: nextRevNum, updatedAt: now })
          .where(eq(communityLayouts.id, layoutId));
      }

      await recordAuditLog(tx, {
        actorUserId: actorSession.userId,
        targetUserId: actorSession.userId,
        category: "community_layout.revision_submitted",
        outcome: "success",
        requestId,
        sourceContext: "api:layouts:submit_revision",
        meta: {
          layoutId,
          revisionId: inserted!.id,
          revisionNumber: nextRevNum,
          revisionStatus: prep.revisionStatus,
        },
      });

      return inserted!;
    });

    return {
      layoutId,
      revisionId: rev.id,
      revisionNumber: rev.revisionNumber,
      status: rev.status,
      moderationItemId: prep.moderationRes.itemId,
    };
  }

  async withdrawOrRetireSubmission(
    actorSession: ValidatedSessionContext,
    layoutId: string,
    mode: "withdraw" | "retire",
    requestId?: string,
    now: Date = new Date(),
  ) {
    assertUuid(layoutId, "INVALID_LAYOUT_ID");
    const [layout] = await this.dbHandle.db
      .select()
      .from(communityLayouts)
      .where(
        and(
          eq(communityLayouts.id, layoutId),
          eq(communityLayouts.creatorUserId, actorSession.userId),
        ),
      )
      .limit(1);

    if (!layout) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "COMMUNITY_LAYOUT_NOT_FOUND",
        message: "Community layout not found.",
      });
    }
    // P5-CLS-05: Creators cannot overwrite removed/quarantined moderation states via withdraw/retire
    if (layout.status === "removed" || layout.status === "quarantined") {
      throw new AuthApiError({
        statusCode: HttpStatus.CONFLICT,
        code: "COMMUNITY_LAYOUT_LOCKED",
        message: "Removed or quarantined community layouts cannot be withdrawn or retired.",
      });
    }

    const nextStatus: CommunityLayoutStatus = mode === "withdraw" ? "draft" : "retired";
    await withTransaction(this.dbHandle.db, async (tx) => {
      await tx
        .update(communityLayouts)
        .set({
          status: nextStatus,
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

      await recordAuditLog(tx, {
        actorUserId: actorSession.userId,
        targetUserId: actorSession.userId,
        category: `community_layout.${mode}`,
        outcome: "success",
        requestId,
        sourceContext: `api:layouts:${mode}`,
        meta: { layoutId, slug: layout.slug },
      });
    });

    return { layoutId, slug: layout.slug, status: nextStatus };
  }
}
