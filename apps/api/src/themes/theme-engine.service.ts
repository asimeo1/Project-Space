import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { HttpStatus } from "@nestjs/common";
import {
  globalThemeAssets,
  globalThemes,
  globalThemeVersions,
  userAppearancePreferences,
} from "@retro-social/db";
import { and, asc, eq, type DbHandle } from "@retro-social/db/client";
import {
  CUSTOMIZATION_OPTIONS_BY_THEME,
  getDefaultAppearancePreferences,
  OFFICIAL_ENVIRONMENTS,
  OFFICIAL_ENVIRONMENTS_BY_THEME,
  OFFICIAL_THEMES,
  OFFICIAL_THEMES_BY_KEY,
  parseAppearanceCookie,
  resolveGuestVsAccountPreferences,
  serializeAppearanceCookie,
  THEME_FONT_REGISTRY,
  ThemeKeySchema,
  ThemeManifestV1Schema,
  validateAndResolveAppearance,
  type AppearancePreferences,
  type AvailabilityStatus,
  type ThemeAssetRecord,
  type ThemeKey,
  type ThemeManifestV1,
} from "@retro-social/themes";
import { validateThemeAssetBinary, type AllowedThemeAssetMime } from "@retro-social/themes/server";
import { AuthApiError } from "../auth/auth.errors.js";

function resolveStaticThemeAssetsDir(): string {
  const candidates = [
    path.resolve(process.cwd(), "apps/web/public/theme-assets"),
    path.resolve(process.cwd(), "../web/public/theme-assets"),
    path.resolve(process.cwd(), "../../apps/web/public/theme-assets"),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(dir)) return dir;
  }
  return candidates[0]!;
}

interface DiskAssetManifestEntry {
  assetKey: string;
  themeKey: ThemeKey;
  environmentKey: string | null;
  category: ThemeAssetRecord["category"];
  department: ThemeAssetRecord["department"];
  slot: string;
  relativePath?: string;
  publicUrl?: string;
  mimeType: AllowedThemeAssetMime;
  sha256: string;
  byteLength: number;
  width: number | null;
  height: number | null;
  altText: string;
  decorative: boolean;
  licenseSpdx: string;
  provenanceSummary: string;
  productionLane: ThemeAssetRecord["productionLane"];
  countsAsDistinctOriginal: boolean;
  visualReviewStatus: ThemeAssetRecord["visualReviewStatus"];
  availabilityStatus?: AvailabilityStatus;
  cachePolicy?: "revalidated_short" | "content_addressed_manifest";
}

