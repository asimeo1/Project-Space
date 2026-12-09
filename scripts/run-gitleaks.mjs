#!/usr/bin/env node
/**
 * Pinned dedicated secret-scanning runner (P1B-10).
 *
 * - Installs Gitleaks v8.28.0 verified against official SHA-256 release checksums.
 * - Fails closed if download, checksum verification, or scanner execution fails.
 * - Never falls back to a regex scan.
 * - Always runs with `--redact` so discovered secret values are never printed in CI logs.
 * - Scans both Git commit history and working directory files.
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const GITLEAKS_VERSION = "8.28.0";

const RELEASE_ASSETS = {
  "linux-x64": {
    filename: `gitleaks_${GITLEAKS_VERSION}_linux_x64.tar.gz`,
    sha256: "a65b5253807a68ac0cafa4414031fd740aeb55f54fb7e55f386acb52e6a840eb",
  },
  "linux-arm64": {
    filename: `gitleaks_${GITLEAKS_VERSION}_linux_arm64.tar.gz`,
    sha256: "eff65261156100e5d94a6b3dec313d532fddfe19ae1590bf7a2b4f2699128356",
  },
  "darwin-arm64": {
    filename: `gitleaks_${GITLEAKS_VERSION}_darwin_arm64.tar.gz`,
    sha256: "d942f3ad147250c9edbaab3fed9e482f98d3b59ba10ae97b8d75647e3ade492c",
  },
  "darwin-x64": {
    filename: `gitleaks_${GITLEAKS_VERSION}_darwin_x64.tar.gz`,
    sha256: "edf5a507008b0d2ef4959575772772770586409c1f6f74dabf19cbe7ec341ced",
  },
};

function getPlatformKey() {
  const key = `${process.platform}-${process.arch}`;
  if (!(key in RELEASE_ASSETS)) {
    throw new Error(`Unsupported platform "${key}" for pinned Gitleaks v${GITLEAKS_VERSION}`);
  }
  return key;
}

async function ensurePinnedGitleaksBinary() {
  const platformKey = getPlatformKey();
  const asset = RELEASE_ASSETS[platformKey];
  const cacheDir = path.join(REPO_ROOT, ".cache", "gitleaks", `v${GITLEAKS_VERSION}`, platformKey);
  const binPath = path.join(cacheDir, "gitleaks");

  if (existsSync(binPath)) {
    const versionOut = execFileSync(binPath, ["version"], { encoding: "utf8" }).trim();
    if (versionOut.includes(GITLEAKS_VERSION)) {
      return binPath;
    }
  }

  mkdirSync(cacheDir, { recursive: true });
  const archivePath = path.join(cacheDir, asset.filename);
  const downloadUrl = `https://github.com/gitleaks/gitleaks/releases/download/v${GITLEAKS_VERSION}/${asset.filename}`;

  console.log(`Downloading pinned Gitleaks v${GITLEAKS_VERSION} (${platformKey})...`);
  execFileSync("curl", ["-fsSL", "-o", archivePath, downloadUrl], { stdio: "inherit" });
  const bytes = readFileSync(archivePath);
  const actualSha = createHash("sha256").update(bytes).digest("hex");
  if (actualSha !== asset.sha256) {
    throw new Error(
      `Gitleaks SHA-256 verification failed! Expected ${asset.sha256}, got ${actualSha}`,
    );
  }

  execFileSync("tar", ["-xzf", archivePath, "-C", cacheDir, "gitleaks"], { stdio: "inherit" });
  chmodSync(binPath, 0o755);

  const versionOut = execFileSync(binPath, ["version"], { encoding: "utf8" }).trim();
  if (!versionOut.includes(GITLEAKS_VERSION)) {
    throw new Error(`Unexpected Gitleaks version output: "${versionOut}"`);
  }
  return binPath;
}

function runScan(binPath, args, label) {
  console.log(`Running Gitleaks (${label})...`);
  try {
    execFileSync(binPath, args, {
      cwd: REPO_ROOT,
      stdio: "inherit",
    });
  } catch (err) {
    const status = err && typeof err === "object" && "status" in err ? err.status : 1;
    console.error(`Gitleaks (${label}) failed with exit code ${status}`);
    process.exit(typeof status === "number" && status > 0 ? status : 1);
  }
}

async function main() {
  const targetDirArgIndex = process.argv.indexOf("--dir");
  const targetDir = targetDirArgIndex >= 0 ? process.argv[targetDirArgIndex + 1] : null;
  const skipGit = process.argv.includes("--no-git");

  const binPath = await ensurePinnedGitleaksBinary();
  const configPath = path.join(REPO_ROOT, ".gitleaks.toml");
  const configArgs = existsSync(configPath) ? ["--config", configPath] : [];

  if (targetDir) {
    runScan(
      binPath,
      ["dir", targetDir, "--redact", "--verbose", ...configArgs],
      `dir:${targetDir}`,
    );
    return;
  }

  if (!skipGit) {
    runScan(binPath, ["git", ".", "--redact", "--verbose", ...configArgs], "git-history");
  }

  runScan(binPath, ["dir", ".", "--redact", "--verbose", ...configArgs], "working-tree");
  console.log(`Gitleaks v${GITLEAKS_VERSION} passed (git history + working tree, redacted output)`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
