import { z } from "zod";
import {
  CURATED_FONT_BY_ID,
  CURATED_STUDIO_FONTS,
  CURRENT_SECURITY_POLICY_VERSION,
  DECORATIVE_PLACEMENT_ZONES,
  STUDIO_BUDGETS,
  STUDIO_SCHEMA_VERSION,
  type CuratedStudioFontId,
  type ProfileLayoutDocumentV1,
} from "@retro-social/shared";

export { CURRENT_SECURITY_POLICY_VERSION, STUDIO_BUDGETS };

export const SAFE_HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
export const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
export const SAFE_ASSET_SLUG_RE = /^[a-z0-9][a-z0-9_-]{2,80}$/;
export const SAFE_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const FONT_IDS = CURATED_STUDIO_FONTS.map((f) => f.id) as [
  CuratedStudioFontId,
  ...CuratedStudioFontId[],
];

const BLOCK_TYPES = [
  "heading",
  "paragraph",
  "rich_text",
  "bullet_list",
  "quote",
  "badge_row",
  "divider",
  "image",
  "two_column_notes",
  "status_box",
  "playlist_text",
] as const;

export const studioBlockSchema = z.object({
  id: z.string().regex(SAFE_ID_RE),
  type: z.enum(BLOCK_TYPES),
  visible: z.boolean().default(true),
  title: z.string().max(180).optional(),
  body: z.string().max(4000).optional(),
  items: z.array(z.string().max(240)).max(24).optional(),
  assetSlug: z.string().regex(SAFE_ASSET_SLUG_RE).nullable().optional(),
  mediaId: z.string().regex(SAFE_UUID_RE).nullable().optional(),
  altText: z.string().max(200).optional(),
  align: z.enum(["left", "center", "right"]).optional(),
  accentColor: z.string().regex(SAFE_HEX_COLOR_RE).optional(),
});

export const studioSubsectionSchema = z.object({
  id: z.string().regex(SAFE_ID_RE),
  title: z.string().min(1).max(120),
  visible: z.boolean().default(true),
  blocks: z.array(studioBlockSchema).max(24).default([]),
});

export const studioSectionSchema = z.object({
  id: z.string().regex(SAFE_ID_RE),
  title: z.string().min(1).max(120),
  column: z.enum(["left", "right", "full"]).default("right"),
  order: z.number().int().min(0).max(100),
  visible: z.boolean().default(true),
  collapsible: z.boolean().default(false),
  collapsedByDefault: z.boolean().optional(),
  style: z
    .object({
      backgroundColor: z.string().regex(SAFE_HEX_COLOR_RE).optional(),
      headerBackgroundColor: z.string().regex(SAFE_HEX_COLOR_RE).optional(),
      headerTextColor: z.string().regex(SAFE_HEX_COLOR_RE).optional(),
      borderColor: z.string().regex(SAFE_HEX_COLOR_RE).optional(),
      borderStyle: z
        .enum(["solid", "dashed", "dotted", "double", "ridge", "groove", "none"])
        .optional(),
      borderWidthPx: z.number().int().min(0).max(6).optional(),
      borderRadiusPx: z.number().int().min(0).max(16).optional(),
      paddingPx: z.number().int().min(4).max(32).optional(),
      fontFamily: z.enum(FONT_IDS).optional(),
      fontSizePx: z.number().int().min(11).max(20).optional(),
    })
    .optional(),
  blocks: z.array(studioBlockSchema).max(32).default([]),
  subsections: z
    .array(studioSubsectionSchema)
    .max(STUDIO_BUDGETS.maxSubsectionsPerSection)
    .default([]),
});

export const decorativeZonePlacementSchema = z.object({
  zone: z.enum(DECORATIVE_PLACEMENT_ZONES),
  enabled: z.boolean().default(false),
  assetSlug: z.string().regex(SAFE_ASSET_SLUG_RE).nullable().default(null),
  mediaId: z.string().regex(SAFE_UUID_RE).nullable().default(null),
  caption: z.string().max(120).optional(),
  opacity: z.number().min(0.1).max(1).optional(),
  repeat: z.enum(["no-repeat", "repeat", "repeat-x", "repeat-y"]).optional(),
  size: z.enum(["auto", "cover", "contain", "tile"]).optional(),
});

export const advancedCodeIslandSchema = z.object({
  id: z.string().regex(SAFE_ID_RE),
  label: z.string().min(1).max(100),
  kind: z.enum(["html", "css"]),
  source: z.string().max(16_384),
  anchorSectionId: z.string().regex(SAFE_ID_RE).nullable().optional(),
});

