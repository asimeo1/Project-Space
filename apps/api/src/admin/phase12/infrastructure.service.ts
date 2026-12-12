import { opsAlertRules, opsStructuredEvents, outboxEvents } from "@retro-social/db";
import { and, count, desc, eq, sql, type DbHandle } from "@retro-social/db/client";
import type { ServerConfig } from "@retro-social/config";
import type { ValidatedSessionContext } from "../../auth/session.service.js";
import { RbacService, type RbacRequestContext } from "../../rbac/rbac.service.js";

export const INFRA_STATES = [
  "healthy",
  "degraded",
  "unavailable",
  "not_configured",
  "unknown",
  "stale",
] as const;
export type InfraState = (typeof INFRA_STATES)[number];

/** Subset of `AdminPortalService.getSystemHealth` consumed here (reused, not re-implemented). */
export interface SystemHealthProvider {
  getSystemHealth(now?: Date): Promise<{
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
  }>;
}

export type InfraConfig = Pick<ServerConfig, "s3" | "moderation"> & {
  public: Pick<ServerConfig["public"], "appEnv" | "sandboxOrigin">;
  auth: { email: { provider: ServerConfig["auth"]["email"]["provider"] } };
};

export interface InfraComponent {
  key: string;
  label: string;
  state: InfraState;
  detail: string;
  /** Where the state came from; never implies an external probe that did not happen. */
  evidence: "live_probe" | "database_query" | "runtime_config" | "none";
  metrics?: Record<string, number | string | null>;
}

/** Worker heartbeat contract: category `worker.heartbeat`, service `worker`. */
export const WORKER_HEARTBEAT_CATEGORY = "worker.heartbeat";
export const HEARTBEAT_HEALTHY_MAX_AGE_SECONDS = 120;
export const HEARTBEAT_STALE_AFTER_SECONDS = 600;
export const OUTBOX_STALE_PENDING_SECONDS = 900;
const SLOW_LATENCY_MS = 750;

function isLocalHost(raw: string): boolean {
  try {
    const host = new URL(raw).hostname;
    return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
  } catch {
    return false;
  }
}

export function rollupInfraState(components: readonly InfraComponent[]): InfraState {
  const critical = components.filter((c) => c.key === "database" || c.key === "redis");
  if (critical.some((c) => c.state === "unavailable")) return "unavailable";
  if (components.some((c) => ["unavailable", "degraded", "stale"].includes(c.state))) {
    return "degraded";
  }
  // Never report "healthy" while any component is unknown / not configured.
  if (components.some((c) => c.state === "unknown" || c.state === "not_configured")) {
    return "unknown";
  }
  return "healthy";
}

/**
 * Phase 12 infrastructure health (`GET /v1/admin/infrastructure`).
 *
 * Reuses `AdminPortalService.getSystemHealth` for live PostgreSQL/Redis/outbox probes. Anything
 * that is not actively probed (object storage, email delivery, sandbox renderer) is reported as
 * `unknown` or `not_configured` from runtime config — never a fabricated green.
 */
