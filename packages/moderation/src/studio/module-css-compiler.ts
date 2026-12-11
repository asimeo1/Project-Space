import * as csstree from "css-tree";
import {
  CURATED_STUDIO_FONTS,
  MODULE_PART_KEYS,
  PROFILE_MODULE_REGISTRY,
  PROFILE_MODULE_SCHEMA_VERSION,
  type AnchoredProfileDecoration,
  type BoundedAnimationPreset,
  type BoundedPartStyle,
  type CuratedStudioFontId,
  type DecorationEdgeAnchor,
  type ModulePartKey,
  type PersonalNavigationConfig,
  type PersonalSubpageDefinition,
  type ProfileLayoutDocumentV2,
  type ProfileLayoutRow,
  type ProfileLayoutRowKind,
  type ProfileModuleInstance,
  type ProfileModuleType,
  type SanitizerDiagnostic,
} from "@retro-social/shared";
import { decodeCssEscapes, SAFE_HEX_COLOR_RE } from "./security-policy.js";

/** Hard resource & parser complexity caps against ReDoS / CSS bomb payloads. */
export const MAX_MODULE_CSS_BYTES = 65_536;
export const MAX_MODULE_CSS_RULES = 250;
export const MAX_SELECTORS_PER_RULE = 8;
export const MAX_DECLARATIONS_PER_RULE = 40;

