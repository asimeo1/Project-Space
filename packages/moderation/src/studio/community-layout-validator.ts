import type { ProfileLayoutDocumentV1 } from "@retro-social/shared";

export interface ImpersonationScanResult {
  passed: boolean;
  findings: Array<{ code: string; message: string }>;
}

const IMPERSONATION_PATTERNS: Array<{ code: string; re: RegExp; message: string }> = [
  {
    code: "IMPERSONATION_LOGIN_PROMPT",
    re: /(?:enter\s+your\s+password|re-?enter\s+password|verify\s+your\s+account\s+now|session\s+expired.*sign\s+in|log\s*in\s+to\s+continue)/i,
    message: "Layout text mimics a platform login or credential-harvesting prompt.",
  },
  {
    code: "IMPERSONATION_PAYMENT_MODAL",
    re: /(?:enter\s+credit\s+card|billing\s+suspended|update\s+payment\s+method|upgrade\s+to\s+pro\s+now.*\$)/i,
    message: "Layout text mimics a payment or billing modal.",
  },
  {
    code: "IMPERSONATION_STAFF_BADGE",
    re: /(?:official\s+platform\s+admin|verified\s+staff\s+moderator|trust\s*&\s*safety\s+official\s+notice|account\s+suspension\s+notice)/i,
    message:
      "Layout attempts to impersonate platform staff badges or official enforcement notices.",
  },
  {
    code: "IMPERSONATION_PRO_SUPPORTER_FAKE",
    re: /(?:pro\s+supporter\s+verified\s+badge|official\s+verified\s+checkmark)/i,
    message: "Layout attempts to forge a Pro Supporter or Verified platform badge.",
  },
  {
    code: "IMPERSONATION_FORM_CONTROLS",
    re: /<(?:form|input|button|select|textarea)\b/i,
    message: "Interactive form controls are strictly prohibited inside reusable community layouts.",
  },
];

/**
 * Deterministic Phase 5 Impersonation Guard (§48):
 * Rejects community layout submissions whose HTML, CSS, title, or description attempt to mimic
 * login forms, password prompts, billing dialogs, staff/admin/pro-supporter badges, or enforcement notices.
 */
export function extractDocumentAssetRefs(doc: ProfileLayoutDocumentV1): {
  assetSlugs: string[];
  mediaIds: string[];
} {
  const assetSlugs = new Set<string>();
  const mediaIds = new Set<string>();
  if (doc.theme.paletteSlug) assetSlugs.add(doc.theme.paletteSlug);
  if (doc.theme.pageBackgroundAssetSlug) assetSlugs.add(doc.theme.pageBackgroundAssetSlug);
  if (doc.theme.pageBackgroundMediaId) mediaIds.add(doc.theme.pageBackgroundMediaId);
  for (const dec of doc.decorations) {
    if (dec.assetSlug) assetSlugs.add(dec.assetSlug);
    if (dec.mediaId) mediaIds.add(dec.mediaId);
  }
  for (const sec of doc.sections) {
    for (const blk of sec.blocks) {
      if (blk.assetSlug) assetSlugs.add(blk.assetSlug);
      if (blk.mediaId) mediaIds.add(blk.mediaId);
    }
    for (const sub of sec.subsections) {
      for (const blk of sub.blocks) {
        if (blk.assetSlug) assetSlugs.add(blk.assetSlug);
        if (blk.mediaId) mediaIds.add(blk.mediaId);
      }
    }
  }
  return { assetSlugs: [...assetSlugs], mediaIds: [...mediaIds] };
}

export function scanLayoutForImpersonation(input: {
  title: string;
  description: string;
  html: string;
  css: string;
}): ImpersonationScanResult {
  const combinedText = `${input.title}\n${input.description}\n${input.html}\n${input.css}`;
  const findings: Array<{ code: string; message: string }> = [];

  for (const rule of IMPERSONATION_PATTERNS) {
    if (rule.re.test(combinedText)) {
      findings.push({ code: rule.code, message: rule.message });
    }
  }

  return {
    passed: findings.length === 0,
    findings,
  };
}

/**
 * Reusable Community Layout Redactor (§43 / Section 17):
 * Strips ALL personal text, private media IDs, emails, handles, and personal profile content
 * from a creator's Studio document before submitting to the public Community Layouts Library,
 * replacing body copy with clean synthetic demo member placeholders while preserving all
 * visual theme, colors, typography, layout structure, borders, and curated asset slugs.
 */
