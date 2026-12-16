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
    expect(layout).toContain("getMetadataDescription");
    expect(layout).toContain("getDisplayTitle");
    expect(layout).not.toMatch(/internal development shell/i);
    expect(layout).not.toMatch(/Project Space —/);
    const im = readFileSync(
      join(__dirname, "components/messaging/InstantMessengerClient.tsx"),
      "utf8",
    );
    expect(im).toContain("ticketRes.data.wsOrigin");
    expect(im).not.toMatch(/127\.0\.0\.1:3001/);
  });
});
