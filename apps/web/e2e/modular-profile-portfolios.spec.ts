import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import {
  APPEARANCE_COOKIE_NAME,
  getDefaultAppearancePreferences,
  serializeAppearanceCookie,
  type ThemeKey,
} from "@retro-social/themes";

const BASE_URL = process.env.E2E_BASE_URL ?? "http://127.0.0.1:3000";

async function setVisitorThemeCookie(page: Page, themeKey: ThemeKey, environmentKey: string) {
  const prefs = {
    ...getDefaultAppearancePreferences(themeKey),
    environmentKey,
  };
  const parsedUrl = new URL(BASE_URL);
  await page.context().addCookies([
    {
      name: APPEARANCE_COOKIE_NAME,
      value: serializeAppearanceCookie(prefs),
      domain: parsedUrl.hostname,
      path: "/",
      sameSite: "Lax",
    },
  ]);
}

const ARTIFACT_DIR = path.resolve(
  __dirname,
  "../../../scripts/theme-pipeline/artifacts/modular-portfolios-proof",
);

const ART_SVGS = [
  "/theme-assets/tokyo-pocket/tokyo-pocket-backdrop-v3.webp",
  "/theme-assets/aero-paradise/aero-ocean-backdrop.webp",
  "/theme-assets/soft-club-99/soft-club-99-backdrop-v3.webp",
  "/theme-assets/jelly-hardware/jelly-hardware-header-v3.webp",
  "/theme-assets/sugar-exe/sugar-exe-character-mascot-v7.webp",
  "/theme-assets/midnight-scene/midnight-scene-dept-forum-banner-v7.webp",
];

function makeBaseProfile(username: string, displayName: string, headline: string, aboutMe: string) {
  return {
    user: {
      id: `user-${username}`,
      username,
      displayName,
      memberSince: "2025-09-01T00:00:00.000Z",
    },
    profile: {
      headline,
      aboutMe,
      whoIdLikeToMeet: "Fellow creators, indie devs, artists, and classic web fans.",
      personalQuote: "Built with love on Project Space.",
      mood: "Creative",
      avatarMediaId: null,
      bannerMediaId: null,
      isOnline: true,
      lastOnlineAt: "2026-12-11T10:00:00.000Z",
      profileViewCount: 428,
      sections: [
        { sectionKey: "interests", bodyText: "Indie web, creative portfolios, retro computing" },
        { sectionKey: "music", bodyText: "Shibuya-kei, synthwave, jazz fusion" },
      ],
      socialHandles: [{ platform: "github", handleValue: username, canonicalUrl: null }],
    },
    social: {
      friendsCount: 24,
      mutualFriendsCount: 4,
      topFriends: [
        { userId: "f1", username: "retro_kai", displayName: "Kai", avatarMediaId: null },
        { userId: "f2", username: "hana_art", displayName: "Hana", avatarMediaId: null },
      ],
    },
    progression: {
      visible: true,
      currentLevel: 12,
      totalXp: 4850,
      progressPercent: 68,
      achievementsEarnedCount: 9,
      rank: { name: "Web Architect", colorHex: "#184682", artworkUrl: null },
      featuredAchievements: [],
    },
    viewerRelation: {
      isAuthenticated: false,
      isOwner: false,
      friendStatus: "none",
      pendingRequestId: null,
      isFavorite: false,
      canSendPrivateMail: true,
      canStartInstantMessage: true,
      canInviteToGroup: false,
      canInviteToCommunity: false,
      restrictionReasonCode: null,
    },
  };
}

function makeAppearance(opts: {
  bg: string;
  surface: string;
  surfaceAlt: string;
  text: string;
  accent: string;
  link: string;
  border: string;
  headerBg: string;
  headerText: string;
}) {
  return {
    theme: {
      pageBackgroundColor: opts.bg,
      surfaceColor: opts.surface,
      surfaceAltColor: opts.surfaceAlt,
      textColor: opts.text,
      accentColor: opts.accent,
      linkColor: opts.link,
      borderColor: opts.border,
      borderWidthPx: 2,
      borderRadiusPx: 2,
      sectionGapPx: 12,
      headingFont: "courier_new",
      bodyFont: "verdana",
      layoutPreset: "classic_two_col",
    },
    sectionOverrides: {},
    decorations: [],
    headerBg: opts.headerBg,
    headerText: opts.headerText,
  };
}

interface DemoConfig {
  username: string;
  displayName: string;
  headline: string;
  aboutMe: string;
  appearance: ReturnType<typeof makeAppearance>;
  layoutV2: Record<string, unknown>;
  translations?: Array<Record<string, unknown>>;
  guestbook?: Array<Record<string, unknown>>;
}

