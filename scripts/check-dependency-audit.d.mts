export interface AuditBaselineException {
  advisoryId: string;
  package: string;
  scope: "prod" | "dev";
  severity: "high" | "critical" | string;
  justification: string;
  remediationMilestone: string;
  expiresAt: string;
  trackingRef?: string;
}

export interface AuditBaseline {
  schemaVersion?: number;
  policy?: string;
  exceptions: AuditBaselineException[];
}

export interface AuditAdvisoryEntry {
  github_advisory_id?: string;
  id?: string | number;
  module_name?: string;
  severity?: string;
  title?: string;
  vulnerable_versions?: string;
  patched_versions?: string;
}

export interface AuditJson {
  advisories: Record<string, AuditAdvisoryEntry>;
}

export interface AuditProcessResult {
  error?: Error;
  signal?: NodeJS.Signals | null;
  status: number | null;
  stdout: string;
  stderr?: string;
}

export interface AuditEvaluationReport {
  ok: boolean;
  todayIso: string;
  totalAdvisories: number;
  approvedBlocking: Array<{
    advisoryId: string;
    moduleName: string;
    severity: string;
    effectiveScope: "prod" | "dev";
    approvedScope: "prod" | "dev";
    expiresAt: string;
    remediationMilestone: string;
  }>;
  unapprovedBlocking: Array<{
    advisoryId: string;
    moduleName: string;
    severity: string;
    effectiveScope: "prod" | "dev";
    reason: string;
    title: string;
    vulnerableVersions: string;
    patchedVersions: string;
  }>;
  expiredExceptions: AuditBaselineException[];
  nonBlockingCount: number;
}

export function assertValidCalendarIsoDate(value: unknown, label?: string): void;
export function parseAuditJson(rawOutput: string): AuditJson;
export function validateAuditProcessResult(res: AuditProcessResult, label?: string): AuditJson;
export function validateBaselineSchema(baseline: unknown): void;
export function evaluateDependencyAudit(
  fullAuditJson: AuditJson,
  baseline: AuditBaseline,
  nowDate?: Date,
  prodAuditJson?: AuditJson,
): AuditEvaluationReport;
