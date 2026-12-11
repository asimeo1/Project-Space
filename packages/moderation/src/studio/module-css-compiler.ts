import * as csstree from "css-tree";
import {
  CURATED_STUDIO_FONTS,
  MODULE_PART_KEYS,
  type BoundedAnimationPreset,
  type BoundedPartStyle,
  type CuratedStudioFontId,
  type ModulePartKey,
  type ProfileLayoutDocumentV2,
  type SanitizerDiagnostic,
} from "@retro-social/shared";
import { decodeCssEscapes, SAFE_HEX_COLOR_RE } from "./security-policy.js";

const SAFE_GRADIENT_RE = /^(?:linear|radial)-gradient\([0-9a-zA-Z#%,.\s()-]+\)$/;
const SAFE_RGBA_RE =
  /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$/;
const SAFE_SHADOW_RE =
  /^-?\d{1,2}px\s+-?\d{1,2}px\s+\d{1,2}px(?:\s+-?\d{1,2}px)?\s+(?:#[0-9a-fA-F]{3,6}|rgba?\([0-9.,\s]+\))$/;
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

export interface ModuleCssCompileResult {
  /** Strictly validated, bounded style tokens per module instance & part — ZERO raw CSS */
  compiledStylesByInstance: Record<string, Partial<Record<ModulePartKey, BoundedPartStyle>>>;
  /** Rules targeting unsupported/sandbox-only selectors preserved separately for sandbox="" */
  sandboxFallbackRules: string[];
  diagnostics: SanitizerDiagnostic[];
  syncedRuleCount: number;
  rejectedDeclarationCount: number;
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
  if (SAFE_RGBA_RE.test(v)) return v;
  return null;
}

function parseFontFamily(raw: string): CuratedStudioFontId | null {
  const primary = raw.split(",")[0]?.replace(/["']/g, "").trim().toLowerCase();
  if (!primary) return null;
  return FONT_NAME_TO_ID.get(primary) ?? null;
}

function parseBoundedDeclaration(
  prop: string,
  rawVal: string,
  isHover: boolean,
  target: BoundedPartStyle,
): { applied: boolean; reason?: string } {
  const value = decodeCssEscapes(rawVal)
    .replace(/!important/gi, "")
    .trim();
  const lowerVal = value.toLowerCase();

  // Reject dangerous vectors unconditionally before property inspection
  if (
    lowerVal.includes("url(") ||
    lowerVal.includes("expression(") ||
    lowerVal.includes("javascript:") ||
    lowerVal.includes("@import") ||
    lowerVal.includes("-moz-binding") ||
    lowerVal.includes("behavior:")
  ) {
    return { applied: false, reason: `Unsafe CSS value blocked on "${prop}".` };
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
      if (lowerVal.includes("translatey")) {
        target.hoverTransform = "lift";
        return { applied: true };
      }
      if (lowerVal.includes("scale")) {
        target.hoverTransform = "scale";
        return { applied: true };
      }
      return {
        applied: false,
        reason: "Hover transform supports only none, translateY, or scale.",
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
        reason: "Background supports only solid hex/rgba colors or safe linear/radial gradients.",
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
      const parts = value.split(/\s+/);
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
        reason: `Property "${prop}" is not allowed on host-rendered profile modules (keeps host chrome & safety boundaries protected).`,
      };
  }
}

/**
 * Parses user-authored CSS via `css-tree` AST and compiles ONLY canonical per-module
 * selectors (`[data-ps-module="<id>"]` + optional `.ps-part-<part>` + optional `:hover`)
 * with strictly bounded properties into typed JSON tokens.
 *
 * Security invariants:
 * - Never outputs raw CSS for host injection.
 * - Rejects `@import`, `position: fixed`, `z-index`, `display: none`, `visibility: hidden`,
 *   host chrome selectors (`.retro-header`, `.retro-nav-classic`, `[data-protected-host-panel]`),
 *   external `url(...)`, and `expression(...)`.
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

  if (!rawCss.trim()) {
    return {
      compiledStylesByInstance,
      sandboxFallbackRules,
      diagnostics,
      syncedRuleCount,
      rejectedDeclarationCount,
    };
  }

  let ast: csstree.CssNode;
  try {
    ast = csstree.parse(rawCss, {
      parseCustomProperty: true,
      onParseError(err) {
        diagnostics.push({
          severity: "warning",
          code: "CSS_PARSE_WARNING",
          message: err.formattedMessage || err.message,
          source: "css",
        });
      },
    });
  } catch (err) {
    diagnostics.push({
      severity: "error",
      code: "CSS_PARSE_ERROR",
      message: err instanceof Error ? err.message : "Failed to parse CSS.",
      source: "css",
    });
    return {
      compiledStylesByInstance,
      sandboxFallbackRules,
      diagnostics,
      syncedRuleCount,
      rejectedDeclarationCount,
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

  for (const node of ast.children) {
    if (node.type === "Atrule") {
      diagnostics.push({
        severity: "warning",
        code: "CSS_ATRULE_BLOCKED_ON_HOST",
        message: `@${node.name} rules are not applied to host-rendered modules.`,
        source: "css",
      });
      continue;
    }
    if (node.type !== "Rule") continue;

    const selectorText = csstree.generate(node.prelude).trim();
    const selectors = selectorText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    for (const sel of selectors) {
      const lowerSel = sel.toLowerCase();
      if (
        lowerSel.includes("retro-header") ||
        lowerSel.includes("retro-nav") ||
        lowerSel.includes("retro-footer") ||
        lowerSel.includes("retro-topbar") ||
        lowerSel.includes("protected-host-panel") ||
        lowerSel.includes("host-layout-control") ||
        lowerSel.includes("toggle-standard-profile")
      ) {
        rejectedDeclarationCount += 1;
        diagnostics.push({
          severity: "error",
          code: "HOST_CHROME_SELECTOR_BLOCKED",
          message: `Selector "${sel}" targets protected Project Space navigation or safety controls and was blocked.`,
          source: "css",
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
        });
        continue;
      }

      if (!PART_KEY_SET.has(partRaw)) {
        diagnostics.push({
          severity: "warning",
          code: "UNKNOWN_MODULE_PART",
          message: `Part ".ps-part-${partRaw}" is not a supported component part.`,
          source: "css",
        });
        continue;
      }
      const partKey = partRaw as ModulePartKey;

      compiledStylesByInstance[instanceId] ??= {};
      compiledStylesByInstance[instanceId]![partKey] ??= {};
      const targetStyle = compiledStylesByInstance[instanceId]![partKey]!;

      let ruleApplied = false;
      for (const decl of node.block.children) {
        if (decl.type !== "Declaration") continue;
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