const DEMO_PROFILES: Record<string, DemoConfig> = {
  // 1. Traditional MySpace-style social profile
  demo_myspace: {
    username: "demo_myspace",
    displayName: "Sora (Classic 2006)",
    headline: "Welcome to my corner of the old web ~ sign my guestbook!",
    aboutMe: "Collecting 88x31 web buttons, burning CD-Rs, and building personal homepages.",
    appearance: makeAppearance({
      bg: "#dce6f5",
      surface: "#ffffff",
      surfaceAlt: "#eef4fc",
      text: "#14213d",
      accent: "#184682",
      link: "#184682",
      border: "#5c7ca8",
      headerBg: "#184682",
      headerText: "#ffffff",
    }),
    guestbook: [
      {
        id: "gb-1",
        bodyText: "Awesome retro profile! Love the 88x31 badges!",
        status: "approved",
        ownerHidden: false,
        createdAt: "2026-12-10T12:00:00.000Z",
        authorUserId: "u2",
        authorUsername: "retro_kai",
        authorDisplayName: "Kai",
      },
    ],
    layoutV2: {
      schemaVersion: 2,
      theme: {},
      defaultLocale: "en",
      supportedLocales: ["en"],
      navigation: { enabled: false, styleVariant: "tabs", alignment: "left" },
      pages: [{ pageId: "home", slug: "home", label: "Home", visible: true, order: 0 }],
      layoutRows: [{ rowId: "r1", pageId: "home", kind: "two_column_classic", order: 0 }],
      modules: [
        {
          instanceId: "mod_summary",
          type: "member_summary",
          pageId: "home",
          rowId: "r1",
          slotIndex: 0,
          order: 0,
          visible: true,
          title: "Sora (Classic 2006)",
          config: {},
          styles: {},
        },
        {
          instanceId: "mod_badges",
          type: "web_badges",
          pageId: "home",
          rowId: "r1",
          slotIndex: 0,
          order: 1,
          visible: true,
          title: "88x31 Web Badges",
          config: {
            badges: [
              { label: "MADE WITH HAND-CODED HTML" },
              { label: "PROJECT SPACE CLASSIC" },
              { label: "CRT APPROVED 1024x768" },
            ],
          },
          styles: {},
        },
        {
          instanceId: "mod_blurbs",
          type: "blurbs",
          pageId: "home",
          rowId: "r1",
          slotIndex: 1,
          order: 0,
          visible: true,
          title: "Sora's Blurbs",
          config: {},
          styles: {},
        },
        {
          instanceId: "mod_interests",
          type: "interests_table",
          pageId: "home",
          rowId: "r1",
          slotIndex: 1,
          order: 1,
          visible: true,
          title: "Sora's Interests",
          config: {},
          styles: {},
        },
        {
          instanceId: "mod_friends",
          type: "friend_space",
          pageId: "home",
          rowId: "r1",
          slotIndex: 1,
          order: 2,
          visible: true,
          title: "Top Friends",
          config: {},
          styles: {},
        },
        {
          instanceId: "mod_guestbook",
          type: "guestbook",
          pageId: "home",
          rowId: "r1",
          slotIndex: 1,
          order: 3,
          visible: true,
          title: "Guestbook",
          config: { promptText: "Drop a note in Sora's guestbook:" },
          styles: {},
        },
      ],
      decorations: [
        {
          id: "dec-star",
          enabled: true,
          targetInstanceId: "mod_blurbs",
          edgeAnchor: "top_right",
          assetSlug: null,
          mediaId: null,
          caption: "★ 2006",
          opacity: 1,
          scale: 1,
        },
      ],
      customCss: "",
      advancedCodeIslands: [],
    },
  },

  // 2. Digital artist with 6-artwork gallery & multiple collections
  demo_artist: {
    username: "demo_artist",
    displayName: "Mika Takahashi — Digital Illustrator",
    headline: "Character concepts, cel-shaded environments & sketchbook studies",
    aboutMe:
      "Freelance digital illustrator crafting nostalgic pixel art, editorial scenes, and original characters.",
    appearance: makeAppearance({
      bg: "#fdf6ec",
      surface: "#fffdf9",
      surfaceAlt: "#f6ebdc",
      text: "#2c1e16",
      accent: "#b84a27",
      link: "#9c3818",
      border: "#c49a74",
      headerBg: "#4a2518",
      headerText: "#fff7ed",
    }),
    layoutV2: {
      schemaVersion: 2,
      theme: {},
      defaultLocale: "en",
      supportedLocales: ["en"],
      navigation: { enabled: false, styleVariant: "pills", alignment: "left" },
      pages: [{ pageId: "home", slug: "home", label: "Home", visible: true, order: 0 }],
      layoutRows: [{ rowId: "r1", pageId: "home", kind: "two_column_classic", order: 0 }],
      modules: [
        {
          instanceId: "art_summary",
          type: "member_summary",
          pageId: "home",
          rowId: "r1",
          slotIndex: 0,
          order: 0,
          visible: true,
          title: "Mika Takahashi",
          config: {},
          styles: {},
        },
        {
          instanceId: "art_avail",
          type: "availability_status",
          pageId: "home",
          rowId: "r1",
          slotIndex: 0,
          order: 1,
          visible: true,
          title: "Commission Status",
          config: {
            status: "open",
            turnaround: "2–3 weeks",
            summary: "3 slots open for December editorial illustrations.",
          },
          styles: {},
        },
        {
          instanceId: "art_gallery_primary",
          type: "art_gallery",
          pageId: "home",
          rowId: "r1",
          slotIndex: 1,
          order: 0,
          visible: true,
          title: "Six-Artwork Featured Showcase",
          preset: "six_artwork_showcase",
          config: {
            preset: "six_artwork_showcase",
            items: Array.from({ length: 6 }, (_, i) => ({
              id: `artwork-${i + 1}`,
              collectionId: "col-main",
              discipline: "art_gallery",
              title: [
                "Harbor Dusk",
                "Midnight Tram",
                "Sunlit Atelier",
                "Botanical Study",
                "Neon Rooftop",
                "Autumn Shrines",
              ][i],
              description: `Original digital illustration #${i + 1} painted in Clip Studio Paint.`,
              locale: "en",
              isFeatured: i === 0,
              displayOrder: i,
              createdYearMonth: `2026-0${i + 4}`,
              toolsTagsJson: ["Clip Studio Paint", "Wacom Intuos"],
              creditsText: "Art by Mika Takahashi",
              rightsDeclaration: "all_rights_reserved",
              metadataJsonb: { category: i % 2 === 0 ? "Environments" : "Characters" },
              viewCount: 120 + i * 35,
              favoriteCount: 18 + i * 5,
              createdAt: "2026-10-01T00:00:00.000Z",
              media: [
                {
                  mediaObjectId: `m-final-${i}`,
                  role: "final",
                  displayOrder: 0,
                  caption: "Final render",
                  altText: `Artwork ${i + 1}`,
                  mediaKind: "image",
                  durationMs: null,
                  waveformPeaksJsonb: null,
                  url: ART_SVGS[i % ART_SVGS.length],
                },
                ...(i === 0
                  ? [
                      {
                        mediaObjectId: "m-wip-0",
                        role: "wip",
                        displayOrder: 1,
                        caption: "Rough sketch WIP",
                        altText: "Harbor Dusk WIP",
                        mediaKind: "image",
                        durationMs: null,
                        waveformPeaksJsonb: null,
                        url: ART_SVGS[3],
                      },
                    ]
                  : []),
              ],
            })),
          },
          styles: {
            root: { borderColor: "#b84a27", borderWidthPx: 2 },
            header: { backgroundColor: "#4a2518", color: "#fff7ed" },
          },
        },
        {
          instanceId: "art_gallery_sketches",
          type: "art_gallery",
          pageId: "home",
          rowId: "r1",
          slotIndex: 1,
          order: 1,
          visible: true,
          title: "Sketchbook & Character Sheets",
          preset: "landscape_grid",
          config: {
            preset: "landscape_grid",
            items: [
              {
                id: "sketch-1",
                collectionId: "col-sketch",
                discipline: "art_gallery",
                title: "Courier Turnaround Sheet",
                description: "Three-view character expression and outfit notes.",
                locale: "en",
                isFeatured: false,
                displayOrder: 0,
                createdYearMonth: "2026-11",
                toolsTagsJson: ["Procreate"],
                creditsText: "Mika Takahashi",
                rightsDeclaration: "all_rights_reserved",
                metadataJsonb: { category: "Concept" },
                viewCount: 84,
                favoriteCount: 11,
                createdAt: "2026-11-01T00:00:00.000Z",
                media: [
                  {
                    mediaObjectId: "sk-1",
                    role: "final",
                    displayOrder: 0,
                    caption: "Sketch",
                    altText: "Courier Turnaround Sheet",
                    mediaKind: "image",
                    durationMs: null,
                    waveformPeaksJsonb: null,
                    url: ART_SVGS[1],
                  },
                ],
              },
              {
                id: "sketch-2",
                collectionId: "col-sketch",
                discipline: "art_gallery",
                title: "Retro Arcade Props",
                description: "Isometric prop explorations for an indie visual novel.",
                locale: "en",
                isFeatured: false,
                displayOrder: 1,
                createdYearMonth: "2026-11",
                toolsTagsJson: ["Aseprite"],
                creditsText: "Mika Takahashi",
                rightsDeclaration: "all_rights_reserved",
                metadataJsonb: { category: "Props" },
                viewCount: 92,
                favoriteCount: 15,
                createdAt: "2026-11-12T00:00:00.000Z",
                media: [
                  {
                    mediaObjectId: "sk-2",
                    role: "final",
                    displayOrder: 0,
                    caption: "Props",
                    altText: "Retro Arcade Props",
                    mediaKind: "image",
                    durationMs: null,
                    waveformPeaksJsonb: null,
                    url: ART_SVGS[2],
                  },
                ],
              },
            ],
          },
          styles: {
            root: { borderColor: "#1d4ed8", borderWidthPx: 2 },
            header: { backgroundColor: "#1e3a5f", color: "#ffffff" },
          },
        },
      ],
      decorations: [],
      customCss: "",
      advancedCodeIslands: [],
    },
  },

  // 3. Voice actor with English & Japanese voice reels & demo reels
  demo_voiceactor: {
    username: "demo_voiceactor",
    displayName: "Kenji Sato — Bilingual Voice Actor",
    headline: "English & Japanese Character, Narration & Commercial Voiceover",
    aboutMe: "Bilingual EN/JA voice talent recording from a broadcast-treated home booth in Tokyo.",
    appearance: makeAppearance({
      bg: "#101828",
      surface: "#182338",
      surfaceAlt: "#22304b",
      text: "#eef4ff",
      accent: "#38bdf8",
      link: "#7dd3fc",
      border: "#3b5278",
      headerBg: "#0f172a",
      headerText: "#f8fafc",
    }),
    translations: [
      {
        locale: "en",
        headline: "English & Japanese Character, Narration & Commercial Voiceover",
        aboutMe:
          "Bilingual EN/JA voice talent recording from a broadcast-treated home booth in Tokyo.",
        whoIdLikeToMeet: "Game directors, animation producers, and indie audio teams.",
        customNavLabelsJson: {},
      },
      {
        locale: "ja",
        headline: "日英バイリンガル声優・ナレーター（キャラクター・ゲーム・CM）",
        aboutMe:
          "東京の防音ブースから、アニメ・ゲーム・ドキュメンタリー向けのバイリンガル音声を収録しています。",
        whoIdLikeToMeet: "インディーゲーム開発者・アニメ制作チーム・音響監督の皆さま。",
        customNavLabelsJson: {},
      },
    ],
    layoutV2: {
      schemaVersion: 2,
      theme: {},
      defaultLocale: "en",
      supportedLocales: ["en", "ja"],
      navigation: { enabled: true, styleVariant: "tabs", alignment: "left" },
      pages: [
        {
          pageId: "home",
          slug: "home",
          label: "Voice Studio",
          localizedLabels: { ja: "ボイススタジオ" },
          visible: true,
          order: 0,
        },
      ],
      layoutRows: [{ rowId: "r1", pageId: "home", kind: "two_column_wide_right", order: 0 }],
      modules: [
        {
          instanceId: "va_summary",
          type: "member_summary",
          pageId: "home",
          rowId: "r1",
          slotIndex: 0,
          order: 0,
          visible: true,
          title: "Kenji Sato (VO)",
          config: {},
          styles: {},
        },
        {
          instanceId: "va_blurbs",
          type: "blurbs",
          pageId: "home",
          rowId: "r1",
          slotIndex: 0,
          order: 1,
          visible: true,
          title: "Bio & Booth Specs",
          localizedTitles: { ja: "プロフィール・収録環境" },
          config: {},
          styles: {},
        },
        {
          instanceId: "va_reels_main",
          type: "voice_reels",
          pageId: "home",
          rowId: "r1",
          slotIndex: 1,
          order: 0,
          visible: true,
          title: "Voice Reels (EN / 日本語)",
          localizedTitles: { ja: "ボイスサンプル（英語・日本語）" },
          config: {
            items: [
              {
                id: "reel-en-1",
                collectionId: "va-col",
                discipline: "voice_reels",
                title: "Starship Captain — Dramatic Monologue (EN)",
                description:
                  "Warm authoritative commander rallying the bridge crew before hyperjump.",
                locale: "en",
                isFeatured: true,
                displayOrder: 0,
                createdYearMonth: "2026-11",
                toolsTagsJson: ["Neumann TLM 103", "Apollo Twin X"],
                creditsText: "Voice & mastering by Kenji Sato",
                rightsDeclaration: "original_work",
                metadataJsonb: {
                  language: "en",
                  performanceStyle: "Character",
                  tone: "Warm Baritone",
                  accent: "General American",
                  emotion: "Determined",
                  vocalTexture: "Crisp",
                  character: "Captain Vance",
                  transcript:
                    "All hands to jump stations. Whatever waits beyond the veil, we face it together.",
                },
                viewCount: 310,
                favoriteCount: 42,
                createdAt: "2026-11-05T00:00:00.000Z",
                media: [
                  {
                    mediaObjectId: "aud-en-1",
                    role: "audio_track",
                    displayOrder: 0,
                    caption: "WAV master",
                    altText: "Starship Captain reel",
                    mediaKind: "audio",
                    durationMs: 42000,
                    waveformPeaksJsonb: Array.from({ length: 40 }, (_, k) =>
                      Number((0.22 + 0.72 * Math.abs(Math.sin(k * 0.45))).toFixed(2)),
                    ),
                  },
                ],
              },
              {
                id: "reel-ja-1",
                collectionId: "va-col",
                discipline: "voice_reels",
                title: "夜明けの探偵 — ナレーション＆キャラクター (JA)",
                description: "落ち着いた低音で語るノワール探偵モノローグ（標準語）。",
                locale: "ja",
                isFeatured: true,
                displayOrder: 1,
                createdYearMonth: "2026-11",
                toolsTagsJson: ["Neumann TLM 103", "WhisperRoom"],
                creditsText: "収録：佐藤健二",
                rightsDeclaration: "original_work",
                metadataJsonb: {
                  language: "ja",
                  performanceStyle: "Narration",
                  tone: "Calm Low",
                  accent: "Tokyo Standard",
                  emotion: "Reflective",
                  vocalTexture: "Velvet",
                  character: "探偵・黒田",
                  transcript: "雨上がりの路地裏に、まだ消えない約束が残っていた。",
                },
                viewCount: 280,
                favoriteCount: 39,
                createdAt: "2026-11-18T00:00:00.000Z",
                media: [
                  {
                    mediaObjectId: "aud-ja-1",
                    role: "audio_track",
                    displayOrder: 0,
                    caption: "Japanese reel",
                    altText: "Japanese narration reel",
                    mediaKind: "audio",
                    durationMs: 36000,
                    waveformPeaksJsonb: Array.from({ length: 40 }, (_, k) =>
                      Number((0.18 + 0.75 * Math.abs(Math.cos(k * 0.38))).toFixed(2)),
                    ),
                  },
                ],
              },
            ],
          },
          styles: {
            waveform: { accentColor: "#38bdf8", backgroundColor: "#0f172a" },
          },
        },
        {
          instanceId: "va_demo_reel",
          type: "portfolio_collection",
          pageId: "home",
          rowId: "r1",
          slotIndex: 1,
          order: 1,
          visible: true,
          title: "2026 Commercial & Animation Demo Reel",
          config: {
            discipline: "demo_reel",
            items: [
              {
                id: "demo-vid-1",
                collectionId: "va-demo",
                discipline: "demo_reel",
                title: "2026 Bilingual Character Reel (60s)",
                description: "Six contrasting character reads cut for game casting directors.",
                locale: "en",
                isFeatured: true,
                displayOrder: 0,
                createdYearMonth: "2026-10",
                toolsTagsJson: ["Reaper", "iZotope RX"],
                creditsText: "Directed by Studio K",
                rightsDeclaration: "original_work",
                metadataJsonb: {},
                viewCount: 410,
                favoriteCount: 53,
                createdAt: "2026-10-10T00:00:00.000Z",
                media: [
                  {
                    mediaObjectId: "vid-1",
                    role: "audio_track",
                    displayOrder: 0,
                    caption: "Demo",
                    altText: "Demo Reel",
                    mediaKind: "audio",
                    durationMs: 60000,
                    waveformPeaksJsonb: Array.from({ length: 36 }, (_, k) =>
                      Number((0.3 + 0.6 * Math.abs(Math.sin(k * 0.6))).toFixed(2)),
                    ),
                  },
                ],
              },
            ],
          },
          styles: {},
        },
      ],
      decorations: [],
      customCss: "",
      advancedCodeIslands: [],
    },
  },

  // 4. Musician with audio portfolio
  demo_musician: {
    username: "demo_musician",
    displayName: "Nadia Vance — Synth & Chiptune Composer",
    headline: "Hardware synths, FM trackers, and indie game soundtracks",
    aboutMe: "Recording analog poly-synths and Yamaha YM2612 chiptunes for original game OSTs.",
    appearance: makeAppearance({
      bg: "#1b1429",
      surface: "#261d3a",
      surfaceAlt: "#31264a",
      text: "#f4ecff",
      accent: "#d946ef",
      link: "#f0abfc",
      border: "#6d4c9f",
      headerBg: "#3b1d66",
      headerText: "#ffffff",
    }),
    layoutV2: {
      schemaVersion: 2,
      theme: {},
      defaultLocale: "en",
      supportedLocales: ["en"],
      navigation: { enabled: false, styleVariant: "pills", alignment: "left" },
      pages: [{ pageId: "home", slug: "home", label: "Discography", visible: true, order: 0 }],
      layoutRows: [{ rowId: "r1", pageId: "home", kind: "two_column_classic", order: 0 }],
      modules: [
        {
          instanceId: "mus_summary",
          type: "member_summary",
          pageId: "home",
          rowId: "r1",
          slotIndex: 0,
          order: 0,
          visible: true,
          title: "Nadia Vance",
          config: {},
          styles: {},
        },
        {
          instanceId: "mus_tracks",
          type: "portfolio_collection",
          pageId: "home",
          rowId: "r1",
          slotIndex: 1,
          order: 0,
          visible: true,
          title: "Original Soundtracks & Singles",
          config: {
            discipline: "music_audio",
            items: [
              {
                id: "track-1",
                collectionId: "mus-col",
                discipline: "music_audio",
                title: "Neon Overpass (1989 Mix)",
                description: "Juno-106 arpeggios layered with LinnDrum percussion.",
                locale: "en",
                isFeatured: true,
                displayOrder: 0,
                createdYearMonth: "2026-11",
                toolsTagsJson: ["Juno-106", "Ableton Live"],
                creditsText: "Composed & mixed by Nadia Vance",
                rightsDeclaration: "original_work",
                metadataJsonb: { bpm: 118, musicalKey: "F Minor" },
                viewCount: 512,
                favoriteCount: 74,
                createdAt: "2026-11-01T00:00:00.000Z",
                media: [
                  {
                    mediaObjectId: "tr-1",
                    role: "audio_track",
                    displayOrder: 0,
                    caption: "Master",
                    altText: "Neon Overpass",
                    mediaKind: "audio",
                    durationMs: 194000,
                    waveformPeaksJsonb: Array.from({ length: 48 }, (_, k) =>
                      Number((0.35 + 0.6 * Math.abs(Math.sin(k * 0.55))).toFixed(2)),
                    ),
                  },
                ],
              },
              {
                id: "track-2",
                collectionId: "mus-col",
                discipline: "music_audio",
                title: "Cassette Rain (Boss Theme)",
                description: "4-operator FM synth battle track composed in Furnace Tracker.",
                locale: "en",
                isFeatured: false,
                displayOrder: 1,
                createdYearMonth: "2026-09",
                toolsTagsJson: ["Furnace Tracker", "YM2612"],
                creditsText: "Nadia Vance",
                rightsDeclaration: "original_work",
                metadataJsonb: { bpm: 142, musicalKey: "D Minor" },
                viewCount: 389,
                favoriteCount: 61,
                createdAt: "2026-09-15T00:00:00.000Z",
                media: [
                  {
                    mediaObjectId: "tr-2",
                    role: "audio_track",
                    displayOrder: 0,
                    caption: "FM master",
                    altText: "Cassette Rain",
                    mediaKind: "audio",
                    durationMs: 148000,
                    waveformPeaksJsonb: Array.from({ length: 48 }, (_, k) =>
                      Number((0.4 + 0.55 * Math.abs(Math.cos(k * 0.7))).toFixed(2)),
                    ),
                  },
                ],
              },
            ],
          },
          styles: { waveform: { accentColor: "#d946ef", backgroundColor: "#1b1429" } },
        },
      ],
      decorations: [],
      customCss: "",
      advancedCodeIslands: [],
    },
  },

  // 5. Photographer with image collections
  demo_photographer: {
    username: "demo_photographer",
    displayName: "Elena Novak — 35mm & Street Photographer",
    headline: "Film grain, coastal fog, and nocturnal architecture",
    aboutMe: "Shooting 35mm Cinestill & Ilford HP5 on classic manual rangefinders.",
    appearance: makeAppearance({
      bg: "#f2f1ed",
      surface: "#ffffff",
      surfaceAlt: "#f7f6f2",
      text: "#1c1c1c",
      accent: "#2e4c3b",
      link: "#2e4c3b",
      border: "#b8b5ab",
      headerBg: "#222222",
      headerText: "#f8f8f6",
    }),
    layoutV2: {
      schemaVersion: 2,
      theme: {},
      defaultLocale: "en",
      supportedLocales: ["en"],
      navigation: { enabled: false, styleVariant: "minimal_links", alignment: "left" },
      pages: [{ pageId: "home", slug: "home", label: "Contact Sheet", visible: true, order: 0 }],
      layoutRows: [{ rowId: "r1", pageId: "home", kind: "two_column_classic", order: 0 }],
      modules: [
        {
          instanceId: "ph_summary",
          type: "member_summary",
          pageId: "home",
          rowId: "r1",
          slotIndex: 0,
          order: 0,
          visible: true,
          title: "Elena Novak",
          config: {},
          styles: {},
        },
        {
          instanceId: "ph_collection",
          type: "portfolio_collection",
          pageId: "home",
          rowId: "r1",
          slotIndex: 1,
          order: 0,
          visible: true,
          title: "35mm Night Walks Series",
          config: {
            discipline: "photography",
            items: [
              {
                id: "photo-1",
                collectionId: "ph-col",
                discipline: "photography",
                title: "Station Platform #4",
                description: "Sodium vapor reflections after midnight rain.",
                locale: "en",
                isFeatured: true,
                displayOrder: 0,
                createdYearMonth: "2026-10",
                toolsTagsJson: ["35mm", "CineStill 800T"],
                creditsText: "Elena Novak",
                rightsDeclaration: "all_rights_reserved",
                metadataJsonb: { camera: "Nikon FM2", lens: "50mm f/1.4" },
                viewCount: 224,
                favoriteCount: 33,
                createdAt: "2026-10-08T00:00:00.000Z",
                media: [
                  {
                    mediaObjectId: "ph-1",
                    role: "primary",
                    displayOrder: 0,
                    caption: "50mm f/1.4",
                    altText: "Station Platform #4",
                    mediaKind: "image",
                    durationMs: null,
                    waveformPeaksJsonb: null,
                    url: ART_SVGS[5],
                  },
                ],
              },
              {
                id: "photo-2",
                collectionId: "ph-col",
                discipline: "photography",
                title: "Harbor Mist",
                description: "Early morning ferry docking in monochrome.",
                locale: "en",
                isFeatured: false,
                displayOrder: 1,
                createdYearMonth: "2026-09",
                toolsTagsJson: ["35mm", "Ilford HP5"],
                creditsText: "Elena Novak",
                rightsDeclaration: "all_rights_reserved",
                metadataJsonb: { camera: "Olympus OM-1", lens: "28mm f/2.8" },
                viewCount: 198,
                favoriteCount: 27,
                createdAt: "2026-09-21T00:00:00.000Z",
                media: [
                  {
                    mediaObjectId: "ph-2",
                    role: "primary",
                    displayOrder: 0,
                    caption: "28mm",
                    altText: "Harbor Mist",
                    mediaKind: "image",
                    durationMs: null,
                    waveformPeaksJsonb: null,
                    url: ART_SVGS[2],
                  },
                ],
              },
            ],
          },
          styles: {},
        },
      ],
      decorations: [],
      customCss: "",
      advancedCodeIslands: [],
    },
  },

  // 6. Developer / engineer with project showcases
  demo_engineer: {
    username: "demo_engineer",
    displayName: "Devon Park — Systems & Hardware Engineer",
    headline: "Rust emulators, RISC-V FPGA cores & open-source audio DSP",
    aboutMe:
      "Building deterministic retro hardware emulators, compact PCBs, and low-latency web tools.",
    appearance: makeAppearance({
      bg: "#0e1512",
      surface: "#15201b",
      surfaceAlt: "#1c2b24",
      text: "#dff7e8",
      accent: "#34d399",
      link: "#6ee7b7",
      border: "#2d5a47",
      headerBg: "#0b2b1e",
      headerText: "#d1fae5",
    }),
    layoutV2: {
      schemaVersion: 2,
      theme: {},
      defaultLocale: "en",
      supportedLocales: ["en"],
      navigation: { enabled: false, styleVariant: "classic_bar", alignment: "left" },
      pages: [{ pageId: "home", slug: "home", label: "Lab", visible: true, order: 0 }],
      layoutRows: [{ rowId: "r1", pageId: "home", kind: "two_column_classic", order: 0 }],
      modules: [
        {
          instanceId: "eng_summary",
          type: "member_summary",
          pageId: "home",
          rowId: "r1",
          slotIndex: 0,
          order: 0,
          visible: true,
          title: "Devon Park",
          config: {},
          styles: {},
        },
        {
          instanceId: "eng_skills",
          type: "skills_matrix",
          pageId: "home",
          rowId: "r1",
          slotIndex: 0,
          order: 1,
          visible: true,
          title: "Engineering Stack",
          config: {
            groups: [
              { label: "Languages", items: ["Rust", "TypeScript", "C++20", "SystemVerilog"] },
              { label: "Hardware", items: ["KiCad", "STM32", "ECP5 FPGA", "Oscilloscope"] },
            ],
          },
          styles: {},
        },
        {
          instanceId: "eng_projects",
          type: "portfolio_collection",
          pageId: "home",
          rowId: "r1",
          slotIndex: 1,
          order: 0,
          visible: true,
          title: "Open-Source Software & Hardware Builds",
          config: {
            discipline: "software_gamedev",
            items: [
              {
                id: "proj-1",
                collectionId: "eng-col",
                discipline: "software_gamedev",
                title: "PicoSynth-16 FPGA Audio Core",
                description:
                  "Cycle-accurate 16-voice wavetable synthesizer implemented in SystemVerilog.",
                locale: "en",
                isFeatured: true,
                displayOrder: 0,
                createdYearMonth: "2026-11",
                toolsTagsJson: ["SystemVerilog", "Rust", "KiCad"],
                creditsText: "MIT Licensed",
                rightsDeclaration: "cc_by",
                metadataJsonb: { repoLanguage: "Rust / Verilog", architecture: "ECP5-25F" },
                viewCount: 640,
                favoriteCount: 91,
                createdAt: "2026-11-10T00:00:00.000Z",
                media: [
                  {
                    mediaObjectId: "eng-1",
                    role: "primary",
                    displayOrder: 0,
                    caption: "PCB schematic",
                    altText: "PicoSynth-16",
                    mediaKind: "image",
                    durationMs: null,
                    waveformPeaksJsonb: null,
                    url: ART_SVGS[3],
                  },
                ],
              },
            ],
          },
          styles: {},
        },
        {
          instanceId: "eng_timeline",
          type: "timeline",
          pageId: "home",
          rowId: "r1",
          slotIndex: 1,
          order: 1,
          visible: true,
          title: "Release Timeline",
          config: {
            entries: [
              {
                year: "2026",
                title: "PicoSynth-16 v1.0",
                detail: "Released open hardware Rev C gerbers.",
              },
              {
                year: "2025",
                title: "RetroCRT Shader Suite",
                detail: "Zero-dependency WebGL scanline renderer.",
              },
            ],
          },
          styles: {},
        },
      ],
      decorations: [],
      customCss: "",
      advancedCodeIslands: [],
    },
  },

  // 7. Highly decorated personal website with custom navigation, subpages & attached artwork
  demo_personal_site: {
    username: "demo_personal_site",
    displayName: "Yuki's Starlight Homepage",
    headline: "Multi-page personal shrine, pixel gallery & guestbook!",
    aboutMe:
      "Welcome to my multi-page personal website inside Project Space — explore Home, Gallery, and Links!",
    appearance: makeAppearance({
      bg: "#fff0f7",
      surface: "#ffffff",
      surfaceAlt: "#ffe4f1",
      text: "#3b1330",
      accent: "#c02674",
      link: "#a21caf",
      border: "#e879b9",
      headerBg: "#831843",
      headerText: "#fff5fa",
    }),
    layoutV2: {
      schemaVersion: 2,
      theme: {},
      defaultLocale: "en",
      supportedLocales: ["en"],
      navigation: {
        enabled: true,
        styleVariant: "pills",
        alignment: "left",
        backgroundColor: "#ffe4f1",
        textColor: "#3b1330",
        activeBackgroundColor: "#c02674",
        activeTextColor: "#ffffff",
        borderColor: "#e879b9",
        borderRadiusPx: 8,
      },
      pages: [
        { pageId: "home", slug: "home", label: "Home", visible: true, order: 0 },
        { pageId: "pg_gallery", slug: "gallery", label: "Pixel Gallery", visible: true, order: 1 },
        { pageId: "pg_links", slug: "links", label: "Webring & Links", visible: true, order: 2 },
      ],
      layoutRows: [
        { rowId: "r_banner", pageId: "home", kind: "full_width", order: 0 },
        { rowId: "r_main", pageId: "home", kind: "two_column_classic", order: 1 },
        { rowId: "r_footer", pageId: "home", kind: "full_width", order: 2 },
        { rowId: "r_gal", pageId: "pg_gallery", kind: "full_width", order: 0 },
        { rowId: "r_links", pageId: "pg_links", kind: "full_width", order: 0 },
      ],
      modules: [
        {
          instanceId: "site_banner",
          type: "custom_banner",
          pageId: "home",
          rowId: "r_banner",
          slotIndex: 0,
          order: 0,
          visible: true,
          title: "Banner",
          config: {
            headline: "★ Welcome to Yuki's Starlight Homepage ★",
            subheadline: "Personal web garden, pixel stickers, and subpages!",
            imageUrl: ART_SVGS[4],
          },
          styles: {
            root: { backgroundColor: "#ffe4f1", borderColor: "#c02674", borderWidthPx: 2 },
          },
        },
        {
          instanceId: "site_summary",
          type: "member_summary",
          pageId: "home",
          rowId: "r_main",
          slotIndex: 0,
          order: 0,
          visible: true,
          title: "Yuki",
          config: {},
          styles: {},
        },
        {
          instanceId: "site_blurbs",
          type: "blurbs",
          pageId: "home",
          rowId: "r_main",
          slotIndex: 1,
          order: 0,
          visible: true,
          title: "About This Shrine",
          config: {},
          styles: {},
        },
        {
          instanceId: "site_footer",
          type: "custom_footer",
          pageId: "home",
          rowId: "r_footer",
          slotIndex: 0,
          order: 0,
          visible: true,
          title: "Footer",
          config: {
            signoffText:
              "Best viewed on a cozy screen · Thanks for visiting Yuki's Starlight Homepage!",
          },
          styles: {},
        },
        {
          instanceId: "site_subpage_gallery",
          type: "art_gallery",
          pageId: "pg_gallery",
          rowId: "r_gal",
          slotIndex: 0,
          order: 0,
          visible: true,
          title: "Yuki's Pixel Sticker Subpage Gallery",
          preset: "six_artwork_showcase",
          config: {
            preset: "six_artwork_showcase",
            items: Array.from({ length: 3 }, (_, i) => ({
              id: `yuki-art-${i}`,
              collectionId: "yuki-col",
              discipline: "art_gallery",
              title: `Starlight Icon #${i + 1}`,
              description: "Hand-pixeled icon crafted for personal web shrines.",
              locale: "en",
              isFeatured: i === 0,
              displayOrder: i,
              createdYearMonth: "2026-11",
              toolsTagsJson: ["Aseprite"],
              creditsText: "Yuki",
              rightsDeclaration: "original_work",
              metadataJsonb: { category: "Pixels" },
              viewCount: 95,
              favoriteCount: 22,
              createdAt: "2026-11-01T00:00:00.000Z",
              media: [
                {
                  mediaObjectId: `yk-${i}`,
                  role: "final",
                  displayOrder: 0,
                  caption: "Pixel art",
                  altText: `Starlight Icon #${i + 1}`,
                  mediaKind: "image",
                  durationMs: null,
                  waveformPeaksJsonb: null,
                  url: ART_SVGS[i % ART_SVGS.length],
                },
              ],
            })),
          },
          styles: {},
        },
        {
          instanceId: "site_subpage_links",
          type: "favorite_websites",
          pageId: "pg_links",
          rowId: "r_links",
          slotIndex: 0,
          order: 0,
          visible: true,
          title: "Neighborhood Webring",
          config: {
            links: [
              {
                label: "Browse Project Space Members",
                href: "/browse",
                note: "Discover other creative homepages",
              },
              {
                label: "Community Layouts Library",
                href: "/layouts",
                note: "Reusable safe retro templates",
              },
            ],
          },
          styles: {},
        },
      ],
      decorations: [
        {
          id: "dec-charm-tl",
          enabled: true,
          targetInstanceId: "site_banner",
          edgeAnchor: "top_right",
          assetSlug: null,
          assetUrl: "/theme-assets/sugar-exe/sugar-puru-cutout.webp",
          mediaId: null,
          caption: "NEW!",
          opacity: 1,
          scale: 1,
        },
        {
          id: "dec-charm-tr",
          enabled: true,
          targetInstanceId: "site_blurbs",
          edgeAnchor: "top_right",
          assetSlug: null,
          assetUrl: "/theme-assets/tokyo-pocket/tokyopocket-charm-v5.webp",
          mediaId: null,
          caption: "STARLIGHT",
          opacity: 1,
          scale: 1,
        },
      ],
      customCss: "",
      advancedCodeIslands: [],
    },
  },
};

