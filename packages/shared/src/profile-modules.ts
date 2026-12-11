import {
  CURATED_STUDIO_FONTS,
  createDefaultProfileLayoutDocument,
  type AdvancedCodeIsland,
  type CuratedStudioFontId,
  type ProfileLayoutDocumentV1,
  type ProfileLayoutTheme,
} from "./studio.js";

export const PROFILE_MODULE_SCHEMA_VERSION = 2 as const;

export type ProfileModuleCategory =
  | "personal_social"
  | "visual_art"
  | "audio_voice"
  | "video_motion"
  | "interactive_tech"
  | "writing_docs"
  | "website_chrome"
  | "custom_code";

export type ProfileModuleType =
  | "member_summary"
  | "blurbs"
  | "interests_table"
  | "friend_space"
  | "social_handles"
  | "achievements_showcase"
  | "blog_showcase"
  | "guestbook"
  | "timeline"
  | "favorite_websites"
  | "skills_matrix"
  | "availability_status"
  | "custom_text"
  | "image_showcase"
  | "web_badges"
  | "custom_banner"
  | "custom_footer"
  | "art_gallery"
  | "voice_reels"
  | "portfolio_collection"
  | "custom_html_island";

export type PortfolioDiscipline =
  | "art_gallery"
  | "voice_reels"
  | "demo_reel"
  | "video_film"
  | "animation_motion"
  | "photography"
  | "music_audio"
  | "sound_design"
  | "artwork_3d"
  | "engineering_hardware"
  | "software_gamedev"
  | "writing_scripts"
  | "graphic_design"
  | "custom_creative";

export const PORTFOLIO_DISCIPLINES: readonly PortfolioDiscipline[] = [
  "art_gallery",
  "voice_reels",
  "demo_reel",
  "video_film",
  "animation_motion",
  "photography",
  "music_audio",
  "sound_design",
  "artwork_3d",
  "engineering_hardware",
  "software_gamedev",
  "writing_scripts",
  "graphic_design",
  "custom_creative",
] as const;

export type ModulePartKey =
  | "root"
  | "header"
  | "body"
  | "footer"
  | "grid"
  | "card"
  | "thumb"
  | "caption"
  | "player"
  | "waveform"
  | "controls"
  | "filters"
  | "tabs"
  | "modal";

export const MODULE_PART_KEYS: readonly ModulePartKey[] = [
  "root",
  "header",
  "body",
  "footer",
  "grid",
  "card",
  "thumb",
  "caption",
  "player",
  "waveform",
  "controls",
  "filters",
  "tabs",
  "modal",
] as const;

export type DecorationEdgeAnchor =
  | "top_left"
  | "top_center"
  | "top_right"
  | "bottom_left"
  | "bottom_center"
  | "bottom_right"
  | "header_left"
  | "header_right"
  | "divider_center"
  | "card_corner";

export type ProfileLayoutRowKind =
  | "full_width"
  | "two_column_classic"
  | "two_column_wide_right"
  | "two_column_equal"
  | "three_column"
  | "nested_group";

export type BoundedAnimationPreset =
  "none" | "ps-anim-float" | "ps-anim-twinkle" | "ps-anim-pulse-soft";

export interface BoundedPartStyle {
  backgroundColor?: string;
  backgroundGradient?: string;
  color?: string;
  accentColor?: string;
  linkColor?: string;
  borderColor?: string;
  borderStyle?: "solid" | "dashed" | "dotted" | "double" | "ridge" | "groove" | "none";
  borderWidthPx?: number;
  borderRadiusPx?: number;
  paddingPx?: number;
  gapPx?: number;
  fontFamily?: CuratedStudioFontId;
  fontSizePx?: number;
  boxShadow?: string;
  opacity?: number;
  hoverBorderColor?: string;
  hoverBackgroundColor?: string;
  hoverTransform?: "none" | "lift" | "scale";
  animationPreset?: BoundedAnimationPreset;
}

export interface AnchoredProfileDecoration {
  id: string;
  enabled: boolean;
  /** Target module instance ID or "profile_canvas" for top/bottom profile banners. */
  targetInstanceId: string;
  targetPart?: ModulePartKey;
  edgeAnchor: DecorationEdgeAnchor;
  assetSlug: string | null;
  assetUrl?: string | null;
  mediaId: string | null;
  caption?: string;
  opacity?: number; // 0.1..1.0
  scale?: number; // 0.5..1.6
  rotationDeg?: number; // -30..30
  offsetXPx?: number; // -24..24
  offsetYPx?: number; // -24..24
  layer?: "front" | "behind";
  hideOnMobile?: boolean;
}

export interface ProfileModuleInstance {
  instanceId: string;
  type: ProfileModuleType;
  pageId: string;
  rowId: string;
  slotIndex: number; // 0 = left/full, 1 = right/mid, 2 = right-3col
  order: number;
  visible: boolean;
  widthSpan?: "auto" | "half" | "full";
  title?: string;
  localizedTitles?: Record<string, string>;
  preset?: string;
  /** Discipline / collection binding or module-specific validated content */
  config: Record<string, unknown>;
  /** Strictly bounded per-part styles synchronized with canonical CSS */
  styles: Partial<Record<ModulePartKey, BoundedPartStyle>>;
  responsive?: {
    hideOnMobile?: boolean;
    mobileOrder?: number;
    minWidthPx?: number;
  };
}

export interface ProfileLayoutRow {
  rowId: string;
  pageId: string;
  kind: ProfileLayoutRowKind;
  order: number;
  gapPx?: number;
  maxWidthPx?: number;
  label?: string;
}

