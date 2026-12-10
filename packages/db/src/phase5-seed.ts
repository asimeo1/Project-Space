import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type pg from "pg";
import { seedStarterStudioAssets } from "./starter-assets.js";

export interface Phase5CategorySeed {
  slug: string;
  label: string;
  scope: "asset" | "layout" | "both";
  description: string;
  sortOrder: number;
}

export const PHASE5_CREATIVE_CATEGORIES: readonly Phase5CategorySeed[] = [
  {
    slug: "classic_internet",
    label: "Classic Early Internet",
    scope: "both",
    description: "Clean 2003-2006 tables, bevels, and classic blue links",
    sortOrder: 10,
  },
  {
    slug: "myspace_era",
    label: "MySpace-Era",
    scope: "both",
    description: "Nostalgic Top Friends, blurbs, and classic profile cards",
    sortOrder: 20,
  },
  {
    slug: "y2k",
    label: "Y2K",
    scope: "both",
    description: "Millennium gloss, cyber magenta, and metallic blue",
    sortOrder: 30,
  },
  {
    slug: "pixel_art",
    label: "Pixel Art",
    scope: "both",
    description: "Crisp 8-bit and 16-bit tiles, sprites, and skyscapes",
    sortOrder: 40,
  },
  {
    slug: "retro_computing",
    label: "Retro Computing",
    scope: "both",
    description: "Green phosphor CRTs, terminal grids, and command prompts",
    sortOrder: 50,
  },
  {
    slug: "retro_gaming",
    label: "Retro Gaming-Inspired",
    scope: "both",
    description: "Arcade cabinet accents, high-score boards, and cartridge palettes",
    sortOrder: 60,
  },
  {
    slug: "kawaii",
    label: "Kawaii",
    scope: "both",
    description: "Cute pastel stationery, stars, bows, and soft borders",
    sortOrder: 70,
  },
  {
    slug: "pastel",
    label: "Pastel",
    scope: "both",
    description: "Dreamy low-saturation lilac, mint, buttercream, and rose",
    sortOrder: 80,
  },
  {
    slug: "gothic",
    label: "Gothic",
    scope: "both",
    description: "Crimson, velvet black, antique serif accents, and lace frames",
    sortOrder: 90,
  },
  {
    slug: "emo",
    label: "Emo",
    scope: "both",
    description: "High-contrast monochrome, checkerboard, and hot-pink accents",
    sortOrder: 100,
  },
  {
    slug: "punk",
    label: "Punk",
    scope: "both",
    description: "Cut-and-paste zine typography, neon highlights, and bold rules",
    sortOrder: 110,
  },
  {
    slug: "grunge",
    label: "Grunge",
    scope: "both",
    description: "Textured parchment, muted sepia, and distressed frames",
    sortOrder: 120,
  },
  {
    slug: "cyber",
    label: "Cyber",
    scope: "both",
    description: "Electric cyan grids, neon pink highlights, and dark glass",
    sortOrder: 130,
  },
  {
    slug: "neon",
    label: "Neon",
    scope: "both",
    description: "Vibrant midnight black with glowing magenta and lime",
    sortOrder: 140,
  },
  {
    slug: "chrome",
    label: "Chrome",
    scope: "both",
    description: "Brushed steel, cool slate, and metallic gradients",
    sortOrder: 150,
  },
  {
    slug: "holographic",
    label: "Holographic",
    scope: "both",
    description: "Iridescent lavender, aqua, and prismatic shimmer",
    sortOrder: 160,
  },
  {
    slug: "vintage",
    label: "Vintage",
    scope: "both",
    description: "Warm linen, sepia ink, and classic stationery layouts",
    sortOrder: 170,
  },
  {
    slug: "floral",
    label: "Floral",
    scope: "both",
    description: "Garden rose, sage trim, and delicate ornamental dividers",
    sortOrder: 180,
  },
  {
    slug: "botanical",
    label: "Botanical",
    scope: "both",
    description: "Forest greens, pressed-leaf frames, and natural paper tones",
    sortOrder: 190,
  },
  {
    slug: "japanese_inspired",
    label: "Japanese-Inspired",
    scope: "both",
    description: "Sakura stationery, minimalist ink, and clean editorial balance",
    sortOrder: 200,
  },
  {
    slug: "celestial",
    label: "Celestial",
    scope: "both",
    description: "Starfields, crescent moons, and deep indigo night skies",
    sortOrder: 210,
  },
  {
    slug: "nature",
    label: "Nature",
    scope: "both",
    description: "Meadow greens, sunlit clouds, and organic palettes",
    sortOrder: 220,
  },
  {
    slug: "animal_prints",
    label: "Animal Prints",
    scope: "both",
    description: "Retro spotted and striped motif tiles",
    sortOrder: 230,
  },
  {
    slug: "minimalist",
    label: "Minimalist",
    scope: "both",
    description: "High-readability typewriter typography and crisp hairlines",
    sortOrder: 240,
  },
  {
    slug: "geometric",
    label: "Geometric",
    scope: "both",
    description: "Bauhaus grids, argyle diamonds, and structured blocks",
    sortOrder: 250,
  },
  {
    slug: "seasonal",
    label: "Seasonal",
    scope: "both",
    description: "Autumn amber, spring bloom, winter frost, and summer sky",
    sortOrder: 260,
  },
  {
    slug: "holiday",
    label: "Holiday",
    scope: "both",
    description: "Festive seasonal borders, dividers, and celebratory palettes",
    sortOrder: 270,
  },
  {
    slug: "abstract",
    label: "Abstract",
    scope: "both",
    description: "Expressive color fields, prism waves, and artistic motifs",
    sortOrder: 280,
  },
];

