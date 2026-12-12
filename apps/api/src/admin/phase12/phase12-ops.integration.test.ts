import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ageAssuranceRecords,
  auditLogs,
  evaluateAgeState,
  opsStructuredEvents,
  platformMaintenanceState,
  roles,
  securityEvents,
  userAgeState,
  userEmails,
  userRoles,
  users,
} from "@retro-social/db";
import { and, createDb, eq, seedRbacCatalogue, type DbHandle } from "@retro-social/db/client";
import {
  buildRoleConnectionString,
  DATABASE_ROLES,
  provisionDatabaseRoles,
} from "@retro-social/db/roles";
import {
  createMigratedTestDb,
  requireDisposableTestDatabaseUrl,
  truncateAllAppTables,
} from "@retro-social/db/test-utils";
import type { ValidatedSessionContext } from "../../auth/session.service.js";
import { RbacService, type RbacRequestContext } from "../../rbac/rbac.service.js";
import { CentralLogsService } from "./central-logs.service.js";
import {
  InfrastructureService,
  rollupInfraState,
  WORKER_HEARTBEAT_CATEGORY,
  type InfraConfig,
  type SystemHealthProvider,
} from "./infrastructure.service.js";
import { MaintenanceGate } from "./maintenance-gate.js";
import { assertMaintenanceBodyKeysAllowed, MaintenanceService } from "./maintenance.service.js";
import { redactLogMetadata, REDACTED } from "./ops-redaction.js";
import { buildReadinessItems, type ReadinessConfig } from "./readiness.service.js";

const TEST_DB_URL = process.env.TEST_DATABASE_URL;
const describeDb = TEST_DB_URL ? describe : describe.skip;

const CTX: RbacRequestContext = { ip: "127.0.0.1", countryApprox: null, requestId: "phase12-test" };

const INFRA_CFG: InfraConfig = {
  public: { appEnv: "local", sandboxOrigin: "http://127.0.0.1:3100" },
  s3: { endpoint: "http://127.0.0.1:9090" },
  auth: { email: { provider: "local_mailpit" } },
} as unknown as InfraConfig;

const READINESS_CFG = {
  publicRegistrationEnabled: false,
  redisUrl: "redis://:pw@127.0.0.1:6379",
  s3: { endpoint: "http://127.0.0.1:9090" },
  retention: { purgeEnabled: false },
  moderation: {
    providerMode: "synthetic_local_adapter",
    blogQualityProviderMode: "synthetic_local_adapter",
  },
  public: { appEnv: "local", sandboxOrigin: "http://127.0.0.1:3100" },
  auth: {
    email: { provider: "local_mailpit" },
    antiBot: { provider: "unconfigured" },
    breachedPassword: { mode: "disabled_local" },
    ageAssurance: { provider: "dob_only_unverified" },
    mfa: { encryptionProvider: "local_key_ring" },
    outboxEncryption: { provider: "local_key_ring" },
  },
} as unknown as ReadinessConfig;

function healthyProvider(
  overrides: Partial<Awaited<ReturnType<SystemHealthProvider["getSystemHealth"]>>> = {},
) {
  return {
    async getSystemHealth() {
      return {
        checkedAt: new Date().toISOString(),
        environment: "local",
        publicRegistrationEnabled: false,
        database: {
          status: "ok",
          latencyMs: 3,
          runtimeRole: "retro_api_runtime",
          appliedMigrations: 27,
        },
        redis: { status: "ok", latencyMs: 2 },
        outbox: { pending: 0, processing: 0, failed: 0, delivered: 5 },
        mfaEncryption: { providerName: "local", activeKeyVersion: "v1" },
        emailDeliveryMode: "local_mailpit",
        ...overrides,
      } as Awaited<ReturnType<SystemHealthProvider["getSystemHealth"]>>;
    },
  } satisfies SystemHealthProvider;
}

