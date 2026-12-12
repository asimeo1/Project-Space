import { describe, expect, it, vi } from "vitest";
import type { ValidatedSessionContext } from "../../auth/session.service.js";
import type { RbacRequestContext, RbacService } from "../../rbac/rbac.service.js";
import {
  assertConfigNotDangerous,
  isBlockedConfigIdentifier,
} from "../phase11/platform-config.service.js";
import { assertMaintenanceBodyKeysAllowed, MaintenanceService } from "./maintenance.service.js";
import {
  buildReadinessItems,
  READINESS_STATUSES,
  ReadinessService,
  type ReadinessConfig,
} from "./readiness.service.js";

/**
 * Phase 12 security regression suite — PURE (no database). It pins the invariants that Phase 12 can
 * only ever RESTRICT: maintenance can never enable public registration/finance, readiness can never
 * report public registration (or anything else) as ready, and the Phase 11 platform-config blocklist
 * still rejects every dangerous key. Database-backed behaviour lives in `phase12-ops.integration.test.ts`.
 */

const CTX: RbacRequestContext = { ip: "127.0.0.1", countryApprox: null, requestId: "p12-sec-reg" };
const ACTOR = {
  userId: "00000000-0000-4000-8000-000000000001",
} as unknown as ValidatedSessionContext;

const allowAllRbac = {
  assertAuthorized: vi.fn().mockResolvedValue({}),
} as unknown as RbacService;

/** A DB handle that explodes if a write path is reached (proves fail-closed rejection happens first). */
function explodingDb() {
  return {
    db: new Proxy(
      {},
      {
        get() {
          throw new Error("db_touched_unexpectedly");
        },
      },
    ),
    close: async () => undefined,
  } as never;
}

/** A DB handle whose only readable thing is the singleton maintenance row. */
function readOnlyMaintenanceDb(row: Record<string, unknown> | null) {
  return {
    db: {
      select: () => ({ from: () => ({ limit: async () => (row ? [row] : []) }) }),
    },
    close: async () => undefined,
  } as never;
}

const stateRow = (over: Record<string, unknown> = {}) => ({
  id: "00000000-0000-4000-8000-0000000000aa",
  maintenanceMode: false,
  registrationDisabled: true,
  uploadsDisabled: false,
  financeInvoicesDisabled: true,
  readOnlyMode: false,
  updatedAt: new Date("2026-01-01T00:00:00Z"),
  updatedBy: null,
  ...over,
});

describe("Phase 12 regression — maintenance can never enable registration or finance", () => {
  const SMUGGLED_KEYS = [
    "publicRegistrationEnabled",
    "PUBLIC_REGISTRATION_ENABLED",
    "public_registration",
    "registrationOpen",
    "signupEnabled",
    "paymentLiveEnabled",
    "payment.live_enabled",
    "financeActivation",
    "financeProductionActivationGate",
    "stripeLive",
    "cryptoEnabled",
    "bypassMfa",
    "productionMode",
  ];

  it("rejects any smuggled enabling key with 403 MAINTENANCE_FORBIDDEN_FLAG", () => {
    for (const key of SMUGGLED_KEYS) {
      expect(
        () =>
          assertMaintenanceBodyKeysAllowed({ [key]: true, reason: "attempting to smuggle a key" }),
        key,
      ).toThrowError(expect.objectContaining({ code: "MAINTENANCE_FORBIDDEN_FLAG" }) as never);
    }
    // Legitimate restrictive keys are allowed through to schema validation.
    expect(() =>
      assertMaintenanceBodyKeysAllowed({
        maintenanceMode: true,
        registrationDisabled: true,
        uploadsDisabled: true,
        financeInvoicesDisabled: true,
        readOnlyMode: true,
        reason: "planned maintenance window",
      }),
    ).not.toThrow();
  });

  it.each(["staging", "production"])(
    "refuses to clear registrationDisabled / financeInvoicesDisabled in %s before touching the database",
    async (env) => {
      const svc = new MaintenanceService(explodingDb(), allowAllRbac, env, false);
      for (const body of [
        { registrationDisabled: false },
        { financeInvoicesDisabled: false },
        { registrationDisabled: false, financeInvoicesDisabled: false, uploadsDisabled: true },
      ]) {
        await expect(
          svc.updateState(ACTOR, { ...body, reason: "attempt to unlock capabilities" }, CTX),
        ).rejects.toMatchObject({ code: "MAINTENANCE_ENABLE_FORBIDDEN", statusCode: 403 });
      }
    },
  );

  it("never reports public registration as open unless the owner config gate is ALSO on", async () => {
    // Even with the maintenance lock cleared (local/test), config gate false => closed.
    const svcGateOff = new MaintenanceService(
      readOnlyMaintenanceDb(stateRow({ registrationDisabled: false })),
      allowAllRbac,
      "local",
      false,
    );
    const viewOff = await svcGateOff.getState(ACTOR, CTX);
    expect(viewOff.effective.publicRegistrationOpen).toBe(false);
    expect(viewOff.effective.publicRegistrationConfigGate).toBe(false);

    // The API itself can NEVER enable registration/finance, regardless of state.
    for (const row of [null, stateRow(), stateRow({ registrationDisabled: false })]) {
      const v = await new MaintenanceService(
        readOnlyMaintenanceDb(row),
        allowAllRbac,
        "production",
        false,
      ).getState(ACTOR, CTX);
      expect(v.safeguards.canEnablePublicRegistration).toBe(false);
      expect(v.safeguards.canActivateFinance).toBe(false);
      expect(v.safeguards.clearingLockedFlags).toBe("forbidden_in_this_environment");
    }

    // Missing singleton row => fail-closed defaults.
    const missing = await new MaintenanceService(
      readOnlyMaintenanceDb(null),
      allowAllRbac,
      "production",
      false,
    ).getState(ACTOR, CTX);
    expect(missing.flags.registrationDisabled).toBe(true);
    expect(missing.flags.financeInvoicesDisabled).toBe(true);
    expect(missing.effective.publicRegistrationOpen).toBe(false);
  });

  it("rejects empty updates and short reasons without writing", async () => {
    const svc = new MaintenanceService(explodingDb(), allowAllRbac, "local", false);
    await expect(svc.updateState(ACTOR, { reason: "x" }, CTX)).rejects.toMatchObject({
      code: "INVALID_REASON",
    });
    await expect(
      svc.updateState(ACTOR, { reason: "valid reason here" }, CTX),
    ).rejects.toMatchObject({ code: "NO_MAINTENANCE_CHANGE" });
  });
});

