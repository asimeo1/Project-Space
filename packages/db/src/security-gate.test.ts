import { describe, expect, it } from "vitest";
import {
  evaluateDependencyAudit,
  parseAuditJson,
  validateAuditProcessResult,
  validateBaselineSchema,
} from "../../../scripts/check-dependency-audit.mjs";

const VALID_BASELINE = {
  schemaVersion: 1,
  exceptions: [
    {
      advisoryId: "GHSA-mrhx-c7xc-m3w5",
      package: "zod",
      scope: "prod" as const,
      severity: "high" as const,
      justification: "Tracked pre-Phase-1C major upgrade gate",
      remediationMilestone: "Phase 1C pre-auth gate",
      expiresAt: "2027-01-31",
    },
  ],
};

describe("P1B-10 & REV1-02 strict dependency audit security gate", () => {
  it("passes when high/critical advisories match approved non-expired severity and scope exceptions", () => {
    const prodAudit = {
      advisories: {
        "1": {
          github_advisory_id: "GHSA-mrhx-c7xc-m3w5",
          module_name: "zod",
          severity: "high",
          title: "Zod DoS",
        },
      },
    };
    const fullAudit = {
      advisories: {
        ...prodAudit.advisories,
        "2": {
          github_advisory_id: "GHSA-36xv-jgw5-4q75",
          module_name: "@nestjs/core",
          severity: "moderate",
          title: "NestJS SSE",
        },
      },
    };
    const report = evaluateDependencyAudit(
      fullAudit,
      VALID_BASELINE,
      new Date("2026-12-09T00:00:00Z"),
      prodAudit,
    );
    expect(report.ok).toBe(true);
    expect(report.approvedBlocking).toHaveLength(1);
    expect(report.approvedBlocking[0]?.effectiveScope).toBe("prod");
    expect(report.unapprovedBlocking).toHaveLength(0);
    expect(report.expiredExceptions).toHaveLength(0);
  });

  it("fails closed when a previously approved HIGH advisory escalates to CRITICAL", () => {
    const escalated = {
      advisories: {
        "1": {
          github_advisory_id: "GHSA-mrhx-c7xc-m3w5",
          module_name: "zod",
          severity: "critical",
          title: "Zod escalated to critical",
        },
      },
    };
    const report = evaluateDependencyAudit(
      escalated,
      VALID_BASELINE,
      new Date("2026-12-09T00:00:00Z"),
      escalated,
    );
    expect(report.ok).toBe(false);
    expect(report.unapprovedBlocking).toHaveLength(1);
    expect(report.unapprovedBlocking[0]?.reason).toMatch(/severity_mismatch/i);
  });

  it("fails closed when a dev-only exception affects production dependencies, and passes when absent from prod audit", () => {
    const devOnlyBaseline = {
      schemaVersion: 1,
      exceptions: [
        {
          advisoryId: "GHSA-dev-only-1111",
          package: "dev-tool",
          scope: "dev" as const,
          severity: "high" as const,
          justification: "Dev-only test runner",
          remediationMilestone: "Phase 1C",
          expiresAt: "2027-01-31",
        },
      ],
    };

    const advPayload = {
      advisories: {
        "10": {
          github_advisory_id: "GHSA-dev-only-1111",
          module_name: "dev-tool",
          severity: "high",
          title: "Dev tool vuln",
        },
      },
    };

    // Present in production audit -> MUST FAIL
    const prodImpact = evaluateDependencyAudit(
      advPayload,
      devOnlyBaseline,
      new Date("2026-12-09T00:00:00Z"),
      advPayload,
    );
    expect(prodImpact.ok).toBe(false);
    expect(prodImpact.unapprovedBlocking[0]?.reason).toMatch(/scope_mismatch/i);

    // Omitted prod audit fails closed as prod -> MUST FAIL
    const noProdProof = evaluateDependencyAudit(
      advPayload,
      devOnlyBaseline,
      new Date("2026-12-09T00:00:00Z"),
    );
    expect(noProdProof.ok).toBe(false);
    expect(noProdProof.unapprovedBlocking[0]?.reason).toMatch(/scope_mismatch/i);

    // Absent from prod audit -> verified dev-only -> PASSES
    const verifiedDevOnly = evaluateDependencyAudit(
      advPayload,
      devOnlyBaseline,
      new Date("2026-12-09T00:00:00Z"),
      { advisories: {} },
    );
    expect(verifiedDevOnly.ok).toBe(true);
    expect(verifiedDevOnly.approvedBlocking[0]?.effectiveScope).toBe("dev");
  });

  it("fails closed when an approved exception is expired or unapproved blocking advisories appear", () => {
    const audit = {
      advisories: {
        "1": {
          github_advisory_id: "GHSA-mrhx-c7xc-m3w5",
          module_name: "zod",
          severity: "high",
        },
        "11": {
          github_advisory_id: "GHSA-crit-0000-1111",
          module_name: "critical-pkg",
          severity: "critical",
          title: "Unapproved Critical",
        },
      },
    };
    const report = evaluateDependencyAudit(
      audit,
      VALID_BASELINE,
      new Date("2027-02-01T00:00:00Z"),
      audit,
    );
    expect(report.ok).toBe(false);
    expect(report.expiredExceptions).toHaveLength(1);
    expect(report.unapprovedBlocking).toHaveLength(1);
  });

  it("strictly rejects null, arrays, error payloads, and malformed advisory entries in parseAuditJson", () => {
    expect(() => parseAuditJson("")).toThrow(/empty/i);
    expect(() => parseAuditJson("{not valid json")).toThrow(/not valid JSON/i);
    expect(() => parseAuditJson("null")).toThrow(/plain object/i);
    expect(() => parseAuditJson("[]")).toThrow(/plain object/i);
    expect(() => parseAuditJson("{}")).toThrow(/advisories/i);
    expect(() => parseAuditJson(JSON.stringify({ advisories: null }))).toThrow(/advisories/i);
    expect(() => parseAuditJson(JSON.stringify({ advisories: [] }))).toThrow(/advisories/i);
    expect(() =>
      parseAuditJson(JSON.stringify({ error: { code: "E503", summary: "Registry down" } })),
    ).toThrow(/error payload/i);
    expect(() =>
      parseAuditJson(
        JSON.stringify({ advisories: { "1": { module_name: "x", severity: "high" } } }),
      ),
    ).toThrow(/identifier/i);
    expect(() =>
      parseAuditJson(
        JSON.stringify({ advisories: { "1": { github_advisory_id: "GHSA-1", severity: "high" } } }),
      ),
    ).toThrow(/module_name/i);
    expect(() =>
      parseAuditJson(
        JSON.stringify({
          advisories: {
            "1": { github_advisory_id: "GHSA-1", module_name: "x", severity: "urgent" },
          },
        }),
      ),
    ).toThrow(/unrecognized severity/i);
  });

  it("rejects scanner execution errors, signals, and unexpected non-0/1 exit codes", () => {
    expect(() =>
      validateAuditProcessResult({
        error: new Error("ENOENT"),
        signal: null,
        status: null,
        stdout: "",
      }),
    ).toThrow(/Failed to invoke/i);

    expect(() =>
      validateAuditProcessResult({
        signal: "SIGKILL",
        status: null,
        stdout: JSON.stringify({ advisories: {} }),
      }),
    ).toThrow(/signal SIGKILL/i);

    expect(() =>
      validateAuditProcessResult({
        signal: null,
        status: 2,
        stdout: JSON.stringify({ advisories: {} }),
        stderr: "network failure",
      }),
    ).toThrow(/unexpected status 2/i);
  });

  it("rejects impossible calendar expiration dates, duplicate exceptions, and invalid baseline severities", () => {
    expect(() =>
      validateBaselineSchema({
        exceptions: [
          {
            advisoryId: "GHSA-1",
            package: "x",
            scope: "prod",
            severity: "high",
            justification: "test",
            remediationMilestone: "Phase 1C",
            expiresAt: "2026-02-30", // non-existent calendar date
          },
        ],
      }),
    ).toThrow(/non-existent calendar date/i);

    expect(() =>
      validateBaselineSchema({
        exceptions: [
          {
            advisoryId: "GHSA-1",
            package: "x",
            scope: "prod",
            severity: "moderate", // non-blocking severity not allowed as baseline exception
            justification: "test",
            remediationMilestone: "Phase 1C",
            expiresAt: "2027-01-31",
          },
        ],
      }),
    ).toThrow(/invalid severity/i);

    expect(() =>
      validateBaselineSchema({
        exceptions: [
          {
            advisoryId: "GHSA-dup",
            package: "x",
            scope: "prod",
            severity: "high",
            justification: "first",
            remediationMilestone: "Phase 1C",
            expiresAt: "2027-01-31",
          },
          {
            advisoryId: "GHSA-dup",
            package: "x",
            scope: "prod",
            severity: "high",
            justification: "duplicate",
            remediationMilestone: "Phase 1C",
            expiresAt: "2027-01-31",
          },
        ],
      }),
    ).toThrow(/Duplicate baseline exception/i);
  });
});
