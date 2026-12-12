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
    method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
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
    /** Phase 11: null when no progression row exists (never a fabricated zero). */
    progressionSummary?: {
      totalXp: number;
      currentLevel: number;
      currentRankKey: string | null;
      achievementsEarnedCount: number;
      leaderboardExcluded: boolean;
    } | null;
    /** Phase 11: `authorized: false` when the viewer lacks billing/finance read. */
    entitlementSummary?:
      | {
          authorized: true;
          activeEntitlementKeys: string[];
          grants: Array<{
            entitlementKey: string;
            grantCategory: string;
            isComplimentary: boolean;
            status: string;
            grantedAt: string;
          }>;
        }
      | { authorized: false; activeEntitlementKeys: null; grants: null };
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

// ===========================================================================
// Phase 11 — admin expansion client (all routes under /api/admin/* → /v1/admin/*)
// Every write sends the CSRF token; step-up-gated routes surface MFA_STEP_UP_REQUIRED.
// ===========================================================================

/** True when the API rejected the call because fresh step-up MFA is required. */
export function isStepUpRequiredError(err: unknown): boolean {
  if (!(err instanceof AdminApiError)) return false;
  return (
    err.code === "MFA_STEP_UP_REQUIRED" ||
    err.code === "STEP_UP_REQUIRED" ||
    err.message.toLowerCase().includes("step-up")
  );
}

/** True for 401/403 responses (used to render "unauthorized" instead of fabricated zeros). */
export function isUnauthorizedError(err: unknown): boolean {
  return err instanceof AdminApiError && (err.status === 401 || err.status === 403);
}

function qsOf(params: Record<string, string | number | boolean | undefined | null>): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "") continue;
    qs.set(k, String(v));
  }
  const s = qs.toString();
  return s ? `?${s}` : "";
}

// ---- Critical incidents ----------------------------------------------------

export const INCIDENT_SEVERITY_OPTIONS = ["low", "medium", "high", "critical"] as const;
export const INCIDENT_CLASSIFICATION_OPTIONS = [
  "child_safety",
  "imminent_harm",
  "platform_abuse",
  "security_breach",
  "legal_preservation",
  "other_critical",
] as const;
export const INCIDENT_STATUS_OPTIONS = [
  "open",
  "triaging",
  "investigating",
  "escalated",
  "resolved",
  "reopened",
] as const;
export const INCIDENT_DETECTION_SOURCE_OPTIONS = [
  "staff_manual",
  "moderation_escalation",
  "automated_signal",
  "external_report",
] as const;
export const INCIDENT_LEGAL_STATUS_OPTIONS = [
  "not_applicable",
  "under_review",
  "hold_pending_legal",
  "reported_externally_recorded",
  "declined_with_rationale",
] as const;
export const INCIDENT_LINK_TYPE_OPTIONS = [
  "account",
  "moderation_report",
  "moderation_case",
  "conversation",
  "enforcement",
  "evidence_item",
  "other",
] as const;

export type IncidentSeverity = (typeof INCIDENT_SEVERITY_OPTIONS)[number];
export type IncidentClassification = (typeof INCIDENT_CLASSIFICATION_OPTIONS)[number];
export type IncidentStatus = (typeof INCIDENT_STATUS_OPTIONS)[number];
export type IncidentLegalStatus = (typeof INCIDENT_LEGAL_STATUS_OPTIONS)[number];
export type IncidentLinkType = (typeof INCIDENT_LINK_TYPE_OPTIONS)[number];

