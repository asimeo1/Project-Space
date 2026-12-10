/**
 * Phase 4: Advanced Profile Studio — Canonical Layout Document & Shared Contracts.
 *
 * Browser-safe pure types & deterministic factory helpers shared across
 * `packages/moderation`, `apps/api`, `apps/worker`, and `apps/web`.
 */

export const STUDIO_SCHEMA_VERSION = 1 as const;
export const CURRENT_SECURITY_POLICY_VERSION = "2026-12-p4-v2" as const;

export const STUDIO_BUDGETS = {
  maxHtmlBytes: 65_536, // 64 KiB
  maxCssBytes: 49_152, // 48 KiB
  maxSections: 16,
  maxSubsectionsPerSection: 8,
  maxBlocksTotal: 120,
  maxCssSelectors: 300,
  maxImages: 24,
  maxImportBytes: 131_072, // 128 KiB
  maxAdvancedCodeIslands: 16,
  maxUndoHistory: 100,
} as const;

export interface CuratedStudioFont {
  id:
    | "courier_new"
    | "lucida_console"
    | "monaco_mono"
    | "verdana"
    | "tahoma"
    | "trebuchet_ms"
    | "arial"
    | "georgia"
    | "times_new_roman"
    | "garamond"
    | "comic_retro"
    | "impact_poster"
    | "palatino_vintage"
    | "century_gothic"
    | "consolas_crt"
    | "gill_sans_mod"
    | "rockwell_slab"
    | "copperplate_goth"
    | "optima_botanical"
    | "charcoal_arcade";
  label: string;
  category: "monospace" | "sans_serif" | "serif" | "retro_display";
  cssStack: string;
  sampleText: string;
  isDefault?: boolean;
}

/**
 * 11 curated classic system fonts — zero external font CDNs (`font-src 'none'`).
 * `courier_new` is the mandatory global & default Profile Studio font.
 */
