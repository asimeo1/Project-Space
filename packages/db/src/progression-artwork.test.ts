import { describe, expect, it } from "vitest";
import {
  buildAllProgressionArtworkSpecs,
  getRenderedProgressionArtworkBySlug,
  PHASE9_ACHIEVEMENTS_V1,
  PHASE9_LEADERBOARD_SEEDS,
  PHASE9_RANKS_V1,
  PHASE9_XP_EVENT_RULES_V1,
} from "./phase9-seed.js";

describe("Phase 9 Seed Catalogue & Deterministic Pixel-Art Badge Library", () => {
  it("contains 104 distinct achievements preserving all 8 BLOG-ACHIEVEMENTS verbatim", () => {
    expect(PHASE9_ACHIEVEMENTS_V1.length).toBe(104);
    const slugs = new Set(PHASE9_ACHIEVEMENTS_V1.map((a) => a.slug));
    const names = new Set(PHASE9_ACHIEVEMENTS_V1.map((a) => a.name));
    expect(slugs.size).toBe(104);
    expect(names.size).toBe(104);

    // All 8 preserved BLOG-ACHIEVEMENTS from docs/BLOGS_SPECIFICATION.md §11
    for (const requiredTitle of [
      "First Chapter",
      "Storyteller",
      "The Writer",
      "Reader's Favourite",
      "Conversation Starter",
      "The Archivist",
      "Rising Author",
      "Featured Writer",
    ]) {
      expect(names.has(requiredTitle)).toBe(true);
    }

    expect(PHASE9_RANKS_V1.length).toBe(10);
    expect(PHASE9_LEADERBOARD_SEEDS.length).toBe(7);
    expect(PHASE9_XP_EVENT_RULES_V1.length).toBe(24);
  });

  it("renders all 114 lossless 64x64 PNG pixel-art icons with valid PNG headers and SHA-256 digests", () => {
    const specs = buildAllProgressionArtworkSpecs();
    expect(specs.length).toBe(114); // 10 ranks + 104 achievements

    const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    for (const spec of specs) {
      const rendered = getRenderedProgressionArtworkBySlug(spec.slug);
      expect(rendered).not.toBeNull();
      expect(rendered!.mimeType).toBe("image/png");
      expect(rendered!.width).toBe(64);
      expect(rendered!.height).toBe(64);
      expect(rendered!.png.subarray(0, 8).equals(pngSignature)).toBe(true);
      expect(rendered!.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
  });
});
