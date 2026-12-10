import { createHash } from "node:crypto";
import * as parse5 from "parse5";
import * as csstree from "css-tree";
import {
  CURATED_STUDIO_FONTS,
  CURRENT_SECURITY_POLICY_VERSION,
  STUDIO_BUDGETS,
  createDefaultProfileLayoutDocument,
  type AdvancedCodeIsland,
  type DecorativePlacementZone,
  type PortableLayoutExportV1,
  type ProfileLayoutDocumentV1,
  type SanitizerDiagnostic,
  type SpaceHeyImportReport,
  type StudioBlock,
  type StudioSection,
  type SyncTier,
} from "@retro-social/shared";
import { sanitizeStudioCss, sanitizeStudioHtml } from "./html-css-sanitizer.js";
import {
  SAFE_HEX_COLOR_RE,
  escapeHtmlAttr,
  escapeHtmlText,
  resolveFontStack,
  validateProfileLayoutDocument,
} from "./security-policy.js";

export interface ResolvedAssetSpec {
  slug: string;
  name: string;
  assetType: string;
  dominantColor: string;
  previewSpec: Record<string, unknown>;
}

export interface CompileLayoutOptions {
  /** Resolved map of `ps-media://<uuid>` or `ps-asset://<slug>` -> safe first-party URL */
  resolvedMediaUrls?: Record<string, string>;
  /** Resolved starter asset catalog specs by slug for deterministic CSS pattern/stamp rendering */
  assetSpecsBySlug?: Record<string, ResolvedAssetSpec>;
  /** Allow unresolved `ps-media://` placeholders (true for draft sync, false for strict render) */
  allowPlaceholders?: boolean;
  /** Allow personal `/v1/media/<uuid>` / `ps-media://` URLs (must be false for community/official layouts) */
  allowPersonalMediaUrls?: boolean;
}

export interface CompiledLayoutBundle {
  document: ProfileLayoutDocumentV1;
  generatedHtml: string;
  generatedCss: string;
  sanitizedHtml: string;
  sanitizedCss: string;
  extractedText: string;
  diagnostics: SanitizerDiagnostic[];
  securityPolicyVersion: string;
  contentHash: string;
  referencedMediaIds: string[];
  referencedAssetSlugs: string[];
  rejected: boolean;
}

function renderDecorativeZoneHtml(
  zone: DecorativePlacementZone,
  placement: ProfileLayoutDocumentV1["decorations"][number] | undefined,
  assetSpecsBySlug: Record<string, ResolvedAssetSpec> | undefined,
): string {
  if (!placement || !placement.enabled) return "";
  const spec = placement.assetSlug ? assetSpecsBySlug?.[placement.assetSlug] : undefined;
  const specObj = spec?.previewSpec ?? {};
  const kind =
    typeof specObj.kind === "string" && specObj.kind
      ? specObj.kind
      : spec?.assetType === "divider" ||
          spec?.assetType === "stamp" ||
          spec?.assetType === "sticker"
        ? spec.assetType
        : "";
  const caption =
    placement.caption?.trim() || (typeof specObj.label === "string" ? specObj.label : "");
  const glyph = typeof specObj.glyph === "string" ? specObj.glyph : "";

  const attrs = [
    `class="ps-zone ps-zone-${zone}"`,
    `data-ps-zone="${zone}"`,
    placement.assetSlug ? `data-ps-asset="${escapeHtmlAttr(placement.assetSlug)}"` : "",
    placement.mediaId ? `data-ps-media="${escapeHtmlAttr(placement.mediaId)}"` : "",
  ]
    .filter(Boolean)
    .join(" ");

  if (placement.mediaId) {
    return `<div ${attrs}><img class="ps-zone-img" src="ps-media://${escapeHtmlAttr(placement.mediaId)}" alt="${escapeHtmlAttr(caption || zone)}"></div>`;
  }

  if (kind === "divider") {
    const patternText =
      typeof specObj.patternText === "string"
        ? specObj.patternText
        : typeof specObj.glyph === "string"
          ? specObj.glyph
          : "--- * ---";
    return `<div ${attrs}><span class="ps-divider-text">${escapeHtmlText(patternText)}</span></div>`;
  }

  if (kind === "stamp" || kind === "sticker") {
    return `<div ${attrs}><span class="ps-stamp-badge">${glyph ? `<span class="ps-stamp-glyph">${escapeHtmlText(glyph)}</span> ` : ""}${escapeHtmlText(caption || spec?.name || "STAMP")}</span></div>`;
  }

  if (caption) {
    return `<div ${attrs}><span class="ps-zone-caption">${escapeHtmlText(caption)}</span></div>`;
  }

  return `<div ${attrs}></div>`;
}

