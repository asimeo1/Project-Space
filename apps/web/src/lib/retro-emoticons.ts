export interface RetroEmoticonOption {
  code: string;
  label: string;
  glyph: string;
  category: string;
}

/**
 * First-party retro emoticon options for Blog & Forum editors (zero external URLs).
 */
export const RETRO_EMOTICONS: readonly RetroEmoticonOption[] = [
  { code: ":)", label: "Smile", glyph: "☺", category: "Classic" },
  { code: ":D", label: "Grin", glyph: "😄", category: "Classic" },
  { code: ";)", label: "Wink", glyph: "😉", category: "Classic" },
  { code: ":P", label: "Tongue", glyph: "😛", category: "Classic" },
  { code: ":(", label: "Sad", glyph: "🙁", category: "Classic" },
  { code: ":O", label: "Surprised", glyph: "😮", category: "Classic" },
  { code: "8)", label: "Cool Shades", glyph: "😎", category: "Classic" },
  { code: ":/", label: "Unsure", glyph: "😕", category: "Classic" },
  { code: "<3", label: "Heart", glyph: "♥", category: "Retro" },
  { code: ":star:", label: "Star", glyph: "★", category: "Retro" },
  { code: ":music:", label: "Music Note", glyph: "♫", category: "Retro" },
  { code: ":coffee:", label: "Coffee", glyph: "☕", category: "Retro" },
  { code: ":sparkle:", label: "Sparkle", glyph: "✦", category: "Retro" },
  { code: ":thumbsup:", label: "Thumbs Up", glyph: "👍", category: "Reactions" },
  { code: ":fire:", label: "Fire", glyph: "🔥", category: "Reactions" },
  { code: ":check:", label: "Check", glyph: "✔", category: "Reactions" },
];
