import { createHash } from "node:crypto";
import { parseFragment } from "parse5";
import type { DefaultTreeAdapterTypes } from "parse5";
import {
  evaluateLinkPolicy,
  type LinkAllowlistEntry,
  type LinkContextScope,
} from "../link-policy.js";

export const BLOG_HTML_MAX_INPUT_BYTES = 128 * 1024;
export const BLOG_MAX_INLINE_IMAGES = 12;
export const BLOG_MAX_LINKS = 30;
export const BLOG_EXCERPT_MAX_CHARS = 240;

const ALLOWED_BLOG_TAGS = new Set([
  "p",
  "br",
  "h2",
  "h3",
  "h4",
  "strong",
  "b",
  "em",
  "i",
  "u",
  "s",
  "del",
  "blockquote",
  "ul",
  "ol",
  "li",
  "table",
  "thead",
  "tbody",
  "tr",
  "th",
  "td",
  "a",
  "img",
  "code",
  "pre",
  "hr",
]);

const DROP_ENTIRE_SUBTREE_TAGS = new Set([
  "script",
  "style",
  "iframe",
  "object",
  "embed",
  "form",
  "input",
  "button",
  "textarea",
  "select",
  "svg",
  "math",
  "template",
  "noscript",
  "head",
  "meta",
  "link",
  "base",
  "audio",
  "video",
  "source",
  "canvas",
]);

const VOID_TAGS = new Set(["br", "hr", "img"]);
const INTERNAL_MEDIA_PATH_RE =
  /^\/v1\/media\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/file$/i;

export interface BlogHtmlSanitizeOptions {
  /** Author-owned approved media IDs allowed in `<img src="/v1/media/<id>/file">`. */
  allowedMediaIds?: ReadonlySet<string>;
  /** Link policy context scope (defaults to `general_ugc`; staff official announcements use `official_announcement`). */
  linkContext?: LinkContextScope;
  /** Optional custom allowlist entries overriding default universal link allowlist. */
  allowlistEntries?: readonly LinkAllowlistEntry[];
  /** Official platform hosts allowed under the universal link allowlist. */
  officialPlatformHosts?: readonly string[];
}

export interface BlogHtmlDiagnostic {
  code: string;
  severity: "warning" | "error";
  message: string;
}

export interface SanitizedBlogHtmlResult {
  sanitizedHtml: string;
  plainText: string;
  excerpt: string;
  wordCount: number;
  readingTimeMinutes: number;
  contentSha256: string;
  simhash64: string;
  inlineMediaIds: string[];
  extractedLinks: string[];
  blockedLinks: string[];
  diagnostics: BlogHtmlDiagnostic[];
}