function renderBlockHtml(
  block: StudioBlock,
  assetSpecsBySlug: Record<string, ResolvedAssetSpec> | undefined,
): string {
  if (!block.visible) return "";
  const alignClass = block.align ? ` ps-align-${block.align}` : "";
  const common = `data-ps-block="${escapeHtmlAttr(block.id)}"`;

  switch (block.type) {
    case "heading":
      return `<h3 class="ps-block ps-block-heading${alignClass}" ${common}>${escapeHtmlText(block.title ?? "")}</h3>`;
    case "paragraph":
    case "rich_text":
      return `<p class="ps-block ps-block-paragraph${alignClass}" ${common}>${escapeHtmlText(block.body ?? "")}</p>`;
    case "quote":
      return `<blockquote class="ps-block ps-block-quote${alignClass}" ${common}>${escapeHtmlText(block.body ?? "")}</blockquote>`;
    case "bullet_list": {
      const items = (block.items ?? []).map((item) => `<li>${escapeHtmlText(item)}</li>`).join("");
      const heading = block.title
        ? `<h4 class="ps-block-subheading">${escapeHtmlText(block.title)}</h4>`
        : "";
      return `<div class="ps-block ps-block-list${alignClass}" ${common}>${heading}<ul class="ps-list">${items}</ul></div>`;
    }
    case "badge_row": {
      const items = (block.items ?? [])
        .map((item) => `<span class="ps-badge">${escapeHtmlText(item)}</span>`)
        .join("");
      return `<div class="ps-block ps-block-badges${alignClass}" ${common}>${items}</div>`;
    }
    case "divider": {
      const spec = block.assetSlug ? assetSpecsBySlug?.[block.assetSlug] : undefined;
      const patternText =
        typeof spec?.previewSpec?.patternText === "string" ? spec.previewSpec.patternText : "";
      if (patternText) {
        return `<div class="ps-block ps-block-divider${alignClass}" ${common}${block.assetSlug ? ` data-ps-asset="${escapeHtmlAttr(block.assetSlug)}"` : ""}><span class="ps-divider-text">${escapeHtmlText(patternText)}</span></div>`;
      }
      return `<hr class="ps-block ps-block-divider" ${common}>`;
    }
    case "image": {
      if (!block.mediaId) {
        return `<div class="ps-block ps-block-image-placeholder${alignClass}" ${common}><span>${escapeHtmlText(block.altText || "Select an uploaded image")}</span></div>`;
      }
      return `<figure class="ps-block ps-block-image${alignClass}" ${common} data-ps-media="${escapeHtmlAttr(block.mediaId)}"><img class="ps-media-img" src="ps-media://${escapeHtmlAttr(block.mediaId)}" alt="${escapeHtmlAttr(block.altText ?? block.title ?? "Profile decoration")}">${block.title ? `<figcaption class="ps-figcaption">${escapeHtmlText(block.title)}</figcaption>` : ""}</figure>`;
    }
    case "status_box":
      return `<div class="ps-block ps-block-status${alignClass}" ${common}>${block.title ? `<div class="ps-status-label">${escapeHtmlText(block.title)}</div>` : ""}<div class="ps-status-body">${escapeHtmlText(block.body ?? "")}</div></div>`;
    case "playlist_text": {
      const tracks = (block.items ?? [])
        .map(
          (t, idx) =>
            `<li><span class="ps-track-num">${String(idx + 1).padStart(2, "0")}.</span> ${escapeHtmlText(t)}</li>`,
        )
        .join("");
      return `<div class="ps-block ps-block-playlist${alignClass}" ${common}>${block.title ? `<div class="ps-playlist-title">${escapeHtmlText(block.title)}</div>` : ""}<ol class="ps-playlist-tracks">${tracks}</ol></div>`;
    }
    case "two_column_notes": {
      const items = (block.items ?? []).slice(0, 2);
      return `<div class="ps-block ps-block-two-col" ${common}><div class="ps-note-col">${escapeHtmlText(items[0] ?? block.title ?? "")}</div><div class="ps-note-col">${escapeHtmlText(items[1] ?? block.body ?? "")}</div></div>`;
    }
    default:
      return "";
  }
}

function renderSectionHtml(
  sec: StudioSection,
  assetSpecsBySlug: Record<string, ResolvedAssetSpec> | undefined,
  islands: AdvancedCodeIsland[],
): string {
  if (!sec.visible) return "";
  const blocksHtml = sec.blocks.map((b) => renderBlockHtml(b, assetSpecsBySlug)).join("\n");
  const subsHtml = sec.subsections
    .filter((sub) => sub.visible)
    .map(
      (sub) =>
        `<div class="ps-subsection" data-ps-subsection="${escapeHtmlAttr(sub.id)}"><h4 class="ps-subsection-title">${escapeHtmlText(sub.title)}</h4>${sub.blocks.map((b) => renderBlockHtml(b, assetSpecsBySlug)).join("\n")}</div>`,
    )
    .join("\n");
  const anchoredIslands = islands
    .filter((isl) => isl.kind === "html" && isl.anchorSectionId === sec.id)
    .map(
      (isl) =>
        `<div class="ps-code-island" data-ps-island="${escapeHtmlAttr(isl.id)}">${isl.source}</div>`,
    )
    .join("\n");

  const body = `<div class="ps-section-body">${blocksHtml}${subsHtml}${anchoredIslands}</div>`;
  if (sec.collapsible) {
    const openAttr = sec.collapsedByDefault ? "" : " open";
    return `<section class="ps-section ps-section-${escapeHtmlAttr(sec.id)}" data-ps-section="${escapeHtmlAttr(sec.id)}" data-ps-col="${sec.column}"><details${openAttr}><summary class="ps-section-header">${escapeHtmlText(sec.title)}</summary>${body}</details></section>`;
  }
  return `<section class="ps-section ps-section-${escapeHtmlAttr(sec.id)}" data-ps-section="${escapeHtmlAttr(sec.id)}" data-ps-col="${sec.column}"><header class="ps-section-header">${escapeHtmlText(sec.title)}</header>${body}</section>`;
}

/**
 * Deterministically generates canonical HTML and CSS from a `ProfileLayoutDocumentV1`.
 */
