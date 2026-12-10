import * as parse5 from "parse5";
import * as csstree from "css-tree";
import type { SanitizerDiagnostic } from "@retro-social/shared";
import {
  ALLOWED_CSS_FUNCTIONS,
  ALLOWED_CSS_PROPERTIES,
  ALLOWED_FONT_FAMILY_NAMES,
  ALLOWED_GLOBAL_HTML_ATTRS,
  ALLOWED_HTML_TAGS,
  BANNED_CSS_UNITS,
  DROP_SUBTREE_HTML_TAGS,
  SAFE_ID_RE,
  STUDIO_BUDGETS,
  VOID_HTML_TAGS,
  decodeCssEscapes,
  escapeHtmlAttr,
  escapeHtmlText,
} from "./security-policy.js";

export interface HtmlSanitizeOptions {
  /** Optional map of `ps-media://<uuid>` or `ps-asset://<slug>` -> resolved safe first-party URL */
  resolvedMediaUrls?: Record<string, string>;
  /** Allow internal `ps-media://` or `ps-asset://` placeholders before backend URL resolution */
  allowPlaceholders?: boolean;
  /** Allow personal `/v1/media/<uuid>` / `ps-media://` references (must be false for community/official layouts) */
  allowPersonalMediaUrls?: boolean;
  /** Maximum permitted HTML bytes (defaults to STUDIO_BUDGETS.maxHtmlBytes = 64 KiB) */
  maxBytes?: number;
}

export interface HtmlSanitizeResult {
  html: string;
  diagnostics: SanitizerDiagnostic[];
  imageCount: number;
  extractedText: string;
  referencedMediaIds: string[];
  referencedAssetSlugs: string[];
  rejected: boolean;
}

export interface CssSanitizeOptions {
  /** Optional map of `ps-media://<uuid>` or `ps-asset://<slug>` -> resolved safe first-party URL */
  resolvedMediaUrls?: Record<string, string>;
  /** Allow internal `ps-media://` or `ps-asset://` placeholders before backend URL resolution */
  allowPlaceholders?: boolean;
  /** Allow personal `/v1/media/<uuid>` / `ps-media://` references (must be false for community/official layouts) */
  allowPersonalMediaUrls?: boolean;
  /** Maximum permitted CSS bytes (defaults to STUDIO_BUDGETS.maxCssBytes = 48 KiB) */
  maxBytes?: number;
  /** Maximum permitted selectors (defaults to STUDIO_BUDGETS.maxCssSelectors = 300) */
  maxSelectors?: number;
}

export interface CssSanitizeResult {
  css: string;
  diagnostics: SanitizerDiagnostic[];
  selectorCount: number;
  referencedMediaIds: string[];
  referencedAssetSlugs: string[];
  rejected: boolean;
}

const SAFE_CLASS_TOKEN_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const SAFE_DATA_ID_RE = /^[a-zA-Z0-9_-]{1,80}$/;
const INTERNAL_PERSONAL_MEDIA_RE =
  /^(?:https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d{2,5})?)?\/v1\/media\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\/file)?(?:\?variant=(?:display|thumb|thumbnail))?$/i;
const INTERNAL_STUDIO_ASSET_RE =
  /^(?:https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d{2,5})?)?\/v1\/studio\/assets\/([a-z0-9][a-z0-9_-]{2,80})\/file(?:\?variant=(?:display|thumb))?$/i;
const PS_MEDIA_PLACEHOLDER_RE =
  /^ps-media:\/\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const PS_ASSET_PLACEHOLDER_RE = /^ps-asset:\/\/([a-z0-9][a-z0-9_-]{2,80})$/;
const ALLOWED_CSS_UNITS = new Set<string>(["px", "%", "em", "rem", "fr", "deg", "turn"]);

function isSafeHttpsHref(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("#ps-") && SAFE_ID_RE.test(trimmed.slice(1))) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return null;
    if (parsed.username || parsed.password) return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      /^(?:127\.|10\.|192\.168\.|169\.254\.|0\.|\[::1\])/.test(host)
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

interface Parse5Attr {
  name: string;
  value: string;
}

interface Parse5Node {
  nodeName: string;
  tagName?: string;
  attrs?: Parse5Attr[];
  value?: string;
  childNodes?: Parse5Node[];
  sourceCodeLocation?: { startLine?: number; startCol?: number };
}

/**
 * Pure AST HTML sanitizer built on `parse5`.
 * - Drops dangerous subtrees (`script`, `style`, `iframe`, `svg`, `form`, `input`, etc.)
 * - Strictly allowlists tags & attributes (zero inline `style`, zero `on*` handlers)
 * - Blocks all external image URLs (`http://`, `https://`, `//`, `data:`, `javascript:`)
 * - Enforces byte & image count budgets and emits structured line/column diagnostics
 */
