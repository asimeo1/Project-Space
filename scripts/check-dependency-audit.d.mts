export interface AuditBaselineException {
  advisoryId: string;
  package: string;
  scope: "prod" | "dev";
  severity: string;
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

export interface AuditJson {
  advisories: Record<
    string,
    {
      github_advisory_id?: string;
      id?: string | number;
      module_name?: string;
      severity?: string;
      title?: string;
      vulnerable_versions?: string;
      patched_versions?: string;
    }
  >;
}

export interface AuditEvaluationReport {
  ok: boolean;
  todayIso: string;
  totalAdvisories: number;
  approvedBlocking: Array<{
    advisoryId: string;
    moduleName: string;
    severity: string;
    expiresAt: string;
    remediationMilestone: string;
  }>;
  unapprovedBlocking: Array<{
    advisoryId: string;
    moduleName: string;
    severity: string;
    title: string;
    vulnerableVersions: string;
    patchedVersions: string;
  }>;
  expiredExceptions: AuditBaselineException[];
  nonBlockingCount: number;
}

export function parseAuditJson(rawOutput: string): AuditJson;
export function validateBaselineSchema(baseline: unknown): void;
export function evaluateDependencyAudit(
  auditJson: AuditJson,
  baseline: AuditBaseline,
  nowDate?: Date,
): AuditEvaluationReport;
