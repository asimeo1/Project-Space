/**
 * Phase 7 Original Retro Emoticon Catalogue — 48 first-party CC0-1.0 crisp 16x16 pixel-art SVGs
 * across 9 categories. Zero external URLs, zero copyrighted packs, reduced-motion static by default.
 */

export type ForumEmoticonCategory =
  | "expressions"
  | "reactions"
  | "celebrations"
  | "sadness"
  | "surprise"
  | "confusion"
  | "humour"
  | "hearts"
  | "retro_internet";

export interface ForumEmoticonSeed {
  key: string;
  shortcode: string;
  label: string;
  category: ForumEmoticonCategory;
  svgMarkup: string;
  license: "CC0-1.0";
  sortOrder: number;
}

function faceSvg(bg: string, inner: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="16" height="16" shape-rendering="crispEdges"><rect x="3" y="1" width="10" height="14" fill="#1a1a1a"/><rect x="1" y="3" width="14" height="10" fill="#1a1a1a"/><rect x="2" y="2" width="12" height="12" fill="${bg}"/><rect x="3" y="2" width="10" height="1" fill="#ffffff" fill-opacity="0.35"/>${inner}</svg>`;
}

function iconSvg(inner: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="16" height="16" shape-rendering="crispEdges">${inner}</svg>`;
}

function heartSvg(fill: string, accent: string): string {
  return iconSvg(
    `<path d="M3 2h3v1h1v1h2V3h1V2h3v1h1v4h-1v2h-1v1h-1v1h-1v1H9v1H7v-1H6v-1H5v-1H4V9H3V7H2V3h1V2z" fill="#1a1a1a"/><path d="M3 3h3v1h1v1h2V4h1V3h3v4h-1v2h-1v1h-1v1H9v1H7v-1H6v-1H5V9H4V7H3V3z" fill="${fill}"/><rect x="4" y="4" width="2" height="2" fill="${accent}"/>`,
  );
}