export const profileLayoutThemeSchema = z.object({
  paletteSlug: z.string().regex(SAFE_ASSET_SLUG_RE).nullable().default(null),
  pageBackgroundColor: z.string().regex(SAFE_HEX_COLOR_RE).default("#e8ecf2"),
  pageBackgroundAssetSlug: z.string().regex(SAFE_ASSET_SLUG_RE).nullable().default(null),
  pageBackgroundMediaId: z.string().regex(SAFE_UUID_RE).nullable().default(null),
  pageBackgroundGradient: z.string().max(512).nullable().default(null),
  pageBackgroundRepeat: z.enum(["repeat", "no-repeat", "repeat-x", "repeat-y"]).default("repeat"),
  pageBackgroundSize: z.enum(["auto", "cover", "contain"]).default("auto"),
  pageBackgroundPatternScalePx: z.number().int().min(16).max(128).optional(),
  surfaceColor: z.string().regex(SAFE_HEX_COLOR_RE).default("#ffffff"),
  surfaceAltColor: z.string().regex(SAFE_HEX_COLOR_RE).default("#f4f6f9"),
  textColor: z.string().regex(SAFE_HEX_COLOR_RE).default("#1a1a1a"),
  mutedTextColor: z.string().regex(SAFE_HEX_COLOR_RE).default("#525c6b"),
  linkColor: z.string().regex(SAFE_HEX_COLOR_RE).default("#003399"),
  accentColor: z.string().regex(SAFE_HEX_COLOR_RE).default("#003399"),
  borderColor: z.string().regex(SAFE_HEX_COLOR_RE).default("#8b9bb4"),
  borderStyle: z.enum(["solid", "dashed", "dotted", "double", "ridge", "groove"]).default("solid"),
  borderWidthPx: z.number().int().min(1).max(4).default(1),
  borderRadiusPx: z.number().int().min(0).max(12).default(0),
  headingFont: z.enum(FONT_IDS).default("courier_new"),
  bodyFont: z.enum(FONT_IDS).default("courier_new"),
  baseFontSizePx: z.number().int().min(12).max(18).default(14),
  lineHeight: z.number().min(1.2).max(2.0).default(1.5),
  layoutColumns: z
    .enum(["two_column_classic", "two_column_wide_right", "single_column"])
    .default("two_column_classic"),
  sectionGapPx: z.number().int().min(8).max(28).default(14),
  cardPaddingPx: z.number().int().min(8).max(24).default(14),
  contentMaxWidthPx: z.number().int().min(680).max(980).default(940),
});

