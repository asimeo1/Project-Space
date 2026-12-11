import { z } from "zod";
import {
  ASSET_CATEGORIES,
  DEPARTMENT_KEYS,
  ORNAMENT_ANCHORS,
  PRODUCTION_LANES,
  THEME_KEYS,
} from "./types.js";

export const ThemeKeySchema = z.enum(THEME_KEYS);
export const DepartmentKeySchema = z.enum(DEPARTMENT_KEYS);
export const AssetCategorySchema = z.enum(ASSET_CATEGORIES);
export const ProductionLaneSchema = z.enum(PRODUCTION_LANES);
export const OrnamentAnchorSchema = z.enum(ORNAMENT_ANCHORS);

export const NineSliceSpecSchema = z.object({
  top: z.number().int().min(1).max(256),
  right: z.number().int().min(1).max(256),
  bottom: z.number().int().min(1).max(256),
  left: z.number().int().min(1).max(256),
  fill: z.boolean().optional(),
  repeat: z.enum(["stretch", "repeat", "round"]).optional(),
});

export const SpriteSheetSpecSchema = z.object({
  frameWidth: z.number().int().min(8).max(512),
  frameHeight: z.number().int().min(8).max(512),
  frameCount: z.number().int().min(1).max(64),
  columns: z.number().int().min(1).max(64),
  fps: z.number().min(0).max(30),
  pixelArt: z.boolean().optional(),
  staticFallbackFrame: z.number().int().min(0).max(63).optional(),
});

export const VisualReviewStatusSchema = z.enum([
  "draft",
  "pending_owner_review",
  "approved",
  "rejected",
  "revoked",
]);

export const AvailabilityStatusSchema = z.enum(["active", "disabled", "revoked", "draft"]);

export const TextScaleSchema = z.enum(["90", "100", "110", "125", "150"]);
export const DecorationIntensitySchema = z.enum(["full", "balanced", "minimal", "off"]);
export const ReducedMotionModeSchema = z.enum(["system", "reduced", "full"]);
export const HighContrastModeSchema = z.enum(["off", "enhanced"]);

export const AppearancePreferencesSchema = z.object({
  themeKey: ThemeKeySchema,
  environmentKey: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-z0-9-]+$/),
  backgroundKey: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-z0-9-]+$/),
  patternKey: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-z0-9-]+$/),
  textureKey: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-z0-9-]+$/),
  overlayKey: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-z0-9-]+$/),
  ornamentPackKey: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-z0-9-]+$/),
  bodyFontKey: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-z0-9-]+$/),
  headingFontKey: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-z0-9-]+$/),
  textScale: TextScaleSchema,
  decorationIntensity: DecorationIntensitySchema,
  ambientAnimationsEnabled: z.boolean(),
  interactionAnimationsEnabled: z.boolean(),
  customCursorEnabled: z.boolean(),
  soundEffectsEnabled: z.boolean(),
  reducedMotionMode: ReducedMotionModeSchema,
  highContrastMode: HighContrastModeSchema,
});

export const AppearancePreferencesPatchSchema = AppearancePreferencesSchema.partial();

/**
 * 20-field production-grade Asset Brief schema (`ThemeAssetBriefV1`).
 * Prevents generic filler briefs and binds every asset to verified historical references.
 */