export const PHASE7_EMOTICONS: readonly ForumEmoticonSeed[] = [
  // 1. Expressions (8)
  {
    key: "smile",
    shortcode: ":smile:",
    label: "Smile",
    category: "expressions",
    svgMarkup: faceSvg(
      "#ffd633",
      `<rect x="5" y="5" width="2" height="2" fill="#1a1a1a"/><rect x="9" y="5" width="2" height="2" fill="#1a1a1a"/><rect x="4" y="9" width="1" height="1" fill="#1a1a1a"/><rect x="5" y="10" width="6" height="1" fill="#1a1a1a"/><rect x="11" y="9" width="1" height="1" fill="#1a1a1a"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 1,
  },
  {
    key: "grin",
    shortcode: ":grin:",
    label: "Big Grin",
    category: "expressions",
    svgMarkup: faceSvg(
      "#ffd633",
      `<rect x="5" y="5" width="2" height="2" fill="#1a1a1a"/><rect x="9" y="5" width="2" height="2" fill="#1a1a1a"/><rect x="4" y="9" width="8" height="3" fill="#1a1a1a"/><rect x="5" y="9" width="6" height="2" fill="#ffffff"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 2,
  },
  {
    key: "wink",
    shortcode: ":wink:",
    label: "Wink",
    category: "expressions",
    svgMarkup: faceSvg(
      "#ffd633",
      `<rect x="5" y="5" width="2" height="2" fill="#1a1a1a"/><rect x="9" y="6" width="3" height="1" fill="#1a1a1a"/><rect x="5" y="10" width="6" height="1" fill="#1a1a1a"/><rect x="11" y="9" width="1" height="1" fill="#1a1a1a"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 3,
  },
  {
    key: "blush",
    shortcode: ":blush:",
    label: "Blush",
    category: "expressions",
    svgMarkup: faceSvg(
      "#ffd633",
      `<rect x="5" y="5" width="2" height="2" fill="#1a1a1a"/><rect x="9" y="5" width="2" height="2" fill="#1a1a1a"/><rect x="3" y="8" width="2" height="2" fill="#ff7a99"/><rect x="11" y="8" width="2" height="2" fill="#ff7a99"/><rect x="6" y="10" width="4" height="1" fill="#1a1a1a"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 4,
  },
  {
    key: "cool",
    shortcode: ":cool:",
    label: "Cool Shades",
    category: "expressions",
    svgMarkup: faceSvg(
      "#ffd633",
      `<rect x="2" y="5" width="12" height="1" fill="#111111"/><rect x="3" y="5" width="4" height="3" fill="#111111"/><rect x="9" y="5" width="4" height="3" fill="#111111"/><rect x="4" y="6" width="1" height="1" fill="#7ec8ff"/><rect x="10" y="6" width="1" height="1" fill="#7ec8ff"/><rect x="5" y="10" width="6" height="1" fill="#1a1a1a"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 5,
  },
  {
    key: "neutral",
    shortcode: ":neutral:",
    label: "Neutral",
    category: "expressions",
    svgMarkup: faceSvg(
      "#ffd633",
      `<rect x="5" y="5" width="2" height="2" fill="#1a1a1a"/><rect x="9" y="5" width="2" height="2" fill="#1a1a1a"/><rect x="5" y="10" width="6" height="1" fill="#1a1a1a"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 6,
  },
  {
    key: "sleepy",
    shortcode: ":sleepy:",
    label: "Sleepy",
    category: "expressions",
    svgMarkup: faceSvg(
      "#ffe066",
      `<rect x="4" y="6" width="3" height="1" fill="#1a1a1a"/><rect x="9" y="6" width="3" height="1" fill="#1a1a1a"/><rect x="7" y="10" width="2" height="2" fill="#1a1a1a"/><rect x="11" y="2" width="3" height="1" fill="#2f5aa0"/><rect x="12" y="3" width="1" height="1" fill="#2f5aa0"/><rect x="11" y="4" width="3" height="1" fill="#2f5aa0"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 7,
  },
  {
    key: "wink_tongue",
    shortcode: ":wink_tongue:",
    label: "Wink Tongue",
    category: "expressions",
    svgMarkup: faceSvg(
      "#ffd633",
      `<rect x="5" y="5" width="2" height="2" fill="#1a1a1a"/><rect x="9" y="6" width="3" height="1" fill="#1a1a1a"/><rect x="4" y="9" width="8" height="1" fill="#1a1a1a"/><rect x="8" y="10" width="3" height="3" fill="#e5537a"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 8,
  },

  // 2. Reactions (6)
  {
    key: "thumbs_up",
    shortcode: ":thumbs_up:",
    label: "Thumbs Up",
    category: "reactions",
    svgMarkup: iconSvg(
      `<rect x="2" y="7" width="3" height="7" fill="#2f5aa0"/><rect x="5" y="6" width="7" height="7" fill="#ffcc66"/><rect x="7" y="2" width="3" height="5" fill="#ffcc66"/><rect x="5" y="6" width="7" height="1" fill="#1a1a1a"/><rect x="5" y="13" width="7" height="1" fill="#1a1a1a"/><rect x="12" y="7" width="1" height="6" fill="#1a1a1a"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 9,
  },
  {
    key: "thumbs_down",
    shortcode: ":thumbs_down:",
    label: "Thumbs Down",
    category: "reactions",
    svgMarkup: iconSvg(
      `<rect x="2" y="2" width="3" height="7" fill="#2f5aa0"/><rect x="5" y="3" width="7" height="7" fill="#ffcc66"/><rect x="7" y="9" width="3" height="5" fill="#ffcc66"/><rect x="5" y="2" width="7" height="1" fill="#1a1a1a"/><rect x="12" y="3" width="1" height="6" fill="#1a1a1a"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 10,
  },
  {
    key: "clap",
    shortcode: ":clap:",
    label: "Clap",
    category: "reactions",
    svgMarkup: iconSvg(
      `<rect x="3" y="6" width="5" height="7" fill="#ffcc66"/><rect x="8" y="4" width="5" height="7" fill="#f5b841"/><rect x="4" y="2" width="1" height="2" fill="#d97706"/><rect x="7" y="1" width="1" height="2" fill="#d97706"/><rect x="10" y="2" width="1" height="2" fill="#d97706"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 11,
  },
  {
    key: "fire",
    shortcode: ":fire:",
    label: "Fire",
    category: "reactions",
    svgMarkup: iconSvg(
      `<rect x="7" y="1" width="2" height="3" fill="#ff5500"/><rect x="5" y="4" width="6" height="4" fill="#ff5500"/><rect x="4" y="8" width="8" height="5" fill="#ff7700"/><rect x="6" y="7" width="4" height="5" fill="#ffd633"/><rect x="7" y="10" width="2" height="3" fill="#fff3b0"/><rect x="5" y="13" width="6" height="2" fill="#cc3300"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 12,
  },
  {
    key: "star",
    shortcode: ":star:",
    label: "Gold Star",
    category: "reactions",
    svgMarkup: iconSvg(
      `<rect x="7" y="1" width="2" height="4" fill="#ffbf00"/><rect x="2" y="5" width="12" height="3" fill="#ffbf00"/><rect x="4" y="8" width="8" height="3" fill="#ffbf00"/><rect x="3" y="11" width="3" height="3" fill="#e6a800"/><rect x="10" y="11" width="3" height="3" fill="#e6a800"/><rect x="7" y="5" width="2" height="2" fill="#fff2a6"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 13,
  },
  {
    key: "check",
    shortcode: ":check:",
    label: "Checkmark",
    category: "reactions",
    svgMarkup: iconSvg(
      `<rect x="1" y="1" width="14" height="14" fill="#1b7a3d"/><rect x="3" y="8" width="2" height="2" fill="#ffffff"/><rect x="5" y="10" width="2" height="2" fill="#ffffff"/><rect x="7" y="8" width="2" height="2" fill="#ffffff"/><rect x="9" y="6" width="2" height="2" fill="#ffffff"/><rect x="11" y="4" width="2" height="2" fill="#ffffff"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 14,
  },

  // 3. Celebrations (5)
  {
    key: "party",
    shortcode: ":party:",
    label: "Party Popper",
    category: "celebrations",
    svgMarkup: iconSvg(
      `<rect x="2" y="11" width="3" height="3" fill="#d97706"/><rect x="4" y="9" width="4" height="4" fill="#f59e0b"/><rect x="6" y="7" width="3" height="3" fill="#fbbf24"/><rect x="9" y="3" width="2" height="2" fill="#ef4444"/><rect x="12" y="5" width="2" height="2" fill="#2563eb"/><rect x="6" y="2" width="2" height="2" fill="#16a34a"/><rect x="11" y="10" width="2" height="2" fill="#a855f7"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 15,
  },
  {
    key: "cake",
    shortcode: ":cake:",
    label: "Birthday Cake",
    category: "celebrations",
    svgMarkup: iconSvg(
      `<rect x="7" y="1" width="2" height="2" fill="#ff7700"/><rect x="7" y="3" width="2" height="3" fill="#ef4444"/><rect x="3" y="6" width="10" height="3" fill="#ffb3c6"/><rect x="2" y="9" width="12" height="5" fill="#d4a373"/><rect x="2" y="11" width="12" height="1" fill="#ffffff"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 16,
  },
  {
    key: "trophy",
    shortcode: ":trophy:",
    label: "Trophy",
    category: "celebrations",
    svgMarkup: iconSvg(
      `<rect x="4" y="2" width="8" height="6" fill="#eab308"/><rect x="2" y="3" width="2" height="3" fill="#ca8a04"/><rect x="12" y="3" width="2" height="3" fill="#ca8a04"/><rect x="6" y="8" width="4" height="3" fill="#ca8a04"/><rect x="4" y="11" width="8" height="3" fill="#78350f"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 17,
  },
  {
    key: "sparkle",
    shortcode: ":sparkle:",
    label: "Sparkle",
    category: "celebrations",
    svgMarkup: iconSvg(
      `<rect x="7" y="1" width="2" height="14" fill="#ffbf00"/><rect x="1" y="7" width="14" height="2" fill="#ffbf00"/><rect x="5" y="5" width="6" height="6" fill="#fff099"/><rect x="7" y="7" width="2" height="2" fill="#ffffff"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 18,
  },
  {
    key: "confetti",
    shortcode: ":confetti:",
    label: "Confetti",
    category: "celebrations",
    svgMarkup: iconSvg(
      `<rect x="2" y="2" width="3" height="3" fill="#ef4444"/><rect x="10" y="2" width="3" height="3" fill="#3b82f6"/><rect x="6" y="6" width="4" height="4" fill="#eab308"/><rect x="2" y="11" width="3" height="3" fill="#22c55e"/><rect x="11" y="11" width="3" height="3" fill="#ec4899"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 19,
  },

  // 4. Sadness (5)
  {
    key: "sad",
    shortcode: ":sad:",
    label: "Sad",
    category: "sadness",
    svgMarkup: faceSvg(
      "#ffd633",
      `<rect x="5" y="5" width="2" height="2" fill="#1a1a1a"/><rect x="9" y="5" width="2" height="2" fill="#1a1a1a"/><rect x="5" y="10" width="6" height="1" fill="#1a1a1a"/><rect x="4" y="11" width="1" height="1" fill="#1a1a1a"/><rect x="11" y="11" width="1" height="1" fill="#1a1a1a"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 20,
  },
  {
    key: "cry",
    shortcode: ":cry:",
    label: "Crying",
    category: "sadness",
    svgMarkup: faceSvg(
      "#ffd633",
      `<rect x="5" y="5" width="2" height="2" fill="#1a1a1a"/><rect x="9" y="5" width="2" height="2" fill="#1a1a1a"/><rect x="5" y="7" width="2" height="4" fill="#38bdf8"/><rect x="9" y="7" width="2" height="4" fill="#38bdf8"/><rect x="6" y="11" width="4" height="1" fill="#1a1a1a"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 21,
  },
  {
    key: "sigh",
    shortcode: ":sigh:",
    label: "Sigh",
    category: "sadness",
    svgMarkup: faceSvg(
      "#ffe066",
      `<rect x="4" y="6" width="3" height="1" fill="#1a1a1a"/><rect x="9" y="6" width="3" height="1" fill="#1a1a1a"/><rect x="6" y="10" width="4" height="1" fill="#1a1a1a"/><rect x="10" y="11" width="2" height="2" fill="#93c5fd"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 22,
  },
  {
    key: "broken_heart",
    shortcode: ":broken_heart:",
    label: "Broken Heart",
    category: "sadness",
    svgMarkup: iconSvg(
      `<path d="M3 3h3v1h1v1h2V4h1V3h3v4h-1v2h-1v1h-1v1H9v1H7v-1H6v-1H5V9H4V7H3V3z" fill="#dc2626"/><rect x="7" y="4" width="2" height="2" fill="#ffffff"/><rect x="8" y="6" width="2" height="2" fill="#ffffff"/><rect x="7" y="8" width="2" height="3" fill="#ffffff"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 23,
  },
  {
    key: "rain",
    shortcode: ":rain:",
    label: "Rain Cloud",
    category: "sadness",
    svgMarkup: iconSvg(
      `<rect x="4" y="3" width="8" height="5" fill="#64748b"/><rect x="2" y="5" width="12" height="4" fill="#94a3b8"/><rect x="4" y="10" width="1" height="3" fill="#2563eb"/><rect x="7" y="11" width="1" height="3" fill="#2563eb"/><rect x="10" y="10" width="1" height="3" fill="#2563eb"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 24,
  },

  // 5. Surprise (5)
  {
    key: "surprised",
    shortcode: ":surprised:",
    label: "Surprised",
    category: "surprise",
    svgMarkup: faceSvg(
      "#ffd633",
      `<rect x="5" y="4" width="2" height="2" fill="#1a1a1a"/><rect x="9" y="4" width="2" height="2" fill="#1a1a1a"/><rect x="6" y="9" width="4" height="3" fill="#1a1a1a"/><rect x="7" y="10" width="2" height="1" fill="#ffffff"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 25,
  },
  {
    key: "gasp",
    shortcode: ":gasp:",
    label: "Gasp",
    category: "surprise",
    svgMarkup: faceSvg(
      "#ffd633",
      `<rect x="4" y="4" width="3" height="3" fill="#ffffff"/><rect x="9" y="4" width="3" height="3" fill="#ffffff"/><rect x="5" y="5" width="1" height="1" fill="#1a1a1a"/><rect x="10" y="5" width="1" height="1" fill="#1a1a1a"/><rect x="6" y="9" width="4" height="4" fill="#1a1a1a"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 26,
  },
  {
    key: "mind_blown",
    shortcode: ":mind_blown:",
    label: "Mind Blown",
    category: "surprise",
    svgMarkup: faceSvg(
      "#ffd633",
      `<rect x="3" y="1" width="10" height="3" fill="#ff7700"/><rect x="5" y="0" width="6" height="2" fill="#ffbf00"/><rect x="5" y="6" width="2" height="2" fill="#1a1a1a"/><rect x="9" y="6" width="2" height="2" fill="#1a1a1a"/><rect x="6" y="10" width="4" height="2" fill="#1a1a1a"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 27,
  },
  {
    key: "exclamation",
    shortcode: ":exclamation:",
    label: "Exclamation",
    category: "surprise",
    svgMarkup: iconSvg(
      `<rect x="6" y="1" width="4" height="9" fill="#dc2626"/><rect x="6" y="12" width="4" height="3" fill="#dc2626"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 28,
  },
  {
    key: "eyes",
    shortcode: ":eyes:",
    label: "Wide Eyes",
    category: "surprise",
    svgMarkup: iconSvg(
      `<rect x="1" y="3" width="6" height="10" fill="#1a1a1a"/><rect x="9" y="3" width="6" height="10" fill="#1a1a1a"/><rect x="2" y="4" width="4" height="8" fill="#ffffff"/><rect x="10" y="4" width="4" height="8" fill="#ffffff"/><rect x="4" y="6" width="2" height="3" fill="#1a1a1a"/><rect x="12" y="6" width="2" height="3" fill="#1a1a1a"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 29,
  },

  // 6. Confusion (4)
  {
    key: "confused",
    shortcode: ":confused:",
    label: "Confused",
    category: "confusion",
    svgMarkup: faceSvg(
      "#ffd633",
      `<rect x="5" y="5" width="2" height="2" fill="#1a1a1a"/><rect x="9" y="5" width="2" height="2" fill="#1a1a1a"/><rect x="4" y="10" width="3" height="1" fill="#1a1a1a"/><rect x="7" y="9" width="3" height="1" fill="#1a1a1a"/><rect x="10" y="10" width="2" height="1" fill="#1a1a1a"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 30,
  },
  {
    key: "thinking",
    shortcode: ":thinking:",
    label: "Thinking",
    category: "confusion",
    svgMarkup: faceSvg(
      "#ffd633",
      `<rect x="5" y="5" width="2" height="2" fill="#1a1a1a"/><rect x="9" y="5" width="2" height="2" fill="#1a1a1a"/><rect x="6" y="10" width="4" height="1" fill="#1a1a1a"/><rect x="4" y="12" width="5" height="2" fill="#d97706"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 31,
  },
  {
    key: "question",
    shortcode: ":question:",
    label: "Question Mark",
    category: "confusion",
    svgMarkup: iconSvg(
      `<rect x="4" y="2" width="8" height="2" fill="#2f5aa0"/><rect x="10" y="4" width="2" height="3" fill="#2f5aa0"/><rect x="7" y="7" width="3" height="2" fill="#2f5aa0"/><rect x="7" y="9" width="2" height="2" fill="#2f5aa0"/><rect x="7" y="12" width="2" height="2" fill="#2f5aa0"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 32,
  },
  {
    key: "shrug",
    shortcode: ":shrug:",
    label: "Shrug",
    category: "confusion",
    svgMarkup: faceSvg(
      "#ffd633",
      `<rect x="5" y="5" width="2" height="2" fill="#1a1a1a"/><rect x="9" y="5" width="2" height="2" fill="#1a1a1a"/><rect x="5" y="10" width="6" height="1" fill="#1a1a1a"/><rect x="1" y="9" width="2" height="2" fill="#d97706"/><rect x="13" y="9" width="2" height="2" fill="#d97706"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 33,
  },

  // 7. Humour (5)
  {
    key: "lol",
    shortcode: ":lol:",
    label: "LOL",
    category: "humour",
    svgMarkup: faceSvg(
      "#ffd633",
      `<rect x="4" y="5" width="3" height="1" fill="#1a1a1a"/><rect x="9" y="5" width="3" height="1" fill="#1a1a1a"/><rect x="4" y="8" width="8" height="4" fill="#1a1a1a"/><rect x="5" y="9" width="6" height="2" fill="#ffffff"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 34,
  },
  {
    key: "rofl",
    shortcode: ":rofl:",
    label: "ROFL",
    category: "humour",
    svgMarkup: faceSvg(
      "#ffd633",
      `<rect x="4" y="5" width="3" height="1" fill="#1a1a1a"/><rect x="9" y="5" width="3" height="1" fill="#1a1a1a"/><rect x="3" y="7" width="2" height="2" fill="#38bdf8"/><rect x="11" y="7" width="2" height="2" fill="#38bdf8"/><rect x="4" y="9" width="8" height="3" fill="#1a1a1a"/><rect x="5" y="9" width="6" height="2" fill="#ffffff"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 35,
  },
  {
    key: "nerd",
    shortcode: ":nerd:",
    label: "Nerd Glasses",
    category: "humour",
    svgMarkup: faceSvg(
      "#ffd633",
      `<rect x="3" y="4" width="4" height="4" fill="#1a1a1a"/><rect x="9" y="4" width="4" height="4" fill="#1a1a1a"/><rect x="4" y="5" width="2" height="2" fill="#ffffff"/><rect x="10" y="5" width="2" height="2" fill="#ffffff"/><rect x="7" y="5" width="2" height="1" fill="#1a1a1a"/><rect x="6" y="10" width="4" height="2" fill="#ffffff"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 36,
  },
  {
    key: "silly",
    shortcode: ":silly:",
    label: "Silly",
    category: "humour",
    svgMarkup: faceSvg(
      "#ffd633",
      `<rect x="4" y="5" width="2" height="2" fill="#1a1a1a"/><rect x="10" y="6" width="2" height="2" fill="#1a1a1a"/><rect x="5" y="9" width="6" height="1" fill="#1a1a1a"/><rect x="6" y="10" width="4" height="3" fill="#f43f5e"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 37,
  },
  {
    key: "wink_grin",
    shortcode: ":wink_grin:",
    label: "Wink Grin",
    category: "humour",
    svgMarkup: faceSvg(
      "#ffd633",
      `<rect x="5" y="5" width="2" height="2" fill="#1a1a1a"/><rect x="9" y="6" width="3" height="1" fill="#1a1a1a"/><rect x="4" y="9" width="8" height="3" fill="#1a1a1a"/><rect x="5" y="9" width="6" height="2" fill="#ffffff"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 38,
  },

  // 8. Hearts (5)
  {
    key: "heart",
    shortcode: ":heart:",
    label: "Red Heart",
    category: "hearts",
    svgMarkup: heartSvg("#e11d48", "#fda4af"),
    license: "CC0-1.0",
    sortOrder: 39,
  },
  {
    key: "pink_heart",
    shortcode: ":pink_heart:",
    label: "Pink Heart",
    category: "hearts",
    svgMarkup: heartSvg("#ec4899", "#fbcfe8"),
    license: "CC0-1.0",
    sortOrder: 40,
  },
  {
    key: "blue_heart",
    shortcode: ":blue_heart:",
    label: "Blue Heart",
    category: "hearts",
    svgMarkup: heartSvg("#2563eb", "#93c5fd"),
    license: "CC0-1.0",
    sortOrder: 41,
  },
  {
    key: "star_heart",
    shortcode: ":star_heart:",
    label: "Star Heart",
    category: "hearts",
    svgMarkup: heartSvg("#eab308", "#fef08a"),
    license: "CC0-1.0",
    sortOrder: 42,
  },
  {
    key: "sparkle_heart",
    shortcode: ":sparkle_heart:",
    label: "Sparkle Heart",
    category: "hearts",
    svgMarkup: heartSvg("#9333ea", "#e9d5ff"),
    license: "CC0-1.0",
    sortOrder: 43,
  },

  // 9. Retro Internet Symbols (5)
  {
    key: "floppy",
    shortcode: ":floppy:",
    label: "Floppy Disk",
    category: "retro_internet",
    svgMarkup: iconSvg(
      `<rect x="1" y="1" width="14" height="14" fill="#1e3a8a"/><rect x="4" y="1" width="8" height="5" fill="#e2e8f0"/><rect x="9" y="2" width="2" height="3" fill="#1e3a8a"/><rect x="3" y="8" width="10" height="6" fill="#ffffff"/><rect x="4" y="10" width="8" height="1" fill="#94a3b8"/><rect x="4" y="12" width="6" height="1" fill="#94a3b8"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 44,
  },
  {
    key: "crt_pc",
    shortcode: ":crt_pc:",
    label: "CRT Computer",
    category: "retro_internet",
    svgMarkup: iconSvg(
      `<rect x="2" y="1" width="12" height="10" fill="#cbd5e1"/><rect x="3" y="2" width="10" height="7" fill="#0f172a"/><rect x="4" y="3" width="6" height="1" fill="#22c55e"/><rect x="4" y="5" width="4" height="1" fill="#22c55e"/><rect x="6" y="11" width="4" height="2" fill="#94a3b8"/><rect x="3" y="13" width="10" height="2" fill="#cbd5e1"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 45,
  },
  {
    key: "cd_rom",
    shortcode: ":cd_rom:",
    label: "CD-ROM",
    category: "retro_internet",
    svgMarkup: iconSvg(
      `<rect x="3" y="1" width="10" height="14" fill="#94a3b8"/><rect x="1" y="3" width="14" height="10" fill="#cbd5e1"/><rect x="3" y="3" width="4" height="4" fill="#a5f3fc"/><rect x="9" y="9" width="4" height="4" fill="#f5d0fe"/><rect x="6" y="6" width="4" height="4" fill="#ffffff"/><rect x="7" y="7" width="2" height="2" fill="#334155"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 46,
  },
  {
    key: "dialup_phone",
    shortcode: ":dialup_phone:",
    label: "Dial-Up Phone",
    category: "retro_internet",
    svgMarkup: iconSvg(
      `<rect x="2" y="3" width="12" height="3" fill="#1e293b"/><rect x="2" y="5" width="3" height="2" fill="#1e293b"/><rect x="11" y="5" width="3" height="2" fill="#1e293b"/><rect x="4" y="7" width="8" height="6" fill="#475569"/><rect x="6" y="9" width="4" height="2" fill="#f8fafc"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 47,
  },
  {
    key: "pixel_mail",
    shortcode: ":pixel_mail:",
    label: "Pixel Mail",
    category: "retro_internet",
    svgMarkup: iconSvg(
      `<rect x="1" y="3" width="14" height="10" fill="#1a1a1a"/><rect x="2" y="4" width="12" height="8" fill="#fef3c7"/><rect x="2" y="4" width="2" height="2" fill="#d97706"/><rect x="12" y="4" width="2" height="2" fill="#d97706"/><rect x="4" y="6" width="2" height="2" fill="#d97706"/><rect x="10" y="6" width="2" height="2" fill="#d97706"/><rect x="6" y="8" width="4" height="1" fill="#d97706"/>`,
    ),
    license: "CC0-1.0",
    sortOrder: 48,
  },
] as const;

export const PHASE7_EMOTICON_KEYS: ReadonlySet<string> = new Set(
  PHASE7_EMOTICONS.map((e) => e.key),
);