export const OFFICIAL_ASSET_COLLECTIONS = [
  {
    slug: "col_2004_classic_web",
    name: "2004 Classic Web",
    description: "Authentic early-2000s blue chrome, gingham tiles, and classic web stamps.",
    aesthetic: "classic_internet",
    matchAesthetics: ["classic_internet", "myspace_era"],
    isFeatured: true,
    sortOrder: 10,
  },
  {
    slug: "col_y2k_chrome_cyber",
    name: "Y2K Chrome & Cyber",
    description: "Millennium metallic gradients, cyber grids, and holographic borders.",
    aesthetic: "y2k",
    matchAesthetics: ["y2k", "cyber", "chrome", "holographic"],
    isFeatured: true,
    sortOrder: 20,
  },
  {
    slug: "col_8bit_pixel_worlds",
    name: "8-Bit Pixel Worlds",
    description: "Crisp pixel skyscapes, arcade dividers, and retro gaming badges.",
    aesthetic: "pixel_art",
    matchAesthetics: ["pixel_art", "retro_gaming"],
    isFeatured: true,
    sortOrder: 30,
  },
  {
    slug: "col_kawaii_pastel_diary",
    name: "Kawaii Pastel Diary",
    description: "Soft pastel stationery palettes, sparkles, and cute pixel stickers.",
    aesthetic: "kawaii",
    matchAesthetics: ["kawaii", "pastel", "japanese_inspired"],
    isFeatured: true,
    sortOrder: 40,
  },
  {
    slug: "col_midnight_gothic_emo",
    name: "Midnight Gothic & Emo",
    description: "Velvet dark themes, checkerboard tiles, crimson dividers, and bold stamps.",
    aesthetic: "gothic",
    matchAesthetics: ["gothic", "emo"],
    isFeatured: true,
    sortOrder: 50,
  },
  {
    slug: "col_grunge_zine_punk",
    name: "Grunge Zine & Punk",
    description: "Distressed kraft textures, zine headers, and high-contrast punk palettes.",
    aesthetic: "grunge",
    matchAesthetics: ["grunge", "punk"],
    isFeatured: false,
    sortOrder: 60,
  },
  {
    slug: "col_vintage_botanical",
    name: "Vintage Botanical Scrapbook",
    description: "Pressed-leaf palettes, warm parchment grain, and floral frames.",
    aesthetic: "botanical",
    matchAesthetics: ["botanical", "vintage", "floral", "nature"],
    isFeatured: false,
    sortOrder: 70,
  },
  {
    slug: "col_crt_retro_computing",
    name: "CRT Retro Computing",
    description: "Green phosphor scanlines, monospace fonts, and terminal frames.",
    aesthetic: "retro_computing",
    matchAesthetics: ["retro_computing", "neon", "celestial"],
    isFeatured: true,
    sortOrder: 80,
  },
] as const;

export interface OfficialLaunchLayoutSeed {
  slug: string;
  title: string;
  description: string;
  category: string;
  aesthetic: string;
  tags: string[];
  isFeatured: boolean;
  requiredAssetSlugs: string[];
  requiredFontSlugs: string[];
  theme: {
    pageBackgroundColor: string;
    surfaceColor: string;
    accentColor: string;
    textColor: string;
    linkColor: string;
    borderColor: string;
    headingFont: string;
    bodyFont: string;
    borderStyle: "solid" | "dashed" | "dotted" | "double" | "ridge";
    borderWidthPx: number;
    borderRadiusPx: number;
    layoutPreset: "two_column_classic" | "two_column_wide_right" | "single_column";
    pageBackgroundAssetSlug: string | null;
    pageBackgroundGradient: string | null;
    pageBackgroundPatternScalePx: number;
  };
  sampleQuote: string;
}

