import { describe, expect, it } from "vitest";
import { validateCommunityThemeConfig } from "./community-theme-validator.js";

describe("Phase 8 community declarative theme validator", () => {
  it("accepts safe curated colors, fonts, and asset slugs", () => {
    const res = validateCommunityThemeConfig({
      backgroundColor: "#eef3fa",
      headerColor: "#003399",
      accentColor: "#ffcc00",
      textColor: "#111111",
      borderColor: "#6688aa",
      fontKey: "courier_new",
      backgroundAssetSlug: "bg_retro_grid_001",
      borderStyle: "ridge",
    });
    expect(res.valid).toBe(true);
    expect(res.referencedAssetSlugs).toEqual(["bg_retro_grid_001"]);
  });

  it("rejects raw CSS injection, unknown keys, javascript URLs, and invalid colors", () => {
    const res = validateCommunityThemeConfig({
      backgroundColor: "url(javascript:alert(1))",
      customCss: ".protected { display: none !important; }",
      emblemAssetSlug: "../etc/passwd",
    });
    expect(res.valid).toBe(false);
    expect(res.errors.length).toBeGreaterThanOrEqual(2);
  });
});
