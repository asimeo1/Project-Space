import { HttpStatus } from "@nestjs/common";
import {
  globalThemeAssets,
  globalThemes,
  globalThemeVersions,
  themeAdminActions,
} from "@retro-social/db";
import {
  and,
  asc,
  desc,
  eq,
  recordAuditLog,
  withTransaction,
  type DbHandle,
} from "@retro-social/db/client";
import {
  AvailabilityStatusSchema,
  ThemeKeySchema,
  type AvailabilityStatus,
} from "@retro-social/themes";
import { AuthApiError } from "../auth/auth.errors.js";
import { RbacService, type RbacRequestContext } from "../rbac/rbac.service.js";
import type { CdnPurgeAdapter } from "./cdn-purge.adapter.js";
import { ThemeEngineService } from "./theme-engine.service.js";

export interface ThemeAdminActor {
  userId: string;
  sessionId: string;
  privilegeTier: string;
  mfaVerifiedAt: Date | null;
  lastStepUpAt?: Date | null;
  requestId: string;
}

function requireReason(reason: unknown): string {
  const clean = typeof reason === "string" ? reason.trim() : "";
  if (clean.length < 5 || clean.length > 500) {
    throw new AuthApiError({
      statusCode: HttpStatus.BAD_REQUEST,
      code: "THEME_ADMIN_REASON_REQUIRED",
      message: "A documented reason between 5 and 500 characters is required.",
    });
  }
  return clean;
}

