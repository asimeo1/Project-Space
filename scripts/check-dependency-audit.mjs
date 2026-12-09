#!/usr/bin/env node
/**
 * Fail-closed dependency vulnerability audit gate (P1B-10, REV1-02).
 *
 * - Executes BOTH `pnpm audit --json --prod` (production dependency graph) and
 *   `pnpm audit --json` (full workspace dependency graph) to reliably determine
 *   whether each advisory affects production or development-only dependencies.
 * - Strictly validates scanner exit state, signals, and JSON schema (rejects null,
 *   arrays, registry error payloads, and malformed advisory entries).
 * - Validates real calendar ISO dates for `expiresAt`, detects duplicate exceptions,
 *   and enforces declared exception `severity` AND `scope` (`prod` vs `dev`).
 * - Fails CI on ANY unapproved high/critical advisory, ANY high->critical escalation,
 *   ANY dev-only exception impacting production, ANY expired exception, or ANY scanner error.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_BASELINE_PATH = path.join(REPO_ROOT, "security", "dependency-audit-baseline.json");

const RECOGNIZED_SEVERITIES = new Set(["info", "low", "moderate", "high", "critical"]);
const BLOCKING_SEVERITIES = new Set(["high", "critical"]);
const SEVERITY_RANK = {
  info: 0,
  low: 1,
  moderate: 2,
  high: 3,
  critical: 4,
};

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Strictly validate an ISO YYYY-MM-DD date string against real calendar rules
 * (rejects impossible dates such as 2026-02-29 or 2026-02-30).
 */
export function assertValidCalendarIsoDate(value, label = "date") {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error(`Invalid ${label} "${String(value)}" (expected YYYY-MM-DD)`);
  }
  const [yearStr, monthStr, dayStr] = value.split("-");
  const year = Number.parseInt(yearStr, 10);
  const month = Number.parseInt(monthStr, 10);
  const day = Number.parseInt(dayStr, 10);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    Number.isNaN(dt.getTime()) ||
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() + 1 !== month ||
    dt.getUTCDate() !== day
  ) {
    throw new Error(`Invalid calendar ${label} "${value}" (non-existent calendar date)`);
  }
}

function validateNormalizedAdvisory(entry, key) {
  if (!isPlainObject(entry)) {
    throw new Error(`Malformed advisory entry "${key}": expected plain object`);
  }
  const rawId = entry.github_advisory_id ?? entry.id;
  const advisoryId =
    typeof rawId === "string"
      ? rawId.trim()
      : typeof rawId === "number" && Number.isFinite(rawId)
        ? String(rawId)
        : "";
  if (!advisoryId) {
    throw new Error(`Malformed advisory entry "${key}": missing required advisory identifier`);
  }

  const moduleName = typeof entry.module_name === "string" ? entry.module_name.trim() : "";
  if (!moduleName) {
    throw new Error(
      `Malformed advisory entry "${advisoryId}": missing required string field "module_name"`,
    );
  }

  const severity = typeof entry.severity === "string" ? entry.severity.trim().toLowerCase() : "";
  if (!RECOGNIZED_SEVERITIES.has(severity)) {
    throw new Error(
      `Malformed advisory entry "${advisoryId}" (${moduleName}): unrecognized severity "${String(entry.severity)}"`,
    );
  }

  return {
    advisoryId,
    moduleName,
    severity,
    title: typeof entry.title === "string" ? entry.title : "",
    vulnerableVersions:
      typeof entry.vulnerable_versions === "string" ? entry.vulnerable_versions : "",
    patchedVersions: typeof entry.patched_versions === "string" ? entry.patched_versions : "",
  };
}

/**
 * Strictly parse and validate `pnpm audit --json` stdout payload.
 */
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
  if (!isPlainObject(parsed)) {
    throw new Error("Dependency audit JSON root must be a plain object");
  }
  if (parsed.error !== undefined && parsed.error !== null) {
    throw new Error(
      `Dependency audit scanner returned error payload: ${JSON.stringify(parsed.error)}`,
    );
  }
  if (!isPlainObject(parsed.advisories)) {
    throw new Error(
      "Dependency audit JSON is missing required plain object `advisories` (null and arrays are rejected)",
    );
  }

  for (const [key, entry] of Object.entries(parsed.advisories)) {
    validateNormalizedAdvisory(entry, key);
  }

  return parsed;
}

