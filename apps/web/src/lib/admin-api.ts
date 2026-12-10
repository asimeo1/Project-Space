"use client";

export interface AdminApiErrorShape {
  code: string;
  message: string;
  requestId?: string;
}

export class AdminApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "AdminApiError";
  }
}

export interface StaffRbacContext {
  userId: string;
  roleKeys: string[];
  highestRank: number;
  permissions: string[];
  sessionPrivilegeTier: "user" | "staff";
  mfaVerifiedAt: string | null;
  lastStepUpAt: string | null;
  stepUpFresh: boolean;
  csrfToken?: string;
}

async function adminFetch<T>(
  path: string,
  options: {
    method?: "GET" | "POST" | "PATCH" | "DELETE";
    body?: unknown;
    csrfToken?: string;
  } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (options.csrfToken) {
    headers["X-CSRF-Token"] = options.csrfToken;
  }

  const res = await fetch(path, {
    method: options.method ?? "GET",
    credentials: "include",
    cache: "no-store",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { message: text };
    }
  }

  if (!res.ok) {
    const errObj = (parsed ?? {}) as Partial<AdminApiErrorShape>;
    throw new AdminApiError(
      res.status,
      errObj.code ?? `HTTP_${res.status}`,
      errObj.message ?? `Request failed (${res.status}).`,
    );
  }

  return parsed as T;
}

export async function fetchAuthSessionCsrf(): Promise<{
  csrfToken: string;
  user?: { id: string; username: string; displayName: string | null };
}> {
  return adminFetch("/api/auth/session");
}

export async function fetchStaffRbacMe(): Promise<StaffRbacContext> {
  const [rbacRaw, session] = await Promise.all([
    adminFetch<{
      userId: string;
      roles: string[];
      staffRoles: string[];
      permissions: string[];
      sessionPrivilegeTier: "user" | "staff";
      mfaVerifiedAt: string | null;
      lastStepUpAt: string | null;
    }>("/api/admin/rbac/me"),
    adminFetch<{ csrfToken: string }>("/api/auth/session").catch(() => ({ csrfToken: "" })),
  ]);
  const stepUpFresh = Boolean(
    rbacRaw.lastStepUpAt && Date.now() - new Date(rbacRaw.lastStepUpAt).getTime() <= 15 * 60 * 1000,
  );
  return {
    userId: rbacRaw.userId,
    roleKeys: rbacRaw.roles,
    highestRank: rbacRaw.staffRoles.length,
    permissions: rbacRaw.permissions,
    sessionPrivilegeTier: rbacRaw.sessionPrivilegeTier,
    mfaVerifiedAt: rbacRaw.mfaVerifiedAt,
    lastStepUpAt: rbacRaw.lastStepUpAt,
    stepUpFresh,
    csrfToken: session.csrfToken,
  };
}

export async function performStepUpMfa(
  code: string,
  csrfToken: string,
): Promise<{
  stepUpVerified: boolean;
  lastStepUpAt: string;
}> {
  return adminFetch("/api/auth/mfa/step-up", {
    method: "POST",
    body: { code },
    csrfToken,
  });
}

// 1. Overview
export function fetchAdminOverview() {
  return adminFetch<{
    generatedAt: string;
    actorRoles: string[];
    metrics: {
      totalAccounts: { authorized: boolean; value: number | null };
      accountStatusBreakdown: { authorized: boolean; value: Record<string, number> | null };
      activeEnforcementsCount: { authorized: boolean; value: number | null };
      openModerationCasesCount: { authorized: boolean; value: number | null };
      pendingAppealsCount: { authorized: boolean; value: number | null };
      staffAccountsCount: { authorized: boolean; value: number | null };
      securityEventsLast24h: { authorized: boolean; value: Record<string, number> | null };
    };
    systemHealth: {
      authorized: boolean;
      value: {
        database: { status: "ok" | "error"; latencyMs: number };
        redis: { status: "ok" | "error"; latencyMs: number };
        outbox: { pending: number; failed: number };
      } | null;
    };
    unavailableMetrics: Record<string, { status: string; reason: string }>;
  }>("/api/admin/overview");
}

// 2. Accounts
export function fetchAdminAccounts(params: {
  q?: string;
  status?: string;
  limit?: number;
  offset?: number;
}) {
  const qs = new URLSearchParams();
  if (params.q) qs.set("q", params.q);
  if (params.status) qs.set("status", params.status);
  if (params.limit) qs.set("limit", String(params.limit));
  if (params.offset) qs.set("offset", String(params.offset));
  return adminFetch<{
    total: number;
    limit: number;
    offset: number;
    items: Array<{
      id: string;
      publicAccountId: string;
      username: string;
      displayName: string | null;
      accountStatus: string;
      emailVerified: boolean;
      emailVerifiedAt: string | null;
      createdAt: string;
      isStaffAccount: boolean;
      activeEnforcementsCount: number;
    }>;
  }>(`/api/admin/accounts?${qs.toString()}`);
}