export const profileLayoutDocumentSchema = z
  .object({
    schemaVersion: z.literal(STUDIO_SCHEMA_VERSION),
    theme: profileLayoutThemeSchema,
    decorations: z.array(decorativeZonePlacementSchema).max(DECORATIVE_PLACEMENT_ZONES.length),
    sections: z.array(studioSectionSchema).max(STUDIO_BUDGETS.maxSections),
    customCss: z.string().max(STUDIO_BUDGETS.maxCssBytes).default(""),
    advancedCodeIslands: z
      .array(advancedCodeIslandSchema)
      .max(STUDIO_BUDGETS.maxAdvancedCodeIslands)
      .default([]),
  })
  .superRefine((doc, ctx) => {
    let totalBlocks = 0;
    for (const sec of doc.sections) {
      totalBlocks += sec.blocks.length;
      for (const sub of sec.subsections) {
        totalBlocks += sub.blocks.length;
      }
    }
    if (totalBlocks > STUDIO_BUDGETS.maxBlocksTotal) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Total blocks (${totalBlocks}) exceeds maximum of ${STUDIO_BUDGETS.maxBlocksTotal}`,
      });
    }
  });

export function validateProfileLayoutDocument(input: unknown): ProfileLayoutDocumentV1 {
  return profileLayoutDocumentSchema.parse(input) as ProfileLayoutDocumentV1;
}

/** Strict allowlist of HTML tags permitted inside sandbox canvas HTML. */
export const ALLOWED_HTML_TAGS = new Set<string>([
  "div",
  "section",
  "article",
  "aside",
  "header",
  "footer",
  "main",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "p",
  "span",
  "strong",
  "em",
  "b",
  "i",
  "u",
  "s",
  "small",
  "mark",
  "br",
  "hr",
  "ul",
  "ol",
  "li",
  "dl",
  "dt",
  "dd",
  "blockquote",
  "pre",
  "code",
  "figure",
  "figcaption",
  "table",
  "thead",
  "tbody",
  "tr",
  "th",
  "td",
  "details",
  "summary",
  "img",
  "a",
]);

/** Container tags whose entire subtree must be discarded (not unwrapped into text). */
export const DROP_SUBTREE_HTML_TAGS = new Set<string>([
  "script",
  "style",
  "iframe",
  "object",
  "embed",
  "applet",
  "svg",
  "math",
  "template",
  "noscript",
  "form",
  "input",
  "button",
  "select",
  "textarea",
  "option",
  "optgroup",
  "fieldset",
  "legend",
  "meta",
  "link",
  "base",
  "title",
  "head",
  "audio",
  "video",
  "source",
  "track",
  "canvas",
  "frame",
  "frameset",
  "portal",
  "dialog",
]);

export const VOID_HTML_TAGS = new Set<string>(["br", "hr", "img"]);

export const ALLOWED_GLOBAL_HTML_ATTRS = new Set<string>([
  "class",
  "title",
  "dir",
  "lang",
  "aria-label",
  "data-ps-section",
  "data-ps-subsection",
  "data-ps-block",
  "data-ps-zone",
  "data-ps-island",
  "data-ps-asset",
  "data-ps-media",
  "data-ps-col",
]);

/** Strict deny-by-default allowlist of CSS properties allowed in custom CSS. */
export const ALLOWED_CSS_PROPERTIES = new Set<string>([
  "color",
  "background-color",
  "background-image",
  "background-repeat",
  "background-position",
  "background-size",
  "border",
  "border-top",
  "border-right",
  "border-bottom",
  "border-left",
  "border-color",
  "border-style",
  "border-width",
  "border-radius",
  "padding",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "margin",
  "margin-top",
  "margin-right",
  "margin-bottom",
  "margin-left",
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "line-height",
  "letter-spacing",
  "text-align",
  "text-decoration",
  "text-transform",
  "text-shadow",
  "box-shadow",
  "display",
  "flex",
  "flex-direction",
  "flex-wrap",
  "justify-content",
  "align-items",
  "gap",
  "grid-template-columns",
  "width",
  "max-width",
  "min-width",
  "height",
  "max-height",
  "min-height",
  "opacity",
  "list-style",
  "list-style-type",
  "vertical-align",
  "white-space",
  "word-break",
  "overflow-wrap",
  "overflow",
  "overflow-x",
  "overflow-y",
  "border-collapse",
  "border-spacing",
  "table-layout",
  "box-sizing",
  "outline",
  "outline-offset",
]);

export const ALLOWED_CSS_FUNCTIONS = new Set<string>([
  "rgb",
  "rgba",
  "hsl",
  "hsla",
  "linear-gradient",
  "radial-gradient",
  "repeating-linear-gradient",
  "repeating-radial-gradient",
  "repeating-conic-gradient",
  "repeat",
  "minmax",
]);

export const BANNED_CSS_UNITS = new Set<string>([
  "vw",
  "vh",
  "vi",
  "vb",
  "vmin",
  "vmax",
  "svw",
  "svh",
  "lvw",
  "lvh",
  "dvw",
  "dvh",
  "cqw",
  "cqh",
  "cqi",
  "cqb",
  "cqmin",
  "cqmax",
]);

export const ALLOWED_FONT_FAMILY_NAMES = new Set<string>([
  "courier new",
  "courier",
  "liberation mono",
  "monospace",
  "lucida console",
  "dejavu sans mono",
  "monaco",
  "verdana",
  "geneva",
  "dejavu sans",
  "sans-serif",
  "tahoma",
  "trebuchet ms",
  "helvetica",
  "arial",
  "georgia",
  "times new roman",
  "times",
  "serif",
  "garamond",
  "comic sans ms",
  "chalkboard se",
  "cursive",
  "impact",
  "arial black",
  "palatino linotype",
  "book antiqua",
  "palatino",
  "century gothic",
  "futura",
  "consolas",
  "gill sans",
  "rockwell",
  "courier bold",
  "copperplate",
  "optima",
  "candara",
  "ui-monospace",
  "sfmono-regular",
  "menlo",
]);

export function resolveFontStack(fontId: CuratedStudioFontId): string {
  return CURATED_FONT_BY_ID[fontId]?.cssStack ?? CURATED_FONT_BY_ID.courier_new.cssStack;
}

/**
 * Decodes CSS backslash escape sequences (e.g. `\70 osition`, `\75 rl`, `\\`) so that
 * obfuscated property names, functions, or keywords cannot bypass allowlists.
 */
export function decodeCssEscapes(input: string): string {
  return input.replace(/\\([0-9a-fA-F]{1,6})\s?|\\([^\r\n\f0-9a-fA-F])/g, (_m, hex, lit) => {
    if (hex) {
      const codePoint = parseInt(hex, 16);
      if (codePoint === 0 || codePoint > 0x10ffff || (codePoint >= 0xd800 && codePoint <= 0xdfff)) {
        return "\ufffd";
      }
      return String.fromCodePoint(codePoint);
    }
    return lit ?? "";
  });
}

export function escapeHtmlText(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function escapeHtmlAttr(value: string): string {
  return escapeHtmlText(value).replaceAll("\n", " ").replaceAll("\r", " ");
}