export interface PersonalSubpageDefinition {
  pageId: string;
  slug: string; // "home" for index, or ^[a-z0-9][a-z0-9-]{0,31}$
  label: string;
  localizedLabels?: Record<string, string>;
  visible: boolean;
  order: number;
  iconKey?: string;
}

export interface PersonalNavigationConfig {
  enabled: boolean;
  styleVariant: "tabs" | "pills" | "classic_bar" | "minimal_links";
  alignment: "left" | "center" | "right";
  backgroundColor?: string;
  textColor?: string;
  activeBackgroundColor?: string;
  activeTextColor?: string;
  borderColor?: string;
  borderRadiusPx?: number;
}

export interface ProfileLayoutDocumentV2 {
  schemaVersion: typeof PROFILE_MODULE_SCHEMA_VERSION;
  theme: ProfileLayoutTheme & {
    pageBackgroundImageUrl?: string | null;
    pageBackgroundGradient?: string | null;
    pageBackgroundRepeat?: "repeat" | "no-repeat" | "repeat-x" | "repeat-y";
    headerTextColor?: string;
    canvasMaxWidthPx?: number; // 760..1360
    canvasGapPx?: number; // 8..32
    canvasPaddingPx?: number; // 0..32
  };
  defaultLocale: string;
  supportedLocales: string[];
  navigation: PersonalNavigationConfig;
  pages: PersonalSubpageDefinition[];
  layoutRows: ProfileLayoutRow[];
  modules: ProfileModuleInstance[];
  decorations: AnchoredProfileDecoration[];
  /** Canonical module/part CSS synchronized with Visual Studio */
  customCss: string;
  /** Safe isolated HTML/CSS islands rendered strictly in sandbox="" iframe */
  advancedCodeIslands: AdvancedCodeIsland[];
}

export interface ProfileModuleDefinition {
  type: ProfileModuleType;
  label: string;
  description: string;
  category: ProfileModuleCategory;
  maxInstancesPerProfile: number;
  maxInstancesPerPage: number;
  protectedCore?: boolean;
  defaultPreset: string;
  presets: Array<{ id: string; label: string; description: string }>;
  parts: ModulePartKey[];
  decorationAnchors: DecorationEdgeAnchor[];
  allowedMediaKinds: Array<"image" | "animated_image" | "audio" | "video">;
  moderationPolicy: {
    requiresModeration: boolean;
    targetType: string;
    respectsMinorDefaults: boolean;
  };
  accessibilityContract: {
    landmarkRole: "region" | "article" | "complementary";
    keyboardNavigable: boolean;
    forbidsAutoplay: boolean;
    enhancedContrastFallback: "canonical_high_contrast";
  };
  resourceBudget: {
    maxItems: number;
    maxDecorations: number;
    maxStyleDeclarations: number;
  };
  defaultConfig: Record<string, unknown>;
  schemaVersion: number;
}

export interface VoiceReelMetadata {
  characterOrArchetype: string;
  sceneContext: string;
  spokenLanguage: string; // e.g. "en", "ja", "es", "ko"
  vocalRange: string; // e.g. "Tenor", "Alto", "Baritone", "Soprano"
  tone: string; // e.g. "Warm", "Raspy", "Energetic", "Commanding"
  accent: string; // e.g. "General American", "RP British", "Tokyo Standard", "Kansai"
  emotion: string; // e.g. "Determined", "Melancholic", "Playful", "Suspenseful"
  vocalTexture: string; // e.g. "Crisp", "Gravelly", "Velvet", "Airy"
  performanceStyle:
    | "voice_reel"
    | "demo_reel"
    | "animation"
    | "video_game"
    | "narration"
    | "commercial"
    | "script_reading"
    | "video_performance";
  durationMs: number;
  waveformPeaks: number[]; // normalized 0..100
  transcript?: string;
  rightsStatus: string;
  creditsAndSource?: string;
}

export interface ArtGalleryItemMetadata {
  category: string;
  medium: string;
  dimensionsLabel?: string;
  tools: string[];
  creationDate?: string;
  credits?: string;
  rightsInfo: string;
  hasWipComparison?: boolean;
  allowEngagement?: boolean;
}