function readinessConfig(over: { publicRegistrationEnabled: boolean }): ReadinessConfig {
  return {
    publicRegistrationEnabled: over.publicRegistrationEnabled,
    redisUrl: "redis://localhost:6379",
    s3: { endpoint: "http://localhost:9090" },
    moderation: { providerMode: "unconfigured", blogQualityProviderMode: "unconfigured" },
    messaging: {},
    retention: { purgeEnabled: false },
    public: { appEnv: "production", sandboxOrigin: undefined },
    auth: {
      email: { provider: "unconfigured" },
      antiBot: { provider: "unconfigured" },
      breachedPassword: { mode: "disabled_local" },
      ageAssurance: { provider: "unconfigured" },
      mfa: { encryptionProvider: "kms_unconfigured" },
      outboxEncryption: {},
    },
  } as unknown as ReadinessConfig;
}

describe("Phase 12 regression — readiness never marks public registration ready", () => {
  it("has no 'ready' / 'verified' status in its vocabulary", () => {
    for (const s of READINESS_STATUSES) {
      expect(s).not.toMatch(/^(ready|verified|green|satisfied|complete|passed)$/);
    }
  });

  it.each([false, true])(
    "keeps publicRegistration/production/staging ready=false even when PUBLIC_REGISTRATION_ENABLED=%s",
    async (flag) => {
      const cfg = readinessConfig({ publicRegistrationEnabled: flag });
      const items = buildReadinessItems(cfg);
      expect(items.length).toBeGreaterThanOrEqual(36);
      for (const item of items) {
        expect((READINESS_STATUSES as readonly string[]).includes(item.status), item.title).toBe(
          true,
        );
      }
      const item27 = items.find((i) => i.id === 27)!;
      expect(item27.gates.publicRegistration).toBe("blocker");
      if (flag) {
        // Config flip is surfaced as a WARNING that needs owner sign-off, never as readiness.
        expect(item27.status).toBe("owner_decision_required");
        expect(item27.runtimeObservation).toMatch(/WARNING/);
      } else {
        expect(item27.status).toBe("fail_closed");
      }

      const view = await new ReadinessService(allowAllRbac, cfg).getReadiness(ACTOR, CTX);
      expect(view.summary.publicRegistrationReady).toBe(false);
      expect(view.summary.productionReady).toBe(false);
      expect(view.summary.stagingReady).toBe(false);
      expect(view.summary.blockers.publicRegistration).toBeGreaterThan(0);
      // Finance (#35) stays fail-closed and the console cannot activate it.
      const item35 = view.items.find((i) => i.id === 35)!;
      expect(item35.status).toBe("fail_closed");
      expect(item35.evidence).toMatch(/cannot activate finance/i);
    },
  );
});

describe("Phase 12 regression — platform config dangerous keys remain blocked", () => {
  const BAD_KEYS = [
    "payment.live_enabled",
    "paymentLiveEnabled",
    "public_registration_enabled",
    "PUBLIC-REGISTRATION",
    "finance.activation",
    "finance-production-activation-gate",
    "security.bypass.mfa",
    "stripe.production.checkout",
  ];

  it("still classifies every dangerous identifier as blocked and benign ones as allowed", () => {
    for (const bad of BAD_KEYS) expect(isBlockedConfigIdentifier(bad), bad).toBe(true);
    for (const ok of ["ui.homepage.banner", "analytics.live_dashboard", "forums.pin_limit"]) {
      expect(isBlockedConfigIdentifier(ok), ok).toBe(false);
    }
  });

  it("rejects dangerous config keys, nested payload keys and string values with CONFIG_KEY_BLOCKED", () => {
    const attempts: Array<[string, Record<string, unknown>]> = [
      ["payment.live_enabled", { value: true }],
      ["ui.feature.flags", { publicRegistrationEnabled: true }],
      ["ui.feature.flags", { nested: { paymentLiveEnabled: true } }],
      ["ui.feature.flags", { flag: "payment.live_enabled" }],
      ["ui.feature.flags", { bypass_gate: true }],
    ];
    for (const [key, payload] of attempts) {
      expect(() => assertConfigNotDangerous(key, payload), key).toThrowError(
        expect.objectContaining({ code: "CONFIG_KEY_BLOCKED" }) as never,
      );
    }
    expect(() => assertConfigNotDangerous("ui.homepage.banner", { text: "hello" })).not.toThrow();
  });
});