export interface CriticalIncident {
  id: string;
  incidentRef: string;
  severity: IncidentSeverity;
  classification: IncidentClassification;
  status: IncidentStatus;
  title: string;
  summary: string;
  detectionSource: string;
  assignedToUserId: string | null;
  createdByUserId: string | null;
  escalationLevel: number;
  legalReporting: {
    status: IncidentLegalStatus;
    notes: string | null;
    externalSubmission: "never_automated";
  };
  resolvedAt: string | null;
  resolvedByUserId: string | null;
  reopenedAt: string | null;
  reopenedByUserId: string | null;
  resolutionSummary: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CriticalIncidentDetail {
  incident: CriticalIncident;
  timeline: Array<{
    id: string;
    eventType: string;
    actorUserId: string | null;
    body: string | null;
    metadata: unknown;
    createdAt: string;
  }>;
  links: Array<{
    id: string;
    linkType: IncidentLinkType;
    targetRef: string;
    targetUserId: string | null;
    notes: string | null;
    createdByUserId: string | null;
    createdAt: string;
  }>;
  investigationAccessNote: string;
}

export function fetchCriticalIncidents(params: {
  status?: string;
  severity?: string;
  classification?: string;
  unassigned?: boolean;
  q?: string;
  limit?: number;
  offset?: number;
}) {
  return adminFetch<{
    total: number;
    limit: number;
    offset: number;
    items: CriticalIncident[];
  }>(
    `/api/admin/incidents${qsOf({
      status: params.status,
      severity: params.severity,
      classification: params.classification,
      unassigned: params.unassigned ? "true" : undefined,
      q: params.q,
      limit: params.limit,
      offset: params.offset,
    })}`,
  );
}

export function fetchCriticalIncidentDetail(incidentId: string) {
  return adminFetch<CriticalIncidentDetail>(
    `/api/admin/incidents/${encodeURIComponent(incidentId)}`,
  );
}

export function createCriticalIncident(
  input: {
    severity: IncidentSeverity;
    classification: IncidentClassification;
    title: string;
    summary: string;
    detectionSource?: string;
    assignedToUserId?: string | null;
  },
  csrfToken: string,
) {
  return adminFetch<CriticalIncident>("/api/admin/incidents", {
    method: "POST",
    body: input,
    csrfToken,
  });
}

function incidentPost<T>(incidentId: string, action: string, body: unknown, csrfToken: string) {
  return adminFetch<T>(`/api/admin/incidents/${encodeURIComponent(incidentId)}/${action}`, {
    method: "POST",
    body,
    csrfToken,
  });
}

export function assignCriticalIncident(
  incidentId: string,
  input: { assigneeUserId: string; reason: string },
  csrfToken: string,
) {
  return incidentPost<CriticalIncident>(incidentId, "assign", input, csrfToken);
}

export function escalateCriticalIncident(
  incidentId: string,
  input: { reason: string; newSeverity?: IncidentSeverity },
  csrfToken: string,
) {
  return incidentPost<CriticalIncident>(incidentId, "escalate", input, csrfToken);
}

export function addCriticalIncidentNote(incidentId: string, body: string, csrfToken: string) {
  return incidentPost<{ id: string; eventType: string; createdAt: string }>(
    incidentId,
    "notes",
    { body },
    csrfToken,
  );
}

export function addCriticalIncidentLink(
  incidentId: string,
  input: {
    linkType: IncidentLinkType;
    targetRef: string;
    targetUserId?: string | null;
    notes?: string | null;
  },
  csrfToken: string,
) {
  return incidentPost<Record<string, unknown>>(incidentId, "links", input, csrfToken);
}

export function resolveCriticalIncident(
  incidentId: string,
  resolutionSummary: string,
  csrfToken: string,
) {
  return incidentPost<CriticalIncident>(incidentId, "resolve", { resolutionSummary }, csrfToken);
}

export function reopenCriticalIncident(incidentId: string, reason: string, csrfToken: string) {
  return incidentPost<CriticalIncident>(incidentId, "reopen", { reason }, csrfToken);
}

/** Record-only. The platform NEVER submits anything to an external body automatically. */
export function updateCriticalIncidentLegalStatus(
  incidentId: string,
  input: { status: IncidentLegalStatus; notes: string },
  csrfToken: string,
) {
  return incidentPost<CriticalIncident>(incidentId, "legal-status", input, csrfToken);
}

// ---- Conversation investigations (grant-bound; reuses RBAC + messaging admin APIs) ----

export const INVESTIGATION_SCOPE_OPTIONS = [
  "private_messages",
  "moderation_evidence",
  "age_assurance_evidence",
  "security_records",
] as const;

export function createInvestigationGrant(
  input: {
    caseRef: string;
    granteeUserId: string;
    targetUserId: string;
    targetConversationId?: string;
    resourceScope: (typeof INVESTIGATION_SCOPE_OPTIONS)[number];
    purpose: string;
    ttlMinutes: number;
  },
  csrfToken: string,
) {
  return adminFetch<{ id: string; expiresAt: string }>("/api/admin/rbac/investigations/grants", {
    method: "POST",
    body: input,
    csrfToken,
  });
}

export function revokeInvestigationGrant(grantId: string, csrfToken: string) {
  return adminFetch<Record<string, unknown>>(
    `/api/admin/rbac/investigations/grants/${encodeURIComponent(grantId)}/revoke`,
    { method: "POST", body: {}, csrfToken },
  );
}

export interface InvestigationContextResponse {
  conversation: {
    id: string;
    type: string;
    status: string;
    title: string | null;
    participants: unknown;
  };
  window: { minSeq: number; maxSeq: number };
  grant: { id: string; caseId: string; caseRef: string; expiresAt: string };
  messages?: Array<{
    id: string;
    seq: number;
    senderUserId: string;
    senderUsername: string | null;
    status: string;
    legalHold?: boolean;
    body: string | null;
    createdAt: string;
  }>;
  [key: string]: unknown;
}

/** Grant + step-up + active case required server-side. Never bulk; ±10 message window only. */
export function inspectInvestigationConversation(
  conversationId: string,
  input: { grantId: string; anchorMessageId?: string; reason: string },
  csrfToken: string,
) {
  return adminFetch<InvestigationContextResponse>(
    `/api/admin/messaging/investigations/conversations/${encodeURIComponent(conversationId)}/context`,
    { method: "POST", body: input, csrfToken },
  );
}

// ---- Official creators -----------------------------------------------------

export interface OfficialCreatorRow {
  id: string;
  userId: string;
  publicAccountId: string;
  username: string;
  displayName: string | null;
  badgeSlug: string;
  displayLabel: string;
  status: "active" | "revoked";
  promotionalNotes: string | null;
  designatedByUserId: string | null;
  designatedAt: string;
  revokedAt: string | null;
}

export function fetchOfficialCreators(params: { status?: "active" | "revoked"; offset?: number }) {
  return adminFetch<{
    total: number;
    limit: number;
    offset: number;
    items: OfficialCreatorRow[];
  }>(`/api/admin/creators${qsOf({ status: params.status, limit: 25, offset: params.offset })}`);
}

export function designateOfficialCreator(
  input: { targetUserId: string; promotionalNotes?: string | null; reason: string },
  csrfToken: string,
) {
  return adminFetch<Record<string, unknown>>("/api/admin/creators/designate", {
    method: "POST",
    body: input,
    csrfToken,
  });
}

export function revokeOfficialCreator(userId: string, reason: string, csrfToken: string) {
  return adminFetch<Record<string, unknown>>(
    `/api/admin/creators/${encodeURIComponent(userId)}/revoke`,
    { method: "POST", body: { reason }, csrfToken },
  );
}

// ---- Business analytics ----------------------------------------------------

export type AnalyticsMetricStatus =
  "ok" | "zero" | "unavailable" | "unauthorized" | "insufficient_data" | "suppressed_small_cohort";

export interface AnalyticsMetricDto {
  status: AnalyticsMetricStatus;
  value: number | null;
  definition: string;
}

export interface AnalyticsResponse {
  generatedAt: string;
  timezone: "UTC";
  definitionVersion: string;
  minimumCohortSize: number;
  range: { from: string; to: string };
  metrics: Record<string, AnalyticsMetricDto>;
  breakdowns: {
    "subscriptions.active_by_entitlement": Array<{
      entitlementKey: string;
      metric: AnalyticsMetricDto;
    }>;
  };
  snapshots: {
    status: "ok" | "unavailable";
    note: string;
    series: Record<
      string,
      Array<{ date: string; status: AnalyticsMetricStatus; value: number | null }>
    >;
  };
}

export function fetchAdminAnalytics(from: string, to: string) {
  return adminFetch<AnalyticsResponse>(`/api/admin/analytics${qsOf({ from, to })}`);
}

// ---- SEO management --------------------------------------------------------

export const SEO_ROBOTS_OPTIONS = [
  "index,follow",
  "noindex,follow",
  "index,nofollow",
  "noindex,nofollow",
] as const;
export type SeoRobotsDirective = (typeof SEO_ROBOTS_OPTIONS)[number];

export interface SeoSettingsRow {
  id: string;
  versionTag: string;
  status: string;
  defaultTitleTemplate: string;
  defaultDescription: string;
  defaultOgImagePath: string | null;
  robotsTxt: string;
  sitemapEnabled: boolean;
  indexPublicProfiles: boolean;
  indexPublicBlogs: boolean;
  indexPublicForums: boolean;
  forceNoindexMinors: true;
  forceNoindexPrivate: true;
  activatedAt: string | null;
  activatedByUserId: string | null;
  createdByUserId: string | null;
  createdAt: string;
}

export interface SeoOverrideRow {
  id: string;
  pathPattern: string;
  title: string | null;
  description: string | null;
  canonicalPath: string | null;
  ogTitle: string | null;
  ogDescription: string | null;
  robotsDirective: SeoRobotsDirective;
  indexingAllowed: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SeoSettingsInput {
  defaultTitleTemplate: string;
  defaultDescription: string;
  defaultOgImagePath?: string | null;
  robotsTxt?: string;
  sitemapEnabled?: boolean;
  indexPublicProfiles?: boolean;
  indexPublicBlogs?: boolean;
  indexPublicForums?: boolean;
  forceNoindexMinors?: true;
  forceNoindexPrivate?: true;
}

export interface SeoOverrideInput {
  title?: string | null;
  description?: string | null;
  canonicalPath?: string | null;
  ogTitle?: string | null;
  ogDescription?: string | null;
  robotsDirective?: SeoRobotsDirective;
  indexingAllowed?: boolean;
}

export function fetchSeoSettings() {
  return adminFetch<{ items: SeoSettingsRow[] }>("/api/admin/seo/settings");
}

export function createSeoSettingsDraft(
  input: SeoSettingsInput & { versionTag: string },
  csrfToken: string,
) {
  return adminFetch<SeoSettingsRow>("/api/admin/seo/settings", {
    method: "POST",
    body: input,
    csrfToken,
  });
}

export function updateSeoSettingsDraft(
  settingsId: string,
  input: Partial<SeoSettingsInput>,
  csrfToken: string,
) {
  return adminFetch<SeoSettingsRow>(`/api/admin/seo/settings/${encodeURIComponent(settingsId)}`, {
    method: "PATCH",
    body: input,
    csrfToken,
  });
}

export function activateSeoSettings(settingsId: string, reason: string, csrfToken: string) {
  return adminFetch<{ activated: SeoSettingsRow; retiredVersionTag: string | null }>(
    `/api/admin/seo/settings/${encodeURIComponent(settingsId)}/activate`,
    { method: "POST", body: { reason }, csrfToken },
  );
}

export function fetchSeoOverrides() {
  return adminFetch<{ items: SeoOverrideRow[] }>("/api/admin/seo/overrides");
}

export function createSeoOverride(
  input: SeoOverrideInput & { pathPattern: string },
  csrfToken: string,
) {
  return adminFetch<SeoOverrideRow>("/api/admin/seo/overrides", {
    method: "POST",
    body: input,
    csrfToken,
  });
}

export function updateSeoOverride(overrideId: string, input: SeoOverrideInput, csrfToken: string) {
  return adminFetch<SeoOverrideRow>(`/api/admin/seo/overrides/${encodeURIComponent(overrideId)}`, {
    method: "PATCH",
    body: input,
    csrfToken,
  });
}

export function deleteSeoOverride(overrideId: string, csrfToken: string) {
  return adminFetch<{ id: string; deleted: true }>(
    `/api/admin/seo/overrides/${encodeURIComponent(overrideId)}`,
    { method: "DELETE", csrfToken },
  );
}

export interface SeoSitemapPreview {
  generatedAt: string;
  settingsSource: "active" | "conservative_defaults_no_active_version";
  settingsVersionTag: string | null;
  sitemapEnabled: boolean;
  enforcement: {
    minorsExcluded: true;
    nonPublicExcluded: true;
    memberOptOutExcluded: true;
    note: string;
  };
  candidates: {
    profiles: Array<{ path: string; lastModified: string }>;
    blogs: Array<{ path: string; lastModified: string }>;
  };
  truncated: { profiles: boolean; blogs: boolean };
  limitPerKind: number;
  publishedByThisEndpoint: false;
}

export function fetchSeoSitemapPreview(limit = 100) {
  return adminFetch<SeoSitemapPreview>(`/api/admin/seo/sitemap-preview${qsOf({ limit })}`);
}

// ---- Notifications admin ---------------------------------------------------

export const NOTIFICATION_CHANNEL_OPTIONS = ["in_app", "email", "push_stub"] as const;
export type NotificationChannelKey = (typeof NOTIFICATION_CHANNEL_OPTIONS)[number];

export interface NotificationTemplateRow {
  id: string;
  templateKey: string;
  channel: NotificationChannelKey;
  locale: string;
  subjectTemplate: string;
  bodyTemplate: string;
  status: string;
  version: number;
  activatedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export function fetchNotificationTemplates(params: { channel?: string; status?: string } = {}) {
  return adminFetch<{ items: NotificationTemplateRow[] }>(
    `/api/admin/notifications/templates${qsOf({ channel: params.channel, status: params.status, limit: 100 })}`,
  );
}

export function createNotificationTemplate(
  input: {
    templateKey: string;
    channel: NotificationChannelKey;
    locale?: string;
    subjectTemplate: string;
    bodyTemplate: string;
  },
  csrfToken: string,
) {
  return adminFetch<NotificationTemplateRow>("/api/admin/notifications/templates", {
    method: "POST",
    body: input,
    csrfToken,
  });
}

export function activateNotificationTemplate(templateId: string, csrfToken: string) {
  return adminFetch<NotificationTemplateRow>(
    `/api/admin/notifications/templates/${encodeURIComponent(templateId)}/activate`,
    { method: "POST", body: {}, csrfToken },
  );
}

export function previewNotificationTemplate(
  input: {
    templateId?: string;
    subjectTemplate?: string;
    bodyTemplate?: string;
    sampleVariables?: Record<string, string>;
  },
  csrfToken: string,
) {
  return adminFetch<{
    source: string;
    rendered: { subject: string; body: string };
    sampleVariablesUsed: Record<string, string>;
    sent: false;
  }>("/api/admin/notifications/templates/preview", { method: "POST", body: input, csrfToken });
}

export function sendNotificationLocalTest(templateId: string, csrfToken: string) {
  return adminFetch<{
    queued: true;
    outboxEventId: string;
    delivery: string;
    recipient: "acting_staff_member_only";
  }>("/api/admin/notifications/templates/test-send", {
    method: "POST",
    body: { templateId },
    csrfToken,
  });
}

export interface NotificationChannelConfigRow {
  channel: NotificationChannelKey;
  enabled: boolean;
  config: Record<string, unknown>;
  updatedAt: string;
}

export function fetchNotificationChannels() {
  return adminFetch<{
    items: NotificationChannelConfigRow[];
    productionProvidersAllowed: false;
  }>("/api/admin/notifications/channels");
}

export function updateNotificationChannel(
  channel: NotificationChannelKey,
  input: { enabled?: boolean },
  csrfToken: string,
) {
  return adminFetch<Record<string, unknown>>(
    `/api/admin/notifications/channels/${encodeURIComponent(channel)}`,
    { method: "PUT", body: input, csrfToken },
  );
}

export interface NotificationDiagnostics {
  generatedAt: string;
  outboxStatusCounts: Record<string, number>;
  recentByEventType: Array<{ eventType: string; status: string; count: number }>;
  recentWindowDays: number;
  oldestPendingAgeSeconds: number | null;
  channels: Array<{ channel: string; enabled: boolean; delivery: unknown }>;
  externalDelivery: "none_configured";
}

export function fetchNotificationDiagnostics() {
  return adminFetch<NotificationDiagnostics>("/api/admin/notifications/diagnostics");
}

// ---- Platform configuration revisions (dual control) -----------------------

export interface PlatformConfigRevision {
  id: string;
  configKey: string;
  revision: number;
  status: string;
  payload: Record<string, unknown>;
  changeSummary: string;
  proposedByUserId: string;
  approvedByUserId: string | null;
  proposedAt: string;
  approvedAt: string | null;
  activatedAt: string | null;
  retiredAt: string | null;
}

export function fetchConfigRevisions(params: { configKey?: string; status?: string } = {}) {
  return adminFetch<{
    total: number;
    limit: number;
    offset: number;
    items: PlatformConfigRevision[];
  }>(
    `/api/admin/config/revisions${qsOf({ configKey: params.configKey, status: params.status, limit: 50 })}`,
  );
}

export function fetchActiveConfig() {
  return adminFetch<{ items: PlatformConfigRevision[] }>("/api/admin/config/active");
}

export function proposeConfigRevision(
  input: { configKey: string; payload: Record<string, unknown>; changeSummary: string },
  csrfToken: string,
) {
  return adminFetch<PlatformConfigRevision>("/api/admin/config/revisions", {
    method: "POST",
    body: input,
    csrfToken,
  });
}

function configRevisionPost<T>(revisionId: string, action: string, body: unknown, csrf: string) {
  return adminFetch<T>(`/api/admin/config/revisions/${encodeURIComponent(revisionId)}/${action}`, {
    method: "POST",
    body,
    csrfToken: csrf,
  });
}

export function approveConfigRevision(revisionId: string, decisionNote: string, csrf: string) {
  return configRevisionPost<PlatformConfigRevision>(revisionId, "approve", { decisionNote }, csrf);
}

export function rejectConfigRevision(revisionId: string, decisionNote: string, csrf: string) {
  return configRevisionPost<PlatformConfigRevision>(revisionId, "reject", { decisionNote }, csrf);
}

export function activateConfigRevision(revisionId: string, reason: string, csrf: string) {
  return configRevisionPost<PlatformConfigRevision>(revisionId, "activate", { reason }, csrf);
}

export function rollbackConfigKey(
  configKey: string,
  input: { targetRevisionId?: string; reason: string },
  csrfToken: string,
) {
  return adminFetch<Record<string, unknown>>(
    `/api/admin/config/keys/${encodeURIComponent(configKey)}/rollback`,
    { method: "POST", body: input, csrfToken },
  );
}

// ---- Staff invites ---------------------------------------------------------

/** Display list only; the API enforces staff-role membership and hierarchy. */
export const STAFF_INVITE_ROLE_OPTIONS = [
  "owner",
  "super_admin",
  "admin",
  "trust_safety_lead",
  "moderator",
  "support_agent",
  "business_analyst",
  "content_manager",
] as const;

export interface StaffInviteRow {
  id: string;
  emailNormalized: string;
  roleKey: string;
  status: "pending" | "accepted" | "revoked" | "expired";
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
  invitedByUserId: string | null;
  createdAt: string;
}

export function fetchStaffInvites(status: "pending" | "all" = "pending") {
  return adminFetch<{
    total: number;
    limit: number;
    offset: number;
    items: StaffInviteRow[];
  }>(`/api/admin/staff-invites${qsOf({ status, limit: 50 })}`);
}

export function createStaffInvite(
  input: { email: string; roleKey: string; ttlHours?: number; reason: string },
  csrfToken: string,
) {
  return adminFetch<{
    id: string;
    emailNormalized: string;
    roleKey: string;
    expiresAt: string;
    /** Returned exactly once for manual hand-off; never persisted client-side. */
    inviteToken: string;
    tokenDelivery: "returned_once_for_manual_handoff";
    singleUse: true;
  }>("/api/admin/staff-invites", { method: "POST", body: input, csrfToken });
}

export function revokeStaffInvite(inviteId: string, reason: string, csrfToken: string) {
  return adminFetch<{ id: string; revoked: true }>(
    `/api/admin/staff-invites/${encodeURIComponent(inviteId)}/revoke`,
    { method: "POST", body: { reason }, csrfToken },
  );
}

// ---- Account credential actions (Phase 11 admin.controller additions) ------

export function requireAccountPasswordReset(userId: string, reason: string, csrfToken: string) {
  return adminFetch<{
    userId: string;
    sessionsRevoked: number;
    recoveryEmailQueued: true;
    documentedReason: string;
  }>(`/api/admin/accounts/${encodeURIComponent(userId)}/require-password-reset`, {
    method: "POST",
    body: { reason },
    csrfToken,
  });
}

export function forceAccountMfaReenrol(userId: string, reason: string, csrfToken: string) {
  return adminFetch<{
    userId: string;
    sessionsRevoked: number;
    factorsRevoked: number;
    recoveryCodesInvalidated: number;
    enrolmentRequired: true;
    documentedReason: string;
  }>(`/api/admin/accounts/${encodeURIComponent(userId)}/force-mfa-reenrol`, {
    method: "POST",
    body: { reason },
    csrfToken,
  });
}

// ---- Filter false-positive reviews (Phase 11) -----------------------------

export interface FilterFalsePositiveReview {
  id: string;
  dictionaryId: string;
  ruleKey: string;
  sampleTextRedacted: string;
  status: string;
  resolutionNotes: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export function fetchFilterFalsePositives(params: { status?: string; limit?: number } = {}) {
  return adminFetch<{ items: FilterFalsePositiveReview[]; limit: number; offset: number }>(
    `/api/admin/moderation/false-positives${qsOf(params)}`,
  );
}

export function fetchFilterDetectionStats(limit = 50) {
  return adminFetch<{
    timezone: string;
    definition: string;
    status: "ok" | "insufficient_data";
    items: Array<{
      statDate: string;
      dictionaryId: string | null;
      ruleKey: string | null;
      matchCount: number;
      blockCount: number;
    }>;
  }>(`/api/admin/moderation/false-positives/detection-stats${qsOf({ limit })}`);
}

export function createFilterFalsePositive(
  input: { dictionaryId: string; ruleKey: string; sampleTextRedacted: string },
  csrfToken: string,
) {
  return adminFetch<{ id: string; status: string }>("/api/admin/moderation/false-positives", {
    method: "POST",
    body: input,
    csrfToken,
  });
}

export function resolveFilterFalsePositive(
  reviewId: string,
  input: {
    status: "confirmed_fp" | "confirmed_tp" | "dismissed";
    resolutionNotes: string;
  },
  csrfToken: string,
) {
  return adminFetch<{ id: string; status: string; resolvedAt: string | null }>(
    `/api/admin/moderation/false-positives/${encodeURIComponent(reviewId)}/resolve`,
    { method: "POST", body: input, csrfToken },
  );
}

// ---- Phase 12 operational departments --------------------------------------

export type OpsLogSource = "ops_structured_events" | "security_events" | "audit_logs";
export type OpsLogSeverity = "debug" | "info" | "warning" | "error" | "critical";
export type OpsLogSourceStatus = "ok" | "zero" | "unavailable" | "excluded_by_filter";

export interface OpsLogEntry {
  id: string;
  source: OpsLogSource;
  sourceLabel: string;
  createdAt: string;
  severity: OpsLogSeverity;
  severityDerived: boolean;
  service: string | null;
  category: string;
  outcome: string | null;
  message: string;
  requestId: string | null;
  correlationId: string | null;
  environment: string | null;
  metadata: Record<string, unknown>;
}

export interface OpsLogsResponse {
  generatedAt: string;
  environment: string;
  limit: number;
  offset: number;
  total: number | null;
  partial: boolean;
  sources: Array<{
    source: OpsLogSource;
    label: string;
    status: OpsLogSourceStatus;
    total: number | null;
  }>;
  items: OpsLogEntry[];
  redaction: { policy: string; applied: boolean; note: string };
  severityMapping: { note: string };
  integrity: {
    tamperEvident: boolean;
    hashChain: string;
    wormArchive: string;
    externalLogSink: string;
    note: string;
  };
}

export function fetchOpsLogs(
  params: {
    source?: OpsLogSource;
    severity?: OpsLogSeverity;
    service?: string;
    category?: string;
    outcome?: string;
    q?: string;
    from?: string;
    to?: string;
    limit?: number;
    offset?: number;
  } = {},
) {
  return adminFetch<OpsLogsResponse>(`/api/admin/logs${qsOf(params)}`);
}

export type InfraState =
  "healthy" | "degraded" | "unavailable" | "not_configured" | "unknown" | "stale";

export interface InfraComponentDto {
  key: string;
  label: string;
  state: InfraState;
  detail: string;
  evidence: "live_probe" | "database_query" | "runtime_config" | "none";
  metrics?: Record<string, number | string | null>;
}

export interface InfrastructureResponse {
  checkedAt: string;
  environment: string;
  overall: InfraState;
  counts: Record<InfraState, number>;
  components: InfraComponentDto[];
  publicRegistrationEnabled: boolean | null;
  notice: string;
}

export function fetchInfrastructure() {
  return adminFetch<InfrastructureResponse>("/api/admin/infrastructure");
}

export interface MaintenanceFlags {
  maintenanceMode: boolean;
  registrationDisabled: boolean;
  uploadsDisabled: boolean;
  financeInvoicesDisabled: boolean;
  readOnlyMode: boolean;
}

export interface MaintenanceStateResponse {
  persisted: boolean;
  id: string | null;
  flags: MaintenanceFlags;
  updatedAt: string | null;
  updatedBy: string | null;
  environment: string;
  effective: { publicRegistrationOpen: boolean; publicRegistrationConfigGate: boolean };
  safeguards: {
    canEnablePublicRegistration: boolean;
    canActivateFinance: boolean;
    note: string;
    clearingLockedFlags: string;
  };
  enforcement: { status: string; note: string };
  changed?: boolean;
}

export function fetchMaintenanceState() {
  return adminFetch<MaintenanceStateResponse>("/api/admin/ops/maintenance");
}

export function updateMaintenanceState(
  input: Partial<MaintenanceFlags> & { reason: string },
  csrfToken: string,
) {
  return adminFetch<MaintenanceStateResponse>("/api/admin/ops/maintenance", {
    method: "POST",
    body: input,
    csrfToken,
  });
}

export type ReadinessStatus =
  | "implemented_local"
  | "partial_local"
  | "fail_closed"
  | "not_configured"
  | "owner_decision_required"
  | "external_pending";

export interface ReadinessItemDto {
  id: number;
  title: string;
  status: ReadinessStatus;
  gates: {
    staging: "blocker" | "non_blocker";
    production: "blocker" | "non_blocker";
    publicRegistration: "blocker" | "non_blocker";
  };
  evidence: string;
  runtimeObservation?: string;
  decisionRefs: string[];
}

export interface ReadinessResponse {
  generatedAt: string;
  environment: string;
  source: string;
  registerReference: string;
  itemCount: number;
  summary: {
    byStatus: Record<ReadinessStatus, number>;
    blockers: { staging: number; production: number; publicRegistration: number };
    stagingReady: boolean;
    productionReady: boolean;
    publicRegistrationReady: boolean;
  };
  disclaimers: string[];
  items: ReadinessItemDto[];
}

export function fetchReadiness() {
  return adminFetch<ReadinessResponse>("/api/admin/readiness");
}

/**
 * Accept a staff invitation as the signed-in invitee (account must own the invited, verified email).
 * Grants the role with a required, unverified MFA factor; staff access stays inactive until MFA is
 * verified and all existing sessions are revoked server-side.
 */
export function acceptStaffInvite(token: string, csrfToken: string) {
  return adminFetch<{
    accepted: true;
    inviteId: string;
    roleKey: string;
    roleGranted: true;
    staffAccessActive: false;
    mfaEnrolmentRequired: true;
    nextStep: "mfa_enrolment_required";
    sessionsRevoked: true;
    message: string;
  }>("/api/auth/staff-invites/accept", { method: "POST", body: { token }, csrfToken });
}
