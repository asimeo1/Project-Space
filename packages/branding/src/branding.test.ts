import { describe, expect, it } from "vitest";
import {
  brandingConfig,
  CANONICAL_PUBLIC_BRAND_NAME,
  formatBrandCopy,
  getDisplayTitle,
  getMetadataDescription,
  resolveBrandAsset,
} from "./index.js";
import { BRAND_THEME_KEYS } from "./assets.js";

describe("branding (unit)", () => {
  it("falls back to the canonical public name Weblune and keeps env override support", () => {
    expect(getDisplayTitle()).toBe(
      brandingConfig.displayName.trim() || CANONICAL_PUBLIC_BRAND_NAME,
    );
    expect(getDisplayTitle().length).toBeGreaterThan(0);
    expect(getMetadataDescription()).not.toMatch(/internal development shell/i);
    expect(formatBrandCopy("Support {brand}")).toContain(getDisplayTitle());
    expect(JSON.stringify(brandingConfig)).not.toMatch(/SESSION_SECRET|DATABASE_URL|password/i);
  });

  it("resolves brand assets for all 12 themes with a deterministic text fallback", () => {
    expect(BRAND_THEME_KEYS).toHaveLength(12);
    for (const themeKey of BRAND_THEME_KEYS) {
      const resolved = resolveBrandAsset({
        themeKey,
        role: "wordmark",
        contrast: "auto",
        viewport: "desktop",
        brandName: "Weblune",
      });
      expect(resolved.kind).toBe("text");
      if (resolved.kind === "text") {
        expect(resolved.text).toBe("Weblune");
        expect(resolved.reason).toBe("missing_asset");
      }
    }
    const unknown = resolveBrandAsset({
      themeKey: "not-a-theme",
      role: "compactMark",
      brandName: "Weblune",
    });
    expect(unknown.kind).toBe("text");
    if (unknown.kind === "text") expect(unknown.reason).toBe("unknown_theme");
  });
});