function sha256Json(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function loadDiskFeasibilityAssets(): DiskAssetManifestEntry[] {
  const manifestPath = path.join(resolveStaticThemeAssetsDir(), "manifest.json");
  if (!fs.existsSync(manifestPath)) {
    return [];
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as {
      assets?: DiskAssetManifestEntry[];
    };
    return Array.isArray(parsed.assets) ? parsed.assets : [];
  } catch {
    return [];
  }
}

export class ThemeEngineService {
  private seededPromise: Promise<void> | null = null;

  constructor(private readonly dbHandle: DbHandle) {}

  /**
   * Idempotently ensures all 12 foundational themes, initial versions, and any verified
   * first-party feasibility slice assets exist in PostgreSQL (`app.global_themes*`).
   * Never marks provisional themes or unreviewed assets as approved for production.
   */
  async ensureCatalogSeeded(): Promise<void> {
    const existing = await this.dbHandle.db
      .select({ themeKey: globalThemes.themeKey })
      .from(globalThemes)
      .limit(1);
    if (existing.length > 0 && this.seededPromise) {
      return this.seededPromise;
    }
    this.seededPromise = this.runSeedInternal().catch((err) => {
      this.seededPromise = null;
      throw err;
    });
    return this.seededPromise;
  }

  private async runSeedInternal(): Promise<void> {
    const now = new Date();
    for (const theme of OFFICIAL_THEMES) {
      await this.dbHandle.db
        .insert(globalThemes)
        .values({
          themeKey: theme.key,
          workingName: theme.workingName,
          era: theme.era,
          polarity: theme.polarity,
          defaultEnvironmentKey: theme.defaultEnvironmentKey,
          availabilityStatus: "active",
          approvedForProduction: false,
          isFree: true,
          entitlementTier: theme.entitlementTier,
          provisionalCapacity: theme.provisionalAssetCapacity,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing();
    }

    const diskAssets = loadDiskFeasibilityAssets();
    for (const asset of diskAssets) {
      const storageKey =
        asset.relativePath ||
        (asset.publicUrl ? asset.publicUrl.replace(/^\/theme-assets\//, "") : "");
      if (!storageKey) {
        continue;
      }
      await this.dbHandle.db
        .insert(globalThemeAssets)
        .values({
          assetKey: asset.assetKey,
          themeKey: asset.themeKey,
          environmentKey: asset.environmentKey,
          category: asset.category,
          department: asset.department,
          slot: asset.slot,
          storageKey,
          mimeType: asset.mimeType,
          sha256Hash: asset.sha256,
          byteLength: asset.byteLength,
          width: asset.width,
          height: asset.height,
          altText: asset.altText,
          decorative: asset.decorative,
          licenseSpdx: asset.licenseSpdx,
          provenanceJson: {
            summary: asset.provenanceSummary,
            lane: asset.productionLane,
          },
          productionLane: asset.productionLane,
          countsAsDistinctOriginal: asset.countsAsDistinctOriginal,
          visualReviewStatus: asset.visualReviewStatus,
          availabilityStatus: asset.availabilityStatus ?? "active",
          cachePolicy: asset.cachePolicy ?? "revalidated_short",
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing();
    }

    for (const theme of OFFICIAL_THEMES) {
      const existingVersions = await this.dbHandle.db
        .select({ id: globalThemeVersions.id })
        .from(globalThemeVersions)
        .where(eq(globalThemeVersions.themeKey, theme.key))
        .limit(1);

      if (existingVersions.length === 0) {
        const manifest = await this.buildManifestObject(
          theme.key,
          "v1.0.0-feasibility",
          "active",
          false,
        );
        const [inserted] = await this.dbHandle.db
          .insert(globalThemeVersions)
          .values({
            themeKey: theme.key,
            versionTag: "v1.0.0-feasibility",
            manifestSha256: manifest.manifestSha256,
            manifestJson: manifest,
            reviewStatus: "pending_owner_review",
            isActive: true,
            changeNotes: "Initial Phase 9.5 theme manifest (provisional, pending owner review)",
            createdAt: now,
            updatedAt: now,
          })
          .onConflictDoNothing()
          .returning({ id: globalThemeVersions.id });

        if (inserted) {
          await this.dbHandle.db
            .update(globalThemes)
            .set({ activeVersionId: inserted.id, updatedAt: now })
            .where(eq(globalThemes.themeKey, theme.key));
        }
      }
    }
  }

  async getLiveThemeAvailabilityMap(): Promise<Partial<Record<ThemeKey, AvailabilityStatus>>> {
    await this.ensureCatalogSeeded();
    const rows = await this.dbHandle.db
      .select({
        themeKey: globalThemes.themeKey,
        availabilityStatus: globalThemes.availabilityStatus,
      })
      .from(globalThemes);

    const map: Partial<Record<ThemeKey, AvailabilityStatus>> = {};
    for (const row of rows) {
      const parsed = ThemeKeySchema.safeParse(row.themeKey);
      if (parsed.success) {
        map[parsed.data] = row.availabilityStatus as AvailabilityStatus;
      }
    }
    return map;
  }

  async buildManifestObject(
    themeKey: ThemeKey,
    versionTag: string,
    availabilityStatus: AvailabilityStatus,
    approvedForProduction: boolean,
  ): Promise<ThemeManifestV1> {
    const theme = OFFICIAL_THEMES_BY_KEY[themeKey];
    const envs = OFFICIAL_ENVIRONMENTS_BY_THEME[themeKey].map((e) => e.key);
    const rows = await this.dbHandle.db
      .select()
      .from(globalThemeAssets)
      .where(
        and(
          eq(globalThemeAssets.themeKey, themeKey),
          eq(globalThemeAssets.availabilityStatus, "active"),
        ),
      )
      .orderBy(asc(globalThemeAssets.assetKey));

    const assets: ThemeAssetRecord[] = rows.map((row) => ({
      assetKey: row.assetKey,
      themeKey,
      environmentKey: row.environmentKey,
      category: row.category as ThemeAssetRecord["category"],
      department: row.department as ThemeAssetRecord["department"],
      slot: row.slot,
      mimeType: row.mimeType as AllowedThemeAssetMime,
      sha256: row.sha256Hash,
      byteLength: row.byteLength,
      width: row.width,
      height: row.height,
      altText: row.altText,
      decorative: row.decorative,
      licenseSpdx: row.licenseSpdx,
      provenanceSummary:
        typeof (row.provenanceJson as { summary?: unknown })?.summary === "string"
          ? String((row.provenanceJson as { summary: string }).summary)
          : "First-party theme asset",
      productionLane: row.productionLane as ThemeAssetRecord["productionLane"],
      countsAsDistinctOriginal: row.countsAsDistinctOriginal,
      visualReviewStatus: row.visualReviewStatus as ThemeAssetRecord["visualReviewStatus"],
      availabilityStatus: row.availabilityStatus as AvailabilityStatus,
      cachePolicy: row.cachePolicy as "revalidated_short" | "content_addressed_manifest",
      publicUrl: `/api/themes/assets/${encodeURIComponent(row.assetKey)}/file?v=${row.sha256Hash.slice(0, 12)}`,
    }));

    const basePayload = {
      schemaVersion: "1.0.0" as const,
      themeKey,
      versionTag,
      availabilityStatus,
      approvedForProduction,
      isFree: true,
      entitlementTier: theme.entitlementTier,
      defaultEnvironmentKey: theme.defaultEnvironmentKey,
      environments: envs,
      assets,
    };

    const manifestSha256 = sha256Json(basePayload);
    const full: ThemeManifestV1 = {
      ...basePayload,
      manifestSha256,
      updatedAt: new Date().toISOString(),
    };
    return ThemeManifestV1Schema.parse(full);
  }

  async listPublicCatalog() {
    await this.ensureCatalogSeeded();
    const dbThemes = await this.dbHandle.db.select().from(globalThemes);
    const byKey = new Map(dbThemes.map((t) => [t.themeKey, t]));

    return {
      themes: OFFICIAL_THEMES.map((theme) => {
        const dbRow = byKey.get(theme.key);
        return {
          ...theme,
          availabilityStatus: (dbRow?.availabilityStatus ?? "active") as AvailabilityStatus,
          approvedForProduction: Boolean(dbRow?.approvedForProduction ?? false),
        };
      }),
      environments: OFFICIAL_ENVIRONMENTS,
      fonts: THEME_FONT_REGISTRY,
      customizationByTheme: CUSTOMIZATION_OPTIONS_BY_THEME,
      honestCacheAndRevocationNotice:
        "Active theme manifests use short revalidated caching (max-age=60, must-revalidate) with ETag. Revoked assets immediately return 410 Gone at origin and are removed from active manifests; CDN purges cannot clear already-cached user browser disk files.",
    };
  }

  async getActiveManifest(
    rawThemeKey: string,
  ): Promise<{ manifest: ThemeManifestV1; etag: string }> {
    await this.ensureCatalogSeeded();
    const parsed = ThemeKeySchema.safeParse(rawThemeKey);
    if (!parsed.success) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "THEME_NOT_FOUND",
        message: "Unknown theme key.",
      });
    }

    const [themeRow] = await this.dbHandle.db
      .select()
      .from(globalThemes)
      .where(eq(globalThemes.themeKey, parsed.data))
      .limit(1);

    if (!themeRow) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "THEME_NOT_FOUND",
        message: "Theme not found.",
      });
    }

    const [activeVer] = await this.dbHandle.db
      .select()
      .from(globalThemeVersions)
      .where(
        and(eq(globalThemeVersions.themeKey, parsed.data), eq(globalThemeVersions.isActive, true)),
      )
      .limit(1);

    const versionTag = activeVer?.versionTag ?? "v1.0.0-feasibility";
    const manifest = await this.buildManifestObject(
      parsed.data,
      versionTag,
      themeRow.availabilityStatus as AvailabilityStatus,
      themeRow.approvedForProduction,
    );

    const etag = `"${manifest.themeKey}-${manifest.manifestSha256.slice(0, 16)}"`;
    return { manifest, etag };
  }

  /**
   * Streams a verified first-party theme asset with live revocation enforcement & SHA-256 verification.
   * Never exposes private master vault storage paths.
   */
  async getThemeAssetBinary(assetKey: string): Promise<{
    buffer: Buffer;
    mimeType: AllowedThemeAssetMime;
    sha256: string;
    etag: string;
    cacheControl: string;
  }> {
    await this.ensureCatalogSeeded();
    const [asset] = await this.dbHandle.db
      .select()
      .from(globalThemeAssets)
      .where(eq(globalThemeAssets.assetKey, assetKey))
      .limit(1);

    if (!asset) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "THEME_ASSET_NOT_FOUND",
        message: "Theme asset not found.",
      });
    }

    const [parentTheme] = await this.dbHandle.db
      .select({ availabilityStatus: globalThemes.availabilityStatus })
      .from(globalThemes)
      .where(eq(globalThemes.themeKey, asset.themeKey))
      .limit(1);

    if (
      asset.availabilityStatus === "revoked" ||
      asset.visualReviewStatus === "revoked" ||
      parentTheme?.availabilityStatus === "revoked"
    ) {
      throw new AuthApiError({
        statusCode: HttpStatus.GONE,
        code: "THEME_ASSET_REVOKED",
        message: "This theme asset has been revoked and is no longer available.",
      });
    }

    if (asset.availabilityStatus !== "active") {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "THEME_ASSET_UNAVAILABLE",
        message: "Theme asset is currently disabled.",
      });
    }

    // Resolve strictly inside the approved first-party derivative directory (never path traversal, never vault!)
    const staticDir = resolveStaticThemeAssetsDir();
    const safeRel = asset.storageKey.replace(/^\/+/, "");
    const resolvedPath = path.resolve(staticDir, safeRel);
    const relCheck = path.relative(staticDir, resolvedPath);
    if (relCheck.startsWith("..") || path.isAbsolute(relCheck) || !fs.existsSync(resolvedPath)) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "THEME_ASSET_BINARY_MISSING",
        message: "Theme asset derivative is unavailable.",
      });
    }

    const buffer = fs.readFileSync(resolvedPath);
    const check = validateThemeAssetBinary(buffer, {
      expectedMime: asset.mimeType as AllowedThemeAssetMime,
      expectedSha256: asset.sha256Hash,
      maxBytes: 2_097_152,
    });
    if (!check.valid) {
      throw new AuthApiError({
        statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
        code: "THEME_ASSET_INTEGRITY_FAILED",
        message: "Theme asset failed live integrity verification.",
      });
    }

    const cacheControl =
      asset.cachePolicy === "content_addressed_manifest"
        ? "public, max-age=86400, must-revalidate"
        : "public, max-age=300, must-revalidate";

    return {
      buffer,
      mimeType: asset.mimeType as AllowedThemeAssetMime,
      sha256: check.sha256,
      etag: `"${check.sha256.slice(0, 20)}"`,
      cacheControl,
    };
  }

  async getAppearancePreferences(userId: string | null, rawGuestCookie: string | undefined) {
    const themeAvailability = await this.getLiveThemeAvailabilityMap();

    if (!userId) {
      const guestResolved = parseAppearanceCookie(rawGuestCookie, { themeAvailability });
      return {
        authenticated: false,
        preferences: guestResolved.effective,
        resolution: {
          winner: "guest" as const,
          fellBackToDefault: guestResolved.fellBackToDefault,
          fallbackReason: guestResolved.fallbackReason,
          accessibilityPreserved: guestResolved.accessibilityPreserved,
          hasConflict: false,
          notice: guestResolved.fallbackReason,
        },
        serializedCookie: serializeAppearanceCookie(guestResolved.effective),
      };
    }

    const [row] = await this.dbHandle.db
      .select()
      .from(userAppearancePreferences)
      .where(eq(userAppearancePreferences.userId, userId))
      .limit(1);

    const accountPrefs: AppearancePreferences | null = row
      ? {
          themeKey: row.themeKey as ThemeKey,
          environmentKey: row.environmentKey,
          backgroundKey: row.backgroundKey,
          patternKey: row.patternKey,
          textureKey: row.textureKey,
          overlayKey: row.overlayKey,
          ornamentPackKey: row.ornamentPackKey,
          bodyFontKey: row.bodyFontKey,
          headingFontKey: row.headingFontKey,
          textScale: row.textScale as AppearancePreferences["textScale"],
          decorationIntensity:
            row.decorationIntensity as AppearancePreferences["decorationIntensity"],
          ambientAnimationsEnabled: row.ambientAnimationsEnabled,
          interactionAnimationsEnabled: row.interactionAnimationsEnabled,
          customCursorEnabled: row.customCursorEnabled,
          soundEffectsEnabled: row.soundEffectsEnabled,
          reducedMotionMode: row.reducedMotionMode as AppearancePreferences["reducedMotionMode"],
          highContrastMode: row.highContrastMode as AppearancePreferences["highContrastMode"],
        }
      : null;

    const parsedGuest = rawGuestCookie
      ? parseAppearanceCookie(rawGuestCookie, { themeAvailability }).effective
      : null;

    const resolvedConflict = resolveGuestVsAccountPreferences({
      accountPreferences: accountPrefs,
      accountHasCustomSaved: Boolean(row?.hasCustomSaved),
      guestPreferences: parsedGuest as unknown as Record<string, unknown> | null,
      validationOptions: { themeAvailability },
    });

    const availabilityCheck = validateAndResolveAppearance(resolvedConflict.effective, {
      themeAvailability,
    });

    // If account had untouched defaults and guest had valid customized preferences, persist them cleanly
    if (resolvedConflict.winner === "guest_adopted") {
      await this.upsertUserPreferences(userId, availabilityCheck.effective, true);
    }

    return {
      authenticated: true,
      preferences: availabilityCheck.effective,
      resolution: {
        winner: resolvedConflict.winner,
        fellBackToDefault: availabilityCheck.fellBackToDefault,
        fallbackReason: availabilityCheck.fallbackReason,
        accessibilityPreserved: availabilityCheck.accessibilityPreserved,
        hasConflict: resolvedConflict.hasConflict,
        notice: availabilityCheck.fallbackReason ?? resolvedConflict.notice,
      },
      serializedCookie: serializeAppearanceCookie(availabilityCheck.effective),
    };
  }

  async saveUserAppearancePreferences(userId: string, patch: Partial<Record<string, unknown>>) {
    const themeAvailability = await this.getLiveThemeAvailabilityMap();
    const [existing] = await this.dbHandle.db
      .select()
      .from(userAppearancePreferences)
      .where(eq(userAppearancePreferences.userId, userId))
      .limit(1);

    const merged: Record<string, unknown> = {
      ...(existing
        ? {
            themeKey: existing.themeKey,
            environmentKey: existing.environmentKey,
            backgroundKey: existing.backgroundKey,
            patternKey: existing.patternKey,
            textureKey: existing.textureKey,
            overlayKey: existing.overlayKey,
            ornamentPackKey: existing.ornamentPackKey,
            bodyFontKey: existing.bodyFontKey,
            headingFontKey: existing.headingFontKey,
            textScale: existing.textScale,
            decorationIntensity: existing.decorationIntensity,
            ambientAnimationsEnabled: existing.ambientAnimationsEnabled,
            interactionAnimationsEnabled: existing.interactionAnimationsEnabled,
            customCursorEnabled: existing.customCursorEnabled,
            soundEffectsEnabled: existing.soundEffectsEnabled,
            reducedMotionMode: existing.reducedMotionMode,
            highContrastMode: existing.highContrastMode,
          }
        : getDefaultAppearancePreferences("classic")),
      ...patch,
    };

    const resolved = validateAndResolveAppearance(merged, { themeAvailability });
    await this.upsertUserPreferences(userId, resolved.effective, true);

    return {
      authenticated: true,
      preferences: resolved.effective,
      fellBackToDefault: resolved.fellBackToDefault,
      fallbackReason: resolved.fallbackReason,
      adjustedFields: resolved.adjustedFields,
      serializedCookie: serializeAppearanceCookie(resolved.effective),
    };
  }

  async resetUserAppearancePreferences(userId: string) {
    const defaults = getDefaultAppearancePreferences("classic");
    await this.upsertUserPreferences(userId, defaults, false);
    return {
      authenticated: true,
      preferences: defaults,
      serializedCookie: serializeAppearanceCookie(defaults),
    };
  }

  private async upsertUserPreferences(
    userId: string,
    prefs: AppearancePreferences,
    hasCustomSaved: boolean,
  ): Promise<void> {
    const now = new Date();
    await this.dbHandle.db
      .insert(userAppearancePreferences)
      .values({
        userId,
        themeKey: prefs.themeKey,
        environmentKey: prefs.environmentKey,
        backgroundKey: prefs.backgroundKey,
        patternKey: prefs.patternKey,
        textureKey: prefs.textureKey,
        overlayKey: prefs.overlayKey,
        ornamentPackKey: prefs.ornamentPackKey,
        bodyFontKey: prefs.bodyFontKey,
        headingFontKey: prefs.headingFontKey,
        textScale: prefs.textScale,
        decorationIntensity: prefs.decorationIntensity,
        ambientAnimationsEnabled: prefs.ambientAnimationsEnabled,
        interactionAnimationsEnabled: prefs.interactionAnimationsEnabled,
        customCursorEnabled: prefs.customCursorEnabled,
        soundEffectsEnabled: prefs.soundEffectsEnabled,
        reducedMotionMode: prefs.reducedMotionMode,
        highContrastMode: prefs.highContrastMode,
        hasCustomSaved,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: userAppearancePreferences.userId,
        set: {
          themeKey: prefs.themeKey,
          environmentKey: prefs.environmentKey,
          backgroundKey: prefs.backgroundKey,
          patternKey: prefs.patternKey,
          textureKey: prefs.textureKey,
          overlayKey: prefs.overlayKey,
          ornamentPackKey: prefs.ornamentPackKey,
          bodyFontKey: prefs.bodyFontKey,
          headingFontKey: prefs.headingFontKey,
          textScale: prefs.textScale,
          decorationIntensity: prefs.decorationIntensity,
          ambientAnimationsEnabled: prefs.ambientAnimationsEnabled,
          interactionAnimationsEnabled: prefs.interactionAnimationsEnabled,
          customCursorEnabled: prefs.customCursorEnabled,
          soundEffectsEnabled: prefs.soundEffectsEnabled,
          reducedMotionMode: prefs.reducedMotionMode,
          highContrastMode: prefs.highContrastMode,
          hasCustomSaved,
          updatedAt: now,
        },
      });
  }
}
