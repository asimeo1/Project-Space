import { describe, expect, it } from "vitest";
import {
  defaultFlagsForEnvironment,
  evaluateMaintenanceBlock,
  MaintenanceGate,
  type MaintenanceFlagsSnapshot,
} from "./maintenance-gate.js";

const OPEN: MaintenanceFlagsSnapshot = {
  maintenanceMode: false,
  registrationDisabled: false,
  uploadsDisabled: false,
  financeInvoicesDisabled: false,
  readOnlyMode: false,
};

describe("evaluateMaintenanceBlock", () => {
  it("never blocks when no maintenance row has been persisted (config gates stay authoritative)", () => {
    expect(evaluateMaintenanceBlock(null, "registration")).toBeNull();
    expect(evaluateMaintenanceBlock(null, "uploads")).toBeNull();
    expect(evaluateMaintenanceBlock(null, "finance_invoices")).toBeNull();
  });

  it("allows capabilities when no flag is set (never enables anything by itself)", () => {
    expect(evaluateMaintenanceBlock(OPEN, "registration")).toBeNull();
    expect(evaluateMaintenanceBlock(OPEN, "uploads")).toBeNull();
    expect(evaluateMaintenanceBlock(OPEN, "finance_invoices")).toBeNull();
  });

  it("maps each capability to its own lock", () => {
    expect(
      evaluateMaintenanceBlock({ ...OPEN, registrationDisabled: true }, "registration")?.code,
    ).toBe("MAINTENANCE_REGISTRATION_DISABLED");
    expect(evaluateMaintenanceBlock({ ...OPEN, uploadsDisabled: true }, "uploads")?.code).toBe(
      "MAINTENANCE_UPLOADS_DISABLED",
    );
    expect(
      evaluateMaintenanceBlock({ ...OPEN, financeInvoicesDisabled: true }, "finance_invoices")
        ?.code,
    ).toBe("MAINTENANCE_FINANCE_INVOICES_DISABLED");
    // A lock for one capability does not block the others.
    expect(evaluateMaintenanceBlock({ ...OPEN, uploadsDisabled: true }, "registration")).toBeNull();
  });

  it("maintenance mode and read-only mode block all guarded capabilities", () => {
    for (const cap of ["registration", "uploads", "finance_invoices"] as const) {
      expect(evaluateMaintenanceBlock({ ...OPEN, maintenanceMode: true }, cap)?.code).toBe(
        "MAINTENANCE_MODE_ACTIVE",
      );
      expect(evaluateMaintenanceBlock({ ...OPEN, readOnlyMode: true }, cap)?.code).toBe(
        "MAINTENANCE_READ_ONLY",
      );
    }
  });
});

describe("MaintenanceGate", () => {
  function gateWith(select: () => Promise<unknown[]>, appEnv = "local") {
    const db = {
      select: () => ({ from: () => ({ limit: select }) }),
    };
    return new MaintenanceGate({ db } as never, appEnv);
  }

  it("fails closed with 503 when the state cannot be read", async () => {
    const gate = gateWith(async () => {
      throw new Error("db down");
    });
    await expect(gate.assertAllowed("uploads")).rejects.toMatchObject({
      statusCode: 503,
      code: "MAINTENANCE_STATE_UNAVAILABLE",
    });
  });

  it("throws 503 with a clear code when a flag is set", async () => {
    const gate = gateWith(async () => [{ ...OPEN, financeInvoicesDisabled: true }]);
    await expect(gate.assertAllowed("finance_invoices")).rejects.toMatchObject({
      statusCode: 503,
      code: "MAINTENANCE_FINANCE_INVOICES_DISABLED",
    });
    await expect(gate.assertAllowed("uploads")).resolves.toBeUndefined();
  });

  it("with no row: local/test add no restriction, hosted environments use fail-closed defaults", async () => {
    await expect(
      gateWith(async () => [], "local").assertAllowed("registration"),
    ).resolves.toBeUndefined();
    await expect(
      gateWith(async () => [], "test").assertAllowed("finance_invoices"),
    ).resolves.toBeUndefined();
    for (const env of ["staging", "production", "something-else"]) {
      const gate = gateWith(async () => [], env);
      await expect(gate.assertAllowed("registration")).rejects.toMatchObject({
        statusCode: 503,
        code: "MAINTENANCE_REGISTRATION_DISABLED",
      });
      await expect(gate.assertAllowed("finance_invoices")).rejects.toMatchObject({
        code: "MAINTENANCE_FINANCE_INVOICES_DISABLED",
      });
      await expect(gate.assertAllowed("uploads")).resolves.toBeUndefined();
    }
  });

  it("defaultFlagsForEnvironment is null only for local/test", () => {
    expect(defaultFlagsForEnvironment("local")).toBeNull();
    expect(defaultFlagsForEnvironment("test")).toBeNull();
    expect(defaultFlagsForEnvironment("staging")?.registrationDisabled).toBe(true);
    expect(defaultFlagsForEnvironment("production")?.financeInvoicesDisabled).toBe(true);
  });
});
