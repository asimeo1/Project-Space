import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { HttpStatus } from "@nestjs/common";
import type { ServerConfig } from "@retro-social/config";
import {
  communityLayoutApplications,
  communityLayoutRevisions,
  communityLayouts,
  normalizeUsername,
  profileLayoutDrafts,
  profileLayoutImports,
  profileLayoutRevisions,
  profileLayouts,
  roles,
  sandboxRenderBundles,
  sessions,
  userBlocks,
  userRoles,
  users,
  type StudioEditorMode,
} from "@retro-social/db";
import {
  and,
  desc,
  eq,
  isNull,
  or,
  recordAuditLog,
  sql,
  withTransaction,
  type DbHandle,
} from "@retro-social/db/client";
import {
  analyzeSpaceHeyImport,
  buildPortableExport,
  compileCanonicalModuleCss,
  compileLayoutForSandbox,
  generateLayoutSource,
  syncCodeToDocument,
  validateAndCompileProfileLayoutV2,
  validateProfileLayoutDocument,
} from "@retro-social/moderation";
import {
  CURATED_STUDIO_FONTS,
  CURRENT_SECURITY_POLICY_VERSION,
  DECORATIVE_PLACEMENT_ZONES,
  PROTECTED_HOST_SECTIONS,
  STUDIO_BUDGETS,
  createDefaultProfileLayoutDocument,
  type ProfileLayoutDocumentV1,
  type ProfileLayoutDocumentV2,
} from "@retro-social/shared";
import { AuthApiError } from "../auth/auth.errors.js";
import type { ValidatedSessionContext } from "../auth/session.service.js";
import { ModerationGatewayService } from "../moderation/moderation-gateway.service.js";
import { ProfileVisibilityPolicyService } from "../profiles/profile-visibility.service.js";
import { AccountEnforcementService } from "../safety/account-enforcement.service.js";
import { StudioAssetsService } from "./studio-assets.service.js";
import { applyStudioLayoutModerationOutcomeInTx } from "./studio-promotion.js";

const DRAFT_PREVIEW_TTL_MS = 3 * 60 * 1000;
const PUBLISHED_RENDER_TTL_MS = 2 * 60 * 1000;
const IMPORT_RETENTION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const SANDBOX_SIG_MAX_SKEW_SEC = 60;

function toJsonRecord(value: unknown): Record<string, unknown> {
  return value as Record<string, unknown>;
}

function mapSyncModeToEditorMode(mode?: string): StudioEditorMode {
  if (mode === "code" || mode === "custom_code") return "custom_code";
  if (mode === "split" || mode === "hybrid") return "hybrid";
  return "visual";
}

function extractAssetSlugsAndMediaIds(doc: ProfileLayoutDocumentV1): {
  assetSlugs: string[];
  mediaIds: string[];
} {
  const slugs = new Set<string>();
  const media = new Set<string>();
  if (doc.theme.paletteSlug) slugs.add(doc.theme.paletteSlug);
  if (doc.theme.pageBackgroundAssetSlug) slugs.add(doc.theme.pageBackgroundAssetSlug);
  if (doc.theme.pageBackgroundMediaId) media.add(doc.theme.pageBackgroundMediaId);
  for (const dec of doc.decorations) {
    if (dec.enabled && dec.assetSlug) slugs.add(dec.assetSlug);
    if (dec.enabled && dec.mediaId) media.add(dec.mediaId);
  }
  for (const sec of doc.sections) {
    for (const blk of sec.blocks) {
      if (blk.assetSlug) slugs.add(blk.assetSlug);
      if (blk.mediaId) media.add(blk.mediaId);
    }
    for (const sub of sec.subsections) {
      for (const blk of sub.blocks) {
        if (blk.assetSlug) slugs.add(blk.assetSlug);
        if (blk.mediaId) media.add(blk.mediaId);
      }
    }
  }
  return { assetSlugs: [...slugs], mediaIds: [...media] };
}

function computeBundleHash(policyVersion: string, html: string, css: string): string {
  return createHash("sha256")
    .update(policyVersion)
    .update("\0")
    .update(html)
    .update("\0")
    .update(css)
    .digest("hex");
}

/**
 * Phase 4 Advanced Profile Studio Service.
 *
 * Security & Reliability Guarantees:
 * - All drafts are strictly owner-scoped and protected by optimistic concurrency (`expectedDraftVersion`).
 * - Every preview and publish runs through AST HTML/CSS sanitization (`parse5` + `css-tree`) and
 *   `StudioAssetsService.resolveAndVerifyEntitlements()`.
 * - Every publish & revision restore passes through Phase 2 `ModerationGatewayService` (`profile_layout_html_css`).
 * - Public layout viewing enforces Phase 3 `ProfileVisibilityPolicyService.canViewProfile()` identically
 *   to `/v1/users/:username`, re-validates policy versions, and mints short-lived opaque sandbox capability tokens.
 * - Reset to Default preserves the immutable revision archive and NEVER touches user/profile/social tables.
 */
