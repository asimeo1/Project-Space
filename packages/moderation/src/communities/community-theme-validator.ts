import { z } from "zod";

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const ASSET_SLUG_RE = /^[a-z0-9][a-z0-9_-]{2,80}$/;

export const ALLOWED_COMMUNITY_FONT_KEYS = [
  "courier_new",
  "lucida_console",
  "georgia_classic",
  "trebuchet_retro",
  "verdana_clean",
] as const;

export type CommunityFontKey = (typeof ALLOWED_COMMUNITY_FONT_KEYS)[number];

/**
 * Strictly declarative Phase 8 community theme schema.
 *
 * Security invariants:
 * - Zero raw HTML or arbitrary CSS injection (never introduces an unsandboxed HTML/CSS path).
 * - Colors strictly 6-digit hex; asset references strictly curated Phase 4/5 asset slugs validated
 *   server-side against `app.profile_layout_assets` + `isAssetTierEntitledForUser()`.
 * - Protected host chrome (join/leave, report, rules, navigation, safety notices) cannot be hidden
 *   or restyled by community customization.
 */
export const communityThemeConfigSchema = z
  .object({
    backgroundColor: z.string().regex(HEX_COLOR_RE, "Invalid hex background color").optional(),
    headerColor: z.string().regex(HEX_COLOR_RE, "Invalid hex header color").optional(),
    accentColor: z.string().regex(HEX_COLOR_RE, "Invalid hex accent color").optional(),
    textColor: z.string().regex(HEX_COLOR_RE, "Invalid hex text color").optional(),
    borderColor: z.string().regex(HEX_COLOR_RE, "Invalid hex border color").optional(),
    fontKey: z.enum(ALLOWED_COMMUNITY_FONT_KEYS).optional(),
    backgroundAssetSlug: z
      .string()
      .regex(ASSET_SLUG_RE, "Invalid background asset slug")
      .optional(),
    patternAssetSlug: z.string().regex(ASSET_SLUG_RE, "Invalid pattern asset slug").optional(),
    emblemAssetSlug: z.string().regex(ASSET_SLUG_RE, "Invalid emblem asset slug").optional(),
    borderStyle: z.enum(["solid", "double", "dashed", "ridge"]).optional(),
  })
  .strict();

export type CommunityThemeConfig = z.infer<typeof communityThemeConfigSchema>;

export function validateCommunityThemeConfig(raw: unknown): {
  valid: boolean;
  sanitized: CommunityThemeConfig;
  referencedAssetSlugs: string[];
  errors: string[];
} {
  if (raw === undefined || raw === null) {
    return { valid: true, sanitized: {}, referencedAssetSlugs: [], errors: [] };
  }
  const parsed = communityThemeConfigSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      valid: false,
      sanitized: {},
      referencedAssetSlugs: [],
      errors: parsed.error.issues.map((i) => `${i.path.join(".") || "theme"}: ${i.message}`),
    };
  }
  const slugs = [
    parsed.data.backgroundAssetSlug,
    parsed.data.patternAssetSlug,
    parsed.data.emblemAssetSlug,
  ].filter((s): s is string => typeof s === "string" && s.length > 0);
  return {
    valid: true,
    sanitized: parsed.data,
    referencedAssetSlugs: Array.from(new Set(slugs)),
    errors: [],
  };
}