export const OFFICIAL_LAUNCH_LAYOUTS: readonly OfficialLaunchLayoutSeed[] = [
  {
    slug: "official-classic-2005-blue",
    title: "Classic 2005 Blue & White",
    description:
      "Timeless early-2000s personal page with crisp blue panel headers, subtle grid background, and Courier New typography.",
    category: "classic_internet",
    aesthetic: "classic_internet",
    tags: ["classic", "2005", "blue", "courier", "official"],
    isFeatured: true,
    requiredAssetSlugs: ["pat_classic_internet_star_grid_001"],
    requiredFontSlugs: ["courier_new"],
    theme: {
      pageBackgroundColor: "#e8eef7",
      surfaceColor: "#ffffff",
      accentColor: "#2f5aa0",
      textColor: "#1a1a1a",
      linkColor: "#1d4f91",
      borderColor: "#8b9bb4",
      headingFont: "courier_new",
      bodyFont: "courier_new",
      borderStyle: "solid",
      borderWidthPx: 1,
      borderRadiusPx: 0,
      layoutPreset: "two_column_classic",
      pageBackgroundAssetSlug: "pat_classic_internet_star_grid_001",
      pageBackgroundGradient: null,
      pageBackgroundPatternScalePx: 32,
    },
    sampleQuote:
      "Welcome to my corner of the classic web — no algorithms, just friends and playlists.",
  },
  {
    slug: "official-neon-crt-terminal",
    title: "Neon CRT Terminal",
    description:
      "Phosphor green monochrome monitor styling with crisp scanline rhythm and high-contrast monospace readability.",
    category: "retro_computing",
    aesthetic: "retro_computing",
    tags: ["crt", "terminal", "green", "monospace", "official"],
    isFeatured: true,
    requiredAssetSlugs: ["pat_retro_computing_polka_dots_005"],
    requiredFontSlugs: ["lucida_console", "courier_new"],
    theme: {
      pageBackgroundColor: "#07100a",
      surfaceColor: "#0c1910",
      accentColor: "#1b8f3e",
      textColor: "#c8ffd4",
      linkColor: "#5eff88",
      borderColor: "#26a64c",
      headingFont: "lucida_console",
      bodyFont: "courier_new",
      borderStyle: "solid",
      borderWidthPx: 2,
      borderRadiusPx: 0,
      layoutPreset: "two_column_classic",
      pageBackgroundAssetSlug: "pat_retro_computing_polka_dots_005",
      pageBackgroundGradient: "linear-gradient(180deg, #07100a 0%, #0d1f14 100%)",
      pageBackgroundPatternScalePx: 24,
    },
    sampleQuote: "> SYSTEM READY. LOGGED INTO PROJECT SPACE NODE 04.",
  },
  {
    slug: "official-y2k-pink-pixel",
    title: "Y2K Pink Pixel",
    description:
      "Playful millennium cyber-magenta and aqua palette framed with double borders and star sparkle rhythm.",
    category: "y2k",
    aesthetic: "y2k",
    tags: ["y2k", "pink", "pixel", "cyber", "official"],
    isFeatured: true,
    requiredAssetSlugs: ["pat_y2k_gingham_003"],
    requiredFontSlugs: ["tahoma", "courier_new"],
    theme: {
      pageBackgroundColor: "#1b102d",
      surfaceColor: "#26183f",
      accentColor: "#d62985",
      textColor: "#f7ecff",
      linkColor: "#6be5ff",
      borderColor: "#ff66b8",
      headingFont: "tahoma",
      bodyFont: "courier_new",
      borderStyle: "double",
      borderWidthPx: 3,
      borderRadiusPx: 4,
      layoutPreset: "two_column_classic",
      pageBackgroundAssetSlug: "pat_y2k_gingham_003",
      pageBackgroundGradient: "linear-gradient(135deg, #1b102d 0%, #3a1654 100%)",
      pageBackgroundPatternScalePx: 32,
    },
    sampleQuote: "*~* welcome 2 my millennium homepage *~*",
  },
  {
    slug: "official-midnight-gothic",
    title: "Midnight Gothic Velvet",
    description:
      "Deep obsidian panels accented with antique crimson rules and crisp serif headings for dramatic dark profiles.",
    category: "gothic",
    aesthetic: "gothic",
    tags: ["gothic", "dark", "crimson", "serif", "official"],
    isFeatured: true,
    requiredAssetSlugs: ["pat_gothic_plaid_weave_009"],
    requiredFontSlugs: ["georgia", "courier_new"],
    theme: {
      pageBackgroundColor: "#0e0810",
      surfaceColor: "#19111d",
      accentColor: "#8c1539",
      textColor: "#f2eaf5",
      linkColor: "#ff88aa",
      borderColor: "#6d2942",
      headingFont: "georgia",
      bodyFont: "courier_new",
      borderStyle: "ridge",
      borderWidthPx: 3,
      borderRadiusPx: 0,
      layoutPreset: "two_column_classic",
      pageBackgroundAssetSlug: "pat_gothic_plaid_weave_009",
      pageBackgroundGradient: null,
      pageBackgroundPatternScalePx: 40,
    },
    sampleQuote: "Poetry, midnight rain, and vinyl records spinning until dawn.",
  },
  {
    slug: "official-pastel-kawaii-diary",
    title: "Pastel Kawaii Diary",
    description:
      "Soft rosewater and cream notebook aesthetic with dashed stationery frames and readable cocoa ink.",
    category: "kawaii",
    aesthetic: "kawaii",
    tags: ["kawaii", "pastel", "diary", "cute", "official"],
    isFeatured: true,
    requiredAssetSlugs: ["pat_kawaii_pixel_crosshatch_007"],
    requiredFontSlugs: ["trebuchet_ms", "courier_new"],
    theme: {
      pageBackgroundColor: "#fff2f8",
      surfaceColor: "#ffffff",
      accentColor: "#c74882",
      textColor: "#331c28",
      linkColor: "#a82d67",
      borderColor: "#f2a4c7",
      headingFont: "trebuchet_ms",
      bodyFont: "courier_new",
      borderStyle: "dashed",
      borderWidthPx: 2,
      borderRadiusPx: 8,
      layoutPreset: "two_column_classic",
      pageBackgroundAssetSlug: "pat_kawaii_pixel_crosshatch_007",
      pageBackgroundGradient: null,
      pageBackgroundPatternScalePx: 28,
    },
    sampleQuote: "Matcha lattes, pixel stickers, and handmade scrapbook pages!",
  },
  {
    slug: "official-grunge-zine-punk",
    title: "Grunge Zine & Punk",
    description:
      "Photocopied indie zine contrast with warm sepia paper tones and thick cut-out borders.",
    category: "grunge",
    aesthetic: "grunge",
    tags: ["grunge", "zine", "punk", "indie", "official"],
    isFeatured: false,
    requiredAssetSlugs: ["pat_grunge_micro_bricks_012"],
    requiredFontSlugs: ["courier_new"],
    theme: {
      pageBackgroundColor: "#231d17",
      surfaceColor: "#2e2720",
      accentColor: "#9c6b3b",
      textColor: "#f5ede2",
      linkColor: "#ffd28c",
      borderColor: "#8c7051",
      headingFont: "courier_new",
      bodyFont: "courier_new",
      borderStyle: "solid",
      borderWidthPx: 2,
      borderRadiusPx: 0,
      layoutPreset: "two_column_wide_right",
      pageBackgroundAssetSlug: "pat_grunge_micro_bricks_012",
      pageBackgroundGradient: null,
      pageBackgroundPatternScalePx: 32,
    },
    sampleQuote: "DIY cassette swaps, garage rehearsals, and late-night photocopier zines.",
  },
  {
    slug: "official-vintage-botanical",
    title: "Vintage Botanical Scrapbook",
    description: "Forest-sage headers over warm archival cream with classic serif typography.",
    category: "botanical",
    aesthetic: "botanical",
    tags: ["botanical", "vintage", "sage", "nature", "official"],
    isFeatured: false,
    requiredAssetSlugs: ["pat_botanical_polka_dots_019"],
    requiredFontSlugs: ["georgia", "courier_new"],
    theme: {
      pageBackgroundColor: "#eef4ee",
      surfaceColor: "#fbfdf9",
      accentColor: "#2f6b48",
      textColor: "#1d2e24",
      linkColor: "#205437",
      borderColor: "#8ab096",
      headingFont: "georgia",
      bodyFont: "courier_new",
      borderStyle: "solid",
      borderWidthPx: 1,
      borderRadiusPx: 2,
      layoutPreset: "two_column_classic",
      pageBackgroundAssetSlug: "pat_botanical_polka_dots_019",
      pageBackgroundGradient: null,
      pageBackgroundPatternScalePx: 36,
    },
    sampleQuote: "Field notes, pressed ferns, and quiet Sunday afternoons.",
  },
  {
    slug: "official-cyber-chrome-grid",
    title: "Cyber Chrome Matrix",
    description:
      "Electric cyan gridlines and dark steel surfaces inspired by turn-of-the-millennium cybernet portals.",
    category: "cyber",
    aesthetic: "cyber",
    tags: ["cyber", "chrome", "matrix", "cyan", "official"],
    isFeatured: true,
    requiredAssetSlugs: ["pat_cyber_sparkle_lattice_013"],
    requiredFontSlugs: ["monaco_mono", "courier_new"],
    theme: {
      pageBackgroundColor: "#070f1b",
      surfaceColor: "#0e1a2b",
      accentColor: "#008fb3",
      textColor: "#e6f8ff",
      linkColor: "#4ce6ff",
      borderColor: "#27a5c7",
      headingFont: "monaco_mono",
      bodyFont: "courier_new",
      borderStyle: "solid",
      borderWidthPx: 1,
      borderRadiusPx: 0,
      layoutPreset: "two_column_classic",
      pageBackgroundAssetSlug: "pat_cyber_sparkle_lattice_013",
      pageBackgroundGradient: "linear-gradient(160deg, #070f1b 0%, #10253f 100%)",
      pageBackgroundPatternScalePx: 32,
    },
    sampleQuote: "Connected at 56k. Exploring digital architecture and synth soundscapes.",
  },
  {
    slug: "official-pixel-forest-quest",
    title: "8-Bit Pixel Forest",
    description: "Retro RPG woodland palette with crisp pixel borders and emerald dialogue panels.",
    category: "pixel_art",
    aesthetic: "pixel_art",
    tags: ["pixel", "rpg", "forest", "8bit", "official"],
    isFeatured: false,
    requiredAssetSlugs: ["pat_pixel_art_diagonal_stripe_004"],
    requiredFontSlugs: ["courier_new"],
    theme: {
      pageBackgroundColor: "#142029",
      surfaceColor: "#1d2d38",
      accentColor: "#2a8a52",
      textColor: "#eefaf2",
      linkColor: "#7bffaa",
      borderColor: "#4dc47c",
      headingFont: "courier_new",
      bodyFont: "courier_new",
      borderStyle: "double",
      borderWidthPx: 3,
      borderRadiusPx: 0,
      layoutPreset: "two_column_classic",
      pageBackgroundAssetSlug: "pat_pixel_art_diagonal_stripe_004",
      pageBackgroundGradient: null,
      pageBackgroundPatternScalePx: 24,
    },
    sampleQuote: "Player 1 ready. Collecting chiptunes and pixel art since 1998.",
  },
  {
    slug: "official-vapor-dusk-horizon",
    title: "Vapor Dusk Celestial",
    description:
      "Indigo twilight gradients with warm starlight gold accents and serene celestial balance.",
    category: "celestial",
    aesthetic: "celestial",
    tags: ["celestial", "stars", "dusk", "indigo", "official"],
    isFeatured: false,
    requiredAssetSlugs: ["pat_celestial_pixel_crosshatch_021"],
    requiredFontSlugs: ["verdana", "courier_new"],
    theme: {
      pageBackgroundColor: "#0c1129",
      surfaceColor: "#151d40",
      accentColor: "#4f5fd1",
      textColor: "#f2f4ff",
      linkColor: "#ffd966",
      borderColor: "#7885e6",
      headingFont: "verdana",
      bodyFont: "courier_new",
      borderStyle: "solid",
      borderWidthPx: 1,
      borderRadiusPx: 4,
      layoutPreset: "two_column_classic",
      pageBackgroundAssetSlug: "pat_celestial_pixel_crosshatch_021",
      pageBackgroundGradient: "linear-gradient(135deg, #0c1129 0%, #241b4f 100%)",
      pageBackgroundPatternScalePx: 32,
    },
    sampleQuote: "Stargazing charts, ambient tapes, and midnight reflections.",
  },
  {
    slug: "official-minimalist-typewriter",
    title: "Minimalist Typewriter",
    description:
      "Ultra-clean single-column Courier New editorial page with crisp monochrome borders and distraction-free focus.",
    category: "minimalist",
    aesthetic: "minimalist",
    tags: ["minimalist", "typewriter", "clean", "single-column", "official"],
    isFeatured: false,
    requiredAssetSlugs: ["pat_minimalist_circuit_grid_024"],
    requiredFontSlugs: ["courier_new"],
    theme: {
      pageBackgroundColor: "#f5f6f8",
      surfaceColor: "#ffffff",
      accentColor: "#263244",
      textColor: "#14181f",
      linkColor: "#1e40af",
      borderColor: "#94a3b8",
      headingFont: "courier_new",
      bodyFont: "courier_new",
      borderStyle: "solid",
      borderWidthPx: 1,
      borderRadiusPx: 0,
      layoutPreset: "single_column",
      pageBackgroundAssetSlug: "pat_minimalist_circuit_grid_024",
      pageBackgroundGradient: null,
      pageBackgroundPatternScalePx: 48,
    },
    sampleQuote: "Short essays, reading logs, and quiet digital minimalism.",
  },
  {
    slug: "official-retro-gaming-arcade",
    title: "Retro Gaming Arcade",
    description:
      "Bold arcade midnight navy with high-score crimson headers and electric blue panel borders.",
    category: "retro_gaming",
    aesthetic: "retro_gaming",
    tags: ["arcade", "gaming", "retro", "navy", "official"],
    isFeatured: false,
    requiredAssetSlugs: ["pat_retro_gaming_crt_scanlines_006"],
    requiredFontSlugs: ["lucida_console", "courier_new"],
    theme: {
      pageBackgroundColor: "#101226",
      surfaceColor: "#191c38",
      accentColor: "#c92a2a",
      textColor: "#f1f5ff",
      linkColor: "#66c2ff",
      borderColor: "#4287f5",
      headingFont: "lucida_console",
      bodyFont: "courier_new",
      borderStyle: "solid",
      borderWidthPx: 2,
      borderRadiusPx: 2,
      layoutPreset: "two_column_classic",
      pageBackgroundAssetSlug: "pat_retro_gaming_crt_scanlines_006",
      pageBackgroundGradient: null,
      pageBackgroundPatternScalePx: 24,
    },
    sampleQuote: "INSERT COIN — Favorite console classics, speedruns, and pixel sprites.",
  },
];

