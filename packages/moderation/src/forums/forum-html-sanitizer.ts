import { createHash } from "node:crypto";
import { parseFragment } from "parse5";
import type { DefaultTreeAdapterTypes } from "parse5";
import {
  evaluateLinkPolicy,
  type LinkAllowlistEntry,
  type LinkContextScope,
} from "../link-policy.js";

export const FORUM_HTML_MAX_INPUT_BYTES = 96 * 1024;
export const FORUM_CODE_BLOCK_MAX_BYTES = 8 * 1024;
export const FORUM_MAX_LINKS = 20;
export const FORUM_MAX_QUOTES_PER_REPLY = 3;
export const FORUM_MAX_QUOTE_DEPTH = 2;
export const FORUM_MAX_MENTIONS = 5;

export const FORUM_SIGNATURE_MAX_CHARS = 300;
export const FORUM_SIGNATURE_MAX_LINES = 4;
export const FORUM_SIGNATURE_MAX_EMOTICONS = 3;
export const FORUM_SIGNATURE_MAX_LINKS = 2;
export const FORUM_SIGNATURE_MAX_IMAGES = 1;

const ALLOWED_FORUM_TAGS = new Set([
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
  "span",
]);

const ALLOWED_SIGNATURE_TAGS = new Set([
  "p",
  "br",
  "strong",
  "b",
  "em",
  "i",
  "u",
  "s",
  "del",
  "a",
  "img",
  "code",
  "span",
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
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMOTICON_KEY_RE = /^[a-z0-9_]{2,32}$/;
const SAFE_CODE_LANG_RE = /^[a-z0-9_+-]{1,20}$/i;
const SAFE_USERNAME_RE = /^[a-z0-9_.-]{2,32}$/i;

export interface ForumHtmlDiagnostic {
  code: string;
  severity: "warning" | "error";
  message: string;
}

export interface ForumHtmlSanitizeOptions {
  /** Author-owned approved media IDs allowed in `<img src="/v1/media/<id>/file">`. */
  allowedMediaIds?: ReadonlySet<string>;
  /** Max approved inline images (4 for topic, 2 for reply, 1 for signature). */
  maxImages?: number;
  /** Optional allowlist of active platform emoticon keys. */
  allowedEmoticonKeys?: ReadonlySet<string>;
  /** Link policy scope (default `general_ugc`; official announcements use `official_announcement`). */
  linkContext?: LinkContextScope;
  allowlistEntries?: readonly LinkAllowlistEntry[];
  officialPlatformHosts?: readonly string[];
  /** Signature mode enforces compact signature-only tags & limits. */
  signatureMode?: boolean;
}

export interface SanitizedForumHtmlResult {
  sanitizedHtml: string;
  plainText: string;
  contentSha256: string;
  inlineMediaIds: string[];
  extractedLinks: string[];
  blockedLinks: string[];
  emoticonKeys: string[];
  mentionUsernames: string[];
  quoteCount: number;
  maxQuoteDepth: number;
  diagnostics: ForumHtmlDiagnostic[];
}

export interface SanitizedForumSignatureResult extends SanitizedForumHtmlResult {
  charCount: number;
  lineCount: number;
  mediaId: string | null;
  exceedsLimits: boolean;
}

export function escapeForumHtmlText(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

export function escapeForumHtmlAttr(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function getAttr(node: DefaultTreeAdapterTypes.Element, name: string): string | undefined {
  return node.attrs.find((a) => a.name.toLowerCase() === name)?.value;
}

function isElementNode(
  node: DefaultTreeAdapterTypes.Node,
): node is DefaultTreeAdapterTypes.Element {
  return "tagName" in node;
}

function isTextNode(node: DefaultTreeAdapterTypes.Node): node is DefaultTreeAdapterTypes.TextNode {
  return node.nodeName === "#text";
}

function extractTextContent(node: DefaultTreeAdapterTypes.ParentNode): string {
  let out = "";
  for (const child of node.childNodes ?? []) {
    if (isTextNode(child)) {
      out += child.value;
    } else if (isElementNode(child)) {
      if (child.tagName.toLowerCase() === "br") {
        out += "\n";
      } else {
        out += extractTextContent(child);
      }
    }
  }
  return out;
}

/**
 * Extract unique `@username` mentions from plain text (bounded to `FORUM_MAX_MENTIONS`).
 */
export function extractForumMentions(plainText: string): {
  mentions: string[];
  truncated: boolean;
} {
  const found: string[] = [];
  const seen = new Set<string>();
  const re = /(?:^|[\s(])@([a-z0-9_.-]{2,32})\b/gi;
  let truncated = false;
  let match: RegExpExecArray | null;
  while ((match = re.exec(plainText)) !== null) {
    const uname = (match[1] ?? "").toLowerCase();
    if (!uname || seen.has(uname)) continue;
    if (found.length >= FORUM_MAX_MENTIONS) {
      truncated = true;
      break;
    }
    seen.add(uname);
    found.push(uname);
  }
  return { mentions: found, truncated };
}

/**
 * Authoritative `parse5`-based HTML sanitizer for Phase 7 Classic Forums.
 * Zero `style`, zero scripts/SVG/forms, `a[href]` via `evaluateLinkPolicy()`,
 * `img[src]` strictly author-owned approved `/v1/media/<uuid>/file`,
 * bounded quote nesting & count, inert `<pre><code>` blocks.
 */
export function sanitizeForumHtml(
  inputHtml: string,
  options: ForumHtmlSanitizeOptions = {},
): SanitizedForumHtmlResult {
  const diagnostics: ForumHtmlDiagnostic[] = [];
  const signatureMode = options.signatureMode === true;
  const maxImages = options.maxImages ?? (signatureMode ? FORUM_SIGNATURE_MAX_IMAGES : 4);
  const maxLinks = signatureMode ? FORUM_SIGNATURE_MAX_LINKS : FORUM_MAX_LINKS;
  const allowedTags = signatureMode ? ALLOWED_SIGNATURE_TAGS : ALLOWED_FORUM_TAGS;

  let source = inputHtml ?? "";
  if (Buffer.byteLength(source, "utf8") > FORUM_HTML_MAX_INPUT_BYTES) {
    diagnostics.push({
      code: "FORUM_HTML_SIZE_TRUNCATED",
      severity: "error",
      message: `Input exceeded ${FORUM_HTML_MAX_INPUT_BYTES} bytes and was truncated.`,
    });
    source = Buffer.from(source, "utf8").subarray(0, FORUM_HTML_MAX_INPUT_BYTES).toString("utf8");
  }

  const fragment = parseFragment(source);
  const inlineMediaIds: string[] = [];
  const seenMediaIds = new Set<string>();
  const extractedLinks: string[] = [];
  const blockedLinks: string[] = [];
  const emoticonKeys: string[] = [];
  let topLevelQuotes = 0;
  let maxQuoteDepth = 0;
  const plainParts: string[] = [];

  function walk(
    node: DefaultTreeAdapterTypes.Node,
    depth: number,
    quoteDepth: number,
    inPre: boolean,
  ): string {
    if (depth > 32) {
      diagnostics.push({
        code: "FORUM_HTML_DEPTH_CAP",
        severity: "warning",
        message: "Excessive HTML nesting depth was flattened.",
      });
      return "";
    }

    if (isTextNode(node)) {
      const value = node.value;
      if (value) plainParts.push(value);
      return escapeForumHtmlText(value);
    }

    if (!isElementNode(node)) {
      return "";
    }

    const rawTag = node.tagName.toLowerCase();
    if (DROP_ENTIRE_SUBTREE_TAGS.has(rawTag)) {
      diagnostics.push({
        code: "FORUM_HTML_DISALLOWED_SUBTREE",
        severity: "warning",
        message: `Removed disallowed <${rawTag}> element.`,
      });
      return "";
    }

    const canonicalTag =
      rawTag === "b" ? "strong" : rawTag === "i" ? "em" : rawTag === "del" ? "s" : rawTag;

    if (!allowedTags.has(rawTag)) {
      diagnostics.push({
        code: "FORUM_HTML_UNWRAPPED_TAG",
        severity: "warning",
        message: `Unwrapped unsupported <${rawTag}> tag.`,
      });
      return (node.childNodes ?? []).map((c) => walk(c, depth + 1, quoteDepth, inPre)).join("");
    }

    // Span is ONLY allowed for platform retro emoticon tokens
    if (canonicalTag === "span") {
      const emoKey = (getAttr(node, "data-emoticon-key") ?? "").trim().toLowerCase();
      if (
        emoKey &&
        EMOTICON_KEY_RE.test(emoKey) &&
        (!options.allowedEmoticonKeys || options.allowedEmoticonKeys.has(emoKey))
      ) {
        if (signatureMode && emoticonKeys.length >= FORUM_SIGNATURE_MAX_EMOTICONS) {
          diagnostics.push({
            code: "FORUM_SIGNATURE_EMOTICON_LIMIT",
            severity: "warning",
            message: `Signature emoticon limit (${FORUM_SIGNATURE_MAX_EMOTICONS}) exceeded.`,
          });
          return "";
        }
        emoticonKeys.push(emoKey);
        const label = (getAttr(node, "aria-label") ?? emoKey).slice(0, 48);
        plainParts.push(`:${emoKey}:`);
        return `<span class="forum-emoticon" data-emoticon-key="${escapeForumHtmlAttr(emoKey)}" role="img" aria-label="${escapeForumHtmlAttr(label)}">:${escapeForumHtmlText(emoKey)}:</span>`;
      }
      return (node.childNodes ?? []).map((c) => walk(c, depth + 1, quoteDepth, inPre)).join("");
    }

    // Inert <pre><code> blocks (max 8 KiB per block, HTML-escaped literal text)
    if (canonicalTag === "pre") {
      let rawCode = extractTextContent(node);
      if (Buffer.byteLength(rawCode, "utf8") > FORUM_CODE_BLOCK_MAX_BYTES) {
        diagnostics.push({
          code: "FORUM_CODE_BLOCK_TRUNCATED",
          severity: "warning",
          message: `Code block exceeded ${FORUM_CODE_BLOCK_MAX_BYTES} bytes and was truncated.`,
        });
        rawCode = Buffer.from(rawCode, "utf8")
          .subarray(0, FORUM_CODE_BLOCK_MAX_BYTES)
          .toString("utf8");
      }
      let langAttr = "";
      const codeChild = (node.childNodes ?? []).find(
        (c): c is DefaultTreeAdapterTypes.Element =>
          isElementNode(c) && c.tagName.toLowerCase() === "code",
      );
      const rawLang =
        getAttr(node, "data-lang") ??
        (codeChild ? getAttr(codeChild, "data-lang") : undefined) ??
        "";
      if (rawLang && SAFE_CODE_LANG_RE.test(rawLang.trim())) {
        langAttr = ` data-lang="${escapeForumHtmlAttr(rawLang.trim().toLowerCase())}"`;
      }
      plainParts.push(`\n${rawCode}\n`);
      return `<pre class="forum-code-block"${langAttr}><code>${escapeForumHtmlText(rawCode)}</code></pre>`;
    }

    // Blockquote: enforce max quote depth (2) and max top-level quotes (3)
    if (canonicalTag === "blockquote") {
      const nextQuoteDepth = quoteDepth + 1;
      if (quoteDepth === 0) {
        if (topLevelQuotes >= FORUM_MAX_QUOTES_PER_REPLY) {
          diagnostics.push({
            code: "FORUM_QUOTE_COUNT_LIMIT",
            severity: "warning",
            message: `Maximum ${FORUM_MAX_QUOTES_PER_REPLY} quotes per post exceeded; extra quote flattened.`,
          });
          return (node.childNodes ?? []).map((c) => walk(c, depth + 1, quoteDepth, inPre)).join("");
        }
        topLevelQuotes += 1;
      }
      if (nextQuoteDepth > FORUM_MAX_QUOTE_DEPTH) {
        diagnostics.push({
          code: "FORUM_QUOTE_DEPTH_LIMIT",
          severity: "warning",
          message: `Maximum quote nesting depth (${FORUM_MAX_QUOTE_DEPTH}) exceeded; inner quote flattened.`,
        });
        return (node.childNodes ?? []).map((c) => walk(c, depth + 1, quoteDepth, inPre)).join("");
      }
      if (nextQuoteDepth > maxQuoteDepth) {
        maxQuoteDepth = nextQuoteDepth;
      }
      const attrs: string[] = ['class="forum-quote"'];
      const qIdx = getAttr(node, "data-quote-index");
      if (qIdx && /^[0-2]$/.test(qIdx)) {
        attrs.push(`data-quote-index="${qIdx}"`);
      }
      const qAuthor = getAttr(node, "data-quote-author");
      if (qAuthor && SAFE_USERNAME_RE.test(qAuthor.trim())) {
        attrs.push(`data-quote-author="${escapeForumHtmlAttr(qAuthor.trim())}"`);
      }
      const qSourceType = getAttr(node, "data-quote-source-type");
      if (qSourceType === "topic" || qSourceType === "reply") {
        attrs.push(`data-quote-source-type="${qSourceType}"`);
      }
      const qSourceId = getAttr(node, "data-quote-source-id");
      if (qSourceId && UUID_RE.test(qSourceId.trim())) {
        attrs.push(`data-quote-source-id="${qSourceId.trim().toLowerCase()}"`);
      }
      plainParts.push("\n");
      const inner = (node.childNodes ?? [])
        .map((c) => walk(c, depth + 1, nextQuoteDepth, inPre))
        .join("");
      plainParts.push("\n");
      return `<blockquote ${attrs.join(" ")}>${inner}</blockquote>`;
    }

    if (canonicalTag === "a") {
      const hrefRaw = (getAttr(node, "href") ?? "").trim();
      const childHtml = (node.childNodes ?? [])
        .map((c) => walk(c, depth + 1, quoteDepth, inPre))
        .join("");
      if (!hrefRaw) return childHtml;
      if (extractedLinks.length >= maxLinks) {
        diagnostics.push({
          code: "FORUM_LINK_LIMIT",
          severity: "warning",
          message: `Maximum link limit (${maxLinks}) exceeded; link converted to plain text.`,
        });
        return childHtml;
      }
      const isInternalPath =
        hrefRaw.startsWith("/") && !hrefRaw.startsWith("//") && !hrefRaw.includes("\\");
      if (!isInternalPath) {
        const linkVerdict = evaluateLinkPolicy({
          content: hrefRaw,
          context: options.linkContext ?? "general_ugc",
          ...(options.allowlistEntries ? { allowlistEntries: options.allowlistEntries } : {}),
          ...(options.officialPlatformHosts
            ? { officialPlatformHosts: options.officialPlatformHosts }
            : {}),
        });
        if (!linkVerdict.allowed) {
          blockedLinks.push(hrefRaw);
          diagnostics.push({
            code: "FORUM_LINK_BLOCKED",
            severity: "warning",
            message: `Blocked disallowed link (${linkVerdict.reasonCodes.join(", ")}).`,
          });
          return childHtml;
        }
      }
      extractedLinks.push(hrefRaw);
      return `<a href="${escapeForumHtmlAttr(hrefRaw)}" rel="nofollow ugc noopener noreferrer" target="_blank">${childHtml}</a>`;
    }

    if (canonicalTag === "img") {
      const srcRaw = (getAttr(node, "src") ?? "").trim();
      const match = INTERNAL_MEDIA_PATH_RE.exec(srcRaw);
      if (!match) {
        diagnostics.push({
          code: "FORUM_EXTERNAL_IMAGE_BLOCKED",
          severity: "warning",
          message:
            "External or unapproved image URL was removed (only approved platform media is permitted).",
        });
        return "";
      }
      const mediaId = match[1]!.toLowerCase();
      if (options.allowedMediaIds && !options.allowedMediaIds.has(mediaId)) {
        diagnostics.push({
          code: "FORUM_UNOWNED_MEDIA_BLOCKED",
          severity: "warning",
          message: `Media ${mediaId} is not an approved author-owned forum attachment.`,
        });
        return "";
      }
      if (!seenMediaIds.has(mediaId)) {
        if (inlineMediaIds.length >= maxImages) {
          diagnostics.push({
            code: "FORUM_IMAGE_LIMIT",
            severity: "warning",
            message: `Maximum ${maxImages} images exceeded; extra image removed.`,
          });
          return "";
        }
        seenMediaIds.add(mediaId);
        inlineMediaIds.push(mediaId);
      }
      const altRaw = (getAttr(node, "alt") ?? "").trim().slice(0, 200);
      const cls = signatureMode ? ' class="forum-sig-image"' : ' class="forum-inline-image"';
      return `<img src="/v1/media/${mediaId}/file" alt="${escapeForumHtmlAttr(altRaw)}" loading="lazy"${cls} />`;
    }

    if (VOID_TAGS.has(canonicalTag)) {
      if (canonicalTag === "br") plainParts.push("\n");
      if (canonicalTag === "hr") plainParts.push("\n---\n");
      return `<${canonicalTag} />`;
    }

    const isBlock =
      canonicalTag === "p" ||
      canonicalTag === "h2" ||
      canonicalTag === "h3" ||
      canonicalTag === "h4" ||
      canonicalTag === "li" ||
      canonicalTag === "tr";
    if (isBlock) plainParts.push("\n");

    const inner = (node.childNodes ?? [])
      .map((c) => walk(c, depth + 1, quoteDepth, inPre))
      .join("");

    if (isBlock) plainParts.push("\n");
    return `<${canonicalTag}>${inner}</${canonicalTag}>`;
  }

  const sanitizedHtml = (fragment.childNodes ?? [])
    .map((child) => walk(child, 0, 0, false))
    .join("")
    .trim();

  const plainText = plainParts
    .join("")
    .replace(/\r\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const normalizedForHash = plainText.toLowerCase().replace(/\s+/g, " ").trim();
  const contentSha256 = createHash("sha256").update(normalizedForHash, "utf8").digest("hex");

  const mentionRes = extractForumMentions(plainText);
  if (mentionRes.truncated) {
    diagnostics.push({
      code: "FORUM_MENTION_LIMIT",
      severity: "warning",
      message: `Maximum ${FORUM_MAX_MENTIONS} @mentions per post applied.`,
    });
  }

  return {
    sanitizedHtml,
    plainText,
    contentSha256,
    inlineMediaIds,
    extractedLinks,
    blockedLinks,
    emoticonKeys,
    mentionUsernames: mentionRes.mentions,
    quoteCount: topLevelQuotes,
    maxQuoteDepth,
    diagnostics,
  };
}

/**
 * Authoritative sanitizer and limit validator for moderated forum signatures.
 * Enforces max 300 visible chars, max 4 lines, max 3 emoticons, max 2 links, max 1 image.
 */
export function sanitizeForumSignatureHtml(
  inputHtml: string,
  options: Omit<ForumHtmlSanitizeOptions, "signatureMode" | "maxImages"> = {},
): SanitizedForumSignatureResult {
  const base = sanitizeForumHtml(inputHtml, {
    ...options,
    signatureMode: true,
    maxImages: FORUM_SIGNATURE_MAX_IMAGES,
  });

  const charCount = base.plainText.length;
  const lineCount = base.plainText.length === 0 ? 1 : base.plainText.split("\n").length;
  let exceedsLimits = false;

  if (charCount > FORUM_SIGNATURE_MAX_CHARS) {
    exceedsLimits = true;
    base.diagnostics.push({
      code: "FORUM_SIGNATURE_CHAR_LIMIT",
      severity: "error",
      message: `Signature exceeds ${FORUM_SIGNATURE_MAX_CHARS} visible characters (got ${charCount}).`,
    });
  }
  if (lineCount > FORUM_SIGNATURE_MAX_LINES) {
    exceedsLimits = true;
    base.diagnostics.push({
      code: "FORUM_SIGNATURE_LINE_LIMIT",
      severity: "error",
      message: `Signature exceeds ${FORUM_SIGNATURE_MAX_LINES} lines (got ${lineCount}).`,
    });
  }

  return {
    ...base,
    charCount,
    lineCount,
    mediaId: base.inlineMediaIds[0] ?? null,
    exceedsLimits,
  };
}