export const CURATED_STUDIO_FONTS: readonly CuratedStudioFont[] = [
  {
    id: "courier_new",
    label: "Courier New (Default)",
    category: "monospace",
    cssStack: '"Courier New", Courier, "Liberation Mono", monospace',
    sampleText: "PROJECT SPACE // 2004 RETRO TYPEWRITER",
    isDefault: true,
  },
  {
    id: "lucida_console",
    label: "Lucida Console",
    category: "monospace",
    cssStack: '"Lucida Console", "DejaVu Sans Mono", monospace',
    sampleText: "CRT TERMINAL // 56K DIAL-UP LOG",
  },
  {
    id: "monaco_mono",
    label: "Monaco / Classic Mono",
    category: "monospace",
    cssStack: 'Monaco, "Courier New", monospace',
    sampleText: "PIXEL GRID // 1999 WORKSTATION",
  },
  {
    id: "verdana",
    label: "Verdana",
    category: "sans_serif",
    cssStack: 'Verdana, Geneva, "DejaVu Sans", sans-serif',
    sampleText: "Classic early-2000s profile chrome & bio copy",
  },
  {
    id: "tahoma",
    label: "Tahoma",
    category: "sans_serif",
    cssStack: "Tahoma, Geneva, Verdana, sans-serif",
    sampleText: "Compact Y2K desktop & bulletin heading",
  },
  {
    id: "trebuchet_ms",
    label: "Trebuchet MS",
    category: "sans_serif",
    cssStack: '"Trebuchet MS", Helvetica, sans-serif',
    sampleText: "Friendly indie web journal & playlist notes",
  },
  {
    id: "arial",
    label: "Arial",
    category: "sans_serif",
    cssStack: "Arial, Helvetica, sans-serif",
    sampleText: "Clean web-safe sans-serif layout text",
  },
  {
    id: "georgia",
    label: "Georgia",
    category: "serif",
    cssStack: 'Georgia, "Times New Roman", serif',
    sampleText: "Editorial zine diary & late-night poetry",
  },
  {
    id: "times_new_roman",
    label: "Times New Roman",
    category: "serif",
    cssStack: '"Times New Roman", Times, serif',
    sampleText: "Classic 1998 HTML homepage serif",
  },
  {
    id: "garamond",
    label: "Garamond",
    category: "serif",
    cssStack: "Garamond, Georgia, serif",
    sampleText: "Gothic romance & storybook profile theme",
  },
  {
    id: "comic_retro",
    label: "Comic Sans / Chalkboard",
    category: "retro_display",
    cssStack: '"Comic Sans MS", "Chalkboard SE", cursive, sans-serif',
    sampleText: "Kawaii sticker scrapbook & doodle corner!",
  },
  {
    id: "impact_poster",
    label: "Impact Zine Headline",
    category: "retro_display",
    cssStack: 'Impact, "Arial Black", sans-serif',
    sampleText: "LOUD ZINE HEADER // 2003 PUNK SHOW",
  },
  {
    id: "palatino_vintage",
    label: "Palatino Vintage Serif",
    category: "serif",
    cssStack: '"Palatino Linotype", "Book Antiqua", Palatino, serif',
    sampleText: "Vintage paper journal & timeless essays",
  },
  {
    id: "century_gothic",
    label: "Century Geometric Sans",
    category: "sans_serif",
    cssStack: '"Century Gothic", Futura, Arial, sans-serif',
    sampleText: "Y2K clean geometric studio showcase",
  },
  {
    id: "consolas_crt",
    label: "Consolas Crisp CRT",
    category: "monospace",
    cssStack: 'Consolas, "Courier New", monospace',
    sampleText: "SYSTEM READY // RETRO CODE TERMINAL",
  },
  {
    id: "gill_sans_mod",
    label: "Gill Sans Editorial",
    category: "sans_serif",
    cssStack: '"Gill Sans", "Trebuchet MS", sans-serif',
    sampleText: "Minimalist classic indie portfolio",
  },
  {
    id: "rockwell_slab",
    label: "Rockwell Retro Slab",
    category: "serif",
    cssStack: 'Rockwell, "Courier Bold", Georgia, serif',
    sampleText: "Bold slab-serif music & vinyl notes",
  },
  {
    id: "copperplate_goth",
    label: "Copperplate Gothic Caps",
    category: "retro_display",
    cssStack: 'Copperplate, "Times New Roman", serif',
    sampleText: "GOTHIC ARCHIVE & MIDNIGHT CHAPTER",
  },
  {
    id: "optima_botanical",
    label: "Optima Botanical Humanist",
    category: "sans_serif",
    cssStack: 'Optima, Candara, "Trebuchet MS", sans-serif',
    sampleText: "Botanical scrapbook & soft daylight",
  },
  {
    id: "charcoal_arcade",
    label: "System UI Bold Arcade",
    category: "monospace",
    cssStack: 'ui-monospace, "SFMono-Regular", Menlo, monospace',
    sampleText: "HIGH SCORE 999999 // ARCADE READY",
  },
] as const;

export type CuratedStudioFontId = CuratedStudioFont["id"];

export const CURATED_FONT_BY_ID: Readonly<Record<CuratedStudioFontId, CuratedStudioFont>> =
  Object.fromEntries(CURATED_STUDIO_FONTS.map((f) => [f.id, f])) as Record<
    CuratedStudioFontId,
    CuratedStudioFont
  >;

/**
 * 12 host-bounded decorative placement zones inside the sandbox canvas.
 * None of these may overlap or escape onto host navigation, Report/Block, or Standard Profile toggle.
 */
export const DECORATIVE_PLACEMENT_ZONES = [
  "page_background",
  "header_banner_backdrop",
  "header_corner_left",
  "header_corner_right",
  "sidebar_top_accent",
  "sidebar_bottom_accent",
  "section_header_ornament",
  "section_divider_top",
  "section_divider_bottom",
  "main_column_top_stamp",
  "main_column_bottom_stamp",
  "footer_signoff_strip",
] as const;

export type DecorativePlacementZone = (typeof DECORATIVE_PLACEMENT_ZONES)[number];

export interface DecorativeZonePlacement {
  zone: DecorativePlacementZone;
  enabled: boolean;
  assetSlug: string | null;
  mediaId: string | null;
  caption?: string;
  opacity?: number; // 0.1 .. 1.0
  repeat?: "no-repeat" | "repeat" | "repeat-x" | "repeat-y";
  size?: "auto" | "cover" | "contain" | "tile";
}