export function generateLayoutSource(
  rawDoc: ProfileLayoutDocumentV1,
  assetSpecsBySlug?: Record<string, ResolvedAssetSpec>,
): { html: string; css: string } {
  const doc = validateProfileLayoutDocument(rawDoc);
  const { theme } = doc;
  const zoneMap = new Map(doc.decorations.map((d) => [d.zone, d]));

  const sortedSections = [...doc.sections].sort((a, b) => a.order - b.order);
  const fullSections = sortedSections.filter((s) => s.column === "full");
  const leftSections = sortedSections.filter((s) => s.column === "left");
  const rightSections = sortedSections.filter((s) => s.column === "right");

  const unanchoredIslands = doc.advancedCodeIslands
    .filter((isl) => isl.kind === "html" && !isl.anchorSectionId)
    .map(
      (isl) =>
        `<div class="ps-code-island" data-ps-island="${escapeHtmlAttr(isl.id)}">${isl.source}</div>`,
    )
    .join("\n");

  const headerCorners = [
    renderDecorativeZoneHtml(
      "header_corner_left",
      zoneMap.get("header_corner_left"),
      assetSpecsBySlug,
    ),
    renderDecorativeZoneHtml(
      "header_banner_backdrop",
      zoneMap.get("header_banner_backdrop"),
      assetSpecsBySlug,
    ),
    renderDecorativeZoneHtml(
      "header_corner_right",
      zoneMap.get("header_corner_right"),
      assetSpecsBySlug,
    ),
  ]
    .filter(Boolean)
    .join("\n");

  const dividerTop = renderDecorativeZoneHtml(
    "section_divider_top",
    zoneMap.get("section_divider_top"),
    assetSpecsBySlug,
  );
  const dividerBottom = renderDecorativeZoneHtml(
    "section_divider_bottom",
    zoneMap.get("section_divider_bottom"),
    assetSpecsBySlug,
  );
  const sidebarTop = renderDecorativeZoneHtml(
    "sidebar_top_accent",
    zoneMap.get("sidebar_top_accent"),
    assetSpecsBySlug,
  );
  const sidebarBottom = renderDecorativeZoneHtml(
    "sidebar_bottom_accent",
    zoneMap.get("sidebar_bottom_accent"),
    assetSpecsBySlug,
  );
  const mainTop = renderDecorativeZoneHtml(
    "main_column_top_stamp",
    zoneMap.get("main_column_top_stamp"),
    assetSpecsBySlug,
  );
  const mainBottom = renderDecorativeZoneHtml(
    "main_column_bottom_stamp",
    zoneMap.get("main_column_bottom_stamp"),
    assetSpecsBySlug,
  );
  const footerStrip = renderDecorativeZoneHtml(
    "footer_signoff_strip",
    zoneMap.get("footer_signoff_strip"),
    assetSpecsBySlug,
  );

  const layoutClass = `ps-layout-${theme.layoutColumns}`;

  const html = [
    `<div class="ps-profile-root ${layoutClass}">`,
    headerCorners ? `  <div class="ps-header-decor">${headerCorners}</div>` : "",
    dividerTop,
    fullSections.length > 0
      ? `  <div class="ps-full-band">${fullSections.map((s) => renderSectionHtml(s, assetSpecsBySlug, doc.advancedCodeIslands)).join("\n")}</div>`
      : "",
    `  <div class="ps-columns">`,
    `    <aside class="ps-col-left">`,
    sidebarTop,
    leftSections
      .map((s) => renderSectionHtml(s, assetSpecsBySlug, doc.advancedCodeIslands))
      .join("\n"),
    sidebarBottom,
    `    </aside>`,
    `    <main class="ps-col-right">`,
    mainTop,
    rightSections
      .map((s) => renderSectionHtml(s, assetSpecsBySlug, doc.advancedCodeIslands))
      .join("\n"),
    unanchoredIslands,
    mainBottom,
    `    </main>`,
    `  </div>`,
    dividerBottom,
    footerStrip,
    `</div>`,
  ]
    .filter(Boolean)
    .join("\n");

  const headingFontStack = resolveFontStack(theme.headingFont);
  const bodyFontStack = resolveFontStack(theme.bodyFont);

  // Page background composition from theme + optional curated starter asset or uploaded media
  const bgDecls: string[] = [`  background-color: ${theme.pageBackgroundColor};`];
  const bgAssetSpec = theme.pageBackgroundAssetSlug
    ? assetSpecsBySlug?.[theme.pageBackgroundAssetSlug]
    : undefined;
  if (theme.pageBackgroundMediaId) {
    bgDecls.push(`  background-image: url("ps-media://${theme.pageBackgroundMediaId}");`);
    bgDecls.push(`  background-repeat: ${theme.pageBackgroundRepeat};`);
    bgDecls.push(`  background-size: ${theme.pageBackgroundSize};`);
  } else if (theme.pageBackgroundGradient) {
    bgDecls.push(`  background-image: ${theme.pageBackgroundGradient};`);
    bgDecls.push(`  background-repeat: no-repeat;`);
    bgDecls.push(`  background-size: cover;`);
  } else if (bgAssetSpec) {
    const cssBg =
      typeof bgAssetSpec.previewSpec.backgroundImage === "string"
        ? bgAssetSpec.previewSpec.backgroundImage
        : typeof bgAssetSpec.previewSpec.cssBackground === "string"
          ? bgAssetSpec.previewSpec.cssBackground
          : null;
    const isRaster =
      bgAssetSpec.previewSpec.kind === "raster_image" ||
      bgAssetSpec.previewSpec.hasRasterFile === true ||
      (bgAssetSpec.assetType === "pixel_background" && !cssBg) ||
      (bgAssetSpec.assetType === "background_image" && !cssBg);
    if (isRaster) {
      bgDecls.push(`  background-image: url("ps-asset://${bgAssetSpec.slug}");`);
      if (
        typeof theme.pageBackgroundPatternScalePx === "number" &&
        bgAssetSpec.assetType === "pattern"
      ) {
        bgDecls.push(
          `  background-size: ${theme.pageBackgroundPatternScalePx}px ${theme.pageBackgroundPatternScalePx}px;`,
        );
      } else if (typeof bgAssetSpec.previewSpec.backgroundSize === "string") {
        bgDecls.push(`  background-size: ${bgAssetSpec.previewSpec.backgroundSize};`);
      } else {
        bgDecls.push(`  background-size: ${theme.pageBackgroundSize};`);
      }
      bgDecls.push(`  background-repeat: ${theme.pageBackgroundRepeat};`);
    } else if (cssBg) {
      bgDecls.push(`  background-image: ${cssBg};`);
      if (typeof theme.pageBackgroundPatternScalePx === "number") {
        bgDecls.push(
          `  background-size: ${theme.pageBackgroundPatternScalePx}px ${theme.pageBackgroundPatternScalePx}px;`,
        );
      } else if (typeof bgAssetSpec.previewSpec.backgroundSize === "string") {
        bgDecls.push(`  background-size: ${bgAssetSpec.previewSpec.backgroundSize};`);
      }
      bgDecls.push(`  background-repeat: ${theme.pageBackgroundRepeat};`);
    }
  }

  const gridTemplate =
    theme.layoutColumns === "single_column"
      ? "1fr"
      : theme.layoutColumns === "two_column_wide_right"
        ? "240px 1fr"
        : "300px 1fr";

  const cssRules: string[] = [
    `.ps-canvas {
${bgDecls.join("\n")}
  color: ${theme.textColor};
  font-family: ${bodyFontStack};
  font-size: ${theme.baseFontSizePx}px;
  line-height: ${theme.lineHeight};
  padding: ${theme.cardPaddingPx}px;
}`,
    `.ps-canvas .ps-profile-root {
  max-width: ${theme.contentMaxWidthPx}px;
  margin: 0 auto;
}`,
    `.ps-canvas .ps-columns {
  display: grid;
  grid-template-columns: ${gridTemplate};
  gap: ${theme.sectionGapPx}px;
  align-items: start;
}`,
    `.ps-canvas .ps-col-left, .ps-canvas .ps-col-right, .ps-canvas .ps-full-band {
  display: flex;
  flex-direction: column;
  gap: ${theme.sectionGapPx}px;
}`,
    `.ps-canvas .ps-section {
  background-color: ${theme.surfaceColor};
  border: ${theme.borderWidthPx}px ${theme.borderStyle} ${theme.borderColor};
  border-radius: ${theme.borderRadiusPx}px;
  overflow: hidden;
}`,
    `.ps-canvas .ps-section-header {
  background-color: ${theme.accentColor};
  color: #ffffff;
  font-family: ${headingFontStack};
  font-weight: 700;
  padding: 6px 10px;
  border-bottom: ${theme.borderWidthPx}px ${theme.borderStyle} ${theme.borderColor};
}`,
    `.ps-canvas .ps-section-body {
  padding: ${theme.cardPaddingPx}px;
}`,
    `.ps-canvas h1, .ps-canvas h2, .ps-canvas h3, .ps-canvas h4 {
  font-family: ${headingFontStack};
  color: ${theme.textColor};
  margin: 0 0 8px 0;
}`,
    `.ps-canvas p {
  margin: 0 0 10px 0;
  overflow-wrap: anywhere;
}`,
    `.ps-canvas a {
  color: ${theme.linkColor};
  text-decoration: underline;
}`,
    `.ps-canvas .ps-block-status {
  background-color: ${theme.surfaceAltColor};
  border: 1px dashed ${theme.borderColor};
  padding: 8px 10px;
}`,
    `.ps-canvas .ps-status-label {
  font-weight: 700;
  color: ${theme.accentColor};
  margin-bottom: 4px;
}`,
    `.ps-canvas .ps-block-badges {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}`,
    `.ps-canvas .ps-badge {
  background-color: ${theme.surfaceAltColor};
  border: 1px solid ${theme.borderColor};
  color: ${theme.textColor};
  padding: 2px 6px;
  font-size: 12px;
  font-weight: 700;
}`,
    `.ps-canvas .ps-block-quote {
  background-color: ${theme.surfaceAltColor};
  border-left: 3px solid ${theme.accentColor};
  margin: 0 0 10px 0;
  padding: 8px 10px;
  font-style: italic;
}`,
    `.ps-canvas .ps-block-two-col {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}`,
    `.ps-canvas .ps-note-col {
  background-color: ${theme.surfaceAltColor};
  border: 1px solid ${theme.borderColor};
  padding: 8px;
}`,
    `.ps-canvas .ps-header-decor {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
  flex-wrap: wrap;
}`,
    `.ps-canvas .ps-stamp-badge {
  display: inline-block;
  border: 2px solid ${theme.borderColor};
  background-color: ${theme.surfaceAltColor};
  color: ${theme.textColor};
  padding: 3px 8px;
  font-size: 12px;
  font-weight: 700;
}`,
    `.ps-canvas .ps-divider-text {
  display: block;
  text-align: center;
  color: ${theme.mutedTextColor};
  letter-spacing: 2px;
  padding: 4px 0;
}`,
    `.ps-canvas .ps-media-img, .ps-canvas .ps-zone-img {
  max-width: 100%;
  height: auto;
  display: block;
}`,
    `.ps-canvas .ps-align-center { text-align: center; }`,
    `.ps-canvas .ps-align-right { text-align: right; }`,
    `@media (max-width: 720px) {
  .ps-canvas .ps-columns {
    grid-template-columns: 1fr;
  }
  .ps-canvas .ps-block-two-col {
    grid-template-columns: 1fr;
  }
}`,
  ];

  // Per-section visual style overrides
  for (const sec of doc.sections) {
    if (!sec.style) continue;
    const secDecls: string[] = [];
    if (sec.style.backgroundColor)
      secDecls.push(`  background-color: ${sec.style.backgroundColor};`);
    if (sec.style.borderColor) secDecls.push(`  border-color: ${sec.style.borderColor};`);
    if (sec.style.borderStyle) secDecls.push(`  border-style: ${sec.style.borderStyle};`);
    if (typeof sec.style.borderWidthPx === "number")
      secDecls.push(`  border-width: ${sec.style.borderWidthPx}px;`);
    if (typeof sec.style.borderRadiusPx === "number")
      secDecls.push(`  border-radius: ${sec.style.borderRadiusPx}px;`);
    if (sec.style.fontFamily)
      secDecls.push(`  font-family: ${resolveFontStack(sec.style.fontFamily)};`);
    if (typeof sec.style.fontSizePx === "number")
      secDecls.push(`  font-size: ${sec.style.fontSizePx}px;`);
    if (secDecls.length > 0) {
      cssRules.push(`.ps-canvas .ps-section-${sec.id} {\n${secDecls.join("\n")}\n}`);
    }
    if (sec.style.headerBackgroundColor || sec.style.headerTextColor) {
      const hdrDecls: string[] = [];
      if (sec.style.headerBackgroundColor)
        hdrDecls.push(`  background-color: ${sec.style.headerBackgroundColor};`);
      if (sec.style.headerTextColor) hdrDecls.push(`  color: ${sec.style.headerTextColor};`);
      cssRules.push(
        `.ps-canvas .ps-section-${sec.id} .ps-section-header {\n${hdrDecls.join("\n")}\n}`,
      );
    }
    if (typeof sec.style.paddingPx === "number") {
      cssRules.push(
        `.ps-canvas .ps-section-${sec.id} .ps-section-body {\n  padding: ${sec.style.paddingPx}px;\n}`,
      );
    }
  }

  // Decorative zone stamp/sticker color styling from catalog specs
  for (const dec of doc.decorations) {
    if (!dec.enabled || !dec.assetSlug) continue;
    const spec = assetSpecsBySlug?.[dec.assetSlug];
    if (!spec) continue;
    const sp = spec.previewSpec;
    const kind =
      typeof sp.kind === "string" && sp.kind
        ? sp.kind
        : spec.assetType === "stamp" || spec.assetType === "sticker"
          ? spec.assetType
          : "";
    const resolvedBg =
      typeof sp.bgColor === "string"
        ? sp.bgColor
        : typeof sp.backgroundColor === "string"
          ? sp.backgroundColor
          : typeof sp.bg === "string"
            ? sp.bg
            : null;
    if (
      (kind === "stamp" || kind === "sticker") &&
      resolvedBg &&
      typeof sp.textColor === "string" &&
      typeof sp.borderColor === "string"
    ) {
      cssRules.push(
        `.ps-canvas .ps-zone-${dec.zone} .ps-stamp-badge {\n  background-color: ${resolvedBg};\n  color: ${sp.textColor};\n  border-color: ${sp.borderColor};\n}`,
      );
    }
  }

  // Append Tier 2/3 custom CSS and CSS islands
  if (doc.customCss.trim()) {
    cssRules.push(doc.customCss.trim());
  }
  for (const island of doc.advancedCodeIslands) {
    if (island.kind === "css" && island.source.trim()) {
      cssRules.push(island.source.trim());
    }
  }

  return {
    html,
    css: cssRules.join("\n\n"),
  };
}