export class InfrastructureService {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly rbacService: RbacService,
    private readonly health: SystemHealthProvider,
    private readonly config: InfraConfig,
  ) {}

  async getInfrastructure(
    actor: ValidatedSessionContext,
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actor,
      { permission: "ops.infrastructure.read" },
      ctx,
      now,
    );

    const components: InfraComponent[] = [];
    components.push({
      key: "api",
      label: "API process",
      state: "healthy",
      detail: "This response was served by the API process (self-report only).",
      evidence: "live_probe",
    });

    let healthSnapshot: Awaited<ReturnType<SystemHealthProvider["getSystemHealth"]>> | null = null;
    try {
      healthSnapshot = await this.health.getSystemHealth(now);
    } catch {
      healthSnapshot = null;
    }

    if (!healthSnapshot) {
      components.push(
        {
          key: "database",
          label: "PostgreSQL",
          state: "unknown",
          detail: "System health probe failed; database state could not be determined.",
          evidence: "none",
        },
        {
          key: "redis",
          label: "Redis",
          state: "unknown",
          detail: "System health probe failed; Redis state could not be determined.",
          evidence: "none",
        },
      );
    } else {
      const db = healthSnapshot.database;
      components.push({
        key: "database",
        label: "PostgreSQL",
        state:
          db.status !== "ok"
            ? "unavailable"
            : db.latencyMs > SLOW_LATENCY_MS
              ? "degraded"
              : "healthy",
        detail:
          db.status !== "ok"
            ? "Database probe failed."
            : db.latencyMs > SLOW_LATENCY_MS
              ? `Database responded slowly (${db.latencyMs}ms).`
              : "Database probe succeeded.",
        evidence: "live_probe",
        metrics: {
          latencyMs: db.latencyMs,
          runtimeRole: db.runtimeRole,
          appliedMigrations: db.appliedMigrations,
        },
      });
      const redis = healthSnapshot.redis;
      components.push({
        key: "redis",
        label: "Redis (rate limiting & ephemeral state)",
        state:
          redis.status !== "ok"
            ? "unavailable"
            : redis.latencyMs > SLOW_LATENCY_MS
              ? "degraded"
              : "healthy",
        detail:
          redis.status !== "ok"
            ? "Redis PING failed; rate limiter fails closed."
            : "Redis PING succeeded.",
        evidence: "live_probe",
        metrics: { latencyMs: redis.latencyMs },
      });
    }

    components.push(await this.probeOutbox(healthSnapshot, now));
    components.push(await this.probeWorkerHeartbeat(now));
    components.push(this.objectStorage());
    components.push(this.email());
    components.push(this.sandboxRenderer());
    components.push(await this.alerting());
    components.push({
      key: "external_log_sink",
      label: "External immutable log sink (WORM)",
      state: "not_configured",
      detail:
        "No external WORM/Object-Lock log archival exists. Database logs are append-only by grant only and are not tamper-proof.",
      evidence: "none",
    });

    const counts = Object.fromEntries(INFRA_STATES.map((s) => [s, 0])) as Record<
      InfraState,
      number
    >;
    for (const c of components) counts[c.state] += 1;

    return {
      checkedAt: now.toISOString(),
      environment: this.config.public.appEnv,
      overall: rollupInfraState(components),
      counts,
      components,
      publicRegistrationEnabled: healthSnapshot?.publicRegistrationEnabled ?? null,
      notice:
        "States reflect what this API process could verify. 'unknown' means no probe was run; 'not_configured' means the capability does not exist yet. Neither is healthy.",
    };
  }

  private async probeOutbox(
    snapshot: Awaited<ReturnType<SystemHealthProvider["getSystemHealth"]>> | null,
    now: Date,
  ): Promise<InfraComponent> {
    try {
      const [oldest] = await this.dbHandle.db
        .select({ oldest: sql<Date | string | null>`min(${outboxEvents.createdAt})` })
        .from(outboxEvents)
        .where(eq(outboxEvents.status, "pending"));
      const oldestAt = oldest?.oldest ? new Date(oldest.oldest) : null;
      const ageSeconds = oldestAt ? Math.floor((now.getTime() - oldestAt.getTime()) / 1000) : null;
      const failed = snapshot?.outbox.failed ?? 0;
      const pending = snapshot?.outbox.pending ?? 0;
      let state: InfraState = "healthy";
      let detail = "Outbox queue has no failed rows and no stale pending rows.";
      if (failed > 0) {
        state = "degraded";
        detail = `${failed} outbox event(s) are in failed state.`;
      } else if (ageSeconds !== null && ageSeconds > OUTBOX_STALE_PENDING_SECONDS) {
        state = "stale";
        detail = `Oldest pending outbox event is ${ageSeconds}s old (> ${OUTBOX_STALE_PENDING_SECONDS}s); dispatcher may be stopped.`;
      }
      return {
        key: "outbox",
        label: "Transactional outbox",
        state,
        detail,
        evidence: "database_query",
        metrics: {
          pending,
          processing: snapshot?.outbox.processing ?? null,
          failed,
          delivered: snapshot?.outbox.delivered ?? null,
          oldestPendingAgeSeconds: ageSeconds,
        },
      };
    } catch {
      return {
        key: "outbox",
        label: "Transactional outbox",
        state: "unknown",
        detail: "Outbox could not be queried.",
        evidence: "none",
      };
    }
  }

  private async probeWorkerHeartbeat(now: Date): Promise<InfraComponent> {
    const base = { key: "worker_heartbeat", label: "Worker heartbeat" } as const;
    try {
      const [latest] = await this.dbHandle.db
        .select({ createdAt: opsStructuredEvents.createdAt })
        .from(opsStructuredEvents)
        .where(
          and(
            eq(opsStructuredEvents.category, WORKER_HEARTBEAT_CATEGORY),
            eq(opsStructuredEvents.service, "worker"),
            eq(opsStructuredEvents.environment, this.config.public.appEnv),
          ),
        )
        .orderBy(desc(opsStructuredEvents.createdAt))
        .limit(1);
      if (!latest) {
        return {
          ...base,
          state: "unknown",
          detail: `No '${WORKER_HEARTBEAT_CATEGORY}' event has been recorded. Either no worker emits heartbeats yet or none has run; worker liveness is NOT confirmed.`,
          evidence: "database_query",
          metrics: { lastHeartbeatAt: null, ageSeconds: null },
        };
      }
      const ageSeconds = Math.max(
        0,
        Math.floor((now.getTime() - latest.createdAt.getTime()) / 1000),
      );
      const state: InfraState =
        ageSeconds <= HEARTBEAT_HEALTHY_MAX_AGE_SECONDS
          ? "healthy"
          : ageSeconds <= HEARTBEAT_STALE_AFTER_SECONDS
            ? "degraded"
            : "stale";
      return {
        ...base,
        state,
        detail:
          state === "healthy"
            ? `Last worker heartbeat ${ageSeconds}s ago.`
            : `Last worker heartbeat ${ageSeconds}s ago (healthy ≤ ${HEARTBEAT_HEALTHY_MAX_AGE_SECONDS}s).`,
        evidence: "database_query",
        metrics: { lastHeartbeatAt: latest.createdAt.toISOString(), ageSeconds },
      };
    } catch {
      return {
        ...base,
        state: "unknown",
        detail: "Worker heartbeat events could not be queried.",
        evidence: "none",
      };
    }
  }

  private objectStorage(): InfraComponent {
    const local = isLocalHost(this.config.s3.endpoint);
    return {
      key: "object_storage",
      label: "Object storage (S3-compatible)",
      state: "unknown",
      detail: local
        ? "Configured against a local S3Mock endpoint. No live probe is performed; local storage is never production storage."
        : "An S3 endpoint is configured but no live probe is performed by this view.",
      evidence: "runtime_config",
      metrics: { endpointKind: local ? "local_dev" : "non_local" },
    };
  }

  private email(): InfraComponent {
    const provider = this.config.auth.email.provider;
    if (provider === "unconfigured") {
      return {
        key: "email",
        label: "Transactional email",
        state: "not_configured",
        detail: "EMAIL_PROVIDER is unconfigured; no email can be delivered.",
        evidence: "runtime_config",
        metrics: { provider },
      };
    }
    return {
      key: "email",
      label: "Transactional email",
      state: "unknown",
      detail:
        provider === "postmark"
          ? "Provider selected; delivery, SPF/DKIM/DMARC and bounce handling are not probed here."
          : `Local/test adapter '${provider}' selected; hard-blocked outside local. No delivery probe performed.`,
      evidence: "runtime_config",
      metrics: { provider },
    };
  }

  private sandboxRenderer(): InfraComponent {
    const origin = this.config.public.sandboxOrigin;
    if (!origin) {
      return {
        key: "sandbox_renderer",
        label: "Sandbox renderer origin",
        state: "not_configured",
        detail: "SANDBOX_ORIGIN is not set; untrusted-profile rendering origin is not configured.",
        evidence: "runtime_config",
      };
    }
    return {
      key: "sandbox_renderer",
      label: "Sandbox renderer origin",
      state: "unknown",
      detail: isLocalHost(origin)
        ? "Local sandbox origin configured; no live probe performed."
        : "Sandbox origin configured; no live probe performed.",
      evidence: "runtime_config",
      metrics: { originKind: isLocalHost(origin) ? "local_dev" : "non_local" },
    };
  }

  private async alerting(): Promise<InfraComponent> {
    try {
      const [row] = await this.dbHandle.db
        .select({
          total: count(),
          enabled: sql<number>`count(*) filter (where ${opsAlertRules.enabled})`,
        })
        .from(opsAlertRules);
      const total = Number(row?.total ?? 0);
      const enabled = Number(row?.enabled ?? 0);
      return {
        key: "alerting",
        label: "Alert rules & delivery",
        state: "not_configured",
        detail:
          total === 0
            ? "No alert rules defined and no alert delivery channel (pager/webhook/email) exists."
            : `${total} alert rule(s) defined (${enabled} enabled), but NO alert delivery channel exists; rules cannot notify anyone yet.`,
        evidence: "database_query",
        metrics: { rulesDefined: total, rulesEnabled: enabled, deliveryChannels: 0 },
      };
    } catch {
      return {
        key: "alerting",
        label: "Alert rules & delivery",
        state: "unknown",
        detail: "Alert rules could not be queried.",
        evidence: "none",
      };
    }
  }
}
