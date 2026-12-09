import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";
import * as rootExports from "./index.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

interface WorkspaceManifest {
  name: string;
  dir: string;
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
}

function loadWorkspaceManifests(): Map<string, WorkspaceManifest> {
  const result = new Map<string, WorkspaceManifest>();
  for (const parent of ["apps", "packages"]) {
    const parentDir = path.join(REPO_ROOT, parent);
    for (const entry of readdirSync(parentDir)) {
      const pkgPath = path.join(parentDir, entry, "package.json");
      try {
        const raw = JSON.parse(readFileSync(pkgPath, "utf8")) as {
          name?: string;
          dependencies?: Record<string, string>;
          devDependencies?: Record<string, string>;
        };
        if (raw.name) {
          result.set(raw.name, {
            name: raw.name,
            dir: path.join(parentDir, entry),
            dependencies: raw.dependencies ?? {},
            devDependencies: raw.devDependencies ?? {},
          });
        }
      } catch {
        // ignore non-package directories
      }
    }
  }
  return result;
}

function collectTransitiveRuntimeDeps(
  pkgName: string,
  manifests: Map<string, WorkspaceManifest>,
  visited = new Set<string>(),
): Set<string> {
  const pkg = manifests.get(pkgName);
  if (!pkg) return visited;
  for (const dep of Object.keys(pkg.dependencies)) {
    if (!visited.has(dep)) {
      visited.add(dep);
      if (manifests.has(dep)) {
        collectTransitiveRuntimeDeps(dep, manifests, visited);
      }
    }
  }
  return visited;
}

function walkSourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "dist" || entry === ".next") continue;
    const full = path.join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      files.push(...walkSourceFiles(full));
    } else if (/\.(?:ts|tsx|js|jsx|mjs|cjs)$/.test(entry)) {
      files.push(full);
    }
  }
  return files;
}

describe("P1B-08 enforceable package & import boundaries", () => {
  it("does not expose server DB clients, transactions, token writers, seeds, or test utils at root @retro-social/db", () => {
    const exportedKeys = Object.keys(rootExports);
    for (const forbidden of [
      "createDb",
      "withTransaction",
      "consumeAccountToken",
      "recordAuditLog",
      "recordSecurityEvent",
      "enqueueOutboxEvent",
      "applyMigrations",
      "resetTestDatabase",
      "truncateAllAppTables",
      "seedDevelopment",
      "provisionDatabaseRoles",
    ]) {
      expect(exportedKeys).not.toContain(forbidden);
    }
  });

  it("verifies zero direct or transitive runtime dependency on @retro-social/db, pg, or drizzle-orm in browser/sandbox/shared packages", () => {
    const manifests = loadWorkspaceManifests();
    const restrictedPackages = [
      "@retro-social/web",
      "@retro-social/sandbox-renderer",
      "@retro-social/shared",
      "@retro-social/branding",
      "@retro-social/design-tokens",
    ];

    for (const pkgName of restrictedPackages) {
      const pkg = manifests.get(pkgName);
      expect(pkg, `Missing workspace manifest for ${pkgName}`).toBeDefined();
      const transitive = collectTransitiveRuntimeDeps(pkgName, manifests);
      expect(
        transitive.has("@retro-social/db"),
        `${pkgName} transitively depends on @retro-social/db`,
      ).toBe(false);
      expect(transitive.has("pg"), `${pkgName} transitively depends on pg`).toBe(false);
      expect(transitive.has("drizzle-orm"), `${pkgName} transitively depends on drizzle-orm`).toBe(
        false,
      );
    }
  });

  it("verifies no source file in web, sandbox-renderer, or shared packages imports DB modules via package or relative path", () => {
    const forbiddenImportRe =
      /(?:from\s+["']|import\s*\(\s*["']|require\s*\(\s*["'])(?:@retro-social\/db|pg(?:\/|$)|drizzle-orm|[^"']*packages\/db)/;

    for (const relDir of [
      "apps/web/src",
      "apps/sandbox-renderer/src",
      "packages/shared/src",
      "packages/branding/src",
      "packages/design-tokens/src",
    ]) {
      const files = walkSourceFiles(path.join(REPO_ROOT, relDir));
      for (const file of files) {
        const content = readFileSync(file, "utf8");
        expect(forbiddenImportRe.test(content), `Forbidden DB import found in ${file}`).toBe(false);
      }
    }
  });

  it("proves ESLint no-restricted-imports catches prohibited direct, relative, indirect, and prod-seed/test-util imports", async () => {
    const eslint = new ESLint({
      cwd: REPO_ROOT,
      overrideConfigFile: path.join(REPO_ROOT, "eslint.config.js"),
    });

    const negativeCases: Array<{ filePath: string; code: string; desc: string }> = [
      {
        desc: "apps/web direct import of @retro-social/db/client",
        filePath: path.join(REPO_ROOT, "apps/web/src/__boundary_violation__.ts"),
        code: `import { createDb } from "@retro-social/db/client";\nexport const x = createDb;\n`,
      },
      {
        desc: "apps/web relative-path bypass into packages/db",
        filePath: path.join(REPO_ROOT, "apps/web/src/__boundary_rel_violation__.ts"),
        code: `import { createDb } from "../../../packages/db/src/client.js";\nexport const x = createDb;\n`,
      },
      {
        desc: "apps/web import of server-only @retro-social/config",
        filePath: path.join(REPO_ROOT, "apps/web/src/__boundary_cfg_violation__.ts"),
        code: `import { loadServerConfig } from "@retro-social/config";\nexport const x = loadServerConfig;\n`,
      },
      {
        desc: "apps/sandbox-renderer import of pg",
        filePath: path.join(REPO_ROOT, "apps/sandbox-renderer/src/__boundary_pg_violation__.ts"),
        code: `import pg from "pg";\nexport const x = pg;\n`,
      },
      {
        desc: "packages/shared indirect exposure of @retro-social/db",
        filePath: path.join(REPO_ROOT, "packages/shared/src/__boundary_shared_violation__.ts"),
        code: `export * from "@retro-social/db";\n`,
      },
      {
        desc: "apps/api production code importing @retro-social/db/test-utils",
        filePath: path.join(REPO_ROOT, "apps/api/src/__boundary_test_utils_violation__.ts"),
        code: `import { truncateAllAppTables } from "@retro-social/db/test-utils";\nexport const x = truncateAllAppTables;\n`,
      },
      {
        desc: "apps/worker production code importing @retro-social/db/seed",
        filePath: path.join(REPO_ROOT, "apps/worker/src/__boundary_seed_violation__.ts"),
        code: `import { seedDevelopment } from "@retro-social/db/seed";\nexport const x = seedDevelopment;\n`,
      },
    ];

    for (const testCase of negativeCases) {
      const results = await eslint.lintText(testCase.code, { filePath: testCase.filePath });
      const ruleIds = results.flatMap((r) => r.messages.map((m) => m.ruleId));
      expect(
        ruleIds,
        `Expected ESLint no-restricted-imports violation for: ${testCase.desc}`,
      ).toContain("no-restricted-imports");
    }
  });
});