/**
 * Compiles a canonical `ProfileLayoutDocumentV1` (optionally with raw HTML/CSS overrides)
 * through BOTH strict AST sanitizers (`parse5` + `css-tree`) for sandbox delivery or moderation.
 */
export function compileLayoutForSandbox(
  rawDoc: ProfileLayoutDocumentV1,
  options: CompileLayoutOptions = {},
): CompiledLayoutBundle {
  const doc = validateProfileLayoutDocument(rawDoc);
  const generated = generateLayoutSource(doc, options.assetSpecsBySlug);

  const htmlRes = sanitizeStudioHtml(generated.html, {
    resolvedMediaUrls: options.resolvedMediaUrls,
    allowPlaceholders: options.allowPlaceholders ?? true,
    allowPersonalMediaUrls: options.allowPersonalMediaUrls ?? true,
  });
  const cssRes = sanitizeStudioCss(generated.css, {
    resolvedMediaUrls: options.resolvedMediaUrls,
    allowPlaceholders: options.allowPlaceholders ?? true,
    allowPersonalMediaUrls: options.allowPersonalMediaUrls ?? true,
  });

  const mediaIds = new Set<string>([...htmlRes.referencedMediaIds, ...cssRes.referencedMediaIds]);
  if (doc.theme.pageBackgroundMediaId) mediaIds.add(doc.theme.pageBackgroundMediaId);
  for (const dec of doc.decorations) {
    if (dec.enabled && dec.mediaId) mediaIds.add(dec.mediaId);
  }
  for (const sec of doc.sections) {
    for (const b of sec.blocks) if (b.mediaId) mediaIds.add(b.mediaId);
    for (const sub of sec.subsections) {
      for (const b of sub.blocks) if (b.mediaId) mediaIds.add(b.mediaId);
    }
  }

  const assetSlugs = new Set<string>([
    ...htmlRes.referencedAssetSlugs,
    ...cssRes.referencedAssetSlugs,
  ]);
  if (doc.theme.paletteSlug) assetSlugs.add(doc.theme.paletteSlug);
  if (doc.theme.pageBackgroundAssetSlug) assetSlugs.add(doc.theme.pageBackgroundAssetSlug);
  for (const dec of doc.decorations) {
    if (dec.enabled && dec.assetSlug) assetSlugs.add(dec.assetSlug);
  }
  for (const sec of doc.sections) {
    for (const b of sec.blocks) if (b.assetSlug) assetSlugs.add(b.assetSlug);
    for (const sub of sec.subsections) {
      for (const b of sub.blocks) if (b.assetSlug) assetSlugs.add(b.assetSlug);
    }
  }

  const contentHash = createHash("sha256")
    .update(CURRENT_SECURITY_POLICY_VERSION)
    .update("\0")
    .update(htmlRes.html)
    .update("\0")
    .update(cssRes.css)
    .digest("hex");

  return {
    document: doc,
    generatedHtml: generated.html,
    generatedCss: generated.css,
    sanitizedHtml: htmlRes.html,
    sanitizedCss: cssRes.css,
    extractedText: htmlRes.extractedText,
    diagnostics: [...htmlRes.diagnostics, ...cssRes.diagnostics],
    securityPolicyVersion: CURRENT_SECURITY_POLICY_VERSION,
    contentHash,
    referencedMediaIds: [...mediaIds],
    referencedAssetSlugs: [...assetSlugs],
    rejected: htmlRes.rejected || cssRes.rejected,
  };
}