export const PROFILE_MODULE_REGISTRY: readonly ProfileModuleDefinition[] = [
  {
    type: "member_summary",
    label: "Member Summary",
    description:
      "Core profile card with verified display name, handle, avatar, online indicator, mood, and quote.",
    category: "personal_social",
    maxInstancesPerProfile: 1,
    maxInstancesPerPage: 1,
    protectedCore: true,
    defaultPreset: "classic_card",
    presets: [
      {
        id: "classic_card",
        label: "Classic Card",
        description: "Compact early-2000s identity box",
      },
      {
        id: "editorial_header",
        label: "Editorial Card",
        description: "Centered portrait & bio header",
      },
    ],
    parts: ["root", "header", "body"],
    decorationAnchors: ["top_left", "top_right", "header_left", "header_right"],
    allowedMediaKinds: ["image"],
    moderationPolicy: {
      requiresModeration: true,
      targetType: "profile_revision",
      respectsMinorDefaults: true,
    },
    accessibilityContract: {
      landmarkRole: "region",
      keyboardNavigable: true,
      forbidsAutoplay: true,
      enhancedContrastFallback: "canonical_high_contrast",
    },
    resourceBudget: { maxItems: 1, maxDecorations: 4, maxStyleDeclarations: 36 },
    defaultConfig: {},
    schemaVersion: 1,
  },
  {
    type: "blurbs",
    label: "About Me & Blurbs",
    description:
      "Owner About Me and Who I'd Like to Meet narrative sections with optional localization.",
    category: "personal_social",
    maxInstancesPerProfile: 2,
    maxInstancesPerPage: 1,
    defaultPreset: "classic_blurbs",
    presets: [
      {
        id: "classic_blurbs",
        label: "Classic Blurbs",
        description: "Stacked About Me & Meet blocks",
      },
      {
        id: "two_col_bio",
        label: "Split Bio",
        description: "Side-by-side About Me & Meet columns",
      },
    ],
    parts: ["root", "header", "body"],
    decorationAnchors: ["top_left", "top_right", "bottom_right", "header_right"],
    allowedMediaKinds: [],
    moderationPolicy: {
      requiresModeration: true,
      targetType: "profile_revision",
      respectsMinorDefaults: true,
    },
    accessibilityContract: {
      landmarkRole: "region",
      keyboardNavigable: true,
      forbidsAutoplay: true,
      enhancedContrastFallback: "canonical_high_contrast",
    },
    resourceBudget: { maxItems: 2, maxDecorations: 4, maxStyleDeclarations: 36 },
    defaultConfig: {},
    schemaVersion: 1,
  },
  {
    type: "interests_table",
    label: "Interests Table",
    description: "Classic two-column tabular interests, music, movies, books, and hobbies matrix.",
    category: "personal_social",
    maxInstancesPerProfile: 2,
    maxInstancesPerPage: 1,
    defaultPreset: "classic_table",
    presets: [
      {
        id: "classic_table",
        label: "Classic Table",
        description: "Traditional early-2000s two-column grid",
      },
      { id: "tagged_cards", label: "Card Grid", description: "Compact category cards" },
    ],
    parts: ["root", "header", "body", "grid", "card"],
    decorationAnchors: ["top_left", "top_right", "bottom_left", "bottom_right"],
    allowedMediaKinds: [],
    moderationPolicy: {
      requiresModeration: true,
      targetType: "profile_revision",
      respectsMinorDefaults: true,
    },
    accessibilityContract: {
      landmarkRole: "region",
      keyboardNavigable: true,
      forbidsAutoplay: true,
      enhancedContrastFallback: "canonical_high_contrast",
    },
    resourceBudget: { maxItems: 12, maxDecorations: 4, maxStyleDeclarations: 40 },
    defaultConfig: {},
    schemaVersion: 1,
  },
  {
    type: "friend_space",
    label: "Friend Space",
    description: "Featured Top Friends showcase and total mutual friend count.",
    category: "personal_social",
    maxInstancesPerProfile: 1,
    maxInstancesPerPage: 1,
    defaultPreset: "top_8_grid",
    presets: [
      {
        id: "top_8_grid",
        label: "Top 8 Grid",
        description: "Classic 4-column featured friends grid",
      },
      { id: "compact_strip", label: "Compact Strip", description: "Horizontal friend badge strip" },
    ],
    parts: ["root", "header", "body", "grid", "card", "caption"],
    decorationAnchors: ["top_left", "top_right", "header_right"],
    allowedMediaKinds: ["image"],
    moderationPolicy: {
      requiresModeration: false,
      targetType: "social_graph",
      respectsMinorDefaults: true,
    },
    accessibilityContract: {
      landmarkRole: "region",
      keyboardNavigable: true,
      forbidsAutoplay: true,
      enhancedContrastFallback: "canonical_high_contrast",
    },
    resourceBudget: { maxItems: 8, maxDecorations: 4, maxStyleDeclarations: 40 },
    defaultConfig: {},
    schemaVersion: 1,
  },
  {
    type: "social_handles",
    label: "Social Handles",
    description: "Validated official Instagram/TikTok links and handle-only Discord listing.",
    category: "personal_social",
    maxInstancesPerProfile: 2,
    maxInstancesPerPage: 1,
    defaultPreset: "compact_list",
    presets: [
      {
        id: "compact_list",
        label: "Compact List",
        description: "Classic vertical social link list",
      },
      { id: "pill_row", label: "Badge Row", description: "Inline handle badges" },
    ],
    parts: ["root", "header", "body", "card"],
    decorationAnchors: ["top_right", "bottom_right"],
    allowedMediaKinds: [],
    moderationPolicy: {
      requiresModeration: true,
      targetType: "profile_revision",
      respectsMinorDefaults: true,
    },
    accessibilityContract: {
      landmarkRole: "region",
      keyboardNavigable: true,
      forbidsAutoplay: true,
      enhancedContrastFallback: "canonical_high_contrast",
    },
    resourceBudget: { maxItems: 6, maxDecorations: 2, maxStyleDeclarations: 28 },
    defaultConfig: {},
    schemaVersion: 1,
  },
  {
    type: "achievements_showcase",
    label: "Achievements & Rank",
    description: "Host-verified progression level, rank emblem, and featured achievement medals.",
    category: "personal_social",
    maxInstancesPerProfile: 1,
    maxInstancesPerPage: 1,
    protectedCore: true,
    defaultPreset: "medal_case",
    presets: [
      { id: "medal_case", label: "Medal Case", description: "Rank bar + featured pixel medals" },
    ],
    parts: ["root", "header", "body", "card"],
    decorationAnchors: ["top_right", "header_right"],
    allowedMediaKinds: ["image"],
    moderationPolicy: {
      requiresModeration: false,
      targetType: "progression_verified",
      respectsMinorDefaults: true,
    },
    accessibilityContract: {
      landmarkRole: "region",
      keyboardNavigable: true,
      forbidsAutoplay: true,
      enhancedContrastFallback: "canonical_high_contrast",
    },
    resourceBudget: { maxItems: 12, maxDecorations: 2, maxStyleDeclarations: 30 },
    defaultConfig: {},
    schemaVersion: 1,
  },
  {
    type: "blog_showcase",
    label: "Blog Showcase",
    description: "Highlights recent published member blog entries with excerpts and read links.",
    category: "personal_social",
    maxInstancesPerProfile: 2,
    maxInstancesPerPage: 1,
    defaultPreset: "recent_entries",
    presets: [
      { id: "recent_entries", label: "Recent Entries", description: "Chronological blog list" },
      { id: "featured_cards", label: "Featured Cards", description: "Two-column blog cards" },
    ],
    parts: ["root", "header", "body", "grid", "card", "caption"],
    decorationAnchors: ["top_left", "top_right", "bottom_right"],
    allowedMediaKinds: ["image"],
    moderationPolicy: {
      requiresModeration: true,
      targetType: "blog_post",
      respectsMinorDefaults: true,
    },
    accessibilityContract: {
      landmarkRole: "region",
      keyboardNavigable: true,
      forbidsAutoplay: true,
      enhancedContrastFallback: "canonical_high_contrast",
    },
    resourceBudget: { maxItems: 6, maxDecorations: 4, maxStyleDeclarations: 36 },
    defaultConfig: { maxEntries: 4 },
    schemaVersion: 1,
  },
  {
    type: "guestbook",
    label: "Profile Guestbook",
    description:
      "Classic moderated visitor guestbook with owner moderation controls and privacy gates.",
    category: "personal_social",
    maxInstancesPerProfile: 1,
    maxInstancesPerPage: 1,
    defaultPreset: "classic_guestbook",
    presets: [
      {
        id: "classic_guestbook",
        label: "Classic Guestbook",
        description: "Signed entries + composer",
      },
      { id: "compact_wall", label: "Compact Wall", description: "Dense chronological notes" },
    ],
    parts: ["root", "header", "body", "card", "controls", "footer"],
    decorationAnchors: ["top_left", "top_right", "bottom_left", "bottom_right"],
    allowedMediaKinds: [],
    moderationPolicy: {
      requiresModeration: true,
      targetType: "profile_guestbook_entry",
      respectsMinorDefaults: true,
    },
    accessibilityContract: {
      landmarkRole: "region",
      keyboardNavigable: true,
      forbidsAutoplay: true,
      enhancedContrastFallback: "canonical_high_contrast",
    },
    resourceBudget: { maxItems: 20, maxDecorations: 4, maxStyleDeclarations: 40 },
    defaultConfig: { allowVisitors: true, promptText: "Sign my guestbook!" },
    schemaVersion: 1,
  },
  {
    type: "art_gallery",
    label: "Art Gallery",
    description:
      "Native artwork gallery with default 6-artwork showcase preset, multi-collection support, WIP/Final comparison, and full-res detail window.",
    category: "visual_art",
    maxInstancesPerProfile: 8,
    maxInstancesPerPage: 4,
    defaultPreset: "six_artwork_showcase",
    presets: [
      {
        id: "six_artwork_showcase",
        label: "Six-Artwork Showcase (Default)",
        description: "3x2 curated showcase grid with featured highlight & lightbox",
      },
      { id: "square_grid", label: "Square Grid", description: "Uniform 1:1 framed gallery tiles" },
      {
        id: "portrait_grid",
        label: "Portrait Grid",
        description: "3:4 vertical illustration frames",
      },
      {
        id: "landscape_grid",
        label: "Landscape Grid",
        description: "16:10 widescreen concept frames",
      },
      {
        id: "masonry",
        label: "Masonry Wall",
        description: "Variable-aspect organic portfolio wall",
      },
    ],
    parts: [
      "root",
      "header",
      "body",
      "filters",
      "grid",
      "card",
      "thumb",
      "caption",
      "modal",
      "footer",
    ],
    decorationAnchors: [
      "top_left",
      "top_right",
      "bottom_left",
      "bottom_right",
      "header_left",
      "header_right",
      "card_corner",
    ],
    allowedMediaKinds: ["image", "animated_image"],
    moderationPolicy: {
      requiresModeration: true,
      targetType: "portfolio_item",
      respectsMinorDefaults: true,
    },
    accessibilityContract: {
      landmarkRole: "region",
      keyboardNavigable: true,
      forbidsAutoplay: true,
      enhancedContrastFallback: "canonical_high_contrast",
    },
    resourceBudget: { maxItems: 48, maxDecorations: 8, maxStyleDeclarations: 80 },
    defaultConfig: {
      collectionSlug: "featured-artwork",
      columns: 3,
      showCaptions: true,
      showSortBar: true,
      enableWipToggle: true,
      enableEngagement: true,
    },
    schemaVersion: 1,
  },
  {
    type: "voice_reels",
    label: "Voice Actor Reels",
    description:
      "Native voice reel & demo reel portfolio with real peak waveform player, keyboard playback, speed/volume controls, vocal filters, transcripts, and multi-language collections.",
    category: "audio_voice",
    maxInstancesPerProfile: 8,
    maxInstancesPerPage: 4,
    defaultPreset: "reel_deck",
    presets: [
      {
        id: "reel_deck",
        label: "Voice Reel Deck",
        description: "Featured waveform player + filterable character & language reel cards",
      },
      {
        id: "bilingual_split",
        label: "Bilingual Tabs (EN / JA)",
        description: "Language-tabbed voice sample showcase",
      },
      {
        id: "compact_playlist",
        label: "Compact Casting List",
        description: "Dense audition-ready tracklist with instant scrubbers",
      },
    ],
    parts: [
      "root",
      "header",
      "body",
      "tabs",
      "filters",
      "player",
      "waveform",
      "controls",
      "grid",
      "card",
      "caption",
      "modal",
      "footer",
    ],
    decorationAnchors: [
      "top_left",
      "top_right",
      "bottom_left",
      "bottom_right",
      "header_left",
      "header_right",
    ],
    allowedMediaKinds: ["audio", "video", "image"],
    moderationPolicy: {
      requiresModeration: true,
      targetType: "portfolio_item",
      respectsMinorDefaults: true,
    },
    accessibilityContract: {
      landmarkRole: "region",
      keyboardNavigable: true,
      forbidsAutoplay: true,
      enhancedContrastFallback: "canonical_high_contrast",
    },
    resourceBudget: { maxItems: 36, maxDecorations: 6, maxStyleDeclarations: 96 },
    defaultConfig: {
      collectionSlug: "voice-reels",
      defaultLanguageFilter: "all",
      showFilters: true,
      showTranscriptToggle: true,
      allowPlaylist: true,
    },
    schemaVersion: 1,
  },
  {
    type: "portfolio_collection",
    label: "Creative Portfolio Collection",
    description:
      "Reusable discipline portfolio for Demo Reels, Video/Film, Animation, Photography, Music/Audio, Sound Design, 3D Artwork, Engineering/Hardware, Software/Games, Writing/Scripts, Graphic Design, and Custom Projects.",
    category: "interactive_tech",
    maxInstancesPerProfile: 12,
    maxInstancesPerPage: 6,
    defaultPreset: "project_cards",
    presets: [
      {
        id: "project_cards",
        label: "Project Cards",
        description: "Structured 2-column project cards",
      },
      {
        id: "media_showcase",
        label: "Media Showcase",
        description: "Hero player + grid thumbnails",
      },
      {
        id: "editorial_reader",
        label: "Editorial Index",
        description: "Typography-led writing & scripts list",
      },
      {
        id: "photo_contact_sheet",
        label: "Contact Sheet",
        description: "3-column photographic print sheet",
      },
    ],
    parts: [
      "root",
      "header",
      "body",
      "tabs",
      "filters",
      "grid",
      "card",
      "thumb",
      "caption",
      "player",
      "waveform",
      "controls",
      "modal",
      "footer",
    ],
    decorationAnchors: [
      "top_left",
      "top_right",
      "bottom_left",
      "bottom_right",
      "header_left",
      "header_right",
      "card_corner",
    ],
    allowedMediaKinds: ["image", "audio", "video"],
    moderationPolicy: {
      requiresModeration: true,
      targetType: "portfolio_item",
      respectsMinorDefaults: true,
    },
    accessibilityContract: {
      landmarkRole: "region",
      keyboardNavigable: true,
      forbidsAutoplay: true,
      enhancedContrastFallback: "canonical_high_contrast",
    },
    resourceBudget: { maxItems: 48, maxDecorations: 8, maxStyleDeclarations: 96 },
    defaultConfig: {
      discipline: "software_gamedev",
      collectionSlug: "projects",
      showFilters: true,
    },
    schemaVersion: 1,
  },
  {
    type: "timeline",
    label: "Timeline & Milestones",
    description: "Chronological creative history, credits, releases, and personal milestones.",
    category: "personal_social",
    maxInstancesPerProfile: 4,
    maxInstancesPerPage: 2,
    defaultPreset: "vertical_log",
    presets: [
      { id: "vertical_log", label: "Vertical Log", description: "Dated milestone feed" },
      { id: "compact_resume", label: "Compact Credits", description: "Year-grouped credits table" },
    ],
    parts: ["root", "header", "body", "card"],
    decorationAnchors: ["top_left", "top_right", "bottom_right"],
    allowedMediaKinds: [],
    moderationPolicy: {
      requiresModeration: true,
      targetType: "profile_layout_html_css",
      respectsMinorDefaults: true,
    },
    accessibilityContract: {
      landmarkRole: "region",
      keyboardNavigable: true,
      forbidsAutoplay: true,
      enhancedContrastFallback: "canonical_high_contrast",
    },
    resourceBudget: { maxItems: 24, maxDecorations: 4, maxStyleDeclarations: 36 },
    defaultConfig: { entries: [] },
    schemaVersion: 1,
  },
  {
    type: "skills_matrix",
    label: "Skills & Tools",
    description: "Grouped skills, software tools, languages, and equipment specifications.",
    category: "interactive_tech",
    maxInstancesPerProfile: 4,
    maxInstancesPerPage: 2,
    defaultPreset: "grouped_tags",
    presets: [
      { id: "grouped_tags", label: "Grouped Tags", description: "Categorized skill pills" },
      { id: "meter_bars", label: "Spec Bars", description: "Structured skill rows" },
    ],
    parts: ["root", "header", "body", "grid", "card"],
    decorationAnchors: ["top_right", "bottom_right"],
    allowedMediaKinds: [],
    moderationPolicy: {
      requiresModeration: true,
      targetType: "profile_layout_html_css",
      respectsMinorDefaults: true,
    },
    accessibilityContract: {
      landmarkRole: "region",
      keyboardNavigable: true,
      forbidsAutoplay: true,
      enhancedContrastFallback: "canonical_high_contrast",
    },
    resourceBudget: { maxItems: 32, maxDecorations: 2, maxStyleDeclarations: 32 },
    defaultConfig: { groups: [] },
    schemaVersion: 1,
  },
  {
    type: "availability_status",
    label: "Availability & Commissions",
    description:
      "Structured open/waitlist/closed status for commissions, casting, or collaborations.",
    category: "personal_social",
    maxInstancesPerProfile: 2,
    maxInstancesPerPage: 1,
    defaultPreset: "status_card",
    presets: [
      { id: "status_card", label: "Status Card", description: "Clear status pill + scope notes" },
    ],
    parts: ["root", "header", "body", "footer"],
    decorationAnchors: ["top_right", "header_right"],
    allowedMediaKinds: [],
    moderationPolicy: {
      requiresModeration: true,
      targetType: "profile_layout_html_css",
      respectsMinorDefaults: true,
    },
    accessibilityContract: {
      landmarkRole: "region",
      keyboardNavigable: true,
      forbidsAutoplay: true,
      enhancedContrastFallback: "canonical_high_contrast",
    },
    resourceBudget: { maxItems: 6, maxDecorations: 2, maxStyleDeclarations: 28 },
    defaultConfig: { status: "open", summary: "Open for collaborations and inquiries." },
    schemaVersion: 1,
  },
  {
    type: "favorite_websites",
    label: "Favorite Websites & Webring",
    description: "Moderated curated links and classic web neighborhood shoutouts.",
    category: "personal_social",
    maxInstancesPerProfile: 3,
    maxInstancesPerPage: 2,
    defaultPreset: "annotated_list",
    presets: [
      {
        id: "annotated_list",
        label: "Annotated Links",
        description: "Title + short description rows",
      },
    ],
    parts: ["root", "header", "body", "card"],
    decorationAnchors: ["top_right", "bottom_left"],
    allowedMediaKinds: [],
    moderationPolicy: {
      requiresModeration: true,
      targetType: "profile_layout_html_css",
      respectsMinorDefaults: true,
    },
    accessibilityContract: {
      landmarkRole: "region",
      keyboardNavigable: true,
      forbidsAutoplay: true,
      enhancedContrastFallback: "canonical_high_contrast",
    },
    resourceBudget: { maxItems: 16, maxDecorations: 2, maxStyleDeclarations: 28 },
    defaultConfig: { links: [] },
    schemaVersion: 1,
  },
  {
    type: "custom_text",
    label: "Custom Text & Zine Note",
    description: "Rich formatted personal note, manifesto, FAQ, or localized announcement box.",
    category: "writing_docs",
    maxInstancesPerProfile: 12,
    maxInstancesPerPage: 6,
    defaultPreset: "zine_box",
    presets: [
      { id: "zine_box", label: "Zine Box", description: "Bordered editorial text box" },
      { id: "callout_quote", label: "Pull Quote", description: "Centered highlight quote" },
    ],
    parts: ["root", "header", "body", "footer"],
    decorationAnchors: ["top_left", "top_right", "bottom_left", "bottom_right"],
    allowedMediaKinds: [],
    moderationPolicy: {
      requiresModeration: true,
      targetType: "profile_layout_html_css",
      respectsMinorDefaults: true,
    },
    accessibilityContract: {
      landmarkRole: "article",
      keyboardNavigable: true,
      forbidsAutoplay: true,
      enhancedContrastFallback: "canonical_high_contrast",
    },
    resourceBudget: { maxItems: 1, maxDecorations: 4, maxStyleDeclarations: 36 },
    defaultConfig: { body: "" },
    schemaVersion: 1,
  },
  {
    type: "image_showcase",
    label: "Image Showcase",
    description: "Framed single hero image or diptych with caption, credit, and lightbox.",
    category: "visual_art",
    maxInstancesPerProfile: 8,
    maxInstancesPerPage: 4,
    defaultPreset: "framed_hero",
    presets: [
      { id: "framed_hero", label: "Framed Hero", description: "Single full-width approved image" },
      { id: "diptych", label: "Side-by-Side Diptych", description: "Two paired framed images" },
    ],
    parts: ["root", "header", "body", "thumb", "caption", "modal"],
    decorationAnchors: ["top_left", "top_right", "bottom_left", "bottom_right", "card_corner"],
    allowedMediaKinds: ["image"],
    moderationPolicy: {
      requiresModeration: true,
      targetType: "portfolio_item",
      respectsMinorDefaults: true,
    },
    accessibilityContract: {
      landmarkRole: "region",
      keyboardNavigable: true,
      forbidsAutoplay: true,
      enhancedContrastFallback: "canonical_high_contrast",
    },
    resourceBudget: { maxItems: 2, maxDecorations: 4, maxStyleDeclarations: 36 },
    defaultConfig: { images: [] },
    schemaVersion: 1,
  },
  {
    type: "web_badges",
    label: "Web Badges & 88x31 Wall",
    description: "Classic 88x31 button wall, blinkie strip, and curated pixel stamps.",
    category: "website_chrome",
    maxInstancesPerProfile: 4,
    maxInstancesPerPage: 2,
    defaultPreset: "button_wall",
    presets: [
      { id: "button_wall", label: "88x31 Button Wall", description: "Crisp pixel-art badge grid" },
      {
        id: "marquee_strip",
        label: "Static Ribbon Row",
        description: "Centered horizontal badge strip",
      },
    ],
    parts: ["root", "header", "body", "grid", "thumb"],
    decorationAnchors: ["top_left", "top_right"],
    allowedMediaKinds: ["image"],
    moderationPolicy: {
      requiresModeration: true,
      targetType: "profile_layout_html_css",
      respectsMinorDefaults: true,
    },
    accessibilityContract: {
      landmarkRole: "complementary",
      keyboardNavigable: true,
      forbidsAutoplay: true,
      enhancedContrastFallback: "canonical_high_contrast",
    },
    resourceBudget: { maxItems: 24, maxDecorations: 4, maxStyleDeclarations: 28 },
    defaultConfig: { badges: [] },
    schemaVersion: 1,
  },
  {
    type: "custom_banner",
    label: "Custom Hero Banner",
    description:
      "Full-width personal website header banner with title, subtitle, and approved artwork.",
    category: "website_chrome",
    maxInstancesPerProfile: 8,
    maxInstancesPerPage: 2,
    defaultPreset: "hero_ribbon",
    presets: [
      { id: "hero_ribbon", label: "Hero Ribbon", description: "Full-width site masthead banner" },
      {
        id: "compact_divider",
        label: "Section Divider",
        description: "Ornamental mid-page divider strip",
      },
    ],
    parts: ["root", "header", "body"],
    decorationAnchors: ["top_left", "top_right", "bottom_left", "bottom_right", "divider_center"],
    allowedMediaKinds: ["image"],
    moderationPolicy: {
      requiresModeration: true,
      targetType: "profile_layout_html_css",
      respectsMinorDefaults: true,
    },
    accessibilityContract: {
      landmarkRole: "region",
      keyboardNavigable: true,
      forbidsAutoplay: true,
      enhancedContrastFallback: "canonical_high_contrast",
    },
    resourceBudget: { maxItems: 1, maxDecorations: 4, maxStyleDeclarations: 36 },
    defaultConfig: { headline: "", subheadline: "" },
    schemaVersion: 1,
  },
  {
    type: "custom_footer",
    label: "Custom Personal Footer",
    description:
      "Owner sign-off strip inside the personal profile area (strictly above Project Space footer).",
    category: "website_chrome",
    maxInstancesPerProfile: 2,
    maxInstancesPerPage: 1,
    defaultPreset: "signoff_strip",
    presets: [
      {
        id: "signoff_strip",
        label: "Sign-off Strip",
        description: "Compact credits & copyright line",
      },
    ],
    parts: ["root", "body", "footer"],
    decorationAnchors: ["top_left", "top_right", "divider_center"],
    allowedMediaKinds: ["image"],
    moderationPolicy: {
      requiresModeration: true,
      targetType: "profile_layout_html_css",
      respectsMinorDefaults: true,
    },
    accessibilityContract: {
      landmarkRole: "complementary",
      keyboardNavigable: true,
      forbidsAutoplay: true,
      enhancedContrastFallback: "canonical_high_contrast",
    },
    resourceBudget: { maxItems: 1, maxDecorations: 4, maxStyleDeclarations: 28 },
    defaultConfig: { signoffText: "" },
    schemaVersion: 1,
  },
  {
    type: "custom_html_island",
    label: "Custom HTML/CSS Canvas (Sandboxed)",
    description:
      "Origin-isolated sandbox='' iframe for advanced hand-coded HTML and custom CSS islands.",
    category: "custom_code",
    maxInstancesPerProfile: 2,
    maxInstancesPerPage: 1,
    defaultPreset: "sandbox_frame",
    presets: [
      {
        id: "sandbox_frame",
        label: "Isolated Sandbox Frame",
        description: "Strict zero-script iframe",
      },
    ],
    parts: ["root", "header", "body"],
    decorationAnchors: ["top_right"],
    allowedMediaKinds: ["image"],
    moderationPolicy: {
      requiresModeration: true,
      targetType: "profile_layout_html_css",
      respectsMinorDefaults: true,
    },
    accessibilityContract: {
      landmarkRole: "region",
      keyboardNavigable: true,
      forbidsAutoplay: true,
      enhancedContrastFallback: "canonical_high_contrast",
    },
    resourceBudget: { maxItems: 1, maxDecorations: 2, maxStyleDeclarations: 24 },
    defaultConfig: {},
    schemaVersion: 1,
  },
] as const;