export function sanitizeStudioHtml(
  rawHtml: string,
  options: HtmlSanitizeOptions = {},
): HtmlSanitizeResult {
  const diagnostics: SanitizerDiagnostic[] = [];
  const referencedMediaIds = new Set<string>();
  const referencedAssetSlugs = new Set<string>();
  const textParts: string[] = [];
  const maxBytes = options.maxBytes ?? STUDIO_BUDGETS.maxHtmlBytes;
  const allowPlaceholders = options.allowPlaceholders ?? true;

  if (Buffer.byteLength(rawHtml, "utf8") > maxBytes) {
    diagnostics.push({
      severity: "error",
      code: "HTML_BUDGET_EXCEEDED",
      message: `HTML exceeds maximum allowed size of ${maxBytes} bytes.`,
      source: "budget",
    });
    return {
      html: "",
      diagnostics,
      imageCount: 0,
      extractedText: "",
      referencedMediaIds: [],
      referencedAssetSlugs: [],
      rejected: true,
    };
  }

  const fragment = parse5.parseFragment(rawHtml, {
    sourceCodeLocationInfo: true,
  }) as unknown as Parse5Node;

  let imageCount = 0;

  function serializeNode(node: Parse5Node, depth: number): string {
    if (depth > 32) {
      diagnostics.push({
        severity: "warning",
        code: "HTML_MAX_DEPTH",
        message: "HTML nesting depth exceeded maximum (32); deep nodes dropped.",
        source: "html",
        line: node.sourceCodeLocation?.startLine,
        column: node.sourceCodeLocation?.startCol,
      });
      return "";
    }

    if (node.nodeName === "#text") {
      const val = node.value ?? "";
      if (val.trim()) textParts.push(val.trim());
      return escapeHtmlText(val);
    }

    if (node.nodeName === "#comment" || node.nodeName === "#documentType") {
      return "";
    }

    const tag = (node.tagName ?? node.nodeName).toLowerCase();
    if (DROP_SUBTREE_HTML_TAGS.has(tag)) {
      diagnostics.push({
        severity: "warning",
        code: "HTML_DISALLOWED_TAG_DROPPED",
        message: `Blocked disallowed HTML element <${tag}> and its contents.`,
        source: "html",
        line: node.sourceCodeLocation?.startLine,
        column: node.sourceCodeLocation?.startCol,
        snippet: `<${tag}>`,
      });
      return "";
    }

    if (!ALLOWED_HTML_TAGS.has(tag)) {
      diagnostics.push({
        severity: "warning",
        code: "HTML_UNKNOWN_TAG_UNWRAPPED",
        message: `Removed unsupported tag <${tag}> while preserving safe inner text.`,
        source: "html",
        line: node.sourceCodeLocation?.startLine,
        column: node.sourceCodeLocation?.startCol,
        snippet: `<${tag}>`,
      });
      return (node.childNodes ?? []).map((child) => serializeNode(child, depth + 1)).join("");
    }

    if (tag === "img") {
      if (imageCount >= STUDIO_BUDGETS.maxImages) {
        diagnostics.push({
          severity: "warning",
          code: "HTML_IMAGE_BUDGET_EXCEEDED",
          message: `Maximum image count (${STUDIO_BUDGETS.maxImages}) exceeded; extra <img> dropped.`,
          source: "budget",
          line: node.sourceCodeLocation?.startLine,
          column: node.sourceCodeLocation?.startCol,
        });
        return "";
      }
    }

    const sanitizedAttrs: string[] = [];
    let imgSrcValid = false;

    for (const attr of node.attrs ?? []) {
      const name = attr.name.toLowerCase();
      const value = attr.value ?? "";

      if (name.startsWith("on") || name === "style" || name === "srcdoc" || name === "srcset") {
        diagnostics.push({
          severity: "warning",
          code: "HTML_DISALLOWED_ATTR",
          message: `Stripped disallowed attribute "${name}" on <${tag}>.`,
          source: "html",
          line: node.sourceCodeLocation?.startLine,
          column: node.sourceCodeLocation?.startCol,
        });
        continue;
      }

      if (name === "id") {
        const cleanId = value.startsWith("ps-") ? value : `ps-${value}`;
        if (SAFE_ID_RE.test(cleanId)) {
          sanitizedAttrs.push(`id="${escapeHtmlAttr(cleanId)}"`);
        }
        continue;
      }

      if (name === "class") {
        const tokens = value
          .split(/\s+/)
          .filter((t) => SAFE_CLASS_TOKEN_RE.test(t))
          .slice(0, 12);
        if (tokens.length > 0) {
          sanitizedAttrs.push(`class="${escapeHtmlAttr(tokens.join(" "))}"`);
        }
        continue;
      }

      if (ALLOWED_GLOBAL_HTML_ATTRS.has(name)) {
        if (name === "dir" && value !== "ltr" && value !== "rtl") continue;
        if (name.startsWith("data-ps-") && !SAFE_DATA_ID_RE.test(value)) continue;
        if (name === "data-ps-media") {
          if (options.allowPersonalMediaUrls === false) {
            diagnostics.push({
              severity: "warning",
              code: "HTML_PERSONAL_MEDIA_BLOCKED",
              message: "Stripped private personal media reference from reusable layout HTML.",
              source: "html",
            });
            continue;
          }
          referencedMediaIds.add(value);
        }
        if (name === "data-ps-asset") referencedAssetSlugs.add(value);
        sanitizedAttrs.push(`${name}="${escapeHtmlAttr(value.slice(0, 200))}"`);
        continue;
      }

      if (tag === "a" && name === "href") {
        const safeHref = isSafeHttpsHref(value);
        if (safeHref) {
          sanitizedAttrs.push(`href="${escapeHtmlAttr(safeHref)}"`);
          if (safeHref.startsWith("https://")) {
            sanitizedAttrs.push(`rel="noopener noreferrer ugc"`);
            sanitizedAttrs.push(`target="_blank"`);
          }
        } else {
          diagnostics.push({
            severity: "warning",
            code: "HTML_DISALLOWED_HREF",
            message: `Blocked unsafe link href on <a> (only public https:// or #ps-* allowed).`,
            source: "html",
            line: node.sourceCodeLocation?.startLine,
            column: node.sourceCodeLocation?.startCol,
          });
        }
        continue;
      }

      if (tag === "img") {
        if (name === "src") {
          const trimmed = value.trim();
          const mediaMatch = PS_MEDIA_PLACEHOLDER_RE.exec(trimmed);
          const assetMatch = PS_ASSET_PLACEHOLDER_RE.exec(trimmed);
          if (mediaMatch) {
            if (options.allowPersonalMediaUrls === false) {
              diagnostics.push({
                severity: "warning",
                code: "HTML_PERSONAL_MEDIA_BLOCKED",
                message: "Blocked private personal media image inside reusable layout.",
                source: "html",
              });
            } else {
              const mediaId = mediaMatch[1]!;
              referencedMediaIds.add(mediaId);
              const resolved =
                options.resolvedMediaUrls?.[trimmed] ?? options.resolvedMediaUrls?.[mediaId];
              if (resolved) {
                sanitizedAttrs.push(`src="${escapeHtmlAttr(resolved)}"`);
                imgSrcValid = true;
              } else if (allowPlaceholders) {
                sanitizedAttrs.push(`src="${escapeHtmlAttr(trimmed)}"`);
                imgSrcValid = true;
              }
            }
          } else if (assetMatch) {
            const slug = assetMatch[1]!;
            referencedAssetSlugs.add(slug);
            const resolved =
              options.resolvedMediaUrls?.[trimmed] ?? options.resolvedMediaUrls?.[slug];
            if (resolved) {
              sanitizedAttrs.push(`src="${escapeHtmlAttr(resolved)}"`);
              imgSrcValid = true;
            } else if (allowPlaceholders) {
              sanitizedAttrs.push(`src="${escapeHtmlAttr(trimmed)}"`);
              imgSrcValid = true;
            }
          } else if (INTERNAL_STUDIO_ASSET_RE.test(trimmed)) {
            const m = INTERNAL_STUDIO_ASSET_RE.exec(trimmed);
            if (m?.[1]) referencedAssetSlugs.add(m[1]);
            sanitizedAttrs.push(`src="${escapeHtmlAttr(trimmed)}"`);
            imgSrcValid = true;
          } else if (INTERNAL_PERSONAL_MEDIA_RE.test(trimmed)) {
            if (options.allowPersonalMediaUrls === false) {
              diagnostics.push({
                severity: "warning",
                code: "HTML_PERSONAL_MEDIA_BLOCKED",
                message: "Blocked private personal media URL inside reusable layout.",
                source: "html",
              });
            } else {
              const m = INTERNAL_PERSONAL_MEDIA_RE.exec(trimmed);
              if (m?.[1]) referencedMediaIds.add(m[1].toLowerCase());
              sanitizedAttrs.push(`src="${escapeHtmlAttr(trimmed)}"`);
              imgSrcValid = true;
            }
          } else {
            diagnostics.push({
              severity: "warning",
              code: "HTML_EXTERNAL_IMAGE_BLOCKED",
              message: `Blocked external or untrusted image src on <img>. Use approved first-party uploads or starter assets.`,
              source: "html",
              line: node.sourceCodeLocation?.startLine,
              column: node.sourceCodeLocation?.startCol,
            });
          }
          continue;
        }
        if (name === "alt") {
          sanitizedAttrs.push(`alt="${escapeHtmlAttr(value.slice(0, 200))}"`);
          continue;
        }
        if (name === "width" || name === "height") {
          const n = Number.parseInt(value, 10);
          if (Number.isFinite(n) && n >= 8 && n <= 960) {
            sanitizedAttrs.push(`${name}="${n}"`);
          }
          continue;
        }
      }

      if (tag === "details" && name === "open") {
        sanitizedAttrs.push(`open=""`);
        continue;
      }

      if ((tag === "td" || tag === "th") && (name === "colspan" || name === "rowspan")) {
        const n = Number.parseInt(value, 10);
        if (Number.isFinite(n) && n >= 1 && n <= 12) {
          sanitizedAttrs.push(`${name}="${n}"`);
        }
        continue;
      }

      diagnostics.push({
        severity: "warning",
        code: "HTML_DISALLOWED_ATTR",
        message: `Stripped unsupported attribute "${name}" on <${tag}>.`,
        source: "html",
        line: node.sourceCodeLocation?.startLine,
        column: node.sourceCodeLocation?.startCol,
      });
    }

    if (tag === "img") {
      if (!imgSrcValid) {
        return "";
      }
      imageCount += 1;
      sanitizedAttrs.push(`loading="lazy"`);
      return `<img ${sanitizedAttrs.join(" ")}>`;
    }

    const attrStr = sanitizedAttrs.length > 0 ? ` ${sanitizedAttrs.join(" ")}` : "";
    if (VOID_HTML_TAGS.has(tag)) {
      return `<${tag}${attrStr}>`;
    }

    const inner = (node.childNodes ?? []).map((child) => serializeNode(child, depth + 1)).join("");
    return `<${tag}${attrStr}>${inner}</${tag}>`;
  }

  const sanitizedHtml = (fragment.childNodes ?? [])
    .map((child) => serializeNode(child, 0))
    .join("");

  return {
    html: sanitizedHtml,
    diagnostics,
    imageCount,
    extractedText: textParts.join(" ").replace(/\s+/g, " ").trim(),
    referencedMediaIds: [...referencedMediaIds],
    referencedAssetSlugs: [...referencedAssetSlugs],
    rejected: false,
  };
}

