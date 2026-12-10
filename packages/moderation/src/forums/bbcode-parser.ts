import { parseFragment } from "parse5";
import type { DefaultTreeAdapterTypes } from "parse5";
import {
  escapeForumHtmlAttr,
  escapeForumHtmlText,
  FORUM_MAX_QUOTE_DEPTH,
  FORUM_MAX_QUOTES_PER_REPLY,
  sanitizeForumHtml,
  type ForumHtmlSanitizeOptions,
  type SanitizedForumHtmlResult,
} from "./forum-html-sanitizer.js";

export const BBCODE_MAX_DEPTH = 6;
export const BBCODE_MAX_NODES = 500;
export const BBCODE_MAX_INPUT_CHARS = 64_000;

const SUPPORTED_BBCODE_TAGS = new Set([
  "b",
  "i",
  "u",
  "s",
  "quote",
  "code",
  "list",
  "*",
  "url",
  "img",
]);

const INTERNAL_MEDIA_PATH_RE =
  /^\/v1\/media\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/file$/i;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE_USER_RE = /^[a-z0-9_.-]{2,32}$/i;
const SAFE_LANG_RE = /^[a-z0-9_+-]{1,20}$/i;

export interface BbcodeExtractedQuote {
  quoteIndex: number;
  authorUsername: string | null;
  sourceType: "topic" | "reply" | null;
  sourceId: string | null;
  excerptText: string;
  quoteDepth: number;
}

export interface BbcodeParseDiagnostic {
  code: string;
  message: string;
  tag?: string;
}

export interface BbcodeToHtmlResult {
  sanitized: SanitizedForumHtmlResult;
  unsupportedTags: string[];
  warnings: BbcodeParseDiagnostic[];
  quotes: BbcodeExtractedQuote[];
}

type Token =
  | { kind: "text"; text: string }
  | {
      kind: "open";
      raw: string;
      tag: string;
      param?: string;
      attrs: Record<string, string>;
    }
  | { kind: "close"; raw: string; tag: string };

type AstNode =
  | { kind: "text"; text: string }
  | {
      kind: "element";
      tag: string;
      param?: string;
      attrs: Record<string, string>;
      children: AstNode[];
    };

/**
 * Linear O(n) tokenizer for classic BBCode — zero backtracking regexes.
 * Parses `[tag]`, `[tag=val]`, `[tag="val" key="val2"]`, and `[/tag]`.
 */
function tokenizeBbcode(input: string): Token[] {
  const tokens: Token[] = [];
  const len = input.length;
  let pos = 0;
  let textStart = 0;

  function flushText(end: number): void {
    if (end > textStart) {
      tokens.push({ kind: "text", text: input.slice(textStart, end) });
    }
  }

  while (pos < len) {
    if (input[pos] !== "[") {
      pos += 1;
      continue;
    }
    const closeBracket = input.indexOf("]", pos + 1);
    if (closeBracket === -1 || closeBracket - pos > 512) {
      pos += 1;
      continue;
    }
    const inner = input.slice(pos + 1, closeBracket).trim();
    if (!inner || inner.includes("[") || inner.includes("\n")) {
      pos += 1;
      continue;
    }

    const raw = input.slice(pos, closeBracket + 1);

    // Closing tag `[/tag]`
    if (inner.startsWith("/")) {
      const tagName = inner.slice(1).trim().toLowerCase();
      if (/^[a-z*][a-z0-9_-]{0,20}$/.test(tagName)) {
        flushText(pos);
        tokens.push({ kind: "close", raw, tag: tagName });
        pos = closeBracket + 1;
        textStart = pos;
        continue;
      }
      pos += 1;
      continue;
    }

    // Opening tag: extract tag name
    let i = 0;
    while (i < inner.length && /[a-z0-9_*-]/i.test(inner[i]!)) {
      i += 1;
    }
    const tagName = inner.slice(0, i).toLowerCase();
    if (!tagName || !/^([a-z][a-z0-9_-]{0,20}|\*)$/.test(tagName)) {
      pos += 1;
      continue;
    }

    const rest = inner.slice(i).trim();
    let param: string | undefined;
    const attrs: Record<string, string> = {};

    if (rest.startsWith("=")) {
      // Parse `=value` (quoted or unquoted), optionally followed by `key="value"` attrs
      let r = 1;
      if (rest[r] === '"' || rest[r] === "'") {
        const quoteChar = rest[r]!;
        r += 1;
        const endQ = rest.indexOf(quoteChar, r);
        if (endQ !== -1) {
          param = rest.slice(r, endQ);
          r = endQ + 1;
        } else {
          param = rest.slice(r);
          r = rest.length;
        }
      } else {
        let endVal = r;
        while (endVal < rest.length && rest[endVal] !== " ") {
          endVal += 1;
        }
        param = rest.slice(r, endVal);
        r = endVal;
      }
      parseKeyValueAttrs(rest.slice(r), attrs);
    } else if (rest.length > 0) {
      parseKeyValueAttrs(rest, attrs);
    }

    flushText(pos);
    tokens.push({ kind: "open", raw, tag: tagName, param, attrs });
    pos = closeBracket + 1;
    textStart = pos;
  }

  flushText(len);
  return tokens;
}

