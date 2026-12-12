import { HttpStatus } from "@nestjs/common";
import { opsStructuredEvents, platformMaintenanceState } from "@retro-social/db";
import {
  eq,
  recordAuditLog,
  withTransaction,
  type DbHandle,
  type Tx,
} from "@retro-social/db/client";
import { AuthApiError } from "../../auth/auth.errors.js";
import type { ValidatedSessionContext } from "../../auth/session.service.js";
import { RbacService, type RbacRequestContext } from "../../rbac/rbac.service.js";
import { badRequest, forbidden, isoOrNull } from "../phase11/phase11-common.js";
import { isBlockedConfigIdentifier } from "../phase11/platform-config.service.js";

export const MAINTENANCE_FLAG_KEYS = [
  "maintenanceMode",
  "registrationDisabled",
  "uploadsDisabled",
  "financeInvoicesDisabled",
  "readOnlyMode",
] as const;
export type MaintenanceFlagKey = (typeof MAINTENANCE_FLAG_KEYS)[number];

export interface MaintenanceUpdateInput {
  maintenanceMode?: boolean;
  registrationDisabled?: boolean;
  uploadsDisabled?: boolean;
  financeInvoicesDisabled?: boolean;
  readOnlyMode?: boolean;
  reason: string;
}

/**
 * Flags that are fail-closed locks on risky capabilities. Clearing them is only allowed in
 * `local`/`test`; in staging/production they can only ever be SET. Clearing them never enables
 * anything on its own because PUBLIC_REGISTRATION_ENABLED and the finance activation gate are
 * independent, owner-controlled deploy/config switches.
 */
const LOCKED_BY_DEFAULT_FLAGS = ["registrationDisabled", "financeInvoicesDisabled"] as const;

const FORBIDDEN_KEY_RE =
  /public|registration|signup|sign_up|payment|finance(?!InvoicesDisabled)|crypto|stripe|paypal|live|activation|gate|bypass|production/i;

/**
 * Rejects (403) any attempt to smuggle an enabling switch for public registration, payments,
 * or finance activation through the maintenance endpoint. Unknown-but-harmless keys fall through
 * to schema validation (400).
 */
export function assertMaintenanceBodyKeysAllowed(body: unknown): void {
  if (body === null || typeof body !== "object" || Array.isArray(body)) return;
  const allowed = new Set<string>([...MAINTENANCE_FLAG_KEYS, "reason"]);
  for (const key of Object.keys(body as Record<string, unknown>)) {
    if (allowed.has(key)) continue;
    if (isBlockedConfigIdentifier(key) || FORBIDDEN_KEY_RE.test(key)) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "MAINTENANCE_FORBIDDEN_FLAG",
        message:
          "The maintenance API can never enable public registration, live payments, or finance activation. Those remain owner-gated deploy/config decisions.",
      });
    }
  }
}

type StateRow = typeof platformMaintenanceState.$inferSelect;

const DEFAULT_STATE = {
  maintenanceMode: false,
  registrationDisabled: true,
  uploadsDisabled: false,
  financeInvoicesDisabled: true,
  readOnlyMode: false,
} as const;