const BANNED_SELECTOR_TAGS = new Set([
  "html",
  "body",
  "head",
  "nav",
  "script",
  "style",
  "iframe",
  "form",
  "input",
  "button",
  "select",
  "textarea",
  "meta",
  "link",
]);

const BANNED_HOST_CLASS_PREFIXES = [
  "host-",
  "admin-",
  "site-header",
  "site-nav",
  "site-footer",
  "profile-host-",
  "contact-panel",
  "report-",
  "block-",
  "standard-profile-toggle",
];

function sanitizeSingleSelector(
  selectorNode: csstree.Selector,
  diagnostics: SanitizerDiagnostic[],
): string | null {
  let rejected = false;
  let hasNonCombinator = false;
  let targetsPsClassOnly = false;

  const generatedRaw = csstree.generate(selectorNode).trim();
  if (!generatedRaw) return null;

  // P4-REV-02a: Reject any backslash escape sequence in selectors outright so post-parse
  // decoding can never introduce commas, spaces, or host selectors (e.g. `.ps-a\2c \20 body`).
  if (generatedRaw.includes("\\")) {
    diagnostics.push({
      severity: "warning",
      code: "CSS_ESCAPE_SELECTOR_BLOCKED",
      message: `Blocked backslash escape sequence in selector "${generatedRaw}".`,
      source: "css",
      line: selectorNode.loc?.start.line,
      column: selectorNode.loc?.start.column,
    });
    return null;
  }

  const rawText = generatedRaw;

  csstree.walk(selectorNode, (node) => {
    if (rejected) return;
    if (node.type === "AttributeSelector") {
      diagnostics.push({
        severity: "warning",
        code: "CSS_ATTR_SELECTOR_BLOCKED",
        message: `Blocked CSS attribute selector "${rawText}" (prevents data exfiltration).`,
        source: "css",
        line: node.loc?.start.line,
        column: node.loc?.start.column,
      });
      rejected = true;
      return;
    }
    if (node.type === "PseudoClassSelector") {
      const pname = decodeCssEscapes(node.name).toLowerCase();
      const allowedPseudo = new Set([
        "hover",
        "focus",
        "active",
        "visited",
        "first-child",
        "last-child",
        "nth-child",
        "empty",
      ]);
      if (!allowedPseudo.has(pname)) {
        diagnostics.push({
          severity: "warning",
          code: "CSS_PSEUDO_BLOCKED",
          message: `Blocked unsupported pseudo-class ":${pname}".`,
          source: "css",
          line: node.loc?.start.line,
          column: node.loc?.start.column,
        });
        rejected = true;
        return;
      }
    }
    if (node.type === "PseudoElementSelector") {
      const pname = decodeCssEscapes(node.name).toLowerCase();
      if (pname !== "first-line" && pname !== "first-letter") {
        diagnostics.push({
          severity: "warning",
          code: "CSS_PSEUDO_ELEMENT_BLOCKED",
          message: `Blocked pseudo-element "::${pname}" (::before/::after overlay injection blocked).`,
          source: "css",
          line: node.loc?.start.line,
          column: node.loc?.start.column,
        });
        rejected = true;
        return;
      }
    }
    if (node.type === "TypeSelector") {
      const tname = decodeCssEscapes(node.name).toLowerCase();
      if (tname === "*" || BANNED_SELECTOR_TAGS.has(tname)) {
        diagnostics.push({
          severity: "warning",
          code: "CSS_HOST_TAG_SELECTOR_BLOCKED",
          message: `Blocked global/host tag selector "${tname}" in "${rawText}".`,
          source: "css",
          line: node.loc?.start.line,
          column: node.loc?.start.column,
        });
        rejected = true;
        return;
      }
      hasNonCombinator = true;
    }
    if (node.type === "ClassSelector") {
      const cname = decodeCssEscapes(node.name).toLowerCase();
      if (BANNED_HOST_CLASS_PREFIXES.some((prefix) => cname.startsWith(prefix))) {
        diagnostics.push({
          severity: "warning",
          code: "CSS_HOST_CLASS_BLOCKED",
          message: `Blocked host-protected class selector ".${cname}".`,
          source: "css",
          line: node.loc?.start.line,
          column: node.loc?.start.column,
        });
        rejected = true;
        return;
      }
      if (cname.startsWith("ps-")) targetsPsClassOnly = true;
      hasNonCombinator = true;
    }
    if (node.type === "IdSelector") {
      const idName = decodeCssEscapes(node.name);
      if (!idName.startsWith("ps-")) {
        diagnostics.push({
          severity: "warning",
          code: "CSS_NON_SCOPED_ID_BLOCKED",
          message: `Blocked non-scoped ID selector "#${idName}" (use #ps-* IDs).`,
          source: "css",
          line: node.loc?.start.line,
          column: node.loc?.start.column,
        });
        rejected = true;
        return;
      }
      hasNonCombinator = true;
    }
  });

  if (rejected || !hasNonCombinator) return null;

  // Deterministic strict scoping under `.ps-canvas` (never allow stray selector list commas)
  if (rawText.includes(",") || rawText.includes("{") || rawText.includes("}")) {
    return null;
  }
  const cleanSelector = rawText.replace(/\s+/g, " ").trim();
  if (cleanSelector === ".ps-canvas" || cleanSelector.startsWith(".ps-canvas ")) {
    return cleanSelector;
  }
  void targetsPsClassOnly;
  return `.ps-canvas ${cleanSelector}`;
}