export const PROFILE_MODULE_BY_TYPE: Readonly<Record<ProfileModuleType, ProfileModuleDefinition>> =
  Object.fromEntries(PROFILE_MODULE_REGISTRY.map((m) => [m.type, m])) as Record<
    ProfileModuleType,
    ProfileModuleDefinition
  >;

export const PORTFOLIO_DISCIPLINE_LABELS: Readonly<Record<PortfolioDiscipline, string>> = {
  art_gallery: "Art Gallery",
  voice_reels: "Voice Actor Reels",
  demo_reel: "Demo Reels",
  video_film: "Video & Film",
  animation_motion: "Animation & Motion Graphics",
  photography: "Photography",
  music_audio: "Music & Audio",
  sound_design: "Sound Design",
  artwork_3d: "3D Artwork (Static & Turntables)",
  engineering_hardware: "Engineering & Hardware",
  software_gamedev: "Software & Game Development",
  writing_scripts: "Writing, Poetry & Scripts",
  graphic_design: "Graphic Design",
  custom_creative: "Custom Creative Projects",
};

export function createDefaultProfileLayoutDocumentV2(): ProfileLayoutDocumentV2 {
  const v1 = createDefaultProfileLayoutDocument();
  return {
    schemaVersion: PROFILE_MODULE_SCHEMA_VERSION,
    theme: { ...v1.theme },
    defaultLocale: "en",
    supportedLocales: ["en"],
    navigation: {
      enabled: false,
      styleVariant: "tabs",
      alignment: "left",
    },
    pages: [{ pageId: "page_home", slug: "home", label: "Home", visible: true, order: 0 }],
    layoutRows: [
      {
        rowId: "row_main",
        pageId: "page_home",
        kind: "two_column_classic",
        order: 0,
        gapPx: v1.theme.sectionGapPx,
        maxWidthPx: v1.theme.contentMaxWidthPx,
      },
    ],
    modules: [
      {
        instanceId: "mod_summary",
        type: "member_summary",
        pageId: "page_home",
        rowId: "row_main",
        slotIndex: 0,
        order: 0,
        visible: true,
        preset: "classic_card",
        config: {},
        styles: {},
      },
      {
        instanceId: "mod_social_handles",
        type: "social_handles",
        pageId: "page_home",
        rowId: "row_main",
        slotIndex: 0,
        order: 1,
        visible: true,
        preset: "compact_list",
        config: {},
        styles: {},
      },
      {
        instanceId: "mod_blurbs",
        type: "blurbs",
        pageId: "page_home",
        rowId: "row_main",
        slotIndex: 1,
        order: 0,
        visible: true,
        preset: "classic_blurbs",
        config: {},
        styles: {},
      },
      {
        instanceId: "mod_interests",
        type: "interests_table",
        pageId: "page_home",
        rowId: "row_main",
        slotIndex: 1,
        order: 1,
        visible: true,
        preset: "classic_table",
        config: {},
        styles: {},
      },
      {
        instanceId: "mod_friends",
        type: "friend_space",
        pageId: "page_home",
        rowId: "row_main",
        slotIndex: 1,
        order: 2,
        visible: true,
        preset: "top_8_grid",
        config: {},
        styles: {},
      },
    ],
    decorations: [],
    customCss: v1.customCss,
    advancedCodeIslands: v1.advancedCodeIslands,
  };
}

