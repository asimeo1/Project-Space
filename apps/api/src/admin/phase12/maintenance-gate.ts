import {
  CanActivate,
  HttpStatus,
  Inject,
  Injectable,
  SetMetadata,
  type ExecutionContext,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { platformMaintenanceState } from "@retro-social/db";
import type { DbHandle } from "@retro-social/db/client";
import { AuthApiError } from "../../auth/auth.errors.js";
import { MAINTENANCE_GATE } from "./phase12.tokens.js";

/**
 * Request-path enforcement of `app.platform_maintenance_state` (Phase 12).
 *
 * Capabilities guarded:
 * - `registration`      — account registration (in addition to the owner-gated
 *                         `PUBLIC_REGISTRATION_ENABLED` config switch, which this gate never relaxes).
 * - `uploads`           — media/avatar/banner/studio upload initiate + complete.
 * - `finance_invoices`  — payment invoice creation (in addition to the fail-closed finance
 *                         activation gate, which this gate never relaxes).
 *
 * Semantics (restrictive-only):
 * - The gate can only ever BLOCK. It has no code path that enables registration or finance.
 * - If no maintenance row has been persisted: in `local`/`test` the gate adds no extra restriction
 *   (so local development/CI flows work); in `staging`/`production` the fail-closed defaults apply
 *   (registration and finance invoices locked), matching what the admin UI displays. The independent
 *   config/activation gates remain authoritative either way.
 * - If the state cannot be read, the gate FAILS CLOSED (503) for these risky capabilities.
 */

export const MAINTENANCE_CAPABILITIES = ["registration", "uploads", "finance_invoices"] as const;
export type MaintenanceCapability = (typeof MAINTENANCE_CAPABILITIES)[number];

export interface MaintenanceFlagsSnapshot {
  maintenanceMode: boolean;
  registrationDisabled: boolean;
  uploadsDisabled: boolean;
  financeInvoicesDisabled: boolean;
  readOnlyMode: boolean;
}

export interface MaintenanceBlock {
  code: string;
  message: string;
}

const CAPABILITY_LABEL: Record<MaintenanceCapability, string> = {
  registration: "Account registration",
  uploads: "Uploads",
  finance_invoices: "Payment invoice creation",
};

/** Fail-closed defaults (mirrors the table defaults and `MaintenanceService` default view). */
export const FAIL_CLOSED_DEFAULT_FLAGS: MaintenanceFlagsSnapshot = {
  maintenanceMode: false,
  registrationDisabled: true,
  uploadsDisabled: false,
  financeInvoicesDisabled: true,
  readOnlyMode: false,
};

/** Flags applied when no maintenance row is persisted. `null` = no extra restriction. */
export function defaultFlagsForEnvironment(appEnv: string): MaintenanceFlagsSnapshot | null {
  return appEnv === "local" || appEnv === "test" ? null : FAIL_CLOSED_DEFAULT_FLAGS;
}

/**
 * Pure decision function. Returns the first matching block reason or `null` when allowed.
 * `null` flags never block (caller decides what "no persisted row" means per environment).
 */
export function evaluateMaintenanceBlock(
  flags: MaintenanceFlagsSnapshot | null,
  capability: MaintenanceCapability,
): MaintenanceBlock | null {
  if (!flags) return null;
  const label = CAPABILITY_LABEL[capability];
  if (flags.maintenanceMode) {
    return {
      code: "MAINTENANCE_MODE_ACTIVE",
      message: `${label} is temporarily unavailable: the platform is in maintenance mode.`,
    };
  }
  if (flags.readOnlyMode) {
    return {
      code: "MAINTENANCE_READ_ONLY",
      message: `${label} is temporarily unavailable: the platform is in read-only mode.`,
    };
  }
  if (capability === "registration" && flags.registrationDisabled) {
    return {
      code: "MAINTENANCE_REGISTRATION_DISABLED",
      message: "Account registration is disabled by the platform maintenance lock.",
    };
  }
  if (capability === "uploads" && flags.uploadsDisabled) {
    return {
      code: "MAINTENANCE_UPLOADS_DISABLED",
      message: "Uploads are temporarily disabled by the platform maintenance lock.",
    };
  }
  if (capability === "finance_invoices" && flags.financeInvoicesDisabled) {
    return {
      code: "MAINTENANCE_FINANCE_INVOICES_DISABLED",
      message: "Payment invoice creation is disabled by the platform maintenance lock.",
    };
  }
  return null;
}

export class MaintenanceGate {
  /**
   * @param appEnv `APP_ENV`; unknown values are treated like hosted environments (fail closed).
   */
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly appEnv: string = "production",
  ) {}

  /** Throws a 503 `AuthApiError` when the capability is currently locked; otherwise resolves. */
  async assertAllowed(capability: MaintenanceCapability): Promise<void> {
    let flags: MaintenanceFlagsSnapshot | null;
    try {
      const [row] = await this.dbHandle.db
        .select({
          maintenanceMode: platformMaintenanceState.maintenanceMode,
          registrationDisabled: platformMaintenanceState.registrationDisabled,
          uploadsDisabled: platformMaintenanceState.uploadsDisabled,
          financeInvoicesDisabled: platformMaintenanceState.financeInvoicesDisabled,
          readOnlyMode: platformMaintenanceState.readOnlyMode,
        })
        .from(platformMaintenanceState)
        .limit(1);
      flags = row ?? defaultFlagsForEnvironment(this.appEnv);
    } catch {
      throw new AuthApiError({
        statusCode: HttpStatus.SERVICE_UNAVAILABLE,
        code: "MAINTENANCE_STATE_UNAVAILABLE",
        message: `${CAPABILITY_LABEL[capability]} is temporarily unavailable (maintenance state could not be verified).`,
        retryAfterSeconds: 30,
      });
    }

    const block = evaluateMaintenanceBlock(flags, capability);
    if (block) {
      throw new AuthApiError({
        statusCode: HttpStatus.SERVICE_UNAVAILABLE,
        code: block.code,
        message: block.message,
        retryAfterSeconds: 60,
      });
    }
  }
}

const MAINTENANCE_CAPABILITY_KEY = "phase12:maintenance-capability";

/** Marks a controller/handler as subject to the maintenance gate for `capability`. */
export const RequireMaintenanceOpen = (capability: MaintenanceCapability) =>
  SetMetadata(MAINTENANCE_CAPABILITY_KEY, capability);

/** Guard that enforces `@RequireMaintenanceOpen(...)`. Place AFTER auth guards. */
@Injectable()
export class MaintenanceEnforcementGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(MAINTENANCE_GATE) private readonly gate: MaintenanceGate,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const capability = this.reflector.getAllAndOverride<MaintenanceCapability | undefined>(
      MAINTENANCE_CAPABILITY_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!capability) return true;
    await this.gate.assertAllowed(capability);
    return true;
  }
}