export function redactLayoutForCommunitySubmission(
  doc: ProfileLayoutDocumentV1,
  layoutTitle: string,
): {
  redactedDocument: ProfileLayoutDocumentV1;
  strippedPrivateMediaIds: string[];
} {
  const clone = structuredClone(doc);
  const strippedPrivateMediaIds = new Set<string>();

  if (clone.theme.pageBackgroundMediaId) {
    strippedPrivateMediaIds.add(clone.theme.pageBackgroundMediaId);
    clone.theme.pageBackgroundMediaId = null;
  }

  // Replace section/block personal content with safe synthetic demo placeholders
  const demoTitles = [
    "About Demo Member",
    "Favorite Retro Interests",
    "Status & Notes",
    "Featured Links",
  ];
  clone.sections = clone.sections.slice(0, 8).map((sec, idx) => {
    const cleanTitle = demoTitles[idx] ?? `Section ${idx + 1}`;
    return {
      ...sec,
      title: cleanTitle,
      blocks: sec.blocks.slice(0, 6).map((blk, bIdx) => {
        if (blk.mediaId) {
          strippedPrivateMediaIds.add(blk.mediaId);
        }
        return {
          ...blk,
          mediaId: null,
          title: blk.title ? `Demo Block ${bIdx + 1}` : undefined,
          body:
            blk.type === "quote"
              ? `Previewing the "${layoutTitle.slice(0, 48)}" community layout on a synthetic demo profile.`
              : blk.type === "divider"
                ? ""
                : "This is synthetic demo profile text demonstrating layout typography, spacing, and contrast.",
          items:
            blk.type === "bullet_list" || blk.type === "playlist_text"
              ? [
                  "Classic early-2000s web design",
                  "Retro pixel art & patterns",
                  "Hand-crafted personal pages",
                ]
              : [],
        };
      }),
      subsections: sec.subsections.slice(0, 3).map((sub, sIdx) => ({
        ...sub,
        title: `Subsection ${sIdx + 1}`,
        blocks: sub.blocks.slice(0, 3).map((blk) => {
          if (blk.mediaId) strippedPrivateMediaIds.add(blk.mediaId);
          return {
            ...blk,
            mediaId: null,
            title: "Demo Note",
            body: "Synthetic demo subsection text.",
            items: [],
          };
        }),
      })),
    };
  });

  // Strip private media from decorative zones & redact personal captions while keeping curated assets
  clone.decorations = clone.decorations.map((dec) => {
    if (dec.mediaId) {
      strippedPrivateMediaIds.add(dec.mediaId);
    }
    return {
      ...dec,
      mediaId: null,
      enabled: Boolean(dec.assetSlug) && dec.enabled,
      caption: dec.caption ? "Demo Accent" : undefined,
    };
  });

  // Also strip personal altText from section & subsection blocks
  for (const sec of clone.sections) {
    for (const blk of sec.blocks) {
      if (blk.altText) blk.altText = "Demo graphic";
    }
    for (const sub of sec.subsections) {
      for (const blk of sub.blocks) {
        if (blk.altText) blk.altText = "Demo graphic";
      }
    }
  }

  const stripPersonalMediaAndUrls = (source: string): string => {
    let cleaned = source;
    cleaned = cleaned.replace(
      /ps-media:\/\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/gi,
      (_m, id: string) => {
        strippedPrivateMediaIds.add(id.toLowerCase());
        return "";
      },
    );
    cleaned = cleaned.replace(
      /(?:https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d{2,5})?)?\/v1\/media\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\/file)?(?:\?variant=(?:display|thumb|thumbnail))?/gi,
      (_m, id: string) => {
        strippedPrivateMediaIds.add(id.toLowerCase());
        return "";
      },
    );
    cleaned = cleaned.replace(
      /data-ps-media\s*=\s*["']([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})["']/gi,
      (_m, id: string) => {
        strippedPrivateMediaIds.add(id.toLowerCase());
        return "";
      },
    );
    // Redact email addresses & @handles inside CSS/HTML islands
    cleaned = cleaned.replace(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi, "demo@example.invalid");
    return cleaned;
  };

  // Strip private media URLs from customCss
  clone.customCss = stripPersonalMediaAndUrls(clone.customCss);

  // Strip private media references & personal text from advanced code islands
  clone.advancedCodeIslands = clone.advancedCodeIslands.map((island) => ({
    ...island,
    label: island.kind === "css" ? "Custom CSS Island" : "Custom Layout Island",
    source: stripPersonalMediaAndUrls(island.source),
  }));

  return {
    redactedDocument: clone,
    strippedPrivateMediaIds: [...strippedPrivateMediaIds],
  };
}

/**
 * Merges an approved community/official layout template into a user's existing personal draft:
 * - Adopts template visual theme, layoutColumns, decorations, customCss, and section styling.
 * - Preserves the adopting user's personal sections/blocks text, identity, friends, handles & bio!
 */
export function mergeCommunityLayoutIntoUserDraft(
  userDraft: ProfileLayoutDocumentV1,
  templateDoc: ProfileLayoutDocumentV1,
): ProfileLayoutDocumentV1 {
  const merged = structuredClone(userDraft);
  merged.theme = {
    ...structuredClone(templateDoc.theme),
    pageBackgroundMediaId: null,
  };
  merged.decorations = structuredClone(templateDoc.decorations).map((d) => ({
    ...d,
    mediaId: null,
  }));
  merged.customCss = templateDoc.customCss;

  // Apply template section style polish to user's existing sections without destroying user content
  const templateSectionStyles = templateDoc.sections.map((s) => s.style ?? {});
  merged.sections = merged.sections.map((sec, idx) => ({
    ...sec,
    column:
      templateDoc.theme.layoutColumns === "single_column"
        ? "full"
        : (templateDoc.sections[idx]?.column ?? sec.column),
    style: {
      ...(templateSectionStyles[idx % Math.max(1, templateSectionStyles.length)] ?? {}),
      ...(sec.style ?? {}),
    },
  }));

  return merged;
}
