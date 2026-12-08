import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

function collectTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectTsFiles(p));
    else if (entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")) out.push(p);
  }
  return out;
}

describe("sandbox package boundary (unit)", () => {
  it("does not import privileged packages", () => {
    const files = collectTsFiles(join(__dirname));
    const imports = files
      .map((f) => readFileSync(f, "utf8"))
      .join("\n")
      .split("\n")
      .filter((line) => /^\s*import\s+/.test(line))
      .join("\n");
    expect(imports).not.toMatch(/@retro-social\/config/);
    expect(imports).not.toMatch(/@retro-social\/db/);
    expect(imports).not.toMatch(/loadServerConfig/);
    expect(imports).not.toMatch(/dangerouslySetInnerHTML/);
  });
});