const SAFE_GRADIENT_RE =
  /^(?:linear|radial)-gradient\(\s*(?:[0-9]{1,3}deg|to\s+(?:top|bottom|left|right)(?:\s+(?:top|bottom|left|right))?|circle(?:\s+at\s+[a-z0-9%\s]+)?|ellipse(?:\s+at\s+[a-z0-9%\s]+)?)?(?:\s*,\s*(?:#[0-9a-fA-F]{3,6}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\))(?:\s+\d{1,3}%)?){2,8}\s*\)$/i;

const SAFE_RGBA_RE =
  /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$/;
const SAFE_SHADOW_RE =
  /^-?\d{1,2}px\s+-?\d{1,2}px\s+\d{1,2}px(?:\s+-?\d{1,2}px)?\s+(?:#[0-9a-fA-F]{3,6}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\))$/;
const SAFE_BORDER_STYLES = new Set([
  "solid",
  "dashed",
  "dotted",
  "double",
  "ridge",
  "groove",
  "none",
]);
const ALLOWED_ANIMATIONS = new Set<BoundedAnimationPreset>([
  "none",
  "ps-anim-float",
  "ps-anim-twinkle",
  "ps-anim-pulse-soft",
]);
const PART_KEY_SET = new Set<string>(MODULE_PART_KEYS);

/** Disallowed CSS functions & external/tracking vectors — checked AFTER escape decoding. */
const BLOCKED_VALUE_TOKENS = [
  "url(",
  "image(",
  "image-set(",
  "cross-fade(",
  "element(",
  "expression(",
  "var(",
  "calc(",
  "env(",
  "attr(",
  "counter(",
  "counters(",
  "javascript:",
  "vbscript:",
  "data:",
  "http:",
  "https:",
  "//",
  "@import",
  "@charset",
  "-moz-binding",
  "behavior:",
];

const PROTECTED_HOST_SELECTOR_TOKENS = [
  "retro-header",
  "retro-nav",
  "retro-footer",
  "retro-topbar",
  "protected-host-panel",
  "host-layout-control",
  "toggle-standard-profile",
  "contact-panel",
  "report-user",
  "block-user",
];

const FONT_NAME_TO_ID = new Map<string, CuratedStudioFontId>();
for (const f of CURATED_STUDIO_FONTS) {
  FONT_NAME_TO_ID.set(f.id.toLowerCase(), f.id);
  FONT_NAME_TO_ID.set(f.label.toLowerCase(), f.id);
  const firstToken = f.cssStack.split(",")[0]?.replace(/["']/g, "").trim().toLowerCase();
  if (firstToken) FONT_NAME_TO_ID.set(firstToken, f.id);
}

/**
 * Canonical module selector pattern:
 * - `[data-ps-module="<instanceId>"]`
 * - `[data-ps-module="<instanceId>"] .ps-part-<part>`
 * - optional `:hover` pseudo-state for bounded hover properties
 */
const CANONICAL_SELECTOR_RE =
  /^\[data-ps-module=["']?([a-zA-Z0-9_-]{1,64})["']?\](?:\s+\.ps-part-([a-z0-9_-]{1,32}))?(?::(hover))?$/;

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const SAFE_PAGE_SLUG_RE = /^[a-z0-9][a-z0-9-]{0,31}$/;
const SAFE_LOCALE_RE = /^[a-z]{2}(?:-[A-Z]{2})?$/;
const SAFE_INTERNAL_ASSET_URL_RE =
  /^\/(?:api\/v1\/(?:media|assets|studio\/assets)\/[a-zA-Z0-9_./-]+|assets\/[a-zA-Z0-9_./-]+)$/;

const MODULE_DEF_BY_TYPE = new Map(PROFILE_MODULE_REGISTRY.map((def) => [def.type, def]));

const VALID_ROW_KINDS = new Set<ProfileLayoutRowKind>([
  "full_width",
  "two_column_classic",
  "two_column_wide_right",
  "two_column_equal",
  "three_column",
  "nested_group",
]);

const VALID_EDGE_ANCHORS = new Set<DecorationEdgeAnchor>([
  "top_left",
  "top_center",
  "top_right",
  "bottom_left",
  "bottom_center",
  "bottom_right",
  "header_left",
  "header_right",
  "divider_center",
  "card_corner",
]);

export interface ModuleCssCompileResult {
  /** Strictly validated, bounded style tokens per module instance & part — ZERO raw CSS */
  compiledStylesByInstance: Record<string, Partial<Record<ModulePartKey, BoundedPartStyle>>>;
  /** Rules targeting unsupported/sandbox-only selectors preserved separately for sandbox="" */
  sandboxFallbackRules: string[];
  diagnostics: SanitizerDiagnostic[];
  syncedRuleCount: number;
  rejectedDeclarationCount: number;
}

function clampNum(n: unknown, min: number, max: number, fallback: number): number {
  if (typeof n !== "number" || !Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function clampPx(raw: string, min: number, max: number): number | null {
  const m = raw.trim().match(/^(\d{1,3}(?:\.\d+)?)px$/i);
  if (!m) return null;
  const n = Math.round(Number.parseFloat(m[1]!));
  if (!Number.isFinite(n)) return null;
  return Math.max(min, Math.min(max, n));
}

function parseColor(raw: string): string | null {
  const v = raw.trim();
  if (SAFE_HEX_COLOR_RE.test(v)) return v;
  if (SAFE_RGBA_RE.test(v)) {
    const nums = v.match(/\d{1,3}/g);
    if (!nums || nums.length < 3) return null;
    for (let i = 0; i < 3; i++) {
      if (Number.parseInt(nums[i]!, 10) > 255) return null;
    }
    return v;
  }
  return null;
}

function parseFontFamily(raw: string): CuratedStudioFontId | null {
  const primary = raw.split(",")[0]?.replace(/["']/g, "").trim().toLowerCase();
  if (!primary) return null;
  return FONT_NAME_TO_ID.get(primary) ?? null;
}

function hasControlChars(input: string, allowTabsAndNewlines: boolean): boolean {
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code >= 0x20) continue;
    if (allowTabsAndNewlines && (code === 0x09 || code === 0x0a || code === 0x0d)) {
      continue;
    }
    return true;
  }
  return false;
}

function stripWhitespaceAndControl(input: string): string {
  let out = "";
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code <= 0x20) continue;
    out += input[i];
  }
  return out;
}

function hasBlockedCssValueToken(decodedValue: string): string | null {
  // Collapse whitespace/comments so `u r l(` or `java\nscript:` cannot slip through
  const normalized = decodedValue.replace(/\/\*[\s\S]*?\*\//g, "").toLowerCase();
  const compact = stripWhitespaceAndControl(normalized);
  for (const token of BLOCKED_VALUE_TOKENS) {
    if (normalized.includes(token) || compact.includes(token)) {
      return token;
    }
  }
  return null;
}

function parseBoundedDeclaration(
  prop: string,
  rawVal: string,
  isHover: boolean,
  target: BoundedPartStyle,
): { applied: boolean; reason?: string } {
  // Reject raw backslash escape obfuscation or control characters in declaration values
  if (hasControlChars(rawVal, true)) {
    return { applied: false, reason: `Control characters blocked on "${prop}".` };
  }
  const value = decodeCssEscapes(rawVal)
    .replace(/!important/gi, "")
    .trim();
  const lowerVal = value.toLowerCase();

  // Reject dangerous vectors & nested functions unconditionally before property inspection
  const blockedToken = hasBlockedCssValueToken(value);
  if (blockedToken) {
    return {
      applied: false,
      reason: `Unsafe or unsupported CSS construct "${blockedToken}" blocked on "${prop}".`,
    };
  }
  if (rawVal.includes("\\")) {
    return {
      applied: false,
      reason: `Escaped characters are not allowed in declaration values on "${prop}".`,
    };
  }

  if (isHover) {
    if (prop === "background-color" || prop === "background") {
      const c = parseColor(value);
      if (c) {
        target.hoverBackgroundColor = c;
        return { applied: true };
      }
      return { applied: false, reason: "Hover background must be a valid hex or rgb/rgba color." };
    }
    if (prop === "border-color") {
      const c = parseColor(value);
      if (c) {
        target.hoverBorderColor = c;
        return { applied: true };
      }
      return {
        applied: false,
        reason: "Hover border-color must be a valid hex or rgb/rgba color.",
      };
    }
    if (prop === "transform") {
      if (lowerVal === "none") {
        target.hoverTransform = "none";
        return { applied: true };
      }
      if (/^translatey\(\s*-?[0-4]px\s*\)$/i.test(lowerVal)) {
        target.hoverTransform = "lift";
        return { applied: true };
      }
      if (/^scale\(\s*1(?:\.0[1-4])?\s*\)$/i.test(lowerVal)) {
        target.hoverTransform = "scale";
        return { applied: true };
      }
      return {
        applied: false,
        reason:
          "Hover transform supports only none, bounded translateY(-4px..4px), or bounded scale(1.01..1.04).",
      };
    }
    return { applied: false, reason: `Property "${prop}" is not supported on :hover.` };
  }

  switch (prop) {
    case "background-color": {
      const c = parseColor(value);
      if (!c) return { applied: false, reason: "Invalid hex/rgba background-color." };
      target.backgroundColor = c;
      return { applied: true };
    }
    case "background":
    case "background-image": {
      const c = parseColor(value);
      if (c) {
        target.backgroundColor = c;
        return { applied: true };
      }
      if (SAFE_GRADIENT_RE.test(value)) {
        target.backgroundGradient = value;
        return { applied: true };
      }
      return {
        applied: false,
        reason:
          "Background supports only solid hex/rgba colors or safe linear/radial gradients (no url() or nested functions).",
      };
    }
    case "color": {
      const c = parseColor(value);
      if (!c) return { applied: false, reason: "Invalid color value." };
      target.color = c;
      return { applied: true };
    }
    case "accent-color":
    case "--ps-accent": {
      const c = parseColor(value);
      if (!c) return { applied: false, reason: "Invalid accent color value." };
      target.accentColor = c;
      return { applied: true };
    }
    case "--ps-link-color": {
      const c = parseColor(value);
      if (!c) return { applied: false, reason: "Invalid link color value." };
      target.linkColor = c;
      return { applied: true };
    }
    case "border-color": {
      const c = parseColor(value);
      if (!c) return { applied: false, reason: "Invalid border-color value." };
      target.borderColor = c;
      return { applied: true };
    }
    case "border-style": {
      if (!SAFE_BORDER_STYLES.has(lowerVal)) {
        return { applied: false, reason: `Unsupported border-style "${value}".` };
      }
      target.borderStyle = lowerVal as BoundedPartStyle["borderStyle"];
      return { applied: true };
    }
    case "border-width": {
      const px = clampPx(value, 0, 6);
      if (px === null) return { applied: false, reason: "border-width must be in px (0..6px)." };
      target.borderWidthPx = px;
      return { applied: true };
    }
    case "border": {
      // Split carefully keeping rgba(...) tokens intact
      const parts = value.match(/rgba?\([^)]+\)|\S+/g) ?? [];
      if (parts.length === 0 || parts.length > 3) {
        return { applied: false, reason: "border shorthand expects width, style, and/or color." };
      }
      let matched = false;
      for (const token of parts) {
        const px = clampPx(token, 0, 6);
        if (px !== null) {
          target.borderWidthPx = px;
          matched = true;
        } else if (SAFE_BORDER_STYLES.has(token.toLowerCase())) {
          target.borderStyle = token.toLowerCase() as BoundedPartStyle["borderStyle"];
          matched = true;
        } else {
          const c = parseColor(token);
          if (c) {
            target.borderColor = c;
            matched = true;
          } else {
            return { applied: false, reason: `Invalid border token "${token}".` };
          }
        }
      }
      return matched
        ? { applied: true }
        : { applied: false, reason: "Could not parse bounded border shorthand." };
    }
    case "border-radius": {
      const px = clampPx(value, 0, 20);
      if (px === null) return { applied: false, reason: "border-radius must be in px (0..20px)." };
      target.borderRadiusPx = px;
      return { applied: true };
    }
    case "padding": {
      const px = clampPx(value, 0, 36);
      if (px === null) return { applied: false, reason: "padding must be in px (0..36px)." };
      target.paddingPx = px;
      return { applied: true };
    }
    case "gap": {
      const px = clampPx(value, 0, 32);
      if (px === null) return { applied: false, reason: "gap must be in px (0..32px)." };
      target.gapPx = px;
      return { applied: true };
    }
    case "font-family": {
      const fontId = parseFontFamily(value);
      if (!fontId) {
        return {
          applied: false,
          reason: `Font "${value}" is not in the curated Project Space Studio font library.`,
        };
      }
      target.fontFamily = fontId;
      return { applied: true };
    }
    case "font-size": {
      const px = clampPx(value, 11, 24);
      if (px === null) return { applied: false, reason: "font-size must be in px (11..24px)." };
      target.fontSizePx = px;
      return { applied: true };
    }
    case "box-shadow": {
      if (lowerVal === "none") {
        target.boxShadow = "none";
        return { applied: true };
      }
      if (!SAFE_SHADOW_RE.test(value)) {
        return {
          applied: false,
          reason: "box-shadow must be a bounded single-layer pixel shadow.",
        };
      }
      target.boxShadow = value;
      return { applied: true };
    }
    case "opacity": {
      const n = Number.parseFloat(value);
      if (!Number.isFinite(n) || n < 0.2 || n > 1) {
        return {
          applied: false,
          reason: "opacity must be between 0.2 and 1.0 (anti-concealment).",
        };
      }
      target.opacity = Math.round(n * 100) / 100;
      return { applied: true };
    }
    case "animation-name": {
      if (!ALLOWED_ANIMATIONS.has(lowerVal as BoundedAnimationPreset)) {
        return {
          applied: false,
          reason: `Only curated reduced-motion-safe animations are permitted (${[...ALLOWED_ANIMATIONS].join(", ")}).`,
        };
      }
      target.animationPreset = lowerVal as BoundedAnimationPreset;
      return { applied: true };
    }
    default:
      return {
        applied: false,
        reason: `Property "${prop}" is not allowed on host-rendered profile modules (keeps host chrome, overlays & safety boundaries protected).`,
      };
  }
}

/**
 * Parses user-authored CSS via `css-tree` AST (with `positions: true`) and compiles ONLY
 * canonical per-module selectors (`[data-ps-module="<id>"]` + optional `.ps-part-<part>` + optional `:hover`)
 * with strictly bounded properties into typed JSON tokens.
 *
 * Security invariants:
 * - Never outputs raw CSS for host injection.
 * - Enforces byte size, rule count, selector count, and declaration count caps.
 * - Rejects escaped selectors (`\`), `@import` / at-rules, `position: fixed`, `z-index`,
 *   `pointer-events`, `clip-path`, `display: none`, `visibility: hidden`, host chrome selectors,
 *   external `url(...)`, nested `calc()`/`var()`/`image-set()`, and `expression(...)`.
 * - Reports line-level & column-level diagnostics for every blocked or malformed construct.
 */
export function compileCanonicalModuleCss(
  rawCss: string,
  validInstanceIds?: ReadonlySet<string>,
): ModuleCssCompileResult {
  const compiledStylesByInstance: Record<
    string,
    Partial<Record<ModulePartKey, BoundedPartStyle>>
  > = {};
  const sandboxFallbackRules: string[] = [];
  const diagnostics: SanitizerDiagnostic[] = [];
  let syncedRuleCount = 0;
  let rejectedDeclarationCount = 0;

  if (!rawCss || !rawCss.trim()) {
    return {
      compiledStylesByInstance,
      sandboxFallbackRules,
      diagnostics,
      syncedRuleCount,
      rejectedDeclarationCount,
    };
  }

  if (Buffer.byteLength(rawCss, "utf8") > MAX_MODULE_CSS_BYTES) {
    diagnostics.push({
      severity: "error",
      code: "CSS_SIZE_LIMIT_EXCEEDED",
      message: `Custom CSS exceeds the maximum allowed size of ${MAX_MODULE_CSS_BYTES} bytes.`,
      source: "budget",
      line: 1,
      column: 1,
    });
    return {
      compiledStylesByInstance,
      sandboxFallbackRules,
      diagnostics,
      syncedRuleCount,
      rejectedDeclarationCount: 1,
    };
  }

  let ast: csstree.CssNode;
  try {
    ast = csstree.parse(rawCss, {
      positions: true,
      parseCustomProperty: true,
      onParseError(err) {
        diagnostics.push({
          severity: "warning",
          code: "CSS_PARSE_WARNING",
          message: err.formattedMessage || err.message,
          source: "css",
          line: err.line,
          column: err.column,
        });
      },
    });
  } catch (err) {
    diagnostics.push({
      severity: "error",
      code: "CSS_PARSE_ERROR",
      message: err instanceof Error ? err.message : "Failed to parse CSS.",
      source: "css",
      line: 1,
      column: 1,
    });
    return {
      compiledStylesByInstance,
      sandboxFallbackRules,
      diagnostics,
      syncedRuleCount,
      rejectedDeclarationCount: 1,
    };
  }

  if (ast.type !== "StyleSheet") {
    return {
      compiledStylesByInstance,
      sandboxFallbackRules,
      diagnostics,
      syncedRuleCount,
      rejectedDeclarationCount,
    };
  }

  let processedRules = 0;
  for (const node of ast.children) {
    const locLine = node.loc?.start.line;
    const locCol = node.loc?.start.column;

    if (node.type === "Atrule") {
      rejectedDeclarationCount += 1;
      diagnostics.push({
        severity: "warning",
        code: "CSS_ATRULE_BLOCKED_ON_HOST",
        message: `@${node.name} rules are not allowed on host-rendered modules.`,
        source: "css",
        line: locLine,
        column: locCol,
        snippet: `@${node.name}`,
      });
      continue;
    }
    if (node.type !== "Rule") continue;

    processedRules += 1;
    if (processedRules > MAX_MODULE_CSS_RULES) {
      rejectedDeclarationCount += 1;
      diagnostics.push({
        severity: "error",
        code: "CSS_RULE_LIMIT_EXCEEDED",
        message: `Maximum rule count (${MAX_MODULE_CSS_RULES}) exceeded; remaining rules were ignored.`,
        source: "budget",
        line: locLine,
        column: locCol,
      });
      break;
    }

    const selectorText = csstree.generate(node.prelude).trim();
    const selectors = selectorText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    if (selectors.length > MAX_SELECTORS_PER_RULE) {
      rejectedDeclarationCount += 1;
      diagnostics.push({
        severity: "warning",
        code: "CSS_SELECTOR_COUNT_EXCEEDED",
        message: `Selector list exceeds limit of ${MAX_SELECTORS_PER_RULE} selectors per rule.`,
        source: "budget",
        line: locLine,
        column: locCol,
      });
    }

    for (const sel of selectors.slice(0, MAX_SELECTORS_PER_RULE)) {
      const decodedSel = decodeCssEscapes(sel);
      const lowerDecodedSel = decodedSel.toLowerCase();

      // Reject backslash escape smuggling in selectors unconditionally
      if (sel.includes("\\") || hasControlChars(sel, false)) {
        rejectedDeclarationCount += 1;
        diagnostics.push({
          severity: "error",
          code: "ESCAPED_SELECTOR_BLOCKED",
          message: `Selector "${sel}" contains CSS escape sequences or control characters and was blocked.`,
          source: "css",
          line: locLine,
          column: locCol,
          snippet: sel,
        });
        continue;
      }

      if (PROTECTED_HOST_SELECTOR_TOKENS.some((tok) => lowerDecodedSel.includes(tok))) {
        rejectedDeclarationCount += 1;
        diagnostics.push({
          severity: "error",
          code: "HOST_CHROME_SELECTOR_BLOCKED",
          message: `Selector "${sel}" targets protected Project Space navigation or safety controls and was blocked.`,
          source: "css",
          line: locLine,
          column: locCol,
          snippet: sel,
        });
        continue;
      }

      const match = sel.match(CANONICAL_SELECTOR_RE);
      if (!match) {
        sandboxFallbackRules.push(`${sel} { ${csstree.generate(node.block).slice(1, -1).trim()} }`);
        diagnostics.push({
          severity: "info",
          code: "SANDBOX_ONLY_SELECTOR",
          message: `Selector "${sel}" does not match a canonical module selector and applies only inside the sandbox="" custom HTML canvas.`,
          source: "css",
          line: locLine,
          column: locCol,
          snippet: sel,
        });
        continue;
      }

      const instanceId = match[1]!;
      const partRaw = match[2] ?? "root";
      const isHover = match[3] === "hover";

      if (validInstanceIds && !validInstanceIds.has(instanceId)) {
        diagnostics.push({
          severity: "warning",
          code: "UNKNOWN_MODULE_INSTANCE",
          message: `Module instance "${instanceId}" does not exist in this layout.`,
          source: "css",
          line: locLine,
          column: locCol,
          snippet: sel,
        });
        continue;
      }

      if (!PART_KEY_SET.has(partRaw)) {
        diagnostics.push({
          severity: "warning",
          code: "UNKNOWN_MODULE_PART",
          message: `Part ".ps-part-${partRaw}" is not a supported component part.`,
          source: "css",
          line: locLine,
          column: locCol,
          snippet: sel,
        });
        continue;
      }
      const partKey = partRaw as ModulePartKey;

      compiledStylesByInstance[instanceId] ??= {};
      compiledStylesByInstance[instanceId]![partKey] ??= {};
      const targetStyle = compiledStylesByInstance[instanceId]![partKey]!;

      let ruleApplied = false;
      let declCount = 0;
      for (const decl of node.block.children) {
        if (decl.type !== "Declaration") {
          rejectedDeclarationCount += 1;
          diagnostics.push({
            severity: "warning",
            code: "MALFORMED_DECLARATION",
            message: "Malformed or non-declaration token inside rule block was ignored.",
            source: "css",
            line: decl.loc?.start.line ?? locLine,
            column: decl.loc?.start.column ?? locCol,
          });
          continue;
        }
        declCount += 1;
        if (declCount > MAX_DECLARATIONS_PER_RULE) {
          rejectedDeclarationCount += 1;
          diagnostics.push({
            severity: "warning",
            code: "DECLARATION_LIMIT_EXCEEDED",
            message: `Rule exceeds maximum ${MAX_DECLARATIONS_PER_RULE} declarations; remaining declarations were ignored.`,
            source: "budget",
            line: decl.loc?.start.line ?? locLine,
            column: decl.loc?.start.column ?? locCol,
          });
          break;
        }
        const prop = decl.property.toLowerCase();
        const val = csstree.generate(decl.value).trim();
        const res = parseBoundedDeclaration(prop, val, isHover, targetStyle);
        if (res.applied) {
          ruleApplied = true;
        } else {
          rejectedDeclarationCount += 1;
          diagnostics.push({
            severity: "warning",
            code: "DECLARATION_BLOCKED",
            message: res.reason ?? `Declaration "${prop}: ${val}" was ignored.`,
            source: "css",
            line: decl.loc?.start.line ?? locLine,
            column: decl.loc?.start.column ?? locCol,
            snippet: `${prop}: ${val}`,
          });
        }
      }
      if (ruleApplied) syncedRuleCount += 1;
    }
  }

  return {
    compiledStylesByInstance,
    sandboxFallbackRules,
    diagnostics,
    syncedRuleCount,
    rejectedDeclarationCount,
  };
}

/**
 * Sanitizes a `BoundedPartStyle` object from untrusted client JSON using the EXACT same
 * bounded rules as the canonical CSS compiler.
 */
export function sanitizeBoundedPartStyle(raw: unknown): BoundedPartStyle {
  if (!raw || typeof raw !== "object") return {};
  const input = raw as Record<string, unknown>;
  const out: BoundedPartStyle = {};

  const checkColor = (v: unknown) => (typeof v === "string" ? parseColor(v) : null);
  const bg = checkColor(input.backgroundColor);
  if (bg) out.backgroundColor = bg;
  if (
    typeof input.backgroundGradient === "string" &&
    !hasBlockedCssValueToken(input.backgroundGradient) &&
    SAFE_GRADIENT_RE.test(input.backgroundGradient.trim())
  ) {
    out.backgroundGradient = input.backgroundGradient.trim();
  }
  const color = checkColor(input.color);
  if (color) out.color = color;
  const accent = checkColor(input.accentColor);
  if (accent) out.accentColor = accent;
  const link = checkColor(input.linkColor);
  if (link) out.linkColor = link;
  const bc = checkColor(input.borderColor);
  if (bc) out.borderColor = bc;
  if (typeof input.borderStyle === "string" && SAFE_BORDER_STYLES.has(input.borderStyle)) {
    out.borderStyle = input.borderStyle as BoundedPartStyle["borderStyle"];
  }
  if (typeof input.borderWidthPx === "number" && Number.isFinite(input.borderWidthPx)) {
    out.borderWidthPx = Math.round(clampNum(input.borderWidthPx, 0, 6, 1));
  }
  if (typeof input.borderRadiusPx === "number" && Number.isFinite(input.borderRadiusPx)) {
    out.borderRadiusPx = Math.round(clampNum(input.borderRadiusPx, 0, 20, 0));
  }
  if (typeof input.paddingPx === "number" && Number.isFinite(input.paddingPx)) {
    out.paddingPx = Math.round(clampNum(input.paddingPx, 0, 36, 10));
  }
  if (typeof input.gapPx === "number" && Number.isFinite(input.gapPx)) {
    out.gapPx = Math.round(clampNum(input.gapPx, 0, 32, 10));
  }
  if (typeof input.fontFamily === "string") {
    const f = parseFontFamily(input.fontFamily);
    if (f) out.fontFamily = f;
  }
  if (typeof input.fontSizePx === "number" && Number.isFinite(input.fontSizePx)) {
    out.fontSizePx = Math.round(clampNum(input.fontSizePx, 11, 24, 13));
  }
  if (typeof input.boxShadow === "string") {
    const trimmed = input.boxShadow.trim();
    if (trimmed.toLowerCase() === "none") out.boxShadow = "none";
    else if (!hasBlockedCssValueToken(trimmed) && SAFE_SHADOW_RE.test(trimmed)) {
      out.boxShadow = trimmed;
    }
  }
  if (typeof input.opacity === "number" && Number.isFinite(input.opacity)) {
    out.opacity = Math.round(clampNum(input.opacity, 0.2, 1, 1) * 100) / 100;
  }
  if (
    typeof input.animationPreset === "string" &&
    ALLOWED_ANIMATIONS.has(input.animationPreset as BoundedAnimationPreset)
  ) {
    out.animationPreset = input.animationPreset as BoundedAnimationPreset;
  }
  const hbg = checkColor(input.hoverBackgroundColor);
  if (hbg) out.hoverBackgroundColor = hbg;
  const hbc = checkColor(input.hoverBorderColor);
  if (hbc) out.hoverBorderColor = hbc;
  if (
    input.hoverTransform === "none" ||
    input.hoverTransform === "lift" ||
    input.hoverTransform === "scale"
  ) {
    out.hoverTransform = input.hoverTransform;
  }

  return out;
}

/**
 * Generates clean canonical per-instance CSS from a `ProfileLayoutDocumentV2`
 * so Visual Studio edits stay 1:1 synchronized with the CodeMirror CSS editor.
 */
export function generateCanonicalModuleCss(doc: ProfileLayoutDocumentV2): string {
  const blocks: string[] = [];

  for (const mod of doc.modules) {
    for (const partKey of MODULE_PART_KEYS) {
      const style = mod.styles[partKey];
      if (!style) continue;
      const selector =
        partKey === "root"
          ? `[data-ps-module="${mod.instanceId}"]`
          : `[data-ps-module="${mod.instanceId}"] .ps-part-${partKey}`;

      const decls: string[] = [];
      if (style.backgroundColor) decls.push(`  background-color: ${style.backgroundColor};`);
      if (style.backgroundGradient) decls.push(`  background-image: ${style.backgroundGradient};`);
      if (style.color) decls.push(`  color: ${style.color};`);
      if (style.accentColor) decls.push(`  accent-color: ${style.accentColor};`);
      if (style.linkColor) decls.push(`  --ps-link-color: ${style.linkColor};`);
      if (style.borderColor) decls.push(`  border-color: ${style.borderColor};`);
      if (style.borderStyle) decls.push(`  border-style: ${style.borderStyle};`);
      if (typeof style.borderWidthPx === "number") {
        decls.push(`  border-width: ${style.borderWidthPx}px;`);
      }
      if (typeof style.borderRadiusPx === "number") {
        decls.push(`  border-radius: ${style.borderRadiusPx}px;`);
      }
      if (typeof style.paddingPx === "number") decls.push(`  padding: ${style.paddingPx}px;`);
      if (typeof style.gapPx === "number") decls.push(`  gap: ${style.gapPx}px;`);
      if (style.fontFamily) decls.push(`  font-family: "${style.fontFamily}";`);
      if (typeof style.fontSizePx === "number") decls.push(`  font-size: ${style.fontSizePx}px;`);
      if (style.boxShadow) decls.push(`  box-shadow: ${style.boxShadow};`);
      if (typeof style.opacity === "number") decls.push(`  opacity: ${style.opacity};`);
      if (style.animationPreset && style.animationPreset !== "none") {
        decls.push(`  animation-name: ${style.animationPreset};`);
      }

      if (decls.length > 0) {
        blocks.push(`${selector} {\n${decls.join("\n")}\n}`);
      }

      const hoverDecls: string[] = [];
      if (style.hoverBackgroundColor) {
        hoverDecls.push(`  background-color: ${style.hoverBackgroundColor};`);
      }
      if (style.hoverBorderColor) hoverDecls.push(`  border-color: ${style.hoverBorderColor};`);
      if (style.hoverTransform === "lift") hoverDecls.push(`  transform: translateY(-2px);`);
      else if (style.hoverTransform === "scale") hoverDecls.push(`  transform: scale(1.02);`);

      if (hoverDecls.length > 0) {
        blocks.push(`${selector}:hover {\n${hoverDecls.join("\n")}\n}`);
      }
    }
  }

  return blocks.join("\n\n");
}

function sanitizeSafeInternalUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.includes("..") || trimmed.includes("\\")) return null;
  return SAFE_INTERNAL_ASSET_URL_RE.test(trimmed) ? trimmed : null;
}

function sanitizePlainRecordConfig(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>).slice(0, 32)) {
    if (!/^[a-zA-Z0-9_-]{1,48}$/.test(k)) continue;
    if (typeof v === "string") {
      out[k] = v.slice(0, 4000);
    } else if (typeof v === "number" && Number.isFinite(v)) {
      out[k] = v;
    } else if (typeof v === "boolean") {
      out[k] = v;
    } else if (Array.isArray(v)) {
      out[k] = v
        .slice(0, 24)
        .filter((item) => typeof item === "string" || typeof item === "number")
        .map((item) => (typeof item === "string" ? item.slice(0, 200) : item));
    }
  }
  return out;
}

export interface ValidatedProfileLayoutV2Result {
  document: ProfileLayoutDocumentV2;
  compileResult: ModuleCssCompileResult;
  moderationText: string;
  referencedMediaIds: string[];
  referencedAssetSlugs: string[];
}

/**
 * Server-authoritative validator & compiler for `ProfileLayoutDocumentV2`.
 * Enforces page/row/module/decoration limits, safe color/gradient/URL values,
 * registry instance limits, canonical CSS compilation, and deterministic style sync.
 */
export function validateAndCompileProfileLayoutV2(
  rawInput: unknown,
): ValidatedProfileLayoutV2Result {
  const input = (
    rawInput && typeof rawInput === "object" ? rawInput : {}
  ) as Partial<ProfileLayoutDocumentV2>;
  const rawTheme = (input.theme ?? {}) as Partial<ProfileLayoutDocumentV2["theme"]>;

  const safePageBgUrl = sanitizeSafeInternalUrl(rawTheme.pageBackgroundImageUrl);
  const safePageBgGradient =
    typeof rawTheme.pageBackgroundGradient === "string" &&
    !hasBlockedCssValueToken(rawTheme.pageBackgroundGradient) &&
    SAFE_GRADIENT_RE.test(rawTheme.pageBackgroundGradient.trim())
      ? rawTheme.pageBackgroundGradient.trim()
      : null;

  const validBorderStyle =
    rawTheme.borderStyle === "dashed" ||
    rawTheme.borderStyle === "dotted" ||
    rawTheme.borderStyle === "double" ||
    rawTheme.borderStyle === "ridge" ||
    rawTheme.borderStyle === "groove"
      ? rawTheme.borderStyle
      : "solid";

  const theme: ProfileLayoutDocumentV2["theme"] = {
    paletteSlug:
      typeof rawTheme.paletteSlug === "string" && /^[a-z0-9_-]{1,64}$/i.test(rawTheme.paletteSlug)
        ? rawTheme.paletteSlug
        : null,
    pageBackgroundColor: parseColor(String(rawTheme.pageBackgroundColor ?? "")) ?? "#e8ecf2",
    pageBackgroundAssetSlug:
      typeof rawTheme.pageBackgroundAssetSlug === "string" &&
      /^[a-z0-9_-]{1,64}$/i.test(rawTheme.pageBackgroundAssetSlug)
        ? rawTheme.pageBackgroundAssetSlug
        : null,
    pageBackgroundMediaId:
      typeof rawTheme.pageBackgroundMediaId === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        rawTheme.pageBackgroundMediaId,
      )
        ? rawTheme.pageBackgroundMediaId
        : null,
    pageBackgroundImageUrl: safePageBgUrl,
    pageBackgroundGradient: safePageBgGradient,
    pageBackgroundRepeat:
      rawTheme.pageBackgroundRepeat === "no-repeat" ||
      rawTheme.pageBackgroundRepeat === "repeat-x" ||
      rawTheme.pageBackgroundRepeat === "repeat-y"
        ? rawTheme.pageBackgroundRepeat
        : "repeat",
    pageBackgroundSize:
      rawTheme.pageBackgroundSize === "cover" || rawTheme.pageBackgroundSize === "contain"
        ? rawTheme.pageBackgroundSize
        : "auto",
    pageBackgroundPatternScalePx: Math.round(
      clampNum(rawTheme.pageBackgroundPatternScalePx, 16, 128, 48),
    ),
    surfaceColor: parseColor(String(rawTheme.surfaceColor ?? "")) ?? "#ffffff",
    surfaceAltColor: parseColor(String(rawTheme.surfaceAltColor ?? "")) ?? "#f4f6f9",
    textColor: parseColor(String(rawTheme.textColor ?? "")) ?? "#1a1a1a",
    mutedTextColor: parseColor(String(rawTheme.mutedTextColor ?? "")) ?? "#525c6b",
    linkColor: parseColor(String(rawTheme.linkColor ?? "")) ?? "#003399",
    accentColor: parseColor(String(rawTheme.accentColor ?? "")) ?? "#003399",
    headerTextColor: parseColor(String(rawTheme.headerTextColor ?? "")) ?? "#ffffff",
    borderColor: parseColor(String(rawTheme.borderColor ?? "")) ?? "#8b9bb4",
    borderStyle: validBorderStyle,
    borderWidthPx: Math.round(clampNum(rawTheme.borderWidthPx, 1, 4, 1)),
    borderRadiusPx: Math.round(clampNum(rawTheme.borderRadiusPx, 0, 12, 0)),
    headingFont:
      (typeof rawTheme.headingFont === "string" && parseFontFamily(rawTheme.headingFont)) ||
      "verdana",
    bodyFont:
      (typeof rawTheme.bodyFont === "string" && parseFontFamily(rawTheme.bodyFont)) || "verdana",
    baseFontSizePx: Math.round(clampNum(rawTheme.baseFontSizePx, 12, 18, 13)),
    lineHeight: Math.round(clampNum(rawTheme.lineHeight, 1.2, 2.0, 1.45) * 100) / 100,
    layoutColumns:
      rawTheme.layoutColumns === "two_column_wide_right" ||
      rawTheme.layoutColumns === "single_column"
        ? rawTheme.layoutColumns
        : "two_column_classic",
    sectionGapPx: Math.round(clampNum(rawTheme.sectionGapPx, 8, 28, 12)),
    cardPaddingPx: Math.round(clampNum(rawTheme.cardPaddingPx, 8, 24, 10)),
    contentMaxWidthPx: Math.round(clampNum(rawTheme.contentMaxWidthPx, 680, 980, 960)),
    canvasMaxWidthPx: Math.round(clampNum(rawTheme.canvasMaxWidthPx, 760, 1360, 1080)),
    canvasGapPx: Math.round(clampNum(rawTheme.canvasGapPx, 8, 32, 14)),
    canvasPaddingPx: Math.round(clampNum(rawTheme.canvasPaddingPx, 0, 32, 0)),
  };

  const defaultLocale =
    typeof input.defaultLocale === "string" && SAFE_LOCALE_RE.test(input.defaultLocale)
      ? input.defaultLocale
      : "en";
  const supportedLocalesSet = new Set<string>([defaultLocale]);
  if (Array.isArray(input.supportedLocales)) {
    for (const loc of input.supportedLocales.slice(0, 6)) {
      if (typeof loc === "string" && SAFE_LOCALE_RE.test(loc)) supportedLocalesSet.add(loc);
    }
  }
  const supportedLocales = [...supportedLocalesSet];

  // Validate pages (max 8; ensure "home" always exists)
  const pages: PersonalSubpageDefinition[] = [];
  const seenPageIds = new Set<string>();
  const seenSlugs = new Set<string>();
  if (Array.isArray(input.pages)) {
    for (const p of input.pages.slice(0, 8)) {
      if (!p || typeof p !== "object") continue;
      const slug = typeof p.slug === "string" && SAFE_PAGE_SLUG_RE.test(p.slug) ? p.slug : null;
      const pageId = typeof p.pageId === "string" && SAFE_ID_RE.test(p.pageId) ? p.pageId : slug;
      if (!slug || !pageId || seenPageIds.has(pageId) || seenSlugs.has(slug)) continue;
      seenPageIds.add(pageId);
      seenSlugs.add(slug);
      const localizedLabels: Record<string, string> = {};
      if (p.localizedLabels && typeof p.localizedLabels === "object") {
        for (const [k, v] of Object.entries(p.localizedLabels).slice(0, 6)) {
          if (SAFE_LOCALE_RE.test(k) && typeof v === "string") {
            localizedLabels[k] = v.trim().slice(0, 40);
          }
        }
      }
      pages.push({
        pageId,
        slug,
        label:
          String(p.label ?? slug)
            .trim()
            .slice(0, 40) || slug,
        localizedLabels: Object.keys(localizedLabels).length > 0 ? localizedLabels : undefined,
        visible: p.visible !== false,
        order: pages.length,
      });
    }
  }
  if (!seenSlugs.has("home")) {
    pages.unshift({
      pageId: "home",
      slug: "home",
      label: "Home",
      visible: true,
      order: 0,
    });
    seenPageIds.add("home");
  }

  // Validate navigation
  const rawNav = (input.navigation ?? {}) as Partial<PersonalNavigationConfig>;
  const navigation: PersonalNavigationConfig = {
    enabled: rawNav.enabled !== false,
    styleVariant:
      rawNav.styleVariant === "pills" ||
      rawNav.styleVariant === "classic_bar" ||
      rawNav.styleVariant === "minimal_links"
        ? rawNav.styleVariant
        : "tabs",
    alignment:
      rawNav.alignment === "center" || rawNav.alignment === "right" ? rawNav.alignment : "left",
    backgroundColor: parseColor(String(rawNav.backgroundColor ?? "")) ?? undefined,
    textColor: parseColor(String(rawNav.textColor ?? "")) ?? undefined,
    activeBackgroundColor: parseColor(String(rawNav.activeBackgroundColor ?? "")) ?? undefined,
    activeTextColor: parseColor(String(rawNav.activeTextColor ?? "")) ?? undefined,
    borderColor: parseColor(String(rawNav.borderColor ?? "")) ?? undefined,
    borderRadiusPx:
      typeof rawNav.borderRadiusPx === "number"
        ? Math.round(clampNum(rawNav.borderRadiusPx, 0, 20, 0))
        : undefined,
  };

  // Validate layout rows (max 24)
  const layoutRows: ProfileLayoutRow[] = [];
  const validRowIds = new Set<string>();
  if (Array.isArray(input.layoutRows)) {
    for (const r of input.layoutRows.slice(0, 24)) {
      if (!r || typeof r !== "object") continue;
      if (typeof r.rowId !== "string" || !SAFE_ID_RE.test(r.rowId) || validRowIds.has(r.rowId)) {
        continue;
      }
      const pageId = typeof r.pageId === "string" && seenPageIds.has(r.pageId) ? r.pageId : "home";
      const kind: ProfileLayoutRowKind = VALID_ROW_KINDS.has(r.kind)
        ? r.kind
        : "two_column_classic";
      validRowIds.add(r.rowId);
      layoutRows.push({
        rowId: r.rowId,
        pageId,
        kind,
        order:
          typeof r.order === "number"
            ? Math.round(clampNum(r.order, 0, 100, layoutRows.length))
            : layoutRows.length,
        gapPx: typeof r.gapPx === "number" ? Math.round(clampNum(r.gapPx, 6, 32, 12)) : undefined,
        maxWidthPx:
          typeof r.maxWidthPx === "number"
            ? Math.round(clampNum(r.maxWidthPx, 480, 1360, 1080))
            : undefined,
      });
    }
  }
  if (layoutRows.length === 0) {
    layoutRows.push({
      rowId: "row-home-main",
      pageId: "home",
      kind: "two_column_classic",
      order: 0,
    });
    validRowIds.add("row-home-main");
  }

  // Validate module instances (max 48, honoring registry maxInstancesPerProfile & per page)
  const modules: ProfileModuleInstance[] = [];
  const seenInstanceIds = new Set<string>();
  const profileCountByType = new Map<ProfileModuleType, number>();
  const pageCountByType = new Map<string, number>();

  if (Array.isArray(input.modules)) {
    for (const m of input.modules.slice(0, 48)) {
      if (!m || typeof m !== "object") continue;
      const def = MODULE_DEF_BY_TYPE.get(m.type as ProfileModuleType);
      if (!def) continue;
      if (
        typeof m.instanceId !== "string" ||
        !SAFE_ID_RE.test(m.instanceId) ||
        seenInstanceIds.has(m.instanceId)
      ) {
        continue;
      }
      const pageId = typeof m.pageId === "string" && seenPageIds.has(m.pageId) ? m.pageId : "home";
      const rowId =
        typeof m.rowId === "string" && validRowIds.has(m.rowId)
          ? m.rowId
          : (layoutRows.find((r) => r.pageId === pageId)?.rowId ?? layoutRows[0]!.rowId);

      const pCount = profileCountByType.get(def.type) ?? 0;
      const pgKey = `${pageId}:${def.type}`;
      const pgCount = pageCountByType.get(pgKey) ?? 0;
      if (pCount >= def.maxInstancesPerProfile || pgCount >= def.maxInstancesPerPage) {
        continue;
      }
      profileCountByType.set(def.type, pCount + 1);
      pageCountByType.set(pgKey, pgCount + 1);
      seenInstanceIds.add(m.instanceId);

      const sanitizedStyles: Partial<Record<ModulePartKey, BoundedPartStyle>> = {};
      if (m.styles && typeof m.styles === "object") {
        for (const pk of MODULE_PART_KEYS) {
          const s = sanitizeBoundedPartStyle((m.styles as Record<string, unknown>)[pk]);
          if (Object.keys(s).length > 0) sanitizedStyles[pk] = s;
        }
      }

      const localizedTitles: Record<string, string> = {};
      if (m.localizedTitles && typeof m.localizedTitles === "object") {
        for (const [loc, val] of Object.entries(m.localizedTitles).slice(0, 6)) {
          if (SAFE_LOCALE_RE.test(loc) && typeof val === "string") {
            localizedTitles[loc] = val.trim().slice(0, 80);
          }
        }
      }

      modules.push({
        instanceId: m.instanceId,
        type: def.type,
        pageId,
        rowId,
        slotIndex: Math.round(clampNum(m.slotIndex, 0, 2, 0)),
        order: Math.round(clampNum(m.order, 0, 100, modules.length)),
        visible: m.visible !== false,
        widthSpan: m.widthSpan === "half" || m.widthSpan === "full" ? m.widthSpan : "auto",
        title: typeof m.title === "string" ? m.title.trim().slice(0, 80) : undefined,
        localizedTitles: Object.keys(localizedTitles).length > 0 ? localizedTitles : undefined,
        preset:
          typeof m.preset === "string" && /^[a-z0-9_-]{1,40}$/.test(m.preset)
            ? m.preset
            : def.defaultPreset,
        config: sanitizePlainRecordConfig(m.config),
        styles: sanitizedStyles,
        responsive: m.responsive
          ? {
              hideOnMobile: Boolean(m.responsive.hideOnMobile),
              mobileOrder:
                typeof m.responsive.mobileOrder === "number"
                  ? Math.round(clampNum(m.responsive.mobileOrder, 0, 100, 0))
                  : undefined,
            }
          : undefined,
      });
    }
  }

  // Validate anchored decorations (max 24, strictly bounded geometry & internal assets only)
  const decorations: AnchoredProfileDecoration[] = [];
  const referencedMediaIds = new Set<string>();
  const referencedAssetSlugs = new Set<string>();
  if (theme.pageBackgroundAssetSlug) {
    referencedAssetSlugs.add(theme.pageBackgroundAssetSlug);
  }
  if (theme.pageBackgroundMediaId) {
    referencedMediaIds.add(theme.pageBackgroundMediaId);
  }
  if (Array.isArray(input.decorations)) {
    for (const d of input.decorations.slice(0, 24)) {
      if (!d || typeof d !== "object") continue;
      const id =
        typeof d.id === "string" && SAFE_ID_RE.test(d.id) ? d.id : `dec-${decorations.length + 1}`;
      const targetInstanceId =
        d.targetInstanceId === "profile_canvas" ||
        (typeof d.targetInstanceId === "string" && seenInstanceIds.has(d.targetInstanceId))
          ? d.targetInstanceId
          : null;
      if (!targetInstanceId) continue;

      const edgeAnchor: DecorationEdgeAnchor = VALID_EDGE_ANCHORS.has(d.edgeAnchor)
        ? d.edgeAnchor
        : "top_right";
      const assetSlug =
        typeof d.assetSlug === "string" && /^[a-z0-9_-]{1,64}$/i.test(d.assetSlug)
          ? d.assetSlug
          : null;
      const mediaId =
        typeof d.mediaId === "string" &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(d.mediaId)
          ? d.mediaId
          : null;
      if (assetSlug) referencedAssetSlugs.add(assetSlug);
      if (mediaId) referencedMediaIds.add(mediaId);

      decorations.push({
        id,
        enabled: d.enabled !== false,
        targetInstanceId,
        targetPart:
          typeof d.targetPart === "string" && PART_KEY_SET.has(d.targetPart)
            ? (d.targetPart as ModulePartKey)
            : undefined,
        edgeAnchor,
        assetSlug,
        assetUrl: sanitizeSafeInternalUrl(d.assetUrl),
        mediaId,
        caption: typeof d.caption === "string" ? d.caption.trim().slice(0, 80) : undefined,
        opacity: Math.round(clampNum(d.opacity, 0.1, 1, 1) * 100) / 100,
        scale: Math.round(clampNum(d.scale, 0.5, 1.6, 1) * 100) / 100,
        rotationDeg: Math.round(clampNum(d.rotationDeg, -30, 30, 0)),
        offsetXPx: Math.round(clampNum(d.offsetXPx, -24, 24, 0)),
        offsetYPx: Math.round(clampNum(d.offsetYPx, -24, 24, 0)),
        layer: d.layer === "behind" ? "behind" : "front",
        hideOnMobile: Boolean(d.hideOnMobile),
      });
    }
  }

  // Compile customCss against valid module instance IDs and merge compiled tokens deterministically
  const rawCss = typeof input.customCss === "string" ? input.customCss : "";
  const compileResult = compileCanonicalModuleCss(rawCss, seenInstanceIds);
  for (const mod of modules) {
    const compiledForMod = compileResult.compiledStylesByInstance[mod.instanceId];
    if (!compiledForMod) continue;
    for (const pk of MODULE_PART_KEYS) {
      if (compiledForMod[pk]) {
        mod.styles[pk] = {
          ...(mod.styles[pk] ?? {}),
          ...compiledForMod[pk],
        };
      }
    }
  }

  const normalizedDoc: ProfileLayoutDocumentV2 = {
    schemaVersion: PROFILE_MODULE_SCHEMA_VERSION,
    theme,
    defaultLocale,
    supportedLocales,
    navigation,
    pages,
    layoutRows,
    modules,
    decorations,
    customCss: rawCss.slice(0, MAX_MODULE_CSS_BYTES),
    advancedCodeIslands: [],
  };

  // Re-generate clean canonical CSS only if rawCss was empty and modules have styles
  if (!normalizedDoc.customCss.trim()) {
    normalizedDoc.customCss = generateCanonicalModuleCss(normalizedDoc);
  }

  // Collect all user-authored text for Phase 2 moderation
  const textChunks: string[] = [];
  for (const p of pages) {
    textChunks.push(p.label);
    if (p.localizedLabels) textChunks.push(...Object.values(p.localizedLabels));
  }
  for (const m of modules) {
    if (m.title) textChunks.push(m.title);
    if (m.localizedTitles) textChunks.push(...Object.values(m.localizedTitles));
    for (const val of Object.values(m.config)) {
      if (typeof val === "string" && val.trim()) textChunks.push(val);
    }
  }
  for (const d of decorations) {
    if (d.caption) textChunks.push(d.caption);
  }

  return {
    document: normalizedDoc,
    compileResult,
    moderationText: textChunks.join("\n").slice(0, 16_000),
    referencedMediaIds: [...referencedMediaIds],
    referencedAssetSlugs: [...referencedAssetSlugs],
  };
}