export function fetchAdminAccountDetail(userId: string) {
  return adminFetch<{
    account: {
      id: string;
      publicAccountId: string;
      username: string;
      displayName: string | null;
      accountStatus: string;
      emailVerified: boolean;
      emailVerifiedAt: string | null;
      createdAt: string;
    };
    ageSummary: {
      ageEligibility: string;
      ageBand: string | null;
      ageAssuranceStatus: string;
      manualAgeLock: boolean;
      dateOfBirthHidden: boolean;
    } | null;
    securitySummary: {
      activeSessionCount: number;
      mfaEnrolled: boolean;
      mfaRequired: boolean;
      roles: Array<{ roleKey: string; roleName: string; assignedAt: string }>;
    };
    effectiveRestrictions: {
      derivedAccountStatus: string;
      highestPrecedenceType: string | null;
      blockedCapabilities: string[];
      activeEnforcements: Array<{
        id: string;
        enforcementType: string;
        violationCategory: string;
        policyReason: string;
        decisionRef: string;
        endsAt: string | null;
      }>;
    };
    enforcementHistory: Array<{
      id: string;
      enforcementType: string;
      status: string;
      violationCategory: string;
      policyReason: string;
      decisionRef: string;
      startsAt: string;
      endsAt: string | null;
      reversedAt: string | null;
    }>;
    moderationCaseRefs: Array<{
      id: string;
      caseRef: string;
      violationCategory: string;
      priority: string;
      status: string;
      createdAt: string;
    }>;
    sensitiveDataNote: string;
  }>(`/api/admin/accounts/${encodeURIComponent(userId)}`);
}

export function inspectSensitiveAccount(
  userId: string,
  input: { caseRef: string; accessReason: string },
  csrfToken: string,
) {
  return adminFetch<{
    audited: boolean;
    caseRef: string;
    account: {
      id: string;
      username: string;
      primaryEmail: string | null;
      ageState: {
        dateOfBirth: string | null;
        ageEligibility: string;
        ageAssuranceStatus: string;
        manualAgeLock: boolean;
      } | null;
    };
    excludedSecretsNotice: string;
  }>(`/api/admin/accounts/${encodeURIComponent(userId)}/sensitive`, {
    method: "POST",
    body: input,
    csrfToken,
  });
}

export function revokeAccountSessions(userId: string, reason: string, csrfToken: string) {
  return adminFetch<{ userId: string; revokedSessionsCount: number }>(
    `/api/admin/accounts/${encodeURIComponent(userId)}/revoke-sessions`,
    { method: "POST", body: { reason }, csrfToken },
  );
}

// 3. Staff & Roles
export function fetchAdminStaff() {
  return adminFetch<{
    total: number;
    items: Array<{
      userId: string;
      publicAccountId: string;
      username: string;
      displayName: string | null;
      accountStatus: string;
      mfaVerified: boolean;
      activeSessionsCount: number;
      roles: Array<{ roleKey: string; roleName: string; assignedAt: string }>;
    }>;
  }>("/api/admin/staff");
}

export function fetchRbacCatalogue() {
  return adminFetch<{
    status: string;
    roles: Array<{ key: string; name: string; description: string; permissions: string[] }>;
  }>("/api/admin/rbac/roles");
}

export function fetchStaffRoleHistory() {
  return adminFetch<{
    total: number;
    items: Array<{
      id: string;
      targetUserId: string;
      actorUserId: string | null;
      roleKey: string;
      roleName: string;
      action: string;
      reason: string | null;
      createdAt: string;
    }>;
  }>("/api/admin/staff/history?limit=40");
}

export function assignStaffRole(
  input: { targetUserId: string; roleKey: string; reason: string },
  csrfToken: string,
) {
  return adminFetch("/api/admin/rbac/roles/assign", { method: "POST", body: input, csrfToken });
}

export function revokeStaffRole(
  input: { targetUserId: string; roleKey: string; reason: string },
  csrfToken: string,
) {
  return adminFetch("/api/admin/rbac/roles/revoke", { method: "POST", body: input, csrfToken });
}