export type StudioBlockType =
  | "heading"
  | "paragraph"
  | "rich_text"
  | "bullet_list"
  | "quote"
  | "badge_row"
  | "divider"
  | "image"
  | "two_column_notes"
  | "status_box"
  | "playlist_text";

export interface StudioBlock {
  id: string;
  type: StudioBlockType;
  visible: boolean;
  title?: string;
  body?: string;
  items?: string[];
  assetSlug?: string | null;
  mediaId?: string | null;
  altText?: string;
  align?: "left" | "center" | "right";
  accentColor?: string;
}

export interface StudioSubsection {
  id: string;
  title: string;
  visible: boolean;
  blocks: StudioBlock[];
}

export interface StudioSection {
  id: string;
  title: string;
  column: "left" | "right" | "full";
  order: number;
  visible: boolean;
  collapsible: boolean;
  collapsedByDefault?: boolean;
  style?: {
    backgroundColor?: string;
    headerBackgroundColor?: string;
    headerTextColor?: string;
    borderColor?: string;
    borderStyle?: "solid" | "dashed" | "dotted" | "double" | "ridge" | "groove" | "none";
    borderWidthPx?: number; // 0..6
    borderRadiusPx?: number; // 0..16
    paddingPx?: number; // 4..32
    fontFamily?: CuratedStudioFontId;
    fontSizePx?: number; // 11..20
  };
  blocks: StudioBlock[];
  subsections: StudioSubsection[];
}

export interface AdvancedCodeIsland {
  id: string;
  label: string;
  kind: "html" | "css";
  /** Sanitized safe HTML or scoped CSS preserved across visual edits (Tier 3). */
  source: string;
  anchorSectionId?: string | null;
}

export interface ProfileLayoutTheme {
  paletteSlug: string | null;
  pageBackgroundColor: string;
  pageBackgroundAssetSlug: string | null;
  pageBackgroundMediaId: string | null;
  pageBackgroundGradient: string | null;
  pageBackgroundRepeat: "repeat" | "no-repeat" | "repeat-x" | "repeat-y";
  pageBackgroundSize: "auto" | "cover" | "contain";
  pageBackgroundPatternScalePx?: number; // 16..128
  surfaceColor: string;
  surfaceAltColor: string;
  textColor: string;
  mutedTextColor: string;
  linkColor: string;
  accentColor: string;
  borderColor: string;
  borderStyle: "solid" | "dashed" | "dotted" | "double" | "ridge" | "groove";
  borderWidthPx: number; // 1..4
  borderRadiusPx: number; // 0..12
  headingFont: CuratedStudioFontId;
  bodyFont: CuratedStudioFontId;
  baseFontSizePx: number; // 12..18
  lineHeight: number; // 1.2..2.0
  layoutColumns: "two_column_classic" | "two_column_wide_right" | "single_column";
  sectionGapPx: number; // 8..28
  cardPaddingPx: number; // 8..24
  contentMaxWidthPx: number; // 680..980
}

export interface ProfileLayoutDocumentV1 {
  schemaVersion: typeof STUDIO_SCHEMA_VERSION;
  theme: ProfileLayoutTheme;
  decorations: DecorativeZonePlacement[];
  sections: StudioSection[];
  /** Custom user CSS that passed AST allowlisting & visual compatibility checks (Tier 2/3). */
  customCss: string;
  /** Tier 3 advanced code islands preserved losslessly during visual edits. */
  advancedCodeIslands: AdvancedCodeIsland[];
}

export type SyncTier = 1 | 2 | 3 | 4;

export interface SanitizerDiagnostic {
  severity: "info" | "warning" | "error";
  code: string;
  message: string;
  source: "html" | "css" | "import" | "budget" | "entitlement";
  line?: number;
  column?: number;
  snippet?: string;
}

export interface SpaceHeyImportReport {
  detectedFormat: "spacehey_css" | "html_css_bundle" | "plain_css" | "plain_html";
  preservedRulesCount: number;
  strippedRulesCount: number;
  strippedExternalUrls: string[];
  strippedHostOverrides: string[];
  convertedSectionsCount: number;
  diagnostics: SanitizerDiagnostic[];
}

