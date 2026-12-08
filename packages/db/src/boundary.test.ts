import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("@retro-social/db package boundary", () => {
  it("does not re-export createDb from the root entry", () => {
    const src = readFileSync(new URL("./index.ts", import.meta.url), "utf8");
    expect(src).not.toMatch(/createDb/);
    expect(src).toMatch(/db\/client/);
  });

  it("keeps web and sandbox free of db client imports", () => {
    const webPkg = readFileSync(new URL("../../../apps/web/package.json", import.meta.url), "utf8");
    const sandboxPkg = readFileSync(
      new URL("../../../apps/sandbox-renderer/package.json", import.meta.url),
      "utf8",
    );
    expect(webPkg).not.toMatch(/@retro-social\/db/);
    expect(sandboxPkg).not.toMatch(/@retro-social\/db/);
  });
});