export class MaintenanceService {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly rbacService: RbacService,
    private readonly appEnv: string,
    private readonly publicRegistrationEnabledByConfig: boolean,
  ) {}

  private view(row: StateRow | null) {
    const flags = row
      ? {
          maintenanceMode: row.maintenanceMode,
          registrationDisabled: row.registrationDisabled,
          uploadsDisabled: row.uploadsDisabled,
          financeInvoicesDisabled: row.financeInvoicesDisabled,
          readOnlyMode: row.readOnlyMode,
        }
      : { ...DEFAULT_STATE };
    return {
      persisted: row !== null,
      id: row?.id ?? null,
      flags,
      updatedAt: isoOrNull(row?.updatedAt),
      updatedBy: row?.updatedBy ?? null,
      environment: this.appEnv,
      effective: {
        // Informational: the config gate is authoritative and is never changed by this API.
        publicRegistrationOpen:
          this.publicRegistrationEnabledByConfig && !flags.registrationDisabled,
        publicRegistrationConfigGate: this.publicRegistrationEnabledByConfig,
      },
      safeguards: {
        canEnablePublicRegistration: false,
        canActivateFinance: false,
        note: "These flags are restrictive locks only. Public registration (PUBLIC_REGISTRATION_ENABLED) and payment/finance activation are owner-gated and cannot be enabled through this API.",
        clearingLockedFlags:
          this.appEnv === "local" || this.appEnv === "test"
            ? "allowed_in_local_test_only"
            : "forbidden_in_this_environment",
      },
      enforcement: {
        status: "enforced_partial",
        note: "Flags are persisted, audited, and enforced fail-closed on: account registration, media/avatar/banner/studio upload initiate+complete, and payment invoice creation (503 MAINTENANCE_* codes). Other write paths (social, forums, messaging, etc.) are NOT yet gated by readOnlyMode. Enforcement can only block; it never enables registration or finance, whose owner-gated config/activation switches stay authoritative.",
        enforcedCapabilities: ["registration", "uploads", "finance_invoices"],
      },
    };
  }

  private async readRow(db: DbHandle["db"] | Tx): Promise<StateRow | null> {
    const [row] = await db.select().from(platformMaintenanceState).limit(1);
    return row ?? null;
  }

  async getState(actor: ValidatedSessionContext, ctx: RbacRequestContext, now: Date = new Date()) {
    await this.rbacService.assertAuthorized(
      actor,
      { permission: "ops.infrastructure.read" },
      ctx,
      now,
    );
    return this.view(await this.readRow(this.dbHandle.db));
  }

  async updateState(
    actor: ValidatedSessionContext,
    input: MaintenanceUpdateInput,
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actor,
      { permission: "ops.maintenance.manage", requireStepUp: true },
      ctx,
      now,
    );

    const reason = input.reason.trim();
    if (reason.length < 5 || reason.length > 500) {
      throw badRequest("INVALID_REASON", "reason must be 5-500 characters.");
    }
    const requested = MAINTENANCE_FLAG_KEYS.filter((k) => typeof input[k] === "boolean");
    if (requested.length === 0) {
      throw badRequest("NO_MAINTENANCE_CHANGE", "Provide at least one maintenance flag to change.");
    }

    // Fail-closed locks may be cleared only in local/test.
    const localOrTest = this.appEnv === "local" || this.appEnv === "test";
    const clearingLocked = LOCKED_BY_DEFAULT_FLAGS.filter((k) => input[k] === false);
    if (clearingLocked.length > 0 && !localOrTest) {
      await recordAuditLog(this.dbHandle.db, {
        category: "admin.ops.maintenance_denied",
        outcome: "denied",
        actorUserId: actor.userId,
        requestId: ctx.requestId,
        sourceContext: "admin.phase12.maintenance",
        meta: { attemptedToClear: clearingLocked, environment: this.appEnv },
      }).catch(() => undefined);
      throw forbidden(
        "MAINTENANCE_ENABLE_FORBIDDEN",
        "Registration and finance-invoice locks cannot be cleared through this API outside local/test. Public registration and finance activation are owner-gated.",
      );
    }

    return withTransaction(this.dbHandle.db, async (tx) => {
      await tx.insert(platformMaintenanceState).values({}).onConflictDoNothing();
      const [current] = await tx.select().from(platformMaintenanceState).for("update").limit(1);
      if (!current) {
        throw new AuthApiError({
          statusCode: HttpStatus.SERVICE_UNAVAILABLE,
          code: "MAINTENANCE_STATE_UNAVAILABLE",
          message: "Maintenance state could not be initialised.",
        });
      }

      const changes: Record<string, { from: boolean; to: boolean }> = {};
      const patch: Partial<Record<MaintenanceFlagKey, boolean>> = {};
      for (const key of requested) {
        const next = input[key] as boolean;
        if (current[key] !== next) {
          changes[key] = { from: current[key], to: next };
          patch[key] = next;
        }
      }
      if (Object.keys(changes).length === 0) {
        return { changed: false, ...this.view(current) };
      }

      const [updated] = await tx
        .update(platformMaintenanceState)
        .set({ ...patch, updatedAt: now, updatedBy: actor.userId })
        .where(eq(platformMaintenanceState.id, current.id))
        .returning();

      await recordAuditLog(tx, {
        category: "admin.ops.maintenance_updated",
        outcome: "success",
        actorUserId: actor.userId,
        requestId: ctx.requestId,
        sourceContext: "admin.phase12.maintenance",
        meta: { changes, reason, environment: this.appEnv },
      });
      await tx.insert(opsStructuredEvents).values({
        severity: "warning",
        service: "api",
        category: "admin.maintenance_updated",
        requestId: ctx.requestId,
        message: "Platform maintenance flags changed by staff.",
        metadataJson: { changes },
        environment: this.appEnv,
      });

      return { changed: true, ...this.view(updated!) };
    });
  }
}
