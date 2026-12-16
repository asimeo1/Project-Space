import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  evaluateCelebrationEligibility,
  FEASIBILITY_SLICE_THEME_KEYS,
  getCompatibleCustomizationOptions,
  getDefaultAppearancePreferences,
  OFFICIAL_ENVIRONMENTS,
  OFFICIAL_THEMES,
  parseAppearanceCookie,
  PROVISIONAL_TOTAL_ASSET_CAPACITY,
  resolveGuestVsAccountPreferences,
  serializeAppearanceCookie,
  THEME_FONT_REGISTRY,
  THEME_KEYS,
  ThemeAssetBriefV1Schema,
  validateAndResolveAppearance,
} from "./index.js";
import { computeSha256Hex, validateSafeSvg, validateThemeAssetBinary } from "./server.js";

describe("@retro-social/themes registry & contracts", () => {
  it("registers all 12 free provisional themes, 5 feasibility slice themes, and 49 environments", () => {
    expect(OFFICIAL_THEMES).toHaveLength(12);
    expect(THEME_KEYS).toHaveLength(12);
    expect(OFFICIAL_THEMES.find((theme) => theme.key === "classic")?.workingName).toBe(
      "Weblune Classic",
    );
    expect(
      OFFICIAL_THEMES.filter((theme) => theme.key !== "classic").map((theme) => theme.workingName),
    ).toEqual([
      "Cyberwave 2000",
      "Aero Paradise",
      "Metro Pulse",
      "Soft Club 99",
      "Sugar.exe",
      "Midnight Scene",
      "Liquid Chrome",
      "Virtual Sunset",
      "Terminal 86",
      "Tokyo Pocket",
      "Jelly Hardware",
    ]);
    expect(FEASIBILITY_SLICE_THEME_KEYS).toEqual([
      "classic",
      "cyberwave",
      "aero-paradise",
      "metro-pulse",
      "sugar-exe",
    ]);
    expect(OFFICIAL_ENVIRONMENTS).toHaveLength(49);
    expect(PROVISIONAL_TOTAL_ASSET_CAPACITY).toBe(5200);

    for (const theme of OFFICIAL_THEMES) {
      expect(theme.isFree).toBe(true);
      expect(theme.approvedForProduction).toBe(false);
      expect(theme.soundPack.enabledByDefault).toBe(false);
      expect(theme.motionLanguage.maxFlashHz).toBeLessThanOrEqual(3);
    }
  });

  it("includes verified open-license fonts and separate modern accessibility font alternatives", () => {
    const a11yFonts = THEME_FONT_REGISTRY.filter((f) => f.isAccessibilityAlternative);
    expect(a11yFonts.length).toBeGreaterThanOrEqual(2);
    expect(a11yFonts.map((f) => f.key)).toContain("atkinson-hyperlegible");
    expect(a11yFonts.map((f) => f.key)).toContain("lexend");
    for (const f of THEME_FONT_REGISTRY) {
      expect(f.commercialUseVerified).toBe(true);
      expect(f.licenseSpdx.length).toBeGreaterThan(2);
    }
  });

  it("blocks cross-theme mixing and polarity-breaking overlay/background combinations", () => {
    // Cyberwave vectorheart-lab is a light environment; dark-only overlay must be excluded
    const lightOverlays = getCompatibleCustomizationOptions(
      "cyberwave",
      "vectorheart-lab",
      "overlay",
    );
    expect(lightOverlays.every((o) => o.polarity === "light" || o.polarity === "neutral")).toBe(
      true,
    );

    // Cross-theme background mixing is rejected and safely corrected
    const res = validateAndResolveAppearance({
      themeKey: "cyberwave",
      environmentKey: "expansions-slate",
      backgroundKey: "sugar-exe-bg-ichigo-exe",
      ornamentPackKey: "metro-pulse-orn-full",
    });
    expect(res.effective.themeKey).toBe("cyberwave");
    expect(res.effective.backgroundKey).toBe("cyberwave-bg-expansions-slate");
    expect(res.effective.ornamentPackKey).toBe("cyberwave-orn-full");
    expect(res.adjustedFields).toContain("backgroundKey");
    expect(res.adjustedFields).toContain("ornamentPackKey");
  });

  it("falls back disabled/revoked themes to Classic while preserving independent accessibility overrides", () => {
    const res = validateAndResolveAppearance(
      {
        themeKey: "cyberwave",
        environmentKey: "expansions-slate",
        bodyFontKey: "atkinson-hyperlegible",
        headingFontKey: "lexend",
        textScale: "125",
        reducedMotionMode: "reduced",
        highContrastMode: "enhanced",
      },
      {
        themeAvailability: { cyberwave: "revoked" },
      },
    );
    expect(res.fellBackToDefault).toBe(true);
    expect(res.effective.themeKey).toBe("classic");
    expect(res.effective.environmentKey).toBe("portal-daylight");
    expect(res.accessibilityPreserved).toBe(true);
    expect(res.effective.textScale).toBe("125");
    expect(res.effective.reducedMotionMode).toBe("reduced");
    expect(res.effective.highContrastMode).toBe("enhanced");
    expect(res.effective.bodyFontKey).toBe("atkinson-hyperlegible");
    expect(res.effective.headingFontKey).toBe("lexend");
  });

  it("resolves guest vs account appearance conflicts deterministically", () => {
    const accountSaved = {
      ...getDefaultAppearancePreferences("aero-paradise"),
      environmentKey: "coral-reef-aquarium",
    };
    const guestChoice = {
      ...getDefaultAppearancePreferences("metro-pulse"),
    };

    const conflictRes = resolveGuestVsAccountPreferences({
      accountPreferences: accountSaved,
      accountHasCustomSaved: true,
      guestPreferences: guestChoice,
    });
    expect(conflictRes.winner).toBe("account");
    expect(conflictRes.hasConflict).toBe(true);
    expect(conflictRes.effective.themeKey).toBe("aero-paradise");

    const adoptRes = resolveGuestVsAccountPreferences({
      accountPreferences: getDefaultAppearancePreferences("classic"),
      accountHasCustomSaved: false,
      guestPreferences: guestChoice,
    });
    expect(adoptRes.winner).toBe("guest_adopted");
    expect(adoptRes.effective.themeKey).toBe("metro-pulse");
  });

  it("round-trips compact SSR appearance cookie safely", () => {
    const prefs = {
      ...getDefaultAppearancePreferences("sugar-exe"),
      environmentKey: "lace-gingham-sozai",
      textScale: "110" as const,
      highContrastMode: "enhanced" as const,
      soundEffectsEnabled: false,
    };
    const cookie = serializeAppearanceCookie(prefs);
    const parsed = parseAppearanceCookie(cookie);
    expect(parsed.effective.themeKey).toBe("sugar-exe");
    expect(parsed.effective.environmentKey).toBe("lace-gingham-sozai");
    expect(parsed.effective.textScale).toBe("110");
    expect(parsed.effective.highContrastMode).toBe("enhanced");
    expect(parsed.effective.soundEffectsEnabled).toBe(false);
  });

  it("validates magic-byte MIME, SHA-256 digests, and blocks unsafe SVG payloads", () => {
    const pngHeader = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);
    const digest = computeSha256Hex(pngHeader);
    expect(
      validateThemeAssetBinary(pngHeader, { expectedMime: "image/png", expectedSha256: digest })
        .valid,
    ).toBe(true);
    expect(validateThemeAssetBinary(pngHeader, { expectedMime: "image/webp" }).valid).toBe(false);

    const safeSvg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" fill="#2F5AA0"/></svg>';
    expect(validateSafeSvg(safeSvg).safe).toBe(true);

    const maliciousSvg = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';
    expect(validateSafeSvg(maliciousSvg).safe).toBe(false);
    const foreignSvg =
      '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><div/></foreignObject></svg>';
    expect(validateSafeSvg(foreignSvg).safe).toBe(false);
    const remoteSvg =
      '<svg xmlns="http://www.w3.org/2000/svg"><image href="https://evil.example/x.png"/></svg>';
    expect(validateSafeSvg(remoteSvg).safe).toBe(false);
  });

  it("enforces state-truthful celebration contracts and rejects HTTP 200/201 alone", () => {
    // HTTP 200 alone MUST NEVER trigger celebration
    const blocked = evaluateCelebrationEligibility({
      httpStatus: 200,
      receipt: { status: "pending", ok: true },
    });
    expect(blocked.allowed).toBe(false);
    expect(blocked.mode).toBe("blocked");

    // Provider-neutral confirmed settlement (no webhook requirement forced on all providers)
    const settled = evaluateCelebrationEligibility({
      httpStatus: 200,
      receipt: {
        kind: "supporter_entitlement_settled_future",
        domainConfirmed: true,
        settlementState: "confirmed_settled",
        verificationMethod: "provider_server_poll_verified",
        entitlementActive: true,
        settlementReferenceId: "settle_ref_987654",
        settledAt: "2026-12-11T00:00:00Z",
      },
    });
    expect(settled.allowed).toBe(true);
    expect(settled.mode).toBe("animated");

    // Reduced motion degrades gracefully to static accessible confirmation
    const reduced = evaluateCelebrationEligibility(
      {
        httpStatus: 200,
        receipt: {
          kind: "rank_advanced",
          domainConfirmed: true,
          previousRankKey: "guestbook_signer",
          newRankKey: "regular_poster",
          levelReached: 5,
          reconciledAt: "2026-12-11T00:00:00Z",
        },
      },
      { reducedMotionMode: "reduced", interactionAnimationsEnabled: true },
    );
    expect(reduced.allowed).toBe(true);
    expect(reduced.mode).toBe("static_accessible");
  });

  it("validates 20-field production-grade asset briefs and rejects generic short descriptions", () => {
    const invalid = ThemeAssetBriefV1Schema.safeParse({
      schemaVersion: "1.0.0",
      assetId: "bad-01",
      visualDescription: "cute pink ornament",
    });
    expect(invalid.success).toBe(false);
  });

  it("supports 9-slice frames, sprite sheets, transparent artwork, and 11-anchor integrated ornaments", async () => {
    const {
      NineSliceSpecSchema,
      OrnamentAnchorSchema,
      SpriteSheetSpecSchema,
      ThemeAssetRecordSchema,
    } = await import("./schemas.js");

    expect(
      NineSliceSpecSchema.safeParse({ top: 24, right: 24, bottom: 24, left: 24, repeat: "stretch" })
        .success,
    ).toBe(true);
    expect(
      SpriteSheetSpecSchema.safeParse({
        frameWidth: 16,
        frameHeight: 16,
        frameCount: 6,
        columns: 6,
        fps: 6,
        pixelArt: true,
        staticFallbackFrame: 0,
      }).success,
    ).toBe(true);
    expect(OrnamentAnchorSchema.safeParse("panel_crest_overflow").success).toBe(true);
    expect(OrnamentAnchorSchema.safeParse("hanging_charm").success).toBe(true);

    const parsed = ThemeAssetRecordSchema.safeParse({
      assetKey: "cyberwave-steel-frame",
      themeKey: "cyberwave",
      environmentKey: null,
      category: "frame",
      department: "global",
      slot: "panel_frame_9slice",
      mimeType: "image/webp",
      sha256: "a".repeat(64),
      byteLength: 14200,
      width: 96,
      height: 96,
      altText: "",
      decorative: true,
      licenseSpdx: "Project-Space-Original",
      provenanceSummary: "Blender bpy PBR steel render",
      productionLane: "lane_a_3d_pbr",
      countsAsDistinctOriginal: true,
      visualReviewStatus: "pending_owner_review",
      availabilityStatus: "active",
      cachePolicy: "content_addressed_manifest",
      publicUrl: "/theme-assets/cyberwave/steel-frame.webp",
      transparencyMode: "alpha_8bit",
      ornamentAnchor: "frame_wrap",
      nineSlice: { top: 24, right: 24, bottom: 24, left: 24, fill: false, repeat: "stretch" },
    });
    expect(parsed.success).toBe(true);
  });

  it("enforces Metro Pulse approved black/dark-green/light-green palette regression guard across CSS", () => {
    const repoRoot = path.resolve(import.meta.dirname, "../../..");
    const filesToCheck = [
      path.join(repoRoot, "packages/themes/src/styles/themes.css"),
      path.join(repoRoot, "apps/web/src/app/globals.css"),
    ];

    const forbiddenHexes = [
      "#b81967",
      "#ff7ac0",
      "#ff3b9a",
      "#ff85c1",
      "#ff99cc",
      "#5ce6ff",
      "#22d3ee",
      "#1f1733",
      "#353d5c",
      "#261433",
      "#2b1026",
      "#421232",
    ];

    const violations: string[] = [];

    for (const filePath of filesToCheck) {
      const css = readFileSync(filePath, "utf8");
      const blockRe = /([^{}]*html\[data-theme="metro-pulse"\][^{}]*)\{([^}]*)\}/gi;
      let match: RegExpExecArray | null;
      while ((match = blockRe.exec(css)) !== null) {
        const selector = (match[1] ?? "").trim();
        const body = match[2] ?? "";

        // Skip shared multi-theme gold/silver/bronze metallic supporter rank slots
        if (/retro-supporter-slot-[123]/.test(selector) && selector.includes(",")) {
          continue;
        }

        const lowerBody = body.toLowerCase();
        for (const bad of forbiddenHexes) {
          if (lowerBody.includes(bad)) {
            violations.push(
              `${path.basename(filePath)} (${selector}): forbidden Metro accent ${bad}`,
            );
          }
        }

        // Verify every hex color in Metro Pulse declarations (excluding accessible semantic
        // danger/warning/error states) stays strictly within the approved black / dark-green / light-green hue envelope.
        for (const line of body.split(";")) {
          if (/--(?:color-danger|ps-btn-danger-|ps-status-(?:warning|error)-)/i.test(line)) {
            continue;
          }
          const hexMatches = line.match(/#[0-9a-f]{6}\b/gi) ?? [];
          for (const hex of hexMatches) {
            const r = parseInt(hex.slice(1, 3), 16);
            const g = parseInt(hex.slice(3, 5), 16);
            const b = parseInt(hex.slice(5, 7), 16);
            const isNeutral = Math.max(r, g, b) - Math.min(r, g, b) <= 12;
            const isGreenDominant = g >= r && g >= b;
            if (!isNeutral && !isGreenDominant) {
              violations.push(
                `${path.basename(filePath)} (${selector}): non-green Metro color ${hex} in "${line.trim()}"`,
              );
            }
          }
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