async function installDemoMocks(page: Page, visitorTheme = "metro-pulse") {
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const pathname = url.pathname;

    if (pathname.includes("/api/themes")) {
      return route.fulfill({
        status: 404,
        contentType: "application/json",
        body: JSON.stringify({ error: "not_mocked" }),
      });
    }

    if (pathname.includes("/api/auth/session")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ authenticated: false, user: null, csrfToken: null }),
      });
    }

    const userMatch = pathname.match(/\/api\/users\/([^/]+)(?:\/([^/]+))?/);
    if (userMatch) {
      const uname = decodeURIComponent(userMatch[1] ?? "");
      const sub = userMatch[2] ?? "";
      const demo = DEMO_PROFILES[uname];
      if (!demo) {
        return route.fulfill({
          status: 404,
          contentType: "application/json",
          body: JSON.stringify({ error: "not_found" }),
        });
      }
      if (!sub) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(
            makeBaseProfile(demo.username, demo.displayName, demo.headline, demo.aboutMe),
          ),
        });
      }
      if (sub === "layout") {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            hasCustomLayout: true,
            sandboxRenderUrl: null,
            securityPolicyVersion: "v2-modular",
            revisionNumber: 3,
            canvasBackground: {
              pageBackgroundColor: demo.appearance.theme.pageBackgroundColor,
              pageBackgroundGradient: null,
              pageBackgroundImageUrl: null,
              pageBackgroundRepeat: "repeat",
              pageBackgroundSize: "auto",
            },
            profileAppearance: demo.appearance,
            layoutV2: demo.layoutV2,
            compiledModuleStyles: {},
          }),
        });
      }
      if (sub === "translations") {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ items: demo.translations ?? [] }),
        });
      }
      if (sub === "guestbook") {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ items: demo.guestbook ?? [] }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [] }),
      });
    }

    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({}),
    });
  });
}