// 4. Trust & Safety
export function fetchSafetyPolicies() {
  return adminFetch<{
    policyConfig: {
      status: string;
      ordinaryProfanityExempt: boolean;
      criticalSeverityDrivesUrgencyNotIdenticalPunishment: boolean;
      evidenceRetentionDays: { min: number; max: number; proposedDefault: number };
      abuseSignalRetentionDays: { min: number; max: number; proposedDefault: number };
    };
    categories: Array<{
      key: string;
      label: string;
      severityClass: string;
      defaultPriority: string;
      punishmentAllowed: boolean;
      notes: string;
    }>;
  }>("/api/admin/safety/policies");
}

export async function fetchAbuseSignals() {
  type SignalItem = {
    id: string;
    userId: string;
    signalType: string;
    confidenceBand: string;
    requiresHumanReview: boolean;
    autoActionProhibited: boolean;
    retentionExpiresAt: string;
    createdAt: string;
  };
  const res = await adminFetch<SignalItem[] | { items: SignalItem[] }>(
    "/api/admin/safety/abuse-signals?limit=40",
  );
  return { items: Array.isArray(res) ? res : res.items };
}

// 5. Moderation Cases
export async function fetchModerationCases(params: { status?: string; priority?: string } = {}) {
  type CaseItem = {
    id: string;
    caseRef: string;
    subjectUserId: string;
    source: string;
    violationCategory: string;
    severityClass: string;
    priority: string;
    status: string;
    assignedReviewerId: string | null;
    summary: string;
    createdAt: string;
  };
  const qs = new URLSearchParams({ limit: "40" });
  if (params.status) qs.set("status", params.status);
  if (params.priority) qs.set("priority", params.priority);
  const res = await adminFetch<CaseItem[] | { items: CaseItem[] }>(
    `/api/admin/safety/cases?${qs.toString()}`,
  );
  return { items: Array.isArray(res) ? res : res.items };
}

export function createModerationCase(
  input: {
    subjectUserId: string;
    source: string;
    violationCategory: string;
    priority?: string;
    summary: string;
  },
  csrfToken: string,
) {
  return adminFetch("/api/admin/safety/cases", { method: "POST", body: input, csrfToken });
}

export function updateModerationCaseStatus(
  caseId: string,
  input: { status: string; reason: string; reviewerNotes?: string },
  csrfToken: string,
) {
  return adminFetch(`/api/admin/safety/cases/${encodeURIComponent(caseId)}/status`, {
    method: "POST",
    body: input,
    csrfToken,
  });
}

// 6. Enforcements
export function fetchEnforcements(params: { status?: string; userId?: string } = {}) {
  const qs = new URLSearchParams({ limit: "50" });
  if (params.status) qs.set("status", params.status);
  if (params.userId) qs.set("userId", params.userId);
  return adminFetch<
    Array<{
      id: string;
      userId: string;
      caseId: string | null;
      enforcementType: string;
      status: string;
      violationCategory: string;
      severityClass: string;
      policyReason: string;
      decisionRef: string;
      appealEligible: boolean;
      startsAt: string;
      endsAt: string | null;
      reversedAt: string | null;
      reversalReason: string | null;
    }>
  >(`/api/admin/safety/enforcements?${qs.toString()}`);
}

export function applyEnforcementAction(
  input: {
    targetUserId: string;
    caseId?: string | null;
    enforcementType: string;
    violationCategory: string;
    policyReason: string;
    durationMinutes?: number | null;
  },
  csrfToken: string,
) {
  return adminFetch("/api/admin/safety/enforcements", {
    method: "POST",
    body: input,
    csrfToken,
  });
}

export function reverseEnforcementAction(
  enforcementId: string,
  reversalReason: string,
  csrfToken: string,
) {
  return adminFetch(`/api/admin/safety/enforcements/${encodeURIComponent(enforcementId)}/reverse`, {
    method: "POST",
    body: { reversalReason },
    csrfToken,
  });
}

// 7. Appeals
export async function fetchAdminAppeals(params: { status?: string } = {}) {
  type AppealItem = {
    id: string;
    enforcementId: string;
    userId: string;
    status: string;
    statement: string;
    assignedReviewerId: string | null;
    decidedByUserId: string | null;
    decisionReason: string | null;
    enforcementType?: string;
    decisionRef?: string;
    createdAt: string;
  };
  const qs = new URLSearchParams({ limit: "40" });
  if (params.status) qs.set("status", params.status);
  const res = await adminFetch<AppealItem[] | { items: AppealItem[] }>(
    `/api/admin/safety/appeals?${qs.toString()}`,
  );
  return { items: Array.isArray(res) ? res : res.items };
}

export function decideAdminAppeal(
  appealId: string,
  input: { decision: "accepted" | "rejected"; decisionReason: string },
  csrfToken: string,
) {
  return adminFetch(`/api/admin/safety/appeals/${encodeURIComponent(appealId)}/decide`, {
    method: "POST",
    body: input,
    csrfToken,
  });
}