export interface PortableLayoutExportV1 {
  format: "project-space-profile-layout-v1";
  exportedAt: string;
  securityPolicyVersion: string;
  document: ProfileLayoutDocumentV1;
  html: string;
  css: string;
  attributionNotice: string;
}

export const PROTECTED_HOST_SECTIONS = [
  {
    id: "host_identity",
    label: "Profile Identity & Avatar (Protected)",
    reason: "Rendered by host platform outside custom sandbox so identity cannot be spoofed.",
  },
  {
    id: "host_actions",
    label: "Friend, Favorite, Block & Report Controls (Protected)",
    reason: "Safety controls stay permanently visible and interactive outside custom CSS.",
  },
  {
    id: "host_standard_toggle",
    label: "View Standard Profile Toggle (Protected)",
    reason: "Visitors can always switch back to the accessible Courier New default profile.",
  },
] as const;

export function createDefaultProfileLayoutDocument(): ProfileLayoutDocumentV1 {
  return {
    schemaVersion: STUDIO_SCHEMA_VERSION,
    theme: {
      paletteSlug: "pal_classic_blue_white",
      pageBackgroundColor: "#e8ecf2",
      pageBackgroundAssetSlug: null,
      pageBackgroundMediaId: null,
      pageBackgroundGradient: null,
      pageBackgroundRepeat: "repeat",
      pageBackgroundSize: "auto",
      surfaceColor: "#ffffff",
      surfaceAltColor: "#f4f6f9",
      textColor: "#1a1a1a",
      mutedTextColor: "#525c6b",
      linkColor: "#003399",
      accentColor: "#003399",
      borderColor: "#8b9bb4",
      borderStyle: "solid",
      borderWidthPx: 1,
      borderRadiusPx: 0,
      headingFont: "courier_new",
      bodyFont: "courier_new",
      baseFontSizePx: 14,
      lineHeight: 1.5,
      layoutColumns: "two_column_classic",
      sectionGapPx: 14,
      cardPaddingPx: 14,
      contentMaxWidthPx: 940,
    },
    decorations: DECORATIVE_PLACEMENT_ZONES.map((zone) => ({
      zone,
      enabled: false,
      assetSlug: null,
      mediaId: null,
      opacity: 1,
      repeat: "no-repeat",
      size: "auto",
    })),
    sections: [
      {
        id: "sec_about",
        title: "About Me",
        column: "right",
        order: 0,
        visible: true,
        collapsible: false,
        blocks: [
          {
            id: "blk_welcome_heading",
            type: "heading",
            visible: true,
            title: "Welcome to my corner of the web",
            align: "left",
          },
          {
            id: "blk_about_para",
            type: "paragraph",
            visible: true,
            body: "Customize this page with Courier New typography, retro patterns, curated palettes, and safe HTML/CSS.",
            align: "left",
          },
        ],
        subsections: [],
      },
      {
        id: "sec_status",
        title: "Current Vibe",
        column: "left",
        order: 1,
        visible: true,
        collapsible: true,
        blocks: [
          {
            id: "blk_status_box",
            type: "status_box",
            visible: true,
            title: "Now Playing / Mood",
            body: "Listening to late-night lo-fi tapes & tweaking CSS borders.",
          },
          {
            id: "blk_badges",
            type: "badge_row",
            visible: true,
            items: ["COURIER NEW", "RETRO WEB", "ONLINE"],
          },
        ],
        subsections: [],
      },
      {
        id: "sec_favorites",
        title: "Favourites & Interests",
        column: "right",
        order: 2,
        visible: true,
        collapsible: true,
        blocks: [
          {
            id: "blk_fav_list",
            type: "bullet_list",
            visible: true,
            title: "Top Picks",
            items: [
              "Classic desktop themes & pixel icons",
              "CRT phosphor glow & zine layouts",
              "Handcrafted CSS without tracking scripts",
            ],
          },
        ],
        subsections: [],
      },
    ],
    customCss: "",
    advancedCodeIslands: [],
  };
}