function checkNumericBound(prop: string, num: number, unit: string): string | null {
  if (!Number.isFinite(num)) return "Non-finite numeric value";

  // Unit-specific conversion to approximate px for upper-bound checking
  const approxPx =
    unit === "px"
      ? num
      : unit === "em" || unit === "rem"
        ? num * 16
        : unit === "%"
          ? num * 10
          : num;

  if (prop.startsWith("margin")) {
    if (num < 0) return `Blocked negative margin "${num}${unit}" (prevents layout escape/overlay).`;
    if (unit === "%" && num > 15) return `Blocked excessive percentage margin "${num}%".`;
    if (unit !== "%" && approxPx > 64)
      return `Blocked out-of-bounds margin "${num}${unit}" (max 64px equivalent).`;
  }
  if (prop.startsWith("padding")) {
    if (num < 0) return `Blocked negative padding "${num}${unit}".`;
    if (unit === "%" && num > 15) return `Blocked excessive percentage padding "${num}%".`;
    if (unit !== "%" && approxPx > 64)
      return `Blocked out-of-bounds padding "${num}${unit}" (max 64px equivalent).`;
  }
  if (prop === "gap") {
    if (num < 0 || approxPx > 48)
      return `Blocked out-of-bounds gap "${num}${unit}" (max 48px equivalent).`;
  }
  if (prop === "font-size") {
    if (unit === "%" && (num < 65 || num > 300)) {
      return `Blocked font-size "${num}%" (allowed 65%..300%).`;
    }
    if (unit !== "%" && (approxPx < 10 || approxPx > 48)) {
      return `Blocked font-size "${num}${unit}" (allowed 10px..48px equivalent).`;
    }
  }
  if (prop === "letter-spacing") {
    if (approxPx < -1 || approxPx > 8) {
      return `Blocked out-of-bounds letter-spacing "${num}${unit}" (-1px..8px equivalent).`;
    }
  }
  if (prop === "line-height") {
    if (unit === "%" && (num < 100 || num > 240)) {
      return `Blocked line-height "${num}%" (allowed 100%..240%).`;
    }
    if (unit !== "%" && (approxPx < 12 || approxPx > 64)) {
      return `Blocked line-height "${num}${unit}".`;
    }
  }
  if (
    prop === "border" ||
    prop === "border-top" ||
    prop === "border-right" ||
    prop === "border-bottom" ||
    prop === "border-left" ||
    prop === "border-width" ||
    prop === "border-spacing"
  ) {
    if (num < 0 || approxPx > 8) {
      return `Blocked excessive border dimension "${num}${unit}" (max 8px).`;
    }
  }
  if (prop === "border-radius") {
    if (num < 0 || (unit !== "%" && approxPx > 32) || (unit === "%" && num > 50)) {
      return `Blocked excessive border-radius "${num}${unit}".`;
    }
  }
  if (prop === "outline" || prop === "outline-offset") {
    if (num < 0 || approxPx > 4) {
      return `Blocked excessive outline dimension "${num}${unit}" (max 4px).`;
    }
  }
  if (prop === "box-shadow" || prop === "text-shadow") {
    if (Math.abs(approxPx) > 32) {
      return `Blocked oversized shadow offset/blur/spread "${num}${unit}" (max 32px; prevents overlay blackout).`;
    }
  }
  if (
    prop === "width" ||
    prop === "max-width" ||
    prop === "min-width" ||
    prop === "height" ||
    prop === "max-height" ||
    prop === "min-height"
  ) {
    if (num < 0) return `Blocked negative dimension "${num}${unit}" on "${prop}".`;
    if (unit === "%" && num > 100) return `Blocked dimension "${num}%" > 100% on "${prop}".`;
    if (unit !== "%" && approxPx > 1400) {
      return `Blocked extreme dimension "${num}${unit}" on "${prop}" (max 1400px equivalent).`;
    }
  }
  return null;
}