interface Parse5WalkNode {
  nodeName: string;
  tagName?: string;
  attrs?: Array<{ name: string; value: string }>;
  value?: string;
  childNodes?: Parse5WalkNode[];
}

function getAttr(node: Parse5WalkNode, name: string): string | undefined {
  return node.attrs?.find((a) => a.name.toLowerCase() === name)?.value;
}

function collectText(node: Parse5WalkNode): string {
  if (node.nodeName === "#text") return node.value ?? "";
  return (node.childNodes ?? []).map(collectText).join("");
}

function matchCuratedFontFromCss(val: string) {
  const low = val.toLowerCase();
  for (const font of CURATED_STUDIO_FONTS) {
    const primary = font.cssStack.split(",")[0]?.replace(/["']/g, "").trim().toLowerCase() ?? "";
    if (primary && low.includes(primary)) {
      return font.id;
    }
  }
  return null;
}

export interface BidirectionalSyncResult {
  document: ProfileLayoutDocumentV1;
  sanitizedHtml: string;
  sanitizedCss: string;
  syncTier: SyncTier;
  diagnostics: SanitizerDiagnostic[];
  preservedIslandsCount: number;
  rejected: boolean;
}

/**
 * Bidirectional Code -> Visual synchronization with 4-tier code preservation:
 * - Tier 1: Recognized visual structure & theme tokens mapped cleanly into `ProfileLayoutDocumentV1`
 * - Tier 2: Visual model + compatible scoped CSS declarations preserved
 * - Tier 3: Safe custom HTML/CSS constructs without direct visual widgets preserved losslessly in `advancedCodeIslands` / `customCss`
 * - Tier 4: Disallowed or budget-exceeding constructs blocked/stripped with actionable diagnostics
 */
export function syncCodeToDocument(
  htmlInput: string,
  cssInput: string,
  previousDoc: ProfileLayoutDocumentV1,
): BidirectionalSyncResult {
  const baseDoc = validateProfileLayoutDocument(previousDoc);
  const htmlSan = sanitizeStudioHtml(htmlInput, { allowPlaceholders: true });
  const cssSan = sanitizeStudioCss(cssInput);
  const diagnostics: SanitizerDiagnostic[] = [...htmlSan.diagnostics, ...cssSan.diagnostics];

  if (htmlSan.rejected || cssSan.rejected) {
    return {
      document: baseDoc,
      sanitizedHtml: htmlSan.html,
      sanitizedCss: cssSan.css,
      syncTier: 4,
      diagnostics,
      preservedIslandsCount: baseDoc.advancedCodeIslands.length,
      rejected: true,
    };
  }

  const nextDoc: ProfileLayoutDocumentV1 = structuredClone(baseDoc);
  const previousSectionsById = new Map(baseDoc.sections.map((s) => [s.id, s]));
  const parsedSections: StudioSection[] = [];
  const parsedIslands: AdvancedCodeIsland[] = [];
  let hasAdvancedConstructs = false;

  // 1. Parse sanitized HTML AST to recover sections, blocks, and Tier 3 HTML code islands
  const frag = parse5.parseFragment(htmlSan.html) as unknown as Parse5WalkNode;

  function walkHtml(node: Parse5WalkNode): void {
    const secId = getAttr(node, "data-ps-section");
    if (secId) {
      const prevSec = previousSectionsById.get(secId);
      const colAttr = getAttr(node, "data-ps-col");
      const column: StudioSection["column"] =
        colAttr === "left" || colAttr === "right" || colAttr === "full"
          ? colAttr
          : (prevSec?.column ?? "right");

      let title = prevSec?.title ?? secId;
      const blocks: StudioBlock[] = [];
      const prevBlocksById = new Map((prevSec?.blocks ?? []).map((b) => [b.id, b]));

      function scanSectionChildren(cur: Parse5WalkNode): void {
        const cls = getAttr(cur, "class") ?? "";
        if (cls.includes("ps-section-header")) {
          const t = collectText(cur).trim();
          if (t) title = t.slice(0, 120);
          return;
        }
        const blockId = getAttr(cur, "data-ps-block");
        if (blockId) {
          const prevBlk = prevBlocksById.get(blockId);
          const text = collectText(cur).trim();
          if (prevBlk) {
            const updated: StudioBlock = { ...prevBlk };
            if (prevBlk.type === "heading") updated.title = text.slice(0, 180);
            else if (
              prevBlk.type === "paragraph" ||
              prevBlk.type === "rich_text" ||
              prevBlk.type === "quote"
            ) {
              updated.body = text.slice(0, 4000);
            }
            blocks.push(updated);
          } else {
            blocks.push({
              id: blockId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 60) || `blk_${blocks.length}`,
              type: cur.tagName?.startsWith("h") ? "heading" : "paragraph",
              visible: true,
              title: cur.tagName?.startsWith("h") ? text.slice(0, 180) : undefined,
              body: cur.tagName?.startsWith("h") ? undefined : text.slice(0, 4000),
            });
          }
          return;
        }
        const islandId = getAttr(cur, "data-ps-island");
        if (islandId) {
          const innerHtml = parse5.serialize(
            cur as unknown as parse5.DefaultTreeAdapterTypes.ParentNode,
          );
          parsedIslands.push({
            id: islandId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 60),
            label: `Custom HTML (${islandId})`,
            kind: "html",
            source: innerHtml,
            anchorSectionId: secId,
          });
          hasAdvancedConstructs = true;
          return;
        }
        for (const child of cur.childNodes ?? []) {
          scanSectionChildren(child);
        }
      }

      scanSectionChildren(node);
      parsedSections.push({
        id: secId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 60),
        title,
        column,
        order: prevSec?.order ?? parsedSections.length,
        visible: true,
        collapsible: prevSec?.collapsible ?? false,
        collapsedByDefault: prevSec?.collapsedByDefault,
        style: prevSec?.style,
        blocks: blocks.length > 0 ? blocks : (prevSec?.blocks ?? []),
        subsections: prevSec?.subsections ?? [],
      });
      return;
    }

    const islandId = getAttr(node, "data-ps-island");
    if (islandId) {
      const innerHtml = parse5.serialize(
        node as unknown as parse5.DefaultTreeAdapterTypes.ParentNode,
      );
      parsedIslands.push({
        id: islandId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 60),
        label: `Custom HTML (${islandId})`,
        kind: "html",
        source: innerHtml,
        anchorSectionId: null,
      });
      hasAdvancedConstructs = true;
      return;
    }

    for (const child of node.childNodes ?? []) {
      walkHtml(child);
    }
  }

  walkHtml(frag);

  if (parsedSections.length > 0) {
    // P4-REC-03: Preserve hidden (`visible: false`) sections omitted from generated HTML
    const parsedIds = new Set(parsedSections.map((s) => s.id));
    const preservedHidden = nextDoc.sections.filter((s) => !s.visible && !parsedIds.has(s.id));
    nextDoc.sections = [...parsedSections, ...preservedHidden]
      .sort((a, b) => a.order - b.order)
      .slice(0, STUDIO_BUDGETS.maxSections);
  } else if (htmlSan.html.trim() && !htmlSan.html.includes("ps-profile-root")) {
    // User wrote pure custom HTML in Code Editor without canonical markers -> preserve as Tier 3 island!
    parsedIslands.push({
      id: "custom_html_main",
      label: "Custom HTML Code Island",
      kind: "html",
      source: htmlSan.html.slice(0, 16_000),
      anchorSectionId: null,
    });
    hasAdvancedConstructs = true;
  }

  // P4-REC-03: Preserve existing `kind: "css"` islands alongside recovered HTML islands
  const existingCssIslands = nextDoc.advancedCodeIslands.filter((i) => i.kind === "css");
  nextDoc.advancedCodeIslands = [...parsedIslands, ...existingCssIslands].slice(
    0,
    STUDIO_BUDGETS.maxAdvancedCodeIslands,
  );

  // 2. Parse sanitized CSS AST to map `.ps-canvas` theme tokens back to Visual Editor & preserve extra rules
  const preservedCustomRules: string[] = [];
  if (cssSan.css.trim()) {
    try {
      const cssAst = csstree.parse(cssSan.css);
      if (cssAst.type === "StyleSheet") {
        cssAst.children.forEach((node) => {
          if (node.type === "Rule" && node.prelude && node.prelude.type === "SelectorList") {
            const selText = csstree.generate(node.prelude).trim();
            if (selText === ".ps-canvas") {
              node.block.children.forEach((d) => {
                if (d.type !== "Declaration") return;
                const val = csstree.generate(d.value).trim();
                if (d.property === "background-color" && SAFE_HEX_COLOR_RE.test(val)) {
                  nextDoc.theme.pageBackgroundColor = val;
                } else if (d.property === "color" && SAFE_HEX_COLOR_RE.test(val)) {
                  nextDoc.theme.textColor = val;
                } else if (d.property === "font-family") {
                  const matched = matchCuratedFontFromCss(val);
                  if (matched) nextDoc.theme.bodyFont = matched;
                } else if (d.property === "font-size") {
                  const px = Number.parseInt(val, 10);
                  if (Number.isFinite(px) && px >= 12 && px <= 18) {
                    nextDoc.theme.baseFontSizePx = px;
                  }
                }
              });
              return;
            }
            if (selText === ".ps-canvas .ps-section") {
              node.block.children.forEach((d) => {
                if (d.type !== "Declaration") return;
                const val = csstree.generate(d.value).trim();
                if (d.property === "background-color" && SAFE_HEX_COLOR_RE.test(val)) {
                  nextDoc.theme.surfaceColor = val;
                }
              });
              return;
            }
            if (selText === ".ps-canvas .ps-section-header") {
              node.block.children.forEach((d) => {
                if (d.type !== "Declaration") return;
                const val = csstree.generate(d.value).trim();
                if (d.property === "background-color" && SAFE_HEX_COLOR_RE.test(val)) {
                  nextDoc.theme.accentColor = val;
                }
              });
              return;
            }
            if (selText === ".ps-canvas a") {
              node.block.children.forEach((d) => {
                if (d.type !== "Declaration") return;
                const val = csstree.generate(d.value).trim();
                if (d.property === "color" && SAFE_HEX_COLOR_RE.test(val)) {
                  nextDoc.theme.linkColor = val;
                }
              });
              return;
            }

            // Preserve user's custom rules (skip generated boilerplate rules by checking non-standard selectors or custom overrides)
            const isBoilerplate = [
              ".ps-canvas .ps-profile-root",
              ".ps-canvas .ps-columns",
              ".ps-canvas .ps-col-left, .ps-canvas .ps-col-right, .ps-canvas .ps-full-band",
              ".ps-canvas .ps-section-body",
              ".ps-canvas h1, .ps-canvas h2, .ps-canvas h3, .ps-canvas h4",
              ".ps-canvas p",
              ".ps-canvas .ps-block-status",
              ".ps-canvas .ps-status-label",
              ".ps-canvas .ps-block-badges",
              ".ps-canvas .ps-badge",
              ".ps-canvas .ps-block-quote",
              ".ps-canvas .ps-block-two-col",
              ".ps-canvas .ps-note-col",
              ".ps-canvas .ps-header-decor",
              ".ps-canvas .ps-stamp-badge",
              ".ps-canvas .ps-divider-text",
              ".ps-canvas .ps-media-img, .ps-canvas .ps-zone-img",
              ".ps-canvas .ps-align-center",
              ".ps-canvas .ps-align-right",
            ].includes(selText);
            if (!isBoilerplate) {
              preservedCustomRules.push(csstree.generate(node));
              hasAdvancedConstructs = true;
            }
          } else if (node.type === "Atrule" && node.name.toLowerCase() === "media") {
            // P4-REC-03: Preserve sanitized responsive @media rules on Code -> Visual round-trip
            const generatedMedia = csstree.generate(node);
            if (
              !generatedMedia.includes("grid-template-columns:1fr") ||
              !generatedMedia.includes(".ps-columns")
            ) {
              preservedCustomRules.push(generatedMedia);
              hasAdvancedConstructs = true;
            }
          }
        });
      }
    } catch {
      // Already sanitized above
    }
  }

  nextDoc.customCss = preservedCustomRules.join("\n\n").slice(0, STUDIO_BUDGETS.maxCssBytes);

  const hasWarnings = diagnostics.some((d) => d.severity === "warning" || d.severity === "error");
  const syncTier: SyncTier = hasWarnings
    ? 4
    : parsedIslands.length > 0
      ? 3
      : hasAdvancedConstructs
        ? 2
        : 1;

  return {
    document: validateProfileLayoutDocument(nextDoc),
    sanitizedHtml: htmlSan.html,
    sanitizedCss: cssSan.css,
    syncTier,
    diagnostics,
    preservedIslandsCount: parsedIslands.length,
    rejected: false,
  };
}