test.describe("Phase 9.5 Extension — 7 Modular Personal Websites & Creative Portfolios", () => {
  test.beforeAll(() => {
    fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  });

  for (const [idx, [username, demo]] of Object.entries(DEMO_PROFILES).entries()) {
    test(`Demo ${idx + 1}: ${username} renders modular profile with strict isolation & host safety`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1280, height: 900 });
      await installDemoMocks(page, "metro-pulse");
      await setVisitorThemeCookie(page, "metro-pulse", "neon-skyline");

      await page.goto(`/u/${username}`, { waitUntil: "networkidle" });
      await expect(page.getByTestId("modular-profile-renderer")).toBeVisible();

      // Verify visitor global theme is suspended on personal profile (canonical classic host chrome)
      const htmlTheme = await page.evaluate(() => ({
        theme: document.documentElement.getAttribute("data-theme"),
        suspended: document.documentElement.getAttribute("data-profile-route"),
      }));
      expect(htmlTheme.theme).toBe("classic");
      expect(htmlTheme.suspended).toBe("true");

      // Protected ContactPanel is ALWAYS visible and unstyleable
      await expect(page.locator('[data-protected-host-panel="true"]')).toBeVisible();

      // Zero horizontal overflow at 1280px
      const overflow1280 = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow1280).toBeLessThanOrEqual(2);

      // Capture full native proof screenshot
      await page.screenshot({
        path: path.join(ARTIFACT_DIR, `0${idx + 1}-${username}.png`),
        fullPage: true,
      });

      // Verify View Standard Profile rollback restores Classic default layout cleanly
      await page.getByTestId("toggle-standard-profile").click();
      await expect(page.getByTestId("modular-profile-renderer")).toHaveCount(0);
      await expect(page.getByTestId("personal-profile-canvas")).toHaveAttribute(
        "data-profile-theme-owner",
        "canonical-classic",
      );
      await page.getByTestId("toggle-standard-profile").click();
      await expect(page.getByTestId("modular-profile-renderer")).toBeVisible();
    });
  }

  test("Art Gallery: 6-artwork default showcase, WIP/Final toggle, independent multi-gallery styling & lightbox", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await installDemoMocks(page, "sugar-exe");
    await page.goto("/u/demo_artist", { waitUntil: "networkidle" });

    const grid = page.getByTestId("art-gallery-grid-art_gallery_primary");
    await expect(grid).toHaveAttribute("data-gallery-preset", "six_artwork_showcase");
    await expect(grid.locator(".ps-art-card")).toHaveCount(6);

    // Verify independent styling between two Art Gallery instances
    const borders = await page.evaluate(() => {
      const g1 = document.querySelector('[data-ps-module="art_gallery_primary"]');
      const g2 = document.querySelector('[data-ps-module="art_gallery_sketches"]');
      return {
        b1: g1 ? getComputedStyle(g1).borderColor : "",
        b2: g2 ? getComputedStyle(g2).borderColor : "",
      };
    });
    expect(borders.b1).not.toBe(borders.b2);

    // Open full-resolution lightbox modal and close cleanly
    await page.getByTestId("artwork-card-artwork-1").locator("button").first().click();
    await expect(page.getByTestId("art-gallery-lightbox")).toBeVisible();
    await page.getByTestId("lightbox-close-btn").click();
    await expect(page.getByTestId("art-gallery-lightbox")).toHaveCount(0);
  });

  test("Voice Actor: bilingual EN/JA locale switch, voice filters, waveform player (zero autoplay) & detail modal", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await installDemoMocks(page, "terminal-86");
    await page.goto("/u/demo_voiceactor", { waitUntil: "networkidle" });

    // Switch profile locale to Japanese
    await page.getByTestId("locale-btn-ja").click();
    await expect(page.getByText("ボイスサンプル（英語・日本語）")).toBeVisible();

    // Filter voice reels by Japanese language tab
    await page.getByTestId("voice-lang-tab-ja").click();
    await expect(page.getByTestId("voice-reel-row-reel-ja-1")).toBeVisible();
    await expect(page.getByTestId("voice-reel-row-reel-en-1")).toHaveCount(0);

    // Verify native waveform player exists & NEVER autoplays
    const player = page.getByTestId("native-waveform-player").first();
    await expect(player).toBeVisible();
    await expect(page.getByTestId("player-play-toggle").first()).toHaveText("Play");

    // Open detail modal with script/transcript
    await page.getByTestId("voice-detail-open-reel-ja-1").click();
    await expect(page.getByTestId("voice-detail-modal")).toBeVisible();
    await expect(page.getByTestId("voice-detail-modal")).toContainText("雨上がりの路地裏");
  });

  test("Personal Subpages (/u/.../p/gallery), anchored decorations containment, mobile responsiveness & theme restoration on exit", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await installDemoMocks(page, "metro-pulse");
    await setVisitorThemeCookie(page, "metro-pulse", "neon-skyline");

    await page.goto("/u/demo_personal_site", { waitUntil: "networkidle" });
    await expect(page.getByTestId("personal-subpage-nav")).toBeVisible();
    await expect(page.getByTestId("anchored-deco-dec-charm-tl")).toBeVisible();

    // Navigate to personal subpage /u/demo_personal_site/p/gallery
    await page.getByTestId("personal-nav-link-gallery").click();
    await page.waitForURL("**/u/demo_personal_site/p/gallery");
    await expect(page.getByText("Yuki's Pixel Sticker Subpage Gallery")).toBeVisible();

    // Visitor theme MUST remain suspended on subpages too!
    expect(await page.evaluate(() => document.documentElement.getAttribute("data-theme"))).toBe(
      "classic",
    );
    expect(
      await page.evaluate(() => document.documentElement.getAttribute("data-profile-route")),
    ).toBe("true");

    await page.screenshot({
      path: path.join(ARTIFACT_DIR, "08-demo_personal_site-subpage-gallery.png"),
      fullPage: true,
    });

    // Responsive check at 390px mobile — zero horizontal overflow
    await page.setViewportSize({ width: 390, height: 844 });
    const overflowMobile = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflowMobile).toBeLessThanOrEqual(2);

    // Leaving personal profile subpage immediately restores visitor's Metro Pulse theme!
    await page.goto("/about", { waitUntil: "networkidle" });
    expect(await page.evaluate(() => document.documentElement.getAttribute("data-theme"))).toBe(
      "metro-pulse",
    );
    expect(
      await page.evaluate(() => document.documentElement.getAttribute("data-profile-route")),
    ).toBeNull();
  });
});