/**
 * Validate `spawnSync("pnpm", ["audit", ...])` execution result before parsing stdout.
 * pnpm audit returns 0 when clean, 1 when advisories exist; any other exit code, signal,
 * or spawn error is treated as a hard scanner failure.
 */
export function validateAuditProcessResult(res, label = "pnpm audit") {
  if (!res || typeof res !== "object") {
    throw new Error(`${label} returned invalid process result`);
  }
  if (res.error) {
    throw new Error(`Failed to invoke ${label}: ${res.error.message}`);
  }
  if (res.signal) {
    throw new Error(`${label} terminated abnormally by signal ${res.signal}`);
  }
  if (res.status !== 0 && res.status !== 1) {
    throw new Error(
      `${label} exited with unexpected status ${String(res.status)}: ${(res.stderr ?? "").trim()}`,
    );
  }
  if (typeof res.stdout !== "string" || !res.stdout.trim()) {
    throw new Error(`${label} exited with status ${res.status} and empty stdout`);
  }
  return parseAuditJson(res.stdout);
}

export function validateBaselineSchema(baseline) {
  if (!isPlainObject(baseline) || !Array.isArray(baseline.exceptions)) {
    throw new Error("Invalid dependency audit baseline: expected `{ exceptions: [...] }`");
  }

  const seenAdvisoryIds = new Set();
  const seenPairs = new Set();

  for (const ex of baseline.exceptions) {
    if (!isPlainObject(ex)) {
      throw new Error("Invalid dependency audit baseline: each exception must be a plain object");
    }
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

    assertValidCalendarIsoDate(ex.expiresAt, `baseline expiresAt for "${ex.advisoryId}"`);

    if (ex.scope !== "prod" && ex.scope !== "dev") {
      throw new Error(
        `Baseline exception "${ex.advisoryId}" has invalid scope "${ex.scope}" (expected "prod" or "dev")`,
      );
    }

    const sev = ex.severity.trim().toLowerCase();
    if (!BLOCKING_SEVERITIES.has(sev)) {
      throw new Error(
        `Baseline exception "${ex.advisoryId}" has invalid severity "${ex.severity}" (expected "high" or "critical")`,
      );
    }

    const idKey = ex.advisoryId.trim();
    const pairKey = `${idKey}::${ex.package.trim()}`;
    if (seenAdvisoryIds.has(idKey) || seenPairs.has(pairKey)) {
      throw new Error(`Duplicate baseline exception detected for advisory "${idKey}"`);
    }
    seenAdvisoryIds.add(idKey);
    seenPairs.add(pairKey);
  }
}

function collectNormalizedAdvisories(auditJson) {
  if (!isPlainObject(auditJson) || !isPlainObject(auditJson.advisories)) {
    throw new Error("Audit payload must contain a valid plain-object `advisories` collection");
  }
  return Object.entries(auditJson.advisories).map(([key, entry]) =>
    validateNormalizedAdvisory(entry, key),
  );
}

/**
 * Evaluate parsed `pnpm audit --json` output against an explicit expiring baseline.
 *
 * When `prodAuditJson` (from `pnpm audit --json --prod`) is supplied, advisories present
 * in `prodAuditJson` have authoritative scope `"prod"` while advisories present ONLY in
 * the full audit have scope `"dev"`. If `prodAuditJson` is omitted, advisories fail closed
 * as `"prod"` so a `"dev"`-only exception cannot pass without positive production-audit proof.
 */