function buildOfficialLayoutArtifacts(seed: OfficialLaunchLayoutSeed) {
  const t = seed.theme;
  const doc = {
    schemaVersion: 1,
    theme: {
      paletteSlug: null,
      pageBackgroundColor: t.pageBackgroundColor,
      pageBackgroundGradient: t.pageBackgroundGradient,
      pageBackgroundAssetSlug: t.pageBackgroundAssetSlug,
      pageBackgroundMediaId: null,
      pageBackgroundPatternScalePx: t.pageBackgroundPatternScalePx,
      pageBackgroundRepeat: "repeat",
      pageBackgroundSize: "auto",
      surfaceColor: t.surfaceColor,
      surfaceAltColor: t.surfaceColor,
      accentColor: t.accentColor,
      textColor: t.textColor,
      mutedTextColor: t.textColor,
      linkColor: t.linkColor,
      borderColor: t.borderColor,
      borderStyle: t.borderStyle,
      borderWidthPx: t.borderWidthPx,
      borderRadiusPx: t.borderRadiusPx,
      layoutColumns: t.layoutPreset,
      sectionGapPx: 14,
      cardPaddingPx: 12,
      contentMaxWidthPx: 860,
      headingFont: t.headingFont,
      bodyFont: t.bodyFont,
      baseFontSizePx: 14,
      lineHeight: 1.5,
    },
    decorations: [],
    sections: [
      {
        id: "sec_intro",
        title: "About Demo Member",
        column: t.layoutPreset === "single_column" ? "full" : "left",
        order: 0,
        visible: true,
        collapsible: false,
        style: {},
        subsections: [],
        blocks: [
          {
            id: "blk_quote",
            type: "quote",
            visible: true,
            title: "Status Note",
            body: seed.sampleQuote,
            items: [],
            assetSlug: null,
            mediaId: null,
            altText: "",
          },
        ],
      },
      {
        id: "sec_interests",
        title: "Favorite Retro Things",
        column: t.layoutPreset === "single_column" ? "full" : "right",
        order: 1,
        visible: true,
        collapsible: false,
        style: {},
        subsections: [],
        blocks: [
          {
            id: "blk_list",
            type: "bullet_list",
            visible: true,
            title: "Currently Into",
            body: "",
            items: ["Classic web design", "Hand-picked playlists", "Retro graphics & pixel art"],
            assetSlug: null,
            mediaId: null,
            altText: "",
          },
        ],
      },
    ],
    customCss: "",
    advancedCodeIslands: [],
  };

  const sanitizedHtml = `<div class="ps-profile-root ps-layout-${t.layoutPreset}">
  <section class="ps-section" data-ps-section="sec_intro">
    <h2 class="ps-section-title">About Demo Member</h2>
    <div class="ps-section-body">
      <blockquote class="ps-quote">${seed.sampleQuote.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")}</blockquote>
    </div>
  </section>
  <section class="ps-section" data-ps-section="sec_interests">
    <h2 class="ps-section-title">Favorite Retro Things</h2>
    <div class="ps-section-body">
      <h3 class="ps-block-title">Currently Into</h3>
      <ul class="ps-list">
        <li>Classic web design</li>
        <li>Hand-picked playlists</li>
        <li>Retro graphics &amp; pixel art</li>
      </ul>
    </div>
  </section>
</div>`;

  const gridCols =
    t.layoutPreset === "single_column"
      ? "1fr"
      : t.layoutPreset === "two_column_wide_right"
        ? "minmax(220px, 1fr) minmax(320px, 2fr)"
        : "minmax(240px, 1fr) minmax(300px, 1.5fr)";

  const bgDecl = t.pageBackgroundGradient
    ? `background-color: ${t.pageBackgroundColor}; background-image: ${t.pageBackgroundGradient};`
    : `background-color: ${t.pageBackgroundColor};`;

  const sanitizedCss = `.ps-canvas { ${bgDecl} color: ${t.textColor}; padding: 14px; font-family: "Courier New", Courier, monospace; font-size: 14px; }
.ps-canvas .ps-profile-root { display: grid; grid-template-columns: ${gridCols}; gap: 14px; max-width: 960px; margin: 0 auto; }
.ps-canvas .ps-section { background-color: ${t.surfaceColor}; border: ${t.borderWidthPx}px ${t.borderStyle} ${t.borderColor}; border-radius: ${t.borderRadiusPx}px; padding: 12px; }
.ps-canvas .ps-section-title { margin: 0 0 8px 0; padding: 6px 8px; background-color: ${t.accentColor}; color: #ffffff; font-size: 14px; }
.ps-canvas .ps-quote { margin: 0; padding: 8px 10px; border-left: 3px solid ${t.accentColor}; }
.ps-canvas a { color: ${t.linkColor}; }`;

  const payloadSha256 = createHash("sha256")
    .update("2026-12-p4-v2")
    .update("\0")
    .update(sanitizedHtml)
    .update("\0")
    .update(sanitizedCss)
    .digest("hex");

  return { doc, sanitizedHtml, sanitizedCss, payloadSha256 };
}