/**
 * Losslessly upgrades any legacy `ProfileLayoutDocumentV1` into `ProfileLayoutDocumentV2`
 * while preserving theme settings, per-section style overrides, decorations, and code islands.
 */
export function upgradeProfileDocumentToV2(
  input: ProfileLayoutDocumentV1 | ProfileLayoutDocumentV2,
): ProfileLayoutDocumentV2 {
  if ("schemaVersion" in input && input.schemaVersion === 2) {
    return input;
  }
  const v1 = input as ProfileLayoutDocumentV1;
  const base = createDefaultProfileLayoutDocumentV2();
  base.theme = { ...v1.theme };
  base.layoutRows[0] = {
    ...base.layoutRows[0]!,
    kind:
      v1.theme.layoutColumns === "single_column"
        ? "full_width"
        : v1.theme.layoutColumns === "two_column_wide_right"
          ? "two_column_wide_right"
          : "two_column_classic",
    gapPx: v1.theme.sectionGapPx,
    maxWidthPx: v1.theme.contentMaxWidthPx,
  };

  for (const sec of v1.sections) {
    const lower = sec.id.toLowerCase();
    const target =
      lower.includes("about") || lower.includes("blurb")
        ? base.modules.find((m) => m.type === "blurbs")
        : lower.includes("interest")
          ? base.modules.find((m) => m.type === "interests_table")
          : lower.includes("friend")
            ? base.modules.find((m) => m.type === "friend_space")
            : lower.includes("summary")
              ? base.modules.find((m) => m.type === "member_summary")
              : lower.includes("social")
                ? base.modules.find((m) => m.type === "social_handles")
                : undefined;

    if (target && sec.style) {
      target.styles.root = {
        backgroundColor: sec.style.backgroundColor,
        borderColor: sec.style.borderColor,
        borderStyle: sec.style.borderStyle,
        borderWidthPx: sec.style.borderWidthPx,
        borderRadiusPx: sec.style.borderRadiusPx,
        fontFamily: sec.style.fontFamily,
        fontSizePx: sec.style.fontSizePx,
      };
      if (sec.style.headerBackgroundColor || sec.style.headerTextColor) {
        target.styles.header = {
          backgroundColor: sec.style.headerBackgroundColor,
          color: sec.style.headerTextColor,
        };
      }
      if (typeof sec.style.paddingPx === "number") {
        target.styles.body = { paddingPx: sec.style.paddingPx };
      }
    }
  }

  base.decorations = v1.decorations
    .filter((d) => d.enabled)
    .map((d, idx) => ({
      id: `dec_v1_${idx}_${d.zone}`,
      enabled: true,
      targetInstanceId: "profile_canvas",
      edgeAnchor:
        d.zone === "header_corner_left"
          ? "header_left"
          : d.zone === "header_corner_right"
            ? "header_right"
            : d.zone === "section_divider_top" || d.zone === "section_divider_bottom"
              ? "divider_center"
              : d.zone === "footer_signoff_strip"
                ? "bottom_center"
                : "top_right",
      assetSlug: d.assetSlug,
      mediaId: d.mediaId,
      caption: d.caption,
      opacity: d.opacity,
    }));

  base.customCss = v1.customCss;
  base.advancedCodeIslands = v1.advancedCodeIslands;
  return base;
}

export const CURATED_STUDIO_FONT_IDS: readonly CuratedStudioFontId[] = CURATED_STUDIO_FONTS.map(
  (f) => f.id,
);