/**
 * SpaceHey / HTML+CSS diagnostic importer:
 * - Detects `<style>` blocks & standalone CSS/HTML
 * - Maps common SpaceHey palette selectors (`body`, `main`, `.profile`, `.heading`, `a`) onto `ProfileLayoutDocumentV1.theme`
 * - Strips external URLs, `@import`, `@font-face`, scripts, forms, and host-override selectors (`nav`, `footer`, `.logout-btn`)
 * - Preserves safe custom styling & reports every single stripped item transparently
 */
export function analyzeSpaceHeyImport(rawInput: string): {
  document: ProfileLayoutDocumentV1;
  html: string;
  css: string;
  report: SpaceHeyImportReport;
} {
  const trimmed = rawInput.trim();
  const doc = createDefaultProfileLayoutDocument();
  const diagnostics: SanitizerDiagnostic[] = [];
  const strippedExternalUrls = new Set<string>();
  const strippedHostOverrides = new Set<string>();

  if (Buffer.byteLength(trimmed, "utf8") > STUDIO_BUDGETS.maxImportBytes) {
    diagnostics.push({
      severity: "error",
      code: "IMPORT_TOO_LARGE",
      message: `Import payload exceeds maximum allowed size (${STUDIO_BUDGETS.maxImportBytes} bytes).`,
      source: "import",
    });
    const generated = generateLayoutSource(doc);
    return {
      document: doc,
      html: generated.html,
      css: generated.css,
      report: {
        detectedFormat: "plain_css",
        preservedRulesCount: 0,
        strippedRulesCount: 0,
        strippedExternalUrls: [],
        strippedHostOverrides: [],
        convertedSectionsCount: doc.sections.length,
        diagnostics,
      },
    };
  }

  // Extract external URLs for diagnostic reporting
  for (const m of trimmed.matchAll(/https?:\/\/[^\s"'()<>]+/gi)) {
    strippedExternalUrls.add(m[0]);
  }

  const hasStyleTag = /<style[\s>]/i.test(trimmed);
  const hasHtmlTags = /<[a-z][\s\S]*>/i.test(trimmed);
  const looksSpaceHey =
    /\.(?:profile-info|blurbs|friends|contact|table-section|general-about|details-table)\b/i.test(
      trimmed,
    );

  const detectedFormat: SpaceHeyImportReport["detectedFormat"] = looksSpaceHey
    ? "spacehey_css"
    : hasStyleTag
      ? "html_css_bundle"
      : hasHtmlTags
        ? "plain_html"
        : "plain_css";

  // Extract all <style> blocks + remaining HTML
  const extractedCssParts: string[] = [];
  let remainingHtml = trimmed;
  if (hasStyleTag) {
    remainingHtml = trimmed.replace(/<style[^>]*>([\s\S]*?)<\/style>/gi, (_m, inner: string) => {
      extractedCssParts.push(inner);
      return "";
    });
  } else if (!hasHtmlTags) {
    extractedCssParts.push(trimmed);
    remainingHtml = "";
  }

  const rawCss = extractedCssParts.join("\n");
  let preservedRulesCount = 0;
  let strippedRulesCount = 0;

  // Map SpaceHey selector semantics to Project Space canonical theme tokens & rewrite safe selectors
  const mappedCssParts: string[] = [];
  if (rawCss.trim()) {
    try {
      const ast = csstree.parse(rawCss, { parseCustomProperty: false });
      if (ast.type === "StyleSheet") {
        ast.children.forEach((node) => {
          if (node.type === "Atrule") {
            strippedRulesCount += 1;
            diagnostics.push({
              severity: "warning",
              code: "IMPORT_ATRULE_STRIPPED",
              message: `Stripped @${node.name} rule during import (external fonts/imports are forbidden).`,
              source: "import",
            });
            return;
          }
          if (node.type !== "Rule" || !node.prelude || node.prelude.type !== "SelectorList") return;
          const selStr = csstree.generate(node.prelude).trim();

          // Detect host navigation / chrome overrides common in SpaceHey layouts
          if (/\b(?:nav|footer|\.top|\.links|\.logout-btn|\.search-wrapper)\b/i.test(selStr)) {
            strippedHostOverrides.add(selStr);
            strippedRulesCount += 1;
            diagnostics.push({
              severity: "warning",
              code: "IMPORT_HOST_OVERRIDE_STRIPPED",
              message: `Stripped host navigation/footer override "${selStr}" (host controls are protected).`,
              source: "import",
            });
            return;
          }

          // Extract canonical theme properties from SpaceHey body / main / .heading / a rules
          const lowSel = selStr.toLowerCase();
          node.block.children.forEach((decl) => {
            if (decl.type !== "Declaration") return;
            const val = csstree.generate(decl.value).trim();
            if (
              (lowSel === "body" || lowSel === "html") &&
              decl.property === "background-color" &&
              SAFE_HEX_COLOR_RE.test(val)
            ) {
              doc.theme.pageBackgroundColor = val;
              preservedRulesCount += 1;
            } else if (
              (lowSel === "body" || lowSel === "main") &&
              decl.property === "color" &&
              SAFE_HEX_COLOR_RE.test(val)
            ) {
              doc.theme.textColor = val;
              preservedRulesCount += 1;
            } else if (
              lowSel === "main" &&
              decl.property === "background-color" &&
              SAFE_HEX_COLOR_RE.test(val)
            ) {
              doc.theme.surfaceColor = val;
              preservedRulesCount += 1;
            } else if (
              (lowSel.includes(".heading") || lowSel.includes(".blurbs")) &&
              decl.property === "background-color" &&
              SAFE_HEX_COLOR_RE.test(val)
            ) {
              doc.theme.accentColor = val;
              preservedRulesCount += 1;
            } else if (lowSel === "a" && decl.property === "color" && SAFE_HEX_COLOR_RE.test(val)) {
              doc.theme.linkColor = val;
              preservedRulesCount += 1;
            } else if (decl.property === "font-family") {
              const matched = matchCuratedFontFromCss(val);
              if (matched) {
                doc.theme.bodyFont = matched;
                preservedRulesCount += 1;
              }
            }
          });

          // Remap common SpaceHey classes into `.ps-section` / `.ps-section-header` and run through AST sanitizer
          const remappedSel = selStr
            .replace(
              /\.(?:blurbs|contact|table-section|general-about|details-table|friends)\b/gi,
              ".ps-section",
            )
            .replace(/\.heading\b/gi, ".ps-section-header");
          const blockText = csstree.generate(node.block);
          if (!/^(?:body|html)$/i.test(remappedSel)) {
            mappedCssParts.push(`${remappedSel} ${blockText}`);
          }
        });
      }
    } catch {
      diagnostics.push({
        severity: "warning",
        code: "IMPORT_CSS_PARTIAL_PARSE",
        message: "Some imported CSS contained syntax errors and could not be converted.",
        source: "import",
      });
    }
  }

  const sanitizedCssRes = sanitizeStudioCss(mappedCssParts.join("\n"));
  diagnostics.push(...sanitizedCssRes.diagnostics);
  doc.customCss = sanitizedCssRes.css;
  preservedRulesCount += sanitizedCssRes.selectorCount;

  if (remainingHtml.trim()) {
    const sanHtml = sanitizeStudioHtml(remainingHtml, { allowPlaceholders: false });
    diagnostics.push(...sanHtml.diagnostics);
    if (sanHtml.html.trim()) {
      doc.advancedCodeIslands.push({
        id: "imported_html_island",
        label: "Imported Custom HTML",
        kind: "html",
        source: sanHtml.html.slice(0, 16_000),
        anchorSectionId: null,
      });
    }
  }

  const generated = generateLayoutSource(doc);
  return {
    document: validateProfileLayoutDocument(doc),
    html: generated.html,
    css: generated.css,
    report: {
      detectedFormat,
      preservedRulesCount,
      strippedRulesCount:
        strippedRulesCount +
        sanitizedCssRes.diagnostics.filter((d) => d.severity === "warning").length,
      strippedExternalUrls: [...strippedExternalUrls],
      strippedHostOverrides: [...strippedHostOverrides],
      convertedSectionsCount: doc.sections.length,
      diagnostics,
    },
  };
}

/**
 * Creates a portable, privacy-redacted export bundle (`PortableLayoutExportV1`).
 * Strips private `mediaId` UUIDs, internal storage keys, `ps-media://` tokens, and internal URLs.
 */
export function buildPortableExport(
  rawDoc: ProfileLayoutDocumentV1,
  sanitizedHtml: string,
  sanitizedCss: string,
): PortableLayoutExportV1 {
  const redactedDoc = validateProfileLayoutDocument(structuredClone(rawDoc));
  redactedDoc.theme.pageBackgroundMediaId = null;
  for (const dec of redactedDoc.decorations) {
    dec.mediaId = null;
  }
  for (const sec of redactedDoc.sections) {
    for (const blk of sec.blocks) {
      if (blk.mediaId) blk.mediaId = null;
    }
    for (const sub of sec.subsections) {
      for (const blk of sub.blocks) {
        if (blk.mediaId) blk.mediaId = null;
      }
    }
  }

  const redactInternalRefs = (s: string) =>
    s
      .replace(/ps-media:\/\/[0-9a-f-]{36}/gi, "ps-media://REDACTED")
      .replace(
        /(?:https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d{2,5})?)?\/v1\/media\/[0-9a-f-]{36}(?:\/file)?(?:\?variant=(?:display|thumb|thumbnail))?/gi,
        "/v1/media/REDACTED",
      )
      .replace(/data-ps-media="[0-9a-f-]{36}"/gi, 'data-ps-media="REDACTED"');

  redactedDoc.customCss = redactInternalRefs(redactedDoc.customCss);
  redactedDoc.advancedCodeIslands = redactedDoc.advancedCodeIslands.map((island) => ({
    ...island,
    source: redactInternalRefs(island.source),
  }));

  return {
    format: "project-space-profile-layout-v1",
    exportedAt: new Date().toISOString(),
    securityPolicyVersion: CURRENT_SECURITY_POLICY_VERSION,
    document: redactedDoc,
    html: redactInternalRefs(sanitizedHtml),
    css: redactInternalRefs(sanitizedCss),
    attributionNotice:
      "Starter retro patterns, palettes, dividers, and stamps are CC0-1.0 Project Space Original Starter Pack assets. Private uploaded media references are redacted from portable exports.",
  };
}