// 8 & 9. Logs
export function fetchSecurityEvents(params: {
  category?: string;
  outcome?: string;
  userId?: string;
  limit?: number;
  offset?: number;
}) {
  const qs = new URLSearchParams();
  if (params.category) qs.set("category", params.category);
  if (params.outcome) qs.set("outcome", params.outcome);
  if (params.userId) qs.set("userId", params.userId);
  qs.set("limit", String(params.limit ?? 30));
  qs.set("offset", String(params.offset ?? 0));
  return adminFetch<{
    total: number;
    limit: number;
    offset: number;
    integrityModel: string;
    items: Array<{
      id: string;
      category: string;
      outcome: string;
      userId: string | null;
      requestId: string | null;
      countryApprox: string | null;
      meta: Record<string, unknown>;
      createdAt: string;
    }>;
  }>(`/api/admin/logs/security?${qs.toString()}`);
}

export function fetchAuditLogs(params: {
  category?: string;
  outcome?: string;
  actorUserId?: string;
  targetUserId?: string;
  caseRef?: string;
  limit?: number;
  offset?: number;
}) {
  const qs = new URLSearchParams();
  if (params.category) qs.set("category", params.category);
  if (params.outcome) qs.set("outcome", params.outcome);
  if (params.actorUserId) qs.set("actorUserId", params.actorUserId);
  if (params.targetUserId) qs.set("targetUserId", params.targetUserId);
  if (params.caseRef) qs.set("caseRef", params.caseRef);
  qs.set("limit", String(params.limit ?? 30));
  qs.set("offset", String(params.offset ?? 0));
  return adminFetch<{
    total: number;
    evidenceAccessEventsTotal: number;
    limit: number;
    offset: number;
    integrityModel: string;
    items: Array<{
      id: string;
      category: string;
      outcome: string;
      actorUserId: string | null;
      targetUserId: string | null;
      requestId: string | null;
      sourceContext: string | null;
      meta: Record<string, unknown>;
      createdAt: string;
    }>;
  }>(`/api/admin/logs/audit?${qs.toString()}`);
}

// 10. System Health
export function fetchSystemHealth() {
  return adminFetch<{
    checkedAt: string;
    environment: string;
    publicRegistrationEnabled: boolean;
    database: {
      status: "ok" | "error";
      latencyMs: number;
      runtimeRole: string;
      appliedMigrations: number;
    };
    redis: { status: "ok" | "error"; latencyMs: number };
    outbox: { pending: number; processing: number; failed: number; delivered: number };
    mfaEncryption: { providerName: string; activeKeyVersion: string };
    emailDeliveryMode: string;
  }>("/api/admin/system/health");
}

// Restricted Appeals Surface (`/appeals`)
export function loginRestrictedAppeal(input: { identifier: string; password: string }) {
  return adminFetch<{
    authenticated: true;
    sessionScope: "restricted_appeals";
    csrfToken: string;
    accountStatus: string;
    appealableEnforcements: Array<{
      id: string;
      enforcementType: string;
      policyReason: string;
      decisionRef: string;
      startsAt: string;
      endsAt: string | null;
    }>;
    notice: string;
  }>("/api/appeals/auth/login", { method: "POST", body: input });
}

export function fetchOwnAppeals() {
  return adminFetch<{
    enforcements: Array<{
      id: string;
      enforcementType: string;
      status: string;
      policyReason: string;
      decisionRef: string;
      appealEligible: boolean;
      startsAt: string;
      endsAt: string | null;
    }>;
    appeals: Array<{
      id: string;
      enforcementId: string;
      status: string;
      statement: string;
      decisionReason: string | null;
      createdAt: string;
      decidedAt: string | null;
    }>;
  }>("/api/appeals/mine");
}

export function submitOwnAppeal(
  input: { enforcementId: string; statement: string },
  csrfToken: string,
) {
  return adminFetch<{ appeal: { id: string; status: string }; message: string }>("/api/appeals", {
    method: "POST",
    body: input,
    csrfToken,
  });
}

// ---------------------------------------------------------------------------
// Phase 2: Universal Moderation Administration Department APIs
// ---------------------------------------------------------------------------

export interface ModerationProviderStatusEntry {
  name: string;
  mode: string;
  isSimulated: boolean;
  status: string;
}