export class StudioService {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly config: ServerConfig,
    private readonly assetsService: StudioAssetsService,
    private readonly moderationGateway: ModerationGatewayService,
    private readonly visibilityPolicy: ProfileVisibilityPolicyService,
    private readonly enforcementService: AccountEnforcementService,
  ) {}

  private getSandboxOrigin(): string {
    const configured = this.config.public.sandboxOrigin?.trim();
    if (configured) return configured.replace(/\/+$/, "");
    return "http://127.0.0.1:3005";
  }

  private resolveAbsoluteMediaUrls(relativeMap: Record<string, string>): Record<string, string> {
    const apiPort = process.env.API_PORT ?? "4000";
    const apiOrigin =
      process.env.API_PUBLIC_ORIGIN?.trim().replace(/\/+$/, "") || `http://127.0.0.1:${apiPort}`;
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(relativeMap)) {
      out[k] = v.startsWith("/") ? `${apiOrigin}${v}` : v;
    }
    return out;
  }

  private async ensureDraftExists(userId: string, now: Date) {
    const [existing] = await this.dbHandle.db
      .select()
      .from(profileLayoutDrafts)
      .where(eq(profileLayoutDrafts.userId, userId))
      .limit(1);
    if (existing) return existing;

    const defaultDoc = createDefaultProfileLayoutDocument();
    const generated = generateLayoutSource(defaultDoc);
    const [inserted] = await this.dbHandle.db
      .insert(profileLayoutDrafts)
      .values({
        userId,
        draftVersion: 1,
        editorMode: "visual",
        canonicalDocumentJson: toJsonRecord(defaultDoc),
        htmlSource: generated.html,
        cssSource: generated.css,
        assetRefsJson: [],
        lastValidationJson: { syncTier: 1, diagnostics: [] },
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing()
      .returning();

    if (inserted) return inserted;
    const [reloaded] = await this.dbHandle.db
      .select()
      .from(profileLayoutDrafts)
      .where(eq(profileLayoutDrafts.userId, userId))
      .limit(1);
    return reloaded!;
  }

  async getStudioState(actorSession: ValidatedSessionContext, now: Date = new Date()) {
    await this.assetsService.ensureStarterAssetsSeeded();
    const draft = await this.ensureDraftExists(actorSession.userId, now);

    const [layout] = await this.dbHandle.db
      .select()
      .from(profileLayouts)
      .where(eq(profileLayouts.userId, actorSession.userId))
      .limit(1);

    const [latestPending] = await this.dbHandle.db
      .select({
        id: profileLayoutRevisions.id,
        revisionNumber: profileLayoutRevisions.revisionNumber,
        status: profileLayoutRevisions.status,
        createdAt: profileLayoutRevisions.createdAt,
      })
      .from(profileLayoutRevisions)
      .where(
        and(
          eq(profileLayoutRevisions.userId, actorSession.userId),
          eq(profileLayoutRevisions.status, "pending_moderation"),
        ),
      )
      .orderBy(desc(profileLayoutRevisions.revisionNumber))
      .limit(1);

    const validationMeta = (draft.lastValidationJson ?? {}) as {
      syncTier?: number;
      diagnostics?: unknown[];
    };

    const rawCanonical = (draft.canonicalDocumentJson ?? {}) as Record<string, unknown>;
    const storedV2 =
      rawCanonical.modularV2 && typeof rawCanonical.modularV2 === "object"
        ? (rawCanonical.modularV2 as ProfileLayoutDocumentV2)
        : rawCanonical.schemaVersion === 2
          ? (rawCanonical as unknown as ProfileLayoutDocumentV2)
          : null;

    return {
      draft: {
        draftVersion: draft.draftVersion,
        document: draft.canonicalDocumentJson as unknown as ProfileLayoutDocumentV1,
        documentV2: storedV2,
        htmlSource: draft.htmlSource,
        cssSource: draft.cssSource,
        editorMode: draft.editorMode,
        syncTier: validationMeta.syncTier ?? 1,
        diagnostics: validationMeta.diagnostics ?? [],
        lastSavedAt: draft.updatedAt.toISOString(),
      },
      published: {
        isCustomLayoutActive: layout?.hasCustomLayout ?? false,
        activeRevisionId: layout?.publishedRevisionId ?? null,
        publishedRevisionNumber: layout?.publishedRevisionNumber ?? 0,
        lastPublishedAt: layout?.updatedAt.toISOString() ?? null,
        fallbackEnforcedReason: layout?.fallbackEnforcedReason ?? null,
      },
      pendingRevision: latestPending
        ? {
            id: latestPending.id,
            revisionNumber: latestPending.revisionNumber,
            status: latestPending.status,
            createdAt: latestPending.createdAt.toISOString(),
          }
        : null,
      securityPolicyVersion: CURRENT_SECURITY_POLICY_VERSION,
      budgets: STUDIO_BUDGETS,
      curatedFonts: CURATED_STUDIO_FONTS,
      decorativeZones: DECORATIVE_PLACEMENT_ZONES,
      protectedHostSections: PROTECTED_HOST_SECTIONS,
    };
  }

  async saveDraft(
    actorSession: ValidatedSessionContext,
    input: {
      expectedDraftVersion: number;
      document: unknown;
      documentV2?: unknown;
      htmlSource?: string;
      cssSource?: string;
      syncMode?: "visual" | "code" | "split" | "hybrid" | "custom_code";
    },
    now: Date = new Date(),
  ) {
    await this.ensureDraftExists(actorSession.userId, now);

    let validatedDoc: ProfileLayoutDocumentV1;
    try {
      validatedDoc = validateProfileLayoutDocument(input.document);
    } catch (err) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_LAYOUT_DOCUMENT",
        message: `Invalid canonical profile layout document: ${err instanceof Error ? err.message : "validation failed"}`,
      });
    }

    const validatedV2 = input.documentV2
      ? validateAndCompileProfileLayoutV2(input.documentV2)
      : null;

    const { assetSlugs: v1AssetSlugs, mediaIds: v1MediaIds } =
      extractAssetSlugsAndMediaIds(validatedDoc);
    const assetSlugs = [
      ...new Set([...v1AssetSlugs, ...(validatedV2?.referencedAssetSlugs ?? [])]),
    ];
    const mediaIds = [...new Set([...v1MediaIds, ...(validatedV2?.referencedMediaIds ?? [])])];

    const entitlements = await this.assetsService.resolveAndVerifyEntitlements({
      ownerUserId: actorSession.userId,
      assetSlugs,
      mediaIds,
      strictPublish: false,
    });

    const compiled = compileLayoutForSandbox(validatedDoc, {
      assetSpecsBySlug: entitlements.assetSpecsBySlug,
      resolvedMediaUrls: this.resolveAbsoluteMediaUrls(entitlements.resolvedMediaUrls),
      allowPlaceholders: true,
    });

    if (compiled.rejected) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "LAYOUT_BUDGET_EXCEEDED",
        message: compiled.diagnostics[0]?.message ?? "Layout exceeds resource limits.",
      });
    }

    const nextHtml =
      typeof input.htmlSource === "string" &&
      Buffer.byteLength(input.htmlSource, "utf8") <= STUDIO_BUDGETS.maxHtmlBytes
        ? input.htmlSource
        : compiled.generatedHtml;
    const nextCss =
      typeof input.cssSource === "string" &&
      Buffer.byteLength(input.cssSource, "utf8") <= STUDIO_BUDGETS.maxCssBytes
        ? input.cssSource
        : compiled.generatedCss;

    const mergedDiagnostics = [
      ...compiled.diagnostics,
      ...(validatedV2?.compileResult.diagnostics ?? []),
    ];

    const syncTier =
      mergedDiagnostics.length > 0 ? 4 : compiled.document.advancedCodeIslands.length > 0 ? 3 : 1;

    const storedCanonical = validatedV2
      ? { ...toJsonRecord(compiled.document), modularV2: validatedV2.document }
      : toJsonRecord(compiled.document);

    const updated = await this.dbHandle.db
      .update(profileLayoutDrafts)
      .set({
        draftVersion: sql`${profileLayoutDrafts.draftVersion} + 1`,
        editorMode: mapSyncModeToEditorMode(input.syncMode),
        canonicalDocumentJson: storedCanonical,
        htmlSource: nextHtml,
        cssSource: nextCss,
        assetRefsJson: [...new Set([...assetSlugs, ...mediaIds])],
        lastValidationJson: {
          syncTier,
          diagnostics: mergedDiagnostics,
          policyVersion: compiled.securityPolicyVersion,
        },
        updatedAt: now,
      })
      .where(
        and(
          eq(profileLayoutDrafts.userId, actorSession.userId),
          eq(profileLayoutDrafts.draftVersion, input.expectedDraftVersion),
        ),
      )
      .returning();

    const row = updated[0];
    if (!row) {
      const [current] = await this.dbHandle.db
        .select({ draftVersion: profileLayoutDrafts.draftVersion })
        .from(profileLayoutDrafts)
        .where(eq(profileLayoutDrafts.userId, actorSession.userId))
        .limit(1);
      throw new AuthApiError({
        statusCode: HttpStatus.CONFLICT,
        code: "DRAFT_VERSION_CONFLICT",
        message: `Draft was modified in another session (current version: ${current?.draftVersion ?? "unknown"}). Reload to resolve.`,
      });
    }

    return {
      draftVersion: row.draftVersion,
      document: row.canonicalDocumentJson as unknown as ProfileLayoutDocumentV1,
      documentV2: validatedV2?.document ?? null,
      htmlSource: row.htmlSource,
      cssSource: row.cssSource,
      editorMode: row.editorMode,
      syncTier,
      diagnostics: mergedDiagnostics,
      lastSavedAt: row.updatedAt.toISOString(),
    };
  }

  async syncWorkspace(
    actorSession: ValidatedSessionContext,
    input: {
      direction: "visual_to_code" | "code_to_visual";
      document?: unknown;
      htmlSource?: string;
      cssSource?: string;
    },
    now: Date = new Date(),
  ) {
    const draft = await this.ensureDraftExists(actorSession.userId, now);
    const baseDoc = input.document
      ? validateProfileLayoutDocument(input.document)
      : validateProfileLayoutDocument(draft.canonicalDocumentJson);

    const { assetSlugs, mediaIds } = extractAssetSlugsAndMediaIds(baseDoc);
    const entitlements = await this.assetsService.resolveAndVerifyEntitlements({
      ownerUserId: actorSession.userId,
      assetSlugs,
      mediaIds,
      strictPublish: false,
    });

    if (input.direction === "visual_to_code") {
      const compiled = compileLayoutForSandbox(baseDoc, {
        assetSpecsBySlug: entitlements.assetSpecsBySlug,
        resolvedMediaUrls: this.resolveAbsoluteMediaUrls(entitlements.resolvedMediaUrls),
        allowPlaceholders: true,
      });
      return {
        direction: input.direction,
        document: compiled.document,
        htmlSource: compiled.generatedHtml,
        cssSource: compiled.generatedCss,
        sanitizedHtml: compiled.sanitizedHtml,
        sanitizedCss: compiled.sanitizedCss,
        syncTier:
          compiled.diagnostics.length > 0
            ? 4
            : compiled.document.advancedCodeIslands.length > 0
              ? 3
              : 1,
        diagnostics: compiled.diagnostics,
        rejected: compiled.rejected,
      };
    }

    const synced = syncCodeToDocument(
      input.htmlSource ?? draft.htmlSource,
      input.cssSource ?? draft.cssSource,
      baseDoc,
    );
    return {
      direction: input.direction,
      document: synced.document,
      htmlSource: synced.sanitizedHtml,
      cssSource: synced.sanitizedCss,
      sanitizedHtml: synced.sanitizedHtml,
      sanitizedCss: synced.sanitizedCss,
      syncTier: synced.syncTier,
      preservedIslandsCount: synced.preservedIslandsCount,
      diagnostics: synced.diagnostics,
      rejected: synced.rejected,
    };
  }

  private async mintSandboxBundle(params: {
    targetUserId: string;
    viewerUserId: string | null;
    ownerSessionId?: string | null;
    sourceKind: "draft_preview" | "published" | "revision_preview";
    revisionId: string | null;
    sanitizedHtml: string;
    sanitizedCss: string;
    resolvedAssetUrls: Record<string, string>;
    assetRefs?: { assetSlugs: string[]; mediaIds: string[] };
    securityPolicyVersion: string;
    contentHash: string;
    ttlMs: number;
    now: Date;
  }) {
    const rawToken = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(rawToken, "utf8").digest("hex");
    const expiresAt = new Date(params.now.getTime() + params.ttlMs);

    const assetRefsList: string[] = [
      ...(params.assetRefs?.assetSlugs ?? []).map((s) => `asset:${s}`),
      ...(params.assetRefs?.mediaIds ?? []).map((m) => `media:${m}`),
    ];

    await this.dbHandle.db.insert(sandboxRenderBundles).values({
      tokenHash,
      targetUserId: params.targetUserId,
      viewerUserId: params.viewerUserId,
      ownerSessionId: params.ownerSessionId ?? null,
      sourceKind: params.sourceKind,
      revisionId: params.revisionId,
      sanitizedHtml: params.sanitizedHtml,
      sanitizedCss: params.sanitizedCss,
      resolvedAssetUrlsJson: params.resolvedAssetUrls,
      assetRefsJson: assetRefsList,
      securityPolicyVersion: params.securityPolicyVersion,
      expiresAt,
      createdAt: params.now,
    });

    return {
      sandboxRenderUrl: `${this.getSandboxOrigin()}/render/${rawToken}`,
      expiresAt: expiresAt.toISOString(),
      securityPolicyVersion: params.securityPolicyVersion,
      contentHash: params.contentHash,
    };
  }

  async createPreviewBundle(
    actorSession: ValidatedSessionContext,
    input: {
      document?: unknown;
      htmlSource?: string;
      cssSource?: string;
    } = {},
    now: Date = new Date(),
  ) {
    const draft = await this.ensureDraftExists(actorSession.userId, now);
    let doc = input.document
      ? validateProfileLayoutDocument(input.document)
      : validateProfileLayoutDocument(draft.canonicalDocumentJson);

    if (typeof input.htmlSource === "string" || typeof input.cssSource === "string") {
      const synced = syncCodeToDocument(
        input.htmlSource ?? draft.htmlSource,
        input.cssSource ?? draft.cssSource,
        doc,
      );
      if (synced.rejected) {
        throw new AuthApiError({
          statusCode: HttpStatus.BAD_REQUEST,
          code: "PREVIEW_REJECTED_BY_POLICY",
          message: synced.diagnostics[0]?.message ?? "Layout rejected by security policy.",
        });
      }
      doc = synced.document;
    }

    const { assetSlugs, mediaIds } = extractAssetSlugsAndMediaIds(doc);
    const entitlements = await this.assetsService.resolveAndVerifyEntitlements({
      ownerUserId: actorSession.userId,
      assetSlugs,
      mediaIds,
      strictPublish: false,
    });
    const absMediaUrls = this.resolveAbsoluteMediaUrls(entitlements.resolvedMediaUrls);

    const compiled = compileLayoutForSandbox(doc, {
      assetSpecsBySlug: entitlements.assetSpecsBySlug,
      resolvedMediaUrls: absMediaUrls,
      allowPlaceholders: false,
    });

    if (compiled.rejected) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "PREVIEW_REJECTED_BY_POLICY",
        message: compiled.diagnostics[0]?.message ?? "Layout rejected by security policy.",
      });
    }

    const minted = await this.mintSandboxBundle({
      targetUserId: actorSession.userId,
      viewerUserId: actorSession.userId,
      ownerSessionId: actorSession.sessionId,
      sourceKind: "draft_preview",
      revisionId: null,
      sanitizedHtml: compiled.sanitizedHtml,
      sanitizedCss: compiled.sanitizedCss,
      resolvedAssetUrls: absMediaUrls,
      assetRefs: { assetSlugs, mediaIds },
      securityPolicyVersion: compiled.securityPolicyVersion,
      contentHash: compiled.contentHash,
      ttlMs: DRAFT_PREVIEW_TTL_MS,
      now,
    });

    return {
      ...minted,
      diagnostics: compiled.diagnostics,
      unapprovedMediaIds: entitlements.unapprovedMediaIds,
    };
  }

  async publishLayout(
    actorSession: ValidatedSessionContext,
    input: {
      document?: unknown;
      documentV2?: unknown;
      htmlSource?: string;
      cssSource?: string;
      changeSummary?: string;
    } = {},
    requestId?: string,
    now: Date = new Date(),
  ) {
    await this.enforcementService.assertCapabilityAllowed(
      actorSession.userId,
      "profile_editing",
      now,
    );

    const draft = await this.ensureDraftExists(actorSession.userId, now);
    let doc = input.document
      ? validateProfileLayoutDocument(input.document)
      : validateProfileLayoutDocument(draft.canonicalDocumentJson);

    const draftCanonical = (draft.canonicalDocumentJson ?? {}) as Record<string, unknown>;
    const rawDocV2 =
      input.documentV2 !== undefined
        ? input.documentV2
        : draftCanonical.modularV2 && typeof draftCanonical.modularV2 === "object"
          ? draftCanonical.modularV2
          : null;
    const validatedV2 = rawDocV2 ? validateAndCompileProfileLayoutV2(rawDocV2) : null;

    if (typeof input.htmlSource === "string" || typeof input.cssSource === "string") {
      const synced = syncCodeToDocument(
        input.htmlSource ?? draft.htmlSource,
        input.cssSource ?? draft.cssSource,
        doc,
      );
      if (synced.rejected) {
        throw new AuthApiError({
          statusCode: HttpStatus.BAD_REQUEST,
          code: "PUBLISH_REJECTED_BY_POLICY",
          message: synced.diagnostics[0]?.message ?? "Layout rejected by security policy.",
        });
      }
      doc = synced.document;
    }

    const { assetSlugs: v1AssetSlugs, mediaIds: v1MediaIds } = extractAssetSlugsAndMediaIds(doc);
    const assetSlugs = [
      ...new Set([...v1AssetSlugs, ...(validatedV2?.referencedAssetSlugs ?? [])]),
    ];
    const mediaIds = [...new Set([...v1MediaIds, ...(validatedV2?.referencedMediaIds ?? [])])];

    const entitlements = await this.assetsService.resolveAndVerifyEntitlements({
      ownerUserId: actorSession.userId,
      assetSlugs,
      mediaIds,
      strictPublish: true,
    });
    const absMediaUrls = this.resolveAbsoluteMediaUrls(entitlements.resolvedMediaUrls);

    const compiled = compileLayoutForSandbox(doc, {
      assetSpecsBySlug: entitlements.assetSpecsBySlug,
      resolvedMediaUrls: absMediaUrls,
      allowPlaceholders: false,
    });

    if (compiled.rejected) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "PUBLISH_REJECTED_BY_POLICY",
        message: compiled.diagnostics[0]?.message ?? "Layout rejected by security policy.",
      });
    }

    const sectionTitles = doc.sections.map((s) => s.title).join(" ");
    const moderationText = [sectionTitles, compiled.extractedText, validatedV2?.moderationText]
      .filter(Boolean)
      .join("\n")
      .slice(0, 16_000);

    // Phase 2 Universal Moderation Gateway (never bypassed!)
    const moderationRes = await this.moderationGateway.submitContentForModeration(
      actorSession,
      {
        contentType: "profile_layout_html_css",
        externalRefId: `${actorSession.userId}:layout:${now.getTime()}:${randomBytes(4).toString("hex")}`,
        text: moderationText || "Profile Studio layout update",
        visibilityScope: "public",
        assessSynchronously: true,
      },
      now,
    );

    const storedCanonicalForRev = validatedV2
      ? { ...toJsonRecord(compiled.document), modularV2: validatedV2.document }
      : toJsonRecord(compiled.document);

    const result = await withTransaction(this.dbHandle.db, async (tx) => {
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
      const nextRevNumber =
        Number((maxRevRes.rows[0] as { max_rev?: number } | undefined)?.max_rev ?? 0) + 1;

      const mergedAssetRefs = [
        ...new Set([...assetSlugs, ...compiled.referencedAssetSlugs, ...mediaIds]),
      ];

      const [revision] = await tx
        .insert(profileLayoutRevisions)
        .values({
          userId: actorSession.userId,
          revisionNumber: nextRevNumber,
          changeSummary: (input.changeSummary ?? "").trim().slice(0, 200),
          editorMode: draft.editorMode,
          canonicalDocumentJson: storedCanonicalForRev,
          htmlSource: compiled.generatedHtml,
          cssSource: compiled.generatedCss,
          sanitizedHtml: compiled.sanitizedHtml,
          sanitizedCss: compiled.sanitizedCss,
          assetRefsJson: mergedAssetRefs,
          derivedFromLayoutId: draft.derivedFromLayoutId ?? null,
          derivedFromLayoutRevisionId: draft.derivedFromLayoutRevisionId ?? null,
          securityPolicyVersion: compiled.securityPolicyVersion,
          status: "pending_moderation",
          moderationItemId: moderationRes.itemId,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      await tx
        .update(profileLayouts)
        .set({ latestRevisionNumber: nextRevNumber, updatedAt: now })
        .where(eq(profileLayouts.userId, actorSession.userId));

      let promoted = false;
      if (moderationRes.lifecycleState === "approved") {
        const outcome = await applyStudioLayoutModerationOutcomeInTx(tx, {
          moderationItemId: moderationRes.itemId,
          targetState: "approved",
          now,
        });
        promoted = outcome.promoted;
        if (promoted && draft.derivedFromLayoutId) {
          await tx
            .update(communityLayoutApplications)
            .set({ hasPublishedDerivedProfile: true })
            .where(
              and(
                eq(communityLayoutApplications.layoutId, draft.derivedFromLayoutId),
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

      await recordAuditLog(tx, {
        actorUserId: actorSession.userId,
        targetUserId: actorSession.userId,
        category: promoted ? "profile_layout.publish.promoted" : "profile_layout.publish.submitted",
        outcome: "success",
        requestId,
        sourceContext: "api:studio:publish",
        meta: {
          revisionId: revision!.id,
          revisionNumber: nextRevNumber,
          moderationState: moderationRes.lifecycleState,
          policyVersion: compiled.securityPolicyVersion,
        },
      });

      return {
        revisionId: revision!.id,
        revisionNumber: nextRevNumber,
        moderationItemId: moderationRes.itemId,
        moderationState: moderationRes.lifecycleState,
        published: promoted,
        securityPolicyVersion: compiled.securityPolicyVersion,
        diagnostics: compiled.diagnostics,
      };
    });

    if (result.published && mediaIds.length > 0) {
      await this.assetsService.markApprovedMediaPublic(mediaIds, actorSession.userId, now);
    }

    return result;
  }

  async listRevisions(actorSession: ValidatedSessionContext) {
    const [layout] = await this.dbHandle.db
      .select({ publishedRevisionId: profileLayouts.publishedRevisionId })
      .from(profileLayouts)
      .where(eq(profileLayouts.userId, actorSession.userId))
      .limit(1);

    const rows = await this.dbHandle.db
      .select({
        id: profileLayoutRevisions.id,
        revisionNumber: profileLayoutRevisions.revisionNumber,
        status: profileLayoutRevisions.status,
        securityPolicyVersion: profileLayoutRevisions.securityPolicyVersion,
        changeSummary: profileLayoutRevisions.changeSummary,
        moderationItemId: profileLayoutRevisions.moderationItemId,
        publishedAt: profileLayoutRevisions.publishedAt,
        createdAt: profileLayoutRevisions.createdAt,
      })
      .from(profileLayoutRevisions)
      .where(eq(profileLayoutRevisions.userId, actorSession.userId))
      .orderBy(desc(profileLayoutRevisions.revisionNumber))
      .limit(50);

    return {
      activeRevisionId: layout?.publishedRevisionId ?? null,
      items: rows.map((r) => ({
        id: r.id,
        revisionNumber: r.revisionNumber,
        status: r.status,
        isActive: layout?.publishedRevisionId === r.id,
        securityPolicyVersion: r.securityPolicyVersion,
        changeSummary: r.changeSummary,
        moderationItemId: r.moderationItemId,
        publishedAt: r.publishedAt?.toISOString() ?? null,
        createdAt: r.createdAt.toISOString(),
      })),
    };
  }

  async restoreRevision(
    actorSession: ValidatedSessionContext,
    revisionId: string,
    requestId?: string,
    now: Date = new Date(),
  ) {
    await this.enforcementService.assertCapabilityAllowed(
      actorSession.userId,
      "profile_editing",
      now,
    );

    const [rev] = await this.dbHandle.db
      .select()
      .from(profileLayoutRevisions)
      .where(
        and(
          eq(profileLayoutRevisions.id, revisionId),
          eq(profileLayoutRevisions.userId, actorSession.userId),
        ),
      )
      .limit(1);

    if (!rev) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "REVISION_NOT_FOUND",
        message: "Layout revision not found.",
      });
    }

    if (rev.status === "quarantined" || rev.status === "rejected") {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "REVISION_NOT_RESTORABLE",
        message: "Rejected or quarantined revisions cannot be restored.",
      });
    }

    const revCanonicalObj = (rev.canonicalDocumentJson ?? {}) as Record<string, unknown>;
    const published = await this.publishLayout(
      actorSession,
      {
        document: rev.canonicalDocumentJson,
        documentV2:
          revCanonicalObj.modularV2 && typeof revCanonicalObj.modularV2 === "object"
            ? revCanonicalObj.modularV2
            : null,
        changeSummary: `Restored from revision #${rev.revisionNumber}`,
      },
      requestId,
      now,
    );

    const generated = generateLayoutSource(
      validateProfileLayoutDocument(rev.canonicalDocumentJson),
    );
    await this.dbHandle.db
      .update(profileLayoutDrafts)
      .set({
        draftVersion: sql`${profileLayoutDrafts.draftVersion} + 1`,
        canonicalDocumentJson: rev.canonicalDocumentJson,
        htmlSource: generated.html,
        cssSource: generated.css,
        updatedAt: now,
      })
      .where(eq(profileLayoutDrafts.userId, actorSession.userId));

    return published;
  }

  async resetToDefault(
    actorSession: ValidatedSessionContext,
    options: { resetDraft?: boolean } = {},
    requestId?: string,
    now: Date = new Date(),
  ) {
    const resetDraft = options.resetDraft !== false;

    return withTransaction(this.dbHandle.db, async (tx) => {
      await tx
        .insert(profileLayouts)
        .values({
          userId: actorSession.userId,
          publishedRevisionId: null,
          hasCustomLayout: false,
          publishedRevisionNumber: 0,
          latestRevisionNumber: 0,
          fallbackEnforcedReason: null,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: profileLayouts.userId,
          set: {
            publishedRevisionId: null,
            hasCustomLayout: false,
            fallbackEnforcedReason: null,
            updatedAt: now,
          },
        });

      // P4-REV-03: Immediately revoke all live render bundles for this user on reset
      await tx.execute(sql`
        UPDATE app.sandbox_render_bundles
        SET revoked_at = ${now.toISOString()}::timestamptz
        WHERE target_user_id = ${actorSession.userId}::uuid
          AND revoked_at IS NULL
      `);

      let newDraftVersion: number | null = null;
      if (resetDraft) {
        const defaultDoc = createDefaultProfileLayoutDocument();
        const generated = generateLayoutSource(defaultDoc);
        const [draft] = await tx
          .insert(profileLayoutDrafts)
          .values({
            userId: actorSession.userId,
            draftVersion: 1,
            editorMode: "visual",
            canonicalDocumentJson: toJsonRecord(defaultDoc),
            htmlSource: generated.html,
            cssSource: generated.css,
            assetRefsJson: [],
            lastValidationJson: { syncTier: 1, diagnostics: [] },
            createdAt: now,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: profileLayoutDrafts.userId,
            set: {
              draftVersion: sql`${profileLayoutDrafts.draftVersion} + 1`,
              editorMode: "visual",
              canonicalDocumentJson: toJsonRecord(defaultDoc),
              htmlSource: generated.html,
              cssSource: generated.css,
              assetRefsJson: [],
              lastValidationJson: { syncTier: 1, diagnostics: [] },
              updatedAt: now,
            },
          })
          .returning({ draftVersion: profileLayoutDrafts.draftVersion });
        newDraftVersion = draft?.draftVersion ?? null;
      }

      await recordAuditLog(tx, {
        actorUserId: actorSession.userId,
        targetUserId: actorSession.userId,
        category: "profile_layout.reset_default",
        outcome: "success",
        requestId,
        sourceContext: "api:studio:reset",
        meta: { resetDraft },
      });

      return { isCustomLayoutActive: false, resetDraft, draftVersion: newDraftVersion };
    });
  }

  async importLayout(
    actorSession: ValidatedSessionContext,
    input: {
      rawInput: string;
      applyToDraft?: boolean;
      expectedDraftVersion?: number;
    },
    now: Date = new Date(),
  ) {
    const raw = String(input.rawInput ?? "");
    if (Buffer.byteLength(raw, "utf8") > 262_144) {
      throw new AuthApiError({
        statusCode: HttpStatus.PAYLOAD_TOO_LARGE,
        code: "IMPORT_PAYLOAD_TOO_LARGE",
        message: "Imported layout exceeds the 256 KiB safety limit.",
      });
    }
    const analyzed = analyzeSpaceHeyImport(raw);

    const [importRecord] = await this.dbHandle.db
      .insert(profileLayoutImports)
      .values({
        userId: actorSession.userId,
        sourceOriginHint: analyzed.report.detectedFormat,
        rawHtmlSizeBytes: Buffer.byteLength(analyzed.html, "utf8"),
        rawCssSizeBytes: Buffer.byteLength(analyzed.css, "utf8"),
        diagnosticsJson: toJsonRecord(analyzed.report),
        appliedToDraftAt: input.applyToDraft ? now : null,
        retentionExpiresAt: new Date(now.getTime() + IMPORT_RETENTION_TTL_MS),
        createdAt: now,
      })
      .returning({ id: profileLayoutImports.id });

    let savedDraft = null;
    if (input.applyToDraft) {
      const currentDraft = await this.ensureDraftExists(actorSession.userId, now);
      savedDraft = await this.saveDraft(
        actorSession,
        {
          expectedDraftVersion: input.expectedDraftVersion ?? currentDraft.draftVersion,
          document: analyzed.document,
          htmlSource: analyzed.html,
          cssSource: analyzed.css,
          syncMode: "split",
        },
        now,
      );
    }

    return {
      importId: importRecord!.id,
      document: analyzed.document,
      htmlSource: analyzed.html,
      cssSource: analyzed.css,
      report: analyzed.report,
      appliedDraft: savedDraft,
    };
  }

  async exportLayout(actorSession: ValidatedSessionContext, now: Date = new Date()) {
    const draft = await this.ensureDraftExists(actorSession.userId, now);
    const doc = validateProfileLayoutDocument(draft.canonicalDocumentJson);
    const compiled = compileLayoutForSandbox(doc, { allowPlaceholders: true });
    return buildPortableExport(doc, compiled.sanitizedHtml, compiled.sanitizedCss);
  }

  async getPublicUserLayout(
    usernameParam: string,
    viewerUserId: string | null,
    now: Date = new Date(),
  ) {
    const normalized = normalizeUsername(usernameParam);
    const [targetUser] = await this.dbHandle.db
      .select({ id: users.id, username: users.username })
      .from(users)
      .where(eq(users.usernameNormalized, normalized))
      .limit(1);

    if (!targetUser) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "PROFILE_NOT_FOUND",
        message: "Profile not found.",
      });
    }

    const visibility = await this.visibilityPolicy.canViewProfile(targetUser.id, viewerUserId, now);
    if (!visibility.allowed) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "PROFILE_NOT_FOUND",
        message: "Profile not found.",
      });
    }

    const [layout] = await this.dbHandle.db
      .select()
      .from(profileLayouts)
      .where(eq(profileLayouts.userId, targetUser.id))
      .limit(1);

    if (!layout || !layout.hasCustomLayout || !layout.publishedRevisionId) {
      return {
        hasCustomLayout: false,
        sandboxRenderUrl: null,
        revisionNumber: null,
        securityPolicyVersion: CURRENT_SECURITY_POLICY_VERSION,
      };
    }

    const [rev] = await this.dbHandle.db
      .select()
      .from(profileLayoutRevisions)
      .where(
        and(
          eq(profileLayoutRevisions.id, layout.publishedRevisionId),
          eq(profileLayoutRevisions.status, "approved_published"),
        ),
      )
      .limit(1);

    if (!rev) {
      return {
        hasCustomLayout: false,
        sandboxRenderUrl: null,
        revisionNumber: null,
        securityPolicyVersion: CURRENT_SECURITY_POLICY_VERSION,
      };
    }

    let sanitizedHtml = rev.sanitizedHtml;
    let sanitizedCss = rev.sanitizedCss;
    let policyVersion = rev.securityPolicyVersion;
    let resolvedAssetUrls: Record<string, string> = {};

    let revDoc: ProfileLayoutDocumentV1;
    try {
      revDoc = validateProfileLayoutDocument(rev.canonicalDocumentJson);
    } catch {
      return {
        hasCustomLayout: false,
        sandboxRenderUrl: null,
        revisionNumber: null,
        securityPolicyVersion: CURRENT_SECURITY_POLICY_VERSION,
      };
    }
    const revRefs = extractAssetSlugsAndMediaIds(revDoc);

    if (policyVersion !== CURRENT_SECURITY_POLICY_VERSION) {
      const entitlements = await this.assetsService.resolveAndVerifyEntitlements({
        ownerUserId: targetUser.id,
        assetSlugs: revRefs.assetSlugs,
        mediaIds: revRefs.mediaIds,
        strictPublish: false,
      });
      resolvedAssetUrls = this.resolveAbsoluteMediaUrls(entitlements.resolvedMediaUrls);
      const recompiled = compileLayoutForSandbox(revDoc, {
        assetSpecsBySlug: entitlements.assetSpecsBySlug,
        resolvedMediaUrls: resolvedAssetUrls,
        allowPlaceholders: false,
      });
      if (recompiled.rejected) {
        return {
          hasCustomLayout: false,
          sandboxRenderUrl: null,
          revisionNumber: null,
          securityPolicyVersion: CURRENT_SECURITY_POLICY_VERSION,
        };
      }
      sanitizedHtml = recompiled.sanitizedHtml;
      sanitizedCss = recompiled.sanitizedCss;
      policyVersion = recompiled.securityPolicyVersion;
    }

    const contentHash = computeBundleHash(policyVersion, sanitizedHtml, sanitizedCss);
    const minted = await this.mintSandboxBundle({
      targetUserId: targetUser.id,
      viewerUserId,
      sourceKind: "published",
      revisionId: rev.id,
      sanitizedHtml,
      sanitizedCss,
      resolvedAssetUrls,
      assetRefs: revRefs,
      securityPolicyVersion: policyVersion,
      contentHash,
      ttlMs: PUBLISHED_RENDER_TTL_MS,
      now,
    });

    const SAFE_HEX_RE = /^#[0-9a-fA-F]{6}$/;
    const SAFE_GRADIENT_RE = /^(?:linear|radial)-gradient\([0-9a-zA-Z#%,.\s()-]+\)$/;
    const safeHex = (val: string | undefined | null, fallback: string) =>
      val && SAFE_HEX_RE.test(val) ? val : fallback;
    const clampNum = (
      val: number | undefined | null,
      min: number,
      max: number,
      fallback: number,
    ) =>
      typeof val === "number" && Number.isFinite(val)
        ? Math.max(min, Math.min(max, val))
        : fallback;

    const canvasBackground = {
      pageBackgroundColor: safeHex(revDoc.theme.pageBackgroundColor, "#e8ecf2"),
      pageBackgroundGradient:
        revDoc.theme.pageBackgroundGradient &&
        SAFE_GRADIENT_RE.test(revDoc.theme.pageBackgroundGradient)
          ? revDoc.theme.pageBackgroundGradient
          : null,
      pageBackgroundRepeat: revDoc.theme.pageBackgroundRepeat,
      pageBackgroundSize: revDoc.theme.pageBackgroundSize,
    };

    const sectionIdToModule = (id: string): string | null => {
      const normalized = id.toLowerCase();
      if (
        normalized === "summary" ||
        normalized.includes("summary") ||
        normalized.includes("identity")
      ) {
        return "summary";
      }
      if (normalized === "blurbs" || normalized.includes("about") || normalized.includes("blurb")) {
        return "blurbs";
      }
      if (normalized === "interests" || normalized.includes("interest")) {
        return "interests";
      }
      if (normalized === "friends" || normalized.includes("friend")) {
        return "friends";
      }
      if (
        normalized === "social_handles" ||
        normalized.includes("social") ||
        normalized.includes("handle")
      ) {
        return "social_handles";
      }
      if (normalized === "custom_canvas" || normalized.includes("canvas")) {
        return "custom_canvas";
      }
      return null;
    };

    const sectionStyles: Record<string, Record<string, unknown>> = {};
    for (const sec of revDoc.sections) {
      const modKey = sectionIdToModule(sec.id);
      if (!modKey || !sec.style) continue;
      const s = sec.style;
      const out: Record<string, unknown> = {};
      if (s.backgroundColor && SAFE_HEX_RE.test(s.backgroundColor))
        out.backgroundColor = s.backgroundColor;
      if (s.headerBackgroundColor && SAFE_HEX_RE.test(s.headerBackgroundColor)) {
        out.headerBackgroundColor = s.headerBackgroundColor;
      }
      if (s.headerTextColor && SAFE_HEX_RE.test(s.headerTextColor)) {
        out.headerTextColor = s.headerTextColor;
      }
      if (s.borderColor && SAFE_HEX_RE.test(s.borderColor)) out.borderColor = s.borderColor;
      if (s.borderStyle) out.borderStyle = s.borderStyle;
      if (typeof s.borderWidthPx === "number")
        out.borderWidthPx = clampNum(s.borderWidthPx, 0, 6, 1);
      if (typeof s.borderRadiusPx === "number") {
        out.borderRadiusPx = clampNum(s.borderRadiusPx, 0, 16, 0);
      }
      if (typeof s.paddingPx === "number") out.paddingPx = clampNum(s.paddingPx, 4, 32, 10);
      if (s.fontFamily) out.fontFamily = s.fontFamily;
      if (typeof s.fontSizePx === "number") out.fontSizePx = clampNum(s.fontSizePx, 11, 20, 13);
      if (Object.keys(out).length > 0) sectionStyles[modKey] = out;
    }

    const resolveSafeRelativeUrl = (mediaId: string | null | undefined): string | null => {
      if (!mediaId) return null;
      const resolved = resolvedAssetUrls[mediaId];
      if (!resolved) return null;
      try {
        const parsed = new URL(resolved);
        return parsed.pathname.startsWith("/v1/")
          ? `/api/${parsed.pathname.slice(4)}`
          : parsed.pathname;
      } catch {
        return resolved.startsWith("/v1/") ? `/api/${resolved.slice(4)}` : null;
      }
    };

    const profileAppearance = {
      theme: {
        ...canvasBackground,
        pageBackgroundImageUrl: resolveSafeRelativeUrl(revDoc.theme.pageBackgroundMediaId),
        pageBackgroundPatternScalePx: clampNum(
          revDoc.theme.pageBackgroundPatternScalePx,
          16,
          128,
          48,
        ),
        surfaceColor: safeHex(revDoc.theme.surfaceColor, "#ffffff"),
        surfaceAltColor: safeHex(revDoc.theme.surfaceAltColor, "#f4f6f9"),
        textColor: safeHex(revDoc.theme.textColor, "#1a1a1a"),
        mutedTextColor: safeHex(revDoc.theme.mutedTextColor, "#525c6b"),
        linkColor: safeHex(revDoc.theme.linkColor, "#003399"),
        accentColor: safeHex(revDoc.theme.accentColor, "#003399"),
        borderColor: safeHex(revDoc.theme.borderColor, "#8b9bb4"),
        borderStyle: revDoc.theme.borderStyle,
        borderWidthPx: clampNum(revDoc.theme.borderWidthPx, 1, 4, 1),
        borderRadiusPx: clampNum(revDoc.theme.borderRadiusPx, 0, 12, 0),
        headingFont: revDoc.theme.headingFont,
        bodyFont: revDoc.theme.bodyFont,
        baseFontSizePx: clampNum(revDoc.theme.baseFontSizePx, 12, 18, 13),
        lineHeight: clampNum(revDoc.theme.lineHeight, 1.2, 2.0, 1.45),
        layoutColumns: revDoc.theme.layoutColumns,
        sectionGapPx: clampNum(revDoc.theme.sectionGapPx, 8, 28, 12),
        cardPaddingPx: clampNum(revDoc.theme.cardPaddingPx, 8, 24, 10),
        contentMaxWidthPx: clampNum(revDoc.theme.contentMaxWidthPx, 680, 980, 960),
      },
      sectionStyles,
      decorations: revDoc.decorations
        .filter((d) => d.enabled)
        .map((d) => ({
          zone: d.zone,
          enabled: true,
          assetUrl: resolveSafeRelativeUrl(d.mediaId),
          caption: typeof d.caption === "string" ? d.caption.slice(0, 120) : undefined,
          opacity: clampNum(d.opacity, 0.1, 1.0, 1.0),
          repeat: d.repeat ?? "no-repeat",
          size: d.size ?? "auto",
        })),
    };

    const revCanonical = (rev.canonicalDocumentJson ?? {}) as Record<string, unknown>;
    const rawModularV2 =
      revCanonical.modularV2 && typeof revCanonical.modularV2 === "object"
        ? revCanonical.modularV2
        : revCanonical.schemaVersion === 2
          ? revCanonical
          : null;

    let layoutV2: ProfileLayoutDocumentV2 | null = null;
    if (rawModularV2) {
      const validatedReadV2 = validateAndCompileProfileLayoutV2(rawModularV2);
      layoutV2 = validatedReadV2.document;

      // Live asset/media revocation propagation: re-check referenced mediaIds & assetSlugs on read
      if (
        validatedReadV2.referencedMediaIds.length > 0 ||
        validatedReadV2.referencedAssetSlugs.length > 0
      ) {
        const liveEnt = await this.assetsService.resolveAndVerifyEntitlements({
          ownerUserId: targetUser.id,
          assetSlugs: validatedReadV2.referencedAssetSlugs,
          mediaIds: validatedReadV2.referencedMediaIds,
          strictPublish: false,
        });
        const liveRelUrls = this.resolveAbsoluteMediaUrls(liveEnt.resolvedMediaUrls);
        const resolveLiveRel = (key: string | null | undefined): string | null => {
          if (!key) return null;
          const resolved = liveRelUrls[key];
          if (!resolved) return null;
          try {
            const parsed = new URL(resolved);
            return parsed.pathname.startsWith("/v1/")
              ? `/api/${parsed.pathname.slice(4)}`
              : parsed.pathname;
          } catch {
            return resolved.startsWith("/v1/") ? `/api/${resolved.slice(4)}` : null;
          }
        };

        layoutV2 = {
          ...layoutV2,
          theme: {
            ...layoutV2.theme,
            pageBackgroundImageUrl: layoutV2.theme.pageBackgroundMediaId
              ? resolveLiveRel(layoutV2.theme.pageBackgroundMediaId)
              : layoutV2.theme.pageBackgroundAssetSlug
                ? resolveLiveRel(layoutV2.theme.pageBackgroundAssetSlug)
                : layoutV2.theme.pageBackgroundImageUrl,
          },
          decorations: layoutV2.decorations
            .map((d) => {
              if (d.mediaId) {
                const liveUrl = resolveLiveRel(d.mediaId);
                if (!liveUrl) return { ...d, enabled: false, assetUrl: null };
                return { ...d, assetUrl: liveUrl };
              }
              if (d.assetSlug) {
                const liveSpec = liveEnt.assetSpecsBySlug[d.assetSlug];
                if (!liveSpec) return { ...d, enabled: false, assetUrl: null };
                return {
                  ...d,
                  assetUrl: resolveLiveRel(d.assetSlug) ?? d.assetUrl,
                };
              }
              return d;
            })
            .filter((d) => d.enabled),
        };
      }
    }

    const compiledModuleCss = layoutV2
      ? compileCanonicalModuleCss(
          layoutV2.customCss ?? "",
          new Set(layoutV2.modules.map((m) => m.instanceId)),
        )
      : null;

    return {
      hasCustomLayout: true,
      ...minted,
      revisionNumber: rev.revisionNumber,
      canvasBackground,
      profileAppearance,
      layoutV2,
      compiledModuleStyles: compiledModuleCss?.compiledStylesByInstance ?? null,
    };
  }

  async fetchInternalSandboxBundle(
    tokenHash: string,
    timestampHeader: string | undefined,
    signatureHeader: string | undefined,
    keyIdHeader?: string | undefined,
    now: Date = new Date(),
  ) {
    if (!/^[0-9a-f]{64}$/.test(tokenHash)) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_TOKEN_HASH",
        message: "Malformed bundle token hash.",
      });
    }

    const tsNum = Number.parseInt(timestampHeader ?? "", 10);
    const nowSec = Math.floor(now.getTime() / 1000);
    const keyId = (keyIdHeader ?? "v1").trim() || "v1";
    const keySecret = this.config.sandboxRenderSigningKeys[keyId];
    if (
      !keySecret ||
      !Number.isFinite(tsNum) ||
      Math.abs(nowSec - tsNum) > SANDBOX_SIG_MAX_SKEW_SEC ||
      !signatureHeader ||
      !/^[0-9a-f]{64}$/i.test(signatureHeader)
    ) {
      throw new AuthApiError({
        statusCode: HttpStatus.UNAUTHORIZED,
        code: "SANDBOX_SIGNATURE_INVALID",
        message: "Unauthorized sandbox bundle request.",
      });
    }

    // P4-REV-04: Canonical versioned HMAC-SHA256 verification supporting key rotation
    const expected = createHmac("sha256", keySecret)
      .update(`v1:${keyId}:${tsNum}:GET:${tokenHash}`)
      .digest("hex");

    const sigBuf = Buffer.from(signatureHeader.toLowerCase(), "hex");
    const expBuf = Buffer.from(expected, "hex");
    if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
      throw new AuthApiError({
        statusCode: HttpStatus.UNAUTHORIZED,
        code: "SANDBOX_SIGNATURE_INVALID",
        message: "Unauthorized sandbox bundle request.",
      });
    }

    const [bundle] = await this.dbHandle.db
      .select()
      .from(sandboxRenderBundles)
      .where(eq(sandboxRenderBundles.tokenHash, tokenHash))
      .limit(1);

    if (!bundle) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "BUNDLE_NOT_FOUND",
        message: "Render bundle not found.",
      });
    }

    // P4-REV-03: Fail closed if explicitly revoked or expired
    if (bundle.revokedAt || bundle.expiresAt.getTime() <= now.getTime()) {
      throw new AuthApiError({
        statusCode: HttpStatus.GONE,
        code: "BUNDLE_EXPIRED",
        message: "Render bundle has expired or been revoked.",
      });
    }

    // P4-REC-02: Fail closed if bundle was compiled under a stale security policy version
    if (bundle.securityPolicyVersion !== CURRENT_SECURITY_POLICY_VERSION) {
      throw new AuthApiError({
        statusCode: HttpStatus.GONE,
        code: "BUNDLE_POLICY_OUTDATED",
        message: "Render bundle security policy version is outdated.",
      });
    }

    // P5: Support community_layout_preview and admin_layout_preview bundles with live authorization re-checks
    if (bundle.sourceKind === "community_layout_preview") {
      if (!bundle.communityLayoutId) {
        throw new AuthApiError({
          statusCode: HttpStatus.GONE,
          code: "BUNDLE_REVOKED",
          message: "Community layout preview reference is missing.",
        });
      }
      const [cl] = await this.dbHandle.db
        .select({
          id: communityLayouts.id,
          status: communityLayouts.status,
          creatorUserId: communityLayouts.creatorUserId,
          publishedRevisionId: communityLayouts.publishedRevisionId,
        })
        .from(communityLayouts)
        .where(eq(communityLayouts.id, bundle.communityLayoutId))
        .limit(1);

      if (!cl || cl.status !== "published") {
        throw new AuthApiError({
          statusCode: HttpStatus.GONE,
          code: "BUNDLE_REVOKED",
          message: "Community layout is no longer published.",
        });
      }
      if (cl.creatorUserId) {
        const [author] = await this.dbHandle.db
          .select({ accountStatus: users.accountStatus })
          .from(users)
          .where(eq(users.id, cl.creatorUserId))
          .limit(1);
        if (!author || author.accountStatus !== "active") {
          throw new AuthApiError({
            statusCode: HttpStatus.GONE,
            code: "BUNDLE_REVOKED",
            message: "Community layout author is no longer active.",
          });
        }
        if (bundle.viewerUserId && bundle.viewerUserId !== cl.creatorUserId) {
          const [blockRow] = await this.dbHandle.db
            .select({ blockerUserId: userBlocks.blockerUserId })
            .from(userBlocks)
            .where(
              or(
                and(
                  eq(userBlocks.blockerUserId, bundle.viewerUserId),
                  eq(userBlocks.blockedUserId, cl.creatorUserId),
                ),
                and(
                  eq(userBlocks.blockerUserId, cl.creatorUserId),
                  eq(userBlocks.blockedUserId, bundle.viewerUserId),
                ),
              ),
            )
            .limit(1);
          if (blockRow) {
            throw new AuthApiError({
              statusCode: HttpStatus.GONE,
              code: "BUNDLE_REVOKED",
              message: "Community layout preview is unavailable due to a block.",
            });
          }
        }
      }
      if (bundle.communityLayoutRevisionId) {
        const [clRev] = await this.dbHandle.db
          .select({ status: communityLayoutRevisions.status })
          .from(communityLayoutRevisions)
          .where(eq(communityLayoutRevisions.id, bundle.communityLayoutRevisionId))
          .limit(1);
        if (!clRev || (clRev.status !== "approved" && clRev.status !== "published")) {
          throw new AuthApiError({
            statusCode: HttpStatus.GONE,
            code: "BUNDLE_REVOKED",
            message: "Community layout revision is no longer approved.",
          });
        }
      }
    } else if (bundle.sourceKind === "admin_layout_preview") {
      if (!bundle.ownerSessionId) {
        throw new AuthApiError({
          statusCode: HttpStatus.GONE,
          code: "BUNDLE_REVOKED",
          message: "Admin preview requires an active staff session.",
        });
      }
      const [sess] = await this.dbHandle.db
        .select({
          id: sessions.id,
          userId: sessions.userId,
          revokedAt: sessions.revokedAt,
          idleExpiresAt: sessions.idleExpiresAt,
          absoluteExpiresAt: sessions.absoluteExpiresAt,
          mfaVerifiedAt: sessions.mfaVerifiedAt,
        })
        .from(sessions)
        .where(eq(sessions.id, bundle.ownerSessionId))
        .limit(1);
      if (
        !sess ||
        sess.revokedAt ||
        !sess.mfaVerifiedAt ||
        sess.idleExpiresAt.getTime() <= now.getTime() ||
        sess.absoluteExpiresAt.getTime() <= now.getTime()
      ) {
        throw new AuthApiError({
          statusCode: HttpStatus.GONE,
          code: "BUNDLE_REVOKED",
          message: "Admin preview session has expired or been revoked.",
        });
      }
      const [staffUser] = await this.dbHandle.db
        .select({ accountStatus: users.accountStatus })
        .from(users)
        .where(eq(users.id, sess.userId))
        .limit(1);
      if (!staffUser || staffUser.accountStatus !== "active") {
        throw new AuthApiError({
          statusCode: HttpStatus.GONE,
          code: "BUNDLE_REVOKED",
          message: "Admin preview staff account is no longer active.",
        });
      }
      const [activeRole] = await this.dbHandle.db
        .select({ roleId: userRoles.roleId })
        .from(userRoles)
        .innerJoin(roles, eq(roles.id, userRoles.roleId))
        .where(and(eq(userRoles.userId, sess.userId), isNull(userRoles.revokedAt)))
        .limit(1);
      if (!activeRole) {
        throw new AuthApiError({
          statusCode: HttpStatus.GONE,
          code: "BUNDLE_REVOKED",
          message: "Admin preview staff role has been revoked.",
        });
      }
    } else {
      // P4-REV-03: Re-verify target user standing (suspension / termination immediately revokes render)
      if (!bundle.targetUserId) {
        throw new AuthApiError({
          statusCode: HttpStatus.GONE,
          code: "BUNDLE_REVOKED",
          message: "Render bundle target is missing.",
        });
      }
      const [targetUser] = await this.dbHandle.db
        .select({ id: users.id, accountStatus: users.accountStatus })
        .from(users)
        .where(eq(users.id, bundle.targetUserId))
        .limit(1);

      if (!targetUser || targetUser.accountStatus !== "active") {
        throw new AuthApiError({
          statusCode: HttpStatus.GONE,
          code: "BUNDLE_REVOKED",
          message: "Render bundle is no longer available.",
        });
      }
    }

    // P4-REC-01: Re-verify draft preview owner session unconditionally (fail closed if ownerSessionId is missing)
    if (bundle.sourceKind === "draft_preview") {
      if (!bundle.ownerSessionId) {
        throw new AuthApiError({
          statusCode: HttpStatus.GONE,
          code: "BUNDLE_REVOKED",
          message: "Preview session binding is missing.",
        });
      }
      const [sess] = await this.dbHandle.db
        .select({
          id: sessions.id,
          revokedAt: sessions.revokedAt,
          idleExpiresAt: sessions.idleExpiresAt,
          absoluteExpiresAt: sessions.absoluteExpiresAt,
        })
        .from(sessions)
        .where(eq(sessions.id, bundle.ownerSessionId))
        .limit(1);

      if (
        !sess ||
        sess.revokedAt ||
        sess.idleExpiresAt.getTime() <= now.getTime() ||
        sess.absoluteExpiresAt.getTime() <= now.getTime()
      ) {
        throw new AuthApiError({
          statusCode: HttpStatus.GONE,
          code: "BUNDLE_REVOKED",
          message: "Preview session is no longer active.",
        });
      }
    }

    // P4-REV-03: Re-verify live visibility, blocks, and live custom-layout pointer for published renders
    if (bundle.sourceKind === "published" && bundle.targetUserId) {
      const visibilityDecision = await this.visibilityPolicy.canViewProfile(
        bundle.targetUserId,
        bundle.viewerUserId,
      );
      if (!visibilityDecision.allowed) {
        throw new AuthApiError({
          statusCode: HttpStatus.GONE,
          code: "BUNDLE_REVOKED",
          message: "Render bundle is no longer authorized.",
        });
      }

      const [layout] = await this.dbHandle.db
        .select({
          hasCustomLayout: profileLayouts.hasCustomLayout,
          publishedRevisionId: profileLayouts.publishedRevisionId,
        })
        .from(profileLayouts)
        .where(eq(profileLayouts.userId, bundle.targetUserId))
        .limit(1);

      if (
        !layout ||
        !layout.hasCustomLayout ||
        !layout.publishedRevisionId ||
        (bundle.revisionId && layout.publishedRevisionId !== bundle.revisionId)
      ) {
        throw new AuthApiError({
          statusCode: HttpStatus.GONE,
          code: "BUNDLE_REVOKED",
          message: "Published layout is no longer active.",
        });
      }

      if (bundle.revisionId) {
        const [rev] = await this.dbHandle.db
          .select({ status: profileLayoutRevisions.status })
          .from(profileLayoutRevisions)
          .where(eq(profileLayoutRevisions.id, bundle.revisionId))
          .limit(1);
        if (!rev || rev.status !== "approved_published") {
          throw new AuthApiError({
            statusCode: HttpStatus.GONE,
            code: "BUNDLE_REVOKED",
            message: "Published layout revision is no longer approved.",
          });
        }
      }
    }

    // P4-REV-03: Re-verify referenced starter assets & custom media are still active & approved
    const refsArr = Array.isArray(bundle.assetRefsJson) ? bundle.assetRefsJson : [];
    const assetSlugs = refsArr
      .filter((r): r is string => typeof r === "string" && r.startsWith("asset:"))
      .map((r) => r.slice("asset:".length));
    const mediaIds = refsArr
      .filter((r): r is string => typeof r === "string" && r.startsWith("media:"))
      .map((r) => r.slice("media:".length));
    if (assetSlugs.length > 0 || mediaIds.length > 0) {
      const check = await this.assetsService.resolveAndVerifyEntitlements({
        ownerUserId: bundle.targetUserId ?? "00000000-0000-0000-0000-000000000000",
        assetSlugs,
        mediaIds,
        strictPublish: false,
      });
      if (check.invalidAssetSlugs.length > 0 || check.unapprovedMediaIds.length > 0) {
        throw new AuthApiError({
          statusCode: HttpStatus.GONE,
          code: "BUNDLE_ASSET_REVOKED",
          message: "One or more assets referenced by this layout have been revoked.",
        });
      }
    }

    const contentHash = computeBundleHash(
      bundle.securityPolicyVersion,
      bundle.sanitizedHtml,
      bundle.sanitizedCss,
    );

    return {
      sanitizedHtml: bundle.sanitizedHtml,
      sanitizedCss: bundle.sanitizedCss,
      securityPolicyVersion: bundle.securityPolicyVersion,
      contentHash,
      sourceKind: bundle.sourceKind,
    };
  }
}