interface ManifestAsset {
  slug: string;
  name: string;
  description: string;
  assetType: string;
  category: string;
  aesthetic: string;
  dominantColor: string;
  tags: string[];
  storageKey: string | null;
  thumbnailStorageKey: string | null;
  sha256Hash: string;
  previewSpec: Record<string, unknown>;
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
  moderationStatus: string;
  availabilityStatus: string;
  entitlementTier: string;
}

let cachedManifest: ManifestAsset[] | null = null;

function loadPhase5AssetManifest(): ManifestAsset[] {
  if (cachedManifest) return cachedManifest;
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.join(__dirname, "phase5-asset-manifest.json"),
    path.resolve(process.cwd(), "packages/db/src/phase5-asset-manifest.json"),
    path.resolve(process.cwd(), "../../packages/db/src/phase5-asset-manifest.json"),
  ];
  for (const p of candidates) {
    try {
      const raw = JSON.parse(readFileSync(p, "utf8")) as { assets: ManifestAsset[] };
      if (Array.isArray(raw.assets)) {
        cachedManifest = raw.assets;
        return cachedManifest;
      }
    } catch {
      // try next candidate
    }
  }
  return [];
}

/**
 * Idempotently seeds the full Phase 5 creative catalogue:
 * - All 28 creative categories (`app.creative_categories`)
 * - Phase 4 85 starter assets + all 1,200 Phase 5 verified assets (`app.profile_layout_assets` + `app.asset_versions`)
 * - All 8 curated Official Collections (`app.asset_collections` + `app.asset_collection_items`)
 * - All 12 Official Launch Layouts (`app.community_layouts` + `app.community_layout_revisions`)
 */
