import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

describe("web package boundary (unit)", () => {
  it("does not import server-only config entry from app sources", () => {
    const page = readFileSync(join(__dirname, "app/page.tsx"), "utf8");
    const layout = readFileSync(join(__dirname, "app/layout.tsx"), "utf8");
    const combined = page + layout;
    expect(combined).not.toMatch(/@retro-social\/config(?!\/public)/);
    expect(combined).not.toMatch(/loadServerConfig/);
    expect(combined).not.toMatch(/SESSION_SECRET|DATABASE_URL/);
  });
});
