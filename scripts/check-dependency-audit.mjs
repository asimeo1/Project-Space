#!/usr/bin/env node
/**
 * Fail-closed dependency vulnerability audit gate (P1B-10).
 *
 * - Runs `pnpm audit --json` (or accepts parsed JSON via `evaluateDependencyAudit` for tests).
 * - Treats scanner execution errors or malformed JSON output as hard failures.
 * - Requires every accepted high/critical advisory to appear individually in
 *   `security/dependency-audit-baseline.json` with justification, scope, remediation milestone,
 *   and a non-expired ISO expiration date.
 * - Fails CI on ANY newly introduced high or critical advisory outside approved exceptions.
 * - Fails CI on ANY expired exception.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_BASELINE_PATH = path.join(REPO_ROOT, "security", "dependency-audit-baseline.json");

const BLOCKING_SEVERITIES = new Set(["high", "critical"]);

export function parseAuditJson(rawOutput) {
  if (typeof rawOutput !== "string" || !rawOutput.trim()) {
    throw new Error("Dependency audit produced empty output");
  }
  let parsed;
  try {
    parsed = JSON.parse(rawOutput);
  } catch (err) {
    throw new Error(
      `Dependency audit output is not valid JSON: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (!parsed || typeof parsed !== "object" || typeof parsed.advisories !== "object") {
    throw new Error("Dependency audit JSON is missing required `advisories` object");
  }
  return parsed;
}

export function validateBaselineSchema(baseline) {
  if (!baseline || typeof baseline !== "object" || !Array.isArray(baseline.exceptions)) {
    throw new Error("Invalid dependency audit baseline: expected `{ exceptions: [...] }`");
  }
  for (const ex of baseline.exceptions) {
    for (const field of [
      "advisoryId",
      "package",
      "scope",
      "severity",
      "justification",
      "remediationMilestone",
      "expiresAt",
    ]) {
      if (typeof ex[field] !== "string" || !ex[field].trim()) {
        throw new Error(
          `Baseline exception for "${ex.advisoryId ?? "<unknown>"}" is missing required string field "${field}"`,
        );
      }
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ex.expiresAt)) {
      throw new Error(
        `Baseline exception "${ex.advisoryId}" has invalid expiresAt "${ex.expiresAt}" (expected YYYY-MM-DD)`,
      );
    }
    if (ex.scope !== "prod" && ex.scope !== "dev") {
      throw new Error(
        `Baseline exception "${ex.advisoryId}" has invalid scope "${ex.scope}" (expected "prod" or "dev")`,
      );
    }
  }
}

/**
 * Evaluate parsed `pnpm audit --json` output against an explicit expiring baseline.
 */
export function evaluateDependencyAudit(auditJson, baseline, nowDate = new Date()) {
  validateBaselineSchema(baseline);
  const todayIso = nowDate.toISOString().slice(0, 10);

  const expiredExceptions = [];
  const exceptionById = new Map();

  for (const ex of baseline.exceptions) {
    if (todayIso > ex.expiresAt) {
      expiredExceptions.push(ex);
    }
    exceptionById.set(ex.advisoryId, ex);
  }

  const advisories = Object.values(auditJson.advisories ?? {});
  const unapprovedBlocking = [];
  const approvedBlocking = [];
  const nonBlocking = [];

  for (const adv of advisories) {
    const severity = String(adv.severity ?? "").toLowerCase();
    const advisoryId = String(adv.github_advisory_id ?? adv.id ?? "");
    const moduleName = String(adv.module_name ?? "unknown");

    if (!BLOCKING_SEVERITIES.has(severity)) {
      nonBlocking.push({ advisoryId, moduleName, severity });
      continue;
    }

    const exception = exceptionById.get(advisoryId);
    if (!exception || exception.package !== moduleName) {
      unapprovedBlocking.push({
        advisoryId,
        moduleName,
        severity,
        title: adv.title ?? "",
        vulnerableVersions: adv.vulnerable_versions ?? "",
        patchedVersions: adv.patched_versions ?? "",
      });
    } else {
      approvedBlocking.push({
        advisoryId,
        moduleName,
        severity,
        expiresAt: exception.expiresAt,
        remediationMilestone: exception.remediationMilestone,
      });
    }
  }

  const ok = expiredExceptions.length === 0 && unapprovedBlocking.length === 0;
  return {
    ok,
    todayIso,
    totalAdvisories: advisories.length,
    approvedBlocking,
    unapprovedBlocking,
    expiredExceptions,
    nonBlockingCount: nonBlocking.length,
  };
}

function runPnpmAuditJson() {
  const res = spawnSync("pnpm", ["audit", "--json"], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
  });

  if (res.error) {
    throw new Error(`Failed to invoke pnpm audit: ${res.error.message}`);
  }
  // Note: pnpm audit exits non-zero when advisories exist, while still emitting JSON on stdout.
  // If stdout is empty or malformed JSON, parseAuditJson throws and fails closed.
  if (!res.stdout || !res.stdout.trim()) {
    throw new Error(`pnpm audit exited with status ${res.status} and empty stdout: ${res.stderr}`);
  }
  return parseAuditJson(res.stdout);
}

function main() {
  const baselinePath = process.env.DEPENDENCY_AUDIT_BASELINE_PATH ?? DEFAULT_BASELINE_PATH;
  const baseline = JSON.parse(readFileSync(baselinePath, "utf8"));
  const auditJson = runPnpmAuditJson();
  const report = evaluateDependencyAudit(auditJson, baseline);

  console.log(
    `Dependency audit gate (${report.todayIso}): total=${report.totalAdvisories}, approved_high_critical=${report.approvedBlocking.length}, unapproved_high_critical=${report.unapprovedBlocking.length}, expired_exceptions=${report.expiredExceptions.length}, moderate_or_low=${report.nonBlockingCount}`,
  );

  if (report.expiredExceptions.length > 0) {
    console.error("FAIL: Expired dependency audit exceptions detected:");
    for (const ex of report.expiredExceptions) {
      console.error(`  - ${ex.advisoryId} (${ex.package}) expired on ${ex.expiresAt}`);
    }
  }

  if (report.unapprovedBlocking.length > 0) {
    console.error("FAIL: Unapproved HIGH or CRITICAL advisories detected:");
    for (const adv of report.unapprovedBlocking) {
      console.error(
        `  - [${adv.severity.toUpperCase()}] ${adv.advisoryId} ${adv.moduleName} (${adv.vulnerableVersions} -> ${adv.patchedVersions}): ${adv.title}`,
      );
    }
  }

  if (!report.ok) {
    process.exit(1);
  }

  console.log(
    "PASS: All high/critical advisories are within approved non-expired baseline exceptions.",
  );
}

const isCliEntry =
  typeof process.argv[1] === "string" && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isCliEntry) {
  try {
    main();
  } catch (err) {
    console.error(`FAIL (scanner/gate error): ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