// -------------------------------------------------------------------------------------------------
// Pure (no database) checks
// -------------------------------------------------------------------------------------------------
describe("Phase 12 ops — pure invariants", () => {
  it("redacts secrets, emails, IPs, tokens and user identifiers from log metadata", () => {
    const out = redactLogMetadata({
      reason: "rotating keys",
      password: "hunter2",
      apiKey: "abcd",
      userId: randomUUID(),
      nested: { sessionToken: "x", note: "contact bob@example.com from 10.1.2.3" },
      list: ["Bearer abcdefghijklmnop", "fine"],
      opaque: "a".repeat(64),
      ok: 3,
    });
    expect(out.reason).toBe("rotating keys");
    expect(out.password).toBe(REDACTED);
    expect(out.apiKey).toBe(REDACTED);
    expect(out.userId).toBe(REDACTED);
    expect((out.nested as Record<string, unknown>).sessionToken).toBe(REDACTED);
    expect((out.nested as Record<string, unknown>).note).toBe(REDACTED);
    expect((out.list as unknown[])[0]).toBe(REDACTED);
    expect((out.list as unknown[])[1]).toBe("fine");
    expect(out.opaque).toBe(REDACTED);
    expect(out.ok).toBe(3);
  });

  it("readiness register covers items #1-#36, never claims ready, and keeps payments/registration gated", () => {
    const items = buildReadinessItems(READINESS_CFG);
    expect(items.map((i) => i.id)).toEqual(Array.from({ length: 36 }, (_, i) => i + 1));
    const allowed = new Set([
      "implemented_local",
      "partial_local",
      "fail_closed",
      "not_configured",
      "owner_decision_required",
      "external_pending",
    ]);
    for (const i of items) {
      expect(allowed.has(i.status)).toBe(true);
      expect(i.evidence.length).toBeGreaterThan(10);
    }
    // Immutable audit archival is NOT configured; payments stay fail-closed; registration is closed.
    expect(items.find((i) => i.id === 14)!.status).toBe("not_configured");
    expect(items.find((i) => i.id === 35)!.status).toBe("fail_closed");
    expect(items.find((i) => i.id === 27)!.status).toBe("fail_closed");
    // Warns (and is NOT fail_closed) if public registration is somehow enabled in config.
    const open = buildReadinessItems({ ...READINESS_CFG, publicRegistrationEnabled: true });
    expect(open.find((i) => i.id === 27)!.status).toBe("owner_decision_required");
    expect(open.find((i) => i.id === 27)!.runtimeObservation).toMatch(/WARNING/);
    // Most blockers remain owner/infra dependent.
    const nonLocal = items.filter(
      (i) => !["implemented_local", "partial_local"].includes(i.status),
    ).length;
    expect(nonLocal).toBeGreaterThanOrEqual(24);
  });

  it("maintenance API rejects any attempt to smuggle public-registration or payment activation keys", () => {
    for (const key of [
      "publicRegistrationEnabled",
      "PUBLIC_REGISTRATION",
      "financeActivation",
      "paymentsLive",
      "liveFinanceEnabled",
      "bypassActivationGate",
    ]) {
      expect(() => assertMaintenanceBodyKeysAllowed({ [key]: true, reason: "attempt" })).toThrow(
        expect.objectContaining({ code: "MAINTENANCE_FORBIDDEN_FLAG" }),
      );
    }
    // Allowed flags and harmless unknown keys pass this guard (unknown keys are rejected later by strict schema).
    expect(() =>
      assertMaintenanceBodyKeysAllowed({ maintenanceMode: true, reason: "ok", whatever: 1 }),
    ).not.toThrow();
  });

  it("infrastructure rollup never reports healthy while anything is unknown or not configured", () => {
    const comp = (
      key: string,
      state: "healthy" | "unknown" | "not_configured" | "unavailable",
    ) => ({
      key,
      label: key,
      state,
      detail: "",
      evidence: "none" as const,
    });
    expect(rollupInfraState([comp("database", "healthy"), comp("redis", "healthy")])).toBe(
      "healthy",
    );
    expect(rollupInfraState([comp("database", "healthy"), comp("x", "unknown")])).toBe("unknown");
    expect(rollupInfraState([comp("database", "healthy"), comp("x", "not_configured")])).toBe(
      "unknown",
    );
    expect(rollupInfraState([comp("database", "unavailable"), comp("redis", "healthy")])).toBe(
      "unavailable",
    );
  });
});