function parseKeyValueAttrs(slice: string, out: Record<string, string>): void {
  let i = 0;
  const len = slice.length;
  while (i < len) {
    while (i < len && slice[i] === " ") i += 1;
    if (i >= len) break;
    const keyStart = i;
    while (i < len && /[a-z0-9_-]/i.test(slice[i]!)) i += 1;
    const key = slice.slice(keyStart, i).toLowerCase();
    if (!key || slice[i] !== "=") {
      while (i < len && slice[i] !== " ") i += 1;
      continue;
    }
    i += 1; // skip '='
    let val = "";
    if (slice[i] === '"' || slice[i] === "'") {
      const q = slice[i]!;
      i += 1;
      const endQ = slice.indexOf(q, i);
      if (endQ !== -1) {
        val = slice.slice(i, endQ);
        i = endQ + 1;
      } else {
        val = slice.slice(i);
        i = len;
      }
    } else {
      const valStart = i;
      while (i < len && slice[i] !== " ") i += 1;
      val = slice.slice(valStart, i);
    }
    out[key] = val;
  }
}

function replaceEmoticonShortcodes(
  escapedText: string,
  allowedEmoticonKeys?: ReadonlySet<string>,
): string {
  if (!allowedEmoticonKeys || allowedEmoticonKeys.size === 0) {
    return escapedText;
  }
  return escapedText.replace(/:([a-z0-9_]{2,32}):/g, (full, key: string) => {
    if (!allowedEmoticonKeys.has(key)) return full;
    return `<span class="forum-emoticon" data-emoticon-key="${key}" role="img" aria-label="${key}">:${key}:</span>`;
  });
}

function astPlainText(nodes: readonly AstNode[]): string {
  let out = "";
  for (const n of nodes) {
    if (n.kind === "text") out += n.text;
    else out += astPlainText(n.children);
  }
  return out;
}

/**
 * Deterministic recursive-descent BBCode parser & sanitizer.
 * - Bounded nesting depth (<= 6) and node count (<= 500).
 * - Unsupported/unsafe tags are NEVER executed and NEVER silently deleted — emitted as escaped literal text with diagnostics.
 * - Final HTML passes through `sanitizeForumHtml()` for single-choke-point security.
 */
