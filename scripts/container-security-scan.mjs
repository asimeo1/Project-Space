#!/usr/bin/env node
/**
 * Phase 12 local container/static scan helper (authorized local use only).
 *
 * Runs Hadolint against Dockerfiles when available; optionally Trivy image scans
 * when images exist and TRIVY is on PATH. Never pulls remote images unless
 * --allow-pull is passed. Exits non-zero on Hadolint errors; Trivy findings are
 * reported but do not fail closed unless --fail-on-trivy is set (findings must
 * be classified by a human — do not weaken CI security gates to silence them).
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dockerfiles = [
  "apps/api/Dockerfile",
  "apps/web/Dockerfile",
  "apps/worker/Dockerfile",
  "apps/sandbox-renderer/Dockerfile",
].map((p) => path.join(root, p));

const args = new Set(process.argv.slice(2));
const failOnTrivy = args.has("--fail-on-trivy");
const allowPull = args.has("--allow-pull");

function which(bin) {
  const r = spawnSync(process.platform === "win32" ? "where" : "which", [bin], {
    encoding: "utf8",
  });
  return r.status === 0;
}

let failed = false;

console.log("Phase 12 container security scan (local)");
console.log(`Root: ${root}`);

for (const file of dockerfiles) {
  if (!existsSync(file)) {
    console.error(`MISSING Dockerfile: ${file}`);
    failed = true;
  }
}

if (which("hadolint")) {
  for (const file of dockerfiles) {
    if (!existsSync(file)) continue;
    const r = spawnSync("hadolint", [file], { encoding: "utf8" });
    process.stdout.write(r.stdout || "");
    process.stderr.write(r.stderr || "");
    if (r.status !== 0) {
      console.error(`hadolint failed: ${path.relative(root, file)}`);
      failed = true;
    } else {
      console.log(`hadolint OK: ${path.relative(root, file)}`);
    }
  }
} else {
  console.log(
    "hadolint not installed — Dockerfile static lint SKIPPED (install locally to enable).",
  );
}

if (which("trivy")) {
  if (!allowPull) {
    console.log(
      "trivy present — skipping image scan (pass --allow-pull after building local images).",
    );
  } else {
    console.log("trivy --allow-pull requested; operator must supply image tags via TRIVY_IMAGES.");
    const images = (process.env.TRIVY_IMAGES || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (images.length === 0) {
      console.log("TRIVY_IMAGES empty — no image scans executed.");
    }
    for (const image of images) {
      const r = spawnSync(
        "trivy",
        ["image", "--exit-code", failOnTrivy ? "1" : "0", "--severity", "HIGH,CRITICAL", image],
        { encoding: "utf8" },
      );
      process.stdout.write(r.stdout || "");
      process.stderr.write(r.stderr || "");
      if (failOnTrivy && r.status !== 0) failed = true;
    }
  }
} else {
  console.log("trivy not installed — image CVE scan SKIPPED.");
}

console.log(
  failed
    ? "RESULT: FAIL (fix Dockerfile issues or classified scanner failures)"
    : "RESULT: PASS (available scanners clean or skipped with honest notice)",
);
process.exit(failed ? 1 : 0);