export const ThemeAssetBriefV1Schema = z.object({
  schemaVersion: z.literal("1.0.0"),
  assetId: z
    .string()
    .min(4)
    .max(96)
    .regex(/^[a-z0-9-]+$/),
  themeKey: ThemeKeySchema,
  environmentKey: z
    .string()
    .min(2)
    .max(64)
    .regex(/^[a-z0-9-]+$/),
  intendedDepartment: z.array(DepartmentKeySchema).min(1),
  assetCategory: AssetCategorySchema,
  historicalReferenceIds: z.array(z.string().regex(/^[A-Z0-9]{2}-\d{2}$/)).min(1),
  visualDescription: z.string().min(40).max(1200),
  compositionRequirements: z.string().min(15).max(600),
  materialRequirements: z.string().min(10).max(400),
  lightingRequirements: z.string().min(10).max(400),
  colourRequirements: z.object({
    paletteHex: z
      .array(z.string().regex(/^#[0-9A-Fa-f]{6}$/))
      .min(1)
      .max(12),
    polarity: z.enum(["light", "dark", "neutral"]),
    contrastNotes: z.string().min(10).max(300),
  }),
  transparencyRequirements: z.object({
    mode: z.enum(["opaque", "alpha_8bit", "alpha_1bit", "vector_transparent"]),
    defringeTargetHex: z
      .string()
      .regex(/^#[0-9A-Fa-f]{6}$/)
      .optional(),
  }),
  placementRequirements: z.object({
    layer: z.number().int().min(1).max(15),
    anchor: z.string().min(2).max(80),
    pointerEvents: z.literal("none"),
    safeZonePx: z.number().int().min(0).max(200),
  }),
  resolutionRequirements: z.object({
    masterWidth: z.number().int().min(16).max(8192),
    masterHeight: z.number().int().min(16).max(8192),
    webDesktopWidth: z.number().int().min(16).max(3840),
    webMobileWidth: z.number().int().min(16).max(1920).optional(),
    maxDesktopBytes: z.number().int().min(128).max(1_048_576),
  }),
  responsiveBehaviour: z.object({
    desktop: z.string().min(5).max(300),
    tablet: z.string().min(5).max(300),
    mobile320: z.string().min(5).max(300),
  }),
  animationRequirements: z.object({
    animated: z.boolean(),
    technique: z.string().max(160).optional(),
    frames: z.number().int().min(1).max(64).optional(),
    fps: z.number().min(0).max(30).optional(),
    maxHz: z.number().min(0).max(3), // WCAG 2.3.1 Three Flashes hard cap <= 3 Hz
    reducedMotionFallback: z.string().min(5).max(240),
  }),
  productionMethod: ProductionLaneSchema,
  positiveGenerationInstructions: z.string().min(20).max(1500),
  aestheticExclusions: z.array(z.string().min(4).max(200)).min(2),
  licensingAndProvenance: z.object({
    licenseSpdx: z.string().min(2).max(64),
    originalIpDeclaration: z.boolean(),
    upstreamSources: z.array(z.string().max(300)),
    commercialUseVerified: z.boolean(),
  }),
  visualAcceptanceCriteria: z.array(z.string().min(8).max(240)).min(2),
});

export type ThemeAssetBriefV1 = z.infer<typeof ThemeAssetBriefV1Schema>;

export const ThemeAssetRecordSchema = z.object({
  assetKey: z
    .string()
    .min(3)
    .max(96)
    .regex(/^[a-z0-9-]+$/),
  themeKey: ThemeKeySchema,
  environmentKey: z
    .string()
    .min(2)
    .max(64)
    .regex(/^[a-z0-9-]+$/)
    .nullable(),
  category: AssetCategorySchema,
  department: DepartmentKeySchema,
  slot: z.string().min(2).max(64),
  mimeType: z.enum([
    "image/webp",
    "image/png",
    "image/svg+xml",
    "font/woff2",
    "audio/ogg",
    "audio/mpeg",
  ]),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  byteLength: z.number().int().min(1).max(2_097_152),
  width: z.number().int().min(0).max(4096).nullable(),
  height: z.number().int().min(0).max(4096).nullable(),
  altText: z.string().max(240),
  decorative: z.boolean(),
  licenseSpdx: z.string().min(2).max(64),
  provenanceSummary: z.string().min(5).max(400),
  productionLane: ProductionLaneSchema,
  countsAsDistinctOriginal: z.boolean(),
  visualReviewStatus: VisualReviewStatusSchema,
  availabilityStatus: AvailabilityStatusSchema,
  cachePolicy: z.enum(["revalidated_short", "content_addressed_manifest"]),
  publicUrl: z.string().min(1).max(512),
  transparencyMode: z.enum(["opaque", "alpha_8bit", "alpha_1bit", "vector_transparent"]).optional(),
  ornamentAnchor: OrnamentAnchorSchema.optional(),
  nineSlice: NineSliceSpecSchema.optional(),
  spriteSheet: SpriteSheetSpecSchema.optional(),
});

export type ThemeAssetRecord = z.infer<typeof ThemeAssetRecordSchema>;

export const ThemeManifestV1Schema = z.object({
  schemaVersion: z.literal("1.0.0"),
  themeKey: ThemeKeySchema,
  versionTag: z.string().min(1).max(64),
  manifestSha256: z.string().regex(/^[0-9a-f]{64}$/),
  availabilityStatus: AvailabilityStatusSchema,
  approvedForProduction: z.boolean(),
  isFree: z.boolean(),
  entitlementTier: z.enum(["free", "supporter_future", "achievement_future", "seasonal_future"]),
  defaultEnvironmentKey: z.string().min(1).max(64),
  environments: z.array(z.string().min(1).max(64)).min(1),
  assets: z.array(ThemeAssetRecordSchema),
  updatedAt: z.string(),
});

export type ThemeManifestV1 = z.infer<typeof ThemeManifestV1Schema>;

/**
 * Authoritative domain-state confirmation contracts (Section 18).
 * HTTP 200/201 alone MUST NEVER trigger verification, achievement, or financial celebrations.
 * Provider-neutral settlement state does NOT require every provider to use webhooks.
 */
export const SettlementVerificationMethodSchema = z.enum([
  "provider_webhook_verified",
  "provider_server_poll_verified",
  "cryptographic_receipt_verified",
  "manual_ledger_settlement_verified",
]);

export const AuthoritativeConfirmationReceiptSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("achievement_unlocked"),
    domainConfirmed: z.literal(true),
    achievementUnlockId: z.string().uuid(),
    achievementSlug: z.string().min(1).max(96),
    unlockedAt: z.string().min(10),
    serverEventId: z.string().min(4).max(128),
  }),
  z.object({
    kind: z.literal("rank_advanced"),
    domainConfirmed: z.literal(true),
    previousRankKey: z.string().min(1).max(64),
    newRankKey: z.string().min(1).max(64),
    levelReached: z.number().int().min(1),
    reconciledAt: z.string().min(10),
  }),
  z.object({
    kind: z.literal("account_verified"),
    domainConfirmed: z.literal(true),
    verificationRecordId: z.string().min(4).max(128),
    verifiedAt: z.string().min(10),
  }),
  z.object({
    kind: z.literal("supporter_entitlement_settled_future"),
    domainConfirmed: z.literal(true),
    settlementState: z.literal("confirmed_settled"),
    verificationMethod: SettlementVerificationMethodSchema,
    entitlementActive: z.literal(true),
    settlementReferenceId: z.string().min(6).max(128),
    settledAt: z.string().min(10),
  }),
]);

export type AuthoritativeConfirmationReceipt = z.infer<
  typeof AuthoritativeConfirmationReceiptSchema
>;