export function evaluateDependencyAudit(
  fullAuditJson,
  baseline,
  nowDate = new Date(),
  prodAuditJson = undefined,
) {
  validateBaselineSchema(baseline);
  if (Number.isNaN(nowDate.getTime())) {
    throw new Error("Invalid evaluation Date passed to evaluateDependencyAudit");
  }
  const todayIso = nowDate.toISOString().slice(0, 10);

  const expiredExceptions = [];
  const exceptionById = new Map();

  for (const ex of baseline.exceptions) {
    if (todayIso > ex.expiresAt) {
      expiredExceptions.push(ex);
    }
    exceptionById.set(ex.advisoryId.trim(), {
      ...ex,
      advisoryId: ex.advisoryId.trim(),
      package: ex.package.trim(),
      severity: ex.severity.trim().toLowerCase(),
    });
  }

  const fullAdvisories = collectNormalizedAdvisories(fullAuditJson);
  const prodKeySet =
    prodAuditJson !== undefined
      ? new Set(
          collectNormalizedAdvisories(prodAuditJson).map((a) => `${a.advisoryId}::${a.moduleName}`),
        )
      : null;

  // Ensure any advisory appearing in prodAuditJson is also evaluated even if missing from fullAuditJson.
  const combinedMap = new Map();
  for (const adv of fullAdvisories) {
    combinedMap.set(`${adv.advisoryId}::${adv.moduleName}`, adv);
  }
  if (prodAuditJson !== undefined) {
    for (const adv of collectNormalizedAdvisories(prodAuditJson)) {
      const k = `${adv.advisoryId}::${adv.moduleName}`;
      if (!combinedMap.has(k)) {
        combinedMap.set(k, adv);
      }
    }
  }

  const unapprovedBlocking = [];
  const approvedBlocking = [];
  const nonBlocking = [];

  for (const adv of combinedMap.values()) {
    const key = `${adv.advisoryId}::${adv.moduleName}`;
    // Fail closed to "prod" if no separate production audit was provided.
    const effectiveScope = prodKeySet === null ? "prod" : prodKeySet.has(key) ? "prod" : "dev";

    if (!BLOCKING_SEVERITIES.has(adv.severity)) {
      nonBlocking.push({ ...adv, effectiveScope });
      continue;
    }

    const exception = exceptionById.get(adv.advisoryId);
    if (!exception || exception.package !== adv.moduleName) {
      unapprovedBlocking.push({
        ...adv,
        effectiveScope,
        reason: "no_approved_exception",
      });
      continue;
    }

    // Fail closed if advisory severity escalated above (or differs from) the approved exception severity.
    if (
      SEVERITY_RANK[adv.severity] > SEVERITY_RANK[exception.severity] ||
      adv.severity !== exception.severity
    ) {
      unapprovedBlocking.push({
        ...adv,
        effectiveScope,
        reason: `severity_mismatch: detected ${adv.severity}, approved ${exception.severity}`,
      });
      continue;
    }

    // Fail closed if a dev-only exception impacts production dependencies.
    if (exception.scope === "dev" && effectiveScope === "prod") {
      unapprovedBlocking.push({
        ...adv,
        effectiveScope,
        reason: "scope_mismatch: dev-only exception cannot cover production dependency",
      });
      continue;
    }

    approvedBlocking.push({
      advisoryId: adv.advisoryId,
      moduleName: adv.moduleName,
      severity: adv.severity,
      effectiveScope,
      approvedScope: exception.scope,
      expiresAt: exception.expiresAt,
      remediationMilestone: exception.remediationMilestone,
    });
  }

  const ok = expiredExceptions.length === 0 && unapprovedBlocking.length === 0;
  return {
    ok,
    todayIso,
    totalAdvisories: combinedMap.size,
    approvedBlocking,
    unapprovedBlocking,
    expiredExceptions,
    nonBlockingCount: nonBlocking.length,
  };
}

function runPnpmAuditJson(prodOnly) {
  const args = prodOnly ? ["audit", "--json", "--prod"] : ["audit", "--json"];
  const label = `pnpm ${args.join(" ")}`;
  const res = spawnSync("pnpm", args, {
    cwd: REPO_ROOT,
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
  });

  return validateAuditProcessResult(res, label);
}

function main() {
  const baselinePath = process.env.DEPENDENCY_AUDIT_BASELINE_PATH ?? DEFAULT_BASELINE_PATH;
  const baseline = JSON.parse(readFileSync(baselinePath, "utf8"));
  const prodAuditJson = runPnpmAuditJson(true);
  const fullAuditJson = runPnpmAuditJson(false);
  const report = evaluateDependencyAudit(fullAuditJson, baseline, new Date(), prodAuditJson);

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
        `  - [${adv.severity.toUpperCase()} | ${adv.effectiveScope}] ${adv.advisoryId} ${adv.moduleName} (${adv.vulnerableVersions} -> ${adv.patchedVersions}) [${adv.reason}]: ${adv.title}`,
      );
    }
  }

  if (!report.ok) {
    process.exit(1);
  }

  console.log(
    "PASS: All high/critical advisories match approved non-expired severity- and scope-verified baseline exceptions.",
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