export function bbcodeToSafeHtml(
  input: string,
  options: ForumHtmlSanitizeOptions = {},
): BbcodeToHtmlResult {
  const unsupportedSet = new Set<string>();
  const warnings: BbcodeParseDiagnostic[] = [];
  const quotes: BbcodeExtractedQuote[] = [];

  let source = (input ?? "").replace(/\r\n/g, "\n");
  if (source.length > BBCODE_MAX_INPUT_CHARS) {
    warnings.push({
      code: "BBCODE_INPUT_TRUNCATED",
      message: `BBCode input exceeded ${BBCODE_MAX_INPUT_CHARS} characters and was truncated.`,
    });
    source = source.slice(0, BBCODE_MAX_INPUT_CHARS);
  }

  const tokens = tokenizeBbcode(source);
  const rootChildren: AstNode[] = [];
  const stack: Array<{
    node: Extract<AstNode, { kind: "element" }>;
    rawOpen: string;
  }> = [];

  let nodeCount = 0;
  let inCodeTag = false;

  function appendNode(node: AstNode): void {
    nodeCount += 1;
    const parent = stack[stack.length - 1];
    if (parent) {
      parent.node.children.push(node);
    } else {
      rootChildren.push(node);
    }
  }

  for (const tok of tokens) {
    if (nodeCount >= BBCODE_MAX_NODES) {
      warnings.push({
        code: "BBCODE_NODE_LIMIT",
        message: `BBCode exceeded ${BBCODE_MAX_NODES} AST nodes; remaining tokens emitted as plain text.`,
      });
      if (tok.kind === "text") appendNode({ kind: "text", text: tok.text });
      else appendNode({ kind: "text", text: tok.raw });
      continue;
    }

    // Inside [code]...[/code], treat EVERYTHING as literal text until matching [/code]
    if (inCodeTag) {
      if (tok.kind === "close" && tok.tag === "code") {
        stack.pop();
        inCodeTag = false;
      } else {
        appendNode({ kind: "text", text: tok.kind === "text" ? tok.text : tok.raw });
      }
      continue;
    }

    if (tok.kind === "text") {
      appendNode({ kind: "text", text: tok.text });
      continue;
    }

    if (tok.kind === "open") {
      if (!SUPPORTED_BBCODE_TAGS.has(tok.tag)) {
        unsupportedSet.add(tok.tag);
        warnings.push({
          code: "BBCODE_UNSUPPORTED_TAG",
          tag: tok.tag,
          message: `Unsupported BBCode tag [${tok.tag}] was preserved as literal text.`,
        });
        appendNode({ kind: "text", text: tok.raw });
        continue;
      }

      // Special handling for [*] inside [list]
      if (tok.tag === "*") {
        const top = stack[stack.length - 1];
        if (top && top.node.tag === "*") {
          stack.pop();
        }
        const listParent = stack[stack.length - 1];
        if (!listParent || listParent.node.tag !== "list") {
          warnings.push({
            code: "BBCODE_ORPHAN_LIST_ITEM",
            tag: "*",
            message: "[*] used outside [list] was preserved as literal text.",
          });
          appendNode({ kind: "text", text: tok.raw });
          continue;
        }
      }

      if (stack.length >= BBCODE_MAX_DEPTH) {
        warnings.push({
          code: "BBCODE_MAX_DEPTH",
          tag: tok.tag,
          message: `Maximum BBCode nesting depth (${BBCODE_MAX_DEPTH}) exceeded for [${tok.tag}]; emitted as literal text.`,
        });
        appendNode({ kind: "text", text: tok.raw });
        continue;
      }

      const elem: Extract<AstNode, { kind: "element" }> = {
        kind: "element",
        tag: tok.tag,
        param: tok.param,
        attrs: tok.attrs,
        children: [],
      };
      appendNode(elem);
      stack.push({ node: elem, rawOpen: tok.raw });
      if (tok.tag === "code") {
        inCodeTag = true;
      }
      continue;
    }

    // Closing tag
    if (!SUPPORTED_BBCODE_TAGS.has(tok.tag)) {
      unsupportedSet.add(tok.tag);
      appendNode({ kind: "text", text: tok.raw });
      continue;
    }

    // Close implicit [*] if closing [/list]
    if (tok.tag === "list" && stack[stack.length - 1]?.node.tag === "*") {
      stack.pop();
    }

    // Find matching open tag on stack
    let matchIdx = -1;
    for (let s = stack.length - 1; s >= 0; s -= 1) {
      if (stack[s]!.node.tag === tok.tag) {
        matchIdx = s;
        break;
      }
    }

    if (matchIdx === -1) {
      warnings.push({
        code: "BBCODE_UNMATCHED_CLOSE",
        tag: tok.tag,
        message: `Unmatched closing tag [/${tok.tag}] was preserved as literal text.`,
      });
      appendNode({ kind: "text", text: tok.raw });
      continue;
    }

    // Unwind any unclosed inner tags cleanly
    while (stack.length - 1 > matchIdx) {
      const unclosed = stack.pop()!;
      warnings.push({
        code: "BBCODE_UNCLOSED_TAG",
        tag: unclosed.node.tag,
        message: `Unclosed [${unclosed.node.tag}] tag was auto-closed before [/${tok.tag}].`,
      });
    }
    stack.pop();
  }

  // Warn about any unclosed tags at EOF
  while (stack.length > 0) {
    const unclosed = stack.pop()!;
    if (unclosed.node.tag !== "*") {
      warnings.push({
        code: "BBCODE_UNCLOSED_TAG",
        tag: unclosed.node.tag,
        message: `Unclosed [${unclosed.node.tag}] tag was auto-closed at end of post.`,
      });
    }
  }

  let topLevelQuoteIdx = 0;

  function renderNodes(nodes: readonly AstNode[], quoteDepth: number): string {
    return nodes.map((n) => renderNode(n, quoteDepth)).join("");
  }

  function renderNode(node: AstNode, quoteDepth: number): string {
    if (node.kind === "text") {
      const escaped = escapeForumHtmlText(node.text);
      const withEmos = replaceEmoticonShortcodes(escaped, options.allowedEmoticonKeys);
      return withEmos.replace(/\n/g, "<br />");
    }

    switch (node.tag) {
      case "b":
        return `<strong>${renderNodes(node.children, quoteDepth)}</strong>`;
      case "i":
        return `<em>${renderNodes(node.children, quoteDepth)}</em>`;
      case "u":
        return `<u>${renderNodes(node.children, quoteDepth)}</u>`;
      case "s":
        return `<s>${renderNodes(node.children, quoteDepth)}</s>`;
      case "code": {
        const rawCode = astPlainText(node.children);
        const lang =
          node.param && SAFE_LANG_RE.test(node.param.trim()) ? node.param.trim().toLowerCase() : "";
        const langAttr = lang ? ` data-lang="${escapeForumHtmlAttr(lang)}"` : "";
        return `<pre class="forum-code-block"${langAttr}><code>${escapeForumHtmlText(rawCode)}</code></pre>`;
      }
      case "list": {
        const ordered = node.param === "1" || node.param === "a" || node.param === "A";
        const tag = ordered ? "ol" : "ul";
        const items = node.children
          .filter((c) => c.kind === "element" && c.tag === "*")
          .map((c) => renderNode(c, quoteDepth))
          .join("");
        if (!items) {
          return `<${tag}><li>${renderNodes(node.children, quoteDepth)}</li></${tag}>`;
        }
        return `<${tag}>${items}</${tag}>`;
      }
      case "*":
        return `<li>${renderNodes(node.children, quoteDepth)}</li>`;
      case "url": {
        const labelHtml = renderNodes(node.children, quoteDepth);
        const href = (node.param ?? astPlainText(node.children)).trim();
        if (!href) return labelHtml;
        return `<a href="${escapeForumHtmlAttr(href)}">${labelHtml || escapeForumHtmlText(href)}</a>`;
      }
      case "img": {
        const src = astPlainText(node.children).trim();
        if (!INTERNAL_MEDIA_PATH_RE.test(src)) {
          warnings.push({
            code: "BBCODE_EXTERNAL_IMAGE_REJECTED",
            tag: "img",
            message:
              "External [img] URLs are not permitted; only approved platform media paths (/v1/media/<id>/file) are allowed.",
          });
          return escapeForumHtmlText(`[img]${src}[/img]`);
        }
        return `<img src="${escapeForumHtmlAttr(src)}" alt="Forum attachment" />`;
      }
      case "quote": {
        const nextDepth = quoteDepth + 1;
        if (quoteDepth === 0 && topLevelQuoteIdx >= FORUM_MAX_QUOTES_PER_REPLY) {
          warnings.push({
            code: "BBCODE_QUOTE_COUNT_LIMIT",
            tag: "quote",
            message: `Maximum ${FORUM_MAX_QUOTES_PER_REPLY} quotes per reply exceeded; extra quote flattened.`,
          });
          return renderNodes(node.children, quoteDepth);
        }
        if (nextDepth > FORUM_MAX_QUOTE_DEPTH) {
          warnings.push({
            code: "BBCODE_QUOTE_DEPTH_LIMIT",
            tag: "quote",
            message: `Maximum quote nesting depth (${FORUM_MAX_QUOTE_DEPTH}) exceeded.`,
          });
          return renderNodes(node.children, quoteDepth);
        }

        const rawAuthor = (node.param ?? node.attrs["author"] ?? "").trim();
        const author = SAFE_USER_RE.test(rawAuthor) ? rawAuthor : null;
        const replyId =
          node.attrs["reply"] && UUID_RE.test(node.attrs["reply"].trim())
            ? node.attrs["reply"].trim().toLowerCase()
            : null;
        const topicId =
          node.attrs["topic"] && UUID_RE.test(node.attrs["topic"].trim())
            ? node.attrs["topic"].trim().toLowerCase()
            : null;
        const sourceType: "topic" | "reply" | null = replyId ? "reply" : topicId ? "topic" : null;
        const sourceId = replyId ?? topicId ?? null;

        const attrs: string[] = [];
        if (quoteDepth === 0) {
          const idx = topLevelQuoteIdx;
          topLevelQuoteIdx += 1;
          attrs.push(`data-quote-index="${idx}"`);
          quotes.push({
            quoteIndex: idx,
            authorUsername: author,
            sourceType,
            sourceId,
            excerptText: astPlainText(node.children).trim().slice(0, 1000),
            quoteDepth: nextDepth,
          });
        }
        if (author) attrs.push(`data-quote-author="${escapeForumHtmlAttr(author)}"`);
        if (sourceType) attrs.push(`data-quote-source-type="${sourceType}"`);
        if (sourceId) attrs.push(`data-quote-source-id="${sourceId}"`);

        const header = author
          ? `<p><strong>@${escapeForumHtmlText(author)} wrote:</strong></p>`
          : "";
        return `<blockquote ${attrs.join(" ")}>${header}${renderNodes(node.children, nextDepth)}</blockquote>`;
      }
      default:
        return renderNodes(node.children, quoteDepth);
    }
  }

  const rawRendered = renderNodes(rootChildren, 0);
  const wrappedHtml = rawRendered ? `<p>${rawRendered}</p>` : "";
  const sanitized = sanitizeForumHtml(wrappedHtml, options);

  return {
    sanitized,
    unsupportedTags: [...unsupportedSet].sort(),
    warnings,
    quotes,
  };
}