export class ThemeAdminService {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly rbacService: RbacService,
    private readonly themeEngine: ThemeEngineService,
    private readonly cdnPurge: CdnPurgeAdapter,
  ) {}

  private async requireAuth(
    actor: ThemeAdminActor,
    requirement: { permission: string; requireStepUp?: boolean },
  ) {
    const sessionLike = {
      userId: actor.userId,
      sessionId: actor.sessionId,
      sessionPrivilegeTier: actor.privilegeTier,
      privilegeTier: actor.privilegeTier,
      mfaVerifiedAt: actor.mfaVerifiedAt,
      lastStepUpAt: actor.lastStepUpAt ?? null,
    } as unknown as Parameters<RbacService["assertAuthorized"]>[0];

    const ctx: RbacRequestContext = {
      requestId: actor.requestId,
      ip: "internal",
      countryApprox: null,
    };

    return this.rbacService.assertAuthorized(
      sessionLike,
      requirement as Parameters<RbacService["assertAuthorized"]>[1],
      ctx,
    );
  }

  async getOverview(actor: ThemeAdminActor) {
    await this.requireAuth(actor, { permission: "themes.overview.read" });
    await this.themeEngine.ensureCatalogSeeded();

    const [themes, versions, assets, audit] = await Promise.all([
      this.dbHandle.db.select().from(globalThemes).orderBy(asc(globalThemes.themeKey)),
      this.dbHandle.db
        .select()
        .from(globalThemeVersions)
        .orderBy(desc(globalThemeVersions.createdAt)),
      this.dbHandle.db
        .select({
          assetKey: globalThemeAssets.assetKey,
          themeKey: globalThemeAssets.themeKey,
          environmentKey: globalThemeAssets.environmentKey,
          category: globalThemeAssets.category,
          department: globalThemeAssets.department,
          slot: globalThemeAssets.slot,
          mimeType: globalThemeAssets.mimeType,
          sha256Hash: globalThemeAssets.sha256Hash,
          byteLength: globalThemeAssets.byteLength,
          width: globalThemeAssets.width,
          height: globalThemeAssets.height,
          licenseSpdx: globalThemeAssets.licenseSpdx,
          provenanceJson: globalThemeAssets.provenanceJson,
          productionLane: globalThemeAssets.productionLane,
          countsAsDistinctOriginal: globalThemeAssets.countsAsDistinctOriginal,
          visualReviewStatus: globalThemeAssets.visualReviewStatus,
          availabilityStatus: globalThemeAssets.availabilityStatus,
          cachePolicy: globalThemeAssets.cachePolicy,
          revokedAt: globalThemeAssets.revokedAt,
          revokeReason: globalThemeAssets.revokeReason,
          updatedAt: globalThemeAssets.updatedAt,
        })
        .from(globalThemeAssets)
        .orderBy(asc(globalThemeAssets.themeKey), asc(globalThemeAssets.assetKey)),
      this.dbHandle.db
        .select()
        .from(themeAdminActions)
        .orderBy(desc(themeAdminActions.createdAt))
        .limit(40),
    ]);

    return {
      themes,
      versions,
      assets,
      recentAuditActions: audit,
      recentCdnPurges: this.cdnPurge.getRecentPurges(20),
      securityBoundaries: {
        masterVaultPathsExposed: false,
        isolatedFromUserMedia: true,
        isolatedFromProfileStudio: true,
      },
    };
  }

  async setThemeAvailability(
    actor: ThemeAdminActor,
    rawThemeKey: string,
    body: { availabilityStatus: AvailabilityStatus; reason: string },
  ) {
    await this.requireAuth(actor, { permission: "themes.manage", requireStepUp: true });
    await this.themeEngine.ensureCatalogSeeded();

    const parsedKey = ThemeKeySchema.safeParse(rawThemeKey);
    const parsedStatus = AvailabilityStatusSchema.safeParse(body.availabilityStatus);
    const reason = requireReason(body.reason);

    if (!parsedKey.success || !parsedStatus.success) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_THEME_AVAILABILITY_INPUT",
        message: "Invalid themeKey or availabilityStatus.",
      });
    }

    if (parsedKey.data === "classic" && parsedStatus.data !== "active") {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "CLASSIC_BASELINE_PROTECTED",
        message:
          "Project Space Classic is the mandatory fallback baseline and cannot be disabled or revoked.",
      });
    }

    const now = new Date();
    const updated = await withTransaction(this.dbHandle.db, async (tx) => {
      const [before] = await tx
        .select()
        .from(globalThemes)
        .where(eq(globalThemes.themeKey, parsedKey.data))
        .limit(1);
      if (!before) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "THEME_NOT_FOUND",
          message: "Theme not found.",
        });
      }

      const [after] = await tx
        .update(globalThemes)
        .set({
          availabilityStatus: parsedStatus.data,
          updatedAt: now,
        })
        .where(eq(globalThemes.themeKey, parsedKey.data))
        .returning();

      const auditRow = await recordAuditLog(tx, {
        actorUserId: actor.userId,
        category: "theme.availability.updated",
        outcome: "success",
        requestId: actor.requestId,
        meta: {
          themeKey: parsedKey.data,
          beforeStatus: before.availabilityStatus,
          afterStatus: parsedStatus.data,
          reason,
        },
      });

      await tx.insert(themeAdminActions).values({
        actorUserId: actor.userId,
        actionType: "theme.availability.updated",
        targetThemeKey: parsedKey.data,
        beforeJson: { availabilityStatus: before.availabilityStatus },
        afterJson: { availabilityStatus: parsedStatus.data },
        reason,
        auditLogId: auditRow.id,
        createdAt: now,
      });

      return after!;
    });

    const purgeEvent = await this.cdnPurge.purgeSurrogateKeys({
      surrogateKeys: [`theme-manifest:${parsedKey.data}`, "theme-catalog"],
      reason: `theme_availability:${parsedStatus.data}:${reason}`,
      actorUserId: actor.userId,
    });

    return { theme: updated, purgeEvent };
  }

  async activateOrRollbackVersion(
    actor: ThemeAdminActor,
    rawThemeKey: string,
    body: { versionId: string; reason: string },
  ) {
    await this.requireAuth(actor, { permission: "themes.manage", requireStepUp: true });
    await this.themeEngine.ensureCatalogSeeded();

    const parsedKey = ThemeKeySchema.safeParse(rawThemeKey);
    const reason = requireReason(body.reason);
    if (!parsedKey.success || !body.versionId) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_THEME_VERSION_INPUT",
        message: "Valid themeKey and versionId are required.",
      });
    }

    const now = new Date();
    const result = await withTransaction(this.dbHandle.db, async (tx) => {
      const [targetVersion] = await tx
        .select()
        .from(globalThemeVersions)
        .where(
          and(
            eq(globalThemeVersions.id, body.versionId),
            eq(globalThemeVersions.themeKey, parsedKey.data),
          ),
        )
        .limit(1);

      if (!targetVersion) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "THEME_VERSION_NOT_FOUND",
          message: "Theme version not found for this theme.",
        });
      }

      const [prevActive] = await tx
        .select()
        .from(globalThemeVersions)
        .where(
          and(
            eq(globalThemeVersions.themeKey, parsedKey.data),
            eq(globalThemeVersions.isActive, true),
          ),
        )
        .limit(1);

      await tx
        .update(globalThemeVersions)
        .set({ isActive: false, updatedAt: now })
        .where(eq(globalThemeVersions.themeKey, parsedKey.data));

      const [activated] = await tx
        .update(globalThemeVersions)
        .set({ isActive: true, reviewedByUserId: actor.userId, updatedAt: now })
        .where(eq(globalThemeVersions.id, targetVersion.id))
        .returning();

      await tx
        .update(globalThemes)
        .set({ activeVersionId: targetVersion.id, updatedAt: now })
        .where(eq(globalThemes.themeKey, parsedKey.data));

      const auditRow = await recordAuditLog(tx, {
        actorUserId: actor.userId,
        category: "theme.version.activated",
        outcome: "success",
        requestId: actor.requestId,
        meta: {
          themeKey: parsedKey.data,
          previousVersionId: prevActive?.id ?? null,
          newVersionId: targetVersion.id,
          versionTag: targetVersion.versionTag,
          reason,
        },
      });

      await tx.insert(themeAdminActions).values({
        actorUserId: actor.userId,
        actionType: "theme.version.activated",
        targetThemeKey: parsedKey.data,
        beforeJson: {
          activeVersionId: prevActive?.id ?? null,
          versionTag: prevActive?.versionTag ?? null,
        },
        afterJson: { activeVersionId: targetVersion.id, versionTag: targetVersion.versionTag },
        reason,
        auditLogId: auditRow.id,
        createdAt: now,
      });

      return activated!;
    });

    const purgeEvent = await this.cdnPurge.purgeSurrogateKeys({
      surrogateKeys: [`theme-manifest:${parsedKey.data}`],
      reason: `theme_version_switch:${result.versionTag}:${reason}`,
      actorUserId: actor.userId,
    });

    return { version: result, purgeEvent };
  }

  async revokeThemeAsset(actor: ThemeAdminActor, assetKey: string, body: { reason: string }) {
    await this.requireAuth(actor, { permission: "themes.assets.revoke", requireStepUp: true });
    await this.themeEngine.ensureCatalogSeeded();
    const reason = requireReason(body.reason);
    const now = new Date();

    const updated = await withTransaction(this.dbHandle.db, async (tx) => {
      const [before] = await tx
        .select()
        .from(globalThemeAssets)
        .where(eq(globalThemeAssets.assetKey, assetKey))
        .limit(1);

      if (!before) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "THEME_ASSET_NOT_FOUND",
          message: "Theme asset not found.",
        });
      }

      const [after] = await tx
        .update(globalThemeAssets)
        .set({
          availabilityStatus: "revoked",
          visualReviewStatus: "revoked",
          revokedAt: now,
          revokeReason: reason,
          updatedAt: now,
        })
        .where(eq(globalThemeAssets.assetKey, assetKey))
        .returning();

      const auditRow = await recordAuditLog(tx, {
        actorUserId: actor.userId,
        category: "theme.asset.revoked",
        outcome: "success",
        requestId: actor.requestId,
        meta: {
          assetKey,
          themeKey: before.themeKey,
          previousStatus: before.availabilityStatus,
          reason,
        },
      });

      await tx.insert(themeAdminActions).values({
        actorUserId: actor.userId,
        actionType: "theme.asset.revoked",
        targetThemeKey: before.themeKey,
        targetAssetKey: assetKey,
        beforeJson: {
          availabilityStatus: before.availabilityStatus,
          visualReviewStatus: before.visualReviewStatus,
        },
        afterJson: {
          availabilityStatus: "revoked",
          visualReviewStatus: "revoked",
        },
        reason,
        auditLogId: auditRow.id,
        createdAt: now,
      });

      return after!;
    });

    const purgeEvent = await this.cdnPurge.purgeSurrogateKeys({
      surrogateKeys: [`theme-asset:${assetKey}`, `theme-manifest:${updated.themeKey}`],
      reason: `asset_revoked:${reason}`,
      actorUserId: actor.userId,
    });

    return { asset: updated, purgeEvent };
  }

  async listAuditActions(actor: ThemeAdminActor, limit = 80) {
    await this.requireAuth(actor, { permission: "themes.audit.read" });
    const bounded = Math.max(1, Math.min(limit, 200));
    const items = await this.dbHandle.db
      .select()
      .from(themeAdminActions)
      .orderBy(desc(themeAdminActions.createdAt))
      .limit(bounded);
    return { items };
  }
}