export interface ModerationOverviewResponse {
  generatedAt: string;
  itemCounts: Record<string, number>;
  jobCounts: Record<string, number>;
  mediaCounts: Record<string, number>;
  openCriticalSafetyCases: number;
  activePolicy: {
    dictionaryVersion: string;
    policyVersion: string;
    activeRuleCount: number;
    activeAllowlistHosts: number;
    emergencyPublishRestrictionActive: boolean;
  };
  performanceMetrics: {
    completedJobs: number;
    avgJobLatencyMs: number;
    p95JobLatencyMs: number;
    measurementNote: string;
  };
  providerStatus: {
    providerMode: string;
    externalProductionProvidersConfigured: boolean;
    secondaryAi: ModerationProviderStatusEntry;
    ocr: ModerationProviderStatusEntry;
    imageModeration: ModerationProviderStatusEntry;
    malwareScanner: ModerationProviderStatusEntry;
    objectStorage: {
      reachable: boolean;
      status: string;
      endpoint: string;
      quarantineBucket: string;
      approvedBucket: string;
    };
  };
}

export interface ModerationQueueItem {
  id: string;
  contentType: string;
  externalRefId: string;
  authorUserId: string;
  visibilityScope: string;
  lifecycleState: string;
  currentRevisionNumber: number;
  priority: string;
  highestSeverity: string;
  categories: string[];
  requiresHumanReview: boolean;
  specialistCsamEscalation: boolean;
  lastInfrastructureFailure: boolean;
  assignedReviewerUserId: string | null;
  linkedCaseId: string | null;
  legalHold: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ModerationJobItem {
  id: string;
  itemId: string;
  revisionId: string;
  revisionNumber: number;
  jobType: string;
  status: string;
  priority: string;
  policyVersion: string;
  attemptCount: number;
  maxAttempts: number;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  nextAttemptAt: string;
  createdAt: string;
  completedAt: string | null;
}

export interface ModerationDecisionItem {
  id: string;
  itemId: string;
  revisionNumber: number;
  decisionSource: string;
  actorUserId: string | null;
  previousState: string;
  resultingState: string;
  verdict: string;
  severity: string;
  priority: string;
  categories: string[];
  confidencePct: number | null;
  reasonCodes: string[];
  reviewerReason: string | null;
  dictionaryVersion: string | null;
  policyVersion: string;
  isInfrastructureFailure: boolean;
  isSimulated: boolean;
  createdAt: string;
}

export interface ModerationDictionaryRecord {
  id: string;
  versionTag: string;
  name: string;
  description: string | null;
  language: string;
  status: "draft" | "active" | "archived" | "rolled_back";
  activationReason: string | null;
  activatedAt: string | null;
  createdAt: string;
  rules: Array<{
    id: string;
    ruleKey: string;
    pattern: string;
    matchStrategy: "exact_word" | "phrase" | "contextual";
    category: string;
    severity: "non_actionable" | "moderate" | "critical";
    action: "allow" | "flag_for_review" | "reject" | "quarantine";
    contextRequiredCues: string[];
    exceptions: string[];
    enabled: boolean;
    notes: string | null;
  }>;
}

export interface LinkAllowlistRecord {
  id: string;
  host: string;
  label: string;
  allowedPathPrefixes: string[];
  disallowedPathPrefixes: string[];
  allowedContexts: string[];
  enabled: boolean;
  policyVersion: number;
  notes: string | null;
  updatedAt: string;
}

export interface AdminMediaQueueItem {
  id: string;
  ownerUserId: string;
  moderationItemId: string | null;
  uploadState: string;
  visibilityScope: string;
  declaredMime: string;
  detectedMime: string | null;
  actualSizeBytes: number | null;
  originalWidth: number | null;
  originalHeight: number | null;
  metadataStripped: boolean;
  legalHold: boolean;
  legalHoldReason: string | null;
  retentionExpiresAt: string | null;
  quarantineDeletedAt: string | null;
  approvedDeletedAt: string | null;
  previewBlockedReason: string | null;
  createdAt: string;
}

export function fetchModerationOverview() {
  return adminFetch<ModerationOverviewResponse>("/api/admin/moderation/overview");
}

export function fetchModerationItems(params?: {
  queue?: "assessment" | "human_review" | "quarantined" | "critical" | "all";
  limit?: number;
}) {
  const sp = new URLSearchParams();
  if (params?.queue) sp.set("queue", params.queue);
  if (params?.limit) sp.set("limit", String(params.limit));
  const qs = sp.toString();
  return adminFetch<{ items: ModerationQueueItem[] }>(
    `/api/admin/moderation/items${qs ? `?${qs}` : ""}`,
  );
}

export function assignModerationReviewer(
  itemId: string,
  reviewerUserId: string,
  csrfToken: string,
) {
  return adminFetch<ModerationQueueItem>(`/api/admin/moderation/items/${itemId}/assign`, {
    method: "POST",
    body: { reviewerUserId },
    csrfToken,
  });
}

export function submitModerationReview(
  itemId: string,
  input: {
    action:
      | "approve"
      | "reject"
      | "quarantine"
      | "remove"
      | "escalate"
      | "mark_eligible_for_restoration"
      | "reassess";
    reason: string;
    falsePositiveCorrection?: boolean;
  },
  csrfToken: string,
) {
  return adminFetch<{
    itemId: string;
    previousState: string;
    resultingState: string;
    decisionId: string;
  }>(`/api/admin/moderation/items/${itemId}/review`, {
    method: "POST",
    body: input,
    csrfToken,
  });
}

export function fetchModerationJobs(params?: { status?: string; limit?: number }) {
  const sp = new URLSearchParams();
  if (params?.status) sp.set("status", params.status);
  if (params?.limit) sp.set("limit", String(params.limit));
  const qs = sp.toString();
  return adminFetch<{ items: ModerationJobItem[] }>(
    `/api/admin/moderation/jobs${qs ? `?${qs}` : ""}`,
  );
}

export function retryModerationJob(jobId: string, csrfToken: string) {
  return adminFetch<ModerationJobItem>(`/api/admin/moderation/jobs/${jobId}/retry`, {
    method: "POST",
    body: {},
    csrfToken,
  });
}

export function fetchModerationDecisions(params?: { itemId?: string; limit?: number }) {
  const sp = new URLSearchParams();
  if (params?.itemId) sp.set("itemId", params.itemId);
  if (params?.limit) sp.set("limit", String(params.limit));
  const qs = sp.toString();
  return adminFetch<{ items: ModerationDecisionItem[] }>(
    `/api/admin/moderation/decisions${qs ? `?${qs}` : ""}`,
  );
}

export function fetchModerationAuditLogs(limit = 40) {
  return adminFetch<{
    items: Array<{
      id: string;
      category: string;
      outcome: string;
      actorUserId: string | null;
      targetUserId: string | null;
      sourceContext: string | null;
      meta: Record<string, unknown> | null;
      createdAt: string;
    }>;
  }>(`/api/admin/moderation/audit-logs?limit=${limit}`);
}

export function setEmergencyPublishRestriction(
  input: { active: boolean; reason: string },
  csrfToken: string,
) {
  return adminFetch<{ active: boolean; reason: string }>(
    "/api/admin/moderation/emergency-publish-restriction",
    { method: "POST", body: input, csrfToken },
  );
}

export function fetchModerationDictionaries() {
  return adminFetch<{ items: ModerationDictionaryRecord[] }>("/api/admin/moderation/dictionaries");
}

export function createModerationDictionary(
  input: {
    versionTag: string;
    name: string;
    description?: string;
    language?: string;
    reason: string;
  },
  csrfToken: string,
) {
  return adminFetch<ModerationDictionaryRecord>("/api/admin/moderation/dictionaries", {
    method: "POST",
    body: input,
    csrfToken,
  });
}

export function upsertModerationFilterRule(
  dictionaryId: string,
  input: {
    ruleKey: string;
    pattern: string;
    matchStrategy: "exact_word" | "phrase" | "contextual";
    category: string;
    severity: "non_actionable" | "moderate" | "critical";
    action: "allow" | "flag_for_review" | "reject" | "quarantine";
    contextRequiredCues?: string[];
    exceptions?: string[];
    enabled?: boolean;
    notes?: string;
    reason: string;
  },
  csrfToken: string,
) {
  return adminFetch<unknown>(`/api/admin/moderation/dictionaries/${dictionaryId}/rules`, {
    method: "POST",
    body: input,
    csrfToken,
  });
}

export function activateModerationDictionary(
  dictionaryId: string,
  reason: string,
  csrfToken: string,
) {
  return adminFetch<ModerationDictionaryRecord>(
    `/api/admin/moderation/dictionaries/${dictionaryId}/activate`,
    { method: "POST", body: { reason }, csrfToken },
  );
}

export function rollbackModerationDictionary(
  dictionaryId: string,
  rollbackToDictionaryId: string,
  reason: string,
  csrfToken: string,
) {
  return adminFetch<ModerationDictionaryRecord>(
    `/api/admin/moderation/dictionaries/${dictionaryId}/rollback`,
    { method: "POST", body: { rollbackToDictionaryId, reason }, csrfToken },
  );
}

export function dryRunModerationFilters(
  input: {
    sampleText: string;
    dictionaryId?: string;
    language?: string;
    linkContext?: "general_ugc" | "profile_social" | "layout_html_css" | "official_announcement";
  },
  csrfToken: string,
) {
  return adminFetch<{
    isDryRun: boolean;
    dictionaryVersion: string;
    textAssessment: {
      normalized: {
        original: string;
        canonical: string;
        skeleton: string;
        mixedScriptDetected: boolean;
      };
      matches: Array<{
        ruleId: string;
        pattern: string;
        category: string;
        severity: string;
        action: string;
        matchedVia: string;
      }>;
      ordinaryProfanityDetected: boolean;
      targetedAbuseDetected: boolean;
      criticalSafetyDetected: boolean;
      recommendedAction: string;
      highestSeverity: string;
    };
    linkAssessment: {
      allowed: boolean;
      findings: Array<{
        raw: string;
        normalizedUrl: string | null;
        host: string | null;
        allowed: boolean;
        reasonCode: string;
      }>;
      blockedFindings: Array<{
        raw: string;
        normalizedUrl: string | null;
        host: string | null;
        allowed: boolean;
        reasonCode: string;
      }>;
    };
  }>("/api/admin/moderation/filters/dry-run", {
    method: "POST",
    body: input,
    csrfToken,
  });
}

export function fetchLinkAllowlist() {
  return adminFetch<{ items: LinkAllowlistRecord[] }>("/api/admin/moderation/link-allowlist");
}

export function upsertLinkAllowlistEntry(
  input: {
    host: string;
    label: string;
    allowedPathPrefixes: string[];
    disallowedPathPrefixes?: string[];
    allowedContexts: string[];
    enabled: boolean;
    notes?: string;
    reason: string;
  },
  csrfToken: string,
) {
  return adminFetch<LinkAllowlistRecord>("/api/admin/moderation/link-allowlist", {
    method: "POST",
    body: input,
    csrfToken,
  });
}

export function fetchAdminMediaQueue(params?: { uploadState?: string; limit?: number }) {
  const sp = new URLSearchParams();
  if (params?.uploadState) sp.set("uploadState", params.uploadState);
  if (params?.limit) sp.set("limit", String(params.limit));
  const qs = sp.toString();
  return adminFetch<{ items: AdminMediaQueueItem[] }>(
    `/api/admin/moderation/media${qs ? `?${qs}` : ""}`,
  );
}

export function setMediaLegalHold(
  mediaId: string,
  input: { legalHold: boolean; reason: string },
  csrfToken: string,
) {
  return adminFetch<AdminMediaQueueItem>(`/api/admin/moderation/media/${mediaId}/legal-hold`, {
    method: "POST",
    body: input,
    csrfToken,
  });
}

// ==================== PHASE 5: ASSET LIBRARY & COMMUNITY LAYOUTS ADMIN ====================

export interface AdminAssetsOverviewResponse {
  metrics: {
    totalAssets: number;
    activeAssets: number;
    revokedAssets: number;
    retiredAssets: number;
    pendingAssets: number;
    collectionsCount: number;
    categoriesCount: number;
    revocationsCount: number;
  };
  byType: Array<{ assetType: string; count: number }>;
}

export interface AdminAssetRow {
  id: string;
  slug: string;
  name: string;
  assetType: string;
  category: string;
  aesthetic: string;
  dominantColor: string;
  sourceType: string;
  licenseSpdx: string;
  creatorAttribution: string;
  entitlementTier: string;
  moderationStatus: string;
  availabilityStatus: string;
  revocationReason: string | null;
  revokedAt: string | null;
  assetVersion: number;
  sha256Hash: string | null;
  updatedAt: string;
}

export interface AdminLayoutsOverviewResponse {
  metrics: {
    totalLayouts: number;
    publishedLayouts: number;
    officialLayouts: number;
    pendingHumanReview: number;
    featuredLayouts: number;
    quarantinedOrRemoved: number;
    totalQualifiedApplies: number;
    totalFavorites: number;
  };
}

export interface AdminLayoutRow {
  id: string;
  slug: string;
  title: string;
  description: string;
  layoutKind: string;
  categorySlug: string;
  aesthetic: string;
  status: string;
  isFeatured: boolean;
  favoritesCount: number;
  qualifiedApplyCount: number;
  popularityScore: number;
  publishedAt: string | null;
  updatedAt: string;
  authorUsername: string;
  latestRevisionId: string | null;
  latestRevisionNumber: number;
  latestRevisionStatus: string | null;
  latestPolicyVersion: string | null;
}

export interface AdminLayoutDetailResponse {
  layout: {
    id: string;
    slug: string;
    title: string;
    description: string;
    layoutKind: string;
    category: string;
    aesthetic: string;
    status: string;
    isFeatured: boolean;
    revocationReason: string | null;
  };
  affectedProfilesCount: number;
  revisions: Array<{
    id: string;
    revisionNumber: number;
    changeSummary: string;
    status: string;
    securityPolicyVersion: string;
    sourceSha256: string;
    sanitizedHtml: string;
    sanitizedCss: string;
    assetRefs: string[];
    reviewNotes: string | null;
    reviewedByUserId: string | null;
    reviewedAt: string | null;
    createdAt: string;
  }>;
}

export function fetchAdminAssetsOverview() {
  return adminFetch<AdminAssetsOverviewResponse>("/api/admin/assets/overview");
}

export function fetchAdminAssets(params: {
  assetType?: string;
  availabilityStatus?: string;
  q?: string;
  page?: number;
  limit?: number;
}) {
  const sp = new URLSearchParams();
  if (params.assetType) sp.set("assetType", params.assetType);
  if (params.availabilityStatus) sp.set("availabilityStatus", params.availabilityStatus);
  if (params.q) sp.set("q", params.q);
  if (params.page) sp.set("page", String(params.page));
  if (params.limit) sp.set("limit", String(params.limit));
  const qs = sp.toString();
  return adminFetch<{
    items: AdminAssetRow[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }>(`/api/admin/assets${qs ? `?${qs}` : ""}`);
}

export function updateAdminAsset(
  assetId: string,
  input: { availabilityStatus?: "active" | "retired" },
  csrfToken: string,
) {
  return adminFetch<{ id: string; slug: string; availabilityStatus: string }>(
    `/api/admin/assets/${encodeURIComponent(assetId)}`,
    {
      method: "PATCH",
      body: input,
      csrfToken,
    },
  );
}

export function revokeAdminAsset(assetId: string, reason: string, csrfToken: string) {
  return adminFetch<{
    revocationId: string;
    affectedProfilesCount: number;
    revokedBundlesCount: number;
  }>(`/api/admin/assets/${encodeURIComponent(assetId)}/revoke`, {
    method: "POST",
    body: { reason },
    csrfToken,
  });
}

export function fetchAdminLayoutsOverview() {
  return adminFetch<AdminLayoutsOverviewResponse>("/api/admin/layouts/overview");
}

export function fetchAdminLayouts(params: {
  status?: string;
  layoutKind?: string;
  q?: string;
  page?: number;
  limit?: number;
}) {
  const sp = new URLSearchParams();
  if (params.status) sp.set("status", params.status);
  if (params.layoutKind) sp.set("layoutKind", params.layoutKind);
  if (params.q) sp.set("q", params.q);
  if (params.page) sp.set("page", String(params.page));
  if (params.limit) sp.set("limit", String(params.limit));
  const qs = sp.toString();
  return adminFetch<{
    items: AdminLayoutRow[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }>(`/api/admin/layouts${qs ? `?${qs}` : ""}`);
}

export function fetchAdminLayoutDetail(layoutId: string) {
  return adminFetch<AdminLayoutDetailResponse>(
    `/api/admin/layouts/${encodeURIComponent(layoutId)}`,
  );
}

export function createAdminLayoutPreview(layoutId: string, csrfToken: string, revisionId?: string) {
  return adminFetch<{
    sandboxRenderUrl: string;
    expiresAt: string;
    revisionId: string;
    revisionNumber: number;
    securityPolicyVersion: string;
  }>(`/api/admin/layouts/${encodeURIComponent(layoutId)}/preview`, {
    method: "POST",
    body: revisionId ? { revisionId } : {},
    csrfToken,
  });
}

export function decideAdminLayout(
  layoutId: string,
  input: {
    decision: "approve" | "reject" | "request_changes" | "quarantine" | "retire" | "restore";
    notes: string;
    revisionId?: string;
  },
  csrfToken: string,
) {
  return adminFetch<{ layoutId: string; slug: string; status: string; decision: string }>(
    `/api/admin/layouts/${encodeURIComponent(layoutId)}/decision`,
    {
      method: "POST",
      body: input,
      csrfToken,
    },
  );
}

export function setAdminLayoutFeatured(layoutId: string, isFeatured: boolean, csrfToken: string) {
  return adminFetch<{ layoutId: string; isFeatured: boolean }>(
    `/api/admin/layouts/${encodeURIComponent(layoutId)}/feature`,
    {
      method: "POST",
      body: { isFeatured },
      csrfToken,
    },
  );
}

export function revokeAdminLayout(layoutId: string, reason: string, csrfToken: string) {
  return adminFetch<{
    revocationId: string;
    affectedProfilesCount: number;
    revokedBundlesCount: number;
  }>(`/api/admin/layouts/${encodeURIComponent(layoutId)}/revoke`, {
    method: "POST",
    body: { reason },
    csrfToken,
  });
}