function escapeHtmlText(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function escapeHtmlAttr(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function getAttr(node: DefaultTreeAdapterTypes.Element, name: string): string | undefined {
  return node.attrs.find((a) => a.name.toLowerCase() === name)?.value;
}

function isElement(node: DefaultTreeAdapterTypes.Node): node is DefaultTreeAdapterTypes.Element {
  return "tagName" in node && Array.isArray((node as DefaultTreeAdapterTypes.Element).attrs);
}

function isTextNode(node: DefaultTreeAdapterTypes.Node): node is DefaultTreeAdapterTypes.TextNode {
  return node.nodeName === "#text" && "value" in node;
}

/**
 * Deterministic 64-bit SimHash over lowercased 5-gram word/character shingles
 * for near-duplicate spam/repost detection without external libraries.
 */
export function computeSimhash64(plainText: string): string {
  const cleaned = plainText
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return "0";

  const tokens = cleaned.split(" ").filter(Boolean);
  const shingles: string[] = [];
  if (tokens.length >= 5) {
    for (let i = 0; i <= tokens.length - 5; i++) {
      shingles.push(tokens.slice(i, i + 5).join(" "));
    }
  } else {
    const compact = cleaned.replace(/\s+/g, "");
    if (compact.length >= 5) {
      for (let i = 0; i <= compact.length - 5; i++) {
        shingles.push(compact.slice(i, i + 5));
      }
    } else {
      shingles.push(cleaned);
    }
  }

  const bitWeights = new Int32Array(64);
  for (const shingle of shingles) {
    const digest = createHash("sha256").update(shingle).digest();
    const hi = digest.readUInt32BE(0);
    const lo = digest.readUInt32BE(4);
    for (let b = 0; b < 32; b++) {
      bitWeights[b]! += (lo >>> b) & 1 ? 1 : -1;
      bitWeights[b + 32]! += (hi >>> b) & 1 ? 1 : -1;
    }
  }

  let hash = 0n;
  for (let b = 0; b < 64; b++) {
    if (bitWeights[b]! >= 0) {
      hash |= 1n << BigInt(b);
    }
  }
  return hash.toString(10);
}

export function simhashHammingDistance(aDec: string, bDec: string): number {
  let xor = BigInt(aDec) ^ BigInt(bDec);
  let dist = 0;
  while (xor > 0n) {
    dist += Number(xor & 1n);
    xor >>= 1n;
  }
  return dist;
}

/**
 * Strict server-side `parse5` rich-text HTML sanitizer for Phase 6 Blog Entries.
 *
 * Security invariants:
 * - Zero `style`, `script`, `iframe`, `form`, `svg`, `object`, `embed`, or `on*` attributes survive.
 * - Every `<a href>` is validated through `evaluateLinkPolicy()`; unsafe protocols (`javascript:`,
 *   `data:`, `vbscript:`) and prohibited/shortener/phishing links are stripped.
 * - Every `<img src>` is strictly limited to server-verified internal `/v1/media/<uuid>/file`
 *   references belonging to `allowedMediaIds` (zero arbitrary external hotlinked images!).
 */
export function sanitizeBlogHtml(
  rawHtml: string,
  options: BlogHtmlSanitizeOptions = {},
): SanitizedBlogHtmlResult {
  const diagnostics: BlogHtmlDiagnostic[] = [];
  const inputBytes = Buffer.byteLength(rawHtml, "utf8");
  const boundedInput =
    inputBytes > BLOG_HTML_MAX_INPUT_BYTES
      ? (diagnostics.push({
          code: "BLOG_HTML_TRUNCATED",
          severity: "warning",
          message: `Blog HTML exceeded ${BLOG_HTML_MAX_INPUT_BYTES} byte cap and was truncated.`,
        }),
        Buffer.from(rawHtml, "utf8").subarray(0, BLOG_HTML_MAX_INPUT_BYTES).toString("utf8"))
      : rawHtml;

  const fragment = parseFragment(boundedInput);
  const inlineMediaIds: string[] = [];
  const inlineMediaSet = new Set<string>();
  const extractedLinks: string[] = [];
  const blockedLinks: string[] = [];
  const textParts: string[] = [];

  const serializeNode = (node: DefaultTreeAdapterTypes.Node): string => {
    if (isTextNode(node)) {
      textParts.push(node.value);
      return escapeHtmlText(node.value);
    }
    if (!isElement(node)) {
      return "";
    }

    const rawTag = node.tagName.toLowerCase();
    if (DROP_ENTIRE_SUBTREE_TAGS.has(rawTag)) {
      diagnostics.push({
        code: "FORBIDDEN_TAG_REMOVED",
        severity: "warning",
        message: `Removed forbidden <${rawTag}> element.`,
      });
      return "";
    }

    // Normalize legacy semantic tags
    const tag =
      rawTag === "b"
        ? "strong"
        : rawTag === "i"
          ? "em"
          : rawTag === "del"
            ? "s"
            : rawTag === "h1"
              ? "h2"
              : rawTag;

    if (!ALLOWED_BLOG_TAGS.has(tag)) {
      // Unwrap unknown benign wrapper tags (e.g. div/span) preserving safe children text
      const childrenHtml = (node.childNodes ?? []).map(serializeNode).join("");
      if (rawTag === "div" || rawTag === "section" || rawTag === "article") {
        textParts.push("\n");
      }
      return childrenHtml;
    }

    // Detect stripped event handlers / inline style for diagnostics
    for (const attr of node.attrs) {
      const lower = attr.name.toLowerCase();
      if (lower.startsWith("on") || lower === "style") {
        diagnostics.push({
          code: "FORBIDDEN_ATTR_REMOVED",
          severity: "warning",
          message: `Removed forbidden attribute "${lower}" on <${tag}>.`,
        });
      }
    }

    if (tag === "br") {
      textParts.push("\n");
      return "<br>";
    }
    if (tag === "hr") {
      textParts.push("\n");
      return "<hr>";
    }

    if (tag === "img") {
      const src = (getAttr(node, "src") ?? "").trim();
      const alt = (getAttr(node, "alt") ?? "").trim().slice(0, 240);
      const match = INTERNAL_MEDIA_PATH_RE.exec(src);
      if (!match) {
        diagnostics.push({
          code: "EXTERNAL_IMAGE_BLOCKED",
          severity: "warning",
          message: "Inline blog images must reference approved first-party media (/v1/media/<id>/file).",
        });
        return "";
      }
      const mediaId = match[1]!.toLowerCase();
      if (options.allowedMediaIds && !options.allowedMediaIds.has(mediaId)) {
        diagnostics.push({
          code: "UNAPPROVED_MEDIA_BLOCKED",
          severity: "warning",
          message: `Inline image ${mediaId} is not an approved author-owned media asset.`,
        });
        return "";
      }
      if (!inlineMediaSet.has(mediaId)) {
        if (inlineMediaIds.length >= BLOG_MAX_INLINE_IMAGES) {
          diagnostics.push({
            code: "INLINE_IMAGE_LIMIT_EXCEEDED",
            severity: "warning",
            message: `Exceeded maximum of ${BLOG_MAX_INLINE_IMAGES} inline images.`,
          });
          return "";
        }
        inlineMediaSet.add(mediaId);
        inlineMediaIds.push(mediaId);
      }
      const canonicalSrc = `/v1/media/${mediaId}/file`;
      const altAttr = alt ? ` alt="${escapeHtmlAttr(alt)}"` : ' alt=""';
      return `<img src="${canonicalSrc}"${altAttr} loading="lazy">`;
    }

    const innerHtml = (node.childNodes ?? []).map(serializeNode).join("");

    if (tag === "a") {
      const hrefRaw = (getAttr(node, "href") ?? "").trim();
      if (!hrefRaw || extractedLinks.length >= BLOG_MAX_LINKS) {
        return innerHtml;
      }
      // Strictly allow safe internal paths or HTTPS URLs approved by the Phase 2 universal link allowlist
      const isInternalPath = /^\/(?!\/)[a-zA-Z0-9/_~.%-]*$/.test(hrefRaw);
      if (!isInternalPath && !/^https:\/\//i.test(hrefRaw)) {
        blockedLinks.push(hrefRaw);
        diagnostics.push({
          code: "UNSAFE_LINK_PROTOCOL",
          severity: "warning",
          message: "Blocked link with non-HTTPS or unsafe protocol.",
        });
        return innerHtml;
      }
      if (!isInternalPath) {
        const linkPolicy = evaluateLinkPolicy({
          content: hrefRaw,
          context: options.linkContext ?? "general_ugc",
          ...(options.allowlistEntries ? { allowlistEntries: options.allowlistEntries } : {}),
          ...(options.officialPlatformHosts
            ? { officialPlatformHosts: options.officialPlatformHosts }
            : {}),
        });
        if (!linkPolicy.allowed) {
          blockedLinks.push(hrefRaw);
          diagnostics.push({
            code: "PROHIBITED_LINK_STRIPPED",
            severity: "warning",
            message: `Blocked link under universal link policy (${linkPolicy.reasonCodes.join(", ")}).`,
          });
          return innerHtml;
        }
      }
      let safeHref = hrefRaw;
      if (!isInternalPath) {
        try {
          safeHref = new URL(hrefRaw).toString();
        } catch {
          blockedLinks.push(hrefRaw);
          return innerHtml;
        }
      }
      extractedLinks.push(safeHref);
      if (isInternalPath) {
        return `<a href="${escapeHtmlAttr(safeHref)}">${innerHtml}</a>`;
      }
      return `<a href="${escapeHtmlAttr(safeHref)}" rel="noopener noreferrer ugc nofollow" target="_blank">${innerHtml}</a>`;
    }

    if (tag === "td" || tag === "th") {
      const colspanRaw = getAttr(node, "colspan");
      const rowspanRaw = getAttr(node, "rowspan");
      const attrs: string[] = [];
      if (colspanRaw && /^[1-9]$/.test(colspanRaw.trim())) {
        attrs.push(`colspan="${colspanRaw.trim()}"`);
      }
      if (rowspanRaw && /^[1-9]$/.test(rowspanRaw.trim())) {
        attrs.push(`rowspan="${rowspanRaw.trim()}"`);
      }
      textParts.push(" ");
      return `<${tag}${attrs.length ? " " + attrs.join(" ") : ""}>${innerHtml}</${tag}>`;
    }

    if (
      tag === "p" ||
      tag === "h2" ||
      tag === "h3" ||
      tag === "h4" ||
      tag === "li" ||
      tag === "blockquote" ||
      tag === "pre" ||
      tag === "tr"
    ) {
      textParts.push("\n");
    }

    if (VOID_TAGS.has(tag)) {
      return `<${tag}>`;
    }
    return `<${tag}>${innerHtml}</${tag}>`;
  };

  const sanitizedHtml = (fragment.childNodes ?? []).map(serializeNode).join("").trim();

  const plainText = textParts
    .join("")
    .normalize("NFKC")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const words = plainText.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) ?? [];
  const wordCount = words.length;
  const readingTimeMinutes = Math.max(1, Math.ceil(wordCount / 200));

  const flatPlain = plainText.replace(/\s+/g, " ").trim();
  const excerpt =
    flatPlain.length <= BLOG_EXCERPT_MAX_CHARS
      ? flatPlain
      : `${flatPlain.slice(0, BLOG_EXCERPT_MAX_CHARS - 1).trimEnd()}…`;

  const canonicalHashInput = plainText.toLowerCase().replace(/\s+/g, " ").trim();
  const contentSha256 = createHash("sha256").update(canonicalHashInput).digest("hex");
  const simhash64 = computeSimhash64(plainText);

  return {
    sanitizedHtml,
    plainText,
    excerpt,
    wordCount,
    readingTimeMinutes,
    contentSha256,
    simhash64,
    inlineMediaIds,
    extractedLinks,
    blockedLinks,
    diagnostics,
  };
}