function validateDeclarationValue(
  prop: string,
  decl: csstree.Declaration,
  options: CssSanitizeOptions,
  diagnostics: SanitizerDiagnostic[],
  referencedMediaIds: Set<string>,
  referencedAssetSlugs: Set<string>,
): string | null {
  const rawVal = csstree.generate(decl.value).trim();
  if (!rawVal) return null;

  // P4-REV-02a: Block backslash escape sequences in declaration values outright.
  if (rawVal.includes("\\")) {
    diagnostics.push({
      severity: "warning",
      code: "CSS_ESCAPE_VALUE_BLOCKED",
      message: `Blocked backslash escape sequence in CSS value on "${prop}".`,
      source: "css",
      line: decl.loc?.start.line,
      column: decl.loc?.start.column,
    });
    return null;
  }

  const decodedVal = decodeCssEscapes(rawVal);
  const allowPlaceholders = options.allowPlaceholders ?? true;

  // Hard block on dangerous keywords, comments, url smuggling, expressions, or CSS variables
  if (
    /expression\s*\(|javascript:|vbscript:|data:|@import|behavior\s*:|-moz-binding|var\s*\(|env\s*\(|attr\s*\(|calc\s*\(|image-set\s*\(|cross-fade\s*\(/i.test(
      decodedVal,
    )
  ) {
    diagnostics.push({
      severity: "warning",
      code: "CSS_UNSAFE_VALUE_BLOCKED",
      message: `Blocked unsafe CSS value on "${prop}".`,
      source: "css",
      line: decl.loc?.start.line,
      column: decl.loc?.start.column,
    });
    return null;
  }

  // Bound shadow layer counts (prevents GPU paint DoS & blackout stacks)
  if (prop === "box-shadow" || prop === "text-shadow") {
    const shadowParts = decodedVal.split(",");
    if (shadowParts.length > 2) {
      diagnostics.push({
        severity: "warning",
        code: "CSS_SHADOW_BUDGET_EXCEEDED",
        message: `Blocked "${prop}" with ${shadowParts.length} layers (max 2 shadows).`,
        source: "css",
        line: decl.loc?.start.line,
        column: decl.loc?.start.column,
      });
      return null;
    }
  }

  // Bound bare unitless line-height (e.g. `line-height: 9999`)
  if (prop === "line-height" && /^-?\d+(?:\.\d+)?$/.test(decodedVal)) {
    const lh = Number.parseFloat(decodedVal);
    if (!Number.isFinite(lh) || lh < 1.1 || lh > 2.4) {
      diagnostics.push({
        severity: "warning",
        code: "CSS_LINE_HEIGHT_OUT_OF_RANGE",
        message: `Blocked line-height "${decodedVal}" (allowed 1.1..2.4).`,
        source: "css",
        line: decl.loc?.start.line,
        column: decl.loc?.start.column,
      });
      return null;
    }
  }

  // Block external URLs, enforce unit/dimension/function-depth/repeat bounds, and rewrite AST URLs cleanly
  let astRejected = false;
  let urlMutated = false;
  let fnDepth = 0;

  csstree.walk(decl.value, {
    enter(node: csstree.CssNode) {
      if (astRejected) return;

      if (node.type === "Url") {
        const rawUrl = decodeCssEscapes(String(node.value))
          .trim()
          .replace(/^["']|["']$/g, "");
        const mediaMatch = PS_MEDIA_PLACEHOLDER_RE.exec(rawUrl);
        const assetMatch = PS_ASSET_PLACEHOLDER_RE.exec(rawUrl);

        if (prop !== "background-image") {
          diagnostics.push({
            severity: "warning",
            code: "CSS_URL_DISALLOWED_PROP",
            message: `url(...) is only permitted inside background-image with first-party approved media.`,
            source: "css",
            line: node.loc?.start.line,
            column: node.loc?.start.column,
          });
          astRejected = true;
          return;
        }

        if (mediaMatch) {
          const mediaId = mediaMatch[1]!;
          referencedMediaIds.add(mediaId);
          const resolved =
            options.resolvedMediaUrls?.[rawUrl] ?? options.resolvedMediaUrls?.[mediaId];
          if (resolved) {
            node.value = resolved;
            urlMutated = true;
          } else if (!allowPlaceholders) {
            diagnostics.push({
              severity: "warning",
              code: "CSS_UNRESOLVED_MEDIA_DROPPED",
              message: `Dropped unresolved media reference "${rawUrl}" on "${prop}".`,
              source: "css",
              line: node.loc?.start.line,
              column: node.loc?.start.column,
            });
            astRejected = true;
          }
          return;
        }

        if (assetMatch) {
          const slug = assetMatch[1]!;
          referencedAssetSlugs.add(slug);
          const resolved = options.resolvedMediaUrls?.[rawUrl] ?? options.resolvedMediaUrls?.[slug];
          if (resolved) {
            node.value = resolved;
            urlMutated = true;
          } else if (!allowPlaceholders) {
            diagnostics.push({
              severity: "warning",
              code: "CSS_UNRESOLVED_ASSET_DROPPED",
              message: `Dropped unresolved asset reference "${rawUrl}" on "${prop}".`,
              source: "css",
              line: node.loc?.start.line,
              column: node.loc?.start.column,
            });
            astRejected = true;
          }
          return;
        }

        const studioAssetUrlMatch = INTERNAL_STUDIO_ASSET_RE.exec(rawUrl);
        if (studioAssetUrlMatch) {
          if (studioAssetUrlMatch[1]) referencedAssetSlugs.add(studioAssetUrlMatch[1]);
          return;
        }

        const personalMediaUrlMatch = INTERNAL_PERSONAL_MEDIA_RE.exec(rawUrl);
        if (personalMediaUrlMatch) {
          if (options.allowPersonalMediaUrls === false) {
            diagnostics.push({
              severity: "warning",
              code: "CSS_PERSONAL_MEDIA_BLOCKED",
              message: `Blocked private personal media url() on "${prop}" inside reusable layout.`,
              source: "css",
              line: node.loc?.start.line,
              column: node.loc?.start.column,
            });
            astRejected = true;
            return;
          }
          if (personalMediaUrlMatch[1]) {
            referencedMediaIds.add(personalMediaUrlMatch[1].toLowerCase());
          }
          return;
        }

        diagnostics.push({
          severity: "warning",
          code: "CSS_EXTERNAL_URL_BLOCKED",
          message: `Blocked external/untrusted CSS url() on "${prop}". Only first-party approved assets are permitted.`,
          source: "css",
          line: node.loc?.start.line,
          column: node.loc?.start.column,
        });
        astRejected = true;
        return;
      }

      if (node.type === "Function") {
        fnDepth += 1;
        if (fnDepth > 3) {
          diagnostics.push({
            severity: "warning",
            code: "CSS_FUNCTION_DEPTH_EXCEEDED",
            message: `Blocked deeply nested CSS function (> 3 levels) on "${prop}".`,
            source: "css",
            line: node.loc?.start.line,
            column: node.loc?.start.column,
          });
          astRejected = true;
          return;
        }
        const fn = decodeCssEscapes(node.name).toLowerCase();
        if (!ALLOWED_CSS_FUNCTIONS.has(fn)) {
          diagnostics.push({
            severity: "warning",
            code: "CSS_FUNCTION_BLOCKED",
            message: `Blocked disallowed CSS function "${fn}()" on "${prop}".`,
            source: "css",
            line: node.loc?.start.line,
            column: node.loc?.start.column,
          });
          astRejected = true;
          return;
        }

        // P4-REV-02c: Bound CSS grid `repeat(N, ...)` count (prevents 100k-column browser hang DoS)
        if (fn === "repeat") {
          const firstChild = node.children.first;
          if (!firstChild || firstChild.type !== "Number") {
            diagnostics.push({
              severity: "warning",
              code: "CSS_REPEAT_BOUND_BLOCKED",
              message: `repeat() requires an explicit integer track count between 1 and 12.`,
              source: "css",
              line: node.loc?.start.line,
              column: node.loc?.start.column,
            });
            astRejected = true;
            return;
          }
          const repeatCount = Number.parseFloat(firstChild.value);
          if (!Number.isInteger(repeatCount) || repeatCount < 1 || repeatCount > 12) {
            diagnostics.push({
              severity: "warning",
              code: "CSS_REPEAT_BOUND_BLOCKED",
              message: `Blocked excessive repeat(${firstChild.value}, ...) track count (allowed 1..12).`,
              source: "css",
              line: node.loc?.start.line,
              column: node.loc?.start.column,
            });
            astRejected = true;
            return;
          }
        }

        // Bound gradient stop complexity (max 12 commas inside any gradient function)
        if (fn.includes("gradient")) {
          const fnText = csstree.generate(node);
          const stopCount = fnText.split(",").length;
          if (stopCount > 13) {
            diagnostics.push({
              severity: "warning",
              code: "CSS_GRADIENT_COMPLEXITY_EXCEEDED",
              message: `Blocked overly complex gradient (${stopCount} stops; max 12).`,
              source: "css",
              line: node.loc?.start.line,
              column: node.loc?.start.column,
            });
            astRejected = true;
            return;
          }
        }
      }

      if (node.type === "Percentage") {
        const num = Number.parseFloat(node.value);
        const err = checkNumericBound(prop, num, "%");
        if (err) {
          diagnostics.push({
            severity: "warning",
            code: "CSS_DIMENSION_OUT_OF_RANGE",
            message: err,
            source: "css",
            line: node.loc?.start.line,
            column: node.loc?.start.column,
          });
          astRejected = true;
          return;
        }
      }

      if (node.type === "Dimension") {
        const unit = decodeCssEscapes(node.unit).toLowerCase();
        const num = Number.parseFloat(node.value);
        if (BANNED_CSS_UNITS.has(unit) || !ALLOWED_CSS_UNITS.has(unit)) {
          diagnostics.push({
            severity: "warning",
            code: "CSS_VIEWPORT_UNIT_BLOCKED",
            message: `Blocked unsupported or viewport CSS unit "${node.value}${unit}" on "${prop}".`,
            source: "css",
            line: node.loc?.start.line,
            column: node.loc?.start.column,
          });
          astRejected = true;
          return;
        }
        const err = checkNumericBound(prop, num, unit);
        if (err) {
          diagnostics.push({
            severity: "warning",
            code:
              prop.startsWith("margin") && num < 0
                ? "CSS_NEGATIVE_MARGIN_BLOCKED"
                : prop === "font-size"
                  ? "CSS_FONT_SIZE_OUT_OF_RANGE"
                  : "CSS_DIMENSION_OUT_OF_RANGE",
            message: err,
            source: "css",
            line: node.loc?.start.line,
            column: node.loc?.start.column,
          });
          astRejected = true;
          return;
        }
      }
    },
    leave(node: csstree.CssNode) {
      if (node.type === "Function") {
        fnDepth = Math.max(0, fnDepth - 1);
      }
    },
  });

  if (astRejected) return null;

  if (prop === "display") {
    const allowedDisplay = new Set([
      "block",
      "inline",
      "inline-block",
      "flex",
      "inline-flex",
      "grid",
      "table",
      "table-row",
      "table-cell",
      "list-item",
    ]);
    if (!allowedDisplay.has(decodedVal.toLowerCase())) {
      diagnostics.push({
        severity: "warning",
        code: "CSS_DISPLAY_VALUE_BLOCKED",
        message: `Blocked display value "${decodedVal}" (use visual visibility controls instead of display: none).`,
        source: "css",
        line: decl.loc?.start.line,
        column: decl.loc?.start.column,
      });
      return null;
    }
  }

  if (prop === "opacity") {
    const n = Number.parseFloat(decodedVal);
    if (!Number.isFinite(n) || n < 0.1 || n > 1) {
      diagnostics.push({
        severity: "warning",
        code: "CSS_OPACITY_OUT_OF_RANGE",
        message: `Blocked opacity "${decodedVal}" (must be between 0.1 and 1).`,
        source: "css",
        line: decl.loc?.start.line,
        column: decl.loc?.start.column,
      });
      return null;
    }
  }

  if (prop === "font-family") {
    const families = decodedVal
      .split(",")
      .map((part) => part.trim().replace(/^["']|["']$/g, ""))
      .filter((fam) => ALLOWED_FONT_FAMILY_NAMES.has(fam.toLowerCase()));
    if (families.length === 0) {
      diagnostics.push({
        severity: "warning",
        code: "CSS_FONT_FAMILY_RESTRICTED",
        message: `Replaced unsupported font-family "${decodedVal}" with curated Courier New stack.`,
        source: "css",
        line: decl.loc?.start.line,
        column: decl.loc?.start.column,
      });
      return '"Courier New", Courier, "Liberation Mono", monospace';
    }
    return families.map((f) => (f.includes(" ") ? `"${f}"` : f)).join(", ");
  }

  return urlMutated ? csstree.generate(decl.value).trim() : rawVal;
}

/**
 * Pure AST CSS sanitizer built on `css-tree`.
 * - Decodes CSS backslash escapes before checking allowlists
 * - Blocks `@import`, `@font-face`, `@keyframes`, attribute selectors, host selectors,
 *   `position`, `z-index`, negative margins, viewport units, external `url()`, and `!important`
 * - Deterministically scopes every allowed selector under `.ps-canvas`
 */
export function sanitizeStudioCss(
  rawCss: string,
  options: CssSanitizeOptions = {},
): CssSanitizeResult {
  const diagnostics: SanitizerDiagnostic[] = [];
  const referencedMediaIds = new Set<string>();
  const referencedAssetSlugs = new Set<string>();
  const maxBytes = options.maxBytes ?? STUDIO_BUDGETS.maxCssBytes;
  const maxSelectors = options.maxSelectors ?? STUDIO_BUDGETS.maxCssSelectors;

  if (!rawCss.trim()) {
    return {
      css: "",
      diagnostics: [],
      selectorCount: 0,
      referencedMediaIds: [],
      referencedAssetSlugs: [],
      rejected: false,
    };
  }

  if (Buffer.byteLength(rawCss, "utf8") > maxBytes) {
    diagnostics.push({
      severity: "error",
      code: "CSS_BUDGET_EXCEEDED",
      message: `CSS exceeds maximum allowed size of ${maxBytes} bytes.`,
      source: "budget",
    });
    return {
      css: "",
      diagnostics,
      selectorCount: 0,
      referencedMediaIds: [],
      referencedAssetSlugs: [],
      rejected: true,
    };
  }

  let ast: csstree.CssNode;
  try {
    ast = csstree.parse(rawCss, {
      positions: true,
      parseCustomProperty: false,
      onParseError(error) {
        diagnostics.push({
          severity: "warning",
          code: "CSS_SYNTAX_ERROR",
          message: `CSS syntax error: ${error.message}`,
          source: "css",
          line: error.line,
          column: error.column,
        });
      },
    });
  } catch (err) {
    diagnostics.push({
      severity: "error",
      code: "CSS_PARSE_FAILED",
      message: `Could not parse CSS stylesheet: ${err instanceof Error ? err.message : "syntax error"}`,
      source: "css",
    });
    return {
      css: "",
      diagnostics,
      selectorCount: 0,
      referencedMediaIds: [],
      referencedAssetSlugs: [],
      rejected: true,
    };
  }

  let selectorCount = 0;
  const outputRules: string[] = [];

  function processRule(rule: csstree.Rule): string | null {
    if (!rule.prelude || rule.prelude.type !== "SelectorList") return null;

    const scopedSelectors: string[] = [];
    rule.prelude.children.forEach((child) => {
      if (child.type !== "Selector") return;
      if (selectorCount >= maxSelectors) {
        diagnostics.push({
          severity: "warning",
          code: "CSS_SELECTOR_BUDGET_EXCEEDED",
          message: `Maximum CSS selector budget (${maxSelectors}) exceeded; extra rules dropped.`,
          source: "budget",
          line: child.loc?.start.line,
          column: child.loc?.start.column,
        });
        return;
      }
      const scoped = sanitizeSingleSelector(child, diagnostics);
      if (scoped) {
        scopedSelectors.push(scoped);
        selectorCount += 1;
      }
    });

    if (scopedSelectors.length === 0) return null;

    const cleanDecls: string[] = [];
    rule.block.children.forEach((item) => {
      if (item.type !== "Declaration") return;
      const decodedProp = decodeCssEscapes(item.property).toLowerCase().trim();
      if (!ALLOWED_CSS_PROPERTIES.has(decodedProp)) {
        diagnostics.push({
          severity: "warning",
          code: "CSS_PROPERTY_BLOCKED",
          message: `Blocked disallowed CSS property "${decodedProp}".`,
          source: "css",
          line: item.loc?.start.line,
          column: item.loc?.start.column,
        });
        return;
      }
      if (item.important) {
        diagnostics.push({
          severity: "info",
          code: "CSS_IMPORTANT_STRIPPED",
          message: `Stripped !important flag from "${decodedProp}".`,
          source: "css",
          line: item.loc?.start.line,
          column: item.loc?.start.column,
        });
      }
      const cleanVal = validateDeclarationValue(
        decodedProp,
        item,
        options,
        diagnostics,
        referencedMediaIds,
        referencedAssetSlugs,
      );
      if (cleanVal !== null) {
        cleanDecls.push(`  ${decodedProp}: ${cleanVal};`);
      }
    });

    if (cleanDecls.length === 0) return null;
    return `${scopedSelectors.join(", ")} {\n${cleanDecls.join("\n")}\n}`;
  }

  if (ast.type === "StyleSheet") {
    ast.children.forEach((node) => {
      if (node.type === "Rule") {
        const rendered = processRule(node);
        if (rendered) outputRules.push(rendered);
        return;
      }

      if (node.type === "Atrule") {
        const atName = decodeCssEscapes(node.name).toLowerCase();
        if (atName === "media" && node.prelude && node.block) {
          const preludeText = decodeCssEscapes(csstree.generate(node.prelude)).trim();
          const safeMediaRe =
            /^(?:screen\s+and\s+)?\(\s*(?:max-width|min-width)\s*:\s*\d{2,4}px\s*\)$/i;
          if (!safeMediaRe.test(preludeText)) {
            diagnostics.push({
              severity: "warning",
              code: "CSS_MEDIA_QUERY_RESTRICTED",
              message: `Blocked complex @media query "${preludeText}" (only simple min-width/max-width px breakpoints allowed).`,
              source: "css",
              line: node.loc?.start.line,
              column: node.loc?.start.column,
            });
            return;
          }
          const innerRules: string[] = [];
          node.block.children.forEach((child) => {
            if (child.type === "Rule") {
              const rendered = processRule(child);
              if (rendered) innerRules.push(rendered);
            }
          });
          if (innerRules.length > 0) {
            outputRules.push(`@media ${preludeText} {\n${innerRules.join("\n")}\n}`);
          }
          return;
        }

        diagnostics.push({
          severity: "warning",
          code: "CSS_ATRULE_BLOCKED",
          message: `Blocked disallowed CSS at-rule "@${atName}".`,
          source: "css",
          line: node.loc?.start.line,
          column: node.loc?.start.column,
        });
      }
    });
  }

  return {
    css: outputRules.join("\n\n"),
    diagnostics,
    selectorCount,
    referencedMediaIds: [...referencedMediaIds],
    referencedAssetSlugs: [...referencedAssetSlugs],
    rejected: false,
  };
}
