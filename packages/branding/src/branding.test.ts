import { describe, expect, it } from "vitest";
import { getDisplayTitle, brandingConfig } from "./index.js";

describe("branding (unit)", () => {
  it("falls back without hardcoding a permanent public brand", () => {
    expect(getDisplayTitle().length).toBeGreaterThan(0);
    expect(JSON.stringify(brandingConfig)).not.toMatch(/SESSION_SECRET|DATABASE_URL|password/i);
  });
});