export async function seedPhase5Catalogue(pool: pg.Pool): Promise<{
  categoriesSeeded: number;
  assetsSeeded: number;
  collectionsSeeded: number;
  officialLayoutsSeeded: number;
}> {
  // 1. Ensure Phase 4 85 starter assets remain seeded for full backwards compatibility
  await seedStarterStudioAssets(pool);

  // 2. Seed all 28 creative categories
  for (const c of PHASE5_CREATIVE_CATEGORIES) {
    await pool.query(
      `INSERT INTO app.creative_categories (slug, label, scope, description, sort_order, is_active)
       VALUES ($1, $2, $3, $4, $5, true)
       ON CONFLICT (slug) DO UPDATE SET
         label = EXCLUDED.label,
         description = EXCLUDED.description,
         sort_order = EXCLUDED.sort_order`,
      [c.slug, c.label, c.scope, c.description, c.sortOrder],
    );
  }

  // 3. Batch-seed all 1,200 Phase 5 assets in chunks of 100 for fast startup (<150ms)
  const manifestAssets = loadPhase5AssetManifest();
  const CHUNK_SIZE = 100;
  for (let i = 0; i < manifestAssets.length; i += CHUNK_SIZE) {
    const chunk = manifestAssets.slice(i, i + CHUNK_SIZE);
    const values: unknown[] = [];
    const placeholders: string[] = [];
    let p = 1;
    for (const a of chunk) {
      placeholders.push(
        `($${p++}, $${p++}, $${p++}, $${p++}, $${p++}, $${p++}, $${p++}, $${p++}::jsonb, $${p++}, $${p++}, $${p++}, $${p++}::jsonb, $${p++}, $${p++}, $${p++}, $${p++}, $${p++}, $${p++}, $${p++}, $${p++}, $${p++}, $${p++}, $${p++}, $${p++}, $${p++}, $${p++})`,
      );
      values.push(
        a.slug,
        a.name,
        a.description,
        a.assetType,
        a.category,
        a.aesthetic,
        a.dominantColor,
        JSON.stringify(a.tags),
        a.storageKey,
        a.thumbnailStorageKey,
        a.sha256Hash,
        JSON.stringify(a.previewSpec),
        a.mimeType,
        a.width,
        a.height,
        a.isSeamless,
        a.sourceType,
        a.licenseSpdx,
        a.licenseEvidenceUrl,
        a.creatorAttribution,
        a.attributionText,
        a.attributionRequired,
        a.assetVersion,
        a.moderationStatus,
        a.availabilityStatus,
        a.entitlementTier,
      );
    }
    await pool.query(
      `INSERT INTO app.profile_layout_assets (
         slug, name, description, asset_type, category, aesthetic, dominant_color, tags,
         storage_key, thumbnail_storage_key, sha256_hash, preview_spec, mime_type,
         width, height, is_seamless, source_type, license_spdx, license_evidence_url,
         creator_attribution, attribution_text, attribution_required, asset_version,
         moderation_status, availability_status, entitlement_tier
       ) VALUES ${placeholders.join(", ")}
       ON CONFLICT (slug) DO NOTHING`,
      values,
    );
  }

  // Ensure initial v1 asset_versions rows exist for hashed Phase 5 assets
  await pool.query(
    `INSERT INTO app.asset_versions (
       asset_id, version_number, sha256_hash, storage_key, thumbnail_storage_key,
       mime_type, width, height, preview_spec, change_notes
     )
     SELECT id, asset_version, sha256_hash, storage_key, thumbnail_storage_key,
            mime_type, width, height, preview_spec, 'Initial Phase 5 verified launch version'
     FROM app.profile_layout_assets
     WHERE sha256_hash IS NOT NULL
     ON CONFLICT (asset_id, version_number) DO NOTHING`,
  );

  // 4. Seed all 8 curated Official Collections & link representative assets
  for (const col of OFFICIAL_ASSET_COLLECTIONS) {
    const colRes = await pool.query<{ id: string }>(
      `INSERT INTO app.asset_collections (slug, name, description, aesthetic, is_featured, sort_order, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, true)
       ON CONFLICT (slug) DO UPDATE SET
         name = EXCLUDED.name,
         description = EXCLUDED.description
       RETURNING id`,
      [col.slug, col.name, col.description, col.aesthetic, col.isFeatured, col.sortOrder],
    );
    const colId = colRes.rows[0]?.id;
    if (colId) {
      await pool.query(
        `INSERT INTO app.asset_collection_items (collection_id, asset_id, sort_order)
         SELECT $1::uuid, a.id, ROW_NUMBER() OVER (ORDER BY a.asset_type, a.slug)
         FROM app.profile_layout_assets a
         WHERE a.aesthetic = ANY($2::text[])
           AND a.availability_status = 'active'
           AND a.moderation_status = 'approved'
         LIMIT 36
         ON CONFLICT (collection_id, asset_id) DO NOTHING`,
        [colId, col.matchAesthetics],
      );
      await pool.query(
        `UPDATE app.asset_collections c
         SET cover_asset_id = (
           SELECT ci.asset_id FROM app.asset_collection_items ci
           WHERE ci.collection_id = c.id ORDER BY ci.sort_order ASC LIMIT 1
         )
         WHERE c.id = $1::uuid AND c.cover_asset_id IS NULL`,
        [colId],
      );
    }
  }

  // 5. Seed all 12 Official Launch Layouts with compiled sanitized HTML/CSS (policy 2026-12-p4-v2)
  for (const layout of OFFICIAL_LAUNCH_LAYOUTS) {
    const existing = await pool.query<{ id: string }>(
      `SELECT id FROM app.community_layouts WHERE slug = $1 LIMIT 1`,
      [layout.slug],
    );
    if (existing.rows.length > 0) continue;

    const { doc, sanitizedHtml, sanitizedCss, payloadSha256 } =
      buildOfficialLayoutArtifacts(layout);
    const insLayout = await pool.query<{ id: string }>(
      `INSERT INTO app.community_layouts (
         slug, title, description, layout_kind, creator_user_id, category, aesthetic, tags,
         status, published_revision_number, latest_revision_number, is_featured,
         featured_at, license_terms, rights_confirmed_at, published_at
       )
       VALUES ($1, $2, $3, 'official', NULL, $4, $5, $6::jsonb, 'published', 1, 1, $7,
               CASE WHEN $7 THEN now() ELSE NULL END, 'CC0-1.0', now(), now())
       RETURNING id`,
      [
        layout.slug,
        layout.title,
        layout.description,
        layout.category,
        layout.aesthetic,
        JSON.stringify(layout.tags),
        layout.isFeatured,
      ],
    );
    const layoutId = insLayout.rows[0]!.id;
    const insRev = await pool.query<{ id: string }>(
      `INSERT INTO app.community_layout_revisions (
         layout_id, revision_number, change_summary, canonical_document_json,
         template_html_source, template_css_source, sanitized_html, sanitized_css,
         required_asset_slugs, required_font_slugs, security_policy_version,
         payload_sha256, diagnostics_json, status, published_at
       )
       VALUES ($1::uuid, 1, 'Official Phase 5 launch layout', $2::jsonb, $3, $4, $3, $4,
               $5::jsonb, $6::jsonb, '2026-12-p4-v2', $7, '[]'::jsonb, 'published', now())
       RETURNING id`,
      [
        layoutId,
        JSON.stringify(doc),
        sanitizedHtml,
        sanitizedCss,
        JSON.stringify(layout.requiredAssetSlugs),
        JSON.stringify(layout.requiredFontSlugs),
        payloadSha256,
      ],
    );
    await pool.query(
      `UPDATE app.community_layouts SET published_revision_id = $2::uuid WHERE id = $1::uuid`,
      [layoutId, insRev.rows[0]!.id],
    );
  }

  return {
    categoriesSeeded: PHASE5_CREATIVE_CATEGORIES.length,
    assetsSeeded: manifestAssets.length,
    collectionsSeeded: OFFICIAL_ASSET_COLLECTIONS.length,
    officialLayoutsSeeded: OFFICIAL_LAUNCH_LAYOUTS.length,
  };
}
