import { createHash } from "node:crypto";

export const ALLOWED_THEME_ASSET_MIMES = [
  "image/webp",
  "image/png",
  "image/svg+xml",
  "font/woff2",
  "audio/ogg",
  "audio/mpeg",
] as const;

export type AllowedThemeAssetMime = (typeof ALLOWED_THEME_ASSET_MIMES)[number];

export interface AssetValidationResult {
  valid: boolean;
  detectedMime: AllowedThemeAssetMime | null;
  sha256: string;
  byteLength: number;
  errors: string[];
}

export function computeSha256Hex(buffer: Uint8Array): string {
  return createHash("sha256").update(buffer).digest("hex");
}

/**
 * Magic-byte MIME verification for first-party theme assets (never trusts file extension alone).
 */
export function detectThemeAssetMime(bytes: Uint8Array): AllowedThemeAssetMime | null {
  if (bytes.length < 4) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }

  // WebP: RIFF....WEBP
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }

  // WOFF2: wOF2
  if (bytes[0] === 0x77 && bytes[1] === 0x4f && bytes[2] === 0x46 && bytes[3] === 0x32) {
    return "font/woff2";
  }

  // OGG: OggS
  if (bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) {
    return "audio/ogg";
  }

  // MP3: ID3 or frame sync FF FB / FF F3 / FF F2
  if (
    (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) ||
    (bytes[0] === 0xff && (bytes[1] === 0xfb || bytes[1] === 0xf3 || bytes[1] === 0xf2))
  ) {
    return "audio/mpeg";
  }

  // SVG: XML or <svg tag in leading UTF-8 bytes
  const headText = new TextDecoder("utf-8", { fatal: false })
    .decode(bytes.subarray(0, Math.min(bytes.length, 512)))
    .trimStart();
  if (/^(?:<\?xml[\s\S]*?\?>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(headText)) {
    return "image/svg+xml";
  }

  return null;
}

const FORBIDDEN_SVG_PATTERNS: ReadonlyArray<{ pattern: RegExp; reason: string }> = [
  { pattern: /<script\b/i, reason: "SVG must not contain <script> elements" },
  { pattern: /<foreignObject\b/i, reason: "SVG must not contain <foreignObject> elements" },
  {
    pattern: /<(?:iframe|object|embed|applet|meta|link|base)\b/i,
    reason: "SVG contains forbidden embedded element",
  },
  {
    pattern: /\bon[a-z]+\s*=/i,
    reason: "SVG must not contain inline event handler attributes (on*)",
  },
  { pattern: /javascript\s*:/i, reason: "SVG must not contain javascript: URLs" },
  { pattern: /data\s*:\s*text\/html/i, reason: "SVG must not embed data:text/html URIs" },
  {
    pattern: /(?:xlink:)?href\s*=\s*["']\s*https?:\/\//i,
    reason: "SVG must not reference external remote URLs",
  },
  { pattern: /url\(\s*["']?\s*https?:\/\//i, reason: "SVG CSS must not load external remote URLs" },
  { pattern: /@import\b/i, reason: "SVG <style> must not use @import" },
  {
    pattern: /<!ENTITY\b/i,
    reason: "SVG must not declare XML ENTITY definitions (XXE protection)",
  },
];

export function validateSafeSvg(svgText: string): { safe: boolean; errors: string[] } {
  const errors: string[] = [];
  const trimmed = svgText.trim();
  if (!/<svg[\s>]/i.test(trimmed) || !/<\/svg>\s*$/i.test(trimmed)) {
    errors.push("Invalid SVG document root");
  }
  for (const rule of FORBIDDEN_SVG_PATTERNS) {
    if (rule.pattern.test(trimmed)) {
      errors.push(rule.reason);
    }
  }
  return { safe: errors.length === 0, errors };
}

export function validateThemeAssetBinary(
  bytes: Uint8Array,
  options: {
    expectedMime?: AllowedThemeAssetMime;
    expectedSha256?: string;
    maxBytes?: number;
  } = {},
): AssetValidationResult {
  const errors: string[] = [];
  const maxBytes = options.maxBytes ?? 2_097_152;
  const sha256 = computeSha256Hex(bytes);
  const detectedMime = detectThemeAssetMime(bytes);

  if (bytes.length === 0) {
    errors.push("Asset binary is empty");
  }
  if (bytes.length > maxBytes) {
    errors.push(`Asset exceeds byte budget (${bytes.length} > ${maxBytes})`);
  }
  if (!detectedMime) {
    errors.push("Unsupported or unrecognized magic bytes for theme asset");
  } else if (options.expectedMime && detectedMime !== options.expectedMime) {
    errors.push(
      `Detected MIME "${detectedMime}" does not match expected "${options.expectedMime}"`,
    );
  }
  if (options.expectedSha256 && sha256 !== options.expectedSha256.toLowerCase()) {
    errors.push(`SHA-256 mismatch: expected ${options.expectedSha256}, computed ${sha256}`);
  }
  if (detectedMime === "image/svg+xml") {
    const svgCheck = validateSafeSvg(new TextDecoder("utf-8", { fatal: false }).decode(bytes));
    if (!svgCheck.safe) {
      errors.push(...svgCheck.errors);
    }
  }

  return {
    valid: errors.length === 0,
    detectedMime,
    sha256,
    byteLength: bytes.length,
    errors,
  };
}