// -------------------------------------------------------------------------------------------------
// Database-backed checks
// -------------------------------------------------------------------------------------------------
describeDb("Phase 12 ops departments integration (real PostgreSQL)", () => {
  let adminHandle: DbHandle;
  let dbHandle: DbHandle;
  let rbac: RbacService;
  let logs: CentralLogsService;
  let infra: InfrastructureService;
  let maintenance: MaintenanceService;

  let ownerId: string;
  let adminId: string;
  let superAdminId: string;
  let tsLeadId: string;
  let moderatorId: string;

  async function createUser(username: string): Promise<string> {
    const id = randomUUID();
    const now = new Date();
    await adminHandle.db.insert(users).values({
      id,
      username,
      usernameNormalized: username.toLowerCase(),
      displayName: username,
      accountStatus: "active",
      emailVerifiedAt: now,
    });
    await adminHandle.db.insert(userEmails).values({
      userId: id,
      email: `${username}@example.test`,
      emailNormalized: `${username.toLowerCase()}@example.test`,
      isPrimary: true,
      createdAt: now,
      updatedAt: now,
      verifiedAt: now,
    });
    const [assurance] = await adminHandle.db
      .insert(ageAssuranceRecords)
      .values({
        userId: id,
        provider: "synthetic_local",
        status: "verified",
        confidence: 99,
        evidenceMeta: { test: true },
      })
      .returning({ id: ageAssuranceRecords.id });
    const evaluated = evaluateAgeState({
      dateOfBirth: "1990-05-15",
      ageAssuranceStatus: "verified",
      ageAssuranceConfidence: 99,
      verifiedAssuranceRecordId: assurance!.id,
      asOfDate: new Date(),
    });
    await adminHandle.db.insert(userAgeState).values({
      userId: id,
      dateOfBirth: "1990-05-15",
      ageBand: evaluated.ageBand,
      ageEligibility: evaluated.ageEligibility,
      ageAssuranceStatus: evaluated.ageAssuranceStatus,
      ageAssuranceConfidence: 99,
      verifiedAssuranceRecordId: assurance!.id,
      ageRestrictions: evaluated.ageRestrictions,
    });
    return id;
  }

  async function grantRole(userId: string, roleKey: string): Promise<void> {
    const [role] = await adminHandle.db.select().from(roles).where(eq(roles.key, roleKey)).limit(1);
    expect(role).toBeTruthy();
    await adminHandle.db
      .insert(userRoles)
      .values({ userId, roleId: role!.id, assignedByUserId: userId })
      .onConflictDoNothing();
  }

  function staffSession(userId: string, opts: { stepUp?: boolean } = {}): ValidatedSessionContext {
    const now = new Date();
    return {
      sessionId: randomUUID(),
      userId,
      sessionScope: "standard",
      sessionPrivilegeTier: "staff",
      mfaVerifiedAt: now,
      lastStepUpAt: opts.stepUp === false ? null : now,
      isStaffAccount: true,
      hasVerifiedMfaFactor: true,
      createdAt: now,
      lastSeenAt: now,
      idleExpiresAt: new Date(now.getTime() + 3_600_000),
      absoluteExpiresAt: new Date(now.getTime() + 7_200_000),
      lastReauthenticatedAt: now,
    } as unknown as ValidatedSessionContext;
  }

  beforeAll(async () => {
    const adminUrl = requireDisposableTestDatabaseUrl();
    adminHandle = await createMigratedTestDb(adminUrl);
    const rolePassword = "phase12_ops_test_role_password_2026";
    await provisionDatabaseRoles(adminUrl, { rolePassword });
    await truncateAllAppTables(adminHandle);
    await seedRbacCatalogue(adminHandle.db);

    dbHandle = createDb({
      connectionString: buildRoleConnectionString(
        adminUrl,
        DATABASE_ROLES.apiRuntime,
        rolePassword,
      ),
    });

    const suffix = Date.now().toString(36);
    ownerId = await createUser(`p12_owner_${suffix}`);
    adminId = await createUser(`p12_admin_${suffix}`);
    superAdminId = await createUser(`p12_super_${suffix}`);
    tsLeadId = await createUser(`p12_ts_${suffix}`);
    moderatorId = await createUser(`p12_mod_${suffix}`);
    await grantRole(ownerId, "owner");
    await grantRole(adminId, "admin");
    await grantRole(superAdminId, "super_admin");
    await grantRole(tsLeadId, "trust_safety_lead");
    await grantRole(moderatorId, "moderator");

    rbac = new RbacService(dbHandle, {
      auth: { sessions: { staffStepUpWindowSeconds: 600 } },
    } as never);
    logs = new CentralLogsService(dbHandle, rbac, "local");
    infra = new InfrastructureService(dbHandle, rbac, healthyProvider(), INFRA_CFG);
    maintenance = new MaintenanceService(dbHandle, rbac, "local", false);
  }, 180_000);

  afterAll(async () => {
    await dbHandle?.close();
    await adminHandle?.close();
  });

  it("RBAC: ops.* permissions follow the assignment matrix (maintenance.manage is owner+admin only)", async () => {
    // Everyone listed can read what they are meant to read.
    await expect(logs.listLogs(staffSession(ownerId), {}, CTX)).resolves.toBeDefined();
    await expect(logs.listLogs(staffSession(adminId), {}, CTX)).resolves.toBeDefined();
    await expect(logs.listLogs(staffSession(tsLeadId), {}, CTX)).resolves.toBeDefined();
    // Moderators hold no ops permissions.
    await expect(logs.listLogs(staffSession(moderatorId), {}, CTX)).rejects.toMatchObject({
      code: "INSUFFICIENT_PERMISSIONS",
    });
    await expect(infra.getInfrastructure(staffSession(moderatorId), CTX)).rejects.toMatchObject({
      code: "INSUFFICIENT_PERMISSIONS",
    });
    // Trust & Safety lead reads logs/readiness but not infrastructure.
    await expect(infra.getInfrastructure(staffSession(tsLeadId), CTX)).rejects.toMatchObject({
      code: "INSUFFICIENT_PERMISSIONS",
    });
    // Super admin can read infrastructure but may NOT change maintenance flags.
    await expect(infra.getInfrastructure(staffSession(superAdminId), CTX)).resolves.toBeDefined();
    await expect(
      maintenance.updateState(
        staffSession(superAdminId),
        { maintenanceMode: true, reason: "super admin must not manage" },
        CTX,
      ),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_PERMISSIONS" });
  });

  it("central logs: labels sources, redacts metadata, never claims WORM, and distinguishes zero from ok", async () => {
    await adminHandle.db.insert(opsStructuredEvents).values({
      severity: "error",
      service: "api",
      category: "api.unhandled_error",
      requestId: "req-abc-123",
      message: "Upstream failure while contacting user alice@example.com",
      metadataJson: {
        password: "hunter2",
        sessionToken: "tok",
        detail: "boom",
        clientIp: "10.9.8.7",
      },
      environment: "local",
    });
    await adminHandle.db.insert(auditLogs).values({
      category: "admin.test.seeded",
      outcome: "denied",
      requestId: "req-audit-1",
      meta: { reason: "seed", targetUserId: randomUUID() },
    });

    const res = await logs.listLogs(staffSession(ownerId), {}, CTX);
    expect(res.integrity.tamperEvident).toBe(false);
    expect(res.integrity.wormArchive).toBe("not_configured");
    expect(res.integrity.note).toMatch(/NOT tamper-proof/);
    expect(JSON.stringify(res)).not.toMatch(/hunter2|alice@example\.com|10\.9\.8\.7/);

    const ops = res.items.find((i) => i.source === "ops_structured_events")!;
    expect(ops.sourceLabel).toContain("ops_structured_events");
    expect(ops.severityDerived).toBe(false);
    expect(ops.metadata.password).toBe(REDACTED);
    expect(ops.metadata.sessionToken).toBe(REDACTED);
    expect(ops.metadata.detail).toBe("boom");
    expect(ops.message).toBe(REDACTED);

    const audit = res.items.find(
      (i) => i.source === "audit_logs" && i.category === "admin.test.seeded",
    )!;
    expect(audit.severity).toBe("warning");
    expect(audit.severityDerived).toBe(true);
    expect(audit.metadata.targetUserId).toBe(REDACTED);

    // security_events was queried and is empty → "zero" (not "unavailable"), total is a real 0.
    const sec = res.sources.find((s) => s.source === "security_events")!;
    expect(sec.status).toBe("zero");
    expect(sec.total).toBe(0);
    expect(res.partial).toBe(false);

    // Filters: outcome excludes ops events honestly rather than reporting zero.
    const denied = await logs.listLogs(staffSession(ownerId), { outcome: "denied" }, CTX);
    expect(denied.sources.find((s) => s.source === "ops_structured_events")!.status).toBe(
      "excluded_by_filter",
    );
    expect(denied.items.every((i) => i.source !== "ops_structured_events")).toBe(true);

    // security_events becomes "ok" once it has a row.
    await adminHandle.db.insert(securityEvents).values({
      category: "auth.test_seeded",
      outcome: "failure",
      ip: "10.0.0.5",
      meta: {},
    });
    const withSec = await logs.listLogs(
      staffSession(ownerId),
      { sources: ["security_events"] },
      CTX,
    );
    expect(withSec.sources.find((s) => s.source === "security_events")!.status).toBe("ok");
    expect(JSON.stringify(withSec)).not.toContain("10.0.0.5");
  });

  it("infrastructure: unknown without heartbeat, healthy/stale from heartbeat age, unavailable DB is honest", async () => {
    const owner = staffSession(ownerId);
    const first = await infra.getInfrastructure(owner, CTX);
    const worker = first.components.find((c) => c.key === "worker_heartbeat")!;
    expect(worker.state).toBe("unknown");
    expect(first.components.find((c) => c.key === "external_log_sink")!.state).toBe(
      "not_configured",
    );
    expect(first.components.find((c) => c.key === "alerting")!.state).toBe("not_configured");
    expect(first.components.find((c) => c.key === "database")!.state).toBe("healthy");
    // Several components are unknown/not_configured, so the overall state is never "healthy".
    expect(first.overall).toBe("unknown");

    const now = new Date();
    await adminHandle.db.insert(opsStructuredEvents).values({
      severity: "info",
      service: "worker",
      category: WORKER_HEARTBEAT_CATEGORY,
      message: "worker alive",
      environment: "local",
      createdAt: new Date(now.getTime() - 30_000),
    });
    const healthy = await infra.getInfrastructure(owner, CTX, now);
    expect(healthy.components.find((c) => c.key === "worker_heartbeat")!.state).toBe("healthy");

    const later = new Date(now.getTime() + 30 * 60_000);
    const stale = await infra.getInfrastructure(owner, CTX, later);
    expect(stale.components.find((c) => c.key === "worker_heartbeat")!.state).toBe("stale");
    expect(stale.overall).toBe("degraded");

    const down = new InfrastructureService(
      dbHandle,
      rbac,
      healthyProvider({
        database: {
          status: "error",
          latencyMs: 5000,
          runtimeRole: "unknown",
          appliedMigrations: 0,
        },
      }),
      INFRA_CFG,
    );
    const broken = await down.getInfrastructure(owner, CTX);
    expect(broken.components.find((c) => c.key === "database")!.state).toBe("unavailable");
    expect(broken.overall).toBe("unavailable");

    const failing = new InfrastructureService(
      dbHandle,
      rbac,
      {
        async getSystemHealth() {
          throw new Error("probe exploded");
        },
      },
      INFRA_CFG,
    );
    const unknown = await failing.getInfrastructure(owner, CTX);
    expect(unknown.components.find((c) => c.key === "database")!.state).toBe("unknown");
  });

  it("maintenance: step-up enforced, audited, singleton, restrictive-only, and locks cannot be cleared outside local/test", async () => {
    const admin = staffSession(adminId);

    // Defaults before any write are fail-closed and not persisted.
    const before = await maintenance.getState(admin, CTX);
    expect(before.persisted).toBe(false);
    expect(before.flags.registrationDisabled).toBe(true);
    expect(before.flags.financeInvoicesDisabled).toBe(true);
    expect(before.safeguards.canEnablePublicRegistration).toBe(false);
    expect(before.safeguards.canActivateFinance).toBe(false);
    expect(before.enforcement.status).toBe("enforced_partial");

    // Step-up is required for writes.
    await expect(
      maintenance.updateState(
        staffSession(adminId, { stepUp: false }),
        { maintenanceMode: true, reason: "planned database maintenance" },
        CTX,
      ),
    ).rejects.toMatchObject({ code: "STEP_UP_MFA_REQUIRED" });

    // Validation.
    await expect(
      maintenance.updateState(admin, { reason: "no flags provided here" }, CTX),
    ).rejects.toMatchObject({ code: "NO_MAINTENANCE_CHANGE" });

    const updated = await maintenance.updateState(
      admin,
      { maintenanceMode: true, uploadsDisabled: true, reason: "planned database maintenance" },
      CTX,
    );
    expect(updated.changed).toBe(true);
    expect(updated.flags.maintenanceMode).toBe(true);
    expect(updated.flags.uploadsDisabled).toBe(true);
    expect(updated.updatedBy).toBe(adminId);
    expect(updated.effective.publicRegistrationOpen).toBe(false);

    // No-op does not write another audit row.
    const noop = await maintenance.updateState(
      admin,
      { maintenanceMode: true, reason: "idempotent repeat call" },
      CTX,
    );
    expect(noop.changed).toBe(false);

    const rows = await adminHandle.db.select().from(platformMaintenanceState);
    expect(rows).toHaveLength(1); // singleton

    const audits = await adminHandle.db
      .select()
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.category, "admin.ops.maintenance_updated"),
          eq(auditLogs.actorUserId, adminId),
        ),
      );
    expect(audits).toHaveLength(1);
    expect(audits[0]!.meta).toMatchObject({ reason: "planned database maintenance" });
    const events = await adminHandle.db
      .select()
      .from(opsStructuredEvents)
      .where(eq(opsStructuredEvents.category, "admin.maintenance_updated"));
    expect(events).toHaveLength(1);

    // Outside local/test the registration + finance locks can never be cleared via the API.
    const staging = new MaintenanceService(dbHandle, rbac, "staging", false);
    await expect(
      staging.updateState(
        admin,
        { registrationDisabled: false, reason: "attempt to reopen registration" },
        CTX,
      ),
    ).rejects.toMatchObject({ code: "MAINTENANCE_ENABLE_FORBIDDEN" });
    await expect(
      staging.updateState(
        admin,
        { financeInvoicesDisabled: false, reason: "attempt to reopen invoices" },
        CTX,
      ),
    ).rejects.toMatchObject({ code: "MAINTENANCE_ENABLE_FORBIDDEN" });
    const denied = await adminHandle.db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.category, "admin.ops.maintenance_denied"));
    expect(denied.length).toBeGreaterThanOrEqual(2);
    // Locks are still set.
    const after = await maintenance.getState(admin, CTX);
    expect(after.flags.registrationDisabled).toBe(true);
    expect(after.flags.financeInvoicesDisabled).toBe(true);

    // Setting (restricting) is always allowed, even in staging.
    const restrict = await staging.updateState(
      admin,
      { readOnlyMode: true, reason: "freeze writes during incident" },
      CTX,
    );
    expect(restrict.flags.readOnlyMode).toBe(true);
  });

  it("maintenance gate: enforces persisted flags fail-closed and can only block", async () => {
    const gate = new MaintenanceGate(dbHandle, "local");
    // The previous test persisted: maintenanceMode+uploadsDisabled+readOnlyMode, registration/finance locked.
    await expect(gate.assertAllowed("uploads")).rejects.toMatchObject({
      statusCode: 503,
      code: "MAINTENANCE_MODE_ACTIVE",
    });
    await expect(gate.assertAllowed("registration")).rejects.toMatchObject({
      statusCode: 503,
    });
    await expect(gate.assertAllowed("finance_invoices")).rejects.toMatchObject({
      statusCode: 503,
    });
  });
});