/**
 * Non-destructive HTML -> Classic BBCode converter for composer mode switching,
 * returning explicit compatibility warnings when rich-text structures (e.g. tables/headings)
 * have no direct BBCode tag.
 */
export function htmlToBbcode(inputHtml: string): {
  bbcode: string;
  compatibilityWarnings: string[];
} {
  const compatibilityWarnings = new Set<string>();
  const frag = parseFragment(inputHtml ?? "");

  function walk(node: DefaultTreeAdapterTypes.Node): string {
    if (node.nodeName === "#text" && "value" in node) {
      return (node as DefaultTreeAdapterTypes.TextNode).value;
    }
    if (!("tagName" in node)) return "";
    const el = node as DefaultTreeAdapterTypes.Element;
    const tag = el.tagName.toLowerCase();
    const children = (el.childNodes ?? []).map(walk).join("");

    switch (tag) {
      case "strong":
      case "b":
        return `[b]${children}[/b]`;
      case "em":
      case "i":
        return `[i]${children}[/i]`;
      case "u":
        return `[u]${children}[/u]`;
      case "s":
      case "del":
        return `[s]${children}[/s]`;
      case "br":
        return "\n";
      case "hr":
        compatibilityWarnings.add("Horizontal rules were converted to a text divider.");
        return "\n---\n";
      case "p":
        return `${children}\n\n`;
      case "h2":
      case "h3":
      case "h4":
        compatibilityWarnings.add("Headings (H2-H4) were converted to bold lines in BBCode mode.");
        return `[b]${children}[/b]\n\n`;
      case "blockquote": {
        const author = el.attrs.find((a) => a.name === "data-quote-author")?.value;
        const srcType = el.attrs.find((a) => a.name === "data-quote-source-type")?.value;
        const srcId = el.attrs.find((a) => a.name === "data-quote-source-id")?.value;
        if (author && srcType && srcId) {
          return `[quote="${author}" ${srcType}="${srcId}"]${children.trim()}[/quote]\n\n`;
        }
        if (author) {
          return `[quote="${author}"]${children.trim()}[/quote]\n\n`;
        }
        return `[quote]${children.trim()}[/quote]\n\n`;
      }
      case "pre": {
        const lang = el.attrs.find((a) => a.name === "data-lang")?.value;
        return lang ? `[code=${lang}]${children}[/code]\n\n` : `[code]${children}[/code]\n\n`;
      }
      case "code":
        return children;
      case "ul":
        return `[list]\n${children}[/list]\n\n`;
      case "ol":
        return `[list=1]\n${children}[/list]\n\n`;
      case "li":
        return `[*]${children.trim()}\n`;
      case "a": {
        const href = el.attrs.find((a) => a.name === "href")?.value ?? "";
        return href ? `[url=${href}]${children || href}[/url]` : children;
      }
      case "img": {
        const src = el.attrs.find((a) => a.name === "src")?.value ?? "";
        return src ? `[img]${src}[/img]` : "";
      }
      case "span": {
        const emo = el.attrs.find((a) => a.name === "data-emoticon-key")?.value;
        return emo ? `:${emo}:` : children;
      }
      case "table":
      case "thead":
      case "tbody":
        compatibilityWarnings.add("Rich-text tables were flattened to text rows in BBCode mode.");
        return `${children}\n`;
      case "tr":
        return `${children}\n`;
      case "th":
      case "td":
        return `${children.trim()} | `;
      default:
        return children;
    }
  }

  const bbcode = (frag.childNodes ?? [])
    .map(walk)
    .join("")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return {
    bbcode,
    compatibilityWarnings: [...compatibilityWarnings],
  };
}
